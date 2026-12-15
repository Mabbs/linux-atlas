# Mabbs Linux 的 initramfs 解剖：25 个文件里的 WASM BusyBox、jsexec 桥与博客终端

> **分析对象**：`mabbs-linux/initramfs.cpio`（仓库 <https://github.com/Mabbs/linux>，本地 git HEAD `37325d9`，2026-08-30；归档内最新文件时间 2026-08-15 07:12:30 UTC）
> **快照时间**：2026-12-15（Asia/Shanghai）。文中所有"实测"均指这一天的结果；`search.json` 文章数等外部数据会随时间变化。
> **解包位置**：`default-workspace/.work/initramfs/root`（临时工作区，不属于交付物）。交付物只有本文件与 `initramfs.json`。
> **方法**：gzip/newc 头逐字节解析 → 逐文件 `read` 审阅 → `wasm-objdump -x` + 自写 WASM 段解析器提取 data 段与 applet 表 → 用仓库自带 `vendor/linux`（@tombl/linux）在 Node 22.22.2 里**实机启动原始 initramfs** 并执行命令 → 用 curl 在宿主侧核对 `search.json` / 原始 Markdown / GitHub Issues label。
> **行号约定**：行号按编辑器 / `read` 工具的 1-based 行号；无末尾换行的文件（blog、curl、fetch_articles、list、mdhl、mount_host、show、umount_host、status.cgi、index.html 共 10 个）最后一行仍计入，因此比 `wc -l` 多 1。

---

## 0. 速览：最值得放进 3D 桌面的硬事实

| # | 事实 | 关键数字 / 证据 |
|---|---|---|
| 1 | 归档是 **gzip 压缩的 newc cpio**：25 个常规文件 + 11 个目录（另有 `TRAILER!!!`） | 压缩后 571,922 B → 解压 1,273,856 B（2,488 个 512 B 块）；gzip 头 `1f 8b 08 00 00000000 00 03`（无文件名、mtime=0、OS=Unix）；newc magic `070701` |
| 2 | 所有条目 **uid=gid=0（root:root）**，没有符号链接、设备节点、硬链接 | 19 个 `/bin` 文件、3 个 `/etc` 文件、2 个 web 文件、1 个 `/init`；目录 0755；21 个文件 0755，仅 `etc/group`、`etc/hosts`、`etc/passwd`、`var/www/html/index.html` 为 0644 |
| 3 | 归档里 **没有 `/root`、`/dev`、`/proc`、`/sys`、`/tmp`、`/home`**；只有空目录 `/sbin`、`/usr/bin`、`/usr/sbin` 等 | `/dev` 与 `/root` 由 @tombl/linux 内核在跑 `/init` 之前预建（本次诊断 initramfs 实测：`/dev` 0755、`/root` 0700，均 root:root）；其余由 `init` 的 `mkdir -p` 创建 |
| 4 | `/bin/busybox` 不是 ELF，而是 **WebAssembly MVP 模块**，1,230,518 B | 魔数 `0061 736d 0100 0000`；导入 `env.memory` + `linux.syscall` + `linux.get_thread_area` + `linux.copy_siginfo`；**没有 WASI 导入**；只导出 `_start` 与 `__indirect_function_table` |
| 5 | 它是 **Linux 内核的 WASM 用户态程序**：内核本身编译成 wasm，用户模块共享内核的 `env.memory` 并通过 `linux.syscall` 进内核 | `vendor/linux/dist/worker.js:47-78` 用 `env:{memory:context.memory}`、`linux:{syscall,get_thread_area,copy_siginfo}` 实例化用户模块，然后调用 `_start()`；`_start` 不退出直接返回会抛错（`:52`） |
| 6 | 实际是 **BusyBox v1.38.0.git**，内嵌 **378 个 applet** | 版本串 `BusyBox v1.38.0.git (1980-01-01 00:00:00 UTC)`；data 段 `0x1aa5a–0x1b472` 是 378 个 NUL 分隔的 applet 名；实机 `/bin/busybox --list` 输出 378 行、2,583 B（含换行），与静态提取**逐项相同** |
| 7 | `init` 第一件事 `/bin/busybox --install -s` 把 378 个 applet 变成指向 `/bin/busybox` 的符号链接 | 实测：`/bin` +88、`/sbin` +63、`/usr/bin` +173、`/usr/sbin` +54 = **378 条**；`/bin` 最终 107 项 = 88 链接 + 19 个真实文件（含 busybox 本身） |
| 8 | 内核实测身份：`Linux Mayx-Blog 7.1.5 # SMP 1970-01-01 00:00:00 UTC wasm GNU/Linux`；cmdline `console=hvc0 quiet` | `/proc/version` 还给出 `(nixbld@localhost) (clang version 19.1.7, LLD 19.1.7)`；`uname -s -n -r -m` 输出 `Linux Mayx-Blog 7.1.5 wasm`，正是 `status.cgi` 四个字段的来源 |
| 9 | 启动后自动做三件事：**打印彩色帮助 → 启动 `httpd -h /var/www/html` → 在 `/dev/hvc0` 上循环拉起登录 shell** | `init:29-35`；实机 `ps` 看到 PID 1 `{init} /bin/busybox sh /init`、PID 56 `httpd -h /var/www/html`、PID 57 `sh`；`netstat -ltn` 显示 `0.0.0.0:80 LISTEN` |
| 10 | `jsexec` 是 **guest → 宿主页面**的 JS 求值桥：把 stdin 的 JS 以 `POST` 发到 `http://10.0.2.2:20728/` | 宿主 `fetch-network.js:78-86` 用**间接 eval** `(0, eval)(src)` 在页面全局执行并 `String()` 返回；`:192-200` 的 `execHandler` 总是 HTTP 200、`text/plain; charset=utf-8`；`:726` 把 exec 服务绑在 `gw.gatewayIp:20728` |
| 11 | 博客命令的宿主 API 面：`window.open`、`window.mountHostFolder`、`window.unmountHostFolder`、`window.showLocalSdp`、`window.connectToPeer` | 对应脚本 `open:30-38`、`mount_host:3`、`umount_host:7`、`connector:48,66`；后两者由 `webrtc-p2p.js:283-284` 注册，前两者由宿主 `index.html:205-245` 注册 |
| 12 | 博客阅读是"**宿主 fetch → 访客 /tmp 缓存 → 访客 wget 取正文**"的混合流水线 | `fetch_articles:5-16` 在宿主页面取 `https://mabbs.github.io/search.json`，格成 `序号\|日期\|URL\|标题` 写入 `/tmp/articles`；`show:32-35` 再拼 raw.githubusercontent.com 的 `_posts/YYYY-MM-DD-slug.md` 交给 `mdhl` |
| 13 | 实测 `search.json` 是 **184 篇文章的 JSON 数组**（1,535,993 B），首篇 `/2026/12/01/ai.html` | `show 1` 推出的 URL `…/_posts/2026-12-01-ai.md` 实测 HTTP 200、15,259 B；`comment 1` 的 label `Gitalk,/2026/12/01/ai` 实测命中 issue **#214**（5 条评论、状态 open） |
| 14 | `mdhl` 是本项目自写的 **9,196 B awk 脚本**（归档中最大的脚本、第二大文本文件，仅次于 `index.html`；常规文件大小排第三），用"控制字符占位符 + 栈式还原"给 Markdown 上 ANSI 色 | `mdhl:21-56` 定义 `\001`–`\025` 占位符；`mdhl:236-260` 栈式 `convert()`；实测 H1 红、H2 绿、H3 黄、粗体黄、行内代码暗黄、链接 OSC 8 超链接、图片 `IMAGE:` 标签 |
| 15 | 状态页是"访客内 httpd + CGI → 宿主浏览器轮询"的独立小监控 | `status.cgi:5-121` 读 `/proc/uptime`、`/proc/cpuinfo`、`/proc/loadavg`、`/proc/meminfo`、`/sys/class/net/*` 并调 `ip -o -4 addr show`；实测 705 B JSON、`HTTP/1.1 200 OK`、`Content-Type: application/json`；`index.html:313,404-405` 每 **5000 ms** 轮询 `cgi-bin/status.cgi` |

**一句话**：这个 initramfs 是一间"极简但五脏俱全的浏览器内 Linux 小屋"——一枚 WASM BusyBox 当整个工具间（378 件工具），一组 shell 脚本当家具，`jsexec` 是通往宿主页面的电话线，`httpd` + `status.cgi` 是墙上的小仪表盘，而博客阅读器、Markdown 高亮笔、WebRTC 对讲机和 hostfs 抽屉都由这些小脚本拼出来。

---

## 1. 归档格式与元数据

### 1.1 gzip 外壳

| 项 | 值 | 证据 |
|---|---|---|
| 文件 | `mabbs-linux/initramfs.cpio`，571,922 B | `ls -l` |
| SHA-256 | `fa4b4d691d38bc7fc3b5decd7195671d0d19808a806cc1fa3a73f5ab2d5e1088` | `shasum -a 256` |
| 类型 | gzip compressed data, from Unix | `file` |
| gzip 头（前 10 B） | `1f 8b 08 00 00 00 00 00 00 03` | `xxd -l 20` |
| 解读 | method=8(deflate)；FLG=0（无 FNAME/FEXTRA/FCOMMENT/FHCRC）；MTIME=0；XFL=0；OS=3（Unix） | 头字节 |
| CRC32 / ISIZE | `01efa0bf` / 1,273,856 B（原大小 mod 2³²） | `gzip -lv`；`file` |
| 压缩率 | 571,922 / 1,273,856 = **44.9%**（节省 55.1%） | `gzip -lv` |
| 解压后 SHA-256 | `815b162cd2508651eae88a4b1d864ab4b05c251ef05c0c20c943cbfb673202f8` | `gzip -dc` 后 `shasum -a 256` |
| 解压后大小 | 1,273,856 B = 2,488 × 512 B | `wc -c`、`cpio -itv` 的 `2488 blocks` |

> 宿主页面 `mabbs-linux/index.html:383` 只是 `fetch("initramfs.cpio")` 拿到 `ArrayBuffer`，再原样作为 `initcpio: new Uint8Array(initcpio)` 传给 `spawnMachine`（`:433`）。解压与 cpio 解析由内核完成；浏览器端不解析这个归档。

### 1.2 newc 内部

`gzip -dc` 后开头为 `3037 3037 3031…`，即 `070701`（SVR4 newc，无 CRC）。每个头 110 B：`070701` + 13 个 8 位十六进制字段（ino、mode、uid、gid、nlink、mtime、filesize、devmajor、devminor、rdevmajor、rdevminor、namesize、check），随后是含结尾 NUL 的文件名，再按 4 字节对齐到数据；数据后也按 4 字节对齐。

| 项 | 值 |
|---|---|
| 条目总数（含 trailer） | 37（36 个真实条目 + `TRAILER!!!`） |
| 真实条目 | 11 个目录 + 25 个常规文件 = 36 |
| 常规文件合计大小 | 1,269,005 B（其中 busybox 1,230,518 B，占 96.97%；其余 24 个文本文件合计 38,487 B） |
| inode | 139,366,681–139,366,716 连续递增；每个条目 inode 唯一 |
| uid / gid | 全部 0 / 0（root:root）；`cpio -itv` 在 macOS 上把 gid 0 显示成 `wheel` 只是本机映射，原始头是 0 |
| nlink | 文件全为 1；目录为 2/3/4/5/8/21（原始值，见 JSON） |
| dev / rdev | 全部 0:0、0:0（无设备节点） |
| check | 全部 0 |
| 符号链接 / 硬链接 | 0（所有条目都是普通目录或普通文件；符号链接是启动后 `--install -s` 现场生成的） |
| trailer | 偏移 1,273,484 处 `070701…TRAILER!!!`；trailer 数据起点 1,273,608；随后 248 个 `0x00` 补齐到 2,488 块（1,273,856 B） |

**文件合计校验**：24 个文本文件（除 busybox）38,487 B + busybox 1,230,518 B = 1,269,005 B。`index.html` 11,877 B 是最大文本文件；`mdhl` 9,196 B 次之；最小文件是 `bin/p` 36 B。

### 1.3 25 个常规文件清单（按归档顺序）

> 模式为八进制；mtime 为 UTC（原始为 Unix 秒）；"行数"按编辑器 1-based 计。完整 SHA-256 见附录 A 与 `initramfs.json`。

| 路径 | 角色 | 字节 | 模式 | mtime（UTC） | 行数 |
|---|---|---:|---|---|---:|
| `./init` | PID 1 启动脚本 | 888 | 0755 | 2026-07-29 02:34:42 | 35 |
| `./bin/umount_host` | 解绑本地文件夹 | 300 | 0755 | 2026-08-07 18:59:02 | 12 |
| `./bin/comment` | 取文章 GitHub Issues 评论 | 2,530 | 0755 | 2026-07-29 05:17:25 | 69 |
| `./bin/ll` | `ls -l` 封装 | 39 | 0755 | 2026-07-16 07:32:29 | 2 |
| `./bin/show` | 取并渲染文章 Markdown | 965 | 0755 | 2026-07-29 05:17:13 | 36 |
| `./bin/cls` | `clear` 封装 | 34 | 0755 | 2026-07-16 07:33:06 | 2 |
| `./bin/mdhl` | awk Markdown → ANSI 高亮器 | 9,196 | 0755 | 2026-07-30 01:14:50 | 261 |
| `./bin/about` | 打印 `humans.txt` | 104 | 0755 | 2026-07-22 14:45:11 | 3 |
| `./bin/blog` | 彩色帮助 / 启动横幅 | 1,288 | 0755 | 2026-07-28 14:59:14 | 31 |
| `./bin/jsexec` | stdin JS POST 到宿主 exec 服务 | 546 | 0755 | 2026-07-22 14:40:39 | 14 |
| `./bin/busybox` | WebAssembly 多调用二进制（378 applet） | 1,230,518 | 0755 | 2026-07-30 04:22:06 | 二进制 |
| `./bin/curl` | curl→wget 参数翻译层 | 1,148 | 0755 | 2026-07-23 15:23:35 | 36 |
| `./bin/mount_host` | 绑定宿主文件夹并挂 virtiofs | 327 | 0755 | 2026-08-07 18:58:43 | 10 |
| `./bin/list` | 分页列出文章 | 1,079 | 0755 | 2026-07-29 16:13:37 | 40 |
| `./bin/connector` | WebRTC P2P token 握手 + 配 IP | 2,955 | 0755 | 2026-08-15 07:12:30 | 82 |
| `./bin/la` | `ls -la` 封装 | 40 | 0755 | 2026-07-16 07:32:54 | 2 |
| `./bin/open` | `window.open` 打开文章网页 | 946 | 0755 | 2026-07-29 05:18:02 | 39 |
| `./bin/fetch_articles` | 宿主 fetch search.json → `/tmp/articles` | 547 | 0755 | 2026-07-22 17:27:13 | 16 |
| `./bin/l` | `ls -CF` 封装 | 40 | 0755 | 2026-07-16 07:33:00 | 2 |
| `./bin/p` | `ps` 封装 | 36 | 0755 | 2026-07-16 07:33:12 | 2 |
| `./etc/group` | `root:x:0:root` | 14 | 0644 | 2026-07-20 07:32:42 | 1 |
| `./etc/hosts` | `127.0.0.1<TAB>localhost` | 20 | 0644 | 2026-07-29 01:51:46 | 1 |
| `./etc/passwd` | `root:x:0:0:root:/root:/bin/sh` | 30 | 0644 | 2026-07-20 07:32:46 | 1 |
| `./var/www/html/index.html` | 状态监控前端（内联 CSS/JS） | 11,877 | 0644 | 2026-07-24 13:00:04 | 408 |
| `./var/www/html/cgi-bin/status.cgi` | 系统指标 JSON CGI | 3,538 | 0755 | 2026-07-28 14:42:57 | 121 |

其他文本特征：全部 UTF-8、无 CRLF、无 Tab（唯一 Tab 在 `etc/hosts`）；`connector` 2,955 B 中 1,059 B 是非 ASCII（中文注释多）；`mdhl` 9,196 B 中 1,515 B 非 ASCII；`status.cgi` 是纯 ASCII 脚本；`etc/hosts` 为 `127.0.0.1\tlocalhost\n`。

### 1.4 11 个目录

| 路径 | 模式 | mtime（UTC） | 说明 |
|---|---|---|---|
| `.` | 0755 | 2026-08-15 07:10:45 | rootfs 根 |
| `./usr` | 0755 | 2025-11-10 15:11:52 | 只有两个空子目录 |
| `./usr/bin` | 0755 | 2025-11-10 15:11:52 | 归档时为空；启动后由 `--install -s` 填入 **173** 条链接 |
| `./usr/sbin` | 0755 | 2025-11-10 15:11:52 | 归档时为空；启动后填入 **54** 条链接 |
| `./bin` | 0755 | 2026-08-15 06:31:49 | 19 个真实文件；启动后加 88 条链接 |
| `./sbin` | 0755 | 2025-11-10 15:11:52 | 归档时为空；启动后填入 **63** 条链接 |
| `./etc` | 0755 | 2026-07-29 01:48:49 | 只有 group/hosts/passwd；`resolv.conf` 启动时生成 |
| `./var` | 0755 | 2026-07-24 12:15:48 | 只有 www |
| `./var/www` | 0755 | 2026-07-24 12:15:48 | 只有 html |
| `./var/www/html` | 0755 | 2026-07-24 12:42:35 | `index.html` + `cgi-bin` |
| `./var/www/html/cgi-bin` | 0755 | 2026-07-24 12:16:14 | 只有 `status.cgi` |

> **空目录不是摆设**：`/sbin`、`/usr/bin`、`/usr/sbin` 在归档里就存在且为空，正是为了让 `init` 的 `/bin/busybox --install -s` 有地方落链接。我用只保留 `/bin` 与 `busybox` 的最小诊断归档启动时，`--install` 逐条报 `busybox: /usr/bin/[: No such file or directory` 等错误；补上这四个目录后静默成功。这解释了目录 mtime 为何是更早的 2025-11-10（脚手架先建好，后来才逐个放脚本与 busybox）。

### 1.5 时间线：归档里的"施工记录"

| UTC 时间 | 出现的东西 |
|---|---|
| 2025-11-10 15:11:52 | `sbin`、`usr`、`usr/bin`、`usr/sbin` 四个脚手架目录 |
| 2026-07-16 07:32–07:33 | 五个微型封装：`l`、`la`、`ll`、`cls`、`p` |
| 2026-07-20 07:32 | `etc/passwd`、`etc/group` |
| 2026-07-22 14:40–17:27 | `jsexec`、`about`、`fetch_articles` |
| 2026-07-23 15:23 | `curl` 兼容层 |
| 2026-07-24 12:15–13:00 | `var`、`www`、`index.html`、`cgi-bin` |
| 2026-07-28 14:42 / 14:59 | `status.cgi`、`blog` |
| 2026-07-29 01:48–16:13 | `etc/hosts`、`init`、`comment`、`show`、`open`、`list` |
| 2026-07-30 01:14 / 04:22 | `mdhl`、`busybox` |
| 2026-08-07 18:58–18:59 | `mount_host`、`umount_host` |
| 2026-08-15 07:10–07:12 | 根目录与 `connector`（最新文件；mtime 比根目录还晚 1 分 45 秒，说明根目录时间戳之后仍在改它） |

