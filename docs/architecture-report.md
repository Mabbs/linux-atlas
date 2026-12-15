# Mayx's Blog Terminal 全面架构分析报告

> 对象：[`Mabbs/linux`](https://github.com/Mabbs/linux) · `main` @ `37325d9`（2026-08-30，"update"）
> 分析快照：2026-12-15 · 范围：全部 53 个受版本控制文件、65 个提交，以及 `initramfs.cpio` 的逐字节解包与实机启动验证。
> 站点上线：[mabbs.github.io/linux-atlas](https://mabbs.github.io/linux-atlas/)（GitHub Actions → GitHub Pages）· 源码：[Mabbs/linux-atlas](https://github.com/Mabbs/linux-atlas) · 真实启动（上游原版线上终端）：[mabbs.github.io/linux](https://mabbs.github.io/linux/)
>
> 配套材料：逐条证据见 [`research/initramfs.md`](../research/initramfs.md)、[`research/runtime.md`](../research/runtime.md)、[`research/network-host.md`](../research/network-host.md) 及其 JSON 数据；可视化成品见本站首页与 [`screenshots/`](../screenshots/)。

---

## 0. 一页结论

**这不是"用网页模拟一个 Linux 终端"，而是一台把浏览器当裸机、用 WebAssembly 运行的 Linux 7.1.5 工作站。**

| 层 | 事实 | 规模 |
|---|---|---|
| 内核 | `vmlinux.wasm`：真实 Linux 7.1.5，由 `@tombl/linux` 打包；clang/LLD 19.1.7，`nixbld@localhost` 构建，`wasm` 架构，SMP | 4,324,823 B · 11,067 个定义函数 · 33 imports / 8 exports |
| 内存 | `env.memory` 为 shared memory32；主线程 + Workers 共享；初始 23 页内核 + 9 页 initramfs | 32 页 = 2 MiB；JS 上限 0x1000 页 = 256 MiB |
| 设备 | 自定义 `virtio,wasm` packed virtqueue + IRQ：console、net、fs、entropy 已接线；block、vsock 未接线 | 6 种设备 |
| 用户态 | `/bin/busybox` 本身也是 WASM MVP 模块（不是 ELF，也不走 WASI），经内核 `binfmt_wasm.c` 装入，系统调用转 `linux.syscall` 导入 | 1,230,518 B · BusyBox v1.38.0.git · 378 applets |
| initramfs | gzip 压缩的 newc CPIO；PID 1 是一个 888 字节的 `/init` shell 脚本 | 571,922 B → 解压 1,273,856 B；25 个常规文件 + 11 个目录，全部 root:root |
| 外部世界 | 浏览器宿主实现整套"假互联网"：DNS 合成、HTTP 隧道、TLS 终结、CGI 反代、DoH、`eval` RPC、WebRTC 二层网桥；后期加入 VLESS / WSS 隧道 | 11 个自有文件共 702,463 B；42 个 vendor 文件共 5,920,455 B；仓库合计 6,622,918 B |
| 交付形态 | 纯静态页面：无需后端、无需安装；由浏览器标签页、Service Worker、Web Worker 与 WASM 组成 | 53 tracked files · 65 commits · 1 位作者 · 42 天 |

三个反直觉之处：

1. **连用户态都是 WASM**：内核不是"模拟器里的程序"，而是 WASM 模块；用户态的 BusyBox 同样是 WASM，只是被内核当作可执行格式装配。
2. **整个互联网被折叠成一个 IP**：Direct 模式下，DNS 的 A 记录统一回答 `203.0.113.1`，真实目的地从 HTTP `Host` 头还原，再由浏览器 `fetch()` 出网。
3. **宿主与 guest 的"总线"是 HTTP 上的一段 `eval`**：`/bin/jsexec` 把 stdin 脚本 POST 到 `10.0.2.2:20728`，宿主页面用 `(0,eval)(src)` 执行后把结果原路返回。博客抓取、`window.open`、挂载本地文件夹、WebRTC 建链都走这条捷径。

---

## 1. 全局架构

```
┌──────────────────────────── 浏览器标签页（Host / 宿主）────────────────────────────┐
│  coi-serviceworker ── 补齐 COOP/COEP/CORP，首访自刷新一次                              │
│  index.html ── xterm.js 5.5.0 界面、启动编排、状态机、事件绑定                         │
│                                                                                        │
│  fetch-network.js  ←─ 网关进程（宿主侧）                                               │
│    ├─ DNS 合成 / DoH / HTTP 代理 / TLS 终结 / jsexec(eval)                             │
│    ├─ Service Worker 协作（sw.js，/http/ 作用域）反向代理 guest httpd                    │
│    ├─ WebRTC P2P 桥（webrtc-p2p.js）                                                   │
│    ├─ hostfs 适配（hostfs.js）→ File System Access API                                 │
│    └─ VLESS 出网（vless-gateway.js + vendor/tcpip-wire.js）                           │
│                                                                                        │
│  ┌─────────────── WebAssembly 实例（主线程 + Workers，共享 memory）────────────────┐  │
│  │  vmlinux.wasm  ── Linux 7.1.5（arch=wasm, SMP）                                  │  │
│  │    virtio,wasm 设备：console(3) · net(1) · entropy(4) · fs(26 可选)              │  │
│  │    │ binfmt_wasm.c                                                              │  │
│  │    ▼                                                                            │  │
│  │  /bin/busybox（WASM MVP 进程）── 378 applets + 19 个 shell/awk 脚本             │  │
│  │    /init (PID 1) → blog / httpd / 交互 sh on hvc0                              │  │
│  │    /bin/{list,show,open,comment,about} + mdhl(AWK) + jsexec/connector/mount_host │  │
│  │    /var/www/html/{index.html, cgi-bin/status.cgi}                              │  │
│  └────────────────────────────────────────────────────────────────────────────────┘  │
│                                                                                        │
│  ┌── 可选：另一台 guest（对等端）──┐    WebRTC DataChannel（unordered, unreliable）     │
│  └─────────────────────────────────┘                 or WSS + VLESS → 远端出口          │
└────────────────────────────────────────────────────────────────────────────────────────┘
```

一条请求的两种世界观：

- **Direct 模式**：guest 的包只走到宿主 → 宿主代为访问公网。guest 看到的是一个假 IP 和一段被还原的 Host。
- **VLESS 模式**：guest 访问真实公网 IP → `LwipNat` 在宿主侧把目标地址改写成 `10.0.2.2:20000–60000` 注入同一 lwIP 栈 → 接受连接后 splice 到 WSS → 远端服务端出网。它既是"第二张网卡"，也意味着站点具备任意 TCP 出口代理的能力。

---

## 2. 仓库全量清点

### 2.1 自有 11 个文件（702,463 B）

| 文件 | 字节 | 行数 | 职责 | 关键事实 / 观察 |
|---|---:|---:|---|---|
| `index.html` | 15,339 | 455 | 宿主页面与启动编排 | xterm、状态与 UI、COOP/COEP 自检、SW 消息桥、hostfs/网关/WebRTC 控制 API 装配、`spawnMachine()`；错误时显示红字报错 |
| `fetch-network.js` | 32,587 | 772 | 浏览器里的"整个互联网" | tapA/tapB、DNS 合成 + DoH、80/443 代理、forge TLS 终结、jsexec、SW 协作、VLESS 切换钩子（`_vlessIntercept` / `_natUntranslate`）、`_http` 服务 |
| `hostfs.js` | 20,447 | 645 | 宿主目录 → virtio-fs 后端 | File System Access API；适配 FUSE 请求；终版直写；仅 Chromium；`readOnly` 只在 `access()` 检查 |
| `vless-gateway.js` | 39,035 | 974 | VLESS + WSS 隧道与 NAT | `VlessTunnel` / `TunnelManager` / `LwipNat`；DNAT 改写与回程还原；退避重连；无 mux |
| `webrtc-p2p.js` | 12,464 | 285 | 把 DataChannel 当以太网线 | 无 STUN/TURN 的 `RTCPeerConnection`；手工信令 token；ARP 过滤与防回环指纹；二层帧转发 |
| `sw.js` | 7,506 | 154 | 反向代理 Service Worker | 作用域 `<base>/http/`；postMessage 协议；页面侧回源 `gw._http.fetch`；超时与错误页 |
| `coi-serviceworker.min.js` | 1,807 | — | 跨源隔离垫片（mini-coi 风格） | 给成功响应补 COOP `same-origin` / COEP `require-corp` / CORP `cross-origin`；首次无 controller 时自刷新 |
| `initramfs.cpio` | 571,922 | — | 初始用户态归档 | gzip + newc CPIO；36 条真实条目 + trailer；详见 §4 |
| `LICENSE` | 1,227 | — | MIT（项目自身代码） | 与 `vendor/linux/LICENSE` 字节相同；内核二进制为 GPL-2.0-only WITH Linux-syscall-note（见 vendor README） |
| `README.md` | 129 | — | 两行简介 | 由 `tombl/linux` 驱动 |
| `.nojekyll` | 0 | — | 告诉 GitHub Pages 跳过 Jekyll | 保证原样托管 |

> 仓库自身代码约 3,285 行 JS/HTML（不含 xterm 与压缩后的 coi 垫片），加上 BusyBox 的 19 个脚本、AWK 高亮器与状态页，全部运行在静态托管上。

### 2.2 Vendor 的 42 个文件（5,920,455 B）

| 分组 | 文件 | 大小 | 来源 / 版本 | 本站关注点 |
|---|---|---:|---|---|
| `vendor/linux/` | 34 个文件（含 `vmlinux.wasm`、`dist/*.js`、`.d.ts`、`package.json`、`LICENSE`、`README.md`） | 4,493,982 B | `@tombl/linux` `0.0.0-5220715e`（上游 commit `5220715e`） | `vmlinux.wasm` 4,324,823 B；`dist/index.js` 14,510 B 暴露 `boot()` 等；`worker.js` 17,276 B 管额外 vCPU/内核线程；virtio 各设备驱动；`virtio/fs.js` 36,404 B 最大 |
| `vendor/forge/forge.js` | 1 | 584,581 B | node-forge 1.4.0 + 本地 TLS 1.2 补丁 | 补丁净增 93 行（+111/−18）：新增 SHA-256 PRF、握手/MAC 哈希；新增 `TLS_RSA_WITH_AES_128_CBC_SHA256` (0x003C) 与 `TLS_RSA_WITH_AES_256_CBC_SHA256` (0x003D)；原有两条 SHA-1 套件是上游自带。**无 TLS 1.3、无 ECDHE、无 AEAD** |
| `vendor/xterm/` | `dist.js` 561,010 B + `xterm.css` 5,558 B | 566,568 B | `@xterm/xterm` 5.5.0 + `addon-fit` 0.10.0 + `addon-webgl` 0.18.0 单文件包 | 终端视图层；WebGL 渲染器 + fit 自适应；本站站点不加载它，上游线上原版终端才加载（本站不打包） |
| `vendor/tcpip/` | `dist/index.js` 73,351 B + `tcpip.wasm` 93,857 B | 167,208 B | lwIP 编译为 WASI/WASM | 286 个函数、31 exports；`createStack()`；raw TCP/UDP/ICMP/etharp/bridgeif |
| `vendor/tcpip-http/` | `dist/index.js` 25,318 B + `http_parser.wasm` 56,324 B | 81,642 B | `@tcpip/http` 风格封装；llhttp | `createHttp(tcp, {parser}) → {fetch, serve}`；HTTP/1.1 请求解析与响应组装 |
| `vendor/tcpip-wire.js` | 1 | 26,474 B | 本地新增（VLESS 阶段） | 可读的以太网/ARP/IPv4/ICMP/TCP/UDP 编解码与校验和，46 个导出；只被 `vless-gateway.js` 使用 |

Vendor 总计 42 文件 5,920,455 B；其中仅 `vmlinux.wasm` 就占 vendor 体积的 73.1%，`xterm/dist.js` 占 9.5%。自有文件里，`initramfs.cpio` 解压后的常规文件负载有 1,269,005 B，其中 `bin/busybox` 的 1,230,518 B 就占 96.97%，其余 24 个文本/脚本文件合计仅 38,487 B。

---

## 3. 内核与运行时：`@tombl/linux` 到底做了什么

### 3.1 `vmlinux.wasm` 的静态事实

- **大小**：4,324,823 B；WASM 模块带自定义段 `.linux.sections`、`.linux.initramfs`、`target_features`。
- **内核版本串**：`Linux version 7.1.5 (nixbld@localhost) (clang 19.1.7, LLD 19.1.7) # SMP 1970-01-01 00:00:00 UTC`。构建者不是 "mixbl"（终端点阵字体的视觉误读），`uname -m` 实测返回 `wasm`。
- **结构规模**：WASM 定义函数 11,067 个；33 个 imports（核心是 `env.memory`，min 23 页、max 65,536 页、shared；`env` 其余为宿主提供的内核胶水）；8 个 exports（含 `boot`、`target_features` 相关导出）。
- **内存**：初始 23 页内核 + `ceil(571,922 / 65,536) = 9` 页 initramfs = 32 页 = 2 MiB；`@tombl/linux` 的 JS 侧把上限压到 `0x1000` 页 = 256 MiB，避免浏览器 shared memory 分配过大。
- **启动**：主线程实例化并调用 `boot()`；内核为额外 vCPU / 内核线程在 Worker 中再次实例化同一模块并共享 `WebAssembly.Memory`（SMP）。initramfs 随模块内嵌，由内核自解压。
- **用户态装载**：`arch/wasm/kernel/binfmt_wasm.c` 注册 WASM 可执行格式；`/bin/busybox` 等 WASM 二进制经它映射为内核进程。WASM 用户代码的导入表只有 `linux.syscall`、`get_thread_area`、`copy_siginfo` 等少数内核胶水，无 WASI。

### 3.2 `virtio,wasm` 设备模型

不是 PCI 模拟，而是**共享内存里的 packed virtqueue + IRQ 通知**：设备一端在宿主 JS，驱动一端在内核里；队列描述符放在共享线性内存，宿主处理完 `notify` 后 `trigger_irq(irq)`。

| 设备 | virtio id | 状态 | 资源与接口 | 用途 |
|---|---:|---|---|---|
| `virtio-console` | 3 | 已接线 | `/dev/hvc0`，2 个队列 | guest 的 tty 与早期启动日志 → 宿主 xterm；window resize 写回 config 触发 SIGWINCH |
| `virtio-net` | 1 | 已接线 | `eth0`；宿主/内核帧带 12 字节自定义 MAC 头；256 帧缓冲 | 全部网络（Direct / VLESS / P2P）的以太网口 |
| `virtio-fs` | 26 | 可选 | FUSE 7.x；`max_write` 1 MiB、16 pages；站点默认 `cache: true`，只缓存 FUSE 元数据/名字约 1 s | 把宿主 `FileSystemDirectoryHandle` 挂成 `/mnt/host`；不选目录也可正常启动 |
| `virtio-entropy` | 4 | 已接线 | `crng` | 启动时 `random: crng init done` 的来源；对应桌面上的咖啡杯 |
| `virtio-block` | 2 | **未接线** | 驱动已打包 | 桌面机箱标签里的"未接线"；初版曾用 blockDevice 方案，后废弃 |
| `virtio-vsock` | 19 | **未接线** | 驱动已打包 | 预留，未使用 |

> 本站的"机箱接线板"卡片直接映射这张表：console / net / fs / entropy 亮起，fs 标注"可选"，block / vsock 置灰。

---

## 4. initramfs 逐字节拆解（25 个常规文件）

### 4.1 容器与元数据

- 文件：`initramfs.cpio`，**571,922 B**；gzip 头 mtime = 0（可复现构建）；解压后 newc CPIO **1,273,856 B**。
- 扫描结果：**36 条真实归档条目**（25 个常规文件 + 11 个目录）+ 1 条 `TRAILER!!!`。11 个目录条目是 `.`、`usr`、`usr/bin`、`usr/sbin`、`bin`、`sbin`、`etc`、`var`、`var/www`、`var/www/html`、`var/www/html/cgi-bin`；归档里**没有** `/dev`、`/root`、`/proc`、`/sys`、`/tmp`、`/home`。
- 归档内所有条目 uid/gid 均为 0（root:root）；权限：**21 个 0755、4 个 0644**；无软链、无硬链、无设备节点；常规文件负载合计 **1,269,005 B**。
- 11 个目录不会出现在 `find` 的常规文件清单里，但 `/dev`、`/root` 由内核在运行 `/init` 前预建（用诊断 initramfs 实测）；`/proc`、`/sys`、`/dev/pts`、`/tmp`、`/home` 等由 `/init` 挂载或创建。

### 4.2 25 个常规文件全表

| # | 路径 | 字节 | 权限 | SHA-256 前缀 | 它是什么 |
|---:|---|---:|---|---|---|
| 1 | `bin/about` | 104 | 755 | `7ec669533e` | `wget` 拉取 `humans.txt`，展示作者与站点信息 |
| 2 | `bin/blog` | 1,288 | 755 | `53163e40bc` | 彩色帮助与命令总览；`/init` 启动时调用，即开机横幅 |
| 3 | `bin/busybox` | 1,230,518 | 755 | `f772c35235` | WASM 用户态核心：BusyBox v1.38.0.git，378 个 applet；`--install -s` 现场建软链 |
| 4 | `bin/cls` | 34 | 755 | `5613583cf6` | 清屏：`exec busybox clear` |
| 5 | `bin/comment` | 2,530 | 755 | `fcec64924e` | 按文章序号查 Gitalk Issue 与评论；内嵌 Basic 凭据（**安全风险**，本文不复述值） |
| 6 | `bin/connector` | 2,955 | 755 | `34115e6b8f` | P2P 握手壳：解析 token / `P2P_LOCAL_IP`，经 jsexec 调 WebRTC 桥并重配 `eth0` |
| 7 | `bin/curl` | 1,148 | 755 | `c6df7ab3ef` | wget 翻译层：映射 `-s/-v/-o/-I/-A/-H/-d` 等参数，遇 URL 即 `exec wget` |
| 8 | `bin/fetch_articles` | 547 | 755 | `c9e98954cf` | 用 jsexec 在宿主 `fetch(search.json)`，格式化写入 `/tmp/articles` 缓存 |
| 9 | `bin/jsexec` | 546 | 755 | `8d0c9e1ff3` | 把 stdin 的 JS POST 到 `10.0.2.2:20728`，宿主页面执行并输出结果 |
| 10 | `bin/l` | 40 | 755 | `a88b918fe9` | `ls -CF`：按列彩色显示 |
| 11 | `bin/la` | 40 | 755 | `b018325c6b` | `ls -la`：含隐藏项长列表 |
| 12 | `bin/list` | 1,079 | 755 | `c26fed3a5e` | 文章分页列表：10 篇/页、ANSI 配色，读取 `/tmp/articles` |
| 13 | `bin/ll` | 39 | 755 | `8f66dd98e8` | `ls -l` 长列表 |
| 14 | `bin/mdhl` | 9,196 | 755 | `48c78aa8b0` | 纯 AWK Markdown → 终端高亮器：占位符 + 栈式还原 + OSC 8 超链接 |
| 15 | `bin/mount_host` | 327 | 755 | `e656e5f361` | jsexec 调 `window.mountHostFolder()`，再 `mount -t virtiofs hostfs /mnt/host` |
| 16 | `bin/open` | 946 | 755 | `622639fdbc` | jsexec 调 `window.open`，在浏览器新标签打开文章 |
| 17 | `bin/p` | 36 | 755 | `becf8ee211` | ps 别名：`exec busybox ps` |
| 18 | `bin/show` | 965 | 755 | `0582a12e12` | 拼 `raw.githubusercontent` Markdown 地址，`wget` 管道给 `mdhl` 上色 |
| 19 | `bin/umount_host` | 300 | 755 | `59dd3b8f0f` | `umount /mnt/host`，再经 jsexec 调 `window.unmountHostFolder()` |
| 20 | `etc/group` | 14 | 644 | `244f0718ee` | `root:x:0:root` |
| 21 | `etc/hosts` | 20 | 644 | `02c82a9ffc` | `127.0.0.1 localhost` |
| 22 | `etc/passwd` | 30 | 644 | `79492b90d4` | `root:x:0:0:root:/root:/bin/sh` |
| 23 | `init` | 888 | 755 | `dfd6c83490` | PID 1 启动脚本：装 applet 链接、挂伪文件系统、配网、启动 blog / httpd / 交互 shell |
| 24 | `var/www/html/cgi-bin/status.cgi` | 3,538 | 755 | `75f7077d96` | POSIX sh CGI：读 `/proc`、`/sys`、`uname`、`ip`，输出 JSON |
| 25 | `var/www/html/index.html` | 11,877 | 644 | `7cd5d88bfd` | 状态监控前端：内联 CSS/JS，每 5000 ms 轮询 `cgi-bin/status.cgi` 并渲染 |

> 逐文件的完整 SHA-256、线级分析、十六进制/结构摘录见 [`research/initramfs.md`](../research/initramfs.md) 与 [`research/initramfs.json`](../research/initramfs.json)。

### 4.3 PID 1：`/init` 的六步开机

1. **建 applet 链接**：`/bin/busybox --install -s`，用软链把 378 个 applet 挂到 `/bin`(88)、`/sbin`(63)、`/usr/bin`(173)、`/usr/sbin`(54)。所以归档里只有 25 个文件，启动后 `/bin` 最终态却有 107 项 = 19 个真实文件 + 88 条软链。
2. **挂伪文件系统**：`mkdir -p /dev /proc /sys /tmp /home`，`chmod 1777 /tmp`；依次挂 proc、sysfs、devtmpfs、devpts。
3. **设置环境**：hostname `Mayx-Blog`；彩色双行 PS1；`TERM=linux`、`HOME=/root`、`PATH`；导出四段。
4. **拉起 eth0**：`10.0.2.15/24`，默认路由 `10.0.2.2`，DNS `10.0.2.2`；找不到网卡时打印中文提示（不阻断）。
5. **开机横幅 + Web 状态页**：先执行 `blog` 打印彩色帮助（这就是开机横幅）；再 `httpd -h /var/www/html` 在后台启动 BusyBox httpd。
6. **交互 shell**：`while true; do setsid cttyhack sh </dev/hvc0 >/dev/hvc0 2>&1; done`，在 virtio console 上不断拉起登录 shell；退出后自动重生。

观察与边界：
- 在 Node 22 中用 `@tombl/linux` 直接启动**原始** initramfs 可以跑通：`uname -s -n -r -m` → `Linux Mayx-Blog 7.1.5 wasm`；httpd 监听 `0.0.0.0:80`；`status.cgi` 返回 JSON。
- 在真实浏览器中，某次启动时 `/init` 的 `grep` 曾报错（BusyBox WASM 环境的边界差异），但未阻断后续 shell 与网络就绪；Node 22 复现实验无此错误。
- `while true` 意味着没有真正的关机流程；`umount_host` 只是解绑命令，不是关机。

### 4.4 `/bin/busybox`：1.23 MB 的 WASM 用户态

- 大小 1,230,518 B；ELF 检查为否；WASM MVP 模块（无 WASI）。
- imports：`env.memory`（**min/max 135 页、shared**）、`linux.syscall`、`linux.get_thread_area`、`linux.copy_siginfo`（以及少量胶水）；exports：`_start` 与间接函数表。权限 0755，是 initramfs 内最大的文件。
- 版本串 `BusyBox v1.38.0.git (1980-01-01 ...)`；`--list` 共 **378 个 applet**；`sh`、`awk`、`wget`、`httpd`、`mount`、`ip`、`setsid`、`cttyhack`、`uname`、`grep` 等都在其中。
- 脚本解释器是内置 `sh`（ash）；`bin/*` 脚本首行均是 `#!/bin/busybox sh` 风格（除个别直接 exec busybox）。因此所有用户态进程都是同一个 BusyBox WASM 模块的不同实例/调用方式。
- 已知 shell 行为：管道中前段命令失败时错误可能被吞（`show` 的 `wget | mdhl` 是例子）；题目中 `wget` 是 BusyBox 实现，`curl` 只是薄翻译层。

### 4.5 六个博客命令与支撑脚本

| 命令 | 实际实现 | 数据路径 / 观察 |
|---|---|---|
| `blog` | `bin/blog`（1,288 B） | 静态 ANSI 帮助；`/init` 第五步调用 → 开机横幅 |
| `list [N]` | `bin/list`（1,079 B）+ `bin/fetch_articles`（547 B） | 首次/缓存读取 `/tmp/articles`：`fetch_articles` 经 jsexec 让宿主 `fetch(search.json)`，返回文章元数据 → `list` 每页 10 篇渲染；本站快照为 184 篇、共 19 页（2026-12-15 的 `search.json`，非固定值） |
| `show N` | `bin/show`（965 B）+ `bin/mdhl`（9,196 B） | 由文章路径拼 `raw.githubusercontent.com/.../*.md` → `wget -qO- URL | mdhl`；输出 261 行/9,196 B 的纯 AWK 高亮结果 |
| `open N` | `bin/open`（946 B） | jsexec → 宿主 `window.open(url)`；URL 未转义直接拼进 JS 字符串，存在注入面（文章序号通常来自用户输入） |
| `comment N` | `bin/comment`（2,530 B） | 按序号定位 Gitalk Issue，经 GitHub API 拉评论；脚本内嵌 **Basic 认证凭据**（静态页面公开可读，应视为已泄漏并轮换；本站不复述其值） |
| `about` | `bin/about`（104 B） | `wget humans.txt` 展示作者/站点信息（last update 2026-12-07） |

辅助命令：`cls`（clear）、`l`/`la`/`ll`（ls 组合）、`p`（ps 别名）、`curl`（wget 翻译层）、`jsexec`（宿主 RPC）、`connector`（P2P 握手）、`mount_host`/`umount_host`（hostfs 挂载）。

**`mdhl` 的高亮设计**：纯 awk 状态机而非外部库。围栏代码块只染暗白；H1→红、H2→绿、H3→黄、H4→蓝、H5→紫、H6→青；分隔线品红、引用暗蓝、列表项单独着色；行内先把 `` `code` `` 替换成不可见控制字符占位，再处理图片、链接（输出 OSC 8 超链接）、`**粗体**`、`__粗体__`、斜体、删除线，最后用栈式 `convert()` 还原嵌套样式。实测 H1 红、H2 绿、H3 黄，围栏内不解析粗体。

### 4.6 Web 状态页：`status.cgi` + `index.html`

- `status.cgi` 3,538 B，POSIX sh；采集 `/proc`、`/sys`、`uname`、`ip` 等，输出 JSON。实测响应约 **705 B**：
  - `hostname: Mayx-Blog`
  - `kernel: Linux / 7.1.5 / wasm`
  - `MemTotal: 260096 kB`（约 254 MiB，对应当前内核内存上限）
  - `CPU cores: 2`
  - `load: 0.08 / 0.02 / 0.01`（瞬时值）
  - `eth0: up, 10.0.2.15/24`
- `index.html` 11,877 B，单文件内联 CSS/JS，无外部依赖；每 5000 ms `fetch('cgi-bin/status.cgi')` 刷新仪表盘。它既是 guest 的"系统状态监控"，也是 external host 验证 guest httpd 的探针——宿主侧 `sw.js` 反代 `/http/...` 与 `fetch-network.js` 的 `_http.fetch` 可绕过 guest 网络栈直接访问它。
- 本站的"状态仪表"小屏与"终端之窗"屏幕上的 `show 5` / `list 1` 是对这些真实输出的二次排版与快照，具体标注见 §8。

---

## 5. Host 侧：浏览器如何扮演"整个互联网"

### 5.1 Direct 模式：假 IP + Host 头还原

1. **DNS**：guest 的 DNS 查询（默认 `10.0.2.2`）落到网关的 **tapA（10.0.2.2/24）**；A 记录统一合成 `203.0.113.1`（文档示例地址，60 s TTL），AAAA 返回 NOERROR 空；其他记录类型（MX/NS/TXT…）按 RFC 8484 wire 格式转发到 `https://dns.mayx.eu.org/dns-query`（DoH）；浏览器 fetch 失败时退回 CORS 代理。
2. **TCP 接住**：guest 对 `203.0.113.1:80` 发 SYN；**tapB（203.0.113.1/24）**接受连接并回 SYN/ACK；真实目的地不在这张假网里，而是稍后从 HTTP `Host` 头还原。
3. **80 端口明文 HTTP 代理**：读出请求行与 Host 头，拼回真实 URL；默认 `forceHttps: true`，改用浏览器 `fetch("https://…")` 发送；响应重新编码成 HTTP/1.1 写回 guest TCP。所以 guest 内看到的是 HTTP，浏览器与真实站点之间是 HTTPS。
4. **443 端口 = TLS 旋转门**：用 forge 现场生成 RSA-2048 自签证书，终结 guest 的 TLS 1.2（新增 SHA-256 CBC 套件），解析 `Host` 后回 `301 Location: http://host/path`。guest 的 `wget https://…` 跟随跳到 80 → 回到第 3 步。它是"把 HTTPS 降级成可被宿主读取的 HTTP"的工程手段，不是给用户的安全加密。
5. **其他 DNS 类型**：DoH；DNS over HTTPS 把查询封装成 RFC 8484 wire 格式 POST 到 `dns.mayx.eu.org`。

Direct 模式的边界：guest 发起的任意 TCP/UDP 并不真正通用——只有 DNS 与 HTTP(S) 被接住；SYN 到其他端口不会得到代理。这也是后来引入 VLESS 的动机。

### 5.2 `jsexec`：HTTP 上的宿主 RPC

- 端点：host 页面的 `fetch-network.js` 在 `10.0.2.2:20728` 起 HTTP 服务；`/bin/jsexec` 把 stdin 的 JS 文本 POST 过去。
- 执行：宿主 `(0,eval)(src)` 在当前页面全局作用域执行；返回值为 thenable 时会 `await`；最终 `String()` 后作为响应体；异常也以 **HTTP 200** 返回 `"Error: …"`，所以调用方不能只看状态码。
- 调用方：`fetch_articles`、`comment`、`open`、`mount_host`、`umount_host`、`connector`；可触达宿主暴露的 `window.open`、文件选择器与 WebRTC 全局函数。
- 风险：这是**任意 JS 执行接口**；任何能向 `10.0.2.2:20728` 发 POST 的 guest 进程都能以 host 页面权限执行代码。它只适合本地演示/受信 guest；若页面被嵌入或 guest 可运行第三方代码，应视为严重信任边界问题。本站没有真实 VM，不会调用 `jsexec`。

### 5.3 Service Worker 反向代理（`sw.js`）

- 注册在 `<base>/http/` 作用域，所以只有该前缀的请求进入代理。页面/外部工具访问 `/http/<guestIp>:<port>/<path>` 时，SW 通过普通 `postMessage` 对象把请求交给受控页面；页面用 `gw._http.fetch` 经 lwIP 连接到 guest 的 `guestIp:port`。
- 响应整包以 `Uint8Array` + `Content-Length` 回传；总超时 10 s、空闲 2 s；没有终端页；超时或页面无响应时回 503，页面报错回 502。
- 意义：即使最终用户浏览器不支持 guest 的直连，也能通过"页面内 lwIP"访问 guest 的 80 端口（上游线上部署的 <https://mabbs.github.io/linux/> 即把原版保留为真实终端入口，状态页可被外部页面桥接）。本站没有使用 `/http/` 反向代理；仅上游原版运行时内部使用它自己的 SW。

### 5.4 COOP / COEP 隔离电源

- 内核与 Workers 共享 `WebAssembly.Memory`，需要 `SharedArrayBuffer`；浏览器只在 `crossOriginIsolated === true` 时开放它。
- `coi-serviceworker.min.js` 是 mini-coi 风格垫片：对成功响应追加 `Cross-Origin-Opener-Policy: same-origin`、`Cross-Origin-Embedder-Policy: require-corp`、`Cross-Origin-Resource-Policy: cross-origin`；首次加载时若 `active && !controller` 则自刷新一次让 SW 接管。
- 原版页面启动时自检；不通过会在 `index.html` 直接显示红字错误，机器不会启动。
- **本站与上线方式**：本站（3D 观测站）是纯静态展示，不使用 `SharedArrayBuffer`，不需要跨源隔离；GitHub Actions 构建 `dist/` 后直接发布到 GitHub Pages，产物里不包含也不代理原版运行时。原版「真实启动」由顶栏/图谱页脚的外链指向上游线上地址 <https://mabbs.github.io/linux/>；2026-12-15 实测该线上页面 `crossOriginIsolated=true`、`#status-text=ready`，显示真实内核日志、`blog` 帮助与 `root@Mayx-Blog` 提示符，无 console/page error。上游原版的 coi-serviceworker 自刷新由上游站点自行承担，不属于本站仓库或 Pages 产物。

### 5.5 本地挂载：`hostfs.js` + virtio-fs

- 仅 Chromium 系（File System Access API）；需要用户手势选择目录。hostfs 把 `FileSystemDirectoryHandle` 适配成 guest 侧 virtio-fs 后端（FUSE 请求解析/响应），guest 侧再 `mount -t virtiofs hostfs /mnt/host`。
- **终版是直写，不是缓存写回**：每次 `write` 都 `createWritable({ keepExistingData: true }) → seek → write → close`；`flush`/`fsync` 为空实现；`detach` 只解绑，不做回写；`pendingWrites` 恒为 0；`readOnly` 只在 `access()` 检查；`rename` 非原子（复制+删除），中途失败可能留下不完整目标。
- 历史注释里"卸载时写回"已过时；early 版本用过内存缓存 + dirtyNodes，后来重写为直写。
- 安全/边界：这是真正的宿主目录访问，浏览器会弹权限；站点自身不自动挂载，必须用户点选；本站的"模拟挂载/解绑"按钮只切换 3D LED 与数据流，不触碰文件系统。

### 5.6 WebRTC P2P：把 DataChannel 当网线

- 入口 `initP2p(network, gateway)`；浏览器 `RTCPeerConnection({ iceServers: [] })`，即 **无信令服务器、无 STUN/TURN**，仅能直连或同网段穿透。DataChannel 配置 `{ ordered: false, maxRetransmits: 0 }` —— 不保证顺序与重传，像一条原始二层链路。
- 握手 token = `base64(gzip(JSON.stringify({ sdp, role, ip })))`，单行文本人工传递；三步复制粘贴完成 offer/answer 交换；guest 侧 `/bin/connector` 解析 token 与本地 IP，经 `jsexec` 调宿主桥接并重配 `eth0`。
- 网络侧：每台 guest 使用随机 `10.0.2.3–253` 地址；`h*31` 对 64 B 帧算指纹，1 s TTL 防回环；过滤目的为 `10.0.2.2` 的 ARP；网关 MAC 随机化，避免两端网关互串。
- 已知缺陷：offerer 端若随机 IP 撞车会重新生成，但既不再输出 `P2P_LOCAL_IP` 也不更新 `guestIp`；`peerMac` 可能被对端网关广播污染（静态推断）。另外，"no STUN/TURN + 人工贴 token"意味着跨 NAT 可用性完全看网络环境，不是通用 VPN。
- 本站映射：桌面对讲机（两只复古手台）→ 手工 token / DataChannel / 无服务器直连。对讲机交互为演示，不建立真实 WebRTC 连接。

### 5.7 VLESS / WSS：第二出口与 `LwipNat`

- 切换 API：`window.switchToVless(wssUrl, uuid)` / `window.switchBackToDirect()`。VLESS 模式下，网关的 DNS A 查询改走 DoH 拿真实 IP；guest 发往真实公网 IP 的 IP 包被 `tcpip-wire.js` 解析，`LwipNat` **原地 DNAT**：目的 IP:port → `10.0.2.2:natPort`（端口 20000–60000），再注入同一 lwIP 栈；lwIP `accept` 后 splice 到 WSS；回程 `untranslate` 把源地址还原成真实目标，guest 完全无感。
- 协议：VLESS 请求头为明文 `[0x00 | UUID 16 B | addons len 0 | cmd | port BE | ATYP | addr]`；每条 guest 连接对应一条 WSS，**无 mux**；首包仅剥一次响应头；0 长度 data 视为 EOF；连接失败按 500 ms → 8 s 退避，最多 6 次重试；`switchBackToDirect()` 会停 manager/NAT、清钩子、恢复 DNS。
- 安全边界：**没有自研加密**，VLESS 头与载荷在 WSS 内是明文，安全性依赖 WSS/TLS 与远端服务端；VLESS 模式把任意可路由 TCP 交给远端出口，具备通用代理能力；错误提示与失败重连应视为正常网络语义。
- 已知缺陷：VLESS 模式下 `dnsOverDoh` 对 AAAA 仍返回空；`fetch-network.js:763` 调用未定义的 `stopTlsAccept()`（被 try/catch 吞掉 ReferenceError，导致 443 accept 循环实际上无法被 close 关闭）；这些是上游现状，本站未改原仓库。
- 本站映射：桌面紫色漩涡传送门 + 紫色数据流；拨动开关只改变 3D 状态与文案，不发任何 WSS 连接、不读取/修改真实代理设置。

---

## 6. 工程演进（65 个提交，42 天）

- 主分支：`2b876b2` 2026-07-20 → `37325d9` 2026-08-30；65 个提交全部由 Mayx 完成：60 次 "update"、`add p2p`、`add vless`、3 次 `revert`。
- 另有一个孤儿分支 `origin/initramfs`（16 个提交、25 个文件）；其中文本条目 SHA-256 与 `initramfs.cpio` 内容**逐字节一致**——二进制归档是构建产物，但内容可由该分支复现核验。
- 时间线（与站内"工程观察"一致）：

| 时间 | 节点 | 关键变化 |
|---|---|---|
| 07-20 | 初版：无网络的 Linux 终端 | 用 8 MB RAM 的 blockDevice 把内核、initramfs、BusyBox 跑起来；不能联网 |
| 07-22 | 手写 814 行 TCP/IP 栈 | 以太网/IP/TCP/UDP 状态机；很快被证明不是长久之计 |
| 07-23 | 换引擎：lwIP + forge，再换 `@tcpip/http` | 协议栈换成编译为 WASM 的 lwIP；TLS 用 node-forge 并开始打本地补丁；HTTP 解析交给 llhttp |
| 07-24 | Service Worker 反向代理 + CGI 状态页 | 浏览器 → SW → 页面 lwIP → guest httpd/status.cgi 的三段接力上线 |
| 07-27 | DoH 两版：JSON → RFC 8484 wire | 其他记录类型经 DoH 转发，删掉多余的 `tcpip-dns` 依赖 |
| 08-07 → 08-08 | hostfs：从内存缓存重写为直写 | 初版用内存缓冲 + dirtyNodes 卸载回写；`9d425b4` 重写为每次 `createWritable` 直写 |
| 08-15 → 08-17 | add p2p：把 DataChannel 当网线 | 两 guest 的以太网经 WebRTC 桥接；手工 token、ARP 过滤、MAC 随机化等 |
| 08-25 | add vless | 新增 `vless-gateway.js`（初版约 1,052 行，手写 NAT + 协议 codec）与 `vendor/tcpip-wire.js`；`fetch-network.js` 加钩子与 DoH DNS |
| 08-30 | 终版 | 删除约 683 行，改为 `LwipNat` + `switchBackToDirect`；`vless-gateway.js` 收敛到 974 行/39,035 B |

工程启示：
1. **协议栈完整替换**：先手写 814 行 TCP/IP，几天后换成 lwIP + llhttp；方向正确后迭代速度明显加快。真正保留下来的是"帧级改写"需求的 `tcpip-wire.js`，而不是整套自研栈。
2. **极简用户态**：单个 BusyBox WASM 1.23 MB + 19 个小脚本 + 9 KB AWK，就实现了博客 CLI、Markdown 高亮、状态页与 P2P 握手；没有 npm 运行时、没有系统镜像。
3. **把浏览器能力当外设**：fetch 当网卡出口、eval 当 RPC 总线、File System Access 当磁盘、RTCPeerConnection 当以太网、WebSocket 当代理隧道；每个决定都极大缩短了实现，但也扩大了信任边界。
4. **静态页面的工程极限**：所有代码/数据/运行时都来自静态托管（53 个文件、约 6.6 MB）；`vendor/` 占 5.92 MB，其中内核 4.32 MB——加载体积与首帧启动时间是这类项目的主要成本。

### 6.1 缺陷与风险清单（站点中作为"观察"呈现）

| 类型 | 位置 | 说明 |
|---|---|---|
| 安全 | `initramfs → /bin/comment` | 硬编码 GitHub Basic 凭据；静态归档公开可下载，应视为已泄漏，需立即吊销/轮换；报告与网站均不复述具体值 |
| 安全 | `initramfs → /bin/open` | 文章 URL 未转义拼入宿主 JS，经 `jsexec` 在宿主页面 `eval`；恶意序号/字符串可注入代码 |
| 安全 | `jsexec` / `(0,eval)` | 任意 JS 在宿主页面执行，错误也回 HTTP 200；信任边界从 guest 穿透到 host 页面 |
| 安全 | `fetch-network.js` TLS | forge 自签 RSA-2048 终结 TLS 1.2 再 301 到 HTTP；无 TLS 1.3/ECDHE/AEAD；仅为让宿主读取 Host 的降级门，不提供端到端保密 |
| 安全 | VLESS | 无自研加密，仅依赖 WSS；以明文头+载荷通过隧道；可用于任意 TCP 出口；远端 VLESS 服务端需可信 |
| 安全 | `window.open` / `mountHostFolder` | 全局暴露；任何能跑在页面的脚本都可调用；hostfs 授权后读写真实宿主目录 |
| 缺陷 | `fetch-network.js:763` | `stopTlsAccept()` 未定义，try/catch 吞 ReferenceError；443 accept 循环无法随 close 停止（静态阅读与网络研究推断） |
| 缺陷 | VLESS DNS | `dnsOverDoh` 对 AAAA 仍返回空；仅 A 记录走真实 IP |
| 缺陷 | P2P | offerer 撞 IP 重生成后不输出 `P2P_LOCAL_IP`、不更新 `guestIp`；`peerMac` 可能被对端网关广播污染（推断） |
| 缺陷 | hostfs | `readOnly` 只查 `access()`；`rename` 非原子；`flush`/`fsync` 空实现；卸载写回注释与终版直写不一致 |
| 健壮性 | BusyBox WASM / `/init` | 某次实机启动 `grep` 报错（未阻断）；管道前段错误可被吞（`show` 的 wget|mdhl） |
| 风险 | 无信令/无 STUN | P2P 需要人工交换 token 且跨 NAT 可用性有限；不是通用 VPN |

---

## 7. 关键数据流

### 7.1 开机

`index.html` 检查 `crossOriginIsolated` → 载入 xterm → 实例化 `vmlinux.wasm`（主线程 + Worker 共享内存）→ `boot()` 读 `.linux.sections` → 解析 `chosen.bootargs = "console=hvc0 quiet"`, `ncpus=2`, `rg=seed` → 内核启动，23 页内核 + 9 页 initramfs，32 页 = 2 MiB → 内核预建 `/dev`、`/root`，解包 initramfs，执行 `/init` → `busybox --install -s` 建 378 软链 → 挂 proc/sys/dev → 设主机名/PS1 → eth0 `10.0.2.15/24` via `virtio-net` → `blog` 横幅 → `httpd` → `cttyhack sh` on `/dev/hvc0` → 宿主 xterm 收到 stdout，键击写入 stdin。

### 7.2 `show 5` 的一次完整旅行

1. guest `sh` 读取 `/tmp/articles` 中第 5 条的路径；`bin/show` 拼出 `raw.githubusercontent.com/.../2026-08-01-terminal.md`。
2. guest `wget` 发起 DNS A 查询 → tapA 合成 `203.0.113.1:443`；TCP SYN → tapB 接受 → TLS ClientHello 到 forge。
3. forge 用自签 RSA-2048 证书完成 TLS 1.2 握手（AES-CBC-SHA256 补丁套件）→ 读取 HTTP `Host` → 回 `301 http://raw.githubusercontent.com/...`。
4. guest `wget` 跟随到 80 端口 → 明文 HTTP 到 tapB → 宿主拼回真实 URL，用浏览器 `fetch("https://...")` 取回 Markdown → 写回 guest TCP。
5. `mdhl`（AWK）把 Markdown 染色为 ANSI/OSC 8 序列 → guest stdout → `virtio-console` → 宿主 xterm 渲染到屏幕上。
6. 同时宿主侧 3D 场景的"终端之窗"屏幕以 CanvasTexture 显示同主题的静态/轮播示意内容（不连接真实 VM）。

### 7.3 `mount_host`

`mount_host` → `jsexec("window.mountHostFolder()")` → 宿主 `showDirectoryPicker()` → 用户点选目录 → 创建 FUSE 后端并注册到 guest 的 virtio-fs → 返回后 guest 执行 `mount -t virtiofs hostfs /mnt/host` → 之后 `ls /mnt/host`、读写经 FUSE 落到 `hostfs.js` 直写实际文件（每次 write 打开写入流）。`umount_host` 反向：先 `umount`，再 `jsexec(window.unmountHostFolder())` 清后端。

### 7.4 P2P 与 VLESS

- P2P：两台 guest 各自 `initP2p` → offerer/answerer 交换 SDP/role/ip token → 建立无 STUN/TURN 的 DataChannel → 双方 driver 把二层帧交给对方 → 各自 guest 以为自己连在 `10.0.2.x/24` 的同一局域网。`/bin/connector` 在 guest 内解析 token、调 jsexec、重配 eth0。
- VLESS：`switchToVless(wssUrl, uuid)` → 校验 → 建 `TunnelManager` 与 `LwipNat` → 挂 `_vlessIntercept`/`_natUntranslate` → DNS A 走 DoH 得真实 IP → guest 的 SYN 到真实 IP 被 `tcpip-wire` 识别并在帧层 DNAT 到 `10.0.2.2:natPort` → lwIP accept → WSS 连接 → 远端出网 → 回程 untranslate → guest 收到来自真实 IP 的响应。同一张 `eth0`、同一个 `fetch-network.js`，仅靠钩子与 NAT 切换世界观。

---

## 8. 3D 网站：从代码到桌面物件

### 8.1 成品定位

**「MAYX//LINUX · 桌面架构观测站」**：把一台 Linux 摆进深夜书房的书桌。不是仪表盘式文档，而是一个可环绕、可点击、有镜头语言的 three.js 场景；每一件物品都是一个架构入口。

- 技术：Vite 7 + three.js r180（`three@^0.180.0`）；自定义 WebGL 场景、`EffectComposer` + `UnrealBloomPass` + `OutputPass`、ACES tone mapping、PCFSoft 阴影（首帧烘焙）、动态 CanvasTexture、ShaderMaterial（光环、漩涡传送门、视空间柔边光柱）、粒子 Sprite、OrbitControls 带角度/距离限制。
- 渲染与性能：基础 DPR 上限 1.5；`?quality=high` 可锁定全画质（截图与 QA 即用此模式）。默认 auto 模式会识别弱 GPU（本机为 Intel KBL 核显）从 0.62× 内部渲染分辨率起步，并在启动 3 秒后按 1.5 秒窗口监测实际帧率，自动降到 0.5× 内部渲染（UI/文字仍为原生分辨率），同时触发 `body.is-lowfx` 去掉 backdrop-filter 等最贵的合成效果（全屏颗粒层已整体移除）；帧率回升时也会缓慢回升。**实测（1440×900，headless Chrome + Metal，Intel KBL 核显，机器负载会带来波动）**：移除颗粒层与多数 billboard 光晕后，全画质约 10–11 fps；auto 模式稳定后总览约 40 fps、旋转后约 28 fps（0.5× 内部渲染）；首帧约 3–10 s（无头环境冷启动波动，含 shader 编译与首帧阴影烘焙）。在有独立显卡或 Apple Silicon 的设备上预期明显更快，但本环境未测试。
- 版式：深色虚空 + 巨型渐变光环；左侧衬线斜体标题与宋体混排；HUD 顶栏、底部胶囊 dock、10 个带编号的 3D 锚点、右侧磨砂详情面板（桌面）/底部抽屉（≤900 px）；`架构图谱` 是六章长篇图文报告（约 8,700 px 桌面滚动 / 18,700 px 移动端），把全量分析做成可读的叙事。
- **导览构图 ↔ 自由视角**：默认总览是为 hero 文案专门构图的；一旦拖拽/滚轮使相机方位偏离 >0.085 rad（约 4.9°）、俯仰偏离 >0.07 rad 或距离变化 >16%，`main.js` 的 `updateExploring()` 进入 `body.is-exploring`：左侧 hero 淡出并解除指针事件、左侧暗角减弱、左上出现「自由视角 · 拖动旋转 · 滚轮缩放 · 点底部全景回到导览」胶囊；点「全景」飞回、或手动把镜头拖回导览构图后 hero 淡入。`自己逛逛` 是预先设计的小幅推镜（Δaz≈0.036 rad），因此保留文案。这样旋转时不再出现标题压在光束/物件上、亮色物件从字缝里透出来的观感。
- 状态：单页无后端；hash 路由 `#terminal`…`#entropy` 可直接深链到某个机关；浏览器前进/后退可用。`Esc` 先关图谱再关面板；`←/→` 切换上一站/下一站。

#### 第二轮观感修整（响应「光影穿模 / 挂载盘线头 / 其他细节」反馈）

| 问题 | 处理 | 可核对位置 |
|---|---|---|
| 旋转时光影「穿模」、光锥像硬边半透明片切过模型与 hero 文案 | 1) 台灯光束从硬边 `MeshBasicMaterial` 加法圆柱改为自定义 `ShaderMaterial`：以视空间法线·视线夹角 `smoothstep(0,0.82)` 把圆柱轮廓渐隐到 0（任何角度都不出现直边），并按 `tHit` 在桌面平面收尾、用纵向 alpha 梯度让光柱在桌面渐隐；2) 聚光灯 19→13.5、反弹点光移到 y=.8 并降至 .55、桌面 clearcoat .34→.12 / roughness .44→.56，消除近景被烧白的高光团，保留木纹；3) 自由视角时 hero 淡出（见上） | `src/three/objects/lamp.js`、`room.js`、`main.js`、`style.css`；`screenshots/25-free-orbit.png`、`05-blog.png`、`10-isolation.png` |
| 挂载盘线头像断了 | 挂载盘左移（2.04,.43 → 1.92,.47），压线套外新增模压 USB-C 接头；重新走线（11 个控制点）让线从接头出发、绕行后进入机箱下前板的实体插座——塔端有插头壳体、黄铜压环、薄荷指示灯，管身穿过插座继续伸入机箱内部（不会悬空收尾）。机箱同步增加薄荷 hostfs 插座与紫色 VLESS 插座，紫色 VLESS 线也改为真实插进插座并收进机箱；两个插头位于铭牌下方，不遮字标 | `hostfs.js`、`flows.js`、`tower.js`；`screenshots/06-hostfs.png`（近景清晰可见驱动端接头 → 线 → 机箱端插头）、`25-free-orbit.png` |
| 旋转到侧面时整块机箱是黑板、缺少细节 | 左右两侧新增 588×900 程序化拉丝检修面板：`WASM Rig 01` 大标（按 `measureText` 动态排版，三段不重叠）、`LINUX 7.1.5 · WASM32 · SMP`、散热鼓图案 + 3D 黄铜环/机加工轮毂/暖光芯、`virtio,wasm · PACKED VQ + IRQ`、设备标签、四角螺丝与槽纹 | `tower.js`；`screenshots/25-free-orbit.png`、`03-kernel.png`、`09-status.png` |
| 其他细节 | 天线端光晕 .32→.25 并降低脉动透明度；状态屏两颗 LED 光晕与不透明度收小；咖啡蒸汽 26 个大团 → 20 个更小/更淡的细缕，去掉低角度的灰雾柱；暗角在探索态减弱；低画质模式同样关闭「自由视角」提示的毛玻璃 | `gateway.js`、`statuspod.js`、`mug.js`、`main.js`、`style.css` |

#### 第三轮修整：组件上的「噪点光晕」与旋转交界线（根因）

第二轮把"旋转时穿模"主要归因到台灯光柱，但反馈指出问题不在台灯，而是**每个组件上那层带噪点的光，旋转时在与模型交界处出线**，vmlinux 芯片与屏幕最明显。通过逐层隐藏/隔离诊断（`sprites`、additive meshes、beam、bloom、氛围层分别关闭后对比斜视角截图），确认根因有两部分：

1. **全屏胶片颗粒层 `.atm-grain`**：`index.html` 中的覆盖层使用 `feTurbulence fractalNoise` SVG 平铺 + `mix-blend-mode: overlay`，不透明度 .09，并以 `steps(3)` 每 1.2 s 抖动。它叠在所有发光/受光表面之上，越亮的区域越显噪点；0.5× auto 模式下更明显。显示器与 vmlinux 芯片上的"一堆噪点"主要就是它 + 大光晕叠色。
2. **相机朝向的加法 Sprite 光晕（billboard）切过模型**：原 `addGlow()` 使用 `THREE.Sprite`。显示器屏后有一个 3.6 单位的大光晕（`monitor.js`），vmlinux 芯片前有一个 0.95 的光晕（`tower.js`），另有侧板散热鼓、传送门前后双光环、状态屏光环、模块/电源 LED 等。俯视/正视时它们只是柔光，但一旋转，Sprite 始终转向相机，其平面便与屏幕/芯片/面板平面相交；被深度测试挡住的部分与仍可见的部分之间出现一条硬边分界（实测在斜视角下显示器屏幕出现整条对角亮带；芯片光晕漂在 `vmlinux` 字上并在斜角处切过 IHS/插座）。这就是"和模型交界的地方出现交界线"。