时间线读起来很像真实迭代：2025 年 11 月先建好空目录脚手架；2026 年 7 月中旬起陆续加入终端小工具、`jsexec`、博客阅读与状态页；7 月 30 日出现 `mdhl` 与（可能是重新构建的）`busybox`；最后是 8 月的 hostfs 与 P2P `connector`。mtime 只反映最后一次写入/构建，不能当作各功能首次出现时间；所有时间戳都是归档生成时写入的 mtime，归档本身没有签名或版本字段。

---

## 2. 启动：从 `/init` 到交互终端

### 2.1 引导时序

```
宿主页面 index.html
  ├─ fetch("initramfs.cpio") → ArrayBuffer（:383）
  ├─ gateway = fetchInternetGateway(network, {gatewayIp:"10.0.2.2", forceHttps:true, execPort:20728, ...})（:398-406）
  ├─ devices = [ttyConsole, entropyDevice(), ethernetDevice(network), (hostfs 时) fileSystemDevice(hostfs.fs,{tag:"hostfs",cache:true})]（:419-426）
  └─ spawnMachine({cpus: Math.min(8, hardwareConcurrency), cmdline:"quiet", devices, initcpio})（:429-434）
        │
        ▼
  @tombl/linux：vmlinux.wasm（wasm32 Linux 7.1.5）在 Web Worker 中启动；cmdline 实际为 "console=hvc0 quiet"
        │  内核预建 /dev(0755) 与 /root(0700)；解包 gzip+newc 到 rootfs
        ▼
  /init（PID 1，`#!/bin/busybox sh`）
   1. /bin/busybox --install -s            → 378 个 applet 符号链接
   2. mkdir /dev /proc /sys /tmp /home；chmod 1777 /tmp
   3. mount proc/sysfs/devtmpfs；mkdir /dev/pts；mount devpts
   4. hostname Mayx-Blog；export PS1/TZ=CST-8/PATH/HOME
   5. ip link set lo up；找第一个非 lo 网卡（eth0）；设 10.0.2.15/24 + 默认路由 10.0.2.2；写 /etc/resolv.conf
   6. blog                                   → 彩色帮助横幅（就是启动画面）
   7. httpd -h /var/www/html                → 0.0.0.0:80 守护进程
   8. cd /root
   9. while true; do setsid cttyhack sh </dev/hvc0 >/dev/hvc0 2>&1; done
        │
        ▼
   xterm.js 终端（hvc0）出现提示符：
   ╭─root@Mayx-Blog [16:30] [~]
   ╰─# 
```

### 2.2 `init` 逐行

文件 `init` 888 B / 35 行，`#!/bin/busybox sh`（此时 `/bin/sh` 还不存在，必须直接点 busybox 的 `sh` applet）。

| 行 | 内容 | 作用 / 备注 |
|---:|---|---|
| 1 | `#!/bin/busybox sh` | 内核以脚本方式启动 `/init`；实机 `ps` 显示 PID 1 `{init} /bin/busybox sh /init` |
| 3 | `/bin/busybox --install -s` | 生成 378 条 symlink；必须在 `/tmp` 存在之前执行也可以（它不需要 /tmp） |
| 5 | `mkdir -p /dev /proc /sys /tmp /home` | `/dev` 已由内核建好，`mkdir -p` 无害；创建 `/proc`、`/sys`、`/tmp`、`/home` |
| 6 | `chmod 1777 /tmp` | 粘滞位 + 全权限；脚本的临时文件、`/tmp/articles` 缓存都在这里 |
| 7–9 | `mount -t proc proc /proc`；`mount -t sysfs sysfs /sys`；`mount -t devtmpfs devtmpfs /dev` | 实测 `/proc/mounts` 对应为 `proc /proc proc rw,relatime 0 0` 等 |
| 10–11 | `mkdir -p /dev/pts`；`mount -t devpts devpts /dev/pts` | 实测挂载选项为 `rw,relatime,mode=600,ptmxmode=000` |
| 12 | `hostname Mayx-Blog` | 同时影响 `/proc/sys/kernel/hostname`、`uname -n`、`status.cgi` 的 `hostname`、`\h` 提示符 |
| 13 | `export PS1='\[\e[32m\]╭─\[\e[1;32m\]\u@\h \[\e[0m\][\A] \[\e[1;31m\][\[\e[33m\]\w\[\e[1;31m\]]\n\[\e[0;32m\]╰─\[\e[0m\]\$ '` | 绿色双行框线提示符；`\u@\h`、`\A`（24h HH:MM）、`\w`；实测 `╭─root@Mayx-Blog [16:30] [~]` / `╰─# ` |
| 14 | `export TZ=CST-8` | POSIX TZ 符号相反：CST-8 = UTC+8（中国标准时间）。实测终端提示 `[16:30]` 对应 UTC 08:30 |
| 15 | `export PATH=/bin:/sbin:/usr/bin:/usr/sbin` | 四类安装目录都在 PATH；`httpd`、`awk`、`wget`、`ip` 等才能直接按名字调用 |
| 16 | `export HOME=/root` | 实机 `pwd`=`/root`、提示符 `[~]`；`/root` 由内核预建（见 2.4） |
| 18 | `ip link set lo up` | 回环网卡；实测 `lo` 为 `127.0.0.1/8`、`state=unknown` |
| 19 | `ifc=$(ls /sys/class/net 2>/dev/null \| grep -v '^lo$' \| head -n1)` | 动态选取第一个非 lo 网卡；实测 `/sys/class/net` 下为 `eth0`、`lo` |
| 20–24 | 有网卡时：`ip link set "$ifc" up`；`ip addr add 10.0.2.15/24 dev "$ifc"`；`ip route add default via 10.0.2.2 dev "$ifc"`；`echo "nameserver 10.0.2.2" > /etc/resolv.conf` | 静态地址，不用 DHCP；与宿主网关 `10.0.2.2` 配套（`fetch-network.js:626-645`、`index.html:399-403`） |
| 25–27 | 无网卡时：`echo "[net] 未找到网卡，网络不可用"` | 唯一的中文网络错误提示 |
| 29 | `blog` | 输出整块彩色帮助作为启动横幅（实测启动画面就是它）；见 §4.2 |
| 30 | `httpd -h /var/www/html` | BusyBox httpd，不 `&` 也会自行 daemonize；实测 `/usr/sbin/httpd` 进程、监听 `0.0.0.0:80`；见 §5 |
| 31 | `cd /root` | 进入 root 家目录 |
| 33–35 | `while true; do setsid cttyhack sh </dev/hvc0 >/dev/hvc0 2>&1; done` | 每轮新建会话、抢占 `/dev/hvc0` 为控制终端并 exec `sh`；shell 退出后循环重新拉起（兜底"永不退出"）。实测 `sh` PID 57，`ps` 里看不到 `setsid`/`cttyhack`（已 exec 成 sh） |

**为何 `init` 用 `#!/bin/busybox sh` 而其余脚本用 `#!/bin/sh`？** 因为内核执行 `/init` 时 `/bin/sh` 尚未由 `--install -s` 创建；等脚本们运行时 `/bin/sh -> /bin/busybox` 已就位。实测 `/bin` 的 88 条链接包括 `sh`、`hush` 等；`[`、`[[` 则落在 `/usr/bin`。

### 2.3 实测启动快照（Node 22.22.2 + vendor/linux，cpus:2，无 hostfs 设备）

- `spawnMachine` 约 80–100 ms 返回；从启动到出现 `╰─` 提示符两次实测约 **8.1 s / 9.7 s**（仅本机 Node 样本；浏览器/不同核数会变，不是固定性能指标）。
- 启动画面就是 `blog` 的彩色帮助（完整内容见 §4.2），紧接着提示符。
- `/proc/cmdline`：`console=hvc0 quiet`
- `/proc/version`：`Linux version 7.1.5 (nixbld@localhost) (clang version 19.1.7, LLD 19.1.7) # SMP 1970-01-01 00:00:00 UTC`
- `uname -s -n -r -m`：`Linux Mayx-Blog 7.1.5 wasm`
- `uname -a`：`Linux Mayx-Blog 7.1.5 # SMP 1970-01-01 00:00:00 UTC wasm GNU/Linux`
- `/proc/mounts` 实测：
  ```
  rootfs / rootfs rw 0 0
  proc /proc proc rw,relatime 0 0
  sysfs /sys sysfs rw,relatime 0 0
  devtmpfs /dev devtmpfs rw,relatime 0 0
  devpts /dev/pts devpts rw,relatime,mode=600,ptmxmode=000 0 0
  ```
  启动后没有 `/mnt/host` 挂载项（只有执行 `mount_host` 才会出现）。
- `ps`（节选，原样）：
  ```
  PID   USER     TIME  COMMAND
      1 root      0:03 {init} /bin/busybox sh /init
      2 root      0:00 [kthreadd]
      ...
     56 root      0:00 httpd -h /var/www/html
     57 root      0:01 sh
    108 root      0:00 ps
  ```
- `netstat -ltn`：`tcp 0 0 0.0.0.0:80 0.0.0.0:* LISTEN`；随后 BusyBox 提示 `netstat: /proc/net/tcp6: No such file or directory`（内核未提供 tcp6 文件，不影响监听）。
- `/proc/cpuinfo` 极简：两行 `processor       : 0`、`processor       : 1`（之间/之后空行），无 model name 等字段；所以 `grep -c "^processor"` 正好等于 vCPU 数。
- `/proc/filesystems` 含 `nodev virtiofs`（hostfs 的底层文件系统类型已在内核中）。
- `/dev`（devtmpfs，`ls -la /dev | head -n 30` 所见）含 `console`、`full`、`fuse`、`hwrng`、`kmsg`、`null`、`ptmx`、`pts/`、`hvc0…hvc7`、`ptya0…` 等；`hvc0` 即 virtio console 的 tty。

### 2.4 一个容易漏掉的细节：`/root` 与 `/dev` 不在归档里

25 个文件 + 11 个目录里**没有** `./root`、`./dev`、`./home`、`./tmp`、`./proc`、`./sys`。但实机 `ls -la /`（启动后）有 `dev`、`home`、`proc`、`root`、`sys`、`tmp`。

为区分"内核预建"与"`init` 创建"，我基于同一枚 `/bin/busybox` 做了一个诊断 initramfs：`/init` 第一条命令只做 `/bin/busybox ls -la /`，在 `--install`、`mkdir`、`mount` 之前就打印根目录。结果：

```
STAGE0-before-install
total 64
drwxr-xr-x    9 501      20               0 Dec 15 08:33 .
...
drwxr-xr-x    2 0        0                0 Dec 15 08:33 dev
drwxr-xr-x    2 501      20               0 Dec 15 08:33 etc
-rwxr-xr-x    1 501      20             726 Dec 15 08:33 init
drwx------    2 0        0                0 Dec 15 08:33 root
drwxr-xr-x    2 501      20               0 Dec 15 08:33 sbin
...
```

结论：**@tombl/linux 内核在运行 `/init` 之前就已经创建了 `/dev`（drwxr-xr-x root:root）与 `/root`（drwx------ root:root）**；`/home`、`/tmp`、`/proc`、`/sys` 则由 `init:5` 的 `mkdir -p` 创建。这与 Linux 启动时提前准备控制台设备与 root 家目录的行为一致。注意诊断归档是我用 bsdcpio 临时打的，其他文件显示为构建机 uid 501/gid 20，与正式归档的 root:root 无关。

---

## 3. `/bin/busybox`：1.23 MB 的 WASM 多调用二进制

### 3.1 身份

| 项 | 值 |
|---|---|
| 路径 / 大小 | `/bin/busybox`，1,230,518 B，归档最大文件（96.97% 的常规文件字节） |
| SHA-256 | `f772c352356483bbe0a44eb07b1f156df8e88920ae3d0325f38026be0ba6df9c` |
| `file` | `WebAssembly (wasm) binary module version 0x1 (MVP)` |
| 前 8 字节 | `00 61 73 6d 01 00 00 00`（`\0asm`，版本 1） |
| 自报版本 | `BusyBox v1.38.0.git (1980-01-01 00:00:00 UTC)`（data 段 `0x126b8`；运行时 `busybox` 无参数也打印同一行） |
| 性质 | BusyBox 多调用用户态程序（multi-call binary），编译目标 **wasm32 + Linux syscall ABI**，不是 WASI，不是 ELF |

它不是普通的 x86/ARM 静态 busybox，也不能直接丢给 wasmtime/WASI 运行：它的 4 个导入项都是 @tombl/linux 的私有 ABI（见 3.2），只有该内核（或其兼容实现）能提供 `env.memory` 与 `linux.*` 函数。

### 3.2 导入 / 导出 / 内存 / 特性（`wasm-objdump -x`）

**导入（Import[4]）**

| 导入项 | 类型 | 说明 |
|---|---|---|
| `env.memory` | memory[0]：initial=**135** pages，max=**65536** pages，**shared** | 135 × 65,536 = **8,847,360 B**（8.4375 MiB）；最大 4 GiB；与内核共享同一线性内存 |
| `linux.syscall` | func[0]，sig=16：`(i32,i32,i32,i32,i32,i32,i32)→i32` | 7 个 i32：syscall 号 + 6 个参数 → i32 返回值；由内核实例的 `syscall` 导出转发 |
| `linux.get_thread_area` | func[1]，sig=10：`()→i32` | 线程局部存储相关；由内核 `get_thread_area` 提供 |
| `linux.copy_siginfo` | func[2]，sig=2：`(i32)→i32` | 信号 siginfo 复制；由内核 `copy_siginfo` 提供 |

**导出（Export[2]）**

| 导出 | 内容 |
|---|---|
| `_start` | func[5]（入口） |
| `__indirect_function_table` | table[0]，`funcref`，initial=**789**，max=789 |

**其他段**

- **Start function**：func[4]（模块实例化时自动运行，作为初始化/构造）。
- **Table[1]**：table[0] initial=789、max=789；**Elem[1]**：active，table=0，count=**786**，init i32=3，即把 786 个函数引用填入槽位 3…788（BusyBox 的函数指针/跳转表）。
- **Tag[1]**：tag[0] sig=3 `(i32)→nil`（Wasm 异常处理；`target_features` 明确含 `exception-handling`）。
- **Global[2]**：global[0] i32 mutable，init `0x800000`（8,388,608，紧邻 8 MiB；很可能是栈顶指针）；global[1] i32 mutable，init 0（用途未从二进制证实）。
- **Type[74]**、**Function[3467]**（即 3467 个函数体；含 libc 与 378 个 applet）。
- **Code section**：1,046,472 B（占文件 85.04%），3467 个函数；最大单个函数 func[824] 7,292 B，其次 func[2668] 6,561 B、func[3080] 6,128 B。
- **Data[2]**：两个 **passive** 段（flags=1），分别为 **177,615 B** 与 **504 B**；合计 178,127 B（含段头，占文件 14.48%）。被动段意味着不由 wasm 引擎自动加载，而由模块内代码（libc/启动代码）用 `memory.init` 之类指令在运行时装入；具体装载代码未逐指令反编译。
- **Custom "target_features"**（177 B）列出 10 项：`atomics`、`bulk-memory`、`bulk-memory-opt`、`call-indirect-overlong`、`exception-handling`、`multivalue`、`mutable-globals`、`nontrapping-fptoint`、`reference-types`、`sign-ext`。
- **没有 name 段**：除 `_start` 外看不到函数名，只有自定义 `target_features`；因此无法从二进制直接读取编译器/源码路径/config 名称。

**段大小占比**

| 段 | 字节 | 占比 |
|---|---:|---:|
| Code | 1,046,472 | 85.04% |
| Data（payload 178,119 + 段头） | 178,127 | 14.48% |
| Function（签名索引） | 3,469 | 0.28% |
| Elem | 1,577 | 0.13% |
| Type | 510 | 0.04% |
| 其他（import 80、export 38、custom 177 等） | — | 余下 |

### 3.3 数据段与 applet 表

自己写 Python 解析 data section，两个 passive 段的原始字节已导出为 `.work/initramfs/seg0.bin`、`seg1.bin`。

- **seg0（177,615 B）**：开头 0x00–0x4d 是一小段非 ASCII 的查表数据（`ff d4 88 d4 e4 d3 e6 dc…`），之后是大段可读字符串（ANSI 序列片段、格式化串、错误信息、帮助文本、月份/星期名等）。用 `strings -n 4` 从整个 wasm 可抽出 12,221 行可读串（含代码段里的噪声），里面能看到：
  - `syslogd started: BusyBox v1.38.0.git`（`0x002078`）
  - `SERVER_SOFTWARE=busybox httpd/1.38.0.git`（`0x020b2`）
  - `tar (busybox) 1.38.0.git`
  - `BusyBox is copyrighted by many authors between 1998-2015.`（`0x0111e3`）
  - `Usage: busybox [function [arguments]...]`（`0x01126c`）
  - `/etc/busybox.conf`（`0x0237b6`，SUID 配置文件路径；不表示归档里有这个文件）
  - `httpd.conf`、`/cgi-bin/index.cgi`、`Authorization:`、`HTTP/1.1 200 OK` 等 httpd/wget 相关串
  - 在全部可读串里**搜不到** `mabbs`、`10.0.2`、`jsexec`、`mayx`、`raw.githubusercontent` 等项目专有串——确认 busybox 是通用上游代码，项目逻辑全在文本脚本里。
- **Applet 名表**：位于 seg0 `0x1aa5a` 起，最后一个名字的结尾 NUL 在 `0x1b471`（下一字节 `0x1b472` 已是填充区），共 **378** 个 NUL 分隔的名字。表以 `[\0[[\0acpid\0add-shell\0addgroup\0adduser\0adjtimex\0arch\0arp\0arping\0ascii\0awk\0…` 开头，以 `…xargs\0xxd\0xz\0xzcat\0yes\0zcat\0zcip\0` 结尾。提取文件：`.work/initramfs/applets.txt`。
- 表后紧跟 378 个 little-endian u32（从 `0x1b480` 起），值域 24–756、多数连续递增；推测是按 applet 索引的 usage 偏移/长度表（未解码验证）。

**运行时验证**：在 Node 实机中执行 `/bin/busybox --list > /tmp/bb_list`，得到 **378 行 / 2,583 B**，与静态提取的 378 个名字**顺序、内容完全一致**。因此这些不是"可能编译进去的候选"，而是真实启用的 applet 清单。