**修复**：

- 从 `index.html` 移除 `.atm-grain`，并删除 `style.css` 中 `.atm-grain` 规则、`grainShift` 关键帧与 lowfx/移动端例外；全站不再有颗粒叠加。
- 在 `src/three/utils.js` 新增 `glowPlane(color, w, h, opacity, stops)`：朝向固定、与所装饰表面共面的加法渐变四边形（`PlaneGeometry` + `MeshBasicMaterial`、`AdditiveBlending`、`depthWrite:false`、`toneMapped:false`）。它始终与表面平行，不会因相机旋转而切过模型。

| 位置 | 旧实现（billboard） | 新实现（共面/固定平面） |
|---|---|---|
| 显示器整屏光晕 | `addGlow(head, 0x45e7cd, [0,0,-.18], 3.6, .07)` | `monitorHalo = glowPlane(0x45e7cd, 4.3, 3.5, .16, …)`，放在屏体后 z=-.16 的固定平面；只从机身边缘外溢，不再横穿屏幕 |
| 显示器摄像头/状态灯 | `addGlow` 小 Sprite | `glowPlane` 小平面贴屏面（z≈.084/.085） |
| vmlinux 芯片暖光 | `addGlow(chipGroup, 0xffa654, [0,0,.12], .95, .22)` | `chipAura = glowPlane(0xffa654, .7, .6, .34, …)` 放在 z=.064（标签 z=.079 之后）的芯片平面内，作为字标背光；不再盖住标签或在斜角被切 |
| 机箱侧板散热鼓 | `addGlow(side, 0xffa65c, …, .34, .36)` | 与拉丝面板共面的 `hubGlow`（z=.018） |
| 四路模块 LED / 电源灯 | 5 个 `addGlow` | 5 个贴前板的 `glowPlane`（.165/.32 尺寸），透明度动画保留 |
| 传送门 | 屏后 1.65、屏前 1.25 两个 `addGlow` | 与漩涡面平行的 `halo`（z=-.045）与 `frontGlow`（z=.22），`halo/frontGlow.material.opacity` 的动态仍保留 |
| 状态仪表 | 光环 1.5 与两颗 LED `addGlow` | 与屏面平行的 `podHalo`、`ledGlow`、`led2Glow` 固定平面 |

仍保留的 Sprite 只有：自由飘动的数据流粒子、咖啡蒸汽、传送门漩涡微尘，以及台灯、路由器/对讲机天线尖与极小 LED 的加法亮点——它们不贴在大面积模型表面，不产生本次所说的交界线。台灯/桌面的第一轮调光、自由视角 hero 让位、侧板、线缆等改动全部保留。

**验证**：`terminal` 与 `kernel` 打开后拖拽到左/右斜视角截图（`screenshots/26-terminal-oblique.png`、`27-kernel-oblique.png`）：显示器屏幕无对角亮带/硬边，vmlinux 元件与标签上无噪点层、无光晕切线，`vmlinux .wasm / LINUX 7.1.5 / WASM32` 标签比修复前明显清晰。`25-free-orbit.png`、`01-overview-1440x900.png` 也在无颗粒状态下重拍。默认 auto 模式同样复测，屏幕亮带消失，性能还因去掉颗粒合成与若干大 Sprite 而上升。

### 8.2 十件物品 ↔ 十层真相

| # | 桌面物件 | 站点名 | 对应真实文件 / 机制 | 3D 呈现与交互 |
|---:|---|---|---|---|
| 01 | CRT 显示器 + xterm 屏幕 | 终端之窗 · THE TERMINAL | `index.html`、`vendor/xterm/dist.js`、`vendor/linux/dist/virtio/console.js`、`wasm.js` | 屏幕 CanvasTexture 轮播 `blog` / `list 1` / `show 5`；面板内"试驾演示终端"可输入 `blog/list/show/open/about/ls/clear` 等，输出为本地静态演示，明确标注 `SIMULATED SHELL`，不连接真实 VM |
| 02 | 玻璃侧透机箱 | 内核机箱 · WASM RIG-01 | `vendor/linux/vmlinux.wasm`、`vendor/linux/dist/index.js`、`vendor/linux/dist/worker.js`、`initramfs.cpio → /bin/busybox` | 机箱内有 PCB、芯片标签 `vmlinux.wasm / LINUX 7.1.5 / WASM32 / 4,324,823 BYTES`、OLED、四块亮起的 virtio 模块与两块置灰模块、旋转风扇；面板有"机箱接线板"卡片 |
| 03 | 奶油色复古路由器（黄铜木架） | 互联网网关 · FETCH GATEWAY | `fetch-network.js`、`vendor/tcpip/dist/tcpip.wasm`、`vendor/tcpip-http/dist/index.js`、`http_parser.wasm`、`vendor/forge/forge.js` | 面板"一次请求的旅行"三步动画演示 guest 包 → 假 IP → Host 还原 → fetch 出网；"拨动 VLESS"会在面板内展示 route（真实 3D 传送门在 07 站） |
| 04 | 摊开的手账 + 荧光笔 + 便签 | 博客手账 · BLOG CLI | `initramfs → /bin/{blog,list,show,open,comment,about}`、`mdhl/fetch_articles` | 左页为六命令清单，右页为项目自述摘录，黄色荧光笔 = mdhl；面板内是 `show 5` 的真实 Markdown 行号高亮摘录（261 行 AWK 的真实头几行） |
| 05 | 玉色移动 SSD | 本地挂载盘 · HOSTFS DRIVE | `hostfs.js`、`vendor/linux/dist/virtio/fs.js`、`initramfs → /bin/mount_host`、`/bin/umount_host` | 顶面丝印 hostfs / `/mnt/host`；面板显示"宿主目录 ↔ virtio-fs"适配图；`模拟解绑 umount_host` 按钮只切换 3D LED 与 fs 粒子流（`world.env.state.hostfsMounted`），不访问真实文件 |
| 06 | 两只复古对讲机 + 盆栽 | 局域对讲机 · WEBRTC P2P | `webrtc-p2p.js`、`initramfs → /bin/connector`、`/bin/open`、`index.html → showLocalSdp / connectToPeer` | 对讲机间有 P2P 弧线粒子；面板有手工 token 三步示意；不会建立 RTCPeerConnection |
| 07 | 紫粉色漩涡传送门 | 秘密隧道 · VLESS TUNNEL | `vless-gateway.js`、`vendor/tcpip-wire.js`、`fetch-network.js → gw._vlessIntercept / _natUntranslate` | 待机低亮；点击"接通 VLESS"后漩涡变亮、wan/portal/vlessUp 粒子流开启、状态屏文案切换；**纯视觉演示**，不连接任何 WSS、不修改路由 |
| 08 | 竖立小状态屏 | 状态仪表 · STATUS POD :80 | `initramfs → /var/www/html/index.html`、`/var/www/html/cgi-bin/status.cgi`、`sw.js`、`fetch-network.js → proxyToGuest` | 1024×568 动态 HUD：Mayx-Blog / ONLINE / uptime / system / network / RX-TX sparkline / `GET /cgi-bin/status.cgi 200 OK`；**示意值**（主机名、内核 7.1.5、wasm、状态页路径来自真实研究；uptime/traffic 曲线为视觉生成） |
| 09 | 黄铜墨绿灯罩台灯 | 隔离电源 · ISOLATION LAMP | `coi-serviceworker.min.js`、`index.html` 的 `crossOriginIsolated` 自检 | 暖光锥 + 尘埃；面板"通电检查清单"展示 COOP/COEP/CORP 与自刷新流程（示意图标/状态为演示） |
| 10 | 舀着咖啡的奶油陶瓷杯 | 熵源咖啡 · ENTROPY BREW | `vendor/linux/dist/virtio/entropy.js`、`initramfs → /bin/busybox`（crng init done） | 蒸汽粒子；面板"熵滴收集器"用 `crypto.getRandomValues` 实时绘制字节，说明这些随机数只是演示，不会喂给真实内核 CRNG |