### 3.4 378 个 applet 与它们的落点

`init:3` 的 `/bin/busybox --install -s` 会遍历 applet 表，按每个 applet 的安装位置创建指向 `/bin/busybox` 的符号链接。实机统计与映射（完整 378 条映射见 `initramfs.json → busybox.applets_by_install_dir`）：

| 目录 | applet 数 | 运行时 `ls` 项数 | 代表 applet |
|---|---:|---:|---|
| `/bin` | 88 | 107（88 链接 + 19 真实文件） | `sh`、`hush`、`cat`、`grep`、`sed`、`mount`、`umount`、`mktemp`、`date`、`echo`、`uname`、`hostname`、`chmod`、`mkdir`、`ps`、`ls`、`kill`、`rm`、`cp`、`mv`、`tar`、`gzip`、`vi`、`netstat`、`ping`、`cttyhack` 等 |
| `/sbin` | 63 | 63 | `ip`、`ifconfig`、`route`、`fdisk`、`blkid`、`arp`、`depmod`、`fsck`、`getty`、`halt`、`insmod`、`losetup`、`mdev`、`klogd`、`sysctl` 等 |
| `/usr/bin` | 173 | 173 | `[`、`[[`、`awk`、`wget`、`cut`、`tail`、`head`、`tr`、`printf`、`wc`、`find`、`test`、`clear`、`setsid`、`free`、`top`、`telnet`、`nc`、`nslookup`、`ssl_client`、`xxd`、`unzip` 等 |
| `/usr/sbin` | 54 | 54 | `httpd`、`adduser`、`addgroup`、`chpasswd`、`chroot`、`crond`、`ftpd`、`i2cdetect`…`i2ctransfer`、`loadfont`、`ntpd`、`tftpd`、`udhcpd` 等 |
| **合计** | **378** | **378 条链接** | 378 个 applet 全部安装成功，无冲突；归档里的脚本名（`about`、`blog`、`curl`、`show` 等）与 applet 名不重叠 |

几个与脚本/桌面强相关的解析路径：

| 命令 | 实际路径 | 用在哪 |
|---|---|---|
| `sh` | `/bin/sh -> /bin/busybox` | 所有 `#!/bin/sh` 脚本、`cttyhack sh` |
| `awk` | `/usr/bin/awk` | `mdhl` 的 `#!/usr/bin/awk -f`；`status.cgi` 内存/网络解析 |
| `wget` | `/usr/bin/wget` | `about`、`jsexec`、`show`、`comment`；也是 `curl` 封装最终 exec 的对象 |
| `httpd` | `/usr/sbin/httpd` | `init:30` |
| `ip` | `/sbin/ip` | `init:18-23`、`connector:37-39`、`status.cgi` 的 awk 子进程 |
| `mount` / `umount` | `/bin/mount`、`/bin/umount` | `init:7-11`、`mount_host:9`、`umount_host:3` |
| `mktemp` | `/bin/mktemp` | `jsexec:9` |
| `setsid` / `cttyhack` | `/usr/bin/setsid`、`/bin/cttyhack` | `init:34` |
| `clear` / `ps` | `/usr/bin/clear`、`/bin/ps` | `cls`、`p` 封装 |
| `cut`/`tail`/`head`/`tr`/`printf`/`wc`/`find`/`test`/`[` | `/usr/bin/*` | `connector`、`list`、`show`、`status.cgi`、`mdhl` 等 |

> BusyBox 的 applet 集也解释了项目"轮子"选择：没有 `curl` 所以有 `bin/curl` 翻译层；没有 `bash`，所以注释特别提到 busybox ash 的 heredoc 解析坑（`comment:37`）；`awk` 足够强，于是 `mdhl` 与 `status.cgi` 的解析都用 awk。

### 3.5 它在 @tombl/linux 里如何被运行

宿主仓库 `vendor/linux` 是 npm 包 `@tombl/linux@0.0.0-5220715e`（`vendor/linux/package.json`），提供 `vmlinux.wasm`（4,324,823 B）与 JS 运行时。与本报告直接相关的证据：

- **内核侧加载器**：`strings vendor/linux/vmlinux.wasm` 可读到 `arch/wasm/kernel/binfmt_wasm.c`（以及 `arch/wasm/kernel/process.c`、`remote_vm.c`、`setup.c` 等 12 条 `arch/wasm/` 源文件路径），与 runtime 报告对 `binfmt_wasm` 的识别一致——内核把 `\0asm` 开头的文件当作可执行程序接入 Linux 进程模型（细节见 `runtime.md` §3.5）。下面只列与 busybox 直接相关的宿主 JS 导出。
- `vendor/linux/dist/wasm.js:3-8`：允许的用户模块导入白名单恰好是 `env\0memory\0memory`、`linux\0syscall\0function`、`linux\0get_thread_area\0function`、`linux\0copy_siginfo\0function` 四项——与 busybox 的导入表一一对应。
- `vendor/linux/dist/worker.js:47-53`：`call_start()` 取 `instance.exports._start`，调用 `_start()`；若 `_start` 直接返回到这里，抛 `Error("_start reached the end without exiting")`。
- `vendor/linux/dist/worker.js:55-78`：`create_instance(context)` 用 `new WebAssembly.Instance(context.module, { env:{memory:context.memory}, linux:{ syscall: (nr,arg0..arg5)=>kernel_instance.exports.syscall(...), get_thread_area: ..., copy_siginfo: ... } })` 实例化用户模块。`syscall` 包装里若 `instance !== original_instance`（内核在系统调用中切换到另一个用户实例，如 fork/exec），则 `call_entry=call_start` 并抛 `HALT_USER` 跳出旧实例。这解释了为什么 BusyBox 的 `fork/exec` 能在 WASM 里成立：每个用户进程是一个 wasm 实例，共享内核线性内存，并通过 `linux.syscall` 回到内核。
- 宿主 `index.html:164` 从 `vendor/linux/dist/index.js` 导入 `consoleDevice, entropyDevice, spawnMachine, ethernetDevice, ethernetNetwork, fileSystemDevice`；`:364` 把 xterm 的 stdin/stdout 包成 `ttyConsole = consoleDevice(stdin, stdout)`，`:370` 在 fit 时 `ttyConsole.resize(term.cols, term.rows)`。
- 因此 `/bin/busybox` 不需要也不能被浏览器单独实例化：它由内核 loader 当作可执行文件读入并 `new WebAssembly.Instance`。实机 `echo`、`awk`、`wget`、`httpd` 正常执行就是端到端证据。

> 更深的内核/设备细节见队友的 `runtime.md`；这里只保留"busybox 如何被跑起来"的必要链路。

### 3.6 版本与可复现构建线索

- BusyBox 版本 `v1.38.0.git`，构建时间被写成 `1980-01-01 00:00:00 UTC`（epoch 附近），与内核 `# SMP 1970-01-01 00:00:00 UTC` 一样明显是**可复现构建**里固定时间戳的做法；真实构建日期不可从二进制得出。
- 内核 `/proc/version` 给出 `(nixbld@localhost) (clang version 19.1.7, LLD 19.1.7)`；busybox 的 `target_features`（exception-handling、multivalue、reference-types、atomics 等）表明也是较新的 clang/LLVM wasm 工具链产物，但**二进制中没有编译器串**，不能断言与内核同一版本。
- 二进制中无 `wasi`、`musl`、`glibc`、`clang`、`LLVM` 字样；`env.memory` 是导入而非定义，说明 libc/运行时被静态链接进模块并由内核共享内存，但具体 libc 来源未在二进制中标注。

---

## 4. 命令逐个体检

### 4.1 总表

| 命令 | 文件（行数） | 一句话功能 | 宿主调用 | 网络端点（经 10.0.2.2 网关） | 读写文件 |
|---|---|---|---|---|---|
| `blog` | `bin/blog`（31） | 彩色帮助 / 启动横幅 | — | — | — |
| `about` | `bin/about`（3） | 打印博客 `humans.txt` | — | `http://mabbs.github.io/humans.txt` | — |
| `fetch_articles` | `bin/fetch_articles`（16） | 取文章索引，写缓存 | `fetch('https://mabbs.github.io/search.json')` | 宿主页面直连 `mabbs.github.io`（HTTPS） | 写 `/tmp/articles` |
| `list [N]` | `bin/list`（40） | 每页 10 条列出文章 | 经 `fetch_articles` | 同上（缓存缺失时） | 读 `/tmp/articles` |
| `show N` | `bin/show`（36） | 取原始 Markdown 并高亮 | —（`mdhl` 为本地 awk） | `http://raw.githubusercontent.com/Mabbs/mabbs.github.io/refs/heads/master/_posts/<date>-<slug>.md`（网关升级 HTTPS） | 读 `/tmp/articles`；管道给 `mdhl` |
| `open N` | `bin/open`（39） | 让宿主浏览器新标签打开文章 | `window.open(fullUrl)` | 无 guest 网络请求；新标签由浏览器直达 `https://mabbs.github.io<url>` | 读 `/tmp/articles` |
| `comment N` | `bin/comment`（69） | 取 Gitalk 对应 GitHub Issue 评论 | 两段内联 JS 解析 JSON（`issues[0].comments_url` 等） | `http://api.github.com/repos/Mabbs/mabbs.github.io/issues?labels=…`，再 `http://api.github.com/.../comments`；均带硬编码 Basic 头 | 读写 `/tmp/articles`、`/tmp/issues.json`、`/tmp/comments.json`、`/tmp/_comment_*.js` |
| `jsexec` | `bin/jsexec`（14） | stdin JS → 宿主执行 → stdout | `evalJS(src)` 间接 eval | `http://10.0.2.2:20728/`（POST，非代理） | 临时文件 `mktemp` |
| `curl …` | `bin/curl`（36） | curl 参数 → wget 参数，exec wget | — | 任意被代理 URL | `-o FILE` → `wget -O FILE` |
| `mdhl` | `bin/mdhl`（261） | awk Markdown → ANSI 高亮 | — | — | stdin/stdout |
| `connector [TOKEN]` | `bin/connector`（82） | 生成/接受 WebRTC 信令 token；重配 eth0 | `showLocalSdp()` / `connectToPeer('<token>')` | `http://10.0.2.2:20728/`（POST）；数据面走 WebRTC DataChannel，不经网关 | 无 |
| `mount_host` | `bin/mount_host`（10） | 选本地文件夹并挂到 `/mnt/host` | `window.mountHostFolder()` | `http://10.0.2.2:20728/` | `mkdir -p /mnt/host`；挂载 virtiofs tag `hostfs` |
| `umount_host` | `bin/umount_host`（12） | 卸载 `/mnt/host` 并解绑 | `window.unmountHostFolder()` | 同上 | `umount /mnt/host` |
| `l` / `la` / `ll` | `bin/l`、`bin/la`、`bin/ll`（各 2） | `ls -CF` / `ls -la` / `ls -l` | — | — | — |
| `cls` | `bin/cls`（2） | `exec /bin/busybox clear` | — | — | — |
| `p` | `bin/p`（2） | `exec /bin/busybox ps "$@"` | — | — | — |

### 4.2 引导与帮助：`blog` / `about`

**`blog`（1,288 B，31 行）** 不是"打开博客"，而是纯粹的彩色帮助文本；`init:29` 无参数调用它，所以每次启动都会先在终端打印整块横幅。它定义了 6 个 ANSI 变量（RED/GREEN/YELLOW/CYAN/BOLD/RESET，`blog:5-10`），用 `printf "${...}"` 输出；BusyBox `printf` 会解释变量里的 `\033`。内容（`:12-31`）：

```
========================================
  Mayx Blog Command Line Tool
========================================

可用命令：

  blog        显示此帮助信息

  list [N]    列出博客文章
              N为页数，每页显示10篇文章

  show N      查看第N篇文章的Markdown内容
              N为list命令显示的序号

  open N      在浏览器中打开第N篇文章

  comment N   获取第N篇文章的评论

  about       显示博客信息

示例：
  list 5      列出第5页的博客文章
  show 1      查看第1篇文章内容
  open 3      在浏览器打开第3篇文章

========================================
```

**`about`（104 B，3 行）**：

```sh
#!/bin/sh
wget -qO - http://mabbs.github.io/humans.txt || echo "Error: 无法获取 humans.txt"
echo ""
```

- 直接 `wget -qO -` 把 `humans.txt` 打到 stdout；失败才打印中文错误；最后总补一个空行。
- 宿主网关 `forceHttps:true`（`index.html:402`、`fetch-network.js:632`）把访客的 `http://` 升级成 HTTPS 再取，所以脚本写 `http://` 也能工作（`show:2` 注释明说"明文 http 由网关升级 https"）。
- 2026-12-15 实测 `https://mabbs.github.io/humans.txt` 返回作者/致谢/站点信息（`Name: Mayx`、`GitHub: Mabbs`、`Built with: Jekyll`、`Last update: 2026-12-07` 等），所以 `about` 实际打印的是这张 ASCII 信息卡。

### 4.3 博客阅读流水线：`fetch_articles` → `list` / `show` / `open` / `comment`

#### 4.3.1 缓存 `/tmp/articles` 与 `fetch_articles`

`fetch_articles`（547 B，16 行）：

```sh
echo "正在获取文章列表..."
jsexec > /tmp/articles <<'JSEOF'
fetch('https://mabbs.github.io/search.json')
  .then(raw => raw.json())
  .then(raw => {
    var posts = Array.isArray(raw) ? raw : (raw.posts || []);
    var lines = '';
    for (var i = 0; i < posts.length; i++) {
      lines += (i + 1) + '|' + (posts[i].date || '') + '|' + (posts[i].url || '') + '|' + (posts[i].title || '') + '\n';
    }
    return lines;
  })
JSEOF
```

- "正在获取文章列表..." 由 guest 的 `echo` 打到终端；`jsexec` 的 stdout 被重定向到 `/tmp/articles`。JS 在**宿主页面**里执行 `fetch('https://mabbs.github.io/search.json')`（页面全局 `fetch`，不是 guest 网络），`evalJS` 会 `await` 这个 Promise 并 `String()` 成多行文本。
- 兼容两种 schema：顶层数组直接用；否则取 `raw.posts`。缺字段用空串。
- 每行格式固定：`序号|日期|URL|标题\n`，序号从 **1** 开始，等于数组下标 + 1（最新在前）。
- 实测 2026-12-15 的 `search.json`：**JSON 数组，184 项，1,535,993 B**。每项含 `title`、`category`、`tags`、`url`、`date`、`content`（全文）等；脚本只取 4 个字段，所以真正写入 `/tmp/articles` 的只有 184 行、约十几 KB。首尾两条样例（字段原值）：
  - #1：`date='2026/12/01'`、`url='/2026/12/01/ai.html'`、`title='最近使用AI的经历和感受'`
  - 最后一条 #184：`date='2015/02/23'`、`url='/2015/02/23/diary.html'`、`title='2015.2.23日记'`
- 缓存策略：`if [ ! -s /tmp/articles ]; then fetch_articles; fi`，`list:15-17`、`show:10-12`、`open:12-14`、`comment:11-13` 四处相同。`-s` 表示"存在且非空"；没有过期时间，`/tmp` 是 tmpfs，重启即清空。想手动刷新可 `rm /tmp/articles`。
- **失败语义**：宿主 `evalJS` 把任何 JS 异常/拒绝都变成普通字符串 `"Error: ..."`，HTTP 仍是 200（`fetch-network.js:78-86,193-200`）。此时 `jsexec` 退出码为 wget 的 0，`/tmp/articles` 会写入一行不含 `|` 的 `Error: ...`。后续 `list` 的 `while IFS='|' read num date url title` 会把整行当 `num`，数值比较 `[ "$num" -gt … ]` 遇到非数字；缓存也不会再自动刷新。未在真实网络失败场景下实测具体报错文本，但机制上这是可预见的脆弱点。

#### 4.3.2 `list [N]`（1,079 B，40 行）

- 颜色变量：RED/GREEN/YELLOW/BLUE/CYAN/BOLD/RESET（`:5-12`）。
- 先按需 `fetch_articles`；`N=${1:-1}`；`case "$N" in *[!0-9]*)` 拒绝非数字并打印 `错误: 页数必须是数字: <N>`，`exit 1`（`:19-25`）。
- 遍历 `/tmp/articles`：`if [ "$num" -gt "$((($N-1)*10))" ] && [ "$num" -le "$((($N-1)*10+10))" ]`，即第 N 页显示序号 `(N-1)*10+1 … N*10`；`total_posts=$num` 每次覆盖，循环结束即最后一篇的序号。
- 行格式（`:32-33`）：`printf "${YELLOW}%s${RESET}. [${CYAN}%s${RESET}] ${BOLD}%s${RESET}\n" "$num" "$date" "$title"` → 例如 `1. [2026/12/01] 最近使用AI的经历和感受`（序号黄、方括号内日期青、标题粗体）。
- 页脚（`:38-39`）：`总共 184 篇文章，当前第 1 页，共 19 页`（`($total_posts+9)/10` 向上取整），并提示 `使用 show N 查看，open N 在浏览器打开，comment N 获取评论。`
- 边界（静态推演）：`list 0` 不报错但不显示任何行（`num > -10 && num <= 0` 无解），页脚显示当前第 0 页；超过总页数同理只显示页脚；带前导零的 `08`/`09` 在 ash 算术里可能被当八进制，属未实测边角。

#### 4.3.3 `show N`（965 B，36 行）

```sh
N=$1
... 在 /tmp/articles 里找 num=N，取出 adate、aurl、atitle；找不到 → "错误: 找不到第 $N 篇文章"; exit 1
echo "标题: $atitle"
echo "日期: $adate"
echo "========================================"
echo ""
dateDash=$(echo "$adate" | tr '/' '-')
slug=$(echo "$aurl" | sed 's#.*/##; s/\.html$//')
mdUrl="http://raw.githubusercontent.com/Mabbs/mabbs.github.io/refs/heads/master/_posts/${dateDash}-${slug}.md"
wget -qO - "$mdUrl" | mdhl || echo "Error: 无法获取 $mdUrl"
echo ""
```

- 拼 URL 规则：日期 `/`→`-`；URL 取最后一段并去掉 `.html`；最终 `_posts/<YYYY-MM-DD>-<slug>.md`。
- 实测 #1：`adate=2026/12/01` → `dateDash=2026-12-01`；`aurl=/2026/12/01/ai.html` → `slug=ai`；URL = `http://raw.githubusercontent.com/Mabbs/mabbs.github.io/refs/heads/master/_posts/2026-12-01-ai.md`。宿主侧直接请求该 HTTPS URL：**HTTP 200，15,259 B**（`raw.githubusercontent.com` 的 URL 经网关 `forceHttps` 升级后取回；wget 默认跟随重定向）。
- 正文经管道交给 `mdhl`，不落盘；`mdhl` 是 `#!/usr/bin/awk -f`，输入来自 stdin。
- **错误提示的管道陷阱**：POSIX sh 中管道退出状态是最后一个命令。`wget … | mdhl || echo …` 的状态取决于 `mdhl`（awk 通常返回 0）；若 `wget` 失败，`mdhl` 收到空输入并正常退出，`Error: 无法获取 …` 很可能不会打印，只看到标题/日期和空正文。未在断网实机复现，但按 shell 语义成立。改成分别处理或 `set -o pipefail` 才能可靠报错。
- 依赖假设：URL 以 `.html` 结尾、日期用 `/` 分隔、slug 是纯 ASCII 且无 URL 转义需求；当前 `search.json` 的实际数据都符合。

#### 4.3.4 `open N`（946 B，39 行）

- 同样先查 `/tmp/articles`、找不到则报错退出；打印 `正在打开: $atitle`。
- 然后 heredoc 管道给 `jsexec`（`:30-38`）：

```js
var aurl = '$aurl';
var fullUrl = 'https://mabbs.github.io' + aurl;
if (window.open(fullUrl)) {
    '已打开: ' + fullUrl;
} else {
    '浏览器阻止了弹出窗口，请允许弹出窗口以打开文章';
}
```

- 关键点：只是把 `<aurl>` 拼到博客根地址，再调**宿主页面的 `window.open`**；不产生 guest 网络请求（注释 `:4`）。返回的 `WindowProxy` 为真则打印 `已打开: https://mabbs.github.io/2026/12/01/ai.html`，被拦截（返回 `null`）则打印允许弹窗提示。
- 由于 `window.open` 是在一次异步 HTTP 处理（jsexec）里执行的，通常已脱离用户手势；Chrome 等很可能拦截弹窗并提示允许——这显然是有意设计的降级路径。
- 注入面：`$aurl` 未做 JS 转义直接放进单引号字符串（`:31`）；若 `search.json` 的 `url` 含单引号/反斜杠会破坏 JS 语法。当前数据来自可信博客、纯路径，风险低但存在。
- 若 `aurl` 是绝对 URL，字符串拼接会得到错误地址；当前为 `/YYYY/MM/DD/slug.html` 相对路径。

#### 4.3.5 `comment N`（2,530 B，69 行）——最长脚本

界面：需要 N，缺参打印用法；缓存缺失先 `fetch_articles`；在 `/tmp/articles` 找 `num=N`；打印 `文章: <title>`、`URL: <url>`、40 个 `=`。

**Step 1：找 Issue（`:31-50`）**

- `:32` 硬编码 `AUTH='Basic <base64>'`（**敏感**：见 §9；base64 长 84、解码后 61 字符 = 20 字符 id + `:` + 40 字符 secret，形态像 GitHub OAuth App 的 client_id:client_secret）。注释说 GitHub API 认证头用于提升速率上限（未认证 60 次/小时）。
- `:33` `label="Gitalk,${aurl%.html}"`：去掉 `.html` 后缀；如 `/2026/12/01/ai.html` → `Gitalk,/2026/12/01/ai`。
- `:34` `issuesApi="http://api.github.com/repos/Mabbs/mabbs.github.io/issues?labels=$(echo "$label" | sed 's/ /%20/g')"`：只把空格转 `%20`，逗号与 `/` 原样留在 query 里。
- `:35` `wget -qO /tmp/issues.json --header="Authorization: $AUTH" "$issuesApi" || { echo "Error: 无法获取 issues"; exit 1; }`
- `:36-45` 为避开作者注释里提到的"busybox ash 对 `{ } | heredoc` 组合的解析坑"，用**临时文件 + 独立 here-doc** 拼 JS。发给 `jsexec` 的完整逻辑：

```js
var raw = <issues.json 原文>;
var issues = Array.isArray(raw) ? raw : [];
if (!issues.length) { ''; } else { issues[0].comments_url.replace('https://', 'http://') || ''; }
```

  - 取数组第一个 issue 的 `comments_url`，把 `https://` 换成 `http://`（仍是经网关代理 + 自动升级 HTTPS 的同一请求，只是走访客 http 代理入口）。
  - 若为空 → `未找到对应的 Issue（无评论）`，`exit 0`（`:47-50`）。
  - 若 API 返回错误对象（如 rate limit JSON `{message:…}`），`Array.isArray(raw)` 为假 → `issues=[]` → 被当作"无评论"，而不是报错。这是**失败被伪装成空评论**的边界。
- 清理 `/tmp/_comment_issues_$$.js`、`/tmp/issues.json`（`:45-46`）。

**Step 2：取评论（`:51-69`）**

- `:51` `wget -qO /tmp/comments.json --header="Authorization: $AUTH" "$commentsUrl" || { echo "Error: 无法获取 comments"; exit 1; }`
- `:53-66` 同样用临时 JS 文件把 JSON 拼成可读文本：

```js
var raw = <comments.json 原文>;
var out = '';
var cs = Array.isArray(raw) ? raw : [];
if (!cs.length) { out = '该文章暂无评论'; }
else {
    for (var i = 0; i < cs.length; i++) {
        var c = cs[i];
        out += '----\n作者: ' + (c.user && c.user.login ? c.user.login : 'unknown') + '\n时间: ' + (c.created_at || '') + '\n' + c.body + '\n';
    }
}
out;
```

- `:67` `jsexec < "$COMMENTS_JS"` 输出；`:68-69` 清理并补空行。
- 每条形如：

```
----
作者: <login>
时间: <created_at>
<body>
```

- 评论数限制：请求未带 `per_page`，GitHub REST 默认每页 30 条；评论超过 30 条时只显示第一页。issues 列表同理默认 30 条，但只取第一条。`body` 原样输出（含 Markdown 纯文本、换行），不再经 `mdhl`。
- **实测 2026-12-15**：`GET https://api.github.com/repos/Mabbs/mabbs.github.io/issues?labels=Gitalk,/2026/12/01/ai`（未带认证，宿主 curl）→ HTTP 200，返回 **1 个 issue**：`number=214`、`title='最近使用AI的经历和感受 | Mayx的博客'`、`comments=5`、`comments_url='https://api.github.com/repos/Mabbs/mabbs.github.io/issues/214/comments'`、`state=open`。脚本会把它改写成 `http://api.github.com/repos/Mabbs/mabbs.github.io/issues/214/comments` 再取评论。说明 label 规则与真实 Gitalk issue 完全对得上。
- 其余细节：固定 `/tmp/issues.json`、`/tmp/comments.json` 名称，`/tmp/_comment_*_$$.js` 用 PID 区分；没有 trap 清理信号中断；`Authorization` 头由 wget 发出，经宿主代理转发。

### 4.4 `jsexec`：guest 到宿主页面的 JS 桥

**guest 侧（`bin/jsexec`，546 B，14 行）**

```sh
#!/bin/sh
# jsexec - 在网关的 jsexec HTTP 服务上执行 JavaScript，输出结果到 stdout。
# 等价于原 /dev/jsexec 设备：把 JS 写到设备，再读取结果。
# 用法:  echo '1+2' | jsexec     或     jsexec < script.js
# 环境变量 JSEXEC_HOST / JSEXEC_PORT 可覆盖网关地址(默认 10.0.2.2:20728)。
JSEXEC_HOST="${JSEXEC_HOST:-10.0.2.2}"
JSEXEC_PORT="${JSEXEC_PORT:-20728}"

TMP="$(mktemp)"
cat > "$TMP"
wget -q -O - --post-file="$TMP" "http://${JSEXEC_HOST}:${JSEXEC_PORT}/" 2>/dev/null
RC=$?
rm -f "$TMP"
exit $RC
```

- 读 stdin 到 `mktemp` 临时文件；`wget -q -O - --post-file=<tmp>` 以 POST 把整个文件作为请求体发到 `http://10.0.2.2:20728/`；响应体（即 JS 字符串结果）写 stdout；错误吞掉（`2>/dev/null`）；返回 wget 退出码；临时文件无论成败都删（无 trap，被信号杀时可能残留 `/tmp/tmp.*`）。
- 历史彩蛋：注释说"等价于原 `/dev/jsexec` 设备"——早期版本是字符设备/伪设备，现在改成了网关上的 HTTP exec 服务（`fetch-network.js` 的注释仍叫 execPort）。默认主机 `10.0.2.2` 正是 init 配置的默认网关；端口 `20728` 与 `index.html:403` 的 `execPort: 20728` 对应。
- 环境变量可覆盖主机/端口（`JSEXEC_HOST` / `JSEXEC_PORT`），脚本里没有显式导出，但 `init:15` 的 PATH 等已导出，外部可 `JSEXEC_PORT=… jsexec`。

**宿主侧（`mabbs-linux/fetch-network.js`）**

```js
async function evalJS(src) {                                    // :78-86
  try {
    let r = (0, eval)(src);                                     // 间接 eval → 页面全局作用域
    if (r && typeof r.then === "function") r = await r;          // 支持 Promise
    return r === undefined || r === null ? "" : String(r);
  } catch (e) {
    return "Error: " + (e && e.message ? e.message : String(e));
  }
}

async function execHandler(request) {                           // :192-200
  const src = await request.text();
  const result = await evalJS(src);
  return new Response(result, {
    status: 200,
    headers: { "content-type": "text/plain; charset=utf-8" },
  });
}
```

- 注册：`fetchInternetGateway` 在 `:726` `http.serve({ host: gw.gatewayIp, port: gw.execPort }, execHandler)`；`gw.gatewayIp=10.0.2.2`、`execPort=20728`（`:627-632`），所以 exec 服务只监听网关 IP 的 20728，与 80 端口的强制 HTTPS 代理互不干扰，是**明文 HTTP**（只存在于虚拟网卡内部）。
- 语义：任意字符串 JS 表达式/语句；返回 `undefined`/`null` → 空串；Promise 会被 await；最终 `String(result)`；任何同步/异步错误 → `"Error: " + message` 文本，HTTP 状态仍 200。没有 JSON 包装、没有超时、没有沙箱、没有审计。
- 因为 `(0, eval)` 在页面全局作用域执行，guest 可以直接访问：
  - 标准 DOM/浏览器 API：`window.open`（`open`）、`fetch`（`fetch_articles` 在宿主页面取数）、`window.showDirectoryPicker`（由 `mountHostFolder` 间接用）。
  - 页面模块挂到 `window` 上的函数：`mountHostFolder`、`unmountHostFolder`（`index.html:205,233`）；`showLocalSdp`、`connectToPeer`（`webrtc-p2p.js:283-284`）。
  - 页面作用域里的 `fetch`、`btoa/atob`、`CompressionStream` 等；无法直接访问 ES module 的局部变量（如 `gateway`、`machine`），除非它们被挂到 `window`（`window.__gateway` 是之一，`index.html:408`）。
- 调用方一览（脚本里所有 `jsexec` 出现处）：
  | 调用处 | 发出的 JS（或来源） | 期望返回 |
  |---|---|---|
  | `fetch_articles:5-16` | `fetch('https://mabbs.github.io/search.json').then(...)` | 多行索引文本 |
  | `open:30-38` | `var aurl='…'; var fullUrl='https://mabbs.github.io'+aurl; window.open(...) ? '已打开: '+fullUrl : '浏览器阻止了弹出窗口，…'` | 提示文本 |
  | `comment:39-44` | `var raw=<issues>; … issues[0].comments_url.replace('https://','http://') || ''` | comments URL 或空 |
  | `comment:54-67` | `var raw=<comments>; … out;` | 格式化评论文本 |
  | `connector:48` | `showLocalSdp()` | token 行 + `P2P_LOCAL_IP=…` |
  | `connector:66` | `connectToPeer('<TOKEN>')` | answer token + IP 或 `=== 已连接 ===…` 或错误串 |
  | `mount_host:3` | `window.mountHostFolder()` | 成功 `ok`；否则中文错误/已绑定提示/`已取消选择` |
  | `umount_host:7` | `window.unmountHostFolder()` | 成功 `ok`；否则中文错误/`当前没有绑定本地文件夹` |
- **信任边界**：exec 服务对访客内任意进程开放（包括 `curl`/`wget`/`nc` 直接 POST 到 `10.0.2.2:20728`），等价于把宿主页面的 JS 执行权交给 guest。该设计不是安全沙箱；桌面展示/个人博客场景可接受，但不宜把不可信代码放进 guest 运行。同时由于 exec handler 绑定 `gw.gatewayIp`，只有虚拟链路内的 guest 能访问，外部网页无法直接连。
- 间接观察：`status.cgi` 不经过 jsexec；它直接走 httpd。`httpd` 在 guest 内，浏览器外部访问状态页需经宿主 Service Worker 反向代理 `/http/80/`（`index.html:150,283-336`），详见队友的 host/network 报告。

### 4.5 `mdhl`：9.2 KB 的 awk 终端 Markdown 高亮器

`bin/mdhl`（9,196 B，261 行，`#!/usr/bin/awk -f`）是整个归档里最"重"的手写程序，功能不是渲染 HTML，而是把 Markdown 转成带 ANSI 颜色/下划线的终端文本。它只依赖 BusyBox awk（无 gawk 扩展），由 `show` 通过管道调用；也可单独 `mdhl < file.md`。

**设计核心：控制字符占位符**

- 定义 ANSI 片段（`:4-19`）：RESET=`\033[0m`、BOLD=`[1m`、DIM=`[2m`、ITALIC=`[3m`、UNDERLINE=`[4m`、STRIKE=`[9m`；RED/GREEN/YELLOW/BLUE/MAGENTA/CYAN/WHITE=`31–37m`。
- 用不可见控制字符做占位符（`:21-37`），避免与 Markdown 文本冲突：`\001` RESET、`\002` BOLD、`\003` DIM、`\004` ITALIC、`\005` UNDERLINE、`\006` STRIKE、`\007` RED、`\010` GREEN、`\013` YELLOW、`\014` BLUE、`\016` MAGENTA、`\017` CYAN、`\020` WHITE、`\023` CODE_MARK、`\024` BOLDYEL、`\025` CODEYEL（避开了 `\011` Tab、`\012` LF、`\015` CR、`\021/\022` 等）。
- 成组样式合并成单一占位符（`:39-56`）：`P_BOLD`→BOLD、`P_BOLDYEL`→BOLD+YELLOW、`P_ITALIC`→ITALIC、`P_UNDERLINE`→UNDERLINE、`P_STRIKE`→STRIKE+DIM+RED、`P_CODEYEL`→DIM+YELLOW、各颜色单独、`P_DIM`→DIM。`STYLE_START_MARKS`（`:55-56`）定义后实际未被使用（死代码）。
- `MAX_LINE_LENGTH = 5000`（`:60`）：超过 5000 字符的行不解析，原样输出（`:68-71`），防止 awk 在超长行上回溯/卡顿。

**块级规则（`:64-133`，按顺序）**

| 输入（`trimmed` 去前导空白） | 输出 |
|---|---|
| ` ``` ` 或 `~~~` 开头 | 翻转 `in_code`；该行用 `DIM rawline RESET` 输出 |
| `in_code` 内任意行 | `WHITE rawline RESET`，不做行内解析（空白行保留原样） |
| 空行/纯空白 | 原样输出 |
| `# `…`###### `（1–6 个 `#` + 空格） | `level=RLENGTH-1`：H1 BOLD+RED，H2 BOLD+GREEN，H3 BOLD+YELLOW，H4 BOLD+BLUE，H5 BOLD+MAGENTA，其余 BOLD+CYAN；整行原样染色，不做行内解析 |
| 去掉空格后 `---+` / `***+` / `___+` | DIM+MAGENTA |
| `>` 开头 | DIM+BLUE（整行，不做行内解析） |
| `- ` / `* ` / `+ ` 无序列表 | 保留缩进；符号 BOLD+GREEN + RESET + 空格；剩余文本走 `inline_highlight()` |
| `N. ` 有序列表 | 保留缩进；`N.` BOLD+YELLOW + RESET + 空格；剩余文本走 `inline_highlight()` |
| 其他 | `inline_highlight(rawline)` |

注意：引用块、标题、水平线不做行内高亮（例如 `> **x**` 会整行暗蓝，不解析粗体）；围栏只按"是否以 ``` 或 ~~~ 开头"切换，不校验闭合/语言/配对类型。

**行内引擎 `inline_highlight()`（`:148-231`）——严格按 8 步顺序**

1. **保护行内代码**（`:152-156`）：反复匹配 `` `[^`]+` ``，把内部文本存入 `code_arr[cnt]`，原文替换为 `P_CODE_MARK cnt P_CODE_MARK`；因此代码里的 `*`、`[` 等不会被后续规则误伤。
2. **图片**（`:159-171`）：`!\[alt](url)` → `P_BOLD P_RED "IMAGE:" P_RESET P_UNDERLINE alt P_RESET P_DIM "(" P_CYAN url P_RESET P_DIM ")" P_RESET`。即加粗红 `IMAGE:`、下划线 alt、暗色括号、青色 URL。
3. **链接**（`:174-191`）：`[text](url)` → `P_UNDERLINE` + OSC 8 超链接序列 + `text` + 关闭序列 + `P_RESET`。OSC 8 形式为 `ESC ]8;;<url> ESC \ <text> ESC ]8;; ESC \`。相对 URL（不以 `http(s)://` 或 `mailto:` 开头）自动补 `https://mabbs.github.io`。图片已在第 2 步处理，不会落入链接规则。
4. **粗体**（`:194-205`）：`**…**`（正则 `\*\*[^*](\*?[^*])*\*\*`，允许内部夹单个 `*`）与 `__…__` → `P_BOLDYEL`（BOLD+YELLOW）。
5. **斜体**（`:208-213`）：`*…*` → `P_ITALIC`。
6. **删除线**（`:216-221`）：`~~…~~` → `P_STRIKE`（STRIKE+DIM+RED）。
7. **还原行内代码**（`:224-225,136-145`）：把 `P_CODE_MARK i P_CODE_MARK` 替换成 `P_CODEYEL code_arr[i] P_RESET`（DIM+YELLOW）。代码内容此时才放回，不会再被 Markdown 规则处理。
8. **占位符 → 真 ANSI**（`:228,236-260`）：`convert(str)` 从左到右扫描；遇到样式占位符则压栈并输出对应 `STYLE_ANSI`；遇到 `P_RESET` 则弹栈并输出 `RESET` 后重新输出栈内剩余样式（从底到顶），从而支持嵌套时外层样式不丢；栈空时 `P_RESET` 直接输出 RESET；扫描结束若栈非空补 RESET。

**实测输出**（Node 实机 `mdhl <<'MD' | cat -v`；`^[` = ESC，`^A` 等为占位符已被转换，不会出现在输出）：