配套的桌面细节：胡桃木纹桌面（程序化 Canvas 木纹）、蓝图鼠标垫、60+ 键帽的机械键盘、鼠标、盆栽、食虫植物般的叶片、便签（`open 5` / `show 1`）、线缆与数据流光点（橙 router↔tower、薄荷 drive↔tower、紫 portal↔tower、屏幕↔机箱等）；机箱后方的巨环是视觉母题而非项目部件。

### 8.3 架构图谱（六章）

1. **总览**：整台"工作站"的一句话、四项规模数字（53 files / 4.32 MB / 25 files / 10 stations）、六层纵向栈、三个反直觉事实。
2. **运行栈**：关键工件表（vmlinux、initramfs、busybox、tcpip.wasm、http_parser.wasm、forge、xterm、tcpip-wire）；`spawnMachine()` 启动序列；`virtio,wasm` 六设备表；共享内存与 Worker 模型。
3. **网络与出网**：Direct 模式全链路、VLESS 模式、jsexec、hostfs、P2P、Service Worker 反代、安全观察。
4. **桌面机关**：十张卡片，点击可回到桌面并直接打开对应机关面板。
5. **Initramfs**：容器事实、`/init` 启动步骤、BusyBox 378 applets 软链分布、25 文件逐件表、mdhl 与 status.cgi 两段脚本、实机佐证。
6. **工程观察**：42 天/65 提交时间线、仓库的 11 个自有文件与 42 个 vendor 零件、风险与边界。

所有站点文案中的数据都来自三份研究底稿与仓库文件；面板中的数字（计数、字节数、版本、路径）为真实值；唯一"生成"的是视觉氛围值与演示交互，均在各面板内标注。

### 8.4 明确的"演示 vs 真实"边界

| 内容 | 性质 |
|---|---|
| 「真实启动 ↗」外链 | **真实运行（上游独立提供）**：顶栏与图谱页脚指向 <https://mabbs.github.io/linux/>，由上游部署的原版加载真实 WASM Linux 7.1.5 + initramfs/BusyBox，可真实输入 `blog/list/show/about` 等。本站只放外链，**不打包、不上传、不代理 live 副本**：仓库无 `public/live/`，`dist/` 与 Pages 产物中也没有任何原版运行时；CI 在发布前会显式检查并拒绝 `dist/live`、`vmlinux`、`initramfs`、`busybox` 等文件 |
| 首页 3D 场景、十件物品、数据流粒子 | 艺术化呈现；粒子是概念示意，不是抓包或真实流量 |
| 面板内"试驾演示终端" | 本地 JS 模拟 shell；命令名、帮助结构、文章标题/摘要来自真实脚本与 2026-12-15 快照；不执行真实 VM |
| 面板内 hostfs / VLESS 开关、状态屏 HUD、熵滴 | 仅切换 3D 状态/演示数据；不调用 `window.switchToVless`、`mountHostFolder`、`jsexec`、`RTCPeerConnection`，不接触宿主的文件或网络 |
| 架构图谱与研究底稿 | 对真实仓库的静态/动态分析结果；标明推断处 |