| 输入行 | 实际 ANSI 输出（可见记号） |
|---|---|
| `# H1` | `^[[1m^[[31m# H1^[[0m` |
| `## H2` | `^[[1m^[[32m## H2^[[0m` |
| `### H3` | `^[[1m^[[33m### H3^[[0m` |
| `- item **bold** and *italic* and \`code\`` | `^[[1m^[[32m-^[[0m item ^[[1m^[[33mbold^[[0m and ^[[3mitalic^[[0m and ^[[2m^[[33mcode^[[0m` |
| `1. first [link](/2026/01/01/x.html) end` | `^[[1m^[[33m1.^[[0m first ^[[4m^[]8;;https://mabbs.github.io/2026/01/01/x.html^[\link^[]8;;^[\^[[0m end` |
| `> quote` | `^[[2m^[[34m> quote^[[0m` |
| `![alt](https://x/y.png) ~~gone~~` | 依次：`^[[1m^[[31mIMAGE:^[[0m`、`^[[1m^[[4malt^[[0m`、`^[[1m^[[2m(^[[36mhttps://x/y.png^[[0m`、`)` 与若干 `^[[1m^[[2m` 复位组合、`^[[9m^[[2m^[[31mgone^[[0m`（图片/删除线嵌套处会留下冗余的重复样式码，但语义正确） |
| ```` ``` ```` / `code block **not bold**` / ```` ``` ```` | 围栏 `^[[2m```^[[0m`；内容 `^[[37mcode block **not bold**^[[0m`（粗体不解析） |

结论：`mdhl` 不是"完整 Markdown 解析器"，而是一个面向博客正文的**行级启发式高亮器**：支持标题、列表、引用、水平线、围栏、粗/斜/删除线、行内代码、图片、链接；不处理表格（表格行当普通段落，仅做行内样式）、任务列表、脚注、引用内嵌套、HTML 块、链接内嵌套图片等。对当前博客文章足够用；已知限制写入 §10。

### 4.6 `curl`：面向 BusyBox wget 的兼容层

`bin/curl`（1,148 B，36 行）不是 curl 的移植，而是把常用 curl 选项翻译成 BusyBox wget 参数后 `exec wget`。它让访客里习惯 `curl` 的用法/脚本可以直接用；实测 `curl -s http://127.0.0.1/` 等可用。

| curl 参数 | 翻译结果 | 备注 |
|---|---|---|
| `-s` | `-q` | 静默（不打印进度/错误） |
| `-v` | `-S` | 打印服务器响应头（BusyBox wget 的 `-S` 不是 verbose） |
| `-o FILE` | `-O FILE` | 消费下一个参数；写指定文件 |
| `-O` | 忽略 | curl `-O` 是按远程文件名保存，wget 默认已如此 |
| `-I` | `--spider -S` | HEAD 探测；只打印响应头 |
| `-L` | 忽略 | wget 默认跟随重定向 |
| `-A UA` | `-U UA` | 消费下一个参数 |
| `-H 'K: V'` | `--header=K: V` | 消费下一个参数 |
| `-d DATA` | `--post-data=DATA`（多次 `-d` 用 sed 追加 `&DATA`） | 自动变成 POST；`sed "s/\(--post-data=.*\)/\1\&$1/"` 把新数据用 `&` 接到旧数据后 |
| `-X METHOD` | 警告 `警告: wget 不支持 -X/--method，已忽略`（stderr） | **消费**方法参数但忽略；如 `-X POST` 实际仍按 GET/默认行为 |
| 其他 `-…` | `忽略未知选项 $1`（stderr） | 不消费后续值；继续解析 |
| 第一个非 `-` 参数 | URL：若此前没有 `-O` 或 `--spider`，自动补 `-O-`（输出到 stdout）；然后 `exec wget $wget_args -- "$1"` | 只处理第一个 URL；之后参数不再解析 |

实现细节（`:4-33`）：`wget_args` 是普通字符串，最后**未加引号**展开 `exec wget $wget_args -- "$1"`。因此 `-H`、`-d`、`-o` 的值里若含空格/通配符/换行，会被分词或 glob（例如 `-H "Authorization: Bearer x"` 会被拆成两个词，实际只有 `--header=Authorization:` 传给 wget）；适合不含空格的简单用法。只给 `-I` 时最终执行 `wget --spider -S -- URL`；若同时给 `-s`，则按参数顺序额外带 `-q`（如 `wget -q --spider -S -- URL`）；因为 `--spider` 已在参数里，不会再补 `-O-`。`-d` 的 `&` 用 sed 替换，若数据里含 `/`、`&` 或反斜杠可能被 sed 语义影响，属边角。

**实测**（访客内对自机 httpd）：

- `curl -s http://127.0.0.1/ | head -n 3` → `<!DOCTYPE html>` / `<html lang="zh-CN">` / `<head>`；
- `curl -s -I http://127.0.0.1/ 2>&1 | head -n 9` → `HTTP/1.1 200 OK`、`Date:`、`Connection: close`、`Content-type: text/html`、`Accept-Ranges: bytes`、`Last-Modified:`、`ETag:`、`Content-Length: 11877`；
- `curl -s -o /tmp/idx.html http://127.0.0.1/; wc -c /tmp/idx.html` → `11877 /tmp/idx.html`；
- `curl -s -Z http://127.0.0.1/ 2>&1 | head -n 2` → 先打印 `忽略未知选项 -Z`，随后仍正常取回 `<!DOCTYPE html>`（未知选项不阻断）。

### 4.7 `connector`：把 WebRTC 当网线

`bin/connector`（2,955 B，82 行；归档里最新修改的文件）是 guest 侧的信令胶水，依赖 `jsexec`、`showLocalSdp()` / `connectToPeer()`（宿主 `webrtc-p2p.js`）以及 BusyBox `ip`、`grep`、`cut`、`tail`、`printf`。它本身不实现 WebRTC，只负责：**叫宿主生成/接受 token → 从输出里提取 token/IP → 用 `ip` 把 eth0 改成宿主分配的随机 IP → 把该复制给对端的命令打印出来**。

**三个函数（`:25-41`）**

- `extract_token`：`grep -E '^[A-Za-z0-9+/]{20,}={0,2}$' | tail -1`，抓取唯一一行的 base64 token（`webrtc-p2p.js` 的 `makeToken` 先把 SDP 元数据 gzip 再 base64，所以是一行较长串）。
- `extract_ip`：`grep '^P2P_LOCAL_IP=' | tail -1 | cut -d= -f2`。
- `apply_ip`：`ip addr flush dev eth0` → `ip addr add "$_ip"/24 dev eth0` → `ip route add default via 10.0.2.2 dev eth0 2>/dev/null` → 打印 `  -> 本机 eth0 已配置 IP: $_ip (默认路由 -> 10.0.2.2)`。

**无参数：发起方生成 OFFER（`:45-60`）**

1. 打印 `[1/2] 生成 OFFER（宿主页面正在生成随机 IP 与 WebRTC 信令）...`
2. `OUT=$(echo "showLocalSdp()" | jsexec)`。宿主 `showLocalSdp()`（`webrtc-p2p.js:204-227`）每次生成 `10.0.2.3…253` 的随机 IP、`new RTCPeerConnection({iceServers: []})`（纯局域网、无 STUN/TURN）、创建 `ordered:false,maxRetransmits:0` 的 DataChannel `"p2p"`，返回 `token + "\nP2P_LOCAL_IP=" + myIp + "\n"`，同时设置 `gateway.guestIp=myIp` 且 `_guestIpExplicit=true`。
3. 提取 `IP`、`TOK`；任一为空 → 打印 `错误：未能从 showLocalSdp() 的输出中解析出 token / IP。原始输出：` 和 `$OUT`，`exit 1`。
4. `apply_ip "$IP"`；打印对端要执行的命令：
   ```
   [2/2] 把下面这段命令复制给对端，让对端执行：

   connector '<TOK>'
   ```

**带一个 TOKEN：连接对端（`:62-81`）**

1. 打印 `[1/2] 连接对端...`；`OUT=$(echo "connectToPeer('$TOKEN')" | jsexec)`（token 预期只含 base64 字符，用单引号包住；**未校验**，恶意 token 可注入 JS，但对方本来就能用 `jsexec`，不增加权限）。
2. 若输出含 `P2P_LOCAL_IP=`：`apply_ip "$IP"`。
3. `NEWTOK=$(extract_token "$OUT")`；若 `NEWTOK` 非空且不同于输入 TOKEN（说明本端是**应答方**，宿主返回了 answer token + 本机随机 IP）→ 打印 `[2/2] 请把这段命令复制回发起方执行： ` 和 `connector '<NEWTOK>'`。
4. 否则（本端是发起方，拿到 answer 后 DataChannel 打开）→ 打印 `[2/2] 连接结果：` 和 `$OUT`。

**完整三步握手**

```
A 机 guest: connector
   └─ jsexec POST showLocalSdp() ──► 宿主 A: 随机 IP_A, RTCPeerConnection offer, gzip+base64 → token_offer
   ◄── token_offer \n P2P_LOCAL_IP=10.0.2.X \n
   A: ip flush/add 10.0.2.X/24, route via 10.0.2.2；终端打印 connector '<token_offer>'

B 机 guest: connector '<token_offer>'
   └─ jsexec POST connectToPeer('<token_offer>') ──► 宿主 B: 解析 offer，生成 answer，随机 IP_B（避开 IP_A）
   ◄── token_answer \n P2P_LOCAL_IP=10.0.2.Y \n
   B: 配 IP_B/24；终端打印 connector '<token_answer>'（回传给 A）

A 机 guest: connector '<token_answer>'
   └─ jsexec POST connectToPeer('<token_answer>') ──► 宿主 A: setRemoteDescription(answer)，等 DataChannel open
   ◄── "=== 已连接 ===\n本机随机 IP: 10.0.2.X\n对端随机 IP: 10.0.2.Y  ——  用  ping 10.0.2.Y  或  curl http://10.0.2.Y  互访"
   A: extract_ip 为空（connectedInfo 不含 P2P_LOCAL_IP= 行），不重配 IP；NEWTOK 为空 → 原样打印连接结果
```

- 数据面：宿主把 WebRTC DataChannel 与 `ethernetNetwork` 交换机端口对插，形成 L2 以太网隧道（`webrtc-p2p.js` 头注释 `:11-12`）；两机在 `10.0.2.0/24` 内互访，同时默认路由仍指向 `10.0.2.2` 网关，所以既能 P2P 互访又能出网。`randomGuestIp()` 注释（`:61-73`）说明避开 `.0/.1/.2(网关)/.255` 与对端 IP，范围 3…253。
- **静态推演出的边界问题**：发起方执行最后一步时，若宿主发现 `myIp === peerIp` 而在 `connectToPeer` 内重生成 `myIp`（`webrtc-p2p.js:267-270`），返回的 `connectedInfo()`（`:182-188`）打印的是新 IP，但不是 `P2P_LOCAL_IP=` 前缀行，且该分支是否同步更新 `gateway.guestIp` 从代码看没有赋值；`connector` 的 `extract_ip` 因此取不到值，shell 侧仍保持旧 IP。该碰撞概率约 1/251，属罕见的潜在不一致，未实测；网络分析可进一步确认。
- 其他：连接失败（DataChannel 5 s 未开）时宿主返回 `连接失败：DataChannel 未在规定时间内打开…` 并 `resetP2p()`，`connector` 的 `extract_token` 不会命中（无 20+ 连续 base64 行），于是走"连接结果"分支打印错误；`resetP2p()` 不会自动复原 shell 的 eth0 配置，需重新 `connector`（`apply_ip` 会 flush）。token 解析失败返回中文提示，同样无合法 token 行。

### 4.8 `mount_host` / `umount_host`：把本地文件夹挂到 `/mnt/host`

**`mount_host`（327 B，10 行）**

```sh
#!/bin/sh
echo "请在弹出的浏览器窗口里选择本地文件夹（若没有弹出，点击页面任意处）"
result=$(echo 'window.mountHostFolder()' | jsexec)
if [ "$result" != "ok" ]; then
  echo "$result"
  exit 1
fi
mkdir -p /mnt/host
mount -t virtiofs hostfs /mnt/host
echo "已绑定本地文件夹 → /mnt/host"
```

- 先让宿主弹目录选择器并绑定（`jsexec` → `window.mountHostFolder()`，`index.html:205-230`）：`showDirectoryPicker({ id:"wasm-linux-hostfs", mode:"readwrite", startIn:"documents" })` → `hostfs.attach(directory)` → 成功返回 `"ok"`；此时 **guest 尚未挂载**。提示语"若没有弹出，点击页面任意处"暗示 `jsexec` 触发的选择器可能缺少用户手势，需要点一下页面重新激活。
- `result != ok`：原样打印宿主返回并 `exit 1`。可能的返回：`hostfs 未初始化（浏览器不支持 File System Access API）`（`HOSTFS_SUPPORTED` 为假，`hostfs.js:626-628` 要求 `showDirectoryPicker` 与 `FileSystemDirectoryHandle`；即 Chromium 系之外会失败）、`已绑定 <name> → /mnt/host，先执行 umount_host 再换`（已绑定）、`已取消选择`、`打开文件夹失败：…`、`挂载失败：…`。注意宿主返回的 `ok` 不含换行，而 `$(...)` 会剥掉尾随换行；若宿主返回带 `\r` 或其他文本则不相等。
- 成功：`mkdir -p /mnt/host`；`mount -t virtiofs hostfs /mnt/host`。`hostfs` 必须与宿主 `fileSystemDevice(hostfs.fs,{tag:"hostfs",cache:true})` 的 tag 一致（`index.html:182,424-426`）；`/proc/filesystems` 已含 `nodev virtiofs`。
- 注意顺序：**先宿主 attach，再 guest mount**；若 guest mount 失败（例如 virtiofs 设备不存在/权限错误），宿主侧已处于 `hostfsMounted=true`，需要再 `umount_host` 或重新加载页面才能复位。

**`umount_host`（300 B，12 行）**

```sh
#!/bin/sh
echo "正在解绑本地文件夹..."
umount /mnt/host || {
  echo "解绑失败，请检查设备是否正在使用中"
  exit 1
}
result=$(echo 'window.unmountHostFolder()' | jsexec)
if [ "$result" != "ok" ]; then
  echo "$result"
  exit 1
fi
echo "已解绑本地文件夹 → /mnt/host"
```

- 顺序与 mount 相反：**先 guest `umount /mnt/host`**；失败（如某进程 cwd 在里面、文件打开）打印 `解绑失败，请检查设备是否正在使用中` 并 `exit 1`，此时**不会通知宿主解绑**，页面仍认为已挂载。
- `umount` 成功后再 `jsexec` 调 `window.unmountHostFolder()`（`index.html:233-245`）：`hostfs.detach()` → 清空内存节点表与 root handle、`hostfsMounted=false`，返回 `"ok"`；否则打印错误（如已解绑返回 `当前没有绑定本地文件夹`）并 `exit 1`——此时 guest 已卸载但宿主可能仍显示绑定。
- `umount_host` 不删除 `/mnt/host` 目录，也不做 `sync`；以后再 `mount_host` 复用该目录。
- **宿主实现细节**：`hostfs.js:564-603` 的 `attach()` 查询/请求 `readwrite` 权限；若未授予读写但可读，则 `readOnly=true` 仍允许绑定（此时 guest 写操作会得到 `EACCES`，由 `access()` 拒绝写 mask，`hostfs.js:616-622`）。`detach()` 注释明确写着"直写式下数据早已落盘，detach 只是解绑"——文件修改通过 File System Access API 直接写入本地目录，**不是**在卸载时才写回；宿主 `index.html:232` 的注释"把内存里的改动写回本地磁盘"与 `hostfs.js:597` 的"直写式"说法不一致，属于注释陈旧，实际以 `hostfs.js` 为准（详见 network-host 报告）。`cache:true` 表示 virtio-fs 设备侧缓存。
- 生命周期：浏览器刷新/关闭页面即丢失绑定与 `/mnt/host` 挂载；需重新 `mount_host`。`hostfs.js` 实现还支持重命名、创建、删除等文件操作（直写模式），但脚本只暴露绑定/解绑。

### 4.9 微型封装：`l` / `la` / `ll` / `cls` / `p`

全部 2 行，`#!/bin/sh` + `exec /bin/busybox <applet> "$@"`（`cls` 不带参数）：

| 文件 | 内容（原样） | 说明 |
|---|---|---|
| `bin/l` | `exec /bin/busybox ls -CF "$@"` | 彩色列优先（`-C` 列输出、`-F` 类型后缀）；GNU 风格 `l` 替代 |
| `bin/la` | `exec /bin/busybox ls -la "$@"` | 含隐藏文件的长格式 |
| `bin/ll` | `exec /bin/busybox ls -l "$@"` | 长格式 |
| `bin/cls` | `exec /bin/busybox clear` | 清屏；不转发参数 |
| `bin/p` | `exec /bin/busybox ps "$@"` | 进程列表 |

这些名字都是用户习惯的别名，不属于 BusyBox applet（例如 BusyBox 没有 `l`/`la`/`ll`/`cls`）；`exec` 直接替换 shell 进程，参数原样转发（除 `cls`）。需要强调：**归档的 19 个 `/bin` 文件全部是真实文件（`busybox` + 这 18 个自定义脚本），并不包含 `sh`、`cat` 等 applet**；那些是启动时 `--install -s` 现场生成的 symlink。`/bin` 运行时的 107 项 = 19 个真实文件 + 88 条链接。

---

## 5. HTTPD、CGI 与状态监控页

### 5.1 httpd 启动与实测

- `init:30`：`httpd -h /var/www/html`。BusyBox httpd 默认后台化；实机 `ps` 为 `56 root 0:00 httpd -h /var/www/html`，`netstat -ltn` 显示 `tcp 0 0 0.0.0.0:80 0.0.0.0:* LISTEN`。文档根 `/var/www/html` 只有 `index.html` 和 `cgi-bin/status.cgi`。
- httpd 由 `init` 在导出 `PATH` 等环境变量之后启动，CGI 子进程继承这些环境（`PATH=/bin:/sbin:/usr/bin:/usr/sbin`、`HOME=/root`、`TZ=CST-8`、`PS1` 等），`status.cgi` 因此能直接调 `uname`、`grep`、`awk`、`ip`、`cat`。
- **访客内实测**（`wget` 对 `127.0.0.1`）：
  - `GET /`：`HTTP/1.1 200 OK`；`Date: Tue, 15 Dec 2026 08:31:46 GMT`；`Connection: close`；`Content-type: text/html`；`Accept-Ranges: bytes`；`Last-Modified: Tue, 15 Dec 2026 08:31:35 GMT`；`ETag: "6b20fae7-2e65"`；`Content-Length: 11877`（与归档大小一致）。
  - `GET /cgi-bin/status.cgi`：`HTTP/1.1 200 OK`；`Content-Type: application/json`；`wget -S -O /dev/null` 显示传输 705 B（本次样本；数值随运行变化）；响应头未显示 Content-Length。
- 直接运行 `/var/www/html/cgi-bin/status.cgi` 也能工作：stdout 先输出 `Content-Type: application/json\r\n\r\n`，再输出 JSON 体。终端里会直接看到这两行头，这是 CGI 脚本的正常行为。
- 宿主页面访问状态页：顶栏链接 `<a href="http/80/" target="_blank">Terminal Status</a>`（`mabbs-linux/index.html:150`）；宿主用 Service Worker 拦截 `<base>/http/<port>/<path>`，经 `proxyToGuest(gateway, request)` 反向连到 guest `10.0.2.15:80`（`index.html:283-336`；`fetch-network.js` 的 `proxyToGuest`、`sw.js`）。因此浏览器里打开 `/http/80/` 或 `/http/80/cgi-bin/status.cgi` 实际由访客 httpd 响应；这条反向代理链详见 network-host 报告，不是 initramfs 自带功能。
- 宿主若直接访问 `mabbs-linux/index.html` 的 "Terminal Status" 而 gateway 未就绪，SW 会收到 503/诊断错误；正常启动后可用。

### 5.2 `status.cgi` 指标来源（`var/www/html/cgi-bin/status.cgi`，3,538 B，121 行）

| JSON 字段 | 采集方式（行号） | 实测样本（2026-12-15，cpus:2） |
|---|---|---|
| `hostname` | `read -r KERNEL_NAME HOSTNAME KERNEL_RELEASE MACHINE <<EOF $(uname -s -n -r -m) EOF`（`:5-7`）；四字段依次取 `uname -s -n -r -m` 输出 | `Mayx-Blog` |
| `kernel.name` | 同上 | `Linux` |
| `kernel.release` | 同上 | `7.1.5` |
| `kernel.machine` | 同上 | `wasm` |
| `uptime.seconds` | 读 `/proc/uptime` 首字段 `UP`，`UP%.*` 取整（`:12-19`）；文件不可读则 0 | 7 / 10（两次采样） |
| `uptime.human` | `days=UPTIME_SEC/86400`、`hours=(…%86400)/3600`、`mins=(…%3600)/60`，格式 `${days}d ${hours}h ${mins}m`；不显示秒；不可读则 `"unknown"` | `0d 0h 0m` |
| `cpu.cores` | `grep -c "^processor" /proc/cpuinfo`（`:21`） | 2（Node 启动参数 `cpus:2`；浏览器为 `min(8, hardwareConcurrency)`） |
| `load_average.1min/5min/15min` | `read -r LOAD1 LOAD5 LOAD15 _ < /proc/loadavg`（`:24-27`）；默认 0 | `0.08 / 0.02 / 0.01` |
| `memory.total_kb` | 一次 awk 扫 `/proc/meminfo`：`MemTotal`、`MemFree`、`MemAvailable`、`SwapTotal`、`SwapFree`（`:31-39`） | 260096 |
| `memory.free_kb` | 同上 | 196480（直接运行）/ 196032（HTTP 第 10 秒） |
| `memory.available_kb` | 同上 | 194112 / 193664 |
| `memory.swap_total_kb` / `swap_free_kb` | 同上；缺失则 0 | 0 / 0 |
| `network[]` | `:42-88`：若 `command -v ip` 且 `/sys/class/net` 存在，遍历 `/sys/class/net/*`，读 `address`、`operstate`、`statistics/rx_bytes`、`statistics/tx_bytes`；管道进 awk，在 `BEGIN` 里用 `cmd="ip -o -4 addr show"` 的 `getline` 收集每个网卡的 IPv4；按名字拼成 JSON 数组 | 见下 |

**网络实测原始数据**

`ip -o -4 addr show`（BusyBox 输出，含反斜杠续行）：

```
1: lo    inet 127.0.0.1/8 scope host lo\       valid_lft forever preferred_lft forever
2: eth0    inet 10.0.2.15/24 scope global eth0\       valid_lft forever preferred_lft forever
```

awk 只取 `$2`（接口名，`sub(/:$/,"",iface)` 兼容 iproute2 的 `eth0:` 写法）和 `$4`（`10.0.2.15/24` 这种 CIDR 形式），得到：

```json
  "network": [
    { "name": "eth0", "mac": "d2:43:0c:cd:e5:9e", "state": "up", "ipv4": ["10.0.2.15/24"], "rx_bytes": 0, "tx_bytes": 0 },
    { "name": "lo", "mac": "00:00:00:00:00:00", "state": "unknown", "ipv4": ["127.0.0.1/8"], "rx_bytes": 0, "tx_bytes": 0 }
  ]
```

- 顺序来自 `/sys/class/net/*` 的 glob 字典序：`eth0` 在 `lo` 前。`lo` 的 `operstate` 是 `unknown`、MAC 全 0；`eth0` 为 `up`、MAC 为本次启动样本 `d2:43:0c:cd:e5:9e`（不同启动可能不同；生成算法见 runtime/network 报告）。
- 第二次采样时 `lo` 的 `rx_bytes=366`、`tx_bytes=366`（因为通过 127.0.0.1 走了 httpd），`eth0` 仍 0/0。`rx/tx` 是十进制字符串，awk 原样输出为 JSON number。
- 若 `ip` 不可用或 `/sys/class/net` 不存在，走 `else` 分支 `NET_JSON='  "network": []'`（`:86-88`）；模板 `  $NET_JSON` 会生成带缩进的空数组。awk 脚本中 `first=1` 做逗号分隔，`ip[iface]` 不存在时 `addrs=""` → `"ipv4": []`。变量如 MAC/state 为空会输出空串，仍是合法 JSON。
- JSON 模板（`:92-121`）的 `network` 行前有 4 个空格，其余顶格字段正常；整体是合法 JSON（实测 `wget -qO- …/status.cgi` 可直接解析）。所有数值字段未加引号，hostname/kernel/human 字符串加引号；没有转义函数（固定主机名/内核值下安全）。

### 5.3 实测 JSON 与页面渲染

**直接运行 `status.cgi`（样本 1，uptime 7 s）**

```
Content-Type: application/json

{
  "hostname": "Mayx-Blog",
  "kernel": {
    "name": "Linux",
    "release": "7.1.5",
    "machine": "wasm"
  },
  "uptime": {
    "seconds": 7,
    "human": "0d 0h 0m"
  },
  "cpu": {
    "cores": 2
  },
  "load_average": {
    "1min": 0.08,
    "5min": 0.02,
    "15min": 0.01
  },
  "memory": {
    "total_kb": 260096,
    "free_kb": 196480,
    "available_kb": 194112,
    "swap_total_kb": 0,
    "swap_free_kb": 0
  },
    "network": [
    { "name": "eth0", "mac": "d2:43:0c:cd:e5:9e", "state": "up", "ipv4": ["10.0.2.15/24"], "rx_bytes": 0, "tx_bytes": 0 },
    { "name": "lo", "mac": "00:00:00:00:00:00", "state": "unknown", "ipv4": ["127.0.0.1/8"], "rx_bytes": 0, "tx_bytes": 0 }
  ]
}
```

**通过 httpd 取（样本 2，uptime 10 s）**：`uptime.seconds=10`、`human="0d 0h 0m"`、`load_average={0.07,0.02,0.00}`、`memory={total_kb:260096, free_kb:196032, available_kb:193664, swap_total_kb:0, swap_free_kb:0}`、`network` 中 `lo` 为 `rx_bytes:366, tx_bytes:366`，其余同上。

**前端 `var/www/html/index.html`（11,877 B，408 行，内联 CSS+JS，无外部依赖）**

- 标题 `系统状态监控`；深色主题（`--bg-color:#0f172a`、`--card-bg:#1e293b`、`--accent-blue:#38bdf8`、`--accent-green:#4ade80`、`--accent-warn:#fbbf24`、`--accent-danger:#f87171`）；`.dashboard` 最大宽 1000px，`.grid` 自适应卡片（`minmax(280px,1fr)`），网络卡片跨全宽（`grid-column:1/-1`）。
- 初始 DOM：`Loading...` 主机名、状态徽章"连接中"、运行时间 `-`；各指标占位 `-`。
- JS（`:312-406`）：
  - `const API_URL = 'cgi-bin/status.cgi';`（相对当前页面；所以通过 `/http/80/` 反代访问时也请求同目录 CGI）。
  - `formatBytes(bytes, decimals=1)`：1024 进制，单位 B/KB/MB/GB/TB，`0` → `'0 B'`，`toFixed(decimals)`。
  - `fetchStatus()`（`:325-402`）：`await fetch(API_URL)`；`!response.ok` 抛错；`response.json()`；成功后移除 `offline`、徽章文本 `在线`；写入 hostname、`uptime.human`、kernel name/release/machine、`cpu.cores` → `${cores} 核`；load 三项用 `?.toFixed(2) ?? '-'`（JSON 是 number）；内存：`total = total_kb*1024`、`avail = available_kb*1024`、`used = total - avail`、`ramPercent = ((used/total)*100).toFixed(0)`，显示 `${formatBytes(used)} / ${formatBytes(total)} (${ramPercent}%)` 并设置 `#ram-bar` 宽度；Swap：`swapUsed = swapTotal - swapFree`；`swapTotal > 0` 才显示百分比与条宽，否则 `#swap-text='未启用'`、条宽 0%；网络：`data.network.map(...)` 生成 `.net-item`，`state === 'up'` 用绿色否则 muted，显示 `name (state)`、MAC、`IPv4: ipList`（无 IP 显示 `无 IP`）、`流量: RX <formatBytes(rx_bytes)> | TX <formatBytes(tx_bytes)>`；失败：`console.error('获取系统状态失败:', err)`、徽章加 `offline`、文本 `连接失败`（保留旧数据）。
  - 启动即 `fetchStatus()`，`setInterval(fetchStatus, 5000)`（`:404-405`）。
- 实测页面显示值（样本 2）：主机名 `Mayx-Blog`，运行时间 `0d 0h 0m`，内核 `Linux` / 版本 `7.1.5` / 架构 `wasm` / CPU `2 核`；负载 `0.07` / `0.02` / `0.00`；内存 used = 260096−193664 = 66432 kB → 66,432×1024 = 68,026,368 B → `formatBytes` = `64.9 MB`；total = 260096×1024 = 266,338,304 B → `254.0 MB`；`ramPercent = (66432/260096×100).toFixed(0)` = `26`；Swap 因 `swap_total_kb=0` 显示 `未启用`；网络 `eth0 (up)` 显示 MAC、`IPv4: 10.0.2.15/24`、`流量: RX 0 B | TX 0 B`；`lo (unknown)` 显示 `127.0.0.1/8`、RX/TX `366 B`。注意页面把 `total - available` 当"已用"，与 `free` 命令的 used 口径不同；这是前端计算选择，不是 bug。
- **为何状态页是独立子系统**：它不需要 `jsexec`，也不依赖宿主 fetch；即使浏览器无法出网，只要虚拟机启动，status.cgi 仍能返回内核/内存/网卡数据（`fetch_articles` 等则依赖宿主网络）。`status.cgi` 的 `uname` 输出与实机 `uname` 完全一致；`ip` 数据与 `init` 配置的 `10.0.2.15/24` 对应；`lo` 的 366 B 流量正是本地 `wget 127.0.0.1` 产生。

### 5.4 细节与边界

- `status.cgi` 没有 `set -e`；`/proc/uptime`、`/proc/loadavg`、`/proc/meminfo` 缺失时均有默认值（`unknown`/0），但 `CPU_CORES=$(grep -c "^processor" /proc/cpuinfo)` 在无 `/proc/cpuinfo` 时会因 `grep` 报错且输出 `0`、退出码 1；脚本继续，`cores: 0`。当前内核总有 `/proc/cpuinfo`，不触发。
- `uname -s -n -r -m` 的字段顺序依赖 BusyBox `uname` 的实现：`-s` 内核名、`-n` 主机名、`-r` 发行版、`-m` 机器；如果换成 GNU coreutils 同样按此顺序输出 `Linux host release machine`，可移植。实测顺序正确，映射到 JSON 的 `name/hostname/release/machine` 无误。
- 网络 awk 的 `iface=$2; sub(/:$/,"",iface)` 是为 iproute2 的 `eth0:` 样式写的；BusyBox `ip -o -4 addr show` 没有尾冒号，`sub` 不生效也无害。字段 `$4` 在 BusyBox 是 `10.0.2.15/24`；iproute2 同样。若接口名含空格（不存在）或 `ip` 输出格式改变，解析会失效。
- `rx_bytes`/`tx_bytes` 实际是 `/sys/class/net/<iface>/statistics/*` 的十进制计数；`lo` 在未通信时为 0。
- HTML 用 `innerHTML` 拼接 `net.name`、`net.mac`、`ipList` 等，值来自内核 sysfs/ip，不是用户输入；理论上无 XSS 面。没有 CSP；纯静态文件。
- 状态页轮询在后台标签会被浏览器节流；5000 ms 是代码设定，不是保证值。

---

## 6. `/etc`、`/tmp` 与运行时文件系统

| 路径 | 归档内容 | 运行时 |
|---|---|---|
| `/etc/passwd`（0644，30 B） | `root:x:0:0:root:/root:/bin/sh\n` | 单用户 root；`x` 表示密码在 shadow，但归档无 `/etc/shadow`；没有 `login`/`getty` 密码验证流程，只有 tty 上直接 root shell |
| `/etc/group`（0644，14 B） | `root:x:0:root\n` | 仅 root 组；无其他用户/组 |
| `/etc/hosts`（0644，20 B） | `127.0.0.1\tlocalhost\n` | 仅 localhost；无 `Mayx-Blog` 自解析、无 `10.0.2.2` 条目（网关按 IP 使用） |
| `/etc/resolv.conf` | **不存在于归档** | `init:24` 生成 `nameserver 10.0.2.2\n`（实测 `cat` 确认）；DNS 请求交给宿主网关的 DNS 服务（`fetch-network.js` startDnsServer，端口 53） |
| `/etc/shadow`、`/etc/profile`、`/etc/inittab`、`/etc/httpd.conf`、`/etc/busybox.conf` | 均不存在 | BusyBox 使用内置默认值/无配置启动；`/etc/busybox.conf` 只出现在 busybox 字符串中（SUID 配置支持存在但未提供） |
| `/tmp` | 不存在于归档；内核 rootfs 根目录下由 `init:5-6` 创建并 `chmod 1777` | 缓存 `/tmp/articles`；`jsexec` 的 `mktemp` 临时文件；`comment` 的 `/tmp/issues.json`、`/tmp/comments.json`、`/tmp/_comment_*_$$.js`；`curl -o /tmp/...` 测试文件等；tmpfs，重启清空 |
| `/root` | 不存在于归档；内核预建，0700 root:root（诊断启动实测） | `HOME=/root`、`cd /root`、提示符 `~`；普通空目录 |
| `/home` | 不存在于归档；`init:5` 建 | 空 |
| `/mnt/host` | 不存在于归档；`mount_host:8` 建 | 未挂载时不存在；挂载后是宿主所选目录的 virtiofs 视图 |
| `/dev` | 不存在于归档；内核预建 0755，随后 devtmpfs 覆盖挂载 | 见 §2.3；`/dev/hvc0` 为交互终端，`/dev/pts` 由 `init:10-11` 挂 devpts |
| `/sbin`、`/usr/bin`、`/usr/sbin` | 归档内为空目录 | 启动后分别含 63、173、54 条到 `/bin/busybox` 的符号链接 |
| `/bin` | 19 个真实文件 | 再加 88 条 symlink，共 107 项 |

**文件系统类型**：`/proc/mounts` 显示根是 `rootfs`（rootfs rw）；没有磁盘/块设备挂载。整个用户态全部在内存中：内核 + initramfs + tmpfs 缓存。`df -h` 实测只打印表头（BusyBox `df` 未列出 rootfs 的容量条目；不影响使用），说明没有可报告的块设备容量——这也解释了为什么 `/tmp` 缓存不必考虑持久化。

**`/proc` 可见的简化世界**：`/proc/cpuinfo` 只有 processor 行；`/proc/net/tcp6` 不存在；`/proc/version` 给出编译信息；`/proc/cmdline` 给出 `console=hvc0 quiet`；`/proc/filesystems` 列出 virtiofs 等。对展示"这不是真实硬件机，而是一个极小的 WASM Linux"很有说明力。

---

## 7. 数据流总图

```
                         ┌───────────────────────────── 宿主浏览器页面（同源） ─────────────────────────────┐
                         │  xterm.js ◄── consoleDevice ◄─ /dev/hvc0 ◄─ init 的 setsid cttyhack sh                │
                         │      ▲ stdin                                                   │ stdout         │
                         │      └───────────────────────────────────────────────────────────┘                │
  mabbs-linux/index.html │  window.mountHostFolder / unmountHostFolder  (hostfs.js ↔ showDirectoryPicker)       │
                         │  window.showLocalSdp / connectToPeer          (webrtc-p2p.js ↔ RTCPeerConnection)     │
                         │  window.open / fetch(...)                      (页面原生 API)                         │
                         │  gw = fetchInternetGateway(lwIP): 10.0.2.2:80 代理(forceHttps) + :20728 exec + :53 DNS   │
                         └───────────────▲───────────────────────────────▲──────────────────────────────────────────┘
                                         │ HTTP 80 (httpd 状态页经 Service Worker 反代) │ HTTP :20728 exec / TCP/UDP 出网
┌────────────────────────────────────────┴───────────────────────────────┴──────────────────────────────────────────┐
│ guest（@tombl/linux 的 WASM Linux；共享内存 + virtio-net / console / fs / entropy）                               │
│                                                                                                                   │
│  /init (PID1)                                                                                                     │
│    ├─ busybox --install -s → 378 symlinks                                                                         │
│    ├─ mount proc/sysfs/devtmpfs/devpts；eth0=10.0.2.15/24 gw 10.0.2.2；resolv.conf                                  │
│    ├─ blog ──► 终端彩色启动横幅                                                                                    │
│    ├─ httpd -h /var/www/html :80                                                                                  │
│    │     ├─ GET / → index.html（内联 JS 每 5s fetch cgi-bin/status.cgi）──► 宿主浏览器渲染监控面板                    │
│    │     └─ GET /cgi-bin/status.cgi → status.cgi → /proc/*、/sys/class/net/*、ip -o -4 addr show → 705B JSON       │
│    └─ while true: setsid cttyhack sh </dev/hvc0 >/dev/hvc0 2>&1                                                   │
│          │                                                                                                        │
│          ├─ list/show/open/comment/about ──(首次或缓存空)──► fetch_articles                                       │
│          │      └─ jsexec POST ──► 宿主 evalJS: fetch('https://mabbs.github.io/search.json')                       │
│          │             └─ 184 行 `n|date|url|title` → /tmp/articles                                                │
│          ├─ list N       : 读 /tmp/articles → 彩色分页（10 条/页，共 19 页）                                         │
│          ├─ show N       : 读 /tmp/articles → wget http://raw.githubusercontent.com/.../_posts/<date>-<slug>.md    │
│          │                  └─ 网关 forceHttps → raw md ──► mdhl（awk：占位符 + 栈）──► ANSI 彩色 Markdown          │
│          ├─ open N       : 读 /tmp/articles → jsexec: window.open('https://mabbs.github.io'+url)                  │
│          ├─ comment N    : 读 /tmp/articles → label=Gitalk,<url 去 .html>                                          │
│          │                  ├─ wget http://api.github.com/.../issues?labels=… (Basic auth) → /tmp/issues.json      │
│          │                  ├─ jsexec(拼 raw) → issues[0].comments_url.replace(https→http)                         │
│          │                  └─ wget commentsUrl (Basic auth) → /tmp/comments.json → jsexec(拼 raw) → 格式化评论     │
│          ├─ about        : wget http://mabbs.github.io/humans.txt → 网关升级 HTTPS → stdout                         │
│          ├─ curl …       : 参数翻译 → exec wget（任意 URL，经网关代理）                                             │
│          ├─ connector    : jsexec showLocalSdp() / connectToPeer(token) ──► 宿主 WebRTC ↔ DataChannel ↔ 交换机端口  │
│          │                  └─ ip addr flush/add <随机 10.0.2.x>/24；route via 10.0.2.2                             │
│          ├─ mount_host   : jsexec window.mountHostFolder() → 宿主 showDirectoryPicker + hostfs.attach → "ok"        │
│          │                  └─ mkdir -p /mnt/host；mount -t virtiofs hostfs /mnt/host                               │
│          ├─ umount_host  : umount /mnt/host → jsexec window.unmountHostFolder() → hostfs.detach() → "ok"            │
│          ├─ l/la/ll/cls/p: busybox ls/clear/ps 封装                                                                │
│          └─ jsexec        : 原始 POST JS 到 http://10.0.2.2:20728/（供上述脚本与任意手动调用）                       │
└───────────────────────────────────────────────────────────────────────────────────────────────────────────────────┘
```

**两条关键"跨域"路径的区别**

| 路径 | 方向 | 传输 | 代码 |
|---|---|---|---|
| `jsexec` | guest → 宿主页面 JS 引擎 | 明文 HTTP POST 到网关 `10.0.2.2:20728`；返回 `String()` | `jsexec:9-11`；`fetch-network.js:78-86,192-200,726` |
| 代理（wget / curl / 宿主页面里的 `fetch`） | guest → 宿主 lwIP 栈 → 真实网络 | guest 请求到 `10.0.2.2:80`（HTTP 代理），宿主 `forceHttps` 升级；或 `jsexec` 里的原生 `fetch` 直接出网 | `fetch-network.js:55-75,88+`、`:724-726`；`index.html:398-406` |

---

## 8. 给 3D 桌面的映射建议

> 这一节是"把证据翻译成物件"的提案，不是代码事实；每行给可展示的准确数字/文案，供建模与交互设计直接取用。

| 桌面物件（建议） | 对应的真实功能 | 可刻在物件/悬浮标签上的硬事实 | 交互灵感 |
|---|---|---|---|
| **瑞士军刀 / 工具匣** | `/bin/busybox`（WASM 多调用二进制） | `1,230,518 B`、`378 个 applet`、`BusyBox v1.38.0.git`、`WASM MVP · 3467 个函数`；"打开方式：`/bin/busybox --install -s` → 378 条软链" | 拉开抽屉弹出 applet 清单（按 `/bin` `88`、`/sbin` `63`、`/usr/bin` `173`、`/usr/sbin` `54` 分区）；点击某个 applet 显示它落在哪个目录与用途 |
| **电源排插 / 启动按钮** | `/init`（PID 1） | `888 B`、`35 行`；依次 `--install` → 挂 proc/sysfs/devtmpfs/devpts → `eth0 10.0.2.15/24 → 10.0.2.2` → `blog` → `httpd -h /var/www/html` → `while true: setsid cttyhack sh` | 按下后依次点亮 8 个指示灯并播放启动横幅；可展示实机 `ps` 的 PID 1/56/57 |
| **台灯 / 彩色开机横幅** | `blog` | `1,288 B`、`31 行`；`Mayx Blog Command Line Tool`；每次启动打印 | 拉开灯罩显示完整帮助文本；"为什么开机先看到帮助？因为 init 第 29 行直接调用了 `blog`" |
| **书架 / 杂志架** | Blog CLI：`fetch_articles` + `list` + `show` + `open` + `comment` + `about` | 缓存 `/tmp/articles`：`序号\|日期\|URL\|标题`；`list` 每页 10 条、`184` 篇 → `19` 页；`show` 拼 `_posts/YYYY-MM-DD-slug.md`；`open` → `window.open`；`comment` → `Gitalk,<路径去.html>`（首篇实测 issue `#214`、`5` 条评论）；`about` → `humans.txt` | 选中某期杂志（#1 显示 `2026/12/01 · 最近使用AI的经历和感受`）触发"宿主小窗"预览；切换标签看 list/show/open/comment 的流水线 |
| **荧光笔 / 高亮笔** | `mdhl` | `9,196 B`、`261 行`、`#!/usr/bin/awk -f`；`MAX_LINE_LENGTH=5000`；`\001–\025` 控制字符占位符；栈式 `convert()`；图例：H1 红 / H2 绿 / H3 黄 / 粗体黄 / 斜体 / 行内代码暗黄 / 链接 OSC 8 / 图片 `IMAGE:` / 删除线红 | 在桌面的 Markdown 便签上拖动荧光笔，逐行显示 ANSI 实际码；可加"嵌套样式不泄漏"演示 |
| **红色电话 / 内线听筒** | `jsexec` | `546 B`、`14 行`；`POST http://10.0.2.2:20728/`；宿主 `(0, eval)(src)`；`Error: …` 也以 HTTP 200 返回；旧身份是 `/dev/jsexec` | 拨号盘列出 8 个调用点（`fetch`、`window.open`、`comments_url`、`showLocalSdp`、`connectToPeer`、`mountHostFolder`、`unmountHostFolder`、原始 JS 控制台）；按下一个显示发出的 JS 与返回文本 |
| **邮差 / 取报童** | `fetch_articles` | `547 B`；从宿主页面 `fetch('https://mabbs.github.io/search.json')`；实测 **1,535,993 B / 184 篇**；压成 184 行缓存 | 显示 1.5 MB JSON 被压缩成 ~10 KB 索引的对比条 |
| **明信片 / 邮筒** | `comment`（GitHub Issues） | `2,530 B`、`69 行`；label `Gitalk,${aurl%.html}`；两个临时 JS 文件用 `jsexec` 解析；嵌入 Basic 凭据（**展示时务必脱敏**） | 取出一张"评论卡"：作者/时间/正文；旁边挂"请勿复制这把钥匙"的警示牌 |
| **旅行转换插头** | `curl` 兼容层 | `1,148 B`、`36 行`；`-s→-q`、`-I→--spider -S`、`-o→-O`、`-d→--post-data`、`-A→-U`、`-H→--header`、`-L/-O` 忽略、`-X` 警告；未知选项警告后继续 | 两排插孔（curl 标 / wget 标），插上不同插头显示实际 `exec wget …` 命令行；可实测 `curl -s -I http://127.0.0.1/` 的 200 响应 |
| **对讲机 / 网线** | `connector` | `2,955 B`、`82 行`（最新改动 2026-08-15 07:12:30 UTC）；`showLocalSdp()` / `connectToPeer('<token>')`；`P2P_LOCAL_IP=10.0.2.x`；`ip addr flush dev eth0`；`RTCPeerConnection({iceServers:[]})` + DataChannel `"p2p"`（无序、零重传）；三步握手 A→B→A | 两杯"对讲机"在桌面上配对：点击 A 生成 token，粘贴到 B 生成回执，再粘回 A 显示"=== 已连接 ==="；侧面贴一张"无 STUN/TURN，纯局域网"标签 |
| **抽屉 / 文件柜** | `mount_host` / `umount_host` + hostfs | `mount_host 327 B / umount_host 300 B`；`window.mountHostFolder()` → `showDirectoryPicker({id:"wasm-linux-hostfs",mode:"readwrite",startIn:"documents"})` → `"ok"` → `mkdir -p /mnt/host` → `mount -t virtiofs hostfs /mnt/host`；卸载反向 | 拉抽屉弹出"选择文件夹"手势提示（需 Chromium File System Access API）；抽屉里直接显示宿主目录；点击"解绑"先 guest `umount` 再宿主 `detach` |
| **小显示器 / 仪表盘** | `httpd` + `status.cgi` + `index.html` | `httpd -h /var/www/html` 监听 `0.0.0.0:80`；`index.html 11,877 B / 408 行`，每 `5000 ms` 轮询；`status.cgi 3,538 B / 121 行`，返回 **705 B** JSON；卡片：主机名 `Mayx-Blog`、内核 `Linux 7.1.5 wasm`、CPU `2 核`、负载 `0.08/0.02/0.01`、内存 `260096 kB`、Swap `未启用`、网卡 `eth0 up 10.0.2.15/24`、`lo unknown 127.0.0.1/8` | 让显示器实时刷新（或循环播放录制样本）；点开每个指标卡显示"来源：`/proc/uptime`、`/proc/loadavg`、`/proc/meminfo`、`/sys/class/net/eth0/statistics/rx_bytes`、`ip -o -4 addr show`" |
| **工牌 / 身份证** | `/etc/passwd`、`group`、`hosts`、`resolv.conf` | `root:x:0:0:root:/root:/bin/sh`（30 B）；`root:x:0:root`（14 B）；`127.0.0.1<TAB>localhost`（20 B）；运行时生成的 `nameserver 10.0.2.2`；`TZ=CST-8`、`HOME=/root`、`PATH=/bin:/sbin:/usr/bin:/usr/sbin` | 翻开工牌背面看单用户 root、无 shadow、无 inetd/login 的极简身份 |
| **空抽屉隔板** | 归档内的空目录 `/sbin`、`/usr/bin`、`/usr/sbin` | 归档时 0 项；`--install -s` 后 `63 / 173 / 54` 条 symlink；`/bin` 最终 `88 + 19 = 107` 项 | 空白格子被 378 个工具"叮叮叮"填满的启动动画 |
| **搬家纸箱 / 封条** | 归档本身 | `571,922 B gz → 1,273,856 B newc`；`25 文件 + 11 目录`；全 `root:root`；`070701`；`2488 × 512 B`；10 个脚本没有末尾换行；`connector` 是最后放进去的文件 | 开箱动画：gzip 外壳剥离 → 25 件物品悬浮；角落标注 `SHA-256 fa4b4d69…`；"mtime 是 2026 年 7–8 月，空目录却是 2025 年 11 月" |

**建议避免的失实文案**（易踩坑）：

- 不要把 `/bin/busybox` 说成"Linux 二进制/ELF"或"WASI 程序"——它是 wasm32 Linux-ABI 用户模块，由 @tombl/linux 内核加载。
- 不要说"归档包含 378 个 applet 文件/软链"——归档只有 25 个常规文件；378 条 softlink 是启动时 `--install -s` 现场生成的。
- 不要把 `jsexec` 描述成"受限 RPC/沙箱"——它是宿主页面全局作用域里的任意 JS eval，能调 `window.open`、`showDirectoryPicker` 等；只有虚拟链路内的 guest 能到达。
- 不要展示 `comment:32` 的完整凭据；用"硬编码 Basic 认证（已脱敏）"。
- 不要把 `show` 的错误提示说成"一定会打印"——管道状态取 `mdhl`，wget 失败时通常静默空正文（静态推演）。
- `status.cgi` 的内存"已用"是 `total - available`，与 `free` 命令的 `used` 口径不同；SWAP 恒 0 → 前端显示"未启用"。
- `mount_host` 的浏览器弹窗依赖 File System Access API（Chromium）；Firefox/Safari 会收到"hostfs 未初始化（浏览器不支持 File System Access API）"。

---

## 9. 风险与安全观察

1. **`comment:32` 硬编码 GitHub 凭据（敏感）**：`AUTH='Basic <base64>'`，Base64 长 84、解码后 61 字符（20 字符 id + `:` + 40 字符 secret），形态为 GitHub OAuth App 的 client_id:client_secret。该值随公开仓库发布，任何拿到归档的人都能提取；它会随每次 `comment` 请求以 `Authorization` 头发往 `api.github.com`（经宿主代理）。建议：项目方撤销/轮换该凭据，改为无凭据（接受 60 次/小时）或由用户自备 token；网站/图鉴展示时脱敏（本报告与 JSON 只保留前缀 `MzY1NTdh…`）。GitHub 对 OAuth app 客户端密钥的滥用可能影响应用配额或触发吊销。
2. **`jsexec` = 宿主页面任意 JS 执行**：guest 内任何进程可通过 `http://10.0.2.2:20728/` 调 `window.open`、`showDirectoryPicker`、`WebRTC`，以及页面全局可达的任何对象/API：`window.__gateway` 直接指向网关对象（`index.html:408`），`window.switchToVless`、`switchBackToDirect` 等也在全局（`:409-410`）；DOM、同源接口与页面作用域内的一切都在 eval 可达范围内。不要在这个 guest 里运行不可信脚本；若未来把 exec 服务暴露到 guest 之外，应立即加鉴权/限制。当前绑定 `gw.gatewayIp` 且只存在虚拟链路内，降低但仍不消除风险（guest 内任何网页/下载内容都可能利用）。
3. **`open` 的 JS 字符串拼接注入**：`var aurl = '$aurl'` 未转义远端 JSON；若 `search.json` 被篡改/被劫持，可通过单引号闭合注入任意 JS，而该 JS 经 `jsexec` 在宿主页面执行（比普通 XSS 更直接）。当前 `mabbs.github.io` 是托管在 GitHub Pages 的受信源（HTTPS），但供应链/账号失陷即升级为宿主页面接管。`connector` 的 token 同理（用户在终端粘贴的 token 进单引号字符串），但 token 本来就需要 eval 权限才能生成，收益有限。
4. **`fetch_articles` / `comment` 把网络错误当正常结果**：evalJS 永不抛 HTTP 错误，`Error: …` 文本被写进 `/tmp/articles` 或在 `comment` 里被 `Array.isArray` 判成"无评论/暂无评论"；`list` 后续对非数字 `num` 做 `-gt` 比较可能报错并卡在坏缓存。建议解析前校验并清理缓存。
5. **`show` 的错误处理被管道吞掉**：`wget … | mdhl || echo …`，wget 失败时 mdhl 正常退出 0，用户只看到空正文；排障时应单独看 wget 退出码。
6. **`curl` 的未引号展开**：`$wget_args` 分词会破坏含空格 header/data/文件名，甚至被 shell glob 意外展开；只适用于受控的简单参数。未知 `-` 选项仅警告后继续，`-X` 被忽略可能让调用方误以为用了 POST/PUT。
7. **`mount_host`/`umount_host` 的状态不一致窗口**：宿主 attach 成功而 guest mount 失败 → 页面认为已绑定；guest umount 成功而宿主 detach 失败 → guest 已卸载但页面仍绑定。脚本没有回滚/补偿；可重复执行 `umount_host` 或在页面刷新恢复。
8. **无认证的本地 httpd（信息暴露面有限）**：监听 guest 的 `0.0.0.0:80`，状态页只读、无认证；guest 内任何进程都能访问。所谓 `/http/80/` 是**每个访问者自己浏览器里**的 Service Worker 反向代理到**自己页面启动的那台 guest**——每开一个页面就是一台独立 WASM Linux，别的访问者看不到你的 guest，GitHub Pages 服务端也没有 `/http/80/` 资源。因此公网暴露面仅限于访问者本机浏览器；若未来把 guest httpd 端口经服务端隧道对外提供，才需要加认证。`status.cgi` 暴露主机名/内核/网卡信息，属预期设计。
9. **`/etc/passwd` 的 `x` 无 shadow、无登录程序**：不是提权面（本来就是 root shell）；若以后加入 `login`/`su`、网络服务或 SSH，需要补 shadow 与权限模型。
10. **`mdhl` 把控制字符当占位符，且不转义终端控制序列**：若博客正文本身含 `\001`–`\025` 控制字符，可能被 `convert()` 误解释/丢失；正常 Markdown 不会。链接 URL 直接拼进 OSC 8，正文里的其他 ESC/CSI 序列也不过滤；若渲染不可信 Markdown，恶意内容可向终端注入控制序列。目前只用于作者自己的博客（`show` 从受信 raw.githubusercontent.com 取正文），属受信内容。xterm.js 对 OSC 8 的支持因版本而异（本次终端转录里保留了 OSC 8 序列，实际渲染由 xterm 决定）。
11. **`connector` 的 IP 碰撞边缘**：见 §4.7，发起方重生成 IP 时 shell 不重配、gateway.guestIp 可能不同步；概率低但值得在 P2P 交互中规避（例如先检测或让 connectedInfo 也输出 `P2P_LOCAL_IP=`）。

---

## 10. 未解问题与未验证项

**A. 无法从归档/二进制直接确定**

1. BusyBox `v1.38.0.git` 对应的确切 git commit、`.config`、编译器版本/flags、libc 来源。二进制只有 `target_features`，无 name 段、无 DWARF、无编译器注释串；applet 列表与行为可测，但无法还原完整构建配方。
2. WASM `global[1]`、tag[0]、start 函数 func[4] 的确切语义；`seg1`（504 B，含 `0x0082b7d0`、`0x0086c9d0` 等指针样值）的结构——推测是 musl/工具链的 stdio/初始化数据，但未逐字节验证。
3. 两个 passive data 段由哪些函数、以何种顺序 `memory.init` 装载；`seg0` 开头 0x00–0x4d 的查表数据含义；`0x1b480` 后 378 个 u32 的精确用途（高度疑似 usage 偏移表，未解码）。
4. 每个 applet 对应的 wasm 函数索引/地址（无符号名，需动态 trace 或反编译调用表才可映射）。
5. `/bin` 目录条目 nlink=21 而其中只有 19 个文件；根目录 nlink=8 等目录 nlink 与子目录数并不严格一致；推测是生成 cpio 时的 stat 值/工具行为，不影响挂载。inode 起始值 139,366,681 的来源未知。
6. 10 个文本文件无末尾换行、部分脚本的 mtime 相差数秒的具体编辑历史；归档生成工具与命令未记录（很可能是 BusyBox/gen_init_cpio 或 `find | cpio` + gzip，但无法证实）。

**B. 本次未做端到端实测、仅有静态/宿主侧证据**

7. **未在真实 Chromium 中跑通 `mount_host`/`umount_host`**：Node 没有 `showDirectoryPicker`/`FileSystemDirectoryHandle`，也没有把 `fileSystemDevice(hostfs.fs,{tag:"hostfs"})` 加到测试机器上。因此"选目录 → virtiofs 挂载 → 读写 → detach"的成功路径来自宿主 `index.html`/`hostfs.js` 源码与 guest 脚本静态分析；`/proc/filesystems` 中出现 `virtiofs` 是唯一运行时旁证。真实挂载后的目录视图、只读权限表现、`cache:true` 行为未实测。
8. **未让 guest 的 `fetch_articles`/`list`/`show`/`open`/`comment`/`about`/`connector` 走真实宿主网关端到端运行**：我的 Node 验证机只挂了 console/entropy/ethernet，未启动 `fetchInternetGateway`；这些命令的宿主侧行为由源码 + 宿主 curl 对真实博客/GitHub API 的独立探测确认（`search.json` 184 篇、raw md 200/15,259 B、label 命中 issue #214/5 评论）。`jsexec` 的 eval 语义来自 `fetch-network.js` 源码，非浏览器内实测。
9. **`open` 的弹窗拦截与 `window.open` 返回**依赖浏览器策略与用户手势；未实测 Chrome/Safari/Firefox 各自的返回（null 还是 WindowProxy）与提示文案触发条件。`connector` 的 WebRTC 握手、DataChannel 连通性、IP 碰撞分支未实测（需两台真实浏览器/局域网）。
10. **`comment` 的完整输出**（评论格式、分页上限、>30 条截断、错误对象伪装为空、带换行/特殊字符的 body）未逐条实测；只验证了 issues 查询命中与 URL/label 规则。`comment:32` 凭据未用于任何请求（我没有用该凭据调用 API；label 查询用的是无认证 curl），其有效性/权限范围未验证。
11. **`show` 的 wget 失败静默**、`list` 遇到坏缓存的具体 BusyBox ash 报错、`curl` 的 `-d` 多数据/空格 header/`-X` 警告后的实际 wget 行为（仅静态分析；实测了 `-s`、`-I`、`-o`、未知 `-Z`）、`mdhl` 的表格/嵌套链接/极端输入未逐一实测。
12. **`status.cgi` 的其他边界**：无 IPv4 的网卡、更多接口（wlan0 等）、`/proc/uptime` 跨天、`/proc/meminfo` 缺字段、`ip` 不可用时的 `network: []` 分支、`df` 为何不显示 rootfs 行——未逐项构造。内存/负载/MAC/uptime 的具体数值是本次 Node（cpus:2、未接 hostfs）样本，不应写成常量；浏览器里 vCPU 数上限 8、接了 hostfs 设备、负载随宿主而变。
13. **`nixbld@localhost` 内核构建信息**是 `/proc/version` 运行时输出，不是归档内文字；@tombl/linux 内核细节由 runtime-analyst 负责，本报告未反编译 `vmlinux.wasm`。
14. **外站内容会变**：184 篇、1,535,993 B、#214/5 条评论均为 2026-12-15 快照；`search.json` 新增文章后编号/页数会变化，但脚本格式与算法不变。

**C. 交由队友/后续确认的交叉点**

15. `hostfs.js:597` 的"直写式"与 `index.html:232` 的"卸载时写回"注释冲突，以 hostfs 实现为准；网络/host 报告可细述 File System Access 写路径与 `cache:true`。
16. `connector` 的发起方 IP 碰撞分支（`webrtc-p2p.js:267-270` 与 `connectedInfo():182-188`）是否真的不同步 `gateway.guestIp`，建议 network-analyst 静态/动态确认。
17. 状态页经 Service Worker 反代 `/http/80/` 的完整消息协议见 `sw.js`/`fetch-network.js`/`index.html:283-336`；本报告只覆盖到"宿主可访问访客 httpd"。
18. 内核为何预建 `/root` 与 `/dev`（哪个函数/配置）留给 runtime 报告；本报告只给出诊断启动的观察事实。

---

## 11. 复现方法与证据文件

以下命令均在 `default-workspace` 下执行；`.work/initramfs/` 只是本次临时工作区（未提交），保留它便于复核。

```bash
# 1) 完整性
cd mabbs-linux
file initramfs.cpio && shasum -a 256 initramfs.cpio && stat -f '%z bytes' initramfs.cpio
gzip -lv initramfs.cpio

# 2) 解包（不修改原归档）
mkdir -p ../.work/initramfs/root
gzip -dc initramfs.cpio > ../.work/initramfs/initramfs.raw.cpio
cd ../.work/initramfs && xxd -l 16 initramfs.raw.cpio
cpio -itv < initramfs.raw.cpio > listing.txt 2>&1          # 36 条目 + trailer
(cd root && cpio -idmv < ../initramfs.raw.cpio)            # 解到 .work/initramfs/root

# 3) newc 头解析（实验脚本，输出 cpio_metadata.json）
python3 parse_cpio.py

# 4) WASM 静态分析
wasm-objdump -h root/bin/busybox          # 段表
wasm-objdump -x root/bin/busybox > busybox.objdump.txt
python3 parse_wasm.py                     # 提取 seg0.bin/seg1.bin
strings -n 4 root/bin/busybox > busybox.strings.txt
python3 - <<'PY'                          # 提取 378 个 applet 名到 applets.txt
d=open('seg0.bin','rb').read(); i=d.find(b'[\x00[[\x00acpid\x00'); j=i; out=[]
while d[j]!=0:
    k=d.index(b'\x00',j); out.append(d[j:k].decode()); j=k+1
open('applets.txt','w').write('\n'.join(out)+'\n'); print(len(out), hex(i), hex(j))
PY

# 5) 实机启动验证（Node 22.22.2，使用仓库 vendor/linux；脚本位于 .work/initramfs/）
node boot_test.mjs    # 首轮：--list / uname / ls / proc 等；输出 boot_test.out
node boot_test2.mjs   # 二轮：status.cgi / httpd 头 / ps / mounts / 安装映射；输出 boot_test2.out
node boot_test3.mjs   # 三轮：mdhl 样例 / curl 封装；输出 boot_test3.out
node boot_diag.mjs    # 诊断 initramfs：确认内核预建 /dev、/root；输出 diag.out
```

Node 验证脚本要点：`import { consoleDevice, entropyDevice, ethernetDevice, ethernetNetwork, spawnMachine } from '../../mabbs-linux/vendor/linux/dist/index.js'`；`consoleDevice(stdin, stdout)` 的 stdin 用一个可手动 `enqueue` 的 `ReadableStream`；`spawnMachine({ cpus: 2, cmdline: 'quiet', initcpio: new Uint8Array(await readFile('../../mabbs-linux/initramfs.cpio')), devices: [...] })`；等输出出现 `╰─` 后逐条发送命令，收集输出。**未修改 `mabbs-linux/` 任何文件**。

**本次产生的临时证据（均在 `.work/initramfs/`，非交付物）**

| 文件 | 内容 |
|---|---|
| `initramfs.raw.cpio`、`root/` | 原始解压流与解包树 |
| `listing.txt`、`cpio_metadata.json`、`parse_cpio.py` | cpio 清单与 36 条目全部头字段 |
| `busybox.objdump.txt`、`busybox.strings.txt`、`applets.txt`、`seg0.bin`、`seg1.bin`、`parse_wasm.py` | WASM 段/导入导出/数据段/applet 表证据 |
| `boot_test.out`、`boot_test2.out`、`boot_test2.clean.txt`、`boot_test3.out`、`diag.out` | Node 实机原始输出（前两者含 ANSI 转义；`boot_test2.clean.txt` 为去 ANSI 版） |
| `applet_install_map.json`、`bb_list_runtime.txt` | 实机得到 378 条 applet→安装目录映射、运行时 `--list` 输出（与静态表一致） |
| `search.json`、`gh_issues.json`、`search.headers`、`gh.headers` | 宿主侧 curl 实测的外部数据快照（2026-12-15） |
| `diag.cpio`、`testroot/`、`boot_diag.mjs` | 用于确认内核预建 `/dev`、`/root` 的最小诊断 initramfs |

**宿主侧核对命令（只读，未改仓库）**

```bash
curl -sS https://mabbs.github.io/search.json | python3 -c 'import sys,json;d=json.load(sys.stdin);print(type(d).__name__,len(d));print(d[0])'
curl -sS -o /dev/null -w '%{http_code} %{size_download}\n' 'https://raw.githubusercontent.com/Mabbs/mabbs.github.io/refs/heads/master/_posts/2026-12-01-ai.md'
curl -sS 'https://api.github.com/repos/Mabbs/mabbs.github.io/issues?labels=Gitalk,/2026/12/01/ai' | python3 -c 'import sys,json;d=json.load(sys.stdin);print([(x["number"],x["title"],x["comments"],x["comments_url"],x["state"]) for x in d])'
curl -sS https://mabbs.github.io/humans.txt
```

---

## 附录 A：25 个文件的完整 SHA-256

```
dfd6c834901c5796bfa21805cbd036ce3ce9edd251aaf2f7c85c814c5aad9b75  init
59dd3b8f0f88d0e54fc3907964039acbf2020d3887da24ba126dc7035b063920  bin/umount_host
fcec64924ecd712d442e3462089ca8b01cad3d3b67290010e13beb5d45b42ba6  bin/comment
8f66dd98e82f37d0e0f2a2cf6cb229c4c04028bb1d4d3f4b08b33ece05b8da7c  bin/ll
0582a12e12717f94274533b3dcaf5a934d3e611d630991dc2a53c62f14977059  bin/show
5613583cf6ae6f6546996b0d629b8ababa2f2bd36a7512f802446711626d9d29  bin/cls
48c78aa8b0f41698e982e41257f8cf2b90f26e061856ca17d87833e1a822c3f9  bin/mdhl
7ec669533eb7d6f4ad8625b409b55d66df93657fc55b58aab0d889b2219acc22  bin/about
53163e40bcd9ae3e398f22f5d2af130a29c6de0339baa0fddffea8e01a4a2279  bin/blog
8d0c9e1ff3ded38958f9945120c3872fb974a0be4bd8f9e75ab0f1d24b6eda51  bin/jsexec
f772c352356483bbe0a44eb07b1f156df8e88920ae3d0325f38026be0ba6df9c  bin/busybox
c6df7ab3ef6060befe53e59f59980698da841d9e34b3652a4d485b6e7af03ab0  bin/curl
e656e5f3614874ed0bef52362fba449a7686203ed05d0d44813b3c41033aa6e4  bin/mount_host
c26fed3a5efa9b06fc0d8494db0c62d473bd822482830dd210662ea91240156d  bin/list
34115e6b8f86931517a7731f071f2e5e0e271ff184ed6df34e0017887ba86432  bin/connector
b018325c6be9180c969e3c76b9a3ebb9c7a949806a1315c621788dc61326a628  bin/la
622639fdbca171b2b215c0b0d048148b5dba9285c2568b33589743fc9b3bcf83  bin/open
c9e98954cfbd6e46e0352a03672ce2c9483289666dd3040c72b8525c4d4530a1  bin/fetch_articles
a88b918fe99c4369e9cfd33fdda76325cac1e42d39872d06f2c418ba6470122f  bin/l
becf8ee211b37b6b281a1f68e7c5e38e4e4ed7f4686804af4184c9527e2efd99  bin/p
244f0718ee2a9d6862ae59d6c18c1dd1568651eada91a704574fa527fbac2b3a  etc/group
02c82a9ffce44f1517b0b64380e11ea41d15812267a0fbff97221b5a6921df50  etc/hosts
79492b90d473e2387338ef1518dfbceb9e3392ae5740235a6696621e42218efa  etc/passwd
7cd5d88bfd9e47c1e767e0e9591a8f3e37f868f5809211e24cf4ad45a15cd98d  var/www/html/index.html
75f7077d9655d3abf351b8707e5c58a0c02252965d24cf1bd450b2094cc38afd  var/www/html/cgi-bin/status.cgi
```

归档本身：`fa4b4d691d38bc7fc3b5decd7195671d0d19808a806cc1fa3a73f5ab2d5e1088  initramfs.cpio`（571,922 B）；解压后 newc：`815b162cd2508651eae88a4b1d864ab4b05c251ef05c0c20c943cbfb673202f8`（1,273,856 B）。

## 附录 B：378 个 applet 的完整名单（按安装目录）

> 运行时 `/bin/busybox --list` 与静态 applet 表逐项一致。以下为实机 `/bin/busybox --install -s` 后的目录归属；`initramfs.json → busybox.applets_by_install_dir` 有同样的数组。

### `/bin` — 核心系统与 shell 工具（88 个）

`arch`, `base32`, `base64`, `cat`, `chattr`, `chgrp`, `chmod`, `chown`, `cp`, `cpio`, `cttyhack`, `date`, `dd`, `df`, `dmesg`, `dnsdomainname`, `dumpkmap`, `echo`, `ed`, `egrep`, `false`, `fatattr`, `fdflush`, `fgrep`, `fsync`, `getopt`, `grep`, `gunzip`, `gzip`, `hostname`, `hush`, `ionice`, `iostat`, `ipcalc`, `kbd_mode`, `kill`, `link`, `linux32`, `linux64`, `ln`, `login`, `ls`, `lsattr`, `lzop`, `mkdir`, `mknod`, `mktemp`, `more`, `mount`, `mountpoint`, `mpstat`, `mt`, `mv`, `netstat`, `nice`, `pidof`, `ping`, `ping6`, `pipe_progress`, `printenv`, `ps`, `pwd`, `resume`, `rev`, `rm`, `rmdir`, `rpm`, `run-parts`, `scriptreplay`, `sed`, `setarch`, `setpriv`, `setserial`, `sh`, `sleep`, `stat`, `stty`, `su`, `sync`, `tar`, `touch`, `true`, `umount`, `uname`, `usleep`, `vi`, `watch`, `zcat`

### `/sbin` — 系统管理/网络/模块工具（63 个）

`acpid`, `adjtimex`, `arp`, `blkid`, `blockdev`, `depmod`, `fdisk`, `findfs`, `freeramdisk`, `fsck`, `fsck.minix`, `fstrim`, `getty`, `halt`, `ifconfig`, `ifdown`, `ifenslave`, `ifup`, `insmod`, `ip`, `ipaddr`, `iplink`, `ipneigh`, `iproute`, `iprule`, `iptunnel`, `klogd`, `loadkmap`, `logread`, `losetup`, `lsmod`, `makedevs`, `mdev`, `mkdosfs`, `mke2fs`, `mkfs.ext2`, `mkfs.minix`, `mkfs.vfat`, `mkswap`, `modinfo`, `modprobe`, `nameif`, `pivot_root`, `poweroff`, `raidautorun`, `reboot`, `rmmod`, `route`, `run-init`, `runlevel`, `setconsole`, `slattach`, `start-stop-daemon`, `sulogin`, `switch_root`, `sysctl`, `syslogd`, `tunctl`, `udhcpc`, `uevent`, `vconfig`, `watchdog`, `zcip`

### `/usr/bin` — 用户态文本、网络与杂项工具（173 个）

`[`, `[[`, `ascii`, `awk`, `basename`, `bc`, `beep`, `blkdiscard`, `bunzip2`, `bzcat`, `bzip2`, `cal`, `chpst`, `chrt`, `chvt`, `cksum`, `clear`, `cmp`, `comm`, `crc32`, `crontab`, `cryptpw`, `cut`, `dc`, `deallocvt`, `diff`, `dirname`, `dos2unix`, `dpkg`, `dpkg-deb`, `du`, `dumpleases`, `eject`, `env`, `envdir`, `envuidgid`, `expand`, `expr`, `factor`, `fallocate`, `fgconsole`, `find`, `flock`, `fold`, `free`, `ftpget`, `ftpput`, `fuser`, `getfattr`, `groups`, `hd`, `head`, `hexdump`, `hostid`, `id`, `install`, `ipcrm`, `ipcs`, `killall`, `last`, `less`, `logger`, `logname`, `lpq`, `lpr`, `lsof`, `lspci`, `lsscsi`, `lsusb`, `lzcat`, `lzma`, `man`, `md5sum`, `mesg`, `microcom`, `mkfifo`, `mkpasswd`, `nc`, `nl`, `nmeter`, `nohup`, `nproc`, `nslookup`, `od`, `openvt`, `passwd`, `paste`, `patch`, `pgrep`, `pkill`, `pmap`, `printf`, `pscan`, `pstree`, `pwdx`, `readlink`, `realpath`, `renice`, `reset`, `resize`, `rpm2cpio`, `rx`, `script`, `seq`, `setfattr`, `setkeycodes`, `setsid`, `setuidgid`, `sha1sum`, `sha256sum`, `sha3sum`, `sha512sum`, `showkey`, `shred`, `shuf`, `smemcap`, `softlimit`, `sort`, `split`, `ssl_client`, `strings`, `sum`, `sv`, `svc`, `svok`, `tac`, `tail`, `taskset`, `tcpsvd`, `tee`, `telnet`, `test`, `tftp`, `time`, `timeout`, `top`, `tr`, `traceroute`, `traceroute6`, `tree`, `truncate`, `ts`, `tsort`, `tty`, `ttysize`, `udhcpc6`, `udpsvd`, `unexpand`, `uniq`, `unix2dos`, `unlink`, `unlzma`, `unxz`, `unzip`, `uptime`, `users`, `uudecode`, `uuencode`, `vlock`, `volname`, `w`, `wall`, `wc`, `wget`, `which`, `who`, `whoami`, `whois`, `xargs`, `xxd`, `xz`, `xzcat`, `yes`

### `/usr/sbin` — 守护进程/服务类工具（54 个）

`add-shell`, `addgroup`, `adduser`, `arping`, `brctl`, `chat`, `chpasswd`, `chroot`, `crond`, `delgroup`, `deluser`, `dhcprelay`, `dnsd`, `ether-wake`, `fakeidentd`, `fbset`, `fdformat`, `fsfreeze`, `ftpd`, `httpd`, `i2cdetect`, `i2cdump`, `i2cget`, `i2cset`, `i2ctransfer`, `ifplugd`, `killall5`, `loadfont`, `lpd`, `mim`, `nanddump`, `nandwrite`, `nbd-client`, `nologin`, `ntpd`, `partprobe`, `powertop`, `rdate`, `rdev`, `readahead`, `readprofile`, `remove-shell`, `seedrng`, `setfont`, `setlogcons`, `tftpd`, `ubiattach`, `ubidetach`, `ubimkvol`, `ubirename`, `ubirmvol`, `ubirsvol`, `ubiupdatevol`, `udhcpd`

> 校验：88 + 63 + 173 + 54 = **378**，与 `/bin/busybox --list` 的 378 行一一对应。`/bin` 最终 107 项 = 88 条链接 + 19 个真实文件（18 个自定义脚本 + `/bin/busybox` 本身）。

---

*报告完。配套机读摘要：`mabbs-linux-atlas/research/initramfs.json`。所有实测原始输出保存在 `.work/initramfs/`（临时工作区），未修改 `mabbs-linux/` 与网站源码。*