---

## 9. 验证记录

- **原仓库**：`mabbs-linux/` 为干净克隆，未修改；`HEAD 37325d9`；tracked 53 文件 6,622,918 B。
- **initramfs**：独立 Python 解包得到 36 条真实条目 + trailer、大小/权限/SHA 清单；Node 22 与真实浏览器中启动原版 initramfs，验证 `uname`、`httpd`、`status.cgi`。
- **网站**：Vite 7 构建成功（第三轮修整后：JS 792.04 kB / gzip 223.50 kB；CSS 77.35 kB / gzip 18.07 kB；字体约 213 kB）；`dist/` 仅约 **1.1 MB**，不含任何原版运行时或 `live` 副本。
- **GitHub Pages 部署**：`.github/workflows/deploy.yml` 在 push `main` 后执行 `npm ci → npm run build → upload-pages-artifact → deploy-pages`；发布前校验 `dist/index.html`、无 `dist/live`/原版运行时（`vmlinux`、`initramfs`、`busybox`）、构建产物包含上游真实启动外链。2026-12-15 首次上线 run [Actions #49517754613](https://github.com/Mabbs/linux-atlas/actions/runs/49517754613)、文档验证 run [#49518440417](https://github.com/Mabbs/linux-atlas/actions/runs/49518440417)、**第二轮视觉修整 run [#49527244661](https://github.com/Mabbs/linux-atlas/actions/runs/49527244661)、**第三轮（组件噪点光晕/交界线根因）run [#49533545281](https://github.com/Mabbs/linux-atlas/actions/runs/49533545281)** 的 Build static atlas 与 Deploy to GitHub Pages 两个 job 均 success；上线地址 <https://mabbs.github.io/linux-atlas/> 返回 HTTP 200，最新资源为 `assets/index-Cw0ovrvw.js` / `assets/index-Zqh2FNVH.css`；`/linux-atlas/live/`、`/linux-atlas/vmlinux.wasm`、`/linux-atlas/initramfs.cpio`、`/linux-atlas/vendor/linux/vmlinux.wasm` 均返回 **404**，证明上游运行时没有进入 Pages 产物。
- **上线后全量回归**：针对 `https://mabbs.github.io/linux-atlas/` 重新运行整套 headless Chrome QA（桌面十站 + 演示终端 `list 1` + VLESS/hostfs 开关 + 图谱 25 行/10 卡/6 数据流卡 + 图谱→P2P + `Esc` 回总览；移动端 390×844 触摸「下一站」02→03 与关闭；上游真实终端 `ready`、`isolated=true`、0 errors）：全部通过。针对最新构建的线上回归记录为 `screenshots/qa-report.json`（`tested_at = 2026-12-15T11:52:40+00:00`，`base = https://mabbs.github.io/linux-atlas/`）。线上额外实测（headless Chrome，`?quality=high`）：页面加载 `index-Cw0ovrvw.js` / `index-Zqh2FNVH.css`，DOM 中 `.atm-grain` 数量为 0；自由视角拖拽后 `is-exploring=true / heroOpacity=0 / hintOpacity=1`，点「全景」后恢复 `false / 1 / 0`，0 console/page error；打开 `terminal` 并拖到斜视角实拍，屏幕无对角亮带。线上复检 `/linux-atlas/live/`、`vmlinux.wasm`、`initramfs.cpio`、`vendor/linux/vmlinux.wasm` 仍均为 404。上线实拍 `screenshots/24-pages-deployed.png` 已更新为第三轮修整后的页面。
- **桌面（1440×900，Chrome + Metal，`?quality=high` 锁定全画质）**：总览、10 个机关面板全部打开无控制台错误；面板宽度/滚动正常（`scrollHeight` 1031–1261 px，`clientHeight` 526–547 px）；终端 `list 1` / `show 5` / `ls /bin` 输出命中预期；hostfs 解绑/挂载状态同步；VLESS 开关切换 `env.state.vlessMode` 与状态文案；熵滴新增；架构图谱 6 个导航、25 行 initramfs 表、10 张机关卡、6 张数据流卡；从图谱卡片跳转到 P2P 面板成功；`Esc` 回到总览、hash 清除、pins 恢复。
- **性能自适应**：同一 1440×900 环境下，默认 auto 模式识别到 Intel KBL 核显后从 0.62× 起步并稳定在 0.5×、`is-lowfx=true`；两种模式测得的帧率见 §8.1，页面无报错。中途还修复了隐藏 dock 拦截移动端抽屉按钮、图谱时间线横向溢出两个移动端问题。
- **深链**：直接访问 `#vless`（生产构建）可自动打开面板（等待首帧后滑入，`transform:none`）；关闭后 hash 清空。
- **移动端（390×844，DPR 2，触摸）**：总览无横向溢出（`scrollWidth=390`）；底部 dock 可横滑；点击「内核」→ 触摸「下一站」正确到 03 网关（修复了一次隐藏 dock 挡住面板按钮的 bug）→ 关闭回总览；图谱 `scrollWidth=390`，时间线不再强制撑宽；无控制台错误。
- **真实启动外链**：站点顶栏与图谱页脚均为 `https://mabbs.github.io/linux/`（`target=_blank`，不内嵌、不代理）；headless Chrome 实测线上终端 `ready` 且显示完整帮助，截图见 [`screenshots/23-live-online.png`](../screenshots/23-live-online.png)。分析阶段曾在工作区临时副本上验证原版启动与 coi 自刷新（一次 `Failed to fetch` 后 ready）；该副本已从本站仓库/构建产物中移除，`public/live` 不再存在。
- **第二轮视觉修整回归（本地生产构建）**：多角度拖拽截图（左中、右中、左低、右低、俯视、左近、右近）确认光柱柔边、无硬边切模；`is-exploring` 在拖拽后为 true、`heroOpacity=0`、`hintOpacity=1`，点「全景」后恢复 false / 1 / 0，`自己逛逛` 不隐藏 hero，自由视角下点 pin 可打开博客面板、`Esc` 后 hero 回归。挂载盘近景确认驱动端 USB-C 接头、薄荷线、机箱端插头与插座连续；十站面板、终端 `list 1`、hostfs/VLESS 开关、图谱→P2P、移动端 390×844 全部再次通过，**0 console/page error**。`screenshots/25-free-orbit.png`、`06-hostfs.png` 已更新。
- **第三轮修整回归（组件噪点光晕/交界线，本地生产构建）**：DOM 中已无 `.atm-grain`；`addGlow` 不再出现在 monitor/tower/portal/statuspod，改由 `glowPlane` 承担。对 `terminal`、`kernel` 做斜视角实拍（`26-terminal-oblique.png`、`27-kernel-oblique.png`）：屏幕无对角亮带/硬边，vmlinux 标签无光晕遮挡与交界线。默认 auto 0.5× 模式重测：屏幕与芯片的噪点层消失；auto 总览约 40 fps / 旋转约 28 fps，全画质约 10–11 fps。十站面板、终端 `list 1`、hostfs/VLESS 开关、图谱→P2P、移动端 390×844 再次全部通过，**0 console/page error**。
- **产物**：最终截图 27 张（桌面/机关 18、斜视角检查 2、自由视角 1、上线实拍 1、移动 4、上游线上终端 1）+ `qa-report.json` 在 [`screenshots/`](../screenshots/)；测量来自硬件加速 Chrome（`--use-angle=metal`）的无头环境（本机 Intel KBL 核显），首帧与帧率受冷启动/机器负载影响会波动，不代表前台真机或其它 GPU 的上限。复现 QA 时在 URL 后加 `?quality=high` 即可得到与截图一致的全画质；不加参数为默认自适应模式。

### 已知限制

1. 浏览器窗口很窄（<360 px）时顶栏空间有限，GitHub 入口仅显示星形图标（带 aria-label）；建议 ≥390 px 视口。
2. 移动端机关面板打开时，上方场景条只作氛围背板，镜头按 2.15 倍拉远以避免遮挡；个别深色物件（如网关）在上方较暗，主要信息由抽屉承载。
3. 场景材质、光晕与镜头为艺术选择；物件的相对位置并不表示真实硬件拓扑。机箱内部分极小丝印（如模块小字）需靠近查看。
4. 「真实启动」是上游独立托管的原版页面，保留其浅色原生界面与原有缺陷（自刷新、`stopTlsAccept`、`comment` 凭据等）；本站没有修复或改写原运行时，也不对其可用性负责。
5. 外链（真实启动、GitHub、原版顶栏的 Archives/Search/终端状态）指向原项目/GitHub Pages，离线时不可用；真实终端里的评论、文章抓取依赖公网。
6. `research/*.md` 中个别结论（如 `peerMac` 污染）为静态推断，已在原文标注。
7. 性能：场景约 600 个网格 + 100 多个 Sprite，弱 GPU 上全画质帧率有限；默认 auto 模式以降低内部渲染分辨率换取流畅度（文字与 UI 不受影响），但 Intel 核显下仍可能只有约 15–29 fps。若你的设备较强，可用 `?quality=high` 获得最清晰画面；当前没有手动画质切换 UI。

---

## 10. 复现与材料索引

```bash
# 在线：https://mabbs.github.io/linux-atlas/ （push main 触发 Actions 构建并发布 Pages）
# 源码：https://github.com/Mabbs/linux-atlas
git clone https://github.com/Mabbs/linux-atlas.git
cd linux-atlas
npm install
npm run dev                  # http://127.0.0.1:5173
npm run build && npm start   # 本地预览构建产物 → http://127.0.0.1:4173
```

- 部署：`.github/workflows/deploy.yml`；`vite.config.js` 使用相对 `base: './'`，适配 Project Pages 子路径；`dist/` 由 CI 每次生成，不入库。
- **不包含 live**：原版运行时仅在上游线上站点 <https://mabbs.github.io/linux/>；本站仓库的 `.gitignore` 显式忽略 `public/live/`，CI 也会校验 `dist/` 无 `live` 目录及 `vmlinux`/`initramfs`/`busybox` 文件。

- 研究底稿：[`research/initramfs.md`](../research/initramfs.md) · [`research/runtime.md`](../research/runtime.md) · [`research/network-host.md`](../research/network-host.md)；结构化数据为同名 `.json`。三份合计约 3,460 行 Markdown / 434 KB。
- 站点源码：`src/main.js`（交互/路由/镜头）、`src/three/`（场景与 15 个对象模块）、`src/data/stations.js`（十站数据）、`src/ui/atlas.js`（六章图谱）、`src/ui/widgets.js`（面板内的交互演示）。
- 运行环境：Vite 7.3.8、three r180；字体经 `@fontsource` 本地打包（Space Grotesk Variable、JetBrains Mono Variable、Instrument Serif），无运行时外部字体请求。
- 致谢：Mayx 的 [Mabbs/linux](https://github.com/Mabbs/linux) 与上游 [tombl/linux](https://github.com/tombl/linux)、node-forge、lwIP、xterm.js、BusyBox 等项目。本站自有代码以 MIT 发布；原仓库许可证 MIT；内核相关 GPL-2.0-only WITH Linux-syscall-note。本站仓库不包含原仓库代码/运行时。本站为独立分析与可视化作品，非原项目官方页面。
