# mabbs-linux 网络与宿主子系统深度研究（network-host）

> **研究对象**：`https://github.com/Mabbs/linux`（工作区克隆：`mabbs-linux/`），`main` = `37325d9029c5383d6ba8df3009b1e8fee354e9ad`（2026-08-30 01:48:31 +0800，`update`）。
> **分析日期**：2026-12-15。**分析者**：network-analyst（Team task-3）。
> **方法**：逐行阅读 7 个顶层 JS/HTML 文件（`fetch-network.js`、`vless-gateway.js`、`webrtc-p2p.js`、`hostfs.js`、`sw.js`、`coi-serviceworker.min.js`、`index.html`，合计 3,334 行；连 README/LICENSE 共 3,359 行）、`vendor/**` 关键实现；用 `git show` / `git blame` / pickaxe 追溯 65 个 main 提交与 orphan 分支 `origin/initramfs`；在 `/tmp` 写一次性 Node 探针，**实际运行** vendored lwIP WASM 栈与 `fetch-network.js` / `vless-gateway.js` 纯函数做因果验证（未改动克隆仓库，也未写任何仓库文件）。
> **引用约定**：除特别说明外，`文件:行号` 均相对 `mabbs-linux/`；行号以 HEAD `37325d9` 为准。`origin/initramfs:路径` 表示孤儿分支上的 guest 脚本（已与 `initramfs.cpio` 内 25 个文本条目逐一校验 **SHA-256 完全相同**，见 §12.3）。
> **证据等级**：`[代码]` 直接读源码/提交；`[实测]` 在 Node 中对 vendored 代码实际执行；`[推断]` 由代码路径推导但未端到端运行（如真实浏览器/真实 VLESS 服务端/TLS 握手）。

---

## 0. 一页速览：最反直觉、最适合做成"桌面物件"的 14 个事实

| # | 事实（带证据） | 为什么好玩 / 可做成什么物件 |
|---|---|---|
| 1 | **整个"互联网"是浏览器 `fetch()` 演的**。guest 看到的公网只有一个 IP：`203.0.113.1`（RFC 5737 TEST-NET-3 文档地址）；网关用**两块 lwIP tap** 接住它：`tapA=10.0.2.2/24`（网关），`tapB=203.0.113.1/24`（合成 IP）。任何 A 记录都答 `203.0.113.1`，真正目标从 HTTP `Host` 头还原，再由浏览器 `fetch()` 取回（`fetch-network.js:54-76, 301-318, 649-655`）。 | "所有网站都住同一栋楼 203.0.113.1，靠 Host 门牌分诊"。物件：一块写着 `203.0.113.1` 的**门牌/邮筒** + 一台双面插卡的**网关路由器**。 |
| 2 | **实测证明合成 IP 的因果**：仅 `tapA` 时，发往 `203.0.113.1:80` 的 SYN 被静默丢弃（0 帧）；加上 `tapB` 后，同一 SYN 触发 lwIP 先 ARP `who-has 10.0.2.15`，随后从 `203.0.113.1:80` 回 `SYN-ACK`（监听 80 时）或 `RST+ACK`（未监听时）。`[实测]` 见 §10.1。 | "第二块网卡是让假 IP 合法落地的通行证"。动效：插上 tapB 的瞬间假 IP 亮灯。 |
| 3 | **TLS 终结不是用来加密上网，而是"旋转门"**：guest 的 `https://` 请求被浏览器内 forge（TLS 1.2、RSA-2048 自签证书、仅 4 个 RSA+AES-CBC 套件）在 443 解密，读到 `Host`/path 后**回 301 到 `http://同一 host/path`**；guest 跟到 80 端口后，明文代理再按 `forceHttps:true` **升级回 `https://`** 用浏览器 `fetch()` 出网。上游 TLS 由浏览器完成，forge 只做本地终结（`fetch-network.js:511-602, 725-730`；`index.html:398-406`）。 | "进门先过安检、脱掉外套，再从后门穿上浏览器牌防弹衣"。物件：**旋转门 + 自签证书印章**。 |
| 4 | **`jsexec` 不是 vsock 设备，而是 guest 通过 wget 往 `10.0.2.2:20728` 发的 HTTP POST**；网关把 body 当 JS，用 `(0, eval)(src)` 在**宿主页面全局作用域**执行，返回最后一个表达式的完成值（Promise 会被 await），错误也以 HTTP 200 的 `"Error: ..."` 文本返回（`fetch-network.js:78-86, 193-200, 726`；`origin/initramfs:bin/jsexec`）。 | "Linux 里的小人对着一台对讲机念咒语，浏览器里的魔法师替他动手"。物件：**老式对讲机/传声筒**；`mount_host`、`connector`、`switchToVless` 都靠它隔着 VM 边界按按钮。 |
| 5 | **VLESS 没有任何自定义加密、没有 XOR、不是 Shadowsocks**。代码里唯一的密码学是 forge TLS（本地 443）和浏览器对 `wss://` 的 TLS；VLESS 头里 16 字节 UUID 明文位于 WSS 加密之内，仅作身份凭证。`VlessTunnel` 用原生 `WebSocket`，一条 guest 连接 = 一条 WSS，无 mux（`vless-gateway.js:33-177, 188-341`；全文 grep 无 xor/encrypt/aes 等，除 cipherSuites）。 | "不是自己造密码，而是把身份证塞进浏览器已经修好的 TLS 隧道里"。物件：**一根 wss 井绳/隧道口**，入口插着 UUID 身份卡。 |
| 6 | **VLESS 模式是真正的 NAT 网关**：DNS 的 A 查询改走 DoH 拿真实 IP；guest 发往任意外部 `IP:port` 的包被 `LwipNat` 在**同一个 lwIP 栈**里 DNAT 成 `10.0.2.2:<20000-60000 的 NAT 端口>`，由 lwIP 终结 TCP/UDP，再 splice 到「每连接一条」的 VLESS+WSS 隧道；回程把 `10.0.2.2:natPort` 反向 DNAT 回真实目标。TCP 用原地改帧保留 MSS/窗口缩放/时间戳/SACK（`vless-gateway.js:554-890, 905-972`）。 | "在浏览器里又开了一家只有一根电话线的邮局：左边是假地址，右边是真地址，中间是 lwIP 分拣台"。物件：**NAT 转盘/分拣滑槽**。 |
| 7 | **VLESS 初版是手写 NAT 状态机，终版才换成 lwIP 真栈**：`10248de`（8/25 "add vless"）新增 1,052 行 `vless-gateway.js`，内含 `VlessNat` 手写 TCP/UDP/ARP/校验和状态机；`37325d9`（8/30 最后一次提交）删掉约 683 行、加入 `LwipNat`（DNAT+splice），文件变为 974 行（`git show --stat 10248de 37325d9`）。 | "同一座隧道，前一天还是木匠手搓的齿轮，后一天换成了原装 lwIP 引擎"。时间线展板。 |
| 8 | **P2P 信令是"人肉快递"**：没有信令服务器、`iceServers: []`（无 STUN/TURN）。`showLocalSdp()` 生成 offer，`connectToPeer(token)` 消费 token；token = `base64(gzip(JSON{sdp, role, ip}))` 单行文本，由 `connector` 脚本在**两台 guest 终端之间复制粘贴**；jsexec 只是 guest 调本机宿主页面函数的那一段（`webrtc-p2p.js:204-281`；`origin/initramfs:bin/connector`）。 | "两台电脑靠传纸条交换 SDP，纸条是 gzip 压缩再 base64 的"。物件：**两张纸条/信鸽**。 |
| 9 | **DataChannel 被当作一根以太网线**：`network.addPort()` 把交换机端口和 `RTCDataChannel` 对插；DC 用 `{ordered:false, maxRetransmits:0}`（不可靠、无序，类 UDP，丢帧交给 guest 的 TCP 重传）。桥接规则：只放行广播或发给已学习 `peerMac` 的单播；**专门拦截目的是 `10.0.2.2` 的 ARP 请求**，防止对端网关抢走本机默认路由；首 64 字节 `h*31` 帧指纹 + 1 秒 TTL 做回声抑制（`webrtc-p2p.js:61-143`；`vendor/linux/dist/virtio/net.js:31-74`）。 | "在浏览器之间拉一根透明网线，还要防对面那台网关冒充自己家的网关"。物件：**带滤波器的网线/水晶头**。 |
| 10 | **hostfs 最终版是直写，不是缓存写回**：每次 `write()` 都 `createWritable({keepExistingData:true})` → `seek(offset)` → `write()` → `close()`，返回即落盘；`flush/fsync` 是空操作；`getState().pendingWrites` 恒为 0。只有 **2026-08-07 初版**才是"读进内存可增长缓冲区、flush/fsync/release 时整篇写回"的缓存设计（`hostfs.js:370-399, 605-612`；`git show 08c5a6f:hostfs.js`；重写提交 `9d425b4`）。 | "以为有个暂存抽屉，其实每写一笔都直接刻进磁盘"。物件：**透明文件夹/抽屉**；旁边标签写「直写，无缓存」。 |
| 11 | **`cache: true` 不是 hostfs 写缓存**，而是 virtio-fs 给 **guest 的 FUSE entry/attr 元数据 1 秒有效期**；guest 数据页缓存始终保留，无 DAX、无 writeback 缓存（`index.html:425`；`vendor/linux/dist/virtio/fs.d.ts` 的 `FSDeviceOptions`；`virtio/fs.js:459-472, 1015-1016`）。 | "一秒记忆的目录缓存"。物件：**带 1 秒沙漏的 FUSE 铭牌**。 |
| 12 | **反向代理是 Service Worker 的"传达室"**：`sw.js` 只注册在 `<baseDir>/http/` 作用域，拦截 `<baseDir>/http/<port>/<path>`，用普通 `client.postMessage` 把请求交给终端页；页面用**同一套 lwIP 栈的 HTTP 客户端**（`@tcpip/http` + llhttp wasm）去连 guest 的 `10.0.2.15:<port>`，把响应体整体缓冲为 `Uint8Array` 随 status 一次性回传，SW 再 `new Response(body)` 定长返回（`sw.js:27-154`；`fetch-network.js:413-509`；`index.html:283-336`）。 | "浏览器想访问 VM 里的网页，得先敲传达室的小窗，让终端页替你跑一趟"。物件：**Service Worker 传达室窗口 + 内部对讲机**。 |
| 13 | **COOP/COEP 是另一个 Service Worker 给所有响应"盖章"**：`coi-serviceworker.min.js`（mini-coi）注册在站点目录作用域，给成功响应加 `Cross-Origin-Opener-Policy: same-origin`、`Cross-Origin-Embedder-Policy: require-corp`、`Cross-Origin-Resource-Policy: cross-origin`，首次加载后自刷新一次让页面进入 `crossOriginIsolated`；还把 GET 响应缓存进 `cache-v1`，导航时清缓存（`coi-serviceworker.min.js:1-49`；`index.html:142, 338-343`）。 | "没有这两张封条，WASM 内核就用不了 SharedArrayBuffer 多线程"。物件：**门禁闸机/双封条印章**。 |
| 14 | **三条出网路径并存**：Direct（合成 IP + fetch 代理，默认）／VLESS+WSS（真实 IP:port 任意 TCP/UDP，经外部 VLESS 服务端）／P2P（L2 隧道到另一台实例的 guest，数据面不过网关）。同一时刻 Direct 与 P2P 叠加；VLESS 可运行时切换并切回（`index.html:390-411`；`vless-gateway.js:905-972`）。 | 桌面可以放**三个出网旋钮/三根线**：fetch 传送门、VLESS 隧道口、WebRTC 网线。 |

**三个最容易写错的点（本报告已核对）**：
1. 不是"每台机器各自 NAT 到 10.0.2.2 后由手写状态机出网"——最终版 lwIP WASM 负责全部 L2–L4；只有 VLESS 模式的 NAT 是 `LwipNat` 借用同一个 lwIP 栈做 DNAT+splice。
2. 不是"VLESS 做了 XOR/自定义加密"——没有。安全边界是 WSS 的 TLS（浏览器实现），以及 VLESS 服务端对 UUID 的校验。
3. 不是"hostfs 缓存后卸载时写回"——`index.html` 的注释与错误文案是 8/7 初版遗留；最终实现直写，`detach` 只解绑。

---

## 1. 系统全貌：文件地图与三条主线

### 1.1 顶层文件清单（HEAD `37325d9`）

| 文件 | 行数/大小 | 角色 | 运行位置 | 关键导出/入口 |
|---|---|---|---|---|
| `index.html` | 456 行 / 15,339 B | 装配台：xterm、宿主页面 API、网关、P2P、hostfs、SW 注册、VM 启动 | 浏览器主线程（module） | `<script src="coi-serviceworker.min.js">`（142）、module（162-453） |
| `fetch-network.js` | 772 行 / 32,587 B | fetch 模拟互联网网关：lwIP 双 tap、HTTP 代理、TLS 终结、DNS/DoH、jsexec、反向代理客户端 | 页面主线程；lwIP WASM 在 `vendor/tcpip` | `fetchInternetGateway`, `proxyToGuest`, `handleDnsQuery`, `dnsOverDoh`, `buildUpstreamUrl`, `evalJS`, `fetchWithFallback`, `generateTlsCert` 等（772） |
| `vless-gateway.js` | 974 行 / 39,035 B | VLESS+WSS 出网：协议编解码、`VlessTunnel`、`TunnelManager`、`LwipNat`、切换函数 | 页面主线程 | `switchToVless`, `switchBackToDirect`, `LwipNat`, `VlessTunnel`, `TunnelManager`, 纯函数 codec（974） |
| `webrtc-p2p.js` | 285 行 / 12,464 B | 局域网 WebRTC L2 桥 + 人肉信令 | 页面主线程 | `initP2p(network, gateway)`（15）；挂 `window.showLocalSdp` / `window.connectToPeer`（283-284） |
| `hostfs.js` | 645 行 / 20,447 B | File System Access API → virtio-fs `FS` 后端（直写） | 页面主线程（异步适配器） | `HOSTFS_SUPPORTED`（626-628）, `createHostDirectoryFS`（637-645） |
| `sw.js` | 154 行 / 7,506 B | 反向代理 Service Worker：`<base>/http/<port>/<path>` → 终端页 | Service Worker（scope `<base>/http/`） | `parseTarget`, `proxyToGuest`（SW 侧）, `findGatewayClient` |
| `coi-serviceworker.min.js` | 49 行 / 1,807 B | COOP/COEP/CORP 盖章 + `cache-v1`；mini-coi（v0.1.7 血统） | 页面脚本 + Service Worker（scope `<base>/`） | 自注册；fetch 拦截 |
| `README.md` | 1 行 / 129 B | 项目一句话：Mayx's Blog Terminal，Powered by tombl/linux | GitHub | — |
| `LICENSE` | 24 行 / 1,227 B | MIT（`Copyright (c) contributors`），与 `vendor/linux/LICENSE` 字节相同 | — | — |
| `.nojekyll` | 0 B | 让 GitHub Pages 跳过 Jekyll、原样分发静态文件 | GitHub Pages | — |
| `initramfs.cpio` | 571,922 B（gzip newc cpio） | guest 根文件系统：busybox + 25 个脚本/页面 | 被 `fetch("initramfs.cpio")` 读入 `spawnMachine` | 35 个条目 + TRAILER（含目录） |
| `vendor/**` | linux 4.4M、forge 572K、xterm 556K、tcpip 164K、tcpip-http 84K、tcpip-wire 28K | 内核/设备、TLS、终端、lwIP、llhttp、网络线格式 | 页面/WASM/Worker | 详见 §1.3 |

### 1.2 架构总图（页面视角）

```
                         浏览器主线程（index.html）
 ┌──────────────────────────────────────────────────────────────────────────────────────┐
 │  xterm.js  ◀─ virtio-console(hvc0) ──┐                                                │
 │                                      │                                                │
 │  window.* 宿主 API（jsexec / mountHostFolder / unmountHostFolder / showLocalSdp …）    │
 │        ▲  HTTP POST 10.0.2.2:20728   │                                                │
 │        │                             ▼                                                │
 │  ┌─────┴────────────┐   ┌────────────────────────────┐   ┌─────────────────────────┐  │
 │  │ fetch-network.js │   │  vendor/linux @tombl/linux │   │ webrtc-p2p.js           │  │
 │  │  lwIP 网关(2 tap)│   │  vmlinux.wasm + virtio     │   │ RTCDataChannel ◀─ token │  │
 │  │  HTTP80 TLS443   │   │  console/entropy/net/fs    │   │      ▲                  │  │
 │  │  DNS53  exec20728│   │                            │   │      │ addPort          │  │
 │  │  VLESS LwipNat   │   │  guest: eth0 10.0.2.15/24  │   │      │                  │  │
 │  └─────┬───────▲────┘   │  默认路由 via 10.0.2.2     │   └──────┼──────────────────┘  │
 │        │       │        │  DNS 10.0.2.2              │          │                     │
 │        │       └────────┴── virtio-net(eth0) ────────┴──────────┘                     │
 │        │            ethernetNetwork() 学习型 L2 交换机（页内）                          │
 │        │                                                                              │
 │        │ fetch()/WebSocket()（真实网络，浏览器实现 TLS）                                 │
 └────────┼──────────────────────────────────────────────────────────────────────────────┘
          ▼
   真实互联网：上游站点(经 CORS/CORS 代理)、DoH dns.mayx.eu.org、VLESS+WSS 服务端
```

```
 浏览器地址栏 ──/http/80/──▶ [coi SW: scope /] ──▶ [sw.js: scope /http/] ──postMessage──▶ 终端页
                                                        ▲                                   │
                                                        └──── guest-proxy-resp ── proxyToGuest(gw._http.fetch)
                                                                                            │ lwIP tcp.connect
                                                                                            ▼
                                                                              guest 10.0.2.15:80 busybox httpd
```

### 1.3 依赖与厂商代码（仅列与网络/宿主相关的部分）

| 路径 | 本质（证据） | 在本子系统中的用途 |
|---|---|---|
| `vendor/linux` | `@tombl/linux` `0.0.0-5220715e`（`package.json`）；`vmlinux.wasm` 4.3 MB 内核 + `dist/*.js`；内核 GPL-2.0-only WITH Linux-syscall-note，JS MIT（`vendor/linux/README.md`） | `spawnMachine`、`ethernetNetwork`/`ethernetDevice`、`fileSystemDevice`（virtio-fs，deviceId 26）、`consoleDevice`、`entropyDevice`、`FSError` |
| `vendor/tcpip` | 浏览器可用的 **lwIP WASM** 栈：`tcpip.wasm` 93,857 B（`strings` 可见 `lwip/src/core/tcp.c`、`etharp.c`、`bridgeif.c` 等）+ `dist/index.js` 2,176 行（含 `@bjorn3/browser_wasi_shim`、`@tcpip/transport`、`@tcpip/wire`、`@tcpip/dns` 打包痕迹） | 网关的 L2–L4：双 tap、ARP、IPv4、TCP、UDP、ICMP；`createStack()`；VLESS 模式下 `LwipNat` 复用同一栈 |
| `vendor/tcpip-http` | `http_parser.wasm` 56,324 B（**llhttp** WASI 构建：`"llhttp exports were registered"`）+ `dist/index.js`（`createHttp`，`serve` / `fetch`） | 网关 80 与 20728（exec）端口的 HTTP 服务端（443 不走它，而是 `stack.tcp.listen({port:443})` 原始连接交 forge）；反向代理的 HTTP 客户端；`proxyToGuest` 的 `gw._http` |
| `vendor/tcpip-wire.js` | `tcpip.js/packages/wire/src/*.ts` 的打包产物（910 行）：Ethernet/ARP/IPv4/TCP/UDP/ICMP 编解码与校验和 | `vless-gateway.js` 用其 `parseIPv4Packet`（331）、`parseTcpSegment`（184）、`parseUdpDatagram`（268）、`serializeIPv4PseudoHeader`（539）做解析与校验和验证 |
| `vendor/forge/forge.js` | **node-forge 1.4.0** 打包（`node_modules/node-forge/lib/*.js` 注释）+ 本地补丁。上游 1.4.0 只有 2 个 SHA1 CBC 套件且 TLS 1.2 的 `prf_sha256` 仍是 FIXME 桩；本地补丁在 `forge.js:14796-14830` 新增 2 个 SHA256 CBC 套件（0x003C/0x003D，含中文注释"busybox 1.38 主推 / CIPHER_ID1"），并实现 P_SHA256、SHA-256 handshake hash、hmac_sha256、TLS_1_2 版本协商修复、session.sha256 累加器、Finished verify_data、generateKeys PRF 选择等（TLS 补丁部分 14 hunks，+111/-18，净 +93；另有 3 个构建死代码 hunk +4/-4；合计 17 hunks、+115/-22 = 137 行变更。与 runtime-analyst 交叉核对，详见 `runtime.md` §8.2 / `runtime.json["forge"]`） | `forge.tls.createConnection({server:true})` 在 443 终结 TLS；`forge.pki` 生成 RSA-2048 自签证书 |
| `vendor/xterm` | xterm.js + FitAddon/WebglAddon | 终端显示；非网络范围 |

---

## 2. `index.html` 装配：所有线头在哪里接上

### 2.1 启动时序（按执行顺序）

| 步骤 | 代码位置 | 发生了什么 |
|---|---|---|
| 1 | `index.html:142` | `<head>` 里同步加载 `coi-serviceworker.min.js`；它注册 scope `.`（=站点目录）的 COI Service Worker，首次无 controller 时 `location.reload()`（`coi-serviceworker.min.js:4-9`）。 |
| 2 | `index.html:162-168` | module 导入：xterm、`vendor/linux/dist/index.js`（`consoleDevice, entropyDevice, spawnMachine, ethernetDevice, ethernetNetwork, fileSystemDevice`）、`fetchInternetGateway, proxyToGuest`、`switchToVless, switchBackToDirect`、`createHostDirectoryFS, HOSTFS_SUPPORTED`、`initP2p`。 |
| 3 | `index.html:170-172` | 提前声明 `gateway=null`、`gatewayError=null`，供稍后（初始化前就绑定的）SW message 监听器使用。 |
| 4 | `index.html:191-193` | 若 `HOSTFS_SUPPORTED`（`showDirectoryPicker` 与 `FileSystemDirectoryHandle` 都是 function，`hostfs.js:626-628`），立刻 `createHostDirectoryFS()`：**只建空 root 的 virtio-fs 后端**，此时还没选目录。 |
| 5 | `index.html:205-245` | 挂 `window.mountHostFolder` / `window.unmountHostFolder`（jsexec 可调）。 |
| 6 | `index.html:248-281` | 建 xterm `Terminal`（主题 Tokyo Night 风格）、FitAddon、尝试 WebglAddon；`term.open`、`fit`。 |
| 7 | `index.html:291-299` | `baseDir = location.pathname.replace(/\/[^/]*$/, "/")`（如 `/` 或 `/linux/`）；`proxyScope = baseDir + "http/"`；`postToProxySw(msg)`：`getRegistration(proxyScope)` → `reg.active \|\| reg.waiting` → `sw.postMessage(msg)`。 |
| 8 | `index.html:300-331` | 在 `navigator.serviceWorker` 上绑 message 监听：只认 `type==="guest-proxy"`；`gateway` 未就绪 → 回 `guest-proxy-resp {id,error:"gateway not ready (still booting)"}` 或 `gatewayError`；否则 `proxyToGuest(gateway, d.request)` → 成功一次性回 `{id,status,statusText,headers,body}`，失败回 `{id,error}`。 |
| 9 | `index.html:332-336` | 注册反向代理 SW：`register(baseDir + "sw.js", { scope: proxyScope, updateViaCache: "none" })`。 |
| 10 | `index.html:338-343` | **硬门禁**：`if (!window.crossOriginIsolated)` → 写红字、状态 failed、抛错终止。也就是说 COI 失败则网关/VM 都不启动。 |
| 11 | `index.html:345-373` | 标准输入：xterm `onData` → `ReadableStream` → `TextEncoderStream`；`toTerminal` 用 `term.write(data, resolve)` 做背压；`stdout` WritableStream；`ttyConsole = consoleDevice(stdin, stdout)`；把 `term.cols/rows` 写入 virtio console 配置，`term.onResize(resizeConsole)`。 |
| 12 | `index.html:377-388` | `bootOut`：内核 pre-console 输出着灰色；`fetch("initramfs.cpio")` → `arrayBuffer`；失败则报错退出。 |
| 13 | `index.html:390-411` | `network = ethernetNetwork()`；`randMac()` 生成 `02:xx:xx:xx:xx:xx`（本地管理、单播）；`gateway = await fetchInternetGateway(network, {gatewayIp:"10.0.2.2", gatewayMac:randMac(), syntheticIp:"203.0.113.1", forceHttps:true, execPort:20728, fetch:(...a)=>fetch(...a), debug:false})`；挂 `window.__gateway`、`window.switchToVless`、`window.switchBackToDirect`；`initP2p(network, gateway)`。失败记 `gatewayError`、红字、抛错。 |
| 14 | `index.html:419-426` | `devices = [ttyConsole, entropyDevice(), ethernetDevice(network)]`；若有 hostfs 则 `devices.push(fileSystemDevice(hostfs.fs, {tag:"hostfs", cache:true}))`。**virtio-fs 设备在启动前就必须在列表里**，所以 hostfs 先建空壳、后 attach。 |
| 15 | `index.html:428-451` | `spawnMachine({cpus: min(8, navigator.hardwareConcurrency), cmdline:"quiet", devices, initcpio: new Uint8Array(initcpio)})`；`machine.bootConsole.pipeTo(bootOut)`；监听 `machine.closed`；OOM RangeError 时注销所有 SW；成功后 `setStatus("booted","ready")`。 |

> 细节：`window.onresize` 在 `index.html:280` 与 `372` 被赋值两次，后者覆盖前者，但两者都调用 `termFit.fit()`（372 没有调用 resizeConsole，不过 fit 触发 `term.onResize` → `resizeConsole`）。不影响功能。

### 2.2 暴露给 guest/jsexec 的宿主 API 一览

| 全局名 | 定义位置 | guest 侧调用者（`origin/initramfs`） | 作用 |
|---|---|---|---|
| `window.mountHostFolder()` | `index.html:205-230` | `bin/mount_host` | 在 jsexec 的 eval 中调 `showDirectoryPicker({id:"wasm-linux-hostfs", mode:"readwrite", startIn:"documents"})`；`hostfs.attach(directory)`；成功返回 `"ok"`，取消返回 `"已取消选择"`，其余返回中文错误（≤120 字符，`describeError` 198-201）。 |
| `window.unmountHostFolder()` | `index.html:233-245` | `bin/umount_host` | `await hostfs.detach()` → `"ok"`；未初始化/未绑定返回中文提示。 |
| `window.showLocalSdp()` | `webrtc-p2p.js:204-226, 283` | `bin/connector`（无参） | 生成随机 IP + offer + gzip/base64 token，输出 token 与 `P2P_LOCAL_IP=` 两行。 |
| `window.connectToPeer(token)` | `webrtc-p2p.js:229-281, 284` | `bin/connector '<TOKEN>'` | 按 token 内 role 充当 answerer 或处理 answer；输出 answer token + `P2P_LOCAL_IP=` 或连接结果。 |
| `window.switchToVless(address, uuid)` | `vless-gateway.js:905-956`；`index.html:409` | 无内置脚本；可 `echo "switchToVless('wss://…','<uuid>')" \| jsexec` | 开 VLESS NAT 模式。 |
| `window.switchBackToDirect()` | `vless-gateway.js:959-972`；`index.html:410` | 同上 | 回到 direct fetch 模式。 |
| `window.__gateway` | `index.html:408` | 供 `getGateway()` 读取（`vless-gateway.js:896-900`） | 运行中的网关对象，含 `_stack/_http/guestIp/...`。 |
| `window.open(...)`（自定义 `bin/open` 用） | `origin/initramfs:bin/open` | 文章打开命令 | jsexec 里调浏览器 `window.open('https://mabbs.github.io'+aurl)`；被弹窗拦截时返回提示。 |
| 任意 JS / `fetch` / DOM | `fetch-network.js:78-86` | `bin/fetch_articles`、`bin/comment`、`bin/open` | jsexec 在页面全局作用域求值，所以 `fetch('https://mabbs.github.io/search.json')` 直接以页面身份出网（走浏览器网络，不经过 guest）。 |

### 2.3 为什么 `jsexec` 能成为"万能遥控器"

- `bin/mount_host`：`result=$(echo 'window.mountHostFolder()' | jsexec)` → 宿主机弹出文件夹选择器 → 返回 `ok` 后 guest 才 `mount -t virtiofs hostfs /mnt/host`。
- `bin/umount_host`：先 guest 内 `umount /mnt/host`，再 `echo 'window.unmountHostFolder()' | jsexec` 解绑。
- `bin/connector`：`OUT=$(echo "showLocalSdp()" | jsexec)`，从多行输出里 grep 出 token 与 `P2P_LOCAL_IP=`，然后 guest 内 `ip addr flush dev eth0; ip addr add "$IP"/24 dev eth0; ip route add default via 10.0.2.2 dev eth0`。收到 token 时 `OUT=$(echo "connectToPeer('$TOKEN')" | jsexec)`；若输出里出现新 token（answer）则提示复制回发起方。
- `bin/open`：把一段带 `var aurl='...'` 的多行 JS heredoc 喂给 jsexec，执行 `window.open`。
- `bin/fetch_articles`：把 `fetch('https://mabbs.github.io/search.json').then(...)` 的 Promise 链喂给 jsexec；`evalJS` 会 await thenable，返回格式化文章列表文本（`fetch-network.js:81`）。
- `bin/comment`：把 GitHub API 返回的 JSON 拼成 `var raw = ...; ... out;` 交给 jsexec 纯本地解析，避免 guest 里没有 jq/node。
- `bin/jsexec`：`TMP=$(mktemp); cat > "$TMP"; wget -q -O - --post-file="$TMP" "http://${JSEXEC_HOST:-10.0.2.2}:${JSEXEC_PORT:-20728}/" 2>/dev/null; RC=$?; rm -f "$TMP"; exit $RC`。

> 命名考古：`jsexec` 脚本注释说"等价于原 `/dev/jsexec` 设备：把 JS 写到设备，再读取结果"——这是更早的架构（由宿主 virtio 设备代理执行 JS）遗留；本仓库 main 的 65 个提交里 `index.html`/`fetch-network.js` **从未出现 vsock**（`git log -S'vsock'` 为空），`vendor/linux` 虽导出 `vsockDevice` 但未被使用。当前实现完全是「lwIP TCP HTTP → eval」。`[代码]`

---

## 3. `fetch-network.js` 深挖：一个跑在 lwIP WASM 上的"浏览器内 ISP"

### 3.1 网关对象 `gw`：字段与选项（`fetch-network.js:622-770`）

`fetchInternetGateway(network, options)` 是 async（要实例化 lwIP WASM）。它先合并选项、初始化 lwIP 栈与双 tap、挂交换机端口，再起 80/443/exec/DNS 四个应用层服务，最后返回**完整 gw 对象**（注释 752-754 明确：早期只返回 `{close}` 导致 `proxyToGuest` 丢 `_stack`，所以必须返回 gw 本体）。

| 字段 | 默认值 / 实际值 | 证据 | 说明 |
|---|---|---|---|
| `gatewayIp` | `10.0.2.2`（index 显式传） | 627, 399 | 网关在 guest 眼里的地址（QEMU/Slirp 惯例）；lwIP `tapA` 地址；exec 服务绑定地址；ARP 应答地址。 |
| `gatewayMac` | `52:55:0a:00:02:02` 默认；index 传 `randMac()` → `02:xx:…` | 628；`index.html:393-400` | 从 8/15 `54c062a` 起随机化，"避免两台机器在同一 L2 隧道里网关 MAC 相撞"。tapA 的 MAC。 |
| `syntheticIp` | `203.0.113.1`（index 显式传） | 629, 401 | 合成公网 IP（RFC 5737 TEST-NET-3 文档段）；`tapB` 的地址；所有 A 查询的答案。 |
| `dnsPort` | `53` | 630 | lwIP UDP socket 绑定 `gatewayIp:53`。 |
| `execPort` | `8080` 默认；index 传 `20728` | 631, 403 | jsexec HTTP 服务端口；绑定 `host: gatewayIp`。 |
| `forceHttps` | `true`（`options.forceHttps !== false`） | 632, 402 | 明文 80 监听器用 `"https"` scheme 构造上游 URL。 |
| `corsProxy` | `https://cors-anywhere.mayx.eu.org/?`；可显式 `null`/`undefined` 关闭 | 633 | 直连 fetch 失败时 `${corsProxy}${url}` 重试。 |
| `dohWire` | `https://dns.mayx.eu.org/dns-query` | 634 | RFC 8484 wire 端点（GET `?dns=`）。 |
| `fetch` | 全局 `fetch`；index 包一层 `(...args)=>fetch(...args)` | 635, 404 | 所有上游 HTTP 与 DoH 的出口；测试可注入。 |
| `tlsCert` / `tlsKey` | 未传则 `generateTlsCert()` 现场生成 | 623-625, 636-637 | 本地 443 终结用。 |
| `debug` | `false` | 638, 405 | `[fetch-gw]`/`[proxy]` 日志。 |
| `guestIp` | `10.0.2.15` 默认；随 guest 帧自动学习；P2P 时显式设置 | 641, 665-674；`webrtc-p2p.js:220-221, 258-259` | 反向代理目标；`_guestIpExplicit` 标记是否禁止自动覆盖。 |
| `_stack` / `_http` | `createStack()` / `createHttp(stack.tcp)` | 647-648, 722-723 | `LwipNat`、`proxyToGuest` 共用。 |
| `port` | `network.addPort(async (frame)=>{…})` 返回值 | 660-690 | 网关在页内交换机上的端口；有 `send(frame)` / `close()`。 |
| `_guestIpExplicit` | `!!options.guestIp` | 642 | P2P 时 `true`。 |
| `_vlessMode` / `_vlessIntercept` / `_natUntranslate` / `_injectToLwip` / `_vlessNat` / `_vlessTunnelManager` | VLESS 切换时挂载 | 681-687, 696-719, 732-750；`vless-gateway.js:919-954` | 见 §4。 |
| `_dnsServer` / `_startDns` / `_stopDns` | DNS 控制 | 734-750 | `_stopDns` 现在没人调用；`_startDns` 在 `switchBackToDirect` 里调用（幂等）。 |
| `close()` | 资源清理 | 755-768 | 见 §3.10。 |

### 3.2 交换机与端口：帧怎么进出网关

- 页内交换机 `ethernetNetwork()` 来自 `vendor/linux/dist/virtio/net.js:31-74`：一个**小型学习型以太网交换机**。`addPort(receive)` 返回端口 `{send(frame), close()}`。`send` 时：按源 MAC 学习 `learned.set(srcMac, port)`；若目的 MAC 是单播且已学习到其他端口 → 只投给那个端口；否则（未知/多播/广播）→ 泛洪给除自己外的所有端口；`await Promise.all(recipients.map(r => r.receive(frame.slice())))`。
- 端口成员：
  1. **guest NIC 端口**：`ethernetDevice(network)`（`vendor/linux/dist/virtio/net.js:103-170`）内部 `network.addPort(...)`；`transmit` 时把 virtqueue 里带 12 字节 `virtio_net_hdr` 的帧剥掉头后 `port.send(frame.array)`；收帧队列最多 `MAX_PENDING_FRAMES=256`，超出丢最旧（7, 125-128）。
  2. **网关端口**：`fetchInternetGateway` 里的 `network.addPort(async frame => …)`（660-689）。
  3. **P2P 桥端口**：`initP2p` → `attachBridge()` 里 `network.addPort(frame => …)`（`webrtc-p2p.js:119-129`），仅在用户开始 P2P 握手时添加。
- 网关端口回调的过滤顺序（660-689）：
  1. `closed || !frame || frame.byteLength < 14` → 丢。
  2. 读 `dst=frame[0..5]`、`src=frame[6..11]`、`ethertype=(frame[12]<<8)|frame[13]`。
  3. **自动学习 guest IP**（仅当 `!gw._guestIpExplicit`）：`ethertype===0x0800 && len>=30`，且源 MAC ≠ 网关 MAC → 读 IPv4 源地址 `frame[26..29]`；跳过 `0.0.0.0` 与 `gw.gatewayIp`；写入 `gw.guestIp`（665-674）。所以即便 guest 静态 IP 不是 10.0.2.15，反向代理也能找到它。
  4. `isBroadcast = dst 全 0xff`；`isMine = dst === gwMacBytes`；两者都不是 → `return`（发往别的 MAC 的帧不归网关）。
  5. **VLESS 拦截**：`if (gw._vlessIntercept) { handled = await gw._vlessIntercept(frame); if (handled) return; }`（681-687）。
  6. 其余 `tapAWriter.write(frame)` 喂给 lwIP 的 `tapA`（688）。
- 出站：`tapA.readable.pipeTo(new WritableStream({write: sendOut}))`、`tapB.readable` 同样（711-712）。`sendOut(frame)`（696-710）先过 `gw._natUntranslate`（VLESS 反向 DNAT，见 §4.5），再 `port.send(out)`——把 lwIP 生成的帧发回交换机，由交换机按目的 MAC 投给 guest NIC 或泛洪。**这就是"网关 → guest"的唯一出口**：tapB 只用于让 lwIP 认领 203.0.113.1，并没有独立 writer；实测 lwIP 从 203.0.113.1 发出的帧是从 **tapA** 的 readable 出来的（路由到同网段 10.0.2.15 走 tapA）。

### 3.3 双 tap 与合成 IP：为什么一个假地址能"合法"落到 lwIP

`fetch-network.js:647-655`：

```js
const stack = await createStack();
gw._stack = stack;
const tapA = await stack.interfaces.createTap({ ip: gw.gatewayIp + "/24", mac: gw.gatewayMac }); // 10.0.2.2/24
const tapB = await stack.interfaces.createTap({ ip: gw.syntheticIp + "/24" });                     // 203.0.113.1/24
```

- `createTap`（`vendor/tcpip/dist/index.js:1431-1455`）把 `"a.b.c.d/prefix"` 拆成 ipAddress + netmask，调 WASM 的 `create_tap_interface(mac, ip, mask)`；返回的 tap 有 `readable`（lwIP 发出的帧）与 `writable`（写帧进 lwIP）。`tapB` 不给 MAC，栈随机生成。
- lwIP 初始化：`createStack` 里 `WebAssembly.instantiateStreaming(tcpip.wasm)` + `browser_wasi_shim` 的 WASI；**不是中断驱动，而是 `setInterval(100ms)` 轮询** `process_queued_packets()` 与 `process_timeouts()`（`vendor/tcpip/dist/index.js:2120-2141`）。TCP 定时器/重传/延迟 ACK 都靠这个 100ms tick 推进。
- 数据路径：
  - 出站（guest → lwIP）：帧进入 gateway 端口的 `tapAWriter.write(frame)` → `send_tap_interface(handle, ptr, len)`；WASM 收包后由 lwIP 的 netif 输入处理（ARP/IP/TCP/UDP 全由 lwIP 做）。
  - 入站（lwIP → guest）：lwIP 输出经 `send_tap_interface` 反向注册的 JS 回调 → tap 的 `readable` → `sendOut` → `port.send` → 交换机 → guest NIC。
- **关键**：guest 的默认路由是 `default via 10.0.2.2`，所以它访问 `203.0.113.1` 时 Ethernet 目的 MAC 是 **网关 MAC**，帧自然进了 `tapA`（10.0.2.2）。但 IP 目的地址写的是 `203.0.113.1`。`tapB` 持有 `203.0.113.1/24`，于是 lwIP 把这个"从 tapA 进来、目的却是 tapB 地址"的包当作本地交付（da46f9c 提交注释原话："tapA 持网关 IP(10.0.2.2)，tapB 持合成 IP(203.0.113.1)……lwIP 因 tapB 持有该 IP 而本地交付——无需 NAT"；`git show da46f9c:fetch-network.js` 头部）。
- **实测因果**（§10.1，Node + 真实 `vendor/tcpip`）：仅 tapA → SYN to 203.0.113.1:80 无任何响应；tapA+tapB 且 `tcp.listen({port:80})` → lwIP 发 ARP `who-has 10.0.2.15`，guest 回 ARP 后收到 **源 IP=203.0.113.1、源端口 80、flags=0x12（SYN+ACK）** 的帧；没有 listener 时同条件是 `flags=0x14（RST+ACK）`。路由/源地址选择均正确。
- 因此：**所有域名共享一个 IP**；"哪个网站"完全由应用层 `Host` 头（HTTP）或 TLS SNI/证书之后读到的 `Host` 决定。在 direct 模式下：
  - `wget http://mabbs.github.io/humans.txt` → DNS A=203.0.113.1 → TCP 203.0.113.1:80 → lwIP 80 端口处理 → `Host: mabbs.github.io` → `https://mabbs.github.io/humans.txt`。
  - 任意 `https://host` → 先撞 443 的 forge TLS（自签）→ 301 到 `http://host/…` → 80 → 升级回 `https://host/…`（见 §3.6）。
  - 其他 TCP 端口（如 8080）在 direct 模式下没有 listener → lwIP 直接 `RST`（da46f9c 提交说明："代理只监听 80/443 端口；客户机访问其它端口会被 lwIP 直接 RST"）。

### 3.4 应用层服务与监听矩阵（`fetch-network.js:721-750`）

| 协议/端口 | lwIP 侧创建方式 | 绑定地址 | 处理函数 | 在 VLESS 模式下的状态 |
|---|---|---|---|---|
| TCP 80 | `http.serve({port:80}, makeProxyHandler(gw, forceHttps?"https":"http", 80))`（725） | 未传 `host` → 通配 listener（`local_ip=ANY`）；对落到本机地址的连接生效：`10.0.2.2:80` 或 `203.0.113.1:80`（后者由 tapB 认领） | 明文 HTTP 代理 → 浏览器 fetch | listener 仍在，但 guest 发往真实 IP:80 的包在进入 lwIP 前已被 `LwipNat` 改成 dstPort=natPort → 走隧道；只有直接访问 `10.0.2.2:80` 才会命中此 listener。 |
| TCP 443 | `stack.tcp.listen({port:443})` + `acceptLoop`（729-730） | 未传 host → 任意本地地址 | `serveTlsConn`：forge TLS 终结 → 301 | 同上；访问 `10.0.2.2:443` 才走本地 TLS。 |
| TCP 20728（`execPort`） | `http.serve({host: gw.gatewayIp, port: gw.execPort}, execHandler)`（726） | **仅 `10.0.2.2`** | jsexec：POST body 当 JS 执行 | 始终保留（`LwipNat.handleFrame` 对 dstIp==gatewayIp 返回 false，不拦截）。 |
| UDP 53 | `stack.udp.open({host: gw.gatewayIp, port: gw.dnsPort})`（374-402） | `10.0.2.2:53` | 合成 DNS / DoH 转发 | socket 不关闭；`_vlessMode` 改 A 查询走向（§4.5.5）。 |
| UDP 任意（VLESS） | `LwipNat` 为每个目标分配 natPort 并 `stack.udp.open({host: gatewayIp, port: natPort})` | `10.0.2.2:natPort` | VLESS UDP 隧道 | 仅 VLESS 模式。 |
| TCP natPort 20000–60000（VLESS） | `LwipNat` 每个 `ip:port` 一个 `stack.tcp.listen({host: gatewayIp, port: natPort})` | `10.0.2.2:natPort` | VLESS TCP splice | 仅 VLESS 模式。 |

**`@tcpip/http` 的 `createHttp` 行为**（`vendor/tcpip-http/dist/index.js` 单行 bundle；`createHttp` 在文件尾）：
- `http.serve(options, handler)` → 内部 `tcp.listen(options)`（options 含 `host/port` 等）→ 对每条 TCP 连接用 llhttp wasm 解析请求；构造 `Request(url = "http://" + (Host头 ?? "localhost") + path, {method, headers, body})`；`handler(request)` 返回标准 `Response`；把 Response 序列化回 TCP（无 `content-length`/`transfer-encoding` 且有 body 时自动 `chunked`；无 `connection` 时补 `Connection: close`）。`llhttp` 解析器实例来自 `http_parser.wasm`，import 回调 `parsed_http_headers/parsed_http_body/completed_http_message/failed_http_parse`（同文件）。
- `http.fetch(url, init)`（`gw._http.fetch`）→ 只接受 `http:`；`tcp.connect({host, port})` → 序列化请求 → llhttp 解析响应 → 返回标准 `Response`（流式 body）。反向代理 `proxyToGuest` 复用它。
- 正因为 `@tcpip/http` 用 Host 头重构 `request.url`，`makeProxyHandler` 才能从 `new URL(request.url).host` 拿回原始域名（143-146）。

### 3.5 明文 HTTP 代理：`makeProxyHandler`（`fetch-network.js:141-190`）

**逐行流程**：
1. `reqUrl = new URL(request.url)`；`hostHeader = reqUrl.host`（`@tcpip/http` 由 `Host` 头拼出，可能含 `:port`）；`path = pathname + search`。
2. `url = buildUpstreamUrl(scheme, port, hostHeader, path)`（54-76）。
3. 每个请求一个 `AbortController`（149）；`init = {method, headers: new Headers(), redirect:"follow", signal: ac.signal}`。
4. 透传请求头，剔除 `host/content-length/connection/transfer-encoding`（154）；`init.headers.set` 失败忽略（浏览器禁止设置的头等）。
5. `POST/PUT/PATCH` 且有 body：`init.body = new Uint8Array(await request.arrayBuffer())`（157-165）。注释解释：Chrome/undici 对流式 body 要求 `duplex:"half"`，缓冲成字节跨环境零歧义；上传通常小数据，响应仍流式。（历史上 02a553a 曾改成流式 `duplex:"half"`，最终又回到缓冲实现。）
6. `fetchWithFallback(gw, url, init)`（167；88-109）：
   - 先 `gw.fetch(url, init)`；
   - 若抛 `AbortError` → 不重试，直接 `{error:"fetch aborted: …"}` → 502；
   - 否则若 `gw.corsProxy` 存在 → 重试 `gw.fetch(proxy + url, init)`；仍失败 → `{error:"fetch failed (direct + proxy): …"}` → 502 文本。
   - 典型触发：COEP `require-corp` 下上游没给 CORS/CORP 头，或网络错误。默认 CORS 代理 `https://cors-anywhere.mayx.eu.org/?`。
7. 上游响应头过滤：丢弃 `content-encoding`（浏览器 fetch 已自动解压）、`content-length`、`transfer-encoding`、`connection`（175-183）；其余全部 `append`。注意返回的是流式 `wrapBodyForAbort(resp.body, ac)`，由 `@tcpip/http` 以 chunked 写给 guest（busybox wget 支持）。
8. `wrapBodyForAbort`（113-132）：`body.getReader()`；`pull` 读一块 enqueue；读到 done 关闭；读错误/流被取消 → `ac.abort()`，释放上游下载。**客户端断开 → 取消上游 fetch**（139 注释）。

**`buildUpstreamUrl(scheme, port, hostHeader, path)`（54-76）** —— 终版 `37325d9` 重写，修复"Host 带端口被剥掉、用监听端口 80 补回导致 `curl http://example.com:8080/api` 被静默打到 `https://example.com/api`"的旧 bug：

| 输入 `(scheme, port, Host)` | 输出 | 说明 |
|---|---|---|
| `("https", 80, "example.com", "/a?b=1")` | `https://example.com/a?b=1` | Host 无端口 → `effPort=port=80`；scheme=https 且 effPort∈{80,443} → 省略后缀（避免 `https://host:80`）。`[实测]` |
| `("https", 80, "example.com:8080", "/api")` | `https://example.com:8080/api` | Host 带端口优先；https 且非 443 → 保留 `:8080`。`[实测]` |
| `("https", 80, "example.com:443", "/x")` | `https://example.com/x` | https 标准端口省略。`[实测]` |
| `("http", 80, "example.com", "/x")` | `http://example.com/x` | 仅当 `forceHttps:false`。`[实测]` |
| `("http", 80, "example.com:8080", "/x")` | `http://example.com:8080/x` | http 非 80 保留。`[实测]` |
| `("https", 80, "[::1]:8080", "/x")` | `https://[::1]:8080/x` | 正则 `^(.*):(\d+)$` 贪婪拆出 `[::1]` + 8080。`[实测]` |
| `("https", 80, "[::1]", "/x")` | `https://[::1]/x` | — `[实测]` |

> 可达性提醒：direct 模式下网关只监听 80/443（+20728），所以 guest 的 `wget http://example.com:8080/api` 会先因 TCP 8080 无 listener 被 RST，到不了 HTTP handler。Host 带端口的修复主要覆盖"请求从 80/443 进来但 Host 头自带非标准端口"（如显式 `--header="Host: example.com:8080"`，或 handler 被单测/复用）。旧注释里的 curl 例子在最终架构下实际会 RST——这是注释与拓扑的一个细微出入。

**HTTP 代理消息时序（guest 拉取 https 站点内容）**：

```mermaid
sequenceDiagram
    autonumber
    participant W as guest busybox wget
    participant SW as 页内交换机 ethernetNetwork
    participant GW as 网关端口回调
    participant L as lwIP (tapA+tapB)
    participant H as @tcpip/http :80
    participant P as makeProxyHandler
    participant B as 浏览器 fetch / 上游
    W->>SW: TCP SYN 10.0.2.15:40000 → 203.0.113.1:80 (dst MAC=网关)
    SW->>GW: 目的 MAC=网关/已学习 → 只投网关端口
    GW->>L: tapAWriter.write(frame)
    L-->>W: ARP who-has 10.0.2.15 → guest 回 ARP；SYN-ACK 源 203.0.113.1:80
    W->>L: HTTP GET /humans.txt Host: mabbs.github.io
    L->>H: 交付字节流（dst 203.0.113.1 由 tapB 认领）
    H->>P: Request{method,url:"http://mabbs.github.io/humans.txt",headers,body}
    P->>P: buildUpstreamUrl("https",80,"mabbs.github.io","/humans.txt")
    P->>B: fetch("https://mabbs.github.io/humans.txt",{signal,redirect:"follow"})
    B-->>P: Response 200（浏览器自动解压）
    P->>P: 丢弃 content-encoding/length/TE/connection；包 wrapBodyForAbort
    P-->>H: Response(stream)
    H-->>W: HTTP/1.1 200 ... Transfer-Encoding: chunked（@tcpip/http 序列化）
    Note over P,B: 若直连 fetch 抛错且配置了 corsProxy：重试 fetch(corsProxy + url)
```

**为什么"响应流式、请求体缓冲"**：请求体缓冲解决浏览器 fetch 的 `duplex` 兼容性；响应流式让 `@tcpip/http` 做 chunked 编码；`wrapBodyForAbort` 解决 guest 断开时上游下载不取消的问题。历史：`6a5a70f` 缓冲请求体；`02a553a` 改成流式 + 信号监听；`71916fd` revert；最终保留的是字节缓冲版（157-165 注释有"缓冲可接受；响应体仍保持流式"）。`efdcd4f` 把响应头策略从白名单 `keep` 改为黑名单 `drop`（保留大部分头）。

### 3.6 TLS 终结与"301 旋转门"：`serveTlsConn`（`fetch-network.js:511-602`）

**它不是反向代理 TLS 流量，而是把 HTTPS 降级为 HTTP 的"引导器"**：

1. 443 listener 收到连接 → `serveTlsConn(gw, conn)`：拿 `conn.readable`/`conn.writable` 的 reader/writer。
2. `forge.tls.createConnection({server:true, getCertificate:()=>gw.tlsCert, getPrivateKey:()=>gw.tlsKey, cipherSuites:[4 个], verifyClient:false, connected, tlsDataReady, dataReady, closed, error})`（559-588）。
3. `tlsDataReady`：把 forge 吐出的加密记录（Latin1 二进制串 → `decBin` → `Uint8Array`）写回 `conn.writable`（571-574）。
4. 读循环：`conn.readable` 的每块 → `encBin(value)`（Uint8Array → forge 二进制串）→ `tls.process(...)`（590-600）。**注意 544-545 注释**：`tls.prepare()` 需要原始字节串，传 Uint8Array 会抛错导致 301 发不出去。
5. `dataReady`：`decBin(c.data.getBytes())` 得到明文 HTTP 请求字节，`TextDecoder` 累积到 `reqBuf`；一旦 `reqBuf` 含 `\r\n\r\n` 就 `sendRedirect()`（575-580）。
6. `sendRedirect()`：`buildLocation()` 从请求行取 path（`parts[1]`），从头部找 `Host:`；拼 `http://${host || gw.gatewayIp}${path}`；然后：
   ```
   HTTP/1.1 301 Moved Permanently\r\n
   Location: http://<host><path>\r\n
   Content-Length: 0\r\n
   Connection: close\r\n
   \r\n
   ```
   `tls.prepare(head); tls.process(); tls.close();` 把 301 经 TLS 加密发回（546-557）。`responded=true` 后忽略后续明文。
7. `closed` → `writer.close()`；`error` → 关闭 writer（581-587）。读循环等到 conn 结束；`reader.releaseLock()`。

**证书**（`generateTlsCert`, 32-48）：`forge.pki.rsa.generateKeyPair({bits:2048})`（同步，启动时一次）；`createCertificate`；`serialNumber="01"`；`validity.notBefore=now`、`notAfter=now+20 年`；subject=issuer=`CN=fetch-gateway`；`cert.sign(privateKey, forge.md.sha256.create())`；返回 PEM 字符串。`[实测]` 生成 PEM 头 `-----BEGIN CERTIFICATE-----`（1,002 字符）与 `-----BEGIN RSA PRIVATE KEY-----`（1,702 字符）。

**密码学参数**：`cipherSuites` 四项（563-568），与 `forge.tls.CipherSuites` 实测导出的 4 项完全一致：
| 套件 | IANA 值 | 密钥交换/认证 | 批量加密 | MAC | PRF |
|---|---|---|---|---|---|
| `TLS_RSA_WITH_AES_256_CBC_SHA256` | 0x003D (61) | RSA | AES-256-CBC | HMAC-SHA256 | TLS1.2 P_SHA256 |
| `TLS_RSA_WITH_AES_128_CBC_SHA256` | 0x003C (60) | RSA | AES-128-CBC | HMAC-SHA256 | P_SHA256 |
| `TLS_RSA_WITH_AES_256_CBC_SHA` | 0x0035 (53) | RSA | AES-256-CBC | HMAC-SHA1 | 取决于版本 |
| `TLS_RSA_WITH_AES_128_CBC_SHA` | 0x002F (47) | RSA | AES-128-CBC | HMAC-SHA1 | 取决于版本 |

- forge 的 TLS 最高版本实测为 `{major:3, minor:3}` = **TLS 1.2**；没有 ECDHE、没有 AES-GCM、没有 TLS 1.3。vendored `forge.js` 基于 **node-forge 1.4.0** 并打了**真正的本地 TLS 1.2 补丁**（不是只加套件）：上游 1.4.0（乃至 1.4.5）的 `prf_sha256` 仍是 "FIXME" 桩，只支持 TLS 1.1/1.0 与两个 SHA1 套件；本地补丁实现 `prf_sha256`/P_SHA256、`tls_handshakeHash`（SHA-256）、`hmac_sha256`、`SupportedVersions` 中的 `TLS_1_2`、版本协商修复、`session.sha256` 累加器、Finished `verify_data`、`generateKeys` 的 PRF 选择等（TLS 补丁部分 14 hunks，+111/-18，净 +93；合计含构建死代码 17 hunks、+115/-22）。同时 `require_aesCipherSuites` 新增两个 SHA256 套件 0x003C/0x003D（`forge.js:14796-14830`，注释"busybox 1.38 主推"/"busybox 1.38 的 CIPHER_ID1"）；`fetch-network.js:563-568` 把这两个补丁套件排在前面，再列上游原有的 0x0035/0x002F 两个 SHA1 套件。这样才能与 guest 内 busybox wget 默认的 `0x003D` 协商并真正跑通 TLS 1.2。（与 runtime-analyst 交叉核对；细节见 `runtime.md` §8）
- **为什么自签可行**：busybox wget 不校验证书（da46f9c 注释："busybox wget 不验证证书，所以自签名即可用于 TLS 终结"）；真正的上游 TLS 由浏览器 `fetch()` 完成并校验证书。

**`forceHttps` 的完整闭环**（`index.html:402` + `fetch-network.js:725`；guest 两条入口）：
```mermaid
sequenceDiagram
    autonumber
    participant G as guest (wget)
    participant T as 443 forge TLS
    participant P as 80 明文代理
    participant B as 浏览器 fetch(真实 TLS)
    Note over G: 入口 A：wget https://host/path
    G->>T: TCP 203.0.113.1:443 + TLS ClientHello
    T-->>G: ServerHello/Cert(CN=fetch-gateway, RSA-2048 自签)/Finished
    G->>T: GET /path HTTP/1.1\r\nHost: host\r\n\r\n（TLS 加密）
    T-->>G: 301 Location: http://host/path（TLS 加密，close）
    G->>P: 跟随重定向：TCP 203.0.113.1:80，GET /path Host: host
    Note over G: 入口 B：wget http://host/path 直接到 P
    P->>P: buildUpstreamUrl("https",80,"host","/path") → https://host/path
    P->>B: fetch("https://host/path")
    B-->>P: 响应（浏览器做真实 TLS 校验）
    P-->>G: 200 chunked
```
- 也就是说：**入口协议（guest 的 http 或 https）与出口协议（浏览器 fetch 的 https）解耦**；guest 永远只看到 `http://` 明文（重定向后），浏览器永远只发 `https://`（`forceHttps:true` 时）。passive 抓包在 guest 侧只看得到明文 HTTP；真实机密性由浏览器到上游的 TLS 提供。
- 边界：如果 `forceHttps:false`，80 代理直接用 `http://` fetch 上游（明文到上游）；443 重定向逻辑仍存在。

### 3.7 DNS：合成 A、空 AAAA、其余走 DoH（`fetch-network.js:202-402`）

- **服务端**：`startDnsServer(gw, stack)`（374-402）：`stack.udp.open({host: gw.gatewayIp, port: gw.dnsPort})`；用 `c(socket.readable)` 把 ReadableStream 适配成 async iterable（`c/m`，357-371；`753e804` 修复 `socket.readable` 没有 `[Symbol.asyncIterator]` 的问题）；`for await (pkt of …)` 得 `{host, port, data}`；每条 `handleDnsQuery` 异步处理后 `safeWrite({host, port, data: resp})`。**写入用 Promise 链 `writeChain` 串行化**，防止并发 `writer.write` 触发 `TypeError: Stream locked/busy`（381-385）。`close()` 调 `socket.close()`。
- **解析辅助**：`getQuestionEndOffset(data)`（210-221）从偏移 12 走 QNAME 标签（长度字节；`0xc0` 指针按 2 字节处理；0 结束）→ 跳过 QTYPE/QCLASS 4 字节 → Question 结束偏移；`dnsQuestionType(data)`（224-228）取 `data[end-4..end-3]`（大端）；`extractQuestionSection(query)`（231-234）只截 `query[12..end]`，**抛弃 EDNS0/OPT 附加段**，避免构造应答时报文结构损坏。
- **应答构造**（288-338）：
  - `buildDnsHeader(query, an, rcode)`：12 字节；复制事务 ID `query[0..1]`；flags `0x8180 | (rcode & 0x0f)`（QR=1、Opcode=0、AA=0、TC=0、RD=1、RA=1、rcode）；QDCOUNT=1；ANCOUNT=`an`；NSCOUNT=0、ARCOUNT=0。
  - `buildSyntheticA`：ANCOUNT=1；question 原样；RR 16 字节：name 指针 `c0 0c`；TYPE A=1；CLASS IN=1；TTL=60（`0x0000003c`）；RDLENGTH=4；RDATA=`syntheticIp` 四字节。`[实测]` `example.com A` 查询 → `123481800001000100000000076578616d706c6503636f6d0000010001c00c000100010000003c0004cb007101`（ID=0x1234，A=203.0.113.1，TTL=60）。
  - `buildEmpty`：ANCOUNT=0；NOERROR 空应答（AAAA 用）。
  - `buildServfail`：rcode=2；ANCOUNT=0。`[实测]` 畸形 3 字节查询 → `010281820001000000000000`（rcode 2）。
- **`handleDnsQuery(gw, query)` 决策表**（341-354，`[实测]` 逐类验证）：

| qtype | direct 模式（默认） | VLESS 模式（`gw._vlessMode===true`） | 实测结果 |
|---|---|---|---|
| 1 = A | `buildSyntheticA` → `203.0.113.1`，TTL 60 | `dnsOverDoh` → DoH 真实 wire 响应 | direct：`…c00c000100010000003c0004cb007101`。VLESS 离线：`123481820001000000000000…`（SERVFAIL rcode 2）；VLESS 假 DoH 成功：原样返回 DoH wire。 |
| 28 = AAAA | `buildEmpty`（NOERROR 空） | **仍是 `buildEmpty`**（不转发 DoH） | `…076578616d706c6503636f6d00001c0001`（ANCOUNT=0）。guest 回退 A。 |
| `null`（报文畸形） | `buildServfail` | 同左 | 见上畸形 3 字节。 |
| 其他（CNAME=5 / MX=15 / TXT=16 / PTR=12 / NS=2 …） | `forwardDohOrServfail` | 同左 | 离线 MX：`123481820001000000000000076578616d706c6503636f6d00000f0001`（SERVFAIL）。 |
| **注释出入** | `dnsOverDoh` 头注释（279-282）说"所有类型(A/AAAA/CNAME…)统一转发给 DoH"，但 `handleDnsQuery` 的 AAAA 分支无条件 `buildEmpty`，VLESS 模式下 AAAA 仍不查 DoH。实际效果是强制 guest 回退 IPv4，对只配了 IPv4 的网关是合理的。 | | |

- **DoH 转发**（236-285）：`forwardViaDoh(gw, queryBytes)`：`url = \`${gw.dohWire}?dns=${bytesToBase64url(queryBytes)}\``；`bytesToBase64url` 用 `btoa` 后 `+→-`、`/→_`、去 `=`（237-244）；`AbortController` 8,000 ms 超时；`fetchWithFallback(gw, url, {headers:{accept:"application/dns-message"}, signal})`——所以 DoH 也享受 CORS 代理兜底；`resp.ok` 且取 `arrayBuffer` → `Uint8Array`，否则 `null`。`forwardDohOrServfail`：成功返回 wire；任何失败/空 → `buildServfail`。`dnsOverDoh` 只是 `forwardDohOrServfail` 的导出别名（283-285）。`[实测]` 假 fetch 记录到 URL `https://doh.example/dns-query?dns=EjQBAAABAAAAAAAAB2V4YW1wbGUDY29tAAABAAE`，accept 为 `application/dns-message`。
- **为什么 VLESS 模式要改 A**：`LwipNat` 要按 guest 包里的**真实目标 IP:port** 做 DNAT + 选隧道；若 DNS 仍答 203.0.113.1，guest 会把合成 IP 当真实目标发出去，隧道对端自然连不上（`fetch-network.js:344-347`；`vless-gateway.js:914-919`）。DNS 本身仍走浏览器 fetch 的 DoH，不经 VLESS，避免"VLESS 传 UDP 不可靠"（`vless-gateway.js:914-916` 注释）。
- guest 侧配置：`origin/initramfs:init` 写 `/etc/resolv.conf` 为 `nameserver 10.0.2.2`；`/etc/hosts` 只有 `127.0.0.1 localhost`。busybox wget 的 DNS 查询是 UDP 53 → 交换机 → 网关 MAC → tapA → lwIP UDP socket `10.0.2.2:53`。**没有 DHCP 服务**；guest 静态配 `10.0.2.15/24`、默认路由 `via 10.0.2.2`（`origin/initramfs:init`）；网关自动学习源 IP 只是给反向代理找目标用的。

### 3.8 `jsexec`：`execHandler` 与 `evalJS`（`fetch-network.js:78-86, 193-200, 726`）

```js
async function evalJS(src) {
  try {
    let r = (0, eval)(src);                      // 间接 eval → 全局作用域
    if (r && typeof r.then === "function") r = await r;  // 支持 fetch(...) 等异步
    return r === undefined || r === null ? "" : String(r);
  } catch (e) {
    return "Error: " + (e && e.message ? e.message : String(e));
  }
}
async function execHandler(request) {
  const src = await request.text();
  const result = await evalJS(src);
  return new Response(result, { status: 200, headers: { "content-type": "text/plain; charset=utf-8" } });
}
```

| 特性 | 行为 | 证据 |
|---|---|---|
| 传输 | `POST http://10.0.2.2:20728/`，body 任意文本（guest 用 `wget --post-file`） | `origin/initramfs:bin/jsexec`；`fetch-network.js:726` |
| 执行上下文 | `(0, eval)(src)` 间接调用 → **页面全局作用域**，不是 guest、不是 Worker、不是 iframe | 78-86 |
| 返回值 | 最后一个表达式的完成值；thenable 会 await；`null/undefined → ""`；其他 `String(r)` | 78-86 |
| 错误 | 捕获后返回 HTTP 200 + `"Error: <message>"`，不抛 5xx | 83-85, 196-199 |
| 输入来源 | guest 终端命令/脚本（也可被 guest 内任意有 HTTP 能力的程序调用） | `bin/jsexec`, `bin/open`, `bin/comment`, `bin/fetch_articles` |
| 监听范围 | `host: gw.gatewayIp` → 仅 `10.0.2.2`（不是 0.0.0.0）；guest 或 P2P 对端若发往 10.0.2.2:20728 也会到（但 P2P 桥只放行 ARP/DHCP 以外的单播给 peerMac；对端到 10.0.2.2 的包目的 MAC 是本机网关 MAC，不是 peer guest MAC，且源在 guest 的默认路由下…实际跨隧道的是广播；单播 jsexec 不会跨过去）。 | 726 |
| 安全边界 | **guest 可以完全控制宿主页面**：读写 DOM、用页面 origin 的 cookie/存储、用页面身份 fetch、调 `window.*`、再注册 SW、读 `window.__gateway` 等。这是设计目标（可信的自家 Linux VM），不是沙箱漏洞；但若把 guest 当不可信代码执行环境，则 jsexec 是明确的逃逸通道。 | 78-86；`index.html:205-245` 等 |
| 历史 | 最初（8bdc04a）就是手写 TCP 栈里的 "jsexec 服务" HTTP handler；`d6b537b` 把 `evalJS` 改为 async 以支持 Promise；`da46f9c` 后改为 lwIP 上的 `@tcpip/http` handler。`/dev/jsexec` 只是更早前身，未在本仓库历史中出现。 | `git show 8bdc04a:fetch-network.js`；`git show d6b537b` |

**jsexec 消息时序（mount_host 为例）**：
```mermaid
sequenceDiagram
    autonumber
    participant U as 用户在 guest 终端输入 mount_host
    participant S as guest /bin/mount_host (busybox sh)
    participant J as guest /bin/jsexec → wget
    participant E as 网关 execPort 20728 @tcpip/http
    participant V as evalJS (宿主页面全局)
    participant P as window.showDirectoryPicker / hostfs.attach
    U->>S: mount_host
    S->>J: echo 'window.mountHostFolder()' | jsexec
    J->>J: cat > $TMP; wget -q -O - --post-file=$TMP http://10.0.2.2:20728/
    J->>E: POST / (body = "window.mountHostFolder()\n")
    E->>V: (0,eval)(src) → Promise<"ok">
    V->>P: showDirectoryPicker({id:"wasm-linux-hostfs",mode:"readwrite",startIn:"documents"})
    P-->>V: FileSystemDirectoryHandle（用户选目录）或 AbortError
    V-->>E: "ok" / "已取消选择" / "打开文件夹失败：…"
    E-->>J: 200 text/plain "ok"
    J-->>S: stdout "ok"; RC=0
    S->>S: mkdir -p /mnt/host; mount -t virtiofs hostfs /mnt/host
    S-->>U: 已绑定本地文件夹 → /mnt/host
```
> `mount_host` 先 jsexec 再 `mount`；`umount_host` 相反：先 `umount /mnt/host`，成功后才 `window.unmountHostFolder()`。若 `umount` 失败（设备忙）直接 exit 1，不调用 detach。

### 3.9 反向代理的页面侧：`proxyToGuest`（`fetch-network.js:404-509`）

> SW 侧见 §7.2；这里只讲页面/gateway 内实现。

- **入口**：`index.html:300-331` 的 `navigator.serviceWorker` message 监听器收到 `{type:"guest-proxy", id, request:{method,path,headers,body,port}}` → `proxyToGuest(gateway, d.request)`。
- **逐跳头黑名单** `HOP_BY_HOP`（452-453）：`host, connection, content-length, transfer-encoding, keep-alive, proxy-connection, upgrade, proxy-authenticate, trailer`。
- 实现：
  1. `guestIp = gw.guestIp || "10.0.2.15"`；`port = req.port`；若 `!gw._stack?.tcp` 或 `!gw._http` 返回 `{error:"gateway stack not ready"}` / `"gateway http client not ready"`（456-459）。
  2. `method = (req.method || "GET").toUpperCase()`；`url = "http://" + guestIp + ":" + port + (req.path || "/")`（460-461）。
  3. 过滤请求头（黑名单剔除），**强制 `Connection: close`**，让 guest 响应完即关，便于判断 body 结束（463-469）。
  4. `init = {method, headers}`；若 `req.body?.length` 则 `init.body = req.body`（Uint8Array）（472-473）。
  5. `res = await withTimeout(gw._http.fetch(url, init), 10000, "guest … http request timed out (10s)")`（479-483）。注释解释：lwIP 对未监听端口会一直 SYN 重传，`createHttp` 内部 connect 无超时；这里保证最坏 10 秒返回错误而非永久挂起（477-478）。
  6. `body = await readBody(res, 2000)`（495；426-449）：`res.body.getReader()` 循环读；每收到非空块重置 2 秒 idle 定时器；定时器到就 `reader.cancel()`，循环以 done/取消结束；把块拼成一个 `Uint8Array`。注释：guest 的 keep-alive 连接不关闭时，until-close 的 body 会无限挂起；本地回环延迟极低，2 秒无新数据即判 body 结束（423-425, 489-492）。
  7. 响应头：再次过 `HOP_BY_HOP`，`res.headers.forEach` 收集 `[k,v]`；**追加 `Content-Length: body.length`**（501-506）。
  8. 返回 `{status, statusText, headers, body}`（508）；index 侧 `postToProxySw({type:"guest-proxy-resp", id, status, statusText, headers, body})`（323-330）。若抛错/`res.error` → `{id, error}` → SW 回 502。
- 也就是说反向代理与 direct 出网共用**同一个 lwIP 栈**：`gw._http.fetch` 里 `tcp.connect({host: guestIp, port})` 让 lwIP 以 `gatewayIp` 为源向 guest 发 SYN；交换机按 guest MAC 投给 guest NIC；guest 的 `httpd -h /var/www/html` 应答。**guest 内服务必须监听 0.0.0.0 或 10.0.2.15，不能只绑 127.0.0.1**（404-411 注释）。
- 顶层链接 `Terminal Status` → `http/80/`（`index.html:150`）→ SW 拦截 → 反向代理到 guest 的 httpd 根路径；guest `/var/www/html/index.html` 是"系统状态监控"页面，`cgi-bin/status.cgi` 输出 JSON（`origin/initramfs:var/www/html/*`）。这就是反向代理的活演示。

### 3.10 生命周期与 `close()` 的遗留缺陷

`gw.close()`（755-768）：`closed=true`；`proxyServer.close()`；`execServer.close()`；`gw._dnsServer.close()`；`stopTlsAccept()`；`port.close()`；`tapAWriter.releaseLock()`；`stack.interfaces.remove(tapA)`、`remove(tapB)`。

- **静态发现（未修复）**：`stopTlsAccept` 在 `fetch-network.js` 里**从未定义**（`grep -n 'stopTlsAccept'` 仅 763 一处；`tlsListener` 是 729 行的局部 `let`，close 作用域外不可见）。`try { stopTlsAccept(); } catch {}` 会吞掉 `ReferenceError`，所以 443 的 accept loop 与 listener 实际不会被 `close()` 停掉。注释 759-762 声称已修 `dnsServer` 变量名导致清理被跳过的问题；`dnsServer → gw._dnsServer` 确实修了，但 `stopTlsAccept` 是同一类问题的残留。
- `let tlsListener` 之后未再使用；`_stopProxy` 在终版已删除；`_stopDns` 定义但无调用者（734-736）；`_startDns` 幂等（745-749）。
- `_vlessIntercept` 的 `await` 在端口回调里：因为 `network.addPort` 的 `send` 会 `await Promise.all(receive)`，交换机会等 `handleFrame` 返回；`handleFrame` 本身同步（except `_ensureListener` 异步后再 inject），对吞吐影响小。
- 注释 752-754 提醒：`fetchInternetGateway` 必须返回完整 `gw`，不能只返回 `{close}`，否则 `proxyToGuest` 丢 `_stack`。这是历史 bug 的教训。

---

## 4. `vless-gateway.js` 深挖：把出网方式换成 VLESS+WSS 的普通 NAT 网关

### 4.1 定位：三件事、两层结构

文件头说明（`vless-gateway.js:1-13`）与两个区块：
1. **VLESS 协议层**：`VlessTunnel` / `TunnelManager`（WSS + VLESS 头/UDP 封装/响应头剥离），可单测、不依赖 lwIP；`core` 聚合纯函数（179-341）。
2. **装配层**：`LwipNat`（用 lwIP 真协议栈 + DNAT/splice 实现 NAT，554-890）+ `switchToVless` / `switchBackToDirect`（893-972）。
3. 帧改写工具 `parseFrame` / `rewriteFrame` / 校验和（348-548），线格式解析来自 `vendor/tcpip-wire.js`（7）。

**已由源码确认的"没有"**：无 XOR、无 Shadowsocks/AEAD、无自定义加密、无 VLESS mux 实现、无 STUN/TURN/第三方信令、无 SOCKS 客户端；`grep -ni 'xor\|encrypt\|cipher\|aes\|shadow\|chacha' vless-gateway.js` 零命中。TLS 只存在于别处（§3.6 的 forge 本地 443；WebSocket `wss://` 由浏览器实现）。

### 4.2 VLESS 线协议（纯函数层，`vless-gateway.js:179-341`）

#### 4.2.1 UUID 校验与字节化（187-199）
- `UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[4][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i`：**只接受 RFC 4122 version 4、variant 8/9/a/b** 的标准 UUID。`[实测]` `123e4567-e89b-42d3-a456-426614174000` → true；把第三段改 `12d3`（version 1）→ false。
- `uuidToBytes`：去连字符 → 32 hex → 16 字节大端顺序。`[实测]` 上例 → `123e4567e89b42d3a456426614174000`。

#### 4.2.2 地址编码 `encodeAddress(host, port)`（202-218）+ `ipv6ToBytes`（220-239）
| 地址类型 | 判定 | 线上编码 | 实测示例 |
|---|---|---|---|
| IPv4 | `/^\d{1,3}(\.\d{1,3}){3}$/` | `ATYP=1` + 4 字节 | `203.0.113.1` → `01 cb007101` |
| 域名 | 非 IPv4 且不含 `:` | `ATYP=2` + `[len(1)][UTF-8 bytes]` | `example.com` → `02 0b 6578616d706c652e636f6d` |
| IPv6 | 含 `:` | `ATYP=3` + 16 字节（`::` 展开、每组补足 4 hex） | `2001:db8::1` → `03 20010db8…0001` |

#### 4.2.3 请求头 `buildVlessHeader(host, port, uuidBytes, command=0x01)`（241-264）
字段顺序（XTLS VLESS 规范；注释 243-249）：
```
[0]      0x00           Protocol Version
[1..16]  UUID           16 字节
[17]     0x00           Addons Length M = 0（无附加信息）
[18]     Command        0x01=TCP / 0x02=UDP
[19..20] Port           目标端口，大端 2 字节
[21]     Address Type   1=IPv4 / 2=域名 / 3=IPv6
[22..]   Address        变长
[之后]   Request Data   上层负载（VLESS 头只在首条 WS 消息里出现）
```
`[实测]`（`uuid=123e4567-e89b-42d3-a456-426614174000`）：
| 调用 | 结果 hex | 长度 |
|---|---|---|
| `buildVlessHeader("203.0.113.1",443,ub,0x01)` | `00 123e4567e89b42d3a456426614174000 00 01 01bb 01 cb007101` → `00123e4567e89b42d3a456426614174000000101bb01cb007101` | 26 |
| `buildVlessHeader("example.com",8443,ub,0x01)` | `00 …uuid… 00 01 20fb 02 0b 6578616d706c652e636f6d` → `00123e4567e89b42d3a456426614174000000120fb020b6578616d706c652e636f6d` | 34 |
| `buildVlessHeader("2001:db8::1",53,ub,0x02)` | `00 …uuid… 00 02 0035 03 20010db8000000000000000000000001` → `00123e4567e89b42d3a456426614174000000200350320010db8000000000000000000000001` | 38 |

> 实际 NAT 路径里 `host` 始终来自 guest IPv4 包的目标地址（`target.ip`），所以总是 `ATYP=1`；域名/IPv6 编码是协议库能力，当前 LwipNat 不触发。`VlessTunnel` 的 `host/port/command` 是**目标**；`address` 是 WSS 入口 URL，二者分离。

#### 4.2.4 UDP 封装（266-313）
每条 UDP 数据报：`[ATYP(1)][Addr][Port(2 BE)][Length(2 BE)][Payload]`。`wrapUdpPacket(host,port,payload)`；`parseUdpPacket(buf)` 返回 `{host, port, payload: subarray, consumed}`（不检查 `consumed===buf.length`，允许尾随）。`[实测]` `wrapUdpPacket("1.1.1.1",53,[aa bb cc])` → `01 01010101 0035 0003 aabbcc`，`parseUdpPacket` → `{host:"1.1.1.1",port:53,payload:"aabbcc",consumed:12}`。

#### 4.2.5 响应头剥离 `stripVlessRespHeader(buf)`（315-325）
- 服务端回包首条消息以 `[version=0x00][optLen]` 开头；`skip = 2 + optLen`；`buf.length >= skip` → 返回 `buf.subarray(skip)`；不足以放下头 → `EMPTY`；首字节不是 0 → 原样返回（容错）。
- `[实测]` `[00,00,41,42]` → `4142`；`[41,42]` → `4142`；`[00,00]` → 空。
- **只在首条 WS 消息剥离一次**（`gotRespHeader`），旧实现每条都剥会把首字节 0x00 的二进制载荷（SSH-2 包长、MySQL 长度≥256 报文）误删——`VlessTunnel._open` 86-100 的长注释记录了这个 bug 与修法；首条若只有 2 字节头，标记 `gotRespHeader=true` 后直接 return（不是 EOF）；之后的 0 长度数据单元才是 EOF。

### 4.3 `VlessTunnel`：一条 guest 连接 = 一条 WSS（`vless-gateway.js:33-151`）

构造参数 `{address, uuidBytes, host, port, command, makeWs, onDown, reconnectBaseDelay}`（36）；`header = buildVlessHeader(host, port, uuidBytes, command)`（51）。

| 状态/字段 | 含义 |
|---|---|
| `ws`、`opened`、`settled`（`_open` 局部） | 当前 WebSocket；是否 `onopen`；`settled` 区分「建连失败」与「建连后中断」。 |
| `dead` / `closed` | 异常放弃（需清理 guest 连接）/ 主动关闭（正常结束，不再触发 onDown）。 |
| `sentHeader` / `queue` | 首包前把 `[header, data...]` 排队；`_flush` 在 `onopen` 后逐条 `ws.send`。 |
| `gotRespHeader` / `onData` / `onClose` / `onDown` | 首条响应头只剥一次；数据回调；下行/异常回调。 |
| `_retry`、`reconnectBaseDelay=500` | 建连失败重试计数与退避基数。 |

**建连与重连（65-119）**：
- `_open()`：`makeWs(address)`（默认 `new WebSocket(addr)`，`binaryType="arraybuffer"`）。
- `onopen`：`settled=true; opened=true; _retry=0; _flush()`。
- `onmessage`（80-107）：`ArrayBuffer → Uint8Array`；字符串 → `TextEncoder` 编码；其他 `new Uint8Array(buf)`。首条：`u8 = stripVlessRespHeader(buf)`，标记 `gotRespHeader=true`；若 `u8.length===0` → 记录日志并 return（响应头空包不是 EOF）。之后：`u8 = buf`。`!onData` → 丢弃。有数据 → `onData(u8)`；空 → `onData(EMPTY)`（服务器侧 EOF）。
- `onclose/onerror`：`!settled` → `_scheduleReopen()`；`settled` → `_handleDown()`。
- `_scheduleReopen()`（113-119）：`_retry++`；`>6` → `_handleDown()`；否则 `delay = min(reconnectBaseDelay * 2^(retry-1), 8000)` → 500、1000、2000、4000、8000、8000 ms 后 `_open()`。即**最多 6 次重试**。
- `_handleDown()`（121-126）：`dead=true`；`onDown(this)`；`onClose(this)`。
- `send(data)`（138-143）：`dead/closed` 直接丢；首包 queue header；queue data；`opened` 则 `_flush()`。`_flush` 里 `ws.send` 抛错 → `_handleDown()`。
- `close()`（146-150）：`closed=true`；`ws.close()`；`ws=null`。

> 注释说明（18-31）：作者实测 `proxy.mayx.eu.org` 的 VLESS+WS 是"一条 WS 承载一个 VLESS 流"，所以映射为「一条 guest TCP/UDP 连接 ↔ 一条 WSS」；若服务端开 mux 才能单 WS 多流，当前未实现。重连只针对 WS 建连失败；**建连后 WS 断了不会重连**——NAT 无法无损恢复已断 TCP，只能 `onDown` 通知网关关掉 guest 连接，让 guest 自己重连。

**典型时序（TCP）**：
```mermaid
sequenceDiagram
    autonumber
    participant G as guest TCP 应用
    participant N as LwipNat (网关 lwIP)
    participant T as VlessTunnel (WSS)
    participant S as VLESS+WSS 服务端 → 真实目标
    G->>N: SYN dst=203.0.113.1:443（被 DNAT 成 10.0.2.2:natPort，lwIP 接受）
    N->>N: _acceptLoop → _serveTcp(conn, target) → makeTunnel(ip,443,0x01)
    T->>S: new WebSocket(wssUrl)（TLS 由浏览器）
    Note over T: 首包前队列：[VLESS header(26B), 第一条 payload…]
    S-->>T: WS open
    T->>S: 二进制消息 #1 = VLESS 请求头（version/uuid/addons/cmd/port/atyp/addr）
    G->>N: 后续 ACK/数据 → conn.readable → tunnel.send(chunk) → ws.send(chunk)
    T->>S: 数据单元（每条一个 WS 二进制消息；0 长度 = EOF）
    S-->>T: 响应头（首条：[0x00, 0x00]）→ strip → EMPTY → 仅标记 gotRespHeader
    S-->>T: 后续数据消息 → onData(u8) → conn.writable.write(u8)
    N-->>G: lwIP 可靠字节流 → TCP 段（回程经 untranslate 还原源 IP:端口）
    G->>N: 关闭写端 → conn.readable done → tunnel.send(EMPTY) 通知服务端 EOF
    S-->>T: 0 长度数据单元 → onData(EMPTY) → writer.close() → lwIP 发 FIN 给 guest
    Note over T: WS 建连失败：500ms→1s→2s→4s→8s→8s 最多 6 次重试；建连后断：_handleDown → onDown/onClose → doClose（关 tunnel 与 lwIP conn）
```

### 4.4 `TunnelManager`（156-177）

- 持有 `address/uuidBytes/makeWs/tunnels:Set/onTunnelDown`。
- `createTunnel(host,port,command)`：new `VlessTunnel`，`onDown: tun => { tunnels.delete(tun); if (onTunnelDown) onTunnelDown(tun); }`；加入 Set；返回。
- `stop()`：遍历 `close()` 并 `clear()`。
- 备注：`LwipNat._serveTcp` 随后会执行 `tunnel.onDown = () => doClose(); tunnel.onClose = () => doClose();`（735-736），**覆盖**了 manager 传入的 `onDown`，因此 `tunnels.delete` 与 `onTunnelDown` 实际不会被调用（Set 里会暂留已结束的 tunnel 直到 `stop()`）；`onTunnelDown` 也从未被赋值。功能不受影响（清理由 `doClose` 完成），属清理钩子失效。

### 4.5 `LwipNat`：lwIP 真栈上的 DNAT + splice（`vless-gateway.js:554-890`）

#### 4.5.1 设计：不再手写 TCP，而是"骗 lwIP 终结连接"

`LwipNat` 复用网关已有的 lwIP 栈（`gw._stack`）：
- **DNAT**：guest 发往外部 `dstIp:dstPort` 的帧，进入网关端口回调 → `handleFrame(frame)` → 改写成 `dstIp=10.0.2.2, dstPort=natPort` 并注入 lwIP（`tapAWriter`）。lwIP 因为目标是本机 `10.0.2.2:natPort` 而正常走 TCP state machine / UDP 输入，并已为 `natPort` 准备了 `listen`/`open`。
- **Splice**：lwIP 侧接受/收到的连接由 `_serveTcp`/`_udpOut` 对接到 VLESS 隧道，双向搬字节/数据报。
- **反向 DNAT**：lwIP 发出的帧源地址是 `10.0.2.2:natPort`；`sendOut` 在交给交换机前调用 `gw._natUntranslate = frame => nat.untranslate(frame)`，把源 IP:port 改回 guest 以为的真实目标。否则 guest 看到源地址是网关会直接 RST（`fetch-network.js:692-695` 注释）。
- 好处：TCP 握手、窗口、重传、选项、校验和全部由 lwIP 负责；`LwipNat` 只做包分类、端口映射、帧改写与字节流拼接。

#### 4.5.2 入口 `handleFrame(frame)` 决策表（626-646）

| 条件 | 返回 | 去向 |
|---|---|---|
| `parseFrame(frame)` 失败 / 非 IPv4（ARP、未知 ethertype、短帧） | `false` | 交还网关端口回调 → `tapAWriter.write` → lwIP 正常处理（ARP 由 lwIP 应答）。 |
| `p.srcMac === gatewayMac` | `false` | lwIP 自己发出的帧不能再被 DNAT（防二次改写/死循环）。 |
| `dstIp === gatewayIp`（10.0.2.2） | `false` | 访问网关自身：DNS/exec/直接访问网关 80/443 均不拦截。 |
| `dstIp === 0.0.0.0` 或 `255.255.255.255` | `false` | 交给 lwIP。 |
| 目的首字节 224–239（组播） | `false` | 交给 lwIP。 |
| TCP（proto 6） | `_handleTcp` → `true`（已接管） | DNAT + lwIP listener + VLESS TCP。 |
| UDP（proto 17） | `_handleUdp` → `true` | DNAT + lwIP UDP socket + VLESS UDP。 |
| 其他协议（ICMP 等） | `false` | 交还 lwIP（lwIP 可能丢弃/处理）。 |

`parseFrame(frame)`（396-461）：要求 `frame.byteLength >= 34`；读 ethertype/dstMac/srcMac（小写 hex 字符串）；ARP 或非 IPv4 → `{ethertype, dstMac, srcMac, ip:null}`；IPv4 版本须 4；`ihl=(frame[14]&0xf)*4`；`totalLen=(frame[16]<<8)|frame[17]`；`totalLen<20 || 14+totalLen > frame.byteLength` → null；**按 IP 总长裁掉以太网最小帧填充**（`ipOnly=frame.subarray(14,14+totalLen)`）；`parseIPv4Packet(ipOnly)`（`vendor/tcpip-wire.js:331`）；协议映射 `tcp→6, udp→17`；`l4=ipOnly.subarray(ihl)`；构造伪首部 `serializeIPv4PseudoHeader({sourceIP,destinationIP,protocol,length:l4.length})`（`tcpip-wire.js:539`）；分别 `parseTcpSegment(l4,pseudoHeader)` / `parseUdpDatagram(l4,pseudoHeader)` 取源/目的端口（同时验证校验和，错误则 null → 丢弃）；返回 `{ethertype,dstMac,srcMac,ip:{ihl,proto,srcIp,dstIp,totalLen,srcPort,dstPort,l4,ipOnly}}`。

#### 4.5.3 端口池与映射（579-620）

| 结构 | 键 → 值 | 说明 |
|---|---|---|
| `targetPorts` | `"dstIp:dstPort"`（TCP）或 `"u:dstIp:dstPort"`（UDP）→ `natPort` | 分配到第一个可用端口后缓存；**同一目标的所有连接复用同一 natPort**（TCP 由 lwIP 四元组区分连接；UDP 靠 flow key 区分 guest 源）。 |
| `portTargets` | `natPort` → `{ip: "dstIp" 或 "u:dstIp", port: dstPort}` | 反向 DNAT 与 splice 用；UDP 的 `u:` 前缀用于与 TCP 同目标区分（`untranslate` 867 会剥掉 `u:`）。 |
| `listenerPs` | `natPort` → `Promise<listener>` | `_ensureListener` 缓存；防止 SYN 重传重复 listen；listener 只建一次。 |
| `udpSockets` | `natPort` → `Promise<{socket, writer, natPort}>` | 每 natPort 一个 lwIP UDP socket。 |
| `udpFlows` | `"natPort\|guestIp:guestPort"` → `{natPort,guestIp,guestPort,dstIp,dstPort,tunnel}` | 每个 (guest 源, 目标) 一条 VLESS UDP 隧道；防止回程串流。 |
| `splices` | `Set<{conn, close}>` | 活跃 TCP splice，`stop()` 统一关。 |
| `_portCursor` | 从 `PORT_MIN=20000` 开始逐个递增，`_allocPort` 环绕 20000–60000（40,001 个）找空位 | 耗尽返回 null（`_handleTcp/_handleUdp` 返回 false → 交还 lwIP → 目标非本机被丢）。 |

> 注释（353-354）：真正天花板是 lwIP 的 TCP PCB 上限 256（`MEMP_NUM_TCP_PCB`），不是端口池。

#### 4.5.4 TCP：DNAT → lwIP listener → accept → splice（651-761）

1. `_handleTcp(p, frame)`（651-667）：`natPort=_portFor(ip.dstIp, ip.dstPort)`；`rewritten=rewriteFrame(frame,{dstIp:gatewayIp,dstPort:natPort})`；`injectNow=()=>this.inject(rewritten)`；`lp=_ensureListener(natPort)`；`lp.then(injectNow,injectNow)`——**必须等 listener 真正 listen 后再注入首个 SYN**，否则 lwIP 无 listener 直接回 RST（659-660 注释）；返回 true。
2. `_ensureListener(natPort)`（669-689）：`stack.tcp.listen({host: gatewayIp, port: natPort})`；成功后 `_acceptLoop(listener,natPort)`；失败（常见 PCB 耗尽）清理映射（删 `targetPorts`/`portTargets`/`listenerPs`）并返回 null。
3. `_acceptLoop`（691-702）：`for await (const conn of listener)`；`stopped` 时立刻 `conn.close()`；查 `target`；`_serveTcp(conn,target)`（不 await）。
4. `_serveTcp(conn,target)`（705-761）：
   - `rec={conn, close}` 入 `splices`；`tunnel = makeTunnel(target.ip, target.port, 0x01)`。
   - **下行**（VLESS → lwIP）：`writer=conn.writable.getWriter()`；`tunnel.onData = data => { if empty: writer.close(); else writer.write(data).catch(doClose) }`（725-734）。空数据单元 = 服务端 EOF → 关闭 lwIP 写端 → lwIP 发 FIN 给 guest。
   - `tunnel.onDown = () => doClose(); tunnel.onClose = () => doClose();`（覆盖 manager 的 onDown，见 §4.4）。
   - **上行**（lwIP → VLESS）：读 `conn.readable.getReader()`；循环 `tunnel.send(value)`；`done` 后若未关闭 `tunnel.send(EMPTY)` 通知服务端 EOF（739-752）；`finally` 里 `reader.releaseLock()` 并 `setTimeout(doClose, 8000)`——给服务端 8 秒宽限把剩余数据发完（755-759）。
   - `close()`：幂等；关 tunnel（`tunnel.close()`，不触发 onDown）与 `conn.close()`，从 `splices` 删除（713-720）。

**帧改写实测示例**（探针 5：guest 构造 SYN → 实际调用 `rewriteFrame` 做 DNAT → 注入真实 lwIP（`stack.tcp.listen({host:"10.0.2.2",port:20000})`，与 `_ensureListener` 相同）→ 捕获真实 SYN-ACK → 实际调用 `rewriteFrame` 做 untranslate；网关 MAC 沿用旧固定值 `ca:fe:ba:be:07:28` 便于对照，现行 index 为随机 `02:xx`；`[实测]`）：

| 阶段 | 帧（hex） | 解析结果 |
|---|---|---|
| guest 发出 SYN（Eth dst=网关，src=guest `de:ad:be:ef:00:15`） | `cafebabe0728 deadbeef0015 0800 45000028 0001 4000 40 06 f2be 0a00020f cb007101 9c40 0050 00000001 00000000 5002 ffff cb40 0000` | IP `10.0.2.15:40000 → 203.0.113.1:80`，TCP SYN，IP 头校验 `f2be`、TCP 校验 `cb40` |
| `rewriteFrame(frame,{dstIp:"10.0.2.2",dstPort:20000})` 后 | `cafebabe0728 deadbeef0015 0800 45000028 0001 4000 40 06 22bf 0a00020f 0a000202 9c40 4e20 00000001 00000000 5002 ffff ad70 0000` | IP `10.0.2.15:40000 → 10.0.2.2:20000`；IP 校验变 `22bf`、TCP 校验变 `ad70`；MAC 与未改字段（端口/序号/窗口等）保留；此 SYN 无 TCP options（lwIP 回包的 MSS 选项在下一行被 `untranslate` 原样保留） |
| lwIP 在 `listen({host:"10.0.2.2",port:20000})` 下真实回复的 SYN-ACK（探针 5 从 tapA 捕获） | `deadbeef0015 cafebabe0728 0800 4500002c 0000 0000 ff 06 a3bb 0a000202 0a00020f 4e20 9c40 0000196e 00000002 6012 16d0 6565 0000 020405b4` | IP `10.0.2.2:20000 → 10.0.2.15:40000`；flags 0x12；TCP 头长 24B（data offset `60`），带 MSS 选项 `02 04 05 b4` = 1460；IP 校验 `a3bb`、TCP 校验 `6565`；IP ID=0、TTL=255 |
| `rewriteFrame(synack,{srcIp:"203.0.113.1",srcPort:80})`（即 `untranslate`；探针 5 实际调用） | `deadbeef0015 cafebabe0728 0800 4500002c 0000 0000 ff 06 73bb cb007101 0a00020f 0050 9c40 0000196e 00000002 6012 16d0 8335 0000 020405b4` | IP `203.0.113.1:80 → 10.0.2.15:40000`；IP 校验 `a3bb→73bb`、TCP 校验 `6565→8335`；MSS 选项原样保留；与"lwIP 把通配 80 listener 直接建在 203.0.113.1 上"时真实发出的帧（探针 4）**逐字节相同** |

`rewriteFrame(frame, opts)`（490-548）实现要点：
- 只拷贝 `frame.subarray(0, 14+ip.totalLen)`（丢弃以太网 padding）；**原地改字段而非重新序列化**：IP 头 `src/dst` 写入偏移 14+12 / 14+16；零化 IP checksum（14+10..11）后对整段 IP 头做 `finalize16(sum16(...))`；`srcIp = opts.srcIp || ip.srcIp`、`dstIp = opts.dstIp || ip.dstIp`（未指定字段保持原值）。
- TCP：改 src/dst 端口（`opts.srcPort`/`opts.dstPort`，未指定保持）；校验和清零后计算 **伪首部(12B: 新 srcIP + 新 dstIP + 0 + 6 + tcpLen)** + 整段 TCP（含 options/payload）的 16 位反码和并写回。**即使原校验和为 0 也重算**（TCP 校验必填）。
- UDP：改端口；读原校验和；若原值为 0（发送方未算，IPv4 合法）则保持 0；否则用伪首部重算，结果为 0 时写 `0xffff`（反码和 0 的约定，542-543）。
- 为什么必须原地改：注释 467-474——重新序列化会丢 TCP options（MSS、窗口缩放、时间戳、SACK），guest Linux 很依赖；丢了会掉回 536 字节 MSS、窗口上不去。而且 lwIP 配了 `CHECKSUM_CHECK_TCP=1`，checksum 不对直接丢包。
- `sum16/fold16/finalize16`（363-377）：16 位反码和；奇数尾字节当高字节。

#### 4.5.5 UDP：每目标一个 natPort + 每 (guest 源, 目标) 一条 VLESS UDP 隧道（766-851）

1. `_handleUdp(p, frame)`（766-779）：`natPort=_portFor("u:"+ip.dstIp, ip.dstPort)`；`rewriteFrame(frame,{dstIp:gatewayIp,dstPort:natPort})`；`_ensureUdpSocket(natPort)` 就绪后 `inject(rewritten)`；返回 true。
2. `_ensureUdpSocket(natPort)`（781-803）：`stack.udp.open({host: gatewayIp, port: natPort})` → `writer=socket.writable.getWriter()`；`udpSockets.set(natPort,{socket,writer,natPort})`；启动 `_udpReceiveLoop`；失败清理映射。
3. `_udpReceiveLoop`（805-818）：`for await (pkt of socket.readable)`；`{host,port,data}` 是 guest 源地址/端口 + 数据；`target=portTargets.get(natPort)`；`dstIp` 去 `u:` 前缀；`_udpOut(dstIp,target.port,pkt,writer,natPort)`。
4. `_udpOut`（820-851）：`flowKey=natPort+"|"+pkt.host+":"+pkt.port`；无 flow 则建：`{natPort, guestIp:pkt.host, guestPort:pkt.port, dstIp, dstPort, tunnel: makeTunnel(dstIp,dstPort,0x02)}`；设置 `tunnel.onData = data => { parsed=parseUdpPacket(data); if (!parsed) return; writer.write({host:flow.guestIp, port:flow.guestPort, data:parsed.payload}) }`；`onDown` 删除 flow；存入 `udpFlows`。每个数据报 `flow.tunnel.send(wrapUdpPacket(dstIp,dstPort,pkt.data))`（**必须按 VLESS UDP 格式，不能发裸 payload**，848-850 注释）。回程：lwIP UDP socket 收到对端数据报，从 `gatewayIp:natPort` 发出 → `untranslate` 还原成 `dstIp:dstPort` → guest 看到真实目标回包。
- 注意 VLESS UDP 头里的地址是**每一帧都带**（wrap 每包调用），与 TCP 只在首包带头不同；回程 `parseUdpPacket` 解析服务端带的地址头，但回写 guest 时用 flow 记录的 `guestIp/guestPort`，不信返回包里可能被改的地址。
- DNS 到 `10.0.2.2:53` 不进 LwipNat（dstIp==gatewayIp → false），仍由网关 DNS 服务（VLESS 模式下 A 走 DoH）处理；发往任意外部 UDP（如 NTP 123、QUIC 443）才会走 VLESS UDP。

#### 4.5.6 `untranslate(frame)`（858-869）
`parseFrame`；非 IP → null；`ip.srcIp !== gatewayIp` → null；`t=portTargets.get(ip.srcPort)`，无 → null；`realIp = t.ip.startsWith("u:") ? t.ip.slice(2) : t.ip`；`rewriteFrame(frame,{srcIp:realIp, srcPort:t.port})`。只改"源是网关且源端口是 NAT 端口"的帧；对网关自身其他服务（如 20728 的响应源端口 20728 不在映射）返回 null 不改。

#### 4.5.7 `stop()`（872-889）与复用
`stopped=true`；关 `splices` 里所有 conn；关 `udpFlows` 里所有 tunnel；关 `udpSockets` 中已就绪的 socket；`udpSockets.clear()`。**listener 无法注销**（lwIP 的 X2 API 没有 close）→ 只能靠 `_acceptLoop` 里的 `this.stopped` 检查把后续连接立刻关闭。`targetPorts/portTargets/listenerPs` 保留，供下次 `switchToVless` 复用（`nat.stop(); nat.stopped=false; nat.makeTunnel=新manager`，928-933），避免重复 listen 争抢连接。

### 4.6 `switchToVless` / `switchBackToDirect`：模式切换（893-972）

```mermaid
stateDiagram-v2
    [*] --> Direct: 页面启动 fetchInternetGateway() 完成
    Direct: Direct fetch 模式\n_vlessMode=false\n_vlessIntercept=null
    Direct --> Vless: switchToVless(wssUrl, uuid)\n校验 UUID/网关/_stack/_injectToLwip\ngw._vlessMode=true\n新建 TunnelManager（并停旧 manager）\n复用或新建 LwipNat\n挂 _vlessIntercept/_natUntranslate
    Vless --> Vless: 再次 switchToVless(新 URL/UUID)\n停旧 manager 与 nat.stop()\n复用同一 LwipNat 的 lwIP listener\n换新 TunnelManager
    Vless --> Direct: switchBackToDirect()\n停 manager、currentNat.stop()\n摘 _vlessIntercept/_natUntranslate\n_vlessMode=false; gw._startDns()\n返回 "已退出 VLESS 模式。"
```

| 步骤 | `switchToVless(address, uuid)`（905-956） | `switchBackToDirect()`（959-972） |
|---|---|---|
| 取网关 | `getGateway()`：`window.__gateway` → `globalThis.__gateway` → null；无则抛"网关尚未初始化（未找到 window.__gateway）" | 同左 |
| 校验 | `core.isValidUuid(uuid)`，不合法抛 `"UUID 格式不合法: " + uuid`（只接受 v4 UUID）；`uuidToBytes` | 无 |
| 清理旧隧道 | 若有 `gw._vlessTunnelManager` → `stop()`，置 null | 同左 |
| 关键状态 | `gw._vlessMode=true`（让 A 查询走 DoH） | `gw._vlessMode=false`（A 恢复合成 IP）；`gw._startDns()`（幂等；DNS 实际一直没关） |
| 前置条件 | `gw._stack` 必须存在否则抛"网关缺少 lwIP 栈引用"；`gw._injectToLwip` 否则抛"缺少 lwIP 注入接口"；`gw.gatewayMac` 等用于 LwipNat | 无 |
| TunnelManager | `new TunnelManager({address, uuidBytes})`（`makeWs` 未传 → 默认 `WebSocket`） | `stop()` 关闭全部 WS |
| LwipNat | `let nat=gw._vlessNat`；存在：`nat.stop(); nat.stopped=false; nat.makeTunnel=(host,port,command)=>manager.createTunnel(...)`；不存在：`new LwipNat({gatewayIp, gatewayMac, stack, inject: frame=>gw._injectToLwip(frame), makeTunnel, wrapUdp, parseUdp, debug: !!globalThis.__VLESS_DEBUG})` | 若 `currentNat` 存在 → `currentNat.stop()`；保留实例与 listener（下次复用） |
| 挂载点 | `gw._vlessTunnelManager=manager; gw._vlessNat=nat; gw._vlessIntercept=frame=>nat.handleFrame(frame); gw._natUntranslate=frame=>nat.untranslate(frame); currentNat=nat; return nat` | `gw._vlessIntercept=null; gw._natUntranslate=null; gw._startDns(); return "已退出 VLESS 模式。"` |
| 返回值/guest 体验 | 返回 `LwipNat` 对象 → 经 jsexec 的 `String(r)` 会打印 `[object Object]`；建议 guest 调用时追加 `; 'ok'`（如 `echo "switchToVless('wss://…','<uuid>'); 'ok'" \| jsexec`）。 | 返回中文提示字符串。 |

**切换语义要点**：
- 标准 80/443 代理 listener **不会被停掉**（终版不再调 `_stopProxy`/`_stopDns`）；VLESS 模式下 guest 发往真实外部 IP:80/443 的包在进入 lwIP 前就被拦截并 DNAT 到 natPort，因此不会命中 80/443 的 fetch 代理。直接访问 `10.0.2.2:80/443` 仍走 fetch 代理；`10.0.2.2:20728`（exec）、`10.0.2.2:53`（DNS）始终由网关处理。
- 切回 direct 后 `LwipNat` 的 listener 仍占着 20000–60000 中已分配的 natPort 的 lwIP PCB；`switchToVless` 复用它。`stop()` 后新连接会被 accept loop 立刻关闭；`udpSockets` 被清空，下次 `_ensureUdpSocket` 重开。
- `currentNat` 模块级变量只用于 `switchBackToDirect`；再次 `switchToVless` 时 `gw._vlessNat` 才是真源。
- 没有自动探测/回退：WS 建连失败只重试 6 次然后 `_handleDown` 关 guest 连接；不会自动切回 direct。guest 需重新发连接或手动 `switchBackToDirect()`。

### 4.7 加密、认证与信任边界（针对"protocols/encryption/XOR"的核实）

| 问题 | 事实 | 证据 |
|---|---|---|
| 有 XOR 混淆/自定义加密吗？ | **没有**。全文无 xor/encrypt/aes/chacha/shadow 等；`vless-gateway.js` 只做明文 VLESS 帧编解码与帧改写。 | `grep -ni` 零命中；全文 |
| 传输机密性从哪来？ | 来自**浏览器原生 WebSocket 的 `wss://`（TLS）**。`makeWs` 直接 `new WebSocket(addr)`；代码不强制 `wss://`，若调用者传 `ws://` 则 VLESS 头/UUID/载荷会明文上公网。 | 42-48；905-907 注释 `address: wss://host:port/path` |
| UUID 是密码/密钥吗？ | 不是；它是 VLESS 协议里明文（位于 WSS 内）的 16 字节身份标识。服务端凭 UUID 决定是否放行及转发；本端只校验 v4 格式并原样放入首包。 | 251-264；908-909 |
| 有认证/完整性保护吗？ | 传输层：WSS 的 TLS 提供。应用层：无额外 MAC/签名；VLESS 协议本身不加密、不认证载荷（依赖传输与 UUID 白名单）。 | 同上 |
| forge TLS 与 VLESS 有关吗？ | 无关。forge 只用于 guest 的本地 443 终结（把 HTTPS 变成 301→HTTP），不参与 VLESS 隧道。VLESS 使用的 TLS 完全由浏览器实现。 | §3.6；`vless-gateway.js` 无 forge 导入 |
| 谁看到什么？ | 浏览器页面（宿主）看到一切；DoH 端点 `dns.mayx.eu.org` 看到 DNS 查询（且 DNS 不进 VLESS）；VLESS 服务端看到 UUID、真实目标 IP:port、载荷（TLS 在服务端终结）；中间网络只看到 WSS。CORS 代理（仅 fetch 失败回退时）看到上游 URL 与内容。 | 633-634；905-956 |
| 有无服务端证书校验/固定？ | 浏览器 WebSocket 自动按系统信任库校验证书；代码没有自定义 CA/固定指纹/跳过校验。 | 42-48 |
| 无 mux 的代价？ | 每个 guest 连接一条 WSS；DNS 每查询一次走独立 fetch DoH（无连接复用逻辑）；无 0-RTT/XTLS。 | 18-31, 154-155 |

### 4.8 初版 `10248de` vs 终版 `37325d9` 的演化对照

| 维度 | `10248de`（2026-08-25 "add vless"，初版 1,052 行） | `37325d9`（2026-08-30 "update"，终版 974 行） |
|---|---|---|
| NAT 实现 | `VlessNat` 类：手写解析 Ethernet/IPv4/TCP/UDP、维护连接状态机、自己构造回程帧与校验和；导入 `vendor/tcpip-wire.js` 的 14 个函数（`calculateChecksum, serializeIPv4Packet, serializeTcpSegment, …`）。 | `LwipNat` 类：复用网关 lwIP WASM 栈，DNAT + 注入 + splice；只导入 `parseIPv4Packet, parseTcpSegment, parseUdpDatagram, serializeIPv4PseudoHeader` 4 个做解析/校验；回程靠 lwIP 自己发包 + `untranslate` 反向 DNAT。 |
| 帧注入 guest | `VlessNat` 构造参数 `sendToGuest(frame)` 直接 `gw.port.send(frame)`（自己造好完整以太网帧）。 | `gw._injectToLwip(frame)` 写 `tapAWriter`（复用同一 writer，避免 stream locked）；lwIP 输出经 `sendOut` 统一 `_natUntranslate`。 |
| DNS | `switchToVless` 调 `gw._stopProxy()`（停 80/443）与 `gw._stopDns()`；`VlessNat` 收 `resolveDns: q => dnsOverDoh(gw,q)`，DNS 终结在 NAT 内（最终 fetch-network 保留 `_stopDns`）。 | DNS 不再停；`_vlessMode=true` 让 `handleDnsQuery` 的 A 走 `dnsOverDoh`；`handleDnsQuery` 导出；`_startDns` 补定义。80/443 listener 保留但被 DNAT 绕过。 |
| 切回 direct | **不支持**（`switchBackToDirect` 不存在；注释承认 `_startDns` 未定义导致单向）。 | 新增 `switchBackToDirect`；index 挂 `window.switchBackToDirect`。 |
| 地址/端口 bug | `buildUpstreamUrl` 剥掉 Host 端口；`gw.close()` 引用未定义 `dnsServer` 导致清理跳过。 | 重写 `buildUpstreamUrl`；`gw._dnsServer`；加 `_startDns`；但 `stopTlsAccept()` 仍是未定义引用（§3.10）。 |
| 文件/关联改动 | 新增 `vendor/tcpip-wire.js`（910 行）与 `vless-gateway.js`；`fetch-network.js` +52/-11（`_vlessIntercept`、`_natUntranslate`、DNS 模式、export）；index +4。 | `vless-gateway.js` 605+/683-；`fetch-network.js` 86 行变更；index 2 行。 |

> 这段演化很适合做"同一物件换引擎"的时间线展项：8/25 的 `VlessNat` 是"手搓齿轮"，8/30 的 `LwipNat` 是"直接借网关的 lwIP 发动机"。

---

## 5. `webrtc-p2p.js` 深挖：把 WebRTC DataChannel 当成一根以太网线

### 5.1 它是什么、不是什么

- **是什么**：`initP2p(network, gateway)`（`webrtc-p2p.js:15`，由 `index.html:411` 在网关建好后调用）把 `ethernetNetwork()` 交换机的**一个端口**与 `RTCDataChannel` 对插，形成"二层以太网隧道（L2 over WebRTC）"。两台各自运行本页面的机器（guest 都叫 `eth0`、默认网关都叫 `10.0.2.2`）经隧道互通；数据面是浏览器间点对点直连，不经任何服务器。
- **不是什么**：不是 VPN、不是三层路由、不是 STUN/TURN 打洞、不是跨公网方案。`new RTCPeerConnection({iceServers: []})`（210、246）明确无 STUN/TURN；注释要求"两台机器在同一局域网、未开 AP 隔离"（`origin/initramfs:bin/connector`；`webrtc-p2p.js:277`）。不做 DHCP：IP 由 host 页面随机生成、guest shell 自己 `ip addr` 配置。
- **信令不是网络协议**：没有信令服务器、没有 WebSocket 信令、不用 jsexec 在两台实例间通信。`jsexec` 只负责「guest shell → 本机宿主页面函数」；生成/消费的 SDP token 由**用户手动复制粘贴**到另一台机器（"人肉信令"）。`connector` 脚本负责把这件事包装成一条命令。

### 5.2 状态与模块变量（16-24）

| 变量 | 含义 |
|---|---|
| `GATEWAY_IP = gateway.gatewayIp`（16） | 本机网关 10.0.2.2，用于 ARP 过滤。 |
| `pc` | `RTCPeerConnection`。 |
| `dc` | `RTCDataChannel`。 |
| `bridgePort` | `network.addPort()` 返回的交换机端口；未开始 P2P 时为 null。 |
| `myIp` / `peerIp` | 本机/对端 guest 的随机 IP（10.0.2.3–253）。 |
| `peerMac` | 对端 guest 的 MAC，从 DC 收到的帧的**以太网源地址**学习（`frame[6..12]`）。 |
| `state` | `"idle"` / `"offering"` / `"answering"` / `"connected"`。 |
| `seen` | 帧指纹 → 过期时间戳（回声抑制）。 |

### 5.3 信令：token 的生成、消费与 `connector`

**token 编码**（`webrtc-p2p.js:27-59, 164-179`）：
- `makeToken(sdp, role, ip)`：`JSON.stringify({s: sdp, r: role, i: ip})` → `CompressionStream("gzip")` 压缩 → `bytesToB64`（逐字节 `String.fromCharCode` 后 `btoa`）→ 单行 base64。
- `parseToken(token)`：`b64ToBytes`（`atob`）→ `DecompressionStream("gzip")` → `TextDecoder` → `JSON.parse` → `{sdp: cleanSdp(o.s), role: o.r || null, ip: o.i || null}`。
- `cleanSdp`（177-179）：删掉 `^a=max-message-size:` 行（跨浏览器版本可能不识别；注释说帧 <1500 字节，忽略无影响）。
- 辅助 `b64e/b64d`（27-28）是死代码，未被使用。
- token 含完整 SDP（含 ICE ufrag/pwd、DTLS 指纹、候选地址等），**拿到 token 的人即可尝试完成该次 WebRTC 握手**；复制渠道（终端复制/聊天）是信任边界。

**offer 侧（发起方）`showLocalSdp()`（204-226）**：
1. 若 `state==="offering" || "connected"` → 先 `resetP2p()`（自动复位上次失败/完成状态）。
2. `myIp = randomGuestIp()`：`x = 3 + floor(random*251)` → `10.0.2.3..253`；避开 `.0/.1/.2(网关)/.255`（注释 62；实际循环条件 `x===2 || x===avoid`，x 不会为 2）。
3. `pc = new RTCPeerConnection({iceServers: []})`；`dc = pc.createDataChannel("p2p", {ordered:false, maxRetransmits:0})`；`attachBridge()`（把交换机端口与 dc 互插）。
4. `offer = await pc.createOffer()`；`setLocalDescription(offer)`；`await waitIce(pc)`：等 `iceGatheringState==="complete"` 或最多 **4000ms**（145-153）。
5. `token = makeToken(pc.localDescription.sdp, "offer", myIp)`；`state="offering"`；`gateway.guestIp = myIp; gateway._guestIpExplicit = true`（让反向代理指向本机新 IP）。
6. 返回字符串：`token + "\nP2P_LOCAL_IP=" + myIp + "\n"`。

**answer 侧（被邀请方）`connectToPeer(token)`（229-281）**：
1. 参数校验；`meta = await parseToken(token)`；失败返回"token 解析失败，请确认完整复制了单行 token（且浏览器需支持 CompressionStream/gzip）。"；无 `role` 返回"token 不含角色信息，无法判断是 offer 还是 answer。"。
2. `if (meta.ip) peerIp = meta.ip`。
3. **`meta.role === "offer"`（本端作为 answerer，241-265）**：
   - 若已有 `pc` → `resetP2p()`；再 `if (meta.ip) peerIp = meta.ip`（reset 会清空）。
   - `if (!myIp) myIp = randomGuestIp(peerIp)`（避开对端 IP）。
   - `pc = new RTCPeerConnection({iceServers: []})`；`pc.ondatachannel = ev => { dc = ev.channel; attachBridge(); }`（`attachBridge` 内设 `dc.onopen`）。
   - `setRemoteDescription({type:"offer", sdp})`；`createAnswer()`；`setLocalDescription(answer)`；`waitIce(pc)`。
   - `out = makeToken(pc.localDescription.sdp, "answer", myIp)`；`state="answering"`；`gateway.guestIp=myIp; gateway._guestIpExplicit=true`。
   - **立即返回** `out + "\nP2P_LOCAL_IP=" + myIp + "\n"`，不等待 DataChannel 打开（注释 260；让 guest shell 马上能配 IP）。
4. **`meta.role === "answer"`（本端作为 offerer 收 answer，267-281）**：
   - 若 `!pc` → 返回"未找到本机 offer，请先执行 showLocalSdp()。"。
   - 若 `peerIp && myIp && myIp === peerIp` → `myIp = randomGuestIp(peerIp)`（处理 IP 撞车，但**这里没有输出 `P2P_LOCAL_IP=`，也没更新 `gateway.guestIp`**，见 §5.8 风险）。
   - `await pc.setRemoteDescription({type:"answer", sdp: remoteSdp})`；`ok = await waitDcOpen()`（154-162：轮询 100ms，检查 `dc.readyState` 为 `open` 或 `connected`，最多 **5000ms**）。
   - 失败 → `resetP2p()` 并返回"连接失败：DataChannel 未在规定时间内打开（已自动重置）。请确认两台机器在同一局域网、未开 AP 隔离，然后重新执行 offer / connectToPeer。"。
   - 成功 → `state="connected"`；返回 `connectedInfo()`："=== 已连接 ===\n本机随机 IP: …\n对端随机 IP: … —— 用 ping <ip> 或 curl http://<ip> 互访"。

**guest 侧 `origin/initramfs:bin/connector`（2,955 字节）**：
- 无参：`OUT=$(echo "showLocalSdp()" | jsexec)`；`extract_token` 用 `grep -E '^[A-Za-z0-9+/]{20,}={0,2}$' | tail -1`；`extract_ip` 用 `grep '^P2P_LOCAL_IP=' | tail -1 | cut -d= -f2`；`apply_ip "$IP"`；然后打印：
  ```
  [2/2] 把下面这段命令复制给对端，让对端执行：
  connector '<TOK>'
  ```
- 带 token：`OUT=$(echo "connectToPeer('$TOKEN')" | jsexec)`；若输出含 `P2P_LOCAL_IP=` 则 `apply_ip`；若返回里还有新 token 且不等于输入 token（说明本端是 answerer，生成了 answer）→ 打印"请把这段命令复制回发起方执行： connector '<NEWTOK>'"；否则打印连接结果。
- `apply_ip`：`ip addr flush dev eth0 2>/dev/null; ip addr add "$_ip"/24 dev eth0; ip route add default via 10.0.2.2 dev eth0 2>/dev/null`；`extract_token` 对整段多行输出取最后一条"≥20 个 base64 字符的整行"。
- **完整三步握手**：A 运行 `connector` → 得 tokenA + IP_A → 配 IP_A → 把 `connector '<tokenA>'` 发给 B → B 运行 → `connectToPeer(tokenA)` 返回 tokenB + IP_B → 配 IP_B → 把 `connector '<tokenB>'` 发回 A → A 运行 → `connectToPeer(tokenB)` 设置 answer → 等 DC 打开 → 成功。

```mermaid
sequenceDiagram
    autonumber
    participant UA as 用户/本机终端 A
    participant GA as guest A shell (connector)
    participant HA as 宿主页面 A (webrtc-p2p)
    participant SA as 交换机 A
    participant WB as 浏览器 B 页面
    participant SB as 交换机 B
    participant GB as guest B shell (connector)
    UA->>GA: connector（无参）
    GA->>HA: jsexec: showLocalSdp()
    HA->>HA: 随机 IP_A；RTCPeerConnection({iceServers:[]})；createDataChannel("p2p",{ordered:false,maxRetransmits:0})
    HA->>SA: network.addPort(bridge)（attachBridge）
    HA->>HA: createOffer；setLocalDescription；waitIce(4s)
    HA-->>GA: tokenA + "\nP2P_LOCAL_IP=10.0.2.x"
    GA->>GA: ip addr flush/add IP_A；default via 10.0.2.2
    UA->>GB: 人工复制：connector '<tokenA>'
    GB->>WB: jsexec: connectToPeer(tokenA)
    WB->>WB: parseToken → role=offer；myIp=randomGuestIp(peerIp)；RTCPeerConnection；ondatachannel→attachBridge
    WB->>WB: setRemoteDescription(offer)；createAnswer；setLocalDescription；waitIce(4s)
    WB-->>GB: tokenB + "\nP2P_LOCAL_IP=10.0.2.y"
    GB->>GB: 配 IP_B
    GB-->>UA: 提示复制 connector '<tokenB>' 回 A
    UA->>GA: connector '<tokenB>'
    GA->>HA: jsexec: connectToPeer(tokenB)
    HA->>HA: setRemoteDescription(answer)；waitDcOpen(≤5s)
    Note over SA,SB: ICE/DTLS 直连建立；DataChannel open；onopen → state=connected
    HA-->>GA: === 已连接 === 本机/对端随机 IP
    Note over SA,SB: 此后：交换机 A ↔ DC ↔ 交换机 B 透明传以太网帧
```

### 5.4 桥接数据面：`attachBridge()`（116-143）

```js
bridgePort = network.addPort((frame) => {              // 交换机 → DC
  if (!frame || frame.byteLength < 14) return;
  const dst = frame.subarray(0, 6);
  const broadcast = isBroadcast(dst);
  if (isGatewayArp(frame)) return;                     // 网关 ARP 不外泄
  if (!broadcast && !(peerMac && macEqual(dst, peerMac))) return; // 仅广播或发给对端 guest 的单播
  if (!noteFrame(frame)) return;                       // 回声抑制
  if (dc && dc.readyState === "open") { try { dc.send(frame); } catch { } }
});
dc.binaryType = "arraybuffer";
dc.onmessage = (e) => {                                // DC → 交换机
  const frame = new Uint8Array(e.data);
  if (frame.byteLength < 14) return;
  if (!noteFrame(frame)) return;                       // 回声丢弃，且不学习
  peerMac = Uint8Array.from(frame.subarray(6, 12));    // 仅从对端真实帧学习其 MAC
  if (bridgePort) { try { bridgePort.send(frame); } catch { } }
};
dc.onopen = () => { state = "connected"; console.log(connectedInfo()); };
```

**规则表**：

| 方向 | 条件 | 动作 | 设计理由 |
|---|---|---|---|
| 交换机 → DC | 帧 <14 字节 | 丢 | 非以太网帧。 |
| 交换机 → DC | `isGatewayArp(frame)`（106-113）：长度≥42；ethertype `0x0806`；`op = (frame[20]<<8)\|frame[21] === 1`（ARP request）；`tpa = frame[38..41]` 即目标协议地址 == `GATEWAY_IP` | 丢，**不跨隧道** | 防止对端实例的网关（也叫 10.0.2.2）应答本机 guest 的"谁是 10.0.2.2"，劫持本机默认路由 / 造成两个网关抢答。 |
| 交换机 → DC | 非广播且（`peerMac` 未知 或 目的 MAC ≠ peerMac） | 丢 | 只把广播与真正发给对端 guest 的单播送过去，避免把本机网关/本地流量灌进隧道。 |
| 交换机 → DC | `noteFrame` 返回 false（1 秒内见过同指纹） | 丢 | 回声抑制。 |
| 交换机 → DC | `dc.readyState !== "open"` | 丢 | 尚未连通。 |
| 交换机 → DC | 其余 | `dc.send(frame)`（ArrayBuffer，二进制） | 帧大小注释 <1500 字节（177）。 |
| DC → 交换机 | 帧 <14 字节 | 丢 | — |
| DC → 交换机 | `noteFrame` 返回 false | 丢，且不更新 `peerMac` | 回环帧不污染 MAC 学习。 |
| DC → 交换机 | 其余 | `peerMac = frame[6..12]`；`bridgePort.send(frame)` | 交换机按源 MAC 学习"对端 guest MAC → 桥端口"；目的为广播则泛洪给本机 guest 与网关，目的为本机 guest 则单播。 |

**回声抑制 `frameSig` / `noteFrame`（76-94）**：`n=min(frame.length,64)`；`h=(h*31+frame[i])>>>0`（32 位溢出）；`seen: Map<sig, expiry>`；`noteFrame`：若已有且 `exp > Date.now()` → false；否则 `seen.set(sig, now+1000)`；`seen.size>4000` 时清掉过期项；返回 true。**只哈希前 64 字节**：以太网头 14 + IPv4 头 20 + TCP 前 30 字节（含端口/序号）已足以区分大多数流；极端同前缀帧可能误判，但 1 秒窗口短。该机制同时用于出向（交换机→DC）与入向（DC→交换机），所以帧即使绕回也会被丢。

**为什么需要回声抑制**：桥端口 `bridgePort.send(frame)` 会把帧重新注入交换机；广播帧会被交换机再泛洪给除桥端口外的所有端口（含网关），若网关/对端又产生广播，可能形成"交换机↔DC↔交换机"的回环。哈希去重阻断。

**MAC 学习与初始连通**：
- 开始 P2P 前 `peerMac=null`，桥只送广播。guest A 要访问 peer IP：先 ARP 广播 `who-has <peerIp>` → 被桥送到 B → B 交换机泛洪给 B 的 guest 与网关 → B 的 guest 回 ARP reply（单播 dst=guest A MAC，src=guest B MAC）→ B 侧桥的 `peerMac` 已从之前 A 的 ARP 请求学到 A guest MAC（DC 入向帧的源 MAC），于是单播放行 → A 侧从 DC 收到 ARP reply，学习 `peerMac=guest B MAC` 并注入交换机 → A guest 收到后即可单播通信。之后双方的 `peerMac` 均为对端 eth0 MAC。
- 对端网关的 MAC 是 `randMac()` 随机 `02:xx`，与本机网关不同（`54c062a` 起），否则广播帧源 MAC 会与本地网关冲突；同时 `isGatewayArp` 阻止两边的 10.0.2.2 抢答。

### 5.5 DataChannel 语义与协议栈

- `pc.createDataChannel("p2p", {ordered:false, maxRetransmits:0})`（211）：**不可靠、无序**的 SCTP 通道，注释说"类 UDP，更贴近以太网语义"。真实以太网也会丢帧/乱序；把可靠性交给 guest 里的 TCP（重传/排序），避免在不可靠的 DC 上叠加可靠重传造成队头阻塞与双重重传。
- WebRTC 规范下 DataChannel 运行在 **SCTP over DTLS over UDP（ICE）** 之上：即使同一局域网，帧在浏览器间也由 DTLS 加密（媒体/数据通道强制加密），并有 DTLS 指纹绑定在 SDP 中。本仓库代码没有显式处理加密/证书；这是浏览器 WebRTC 实现的内建行为（`[标准/推断]`，代码层只看到 `RTCPeerConnection`/`createDataChannel`）。没有应用层认证对端身份；信令 token 的传递渠道是唯一凭证。
- ICE：`iceServers: []` → 仅 host candidates（同 LAN）；`waitIce` 最多 4 秒；现代浏览器可能对 host candidate 做 mDNS 混淆（`.local`），同 LAN 仍可解析。AP 隔离/不同 VLAN/防火墙阻断 mDNS 或 UDP 会失败（错误提示已写明）。
- 分片/大小：注释称帧 <1500 字节，去掉 `a=max-message-size` 无影响；未在代码里显式分片/重组，依赖 DC 消息边界保留（SCTP 消息）与 guest MTU（以太网 1500）。

### 5.6 复位、超时与错误（145-162, 192-201, 204-281）

| 项 | 数值/行为 | 证据 |
|---|---|---|
| ICE 收集等待 | 4000 ms（或 `iceGatheringState==="complete"`） | 145-153 |
| DC 打开等待 | 5000 ms，100ms 轮询 `open`/`connected` | 154-162 |
| offer 超时/失败重来 | `showLocalSdp` 在 `state==="offering" \|\| "connected"` 时自动 `resetP2p()` | 205-207 |
| answerer 重试 | `connectToPeer(offer)` 若已有 `pc` → `resetP2p()` | 243 |
| answerer 不等 DC | 立即返回 answer token + `P2P_LOCAL_IP` | 260-264 |
| offerer 失败 | `resetP2p()` + 中文指引 | 274-278 |
| `resetP2p()` | 关 dc/pc/bridgePort；置 null；`seen.clear()`；`state="idle"`；清 myIp/peerIp/peerMac | 192-201 |
| 导出 | 只导出 `window.showLocalSdp`、`window.connectToPeer`；`resetP2p` 不导出（`b4902e0` 曾挂 `window.resetP2p`，`a4fc3d1` 移除） | 283-284；`git show b4902e0 a4fc3d1` |

### 5.7 与网关/反向代理/直连的关系

- P2P 不替代默认网关：guest 的默认路由仍 `via 10.0.2.2`；`showLocalSdp`/`connectToPeer(offer)` 把 `gateway.guestIp` 设为 `myIp` 且 `_guestIpExplicit=true`（220-221, 258-259），所以 **反向代理 `http://<页面>/http/<port>/…` 会连到 P2P 随机 IP**（而不是默认 10.0.2.15）。`connector` 的 `ip addr flush eth0; ip addr add <ip>/24` 后，guest 的 httpd（0.0.0.0:80）就在新 IP 上可达；网关自动学习被 `_guestIpExplicit` 禁止覆盖。
- P2P 与 Direct fetch 并存：访问外部网络仍走本机网关（`203.0.113.1` → fetch）；只有访问对端 `10.0.2.x`（同网段、ARP 直答对端 guest MAC）的流量经交换机直接投给桥端口，不经过网关端口。因此 P2P 与 VLESS 也不冲突（见 §4.5.2：发往 peer 的帧目的 MAC 是 peer guest，交换机已学习其→桥端口，不会投网关；ARP 请求是广播会到网关，但网关的 lwIP 不会应答非本机 10.0.2.x 的 who-has——除非对端 IP 恰为 10.0.2.2 被避开）。
- 两台实例的网关可以同时存在：不同随机 MAC；`isGatewayArp` 隔离各自 10.0.2.2 的 ARP。

### 5.8 风险、边界与静态发现

1. **`peerMac` 学习范围过宽（潜在）**：`dc.onmessage` 对**任何**来自对端的帧都执行 `peerMac = frame[6..12]`（136），包括对端网关发出的广播帧（例如对端 lwIP 为找 guest 而发的 ARP `who-has <peer guest ip>`，源 MAC 是对端网关 `02:xx`）。若此时本端 guest 正发单播给对端 guest，本端 `attachBridge` 的 `!(peerMac && macEqual(dst, peerMac))`（124）会因 `peerMac` 被暂时改成对端网关 MAC 而丢帧，直到对端 guest 再发一帧（如 ARP reply/数据）刷新。是否触发取决于对端网关何时 ARP；属静态分析发现的竞态，未在真实浏览器复现。
2. **IP 冲突重生成路径不完整**：offerer 在 `connectToPeer(answer)` 发现 `myIp === peerIp` 时重新 `randomGuestIp(peerIp)`（270-272），但既不输出 `P2P_LOCAL_IP=` 也不更新 `gateway.guestIp`；`connector` 的 offerer 分支只在 `P2P_LOCAL_IP=` 出现时 `apply_ip`（answer 分支没有），所以 guest eth0 仍是旧撞车 IP，反向代理也可能还指向旧 IP。概率极低（1/251 撞车后还需对方不变），但代码路径确实缺一环（注释说"IP 由 shell 重新配置"——shell 收不到新值）。
3. **`connectedInfo` 在 `dc.onopen` 里被 `console.log`**（141），不返回给 guest；`connectToPeer(answer)` 才把结果返回给 guest。answerer 的 shell 在 DC 打开时不会自动收到"已连接"文本（只在 console）；但 answer token 已足够让 offerer 连上。
4. **token 过长/复制出错**：gzip 后 base64 仍是数百到数千字符单行；`extract_token` 要求整行匹配，若终端换行/前缀提示混入会解析失败；`parseToken` 失败有提示。
5. **无 TURN/无公网**：跨 NAT/公网不可用；同 LAN 不同子网也可能因 mDNS/组播被拦失败。
6. **安全**：DTLS 提供链路加密，但无应用层鉴权；谁能拿到 token 谁就能在 token 有效期内尝试成为对端（SDP 含 ICE 凭据与指纹）。LAN 上恶意设备若截获明文复制渠道另说。
7. **`resetP2p` 不关闭 gateway 的 `_guestIpExplicit`**：复位后 `gateway.guestIp` 仍指向最后随机 IP（即使 guest 恢复/仍用旧 IP）；下次 `showLocalSdp` 会覆盖。若中途 `resetP2p` 后反向代理请求会发往失效 IP。小瑕疵。

---

## 6. `hostfs.js` + virtio-fs：把本地文件夹挂进 WASM Linux

### 6.1 架构链路

```
用户点击/命令
  └─ guest: mount_host → jsexec('window.mountHostFolder()') → 宿主 pageshowDirectoryPicker
        → hostfs.attach(FileSystemDirectoryHandle)
        → BrowserFS.root.handle = directory（virtio-fs 设备早已在 spawnMachine 的 devices 里）
  └─ guest: mount -t virtiofs hostfs /mnt/host
        VFS → FUSE → virtio-fs PCI 设备(deviceId 26, queue 0/1)
        → vendor/linux/dist/virtio/fs.js（FUSE opcode 分发，node→nodeid WeakMap）
        → hostfs.js 的 BrowserFS 方法（lookup/getattr/setattr/open/create/read/write/…）
        → File System Access API（getFile/getFileHandle/createWritable/seek/write/close…）
        → 浏览器进程写本地磁盘
```

- **设备侧**（`vendor/linux/dist/virtio/fs.js`）：注释 3 行"The host side of a virtio-fs device. Requests and responses are the FUSE ABI as wired into the virtio-fs transport"；`fileSystemDevice(fs, options)` 在 469 行附近，`{tag, cache=true}`；`tag` 1–36 UTF-8 字节（474-476）；`validity = cache ? 1n : 0n`，写入 FUSE `entry_valid/attr_valid`（430-440, 471-472）；设备 ID 26（1015-1016）；不宣告 direct I/O、无 DAX/writeback（459-468）。缓存策略（d.ts 原文）：`cache:true` → guest 内元数据/名字缓存 1 秒；`cache:false` → entry/attr validity=0；两者都保留 guest 数据页缓存。
- **index 侧**（`index.html:191-193, 424-426`）：`HOSTFS_SUPPORTED` 时创建 `hostfs=createHostDirectoryFS()`（空 root）；`fileSystemDevice(hostfs.fs, { tag:"hostfs", cache:true })` 在 `spawnMachine` 之前加入 `devices`。**设备启动前必须就位，guest 运行中无法热插拔**（`08c5a6f:hostfs.js` 注释也说明这一点）。
- **guest 侧**（`origin/initramfs:bin/mount_host` / `bin/umount_host`；cpio 同）：
  - `mount_host`：打印"请在弹出的浏览器窗口里选择本地文件夹（若没有弹出，点击页面任意处）"；`result=$(echo 'window.mountHostFolder()' | jsexec)`；非 `ok` 则打印并 exit 1；`mkdir -p /mnt/host`；`mount -t virtiofs hostfs /mnt/host`；打印"已绑定本地文件夹 → /mnt/host"。
  - `umount_host`：`umount /mnt/host || { echo "解绑失败，请检查设备是否正在使用中"; exit 1; }`；然后 `result=$(echo 'window.unmountHostFolder()' | jsexec)`；非 ok 则报错 exit 1；成功打印"已解绑本地文件夹 → /mnt/host"。
  - **顺序**：挂载是先 jsexec 绑定再 `mount`；卸载是先 `umount` 再 jsexec 解绑。原因：设备必须在 guest 能识别前就有有效 handle；卸载必须等 guest 不再使用 FUSE 连接。
- **标签名**：`HOSTFS_TAG="hostfs"`（`index.html:182`）↔ `mount -t virtiofs hostfs`。设备先以空 root 存在（root.handle=null，表现为空目录），guest 也可在 attach 前 `mount -t virtiofs hostfs /mnt/host` 看到一个空目录；attach 后无需重挂载即可见文件（早期注释说明；`BrowserFS.#directory` 对未绑定 handle 抛 ENOENT，`lookup` 未绑定时返回 undefined → 空目录，236-250）。

**挂载/写入/卸载时序**：
```mermaid
sequenceDiagram
    autonumber
    participant G as guest shell
    participant K as guest 内核 VFS/FUSE
    participant V as virtio-fs 设备 (vendor/linux fs.js)
    participant B as hostfs.js BrowserFS
    participant F as File System Access API
    participant D as 本地磁盘文件夹
    G->>G: mount_host → echo 'window.mountHostFolder()' | jsexec
    Note over G,F: 宿主侧见 §3.8 时序：showDirectoryPicker → hostfs.attach(directory)
    B->>B: root.handle=directory; root.attached=true; 清空 #nodes 重建 ""→root；query/requestPermission
    G->>K: mkdir -p /mnt/host; mount -t virtiofs hostfs /mnt/host
    K->>V: FUSE INIT / LOOKUP / GETATTR (root)
    V->>B: lookup(root, name) / getattr(node)
    B->>F: parent.getDirectoryHandle(name) / getFileHandle(name) / handle.getFile()
    F-->>B: 句柄 / File(size,lastModified)
    B-->>V: Node / {mode,size,nlink,uid,gid,atime,mtime,ctime}
    G->>K: echo hi > /mnt/host/a.txt
    K->>V: CREATE/OPEN/WRITE(offset=0,data)
    V->>B: create(...) / write(node,handle,offset,data)
    B->>F: directory.getFileHandle(name,{create:true})；createWritable({keepExistingData:true}) → seek(offset) → write(copy) → close()
    F->>D: commit（close 时落盘）
    B-->>V: 写入字节数
    G->>K: umount /mnt/host
    K->>V: FUSE DESTROY/释放
    G->>G: echo 'window.unmountHostFolder()' | jsexec → hostfs.detach()：root.handle=null；#nodes 清空；不写盘（数据已落盘）
```

### 6.2 `BrowserFS` 类：FS 接口 → FSA 调用映射（`hostfs.js:121-623`）

| FS 方法（行号） | 行为要点 | FSA / 错误 |
|---|---|---|
| `constructor(root=null)`（145-149） | `root = new Node([], root, default_metadata("directory"))`；`#nodes.set("", root)`；`#attached = root !== null`（index 传空 → 未绑定）。 | — |
| `#as_node`（151-159） | 非 `Node` → `FSError("EINVAL","node belongs to another filesystem")`；`!attached` → `FSError("ENOENT","filesystem node is no longer attached")`。 | — |
| `#directory`（161-168） | `#as_node`；无 handle → `ENOENT("目录尚未绑定本地文件夹")`；`kind!=="directory"` → `ENOTDIR`。 | — |
| `#remember(parts,handle)`（170-180） | `key=parts.join("/")`；已有 Node 则只更新 `handle`（保持对象身份 → virtio-fs 的 nodeid 稳定）；否则新建 Node，metadata 默认。 | — |
| `#forget(parts)`（182-190） | 删除 key 及其所有 `key/…` 子孙；每个 `node.attached=false`；从 `#nodes` 删。旧 handle 随之失效（`#open_handle` → EBADF；`#as_node` → ENOENT）。 | — |
| `#open_handle(node,handle)`（192-198） | handle 必须是 `Handle` 且 `handle.node===current`；否则 `EBADF`。 | — |
| `#mutate(node,op)`（200-210） | 按节点串行化：`previous=node.mutation`；新 completion Promise 赋给 `node.mutation`；`previous.then(op).finally(resolveCompletion)`。同一文件的 write/setattr(truncate) 串行。 | 仅单适配器内；跨适配器/外部程序仍可能竞态（注释 134-135）。 |
| `#child(parent,name)`（212-234） | 先 `getDirectoryHandle(name)`；`NotFoundError/TypeMismatchError` 则再 `getFileHandle(name)`；都不在 → undefined；其他 DOMException → `opfs_error`。 | — |
| `lookup(parent,name)`（236-250） | `valid_name`；`parent` 无 handle → `#forget(parts)` + undefined（空目录）；`#child` 找不到 → forget + undefined；找到 → `#remember` 返回 Node。 | 懒加载：每次 lookup 都向 FSA 询问。 |
| `getattr(node,handle?)`（252-276） | 文件：`handle.getFile()` 取 `size`；若 `!mtimeOverride` 则以 `file.lastModified` 更新 mtime；目录 size=0n、nlink=2；返回 `{mode,size,nlink,uid,gid,blockSize:4096,atime,mtime,ctime}`。 | 元数据由内存合成。 |
| `setattr(node,changes)`（278-315） | `#mutate` 内：`changes.size` → 文件才可；`createWritable({keepExistingData:true})` → `truncate(checked_offset(size))` → `close()`；`mtimeOverride=false`。`mode`：保留类型位，替换权限位 `(mode&0o170000)\|(changes.mode&0o7777)`；`uid/gid/atime/mtime/ctime` 存内存；`mtime` 赋值时 `mtimeOverride=true`；未给 ctime 则 ctime=now；返回 `getattr`。 | 属主/权限/时间戳不写回真实文件（FSA 不暴露）；仅本页面生命周期内有效。 |
| `open(node,flags)`（317-326） | 只允许文件（handle 非 file → `EISDIR`）；`flags & TRUNCATE(0x200)` → `setattr({size:0n})`；返回 `new Handle(current)`。 | — |
| `create(parent,name,flags,context)`（328-352） | `valid_name`；`#directory(parent)`；`existing=#child`；存在且 `EXCLUSIVE(0x80)` → `EEXIST`；存在且非文件 → `EISDIR`；`existing ?? getFileHandle(name,{create:true})`；`#remember`；新文件 mode=`0o100000\|(context.mode&0o7777)`、uid/gid 用 context；`TRUNCATE` → size 0；返回 `{node,handle}`。 | — |
| `read(node,handle,offset,length)`（354-368） | `#open_handle`；非文件 → EISDIR；`getFile()`；`metadata.atime=now()`；`file.slice(offset, offset+length).arrayBuffer()` → `Uint8Array`。 | `checked_offset`：非安全整数或 <0 → EINVAL。 |
| `write(node,handle,offset,data)`（370-393） | `#open_handle` → `#mutate` 内再次校验；`createWritable({keepExistingData:true})`；`seek(checked_offset(offset))`；拷贝 `data` 成独立 `ArrayBuffer` 后 `write(copy.buffer)`；`finally close()`；更新 `mtime=now`、`mtimeOverride=false`、`ctime=mtime`；返回 `data.byteLength`。 | **直写**：每次 write 都开/关一次 writable；FSA 在 close 时提交。 |
| `flush()` / `fsync()`（395-399） | 空函数；注释："OPFS / FSA 在 writable 关闭时即提交每次写入，所以 write 返回时文件已持久，flush 与 fsync 没有剩余工作要做。" | 设备要求实现 write/create 的 FS 必须提供 flush/fsync（fs.d.ts `RequiresDurability`）→ `fb71b49` 曾删，`d0be956` 加回。 |
| `opendir(node)`（401-407） | `#as_node`；handle 非目录 → ENOTDIR；返回 `new Handle(current)`；未绑定 handle 也允许（空目录）。 | — |
| `readdir(node,handle)`（409-420） | `#open_handle`；无 handle → `[]`；`for await (const [name,h] of current.handle.entries())` → `{name, node:#remember([...parts,name],h)}`。 | 不缓存目录项；每次实时枚举。 |
| `mkdir(parent,name,context)`（422-436） | `valid_name`；`#child` 已存在 → EEXIST；`getDirectoryHandle(name,{create:true})`；remember；mode=`0o040000\|(context.mode&0o7777)`、uid/gid。 | — |
| `unlink(parent,name)`（438-447） | `valid_name`；`lookup`；不存在 ENOENT；非文件 EISDIR；`parent.removeEntry(name)`；`#forget` 使打开句柄失效。 | 无 POSIX "unlink 后已打开 fd 仍可读写"语义（注释 131-134）。 |
| `rmdir(parent,name)`（449-458） | lookup；非目录 ENOTDIR；`removeEntry(name)`（非递归；非空时浏览器抛 `InvalidModificationError` → `ENOTEMPTY`）；forget。 | — |
| `#copy(source,dest,name)`（460-482） | 文件：`input=getFile()`；`output=dest.getFileHandle(name,{create:true})`；`input.stream().pipeTo(output.createWritable())`（不整体物化到内存）；目录：`getDirectoryHandle(name,{create:true})` 递归复制每个 child。 | 失败可能留残缺目标（注释 461-463）。 |
| `rename(oldParent,oldName,newParent,newName)`（484-560） | 校验/规范化；同父同名直接返回；`lookup` 源；禁止把目录移进自身（EINVAL）；目标已存在 → `EOPNOTSUPP("browser filesystems cannot atomically replace a rename destination")`；`#copy` 到目标；失败/删源失败 → 清理目标并抛错；成功后更新 `#nodes` 中旧路径及子孙的 `handle` 与 `parts`（BFS 按 parts 长度排序）；本质是"复制→删源"，**非原子**。 | 不能覆盖已存在目标；中途失败可能两边都在或目标不完整（注释 128-131, 461-463）。 |
| `attach(directory)`（564-594） | 校验 `kind==="directory"`；若有 `queryPermission({mode:"readwrite"})` 且非 granted 且有 `requestPermission` → 请求 readwrite；`readOnly = permission !== "granted"`；若 readOnly 再查 read 权限，非 granted 抛 `"没有拿到该文件夹的读取权限"`；`root.handle=directory; root.attached=true; root.metadata=default_metadata("directory"); #nodes.clear(); #nodes.set("",root); #attached=true; #readOnly=readOnly`；返回 `{name: directory.name, readOnly}`。 | **不替换 root 对象**（保持 inode 稳定）。 |
| `detach()`（596-603） | `root.handle=null; #nodes.clear(); #nodes.set("",root); #attached=false; #readOnly=false`。注释："直写式下数据早已落盘，detach 只是解绑"。 | **不写回、不 flush**。 |
| `getState()`（605-612） | `{attached, name: attached&&root.handle ? root.handle.name : "", readOnly, pendingWrites: 0}`。 | `pendingWrites` 是初版缓存设计的遗留字段；index 目前不调用 `getState`。 |
| `access(node,mask)`（616-622） | `#as_node`；若 `#readOnly && (mask & 0o2)` → `FSError("EACCES","本地目录只读")`。 | readOnly 仅在 attach 时权限未授予时出现。 |

**错误映射 `opfs_error`（50-66）**：DOMException name → FSError code：`InvalidModificationError→ENOTEMPTY`、`NoModificationAllowedError→EACCES`、`NotAllowedError→EACCES`、`NotFoundError→ENOENT`、`QuotaExceededError→ENOSPC`、`TypeMismatchError→EINVAL`、其他 → `EIO`（带原 message）。`opfs_call(op)`（68-74）包裹 FSA 调用，异常统一转 FSError。函数名 `opfs_*` 是遗留命名（可能源自上游 OPFS 后端）。

**`valid_name`（33-47）**：拒绝空、`.`、`..`、含 `/`、含 NUL → `EINVAL("invalid path component")`；UTF-8 字节长度 >255 → `ENAMETOOLONG`。设备侧 `validate_name` 已做一层，这里自包含兜底。

**元数据合成默认值 `default_metadata`（84-95）**：目录 `0o040755`、文件 `0o100644`；`uid=0,gid=0`；`atime/mtime/ctime=now()`；`mtimeOverride=false`。`now()` 用 `Date.now()` 拆 `{seconds: BigInt(floor(ms/1000)), nanoseconds: (ms%1000)*1e6}`。

### 6.3 关键语义与取舍（为什么这样设计）

1. **节点身份 = 路径映射的 Node 对象**：`#nodes` 以 `parts.join("/")` 为键；`#remember` 复用对象；`#forget` 把被删子树标 `attached=false` 并从表删。virtio-fs 设备侧按对象身份缓存 nodeid（`08c5a6f` 注释），所以同路径必须返回同一 Node；但删除后旧句柄不能"复活"指向同名新文件——`#open_handle` 检查 `handle.node !== current` → EBADF。这解决 FSA "句柄是定位符不是 inode 代次"的问题（注释 102-104）。
2. **直写 vs 缓存写回**：FSA 的 `createWritable()` 是"写时复制 + close 提交"模型。初版（8/7）为避免每次小写都整篇读改写，采用"首次写时把整文件读进内存可增长缓冲区，读写都在内存，`flush/fsync/release/detach` 时整篇 `createWritable` 写回"（`git show 08c5a6f:hostfs.js` 头部注释；含 `STAT_TTL_MS=300`、`GROW_CHUNK=64*1024`、`dirtyNodes`、`pendingWrites=dirtyNodes.size`、`flushAll`、`pagehide` flush）。8/8 `9d425b4` 整体重写为 `BrowserFS` 直写版（+546/-688，同时删掉 index 的 `pagehide` flush 与 `hostfs.flush`）。最终版每次 `write` 都 `createWritable({keepExistingData:true})→seek→write→close`：实现简单、`write` 返回即持久，但**随机写/追加写会反复重写整文件**（FSA 的 swap file 机制），大量小写性能不如初版内存缓冲。`flush/fsync` 因此为空。
3. **`cache: true` 的真正含义**：见 §6.1；`index.html:425` 的 `cache: true` 让 hostfs 的 FUSE 元数据（lookup/getattr 结果）在 guest 里缓存 1 秒，减少跨 VM 的 FSA 调用；它**不会**缓存写或改变 hostfs 直写策略。`hostfs.js` 自身没有任何写缓存/脏页表（`getState().pendingWrites` 恒 0）。
4. **重命名非原子**：FSA 无可移植的原子 rename；本实现复制到不存在目标再删源；不能覆盖已存在目标（EOPNOTSUPP）；中途失败会清理目标（删源失败也清理目标并抛错 → 最坏情况源仍在、目标已清）。目录树递归复制；文件用 `stream().pipeTo()` 不整体进内存。
5. **删除后已打开描述符失效**：不是 POSIX 语义；guest 里对已 unlink 文件的读写会 EBADF/ENOENT；注释承认"删除后重建且未被观察到缺失状态"的情况无法区分。
6. **属主/权限/时间戳是合成的**：`chmod/chown/touch` 只改 `node.metadata`（页面生命周期内）；`getattr` 对文件每次重新 `getFile()` 取真实 `size` 与 `lastModified`（除非 `mtimeOverride`）；`setattr size` 会经 FSA 真正截断。`statfs` 初版有实现，`fb71b49` 删除（FS 接口可选）。
7. **无 symlink/readlink/hardlink**：FSA 无符号链接概念；未实现的可选方法设备报 ENOSYS。`rename` 的"移动目录进自身"检查用 `new_parts.slice(0, old_parts.length).join("/") === old_parts.join("/")`（495-500）。
8. **只读绑定**：`attach` 时 `queryPermission({mode:"readwrite"})` 未 granted 且 `requestPermission` 也拿不到 → `readOnly=true`；若 read 权限都没有则抛错。`access(node, 2)` 拒写（EACCES）；但 `create/write/setattr` 本身不额外检查 `#readOnly`，依赖 `access` 被设备先调用或 FSA 自身抛 `NotAllowedError→EACCES`（实际 `showDirectoryPicker({mode:"readwrite"})` 正常会给 readwrite；只读场景是降级路径）。
9. **用户手势问题（UX 风险）**：`showDirectoryPicker` 需要 transient user activation；`mount_host` 是 guest 里 `wget` 触发的 jsexec eval，并非浏览器用户手势。脚本因此提示"若没有弹出，点击页面任意处"；`index.html:203` 注释"在用户手势下弹出文件夹选择器"是期望而非保证。实践中可能需要在页面上先点一下再执行 `mount_host`，或浏览器策略不同。`bin/open` 的 `window.open` 同理可能被弹窗拦截（脚本已给出提示）。
10. **`index.html` 注释/文案过时**：`index.html:232` 仍写"卸载：把内存里的改动写回本地磁盘（detach）"、`239` 错误文案"卸载时写回改动失败"，以及 `181` 区块注释，都是 8/7 初版残留；最终 `detach()` 只解绑（`hostfs.js:596-603`）。`index.html:190` "只创建空 root 的 virtio-fs 后端"仍准确。

### 6.4 边界与未验证项

- `fileSystemDevice` 要求 write/create 时必须有 flush/fsync（`fs.d.ts` 的 `RequiresDurability`）；最终 `flush/fsync` 空实现满足该约束。
- `mount -t virtiofs` 需要 guest 内核启用 virtio-fs/FUSE 支持；`origin/initramfs:init` 未自动挂载 hostfs，必须 `mount_host`（或手动 mount）。cpio 中无 `/mnt/host` 目录，由 `mount_host` 创建。
- 真机 Chromium 的 `showDirectoryPicker` 需要安全上下文（HTTPS/localhost）与用户激活；只读/Safari/Firefox 不支持 → `HOSTFS_SUPPORTED=false`，index 不创建 hostfs 设备，`mount_host` 返回"hostfs 未初始化（浏览器不支持 File System Access API）"。
- 本报告未在真实浏览器里执行挂载/写入；以上为代码路径与 FSA 规范语义分析。`[代码/规范]`

---

## 7. 两个 Service Worker：COI 门禁 与 反向代理传达室

### 7.1 COI Service Worker（`coi-serviceworker.min.js`，49 行）

**为什么需要**：`vendor/linux` 的内核 WASM 使用导入的 **shared memory**（`vendor/linux/dist/index.js` 断言 `memory.module==="env" && memory.name==="memory" && type.shared`；`allocate_shared_memory`），多线程/SharedArrayBuffer 要求页面处于 **cross-origin isolated** 状态，即文档响应同时带 `Cross-Origin-Opener-Policy: same-origin` 与 `Cross-Origin-Embedder-Policy: require-corp`。静态托管（GitHub Pages）无法自定义响应头，所以在页面里注册一个 Service Worker 给所有响应"盖章"。`index.html:338-343` 在没有 `window.crossOriginIsolated` 时直接失败；`.nojekyll` 确保 GitHub Pages 原样提供这些 JS/WASM 文件。

**代码结构**（`coi-serviceworker.min.js:1-49`）：
- 头部来源注释：`coi-serviceworker v0.1.7`（Guido Zuidhof 等，MIT）+ `mini-coi`（Andrea Giammarchi 等，MIT）——即从上游 coi-serviceworker 换成 mini-coi 并加缓存（历史见 §12.4）。
- **页面分支**（`if (d)`，4-9）：`const c = document.currentScript`；`navigator.serviceWorker.register(c.src, {scope: c.getAttribute('scope') || '.'})`（scope `.` 相对脚本 URL → 站点目录，如 `/` 或 `/linux/`）；`r.addEventListener('updatefound', () => location.reload())`；`if (r.active && !s.controller) location.reload()`——首次访问时 SW 刚激活但页面尚未被控制，刷新一次；第二次加载时文档响应带上了 COOP/COEP，`crossOriginIsolated=true`。
- **SW 分支**（`else`，11-48）：
  - `CACHE_NAME='cache-v1'`；`install → skipWaiting()`；`activate → clients.claim()`。
  - `fetch` 监听（16-48）：跳过 `request.cache === 'only-if-cached' && mode !== 'same-origin'`；`respondWith(async () => {…})`：
    1. `r.mode === 'navigate'` → `await caches.delete(CACHE_NAME)`（每次导航清空旧缓存，保证新 HTML）。
    2. `isGetMethod = r.method === 'GET'`；若 GET 且非导航 → `caches.match(r)` 命中直接返回缓存（缓存里是已加过头 clone 的 Response）。
    3. `res = await fetch(r)`；`if (!status || status > 399) return res`（不透明响应 status=0 或错误原样放行，不缓存不加工）。
    4. `h = new Headers(res.headers)`；`set('Cross-Origin-Opener-Policy','same-origin')`；`set('Cross-Origin-Embedder-Policy','require-corp')`；`set('Cross-Origin-Resource-Policy','cross-origin')`。
    5. `modifiedRes = new Response(status==204 ? null : body, {status, statusText, headers:h})`——204 无 body 特判。
    6. 若 GET → `cache.put(r, modifiedRes.clone())`。
    7. `return modifiedRes`。
- **观察/边界**：
  - 它给所有成功（status 1–399）响应加头，包括跨源子资源（只要 fetch 事件在控制范围内且响应可读）；opaque 响应（status 0）被放行，不加头——所以页面自身 HTML/脚本/WASM 是同源成功响应，能拿到 COOP/COEP → 隔离生效。
  - 缓存 `cache-v1` 同时缓存带头的同源静态资源（js/wasm/cpio 等）以加速；导航时清空。SW 逻辑更新（`updatefound`）会 reload。开发时若改了 `sw.js`/静态资源但 SW 脚本未变，可能需要硬刷新或改缓存名。
  - `skipWaiting` + `clients.claim` 使新 SW 尽快接管；`updatefound` reload 处理更新。
  - 历史：`2b876b2` 初版用上游 coi-serviceworker（`window.coi = {coepCredentialless: () => false}`，credentialless/降级逻辑）；`cb7648a`（7/24）替换为 mini-coi 简化版（无 credentialless/无降级，固定 require-corp）；`c299f74`（7/26）加入 `cache-v1`。故当前 `index.html` 只剩 `<script src="coi-serviceworker.min.js"></script>`（142），没有 `window.coi` 配置。
- **与反向代理 SW 的关系**：COI SW 注册在站点目录 scope（如 `/`），`sw.js` 注册在 `/http/` 子 scope。浏览器对同一请求选择**最长匹配 scope** 的 SW：`/http/80/…` 由 `sw.js` 处理；其余同源请求（HTML、JS、WASM、cpio、文章页等）由 COI SW 处理。COI SW 不拦截 `/http/`（对 `/http/` 的请求由更具体 scope 的 SW 接管）。页面 `navigator.serviceWorker` 的 `message` 事件会收到来自两个 SW 的消息（当前只有反向代理 SW 用 `client.postMessage`，COI 不发）；index 用 `d.type === "guest-proxy"` 过滤（302）。

### 7.2 反向代理 Service Worker（`sw.js`，154 行）

**注册与作用域**：`index.html:291-292, 332-336`：`baseDir = location.pathname.replace(/\/[^/]*$/, "/")`；`proxyScope = baseDir + "http/"`；`register(baseDir + "sw.js", {scope: proxyScope, updateViaCache:"none"})`。`sw.js` 自身在站点根目录，但 scope 是 `<baseDir>/http/`（合法：scope 在脚本目录之下）。`sw.js:27-28`：`SW_DIR = self.location.pathname.replace(/\/[^/]*$/, "/")`；`PREFIX = SW_DIR + "http/"`。不写死站点路径，支持部署在 `/` 或 `/linux/` 等子目录。

**URL 解析 `parseTarget(url)`（31-40）**：必须 `url.pathname.startsWith(PREFIX)`；`rest = pathname.slice(PREFIX.length)`（`"<port>/<path>"`）；`slash = rest.indexOf("/")`；`portStr = slash<0 ? rest : rest.slice(0,slash)`；`path = slash<0 ? "/" : rest.slice(slash)`（含前导 `/`）；`port = parseInt(portStr,10)`；`Number.isInteger(port) && port>0 && port<=65535`；返回 `{port, path: path + url.search}`。示例：`/http/80/cgi-bin/status.cgi?x=1` → port 80、path `/cgi-bin/status.cgi?x=1`；`/http/8080/foo?x=1` → 8080、`/foo?x=1`。不匹配则 `fetch` listener 直接 `return`（不 `respondWith`，浏览器正常走网络）。

**消息协议**（双向，普通对象，无 transfer list）：
| 方向 | 发送方 → 接收方 | 消息形状 |
|---|---|---|
| 请求 | SW `client.postMessage(...)`（145）→ 页面 `navigator.serviceWorker` message | `{type:"guest-proxy", id:"r"+seq, request:{method, path, headers:{…}, body: Uint8Array\|null, port}}` |
| 响应（终版） | 页面 `sw.postMessage(...)`（`index.html:323-330`）→ SW `self` message（`sw.js:45-93`） | `{type:"guest-proxy-resp", id, status, statusText, headers:[[k,v]…], body: Uint8Array}` |
| 错误 | 页面（`index.html:305, 313, 318`）→ SW | `{type:"guest-proxy-resp", id, error: string}` → SW 返回 **502** `text/plain` |
| 旧分块协议（兼容保留，页面已不发） | 页面 → SW | `{type:"guest-proxy-resp", id, status, statusText, headers}`（无 body）→ SW 建 `ReadableStream`；后续 `{id, chunk, workerId}`；`{id, done:true, workerId}`。SW 用 `claimed/workerId` 只认第一个响应者。 |

**SW 侧 `proxyToGuest(event, target, url)`（108-147）**：
1. `client = await findGatewayClient()`（96-105）：`self.clients.matchAll({type:"window", includeUncontrolled:true})`，找 URL pathname 以 `SW_DIR` 开头且不以 `PREFIX` 开头的第一个 window client（即终端页）。找不到 → **503** `"gateway unavailable: the linux terminal page must be open (no terminal page found)"`。
2. 复制请求头 `{[k]:v}`；`POST/PUT/PATCH` 才 `await req.arrayBuffer()` 成 `Uint8Array` 作 body（其他方法 body=null）。
3. `id = "r" + (++seq)`。
4. 返回 Promise；`pending.set(id, {finish, controllerRef:null, chunks:[], resolved:false, claimed:false, workerId:null, closed:false})`。
5. **30,000 ms 兜底超时**：若终端页在线却完全没回音 → 返回 **503** `"gateway unavailable: … (no reply via postMessage)"`。注释：取 30s 因无 Content-Length/非 chunked 最坏 25s 才靠硬超时收尾（旧实现；现页面 10s+2s 已更短）。
6. `client.postMessage({type:"guest-proxy", id, request:{method, path, headers, body, port}})`（145）。

**SW 侧 `message` 处理（45-93）**：只认 `type==="guest-proxy-resp"`；`ctx=pending.get(d.id)` 不存在忽略；`d.error` → `finish(new Response(d.error,{status:502, headers:{content-type:"text/plain; charset=utf-8"}}))`；`typeof d.status==="number"`：若 `ctx.claimed` 已认领则忽略（多网关页只认第一个）；`claimed=true; workerId=d.workerId`；`hs=new Headers()` 逐对 `set`；若 `d.body`：转 Uint8Array → **`ctx.finish(new Response(b,{status,statusText,headers:hs}))`**（定长；`b` 为 `Uint8Array` 时直接作为 BodyInit；若为 `ArrayBuffer` 等则 `new Uint8Array(d.body)`）。否则旧协议：建 `ReadableStream({start(ctrl){ controllerRef=ctrl; enqueue chunks; 若 closed close }})` → `finish(new Response(stream,…))`。`d.done` → `closed=true`；有 controller 则 close。`d.chunk` → 若 `claimed && d.workerId!==ctx.workerId` 忽略；转 Uint8Array；enqueue 或暂存 `chunks`。
- `finish(r)`（139-141）：若未 resolved → `resolved=true; clearTimeout; pending.delete(id); resolve(r)`。`pending` 每请求一条，正常响应后删除。`event.respondWith(proxyToGuest(event,target,url))`（149-154）。

**完整反向代理时序**：
```mermaid
sequenceDiagram
    autonumber
    participant U as 浏览器地址栏/页面链接
    participant COI as COI SW (scope /)
    participant SW as sw.js (scope /http/)
    participant PG as 终端页 index.html (message listener)
    participant GW as gateway._http.fetch (@tcpip/http)
    participant L as lwIP 栈 (同一 gateway)
    participant G as guest httpd 10.0.2.15:80
    U->>COI: GET /http/80/ （或 /linux/http/80/…）
    Note over COI,SW: 最长 scope 匹配：/http/ 由 sw.js 接管
    SW->>SW: parseTarget → {port:80, path:"/"}
    SW->>SW: findGatewayClient() → 终端页 window client
    SW->>PG: client.postMessage({type:"guest-proxy", id:"r1", request:{method:"GET", path:"/", headers, body:null, port:80}})
    PG->>GW: proxyToGuest(gateway, d.request)
    GW->>GW: http://10.0.2.15:80/ ；过滤逐跳头；强制 Connection: close
    GW->>L: tcp.connect({host:"10.0.2.15", port:80}) → 交换机 → guest eth0
    L->>G: SYN / HTTP GET / Host: 10.0.2.15:80 / Connection: close
    G-->>L: HTTP/1.1 200 OK …（可能无 Content-Length / keep-alive）
    L-->>GW: Response(stream)
    GW->>GW: readBody(idle 2s)：缓冲全部 body 成 Uint8Array；追加 Content-Length
    GW-->>PG: {status, statusText, headers:[[…],[Content-Length,n]], body}
    PG->>SW: reg.active.postMessage({type:"guest-proxy-resp", id:"r1", status, statusText, headers, body})
    SW->>SW: pending.get("r1") → claimed；new Response(body,{status, headers})
    SW-->>U: 200 完整响应（Content-Length=n，绝不转圈）
    Note over PG,SW: gateway 未就绪 → 页面立刻回 error（SW→502）；30s 无回音 → SW 503
```
- **超时分层**：页面 `withTimeout(gw._http.fetch, 10000)`（连接+响应头）；`readBody` 2s idle；SW 30s 兜底；无终端页 → 立即 503。错误路径：`proxyToGuest` 返回 `{error}` 或抛异常 → 页面回 `{id,error}` → SW 502 文本；`gateway not ready (still booting)` → 502；`gateway error: …`（如 not cross-origin isolated）→ 502。
- **streaming 的真相**：`sw.js` 头部注释（5-7）仍写"把 guest 的响应流式 postMessage 回本 SW"；但终版页面（`index.html:321-330`）与 `fetch-network.js:489-506` 明确改为**一次性完整 body**，规避"流式分块+结束协议在三段链路上的 done 竞态转圈"。SW 仍保留旧 chunk/done 分支（67-92）兼容；`workerId` 页面从未发送（`undefined`），`claimed` 后另一页的 chunk 也能通过 `undefined !== undefined` 检查——仅影响旧协议多标签页场景，现不触发。
- **多终端页**：`findGatewayClient` 只取第一个匹配的 window client；若两个终端页同时开着，只有被 `postMessage` 的那个能回；30s 后 503。页面回传用 `getRegistration(proxyScope)` 取该 scope 的 `active || waiting` SW。
- **为什么用标准 postMessage**（`sw.js:9-15` 长注释）：`MessageChannel` 需转移 `MessagePort` 给页面（`client.postMessage(meta,[port2])`），部分浏览器 `event.ports[0]` 为空、消息不达 → SW 等不到回音（旧版 503 超时）；`BroadcastChannel` 在 SW↔页面这一跳也不可靠；标准 `postMessage` 双方用普通对象 + `id` 配对最稳。`79b7726` 初版是手写 HTTP 解析（`proxyToGuest` 自己拼请求/读头/chunked 解码/2s idle/25s 硬超时）；`e5d19e4` 改成复用 `@tcpip/http` 的 `gw._http.fetch` + `readBody`，代码从 ~214 行降到 ~109 行；最终 `index.html` 再改为一次性 body。
- **安全/限制**：反向代理可访问 guest 上任意监听端口（`<base>/http/<port>/`），能触达 guest 内 `httpd` 或其他服务；它只在终端页打开时工作（页面是网关）；同源任意请求/嵌入 iframe/脚本都可调用（未做 token/CSRF 防护）——属于同源可信页面工具。响应体全缓冲在内存（大文件/流式/SSE/WebSocket 不适用；SSE 会等到 2s idle 后被截断，WebSocket 无法升级）。仅 HTTP 明文到 guest，无 HTTPS guest 服务。`headers` 里浏览器到 SW 的 `host` 被页面侧 `HOP_BY_HOP` 剔除；`@tcpip/http` 客户端用 URL 自动补 `Host: 10.0.2.15:<port>`。guest 响应若无 Content-Length 且 keep-alive：`readBody` 2s 空闲取消 reader → 返回已收数据；若 guest 按 `Connection: close` 及时关闭则立即 done。
- **历史**：`79b7726` 新增 `sw.js`（154 行，自创建后未再改）+ `proxyToGuest` + index 监听/注册；`e5d19e4` 简化页面侧；`efdcd4f` 头策略。`sw.js` 的 hash 自 79b7726 后未变（`git log -- sw.js` 仅一条）。

### 7.3 两个 SW 对照表

| 维度 | `coi-serviceworker.min.js` | `sw.js` |
|---|---|---|
| 注册位置 | `<head>` 内 `<script src>`，脚本自注册 | `index.html:332-336` module 内 |
| scope | `.`（脚本所在目录=站点 baseDir） | `<baseDir>http/` |
| 触发 | 首次加载 → install/activate → 无 controller → reload；之后控制整站同源请求 | 终端页加载后注册；请求 `/http/...` 时拦截 |
| 主要动作 | 给成功响应加 COOP/COEP/CORP；缓存 GET 到 `cache-v1`；导航清缓存；更新 reload | 把 `/http/` 请求转成 postMessage 给终端页；等回包；`respondWith` 定长 Response |
| 缓存 | `cache-v1`（GET 非导航，带头 clone）；导航删除整个 cache | 无 Cache API；`pending` Map 只在内存 |
| 失败行为 | 无 controller 前页面 `crossOriginIsolated` 为 false → index 红字报错 | 无终端页/无回音 503；页面错误 502 |
| 共享全局 | `self`、Caches | `self.clients`、`pending`；页面 `navigator.serviceWorker` message |

> `updateViaCache:"none"` 只作用于 `sw.js` 的注册（保证每次检查更新脚本）；COI 脚本注册未传该选项，脚本自身更新依赖浏览器默认。两者 scope 不同，互不覆盖。

---

## 8. 三条出网路径 + 一条入站路径：对照总表

| 维度 | ① Direct（默认，fetch 代理） | ② VLESS+WSS（运行时切换） | ③ P2P（L2 到另一实例） | ④ 反向代理（浏览器 → guest） |
|---|---|---|---|---|
| 入口/触发 | 页面启动即生效；`index.html:397-411` | `window.switchToVless(wssUrl, uuid)`（jsexec 可调）；`vless-gateway.js:905` | `connector` → `showLocalSdp`/`connectToPeer`；`index.html:411` | 打开 `<base>/http/<port>/<path>`；`sw.js` |
| guest 目标地址 | 任意域名 → DNS 答 `203.0.113.1`；只监听 TCP 80/443（另 20728、UDP 53） | 真实 IP（DoH）；任意 TCP/UDP（除网关自身） | 对端 guest 的随机 IP `10.0.2.3–253`（同网段 on-link） | 无（请求从浏览器来，目标 `gw.guestIp:<port>`，默认 10.0.2.15） |
| guest 侧 DNS | 合成 A=203.0.113.1（TTL 60）；AAAA 空；其他 DoH | A 走 DoH 真实 IP；AAAA 空；其他 DoH | 仍走本机网关 DNS（Direct 的合成行为；若同时在 VLESS 模式则同 VLESS） | N/A（浏览器自己解析 `<base>` 站点域名；不是 guest DNS） |
| 以太网路径 | guest NIC → 交换机 → 网关端口 → tapA → lwIP（tapB 认领 203.0.113.1） | guest NIC → 交换机 → 网关端口 → `LwipNat.handleFrame` 拦截（改写到 10.0.2.2:natPort）→ lwIP | guest NIC → 交换机（已学习对端 MAC→桥端口）→ `bridgePort` → DC → 对端桥 → 对端交换机 → 对端 guest NIC；或反向 | 浏览器 → SW → 终端页 → `gw._http.fetch` → lwIP `tcp.connect(gw.guestIp:port)` → 交换机 → guest NIC |
| 出网协议 | 浏览器 `fetch()`（HTTP/HTTPS；`forceHttps` 时恒 https；CORS 失败回退 corsProxy） | 浏览器 `WebSocket(wss://…)`，每 guest 连接一条；VLESS 头 + 数据单元 | WebRTC `RTCDataChannel`（SCTP over DTLS over ICE/UDP），`ordered:false,maxRetransmits:0` | N/A（页面内 `@tcpip/http` 客户端） |
| 真正承载载荷 | 浏览器到上游的 TLS（以及页面到 DoH 的 TLS） | 浏览器到 VLESS 服务端的 TLS（WSS）；服务端到目标取决于服务端 | 浏览器间 DTLS（WebRTC 内建）+ 可能的本机/系统策略 | 页面内 lwIP → 交换机 → guest；明文 HTTP |
| 外部依赖 | 上游站点允许 CORS/COEP，或 `cors-anywhere.mayx.eu.org`；非 A 记录走 `dns.mayx.eu.org` | VLESS+WSS 服务端（注释提到已实测 `proxy.mayx.eu.org`）；DoH `dns.mayx.eu.org` | 同一局域网、未开 AP 隔离、mDNS/组播可用；无 STUN/TURN/信令服务器 | 终端页必须开着；guest 服务监听可达 IP/0.0.0.0 |
| 加密/认证 | 浏览器校验证书；页面→DoH TLS；guest↔网关在页面内存中明文 | WSS TLS；UUID 仅身份标识（明文在 TLS 内）；无自定义加密/XOR | DTLS；无应用层鉴权（凭 token 交换） | 无（同源页面内）；SW 仅同源调用 |
| 可访问端口/范围 | 仅 80/443（DNS 53、exec 20728 为本地服务）；不转发任意 TCP | 任意目标 IP:port 的 TCP/UDP（经 VLESS 服务端，UDP 支持取决于服务端） | 仅对端 guest 可达 IP/端口（同 LAN、经对端 guest 自己的网络栈） | guest 上任意监听 HTTP 端口 |
| 模式切换/清理 | 默认；VLESS 切回后恢复 | `switchToVless` 可重复调用换 URL/UUID；`switchBackToDirect` 退出；不自动回退 | `resetP2p` 仅内部（不导出）；刷新页面或重新 `showLocalSdp` 复位 | SW 常驻；无显式关闭 |
| 主要代码 | `fetch-network.js` | `vless-gateway.js` + `fetch-network.js` 钩子 | `webrtc-p2p.js` + `connector` | `sw.js` + `index.html:283-336` + `fetch-network.js:404-509` |

---

## 9. 关键数字 / 常量 / URL 速查表

| 类别 | 值 | 出处 |
|---|---|---|
| 网关 IP / MAC | `10.0.2.2` / `randMac()` → `02:xx:xx:xx:xx:xx`（默认旧值 `52:55:0a:00:02:02`） | `index.html:398-401`；`fetch-network.js:627-628`；`index.html:393-396` |
| guest 地址 | `10.0.2.15/24`（静态）；默认路由 `via 10.0.2.2`；`nameserver 10.0.2.2` | `origin/initramfs:init`；`fetch-network.js:641` |
| 合成 IP | `203.0.113.1`（RFC 5737 TEST-NET-3）；TTL 60 | `index.html:401`；`fetch-network.js:310` |
| P2P 随机 IP | `10.0.2.3`–`10.0.2.253`（`3+floor(random*251)`），避开对端 IP | `webrtc-p2p.js:61-74` |
| 网关端口 MAC | 随机 `02:` 开头；P2P 时 `randMac` 防撞 | `index.html:393-400`；`webrtc-p2p.js:105-113` |
| 监听端口 | TCP 80（明文代理）、TCP 443（forge TLS→301）、TCP `execPort=20728`（仅 10.0.2.2）、UDP 53（仅 10.0.2.2）、VLESS natPort 20000–60000 | `fetch-network.js:631,725-730`；`index.html:403`；`vless-gateway.js:355-356` |
| NAT 端口池 | `PORT_MIN=20000`, `PORT_MAX=60000`（40,001 个）；lwIP TCP PCB 上限 256 | `vless-gateway.js:353-356` |
| 外部 URL | CORS 代理 `https://cors-anywhere.mayx.eu.org/?`；DoH wire `https://dns.mayx.eu.org/dns-query`（GET `?dns=<base64url>`，`accept: application/dns-message`） | `fetch-network.js:633-634, 247-255` |
| DNS | qtype A=1→合成/DoH；AAAA=28→空 NOERROR；其他→DoH；rcode SERVFAIL=2；flags `0x8180\|rcode`；TTL=60；EDNS0 被剥离 | `fetch-network.js:210-354` |
| TLS | RSA-2048 自签，CN=`fetch-gateway`，serial `01`，20 年；TLS 1.2；4 套件 0x003D/0x003C/0x0035/0x002F（RSA + AES-CBC + HMAC-SHA1/256；前两个为本地补丁新增，后两个上游自带）；`verifyClient:false` | `fetch-network.js:32-48, 559-588`；`vendor/forge/forge.js:14796-14830` 及 tls.js 区段的 TLS 1.2 补丁（`runtime.md` §8） |
| VLESS UUID | RFC 4122 **v4**：`xxxxxxxx-xxxx-4xxx-[89ab]xxx-xxxxxxxxxxxx`；16 字节 | `vless-gateway.js:188-199` |
| VLESS 命令/ATYP | TCP=0x01、UDP=0x02；IPv4=1、域名=2、IPv6=3；Addons len=0；首 2 字节响应头 `[0x00,0x00]`（optLen=0） | `vless-gateway.js:241-325` |
| VLESS 重试 | 建连失败：500·2^(n-1) ms 上限 8000，最多 6 次；建连后断开不重连 | `vless-gateway.js:50,113-119` |
| VLESS 宽限 | guest 关写端后 `setTimeout(doClose, 8000)` | `vless-gateway.js:755-759` |
| 超时 | DoH 8000ms；`proxyToGuest` 总 10000ms；`readBody` idle 2000ms；SW 兜底 30000ms；ICE 等待 4000ms；DC 打开等待 5000ms（轮询 100ms）；WS 重连见上 | `fetch-network.js:250,413-421,479-483,495`；`sw.js:129-138`；`webrtc-p2p.js:145-162` |
| 缓存/去重 | `cache-v1`（COI SW，GET 非导航；导航删除）；FUSE 元数据/名字缓存 1s（`cache:true`）；回声指纹 TTL 1000ms、仅前 64 字节、h*31、>4000 项清理 | `coi-serviceworker.min.js:12,21-44`；`virtio/fs.js:471-472`；`webrtc-p2p.js:76-94` |
| 帧约束 | 以太网最小 14 字节；ARP 帧检查 ≥42；IP 总长裁剪 padding；P2P 注释帧 <1500 字节；`MAX_PENDING_FRAMES=256`（guest NIC 收帧队列） | `vless-gateway.js:397-410`；`webrtc-p2p.js:106-113, 177`；`vendor/linux/dist/virtio/net.js:7` |
| 协议号 | EtherType IPv4 `0x0800`、ARP `0x0806`；IP proto TCP 6、UDP 17；DHCP 探测 0.0.0.0 被跳过 | `vless-gateway.js:348-351`；`fetch-network.js:665-674` |
| COI 头 | `Cross-Origin-Opener-Policy: same-origin`；`Cross-Origin-Embedder-Policy: require-corp`；`Cross-Origin-Resource-Policy: cross-origin` | `coi-serviceworker.min.js:35-37` |
| SW 作用域 | COI：`.`（站点目录）；代理：`<baseDir>http/`（脚本 `sw.js` 在 baseDir） | `coi-serviceworker.min.js:6`；`index.html:291-292,332-336`；`sw.js:27-28` |
| 关键版本 | `main` HEAD `37325d9`（2026-08-30）；`@tombl/linux 0.0.0-5220715e`；tcpip.wasm 93,857 B；http_parser.wasm 56,324 B；vmlinux.wasm 4,324,823 B；forge.js 584,581 B | `git`；`vendor/linux/package.json`；`ls -l` |

---

## 10. 复验实验记录（实际运行，非仅阅读）

> 所有探针脚本写在 `/tmp`（`/tmp/tcpip-probe*.mjs`、`/tmp/fn-probe*.mjs`），**未写入仓库**；Node `v22.22.2`。vendored `vendor/tcpip/dist/index.js` 原本用 `fetch(new URL("../tcpip.wasm", import.meta.url))` 加载 wasm，在 Node 下用 `file:` URL 不受支持，探针仅把全局 `fetch` 对 `file:` 的请求改为 `fs.readFileSync` 并带 `content-type: application/wasm`，其余代码原样加载。

### 10.1 lwIP 双 tap 因果实验（真实 `vendor/tcpip/dist/index.js` + `tcpip.wasm`）

步骤：`createStack()` → `createTap({ip:"10.0.2.2/24", mac:"ca:fe:ba:be:07:28"})`（tapA）→ 按用例决定是否 `createTap({ip:"203.0.113.1/24"})`（tapB）→ 像 `fetch-network.js:711-712` 那样把每个 `tap.readable.pipeTo(new WritableStream({write(frame){记录}}))` → 用 `tapA.writable.getWriter().write(frame)` 注入 guest 侧裸以太网帧。构造的帧：guest MAC `de:ad:be:ef:00:15`，IP `10.0.2.15:40000 → 203.0.113.1:80`，TCP SYN，目的 MAC 为网关 `ca:fe:ba:be:07:28`（即"路由经默认网关访问外部 IP"的真实形态）；ARP 帧为 who-has 10.0.2.2 / who-has 10.0.2.15。

| # | tapB(203.0.113.1) | `stack.tcp.listen({port:80})` | 注入 | lwIP 实际输出（在 tapA 的 readable 上观察） | 结论 |
|---|---|---|---|---|---|
| 1 | ❌ 仅 tapA | ✅ | 先 ARP who-has 10.0.2.2，再 SYN to 203.0.113.1:80 | ARP 有应答（`…0806 0001 0800 0604 0002 cafebabe0728 0a000202 deadbeef0015 0a00020f`，即网关 MAC/IP 回给 guest）；**SYN 无任何响应（0 帧）** | 没有 tapB 时，目的 203.0.113.1 的包被 lwIP 丢弃。 |
| 2 | ✅ | ❌ | SYN to 203.0.113.1:80 | 先出 `ARP op=1 senderIp=10.0.2.2 asking/targetIp=10.0.2.15`（lwIP 要解析 guest MAC 才能回包）；guest 回 ARP reply 后出 `IPv4 203.0.113.1 → 10.0.2.15 TCP 80 → 40000 flags=0x14`（RST+ACK） | lwIP 认领了 203.0.113.1 并以它为源回 RST；无 listener 时正常拒绝。 |
| 3 | ✅ | ✅ | 同上 | 先 `ARP who-has 10.0.2.15`；guest 回 ARP reply 后出 `IPv4 203.0.113.1 → 10.0.2.15 TCP 80 → 40000 flags=0x12`（**SYN+ACK**）；随后 `[server] accepted connection` | 合成 IP 被本地交付给 80 端口的 listener；源 IP 选为 203.0.113.1。 |
| 4 | ✅（仅 ARP 探针） | — | ARP who-has 10.0.2.2 | `FRAME OUT on tapA …0806 0001 0800 0604 0002 cafebabe0728 0a000202 deadbeef0015 0a00020f` | tapA 上 lwIP 正常应答网关 ARP（guest 先 ARP 10.0.2.2 才能把帧发给网关 MAC）。 |

> 说明：探针里的 `ca:fe:ba:be:07:28` 是 8/15 前的旧固定 MAC（照 8bdc04a 时代的常量）；现行 `index.html:393-400` 用 `randMac()` 生成随机 `02:xx`。结论（双 tap 本地交付）与 MAC 具体值无关。
>
> **探针 4（通配 80 listener 的真实回包）**：同一 `createStack` + tapA/tapB，`stack.tcp.listen({port:80})`（无 host），guest ARP 后发 SYN；lwIP 实际从 tapA 输出：`deadbeef0015cafebabe072808004500002c00000000ff0673bbcb0071010a00020f00509c400000196e00000002601216d083350000020405b4`（IP `203.0.113.1:80 → 10.0.2.15:40000`，flags 0x12，MSS 1460，IP 校验 `73bb`、TCP 校验 `8335`）。
>
> **探针 5（完整 LwipNat 往返）**：对同一 guest SYN 先 `rewriteFrame({dstIp:"10.0.2.2",dstPort:20000})`（→ `…0622bf 0a00020f 0a000202 9c40 4e20 … ad70`），注入后 lwIP 在 `host:"10.0.2.2", port:20000` 的 listener 上接受连接并回真实 SYN-ACK：`deadbeef0015cafebabe072808004500002c00000000ff06a3bb0a0002020a00020f4e209c400000196e00000002601216d065650000020405b4`（源 `10.0.2.2:20000`，IP 校验 `a3bb`、TCP 校验 `6565`，目标 10.0.2.15:40000）；再 `rewriteFrame(synack,{srcIp:"203.0.113.1",srcPort:80})` 得 `deadbeef0015cafebabe072808004500002c00000000ff0673bbcb0071010a00020f00509c400000196e00000002601216d083350000020405b4`——与探针 4 中 lwIP 直接以 203.0.113.1 为源发出的帧**逐字节相同**。这同时验证了：DNAT/反向 DNAT 只改必要字段、重算 IP/TCP 校验和、保留 TCP MSS 选项，且 guest 看到的回包与真实服务器 203.0.113.1:80 直接回包不可区分。

### 10.2 纯函数与协议向量实测（真实 `fetch-network.js` / `vless-gateway.js` 模块导出）

| 对象 | 输入 | 实测输出/行为 |
|---|---|---|
| `buildUpstreamUrl` | 7 组 scheme/Host 组合 | 见 §3.5 表（`[实测]` 标注行）。 |
| `generateTlsCert()` | 无（一次） | PEM cert 1,002 字符；RSA private key PEM 1,702 字符；头分别为 `-----BEGIN CERTIFICATE-----` / `-----BEGIN RSA PRIVATE KEY-----`。 |
| `handleDnsQuery` A | 例 `example.com A IN`，ID 0x1234 | `1234 8180 0001 0001 0000 0000 07 example 03 com 00 0001 0001 c00c 0001 0001 0000003c 0004 cb007101`（ANCOUNT=1，TTL=60，203.0.113.1）。 |
| `handleDnsQuery` AAAA | 同上 qtype=28 | `1234 8180 0001 0000 0000 0000 … 001c 0001`（NOERROR，ANCOUNT=0，question 保留）。 |
| `handleDnsQuery` MX（direct，fetch 失败） | qtype=15，`gw.dohWire` 假域名 + `fetch` 抛错 + `corsProxy:null` | `1234 8182 0001 0000 0000 0000 … 000f 0001`（SERVFAIL，rcode=2）。 |
| `handleDnsQuery` A（VLESS，fetch 失败） | `_vlessMode:true`，fetch 抛错 | SERVFAIL（rcode=2）。 |
| `handleDnsQuery` AAAA（VLESS，fetch 失败） | `_vlessMode:true`，qtype=28，fetch 抛错 | **仍 NOERROR 空**（未调用 fetch；与注释"所有类型统一 DoH"有出入）。 |
| `forwardViaDoh`（经 handleDnsQuery VLESS A） | 假 `gw.fetch` 返回固定 wire | 观察到 URL `https://doh.example/dns-query?dns=EjQBAAABAAAAAAAAB2V4YW1wbGUDY29tAAABAAE`，`init.headers.accept === "application/dns-message"`；返回值原样。 |
| `handleDnsQuery` 畸形 | `[1,2,3]` | `0102 8182 0001 0000 0000 0000`（rcode=2；QDCOUNT=1 但 question 为空，小瑕疵）。 |
| `isValidUuid` / `uuidToBytes` | v4 `123e4567-e89b-42d3-a456-426614174000`；v1 `…-12d3-…` | true / false；字节 `123e4567e89b42d3a456426614174000`。 |
| `buildVlessHeader` | 3 组（IPv4:443 TCP；域名:8443 TCP；IPv6:53 UDP） | hex 见 §4.2.3；长度 26 / 34 / 38。 |
| `wrapUdpPacket` / `parseUdpPacket` | `1.1.1.1:53` payload `aabbcc` | frame `010101010100350003aabbcc`；parse `{host:"1.1.1.1",port:53,payload:aabbcc,consumed:12}`。 |
| `stripVlessRespHeader` | `[0,0,41,42]` / `[41,42]` / `[0,0]` | `4142` / `4142` / 空。 |
| `rewriteFrame` | 构造 guest SYN；再对 lwIP 风格 SYN-ACK 反向改写 | 见 §4.5.4 表；IP/TCP 校验和随地址/端口改变，未改字段与 options 保持。 |

### 10.3 已实测 vs 仅代码/规范推导 vs 未验证

| 等级 | 内容 |
|---|---|
| `[实测]` | lwIP 双 tap 接收 203.0.113.1（ARP、SYN-ACK、RST、无 tapB 丢弃）；`buildUpstreamUrl` 7 组；DNS 各 qtype 输出/SERVFAIL/DoH URL；VLESS codec 全部向量；`rewriteFrame` 校验和；`generateTlsCert` 输出；forge CipherSuites 4 项与 TLS 版本 `{3,3}`；`initramfs.cpio` 与 `origin/initramfs` 逐文件 SHA-256 相同。 |
| `[代码]` | 所有 handler、状态机、桥接规则、hostfs 映射、SW 协议、切换函数、git 演化。 |
| `[规范/推断]` | WebRTC DataChannel 的 DTLS/SCTP 强制加密；FSA `createWritable` 的 swap-file/close 提交语义；`showDirectoryPicker` 的用户激活要求；浏览器对 SW scope 最长匹配选择；mDNS 候选。 |
| **未验证** | 真实浏览器里 forge TLS 与 busybox 1.38 wget 的完整握手（含 0x003D 套件与分片）、真实 VLESS 服务端（如 `proxy.mayx.eu.org`）的端到端、真实两台设备 WebRTC 互通/mDNS 行为、真实 Chromium `showDirectoryPicker` + virtio-fs 挂载读写、真实 `httpd` 经反向代理的端到端、COI 首次加载自刷新时序、OOM/close 清理行为。 |

---

## 11. 组件 / 函数清单（显式 Inventory）

### 11.1 `fetch-network.js`（772 行）

| 符号 | 行 | 导出 | 职责 / 调用关系 |
|---|---|---|---|
| `macToString` | 12-16 | 否 | MAC bytes/string → `aa:bb:…`。 |
| `encBin` / `decBin` | 18-23 | 否 | `Uint8Array ↔ forge 二进制串`（`forge.util.binary.raw`）。 |
| `toPemCert` / `toPemKey` | 25-30 | 是（772） | forge 对象或字符串 → PEM。 |
| `generateTlsCert` | 32-48 | 是（772） | RSA-2048 自签证书（CN fetch-gateway，20 年）。 |
| `buildUpstreamUrl` | 54-76 | 是 | `(scheme, port, hostHeader, path) → URL`；Host 端口优先、按 scheme 省略标准端口。 |
| `evalJS` | 78-86 | 是（772） | 间接 eval + await thenable + String/Error 包装。 |
| `fetchWithFallback` | 88-109 | 是（772） | 直连 fetch；非 AbortError 失败且有 `gw.corsProxy` → 代理重试。 |
| `wrapBodyForAbort` | 113-132 | 否 | 响应体 ReadableStream 包装；客户端取消/读错 → `ac.abort()`。 |
| `makeProxyHandler` | 141-190 | 否 | 返回 `(request) => Response` 的 HTTP 代理 handler（请求头过滤、body 缓冲、上游拉取、响应头黑名单、流式 body 包装）。 |
| `execHandler` | 193-200 | 否 | jsexec：`request.text()` → `evalJS` → 200 text/plain。 |
| `getQuestionEndOffset` | 210-221 | 否 | DNS Question 结束偏移（含压缩指针处理）。 |
| `dnsQuestionType` | 224-228 | 否 | 取首条 question 的 qtype。 |
| `extractQuestionSection` | 231-234 | 否 | 仅截 Question 字节段（丢弃 EDNS0/OPT）。 |
| `bytesToBase64url` | 237-244 | 否 | 分块 `btoa` → base64url（无 `=`）。 |
| `forwardViaDoh` | 247-264 | 否 | RFC 8484 GET `?dns=`，8s AbortController，`accept: application/dns-message`，`fetchWithFallback`；失败 null。 |
| `forwardDohOrServfail` | 269-277 | 否 | DoH 成功返回 wire；否则 `buildServfail`。 |
| `dnsOverDoh` | 283-285 | 是 | 导出别名：VLESS 模式 A 查询 / 共用 DoH 终结。 |
| `buildDnsHeader` | 288-296 | 否 | 12 字节 DNS 头：复制 ID；flags `0x8180\|rcode`；QD=1；AN=an。 |
| `buildSyntheticA` | 301-318 | 否 | A 应答：AN=1，RR 指针 `c00c`，A，IN，TTL 60，RDLENGTH 4，syntheticIp 四字节。 |
| `buildEmpty` | 321-328 | 否 | AAAA 用 NOERROR 空应答。 |
| `buildServfail` | 331-338 | 否 | rcode=2，AN=0。 |
| `handleDnsQuery` | 341-354 | 是 | DNS 分派（A 合成/DoH、AAAA 空、畸形 SERVFAIL、其他 DoH）。 |
| `c` / `m` | 357-371 | 否 | `ReadableStream` → async generator 适配器（复用 @tcpip 风格；UDP socket 读取用）。 |
| `startDnsServer` | 374-402 | 否 | 在 `stack.udp.open({host:gatewayIp,port:dnsPort})` 上循环收包；`writeChain` 串行写；返回 `{close}`。 |
| `withTimeout` | 413-421 | 否 | Promise 超时包装（10s）。 |
| `readBody` | 426-449 | 否 | 缓冲响应体；idle 2s → `reader.cancel()`；返回合并 Uint8Array。 |
| `HOP_BY_HOP` | 452-453 | 否 | 反向代理逐跳头黑名单。 |
| `proxyToGuest` | 455-509 | 是 | 反向代理页面侧：`gw._http.fetch(http://guestIp:port+path)` → 10s 超时 → readBody 2s idle → 过滤头 + Content-Length → `{status,statusText,headers,body}`/`{error}`。 |
| `serveTlsConn` | 516-602 | 否 | 443 连接：forge TLS server 握手 → 累积明文 → 读到 `\r\n\r\n` → `sendRedirect` 301 → close；读循环 `tls.process`。 |
| `acceptLoop` | 604-616 | 否 | `for await (conn of listener)` → handler(conn)，错误仅 debug 日志。 |
| `fetchInternetGateway` | 622-770 | 是 | 主入口：选项合并 → lwIP 栈/双 tap → 交换机端口回调（学习 guest IP、过滤广播/本机 MAC、VLESS 拦截、写 tapA）→ sendOut（反向 DNAT）→ `_injectToLwip` → HTTP 80/exec 20728/443 listener/DNS → 挂 `_stopDns/_startDns/close` → 返回 gw。 |
| 导出列表 | 772 | — | `evalJS, fetchWithFallback, generateTlsCert, toPemCert, toPemKey`（另有行内 `export` 的 5 个：`buildUpstreamUrl`、`dnsOverDoh`、`handleDnsQuery`、`proxyToGuest`、`fetchInternetGateway`；共 10 个导出名）。 |

### 11.2 `vless-gateway.js`（974 行）

| 符号 | 行 | 导出 | 职责 |
|---|---|---|---|
| `DLOG` | 16 | 否 | `globalThis.__VLESS_DEBUG` 为真时 `[VLESS-NAT]` 日志。 |
| `VlessTunnel`（class） | 35-151 | 是（974） | 一条 guest 连接 ↔ 一条 WSS；构造/`_open`/`_scheduleReopen`/`_handleDown`/`_flush`/`send`/`close`。 |
| `TunnelManager`（class） | 156-177 | 是（974） | `address/uuidBytes/makeWs/tunnels`；`createTunnel(host,port,command)`；`stop()`；`onTunnelDown`（未被使用）。 |
| `EMPTY` | 185 | 是 | `new Uint8Array(0)`（0 长度数据单元/EOF 哨兵）。 |
| `UUID_RE` / `isValidUuid` / `uuidToBytes` | 188-199 | 是 | v4 UUID 校验与 16 字节化。 |
| `encodeAddress` / `ipv6ToBytes` | 202-239 | 是 | 地址类型 + 字节编码（IPv4/域名/IPv6）。 |
| `buildVlessHeader` | 251-264 | 是 | VLESS 请求头（26/34/38 字节…）。 |
| `wrapUdpPacket` / `parseUdpPacket` | 269-313 | 是 | VLESS UDP 帧封装/解析。 |
| `stripVlessRespHeader` | 317-325 | 是 | 首条响应头剥离（0x00 + optLen）。 |
| `core` | 330-341 | 否（模块内） | 纯函数聚合对象，历史兼容 `core.X`。 |
| 常量 | 348-356 | 否 | EtherType/IPPROTO/PORT_MIN/PORT_MAX。 |
| `sum16` / `fold16` / `finalize16` | 363-377 | 否 | 反码和工具。 |
| `parseFrame` | 396-461 | 是 | 以太网帧 → 元信息 + IP/L4 字段（含 padding 裁剪、校验和验证）；ARP/非 IPv4 → `{ip:null}`。 |
| `tryParse` | 463-465 | 否 | 解析异常 → null。 |
| `writeU16` / `writeIpv4` | 476-484 | 否 | 原地写工具。 |
| `rewriteFrame` | 490-548 | 是 | 原地改 IP/端口并重算 IP/TCP/UDP 校验和；返回新 `Uint8Array`。 |
| `LwipNat`（class） | 554-890 | 是 | 字段：`targetPorts/portTargets/listenerPs/udpSockets/udpFlows/_portCursor/splices`；方法：`_allocPort`（595）、`_portFor`（607）、`handleFrame`（626）、`_handleTcp`（651）、`_ensureListener`（669）、`_acceptLoop`（691）、`_serveTcp`（705）、`_handleUdp`（766）、`_ensureUdpSocket`（781）、`_udpReceiveLoop`（805）、`_udpOut`（820）、`untranslate`（858）、`stop`（872）。 |
| `currentNat` / `getGateway` | 894-900 | 否 | 当前 LwipNat；取 `window.__gateway` / `globalThis.__gateway`。 |
| `switchToVless` | 905-956 | 是 | 切换/重配 VLESS 模式，返回 nat。 |
| `switchBackToDirect` | 959-972 | 是 | 退出 VLESS，返回 `"已退出 VLESS 模式。"`。 |

### 11.3 `webrtc-p2p.js`（285 行）

| 符号 | 行 | 职责 |
|---|---|---|
| `initP2p(network, gateway)` | 15 | 唯一导出；闭包内定义以下全部函数/状态；末尾挂 `window.showLocalSdp`/`window.connectToPeer`（283-284）。 |
| 闭包状态 | 18-24, 77 | `pc,dc,bridgePort,myIp,peerIp,peerMac,state,seen`。 |
| `b64e` / `b64d` | 27-28 | 未使用的遗留 base64 文本辅助。 |
| `bytesToB64` / `b64ToBytes` | 31-41 | 二进制安全 base64（token 用）。 |
| `gzipStr` / `gunzipBytes` | 44-59 | `CompressionStream/DecompressionStream("gzip")`。 |
| `randomGuestIp(avoidIp)` | 61-74 | 10.0.2.3–253，避开对端末段。 |
| `frameSig` / `noteFrame` | 78-94 | 前 64 字节 `h*31` 指纹；1s TTL Map；>4000 清理；返回是否新帧。 |
| `macEqual` / `isBroadcast` | 96-103 | MAC 比较/广播判定。 |
| `isGatewayArp(frame)` | 106-113 | ARP request 且 target protocol address == `GATEWAY_IP`。 |
| `attachBridge()` | 116-143 | `network.addPort` 滤波转发；DC onmessage/onopen；`peerMac` 学习；`dc.binaryType="arraybuffer"`。 |
| `waitIce(p,timeout=4000)` | 145-153 | 等 ICE 收集完成或超时。 |
| `waitDcOpen(timeout=5000)` | 154-162 | 100ms 轮询 DC open/connected。 |
| `makeToken` / `parseToken` | 166-174 | `{s,r,i}` → gzip → base64；反向。 |
| `cleanSdp` | 177-179 | 去除 `a=max-message-size:` 行。 |
| `connectedInfo` | 182-188 | 格式化"已连接/本机 IP/对端 IP/ping/curl"提示。 |
| `resetP2p` | 192-201 | 关闭并清空 pc/dc/bridgePort/seen/状态/IP/MAC。 |
| `showLocalSdp` | 204-226 | offerer：随机 IP、建 PC/DC、attachBridge、offer、waitIce、token、`gateway.guestIp=myIp`；返回 token + `P2P_LOCAL_IP=`。 |
| `connectToPeer(token)` | 229-281 | 解析 token；role=offer → answerer（建 PC、ondatachannel、answer、token、`gateway.guestIp=myIp`、立即返回）；role=answer → offerer（可选重生 IP、setRemoteDescription、waitDcOpen、connectedInfo/失败 reset）。 |

### 11.4 `hostfs.js`（645 行）

| 符号 | 行 | 职责 |
|---|---|---|
| `FileType` / `OpenFlags` / `MAX_NAME_BYTES` | 9-19 | `directory 0o040000, file 0o100000`；`EXCLUSIVE 0x80, TRUNCATE 0x200`；255。 |
| `now` / `valid_name` / `opfs_error` / `opfs_call` / `checked_offset` / `default_metadata` | 23-95 | 时间戳；路径分量校验；DOMException→FSError；FSA 调用包装；安全整数偏移；默认 mode/uid/gid/时间。 |
| `Node` / `Handle` | 97-119 | 节点（parts/handle/metadata/mutation/attached）；打开句柄（node）。 |
| `BrowserFS`（class） | 137-623 | 见 §6.2 方法表（`#nodes/#attached/#readOnly` 私有字段；构造 145；lookup 236；getattr 252；setattr 278；open 317；create 328；read 354；write 370；flush 397；fsync 399；opendir 401；readdir 409；mkdir 422；unlink 438；rmdir 449；#copy 460；rename 484；attach 564；detach 596；getState 605；access 616）。 |
| `HOSTFS_SUPPORTED` | 626-628 | `showDirectoryPicker` 与 `FileSystemDirectoryHandle` 均为 function。 |
| `createHostDirectoryFS(options={})` | 637-645 | 返回 `{fs, attach:(directory)=>fs.attach(directory), detach:()=>fs.detach(), getState:()=>fs.getState()}`；`options` 预留未用。 |

### 11.5 `sw.js`（154 行）

| 符号 | 行 | 职责 |
|---|---|---|
| install / activate | 24-25 | `skipWaiting()`；`clients.claim()`。 |
| `SW_DIR` / `PREFIX` | 27-28 | 自身目录；`SW_DIR+"http/"`。 |
| `parseTarget(url)` | 31-40 | `<base>/http/<port>/<path>?query` → `{port, path}` 或 null。 |
| `pending` | 42 | Map id → ctx `{finish, controllerRef, chunks, resolved, claimed, workerId, closed}`。 |
| `message` listener | 45-93 | 处理 `guest-proxy-resp`：error→502；status+body→定长 Response；status 无 body→旧流式；done/chunk。 |
| `findGatewayClient()` | 96-105 | `clients.matchAll({type:"window",includeUncontrolled:true})` 找终端页。 |
| `seq` | 107 | 请求 id 自增。 |
| `proxyToGuest(event,target,url)`（SW 侧） | 108-147 | 找终端页（无→503）；收集头/体；30s 超时；`pending.set`；`client.postMessage({type:"guest-proxy",…})`。 |
| `fetch` listener | 149-154 | `parseTarget` 命中才 `respondWith(proxyToGuest(...))`。 |

### 11.6 `coi-serviceworker.min.js`（49 行）

| 符号/块 | 行 | 职责 |
|---|---|---|
| 来源注释 | 1-2 | coi-serviceworker v0.1.7（Guido Zuidhof 等）+ mini-coi（Andrea Giammarchi 等），MIT。 |
| 页面分支 | 4-9 | `currentScript`；`register(c.src,{scope:c.getAttribute('scope')\|\|'.'})`；`updatefound → reload`；`r.active && !s.controller → reload`。 |
| `CACHE_NAME` | 12 | `'cache-v1'`。 |
| install/activate | 14-15 | skipWaiting / claim。 |
| `fetch` listener | 16-48 | 过滤 only-if-cached；导航删缓存；GET 非导航查缓存；fetch；status 0/>399 原样；加 COOP/COEP/CORP；204 特判；GET 写缓存；返回 modifiedRes。 |

### 11.7 `index.html` 内联的网络/宿主相关函数与全局

| 名称 | 行 | 说明 |
|---|---|---|
| `setStatus` | 176-179 | 状态灯（booting/ready/failed）。 |
| `describeError` | 198-201 | 错误截断到 120 字符。 |
| `window.mountHostFolder` | 205-230 | 绑本地文件夹（`showDirectoryPicker` → `hostfs.attach`），返回 `"ok"`/中文。 |
| `window.unmountHostFolder` | 233-245 | `hostfs.detach()`（注释文案仍说写回，见 §6.3）。 |
| `postToProxySw` / `baseDir` / `proxyScope` | 291-299 | 回传 SW；scope 推导。 |
| SW message listener | 300-331 | `guest-proxy` → `proxyToGuest` → `guest-proxy-resp`。 |
| `randMac` | 393-396 | `02:` + 5 随机字节 hex。 |
| 模块级变量 | 170-172, 182-187 | `gateway/gatewayError`；`HOSTFS_TAG`/`hostfs`/`hostfsMounted`/`hostfsName`/`hostfsReadOnly`。 |

### 11.8 guest 侧网络/宿主相关脚本（`origin/initramfs` = cpio 内）

| 文件 | 与网络/宿主的关系 |
|---|---|
| `init` | 配 `eth0` `10.0.2.15/24`、默认路由 `10.0.2.2`、`nameserver 10.0.2.2`；启 `blog`、`httpd -h /var/www/html`；`/dev/hvc0` 上 shell。 |
| `bin/jsexec` | POST JS 到 `10.0.2.2:20728`（`JSEXEC_HOST/PORT` 可覆盖）。 |
| `bin/mount_host` / `bin/umount_host` | jsexec 调 `window.mountHostFolder/unmountHostFolder` + `mount/umount -t virtiofs hostfs /mnt/host`。 |
| `bin/connector` | jsexec 调 `showLocalSdp()/connectToPeer(token)`；解析 token 与 `P2P_LOCAL_IP=`；`ip addr/route` 配本机 IP；打印人肉信令指令。 |
| `bin/open` | jsexec 里 `window.open('https://mabbs.github.io'+aurl)`。 |
| `bin/fetch_articles` | jsexec 里 `fetch('https://mabbs.github.io/search.json')` 并格式化。 |
| `bin/comment` | `wget` 取 GitHub API JSON（带 Authorization Basic 头——**注意：该令牌是写死在脚本里的公开客户端凭据**，见 `bin/comment` 的 `AUTH='Basic …'`；initramfs-analyst 会详细覆盖），再用 jsexec 解析。 |
| `bin/about`、`bin/show`、`bin/list` 等 | `wget` 访问 `http://mabbs.github.io/...`、`http://raw.githubusercontent.com/...`，经网关 direct 代理出网。 |
| `var/www/html/*`、`cgi-bin/status.cgi` | guest 内 httpd 服务；经反向代理暴露为 `<base>/http/80/`。 |
| `bin/curl` | busybox wget 的 curl 风格包装（`-s/-v/-o/-I/-A/-H/-d` 等；**不是真的 curl**）。 |

> 完整的 25 个 initramfs 文件逐项分析见队友的 `initramfs.md`（task-1）；本节只列与网络/宿主桥相关的调用关系。

---

## 12. Git 演化：65 个 main 提交里的架构史

### 12.1 总览（`git log main` / `git rev-list --all`）

| 项 | 值 |
|---|---|
| `main` 提交数 | **65**（`2b876b2` 2026-07-20 21:50:34 +0800 → `37325d9` 2026-08-30 01:48:31 +0800） |
| 作者 | 全部 `Mayx <i@mayx.eu.org>` |
| 提交信息 | 60 × `update`；1 × `add p2p`（`54c062a`）；1 × `add vless`（`10248de`）；3 × `Revert "update"`（`d40fa63`、`71916fd`、`b2e399d`） |
| 活跃日期 | 21 个不同日期：7/20–7/30 密集（共 44 个），8/7–8/9、8/12、8/14–8/17、8/21、8/25、8/30 阶段性提交 |
| 文件数 | 根提交 38 个文件 → HEAD 53 个文件（新增 `fetch-network.js`、`sw.js`、`hostfs.js`、`webrtc-p2p.js`、`vless-gateway.js`、`vendor/{tcpip,tcpip-http,tcpip-wire,forge,linux}` 等；`dist/`、`vmlinux.wasm`、`package.json` 移入 `vendor/linux/`） |
| 孤儿分支 `origin/initramfs` | 16 个提交（`2e9bf85` 2026-07-29 "initramfs: add initramfs files" → `c5411a8` 2026-08-15 "update"），25 个文件，无共同祖先（`git merge-base` 失败）。main 的 `initramfs.cpio` 是这些脚本的 gzip cpio 快照；本文用 Python 解包 cpio 后对每个文本条目与 `git show origin/initramfs:<path>` 做 SHA-256 对比：**全部 SAME**（25 个文本文件 + 目录结构；busybox 为二进制也 SAME）。 |
| 全仓库对象 | `git rev-list --all --count` = 81（65 + 16）；pack 约 34.79 MiB。 |

### 12.2 架构分期时间线（按 `git log --reverse` 与关键 diff）

| # | 提交 / 日期 | 主题 | 关键事实（证据） |
|---|---|---|---|
| 1 | `2b876b2` 2026-07-20 | 初始骨架 | 38 文件：`index.html` + 上游 `coi-serviceworker.min.js`（带 `window.coi={coepCredentialless:()=>false}` 配置）+ xterm + vendored `@tombl/linux`（`dist/`、`vmlinux.wasm`、`package.json`）+ `initramfs.cpio` + `blockDevice(storage)`（8 MB 内存盘）+ `LICENSE/.nojekyll/README`。**无网络**。`git show 2b876b2:index.html`。 |
| 2 | `f4fdf51`→`b97c8e5` 7/21–7/22 | 跟随上游更新 | 多次更新 vendored linux（`dist/*`、`vmlinux.wasm`）；`d40fa63` 首次 Revert。 |
| 3 | `8bdc04a` 2026-07-22 | **fetch-network.js 诞生（手写栈）** | +814 行：手写 ARP/IPv4/TCP（三次握手、窗口、重传、挥手）/DNS 合成 IP/jsexec HTTP；头部明言"只实现了足以让客户机上网的最小协议栈""不依赖 dist，调用方传入 ethernetNetwork()"；index 删 `blockDevice`、加 `ethernetDevice(network)` 与网关选项（`gatewayIp:10.0.2.2, gatewayMac:[ca,fe,ba,be,07,28], syntheticIp:203.0.113.1, forceHttps:true, execPort:20728`）。此时 **HTTPS 不支持**。`git show 8bdc04a:fetch-network.js`、`8bdc04a:index.html`。 |
| 4 | `d6b537b`、`72d2ef8` 7/23 | 手写栈修补 | `d6b537b`：`evalJS` 改 async、`startExec` await，支持 `fetch(...).then(...)`；`72d2ef8`：TCP 重传上限 8 次、连接键从 `srcPort` 改为 `` `${srcPort}:${dstPort}` ``。 |
| 5 | `da46f9c` 2026-07-23 | **换 lwIP WASM + forge TLS** | 删除手写协议栈主体（-660），新增 `vendor/tcpip/*`（lwIP WASM 93,857 B + 2,176 行 wrapper）与 `vendor/forge/forge.js`（17,961 行；node-forge 1.4.0 + 本地 TLS 1.2 补丁 + 2 个 SHA256 CBC 套件）；引入双 tap 合成 IP、443 forge TLS→301、`fetch` 代理、`makeProxyHandler` 雏形；index 加 `cpus`。文件头长注释记录架构（见 §3.3）。 |
| 6 | `72ff22b` 7/23 | 性能 | `ChunkBuffer` 替代频繁 `appendBytes`/Uint8Array 重分配；`findHeaderEnd` 跨块找 `\r\n\r\n`（`git show 72ff22b`）。 |
| 7 | `11ea119` 7/23 | **@tcpip/http + llhttp wasm** | 新增 `vendor/tcpip-http/*`（`http_parser.wasm` 56,324 B、`createHttp`）与 `vendor/tcpip-dns`（375 行）；fetch-network 重写（+254/-372）：不再手写 HTTP 解析，改用 `http.serve` / `http.fetch`；此后（直到现在）80/20728 服务端、反向代理客户端都走 `@tcpip/http`。 |
| 8 | `6a5a70f`、`02a553a`、`71916fd` 7/24 | 请求体/中止信号反复 | `6a5a70f` 把流式请求体缓冲为 `Uint8Array`（duplex 兼容）；`02a553a` 改回流式 + `x-fetch-abort` 自定义信号；`71916fd` Revert。最终以缓冲版本为准。 |
| 9 | `79b7726` 2026-07-24 | **反向代理 SW 诞生** | 新增 `sw.js`（154 行，一次性定型）；`fetch-network.js` +253/-13（266 行变更）：`proxyToGuest` 手写 HTTP/1.1 请求与响应解析（含 chunked 解码）、网关自动学习 `gw.guestIp`、`_guestIpExplicit`；index +88：SW 注册、message 监听、`postToProxySw`、baseDir 推导。 |
| 10 | `e5d19e4`、`efdcd4f` 7/24 | 反向代理简化 | `e5d19e4` 删掉手写 HTTP 解析（-195/+87），复用 `gw._http.fetch` + `withTimeout(10s)` + `readBody(2s idle)`；`efdcd4f` 响应头从白名单 `keep` 改为黑名单 `drop`。 |
| 11 | `c299f74` 2026-07-26 | COI 缓存 | `coi-serviceworker.min.js` 加 `cache-v1`：GET 非导航命中缓存、导航清缓存、缓存带 COOP/COEP 的 clone（+28/-6）。此前 `cb7648a` 已从上游 coi 换成 mini-coi。 |
| 12 | `ec3136b`→`484492e` 7/27 | **DoH 方案两版** | `ec3136b` 加 DoH JSON `/resolve`（`vendor/tcpip-dns` 编码 TXT/PTR/CNAME/NS/MX 等）；`0c53ce1` 删 `vendor/tcpip-dns`（-405），改为直接把整段 DNS wire 按 RFC 8484 GET `?dns=base64url` 发 `dns.mayx.eu.org/dns-query` 并原样返回（+126/-86）；`b1f6a38` 加 8s 超时；`753e804` 加 ReadableStream→async iterator 适配器修 UDP socket 遍历；`484492e` 重写 `getQuestionEndOffset/extractQuestionSection` 正确处理 EDNS0/OPT 与压缩指针。 |
| 13 | `ba9f46d`→`a7ccf0b` 7/29–7/30 | guest 功能扩展 | 主要是 vendored linux 更新 + `initramfs.cpio` 多次迭代（对应 `origin/initramfs` 7/29–7/30 的 busybox/脚本改动）；index 小改。 |
| 14 | `3663594`→`a2e45a4` 2026-08-07 | **vendored 重组 + fs 设备** | `a2e45a4` 把 `dist/`、`vmlinux.wasm`、`package.json` 移入 `vendor/linux/`，README 从上游包说明改为项目一句话；新增 `vendor/linux/dist/virtio/fs.js`（virtio-fs/FUSE，deviceId 26）。 |
| 15 | `08c5a6f` 2026-08-07 | **hostfs 初版（缓存写回）+ mount_host** | 新增 `hostfs.js` 796 行：内存可增长缓冲区、`dirtyNodes`、`flush/fsync/release/detach` 整篇写回、`STAT_TTL_MS=300`、`pagehide` flush；index 加 `fileSystemDevice(hostfs.fs,{tag:"hostfs",cache:true})`、`window.mountHostFolder/unmountHostFolder`；initramfs 加 `mount_host/umount_host`。 |
| 16 | `9d425b4`、`fb71b49`、`d0be956` 2026-08-08 | **hostfs 重写为直写** | `9d425b4` 重写 `hostfs.js` 为 `BrowserFS`（+546/-688），删 index `pagehide` flush；`fb71b49` 暂删 `flush/fsync/statfs`，`d0be956` 加回空 `flush/fsync`（因设备要求有 write/create 必须提供）。 |
| 17 | `54c062a` 2026-08-15 | **add p2p** | 新增 `webrtc-p2p.js`（273 行）；`connector` 进 initramfs；index 加 `randMac()`（网关 MAC 随机化防 L2 撞车）、`window.__netdev=network`、`import "./webrtc-p2p.js"`。 |
| 18 | `b4902e0`、`a4fc3d1`、`5540d40` 8/15–8/17 | P2P 迭代 | `b4902e0` 加 `resetP2p` 自动复位/失败清理；`a4fc3d1` answerer 立即返回 answer token 不等 DC、`ondatachannel` 统一挂 `attachBridge`、移除 `window.resetP2p`；`5540d40` 改为 `initP2p(network,gateway)` 注入（不再用 `window.__netdev`）、`gateway.guestIp=myIp; _guestIpExplicit=true`、`connectedInfo` 不再附 `P2P_LOCAL_IP`。 |
| 19 | `d559454` 2026-08-21 | fetch-network 清理 | 移除 `x-fetch-abort` 注入机制、`concatBytes/indexOfBytes/CRLF*` 等旧字节工具；简化 `makeProxyHandler` 与 `serveTlsConn` 签名（-137/+53）。 |
| 20 | `10248de` 2026-08-25 | **add vless（初版）** | 新增 `vless-gateway.js` 1,052 行（`VlessTunnel/TunnelManager/VlessNat` 手写 NAT + 协议 codec）、`vendor/tcpip-wire.js` 910 行；`fetch-network.js` 加 `_vlessIntercept/_natUntranslate` 钩子、`dnsOverDoh`、`_vlessMode`、`_stopProxy/_stopDns`；index 挂 `window.switchToVless`。 |
| 21 | `37325d9` 2026-08-30 | **终版更新：LwipNat + 切回 direct + 端口修复** | `vless-gateway.js` 605+/683-：删手写 `VlessNat`，新增 `LwipNat`（DNAT+splice）；`switchBackToDirect`；`fetch-network.js` +68/-18：重写 `buildUpstreamUrl`（Host 端口优先）、`handleDnsQuery` 导出且 A 在 VLESS 模式走 DoH、`sendOut` 挂 `_natUntranslate`、`_injectToLwip`、`_startDns`、`gw.close` 修 `dnsServer→gw._dnsServer`（仍留 `stopTlsAccept` 未定义）、`handleDnsQuery` 的 A 分支；index 挂 `window.switchBackToDirect`。 |

### 12.3 新增文件 / 关键改动归属（pickaxe 摘要）

| 文件/特性 | 首次出现提交 | 备注 |
|---|---|---|
| `.nojekyll`、`LICENSE`、`README.md`、`coi-serviceworker.min.js`、`index.html`、`initramfs.cpio`、`vendor/xterm/*` | `2b876b2` | 初始 38 文件之一。 |
| `fetch-network.js` | `8bdc04a`（814 行手写栈） | `da46f9c` 换 lwIP；`11ea119` 换 @tcpip/http；`79b7726` 加 proxy；`10248de` 加 VLESS 钩子；`37325d9` 终版。 |
| `vendor/forge/forge.js`、`vendor/tcpip/*` | `da46f9c` | forge = node-forge 1.4.0 + 本地 TLS 1.2 补丁 + 新增 0x003C/0x003D 两个 SHA256 CBC 套件（详见 runtime.md §8）；tcpip = lwIP WASM。 |
| `vendor/tcpip-http/*` | `11ea119` | llhttp wasm + `createHttp`。 |
| `vendor/tcpip-dns/index.js` | `ec3136b` | 同日 `0c53ce1` 删除（仅存 1 天）。 |
| `sw.js` | `79b7726` | 之后未再修改（154 行恒定）。 |
| `vendor/linux/*` 重组、`virtio/fs.js`（设备侧） | `a2e45a4` | `dist/`、`vmlinux.wasm`、`package.json` 迁入；新增 fs。 |
| `hostfs.js` | `08c5a6f`（796 行缓存写回） | `9d425b4` 重写直写；`fb71b49`、`d0be956` 小改。 |
| `webrtc-p2p.js` | `54c062a`（273 行） | `b4902e0`、`a4fc3d1`、`5540d40` 迭代到 285 行。 |
| `vendor/tcpip-wire.js`、`vless-gateway.js` | `10248de` | `37325d9` 重写 NAT 层。 |
| `randMac` / 网关 MAC 随机 | `54c062a` | 之前固定 `ca:fe:ba:be:07:28`（更早 index 传数组）。 |
| `gateway.guestIp` 自动学习 | `79b7726` | 配合反向代理；`5540d40` P2P 时显式化。 |
| `gw._startDns` / `switchBackToDirect` | `37325d9` | 此前 VLESS 是单向切换。 |
| DoH RFC 8484 wire | `0c53ce1` | `ec3136b` 的 JSON `/resolve` 方案同一天被替换。 |
| COI 缓存 `cache-v1` | `c299f74` | `cb7648a` 换 mini-coi。 |

### 12.4 注释里记录的"旧实现 bug"与修复（作者自己留下的考古证据）

这些是很好的"物件铭牌"素材——每个都对应一次真实踩坑：

| 现象/旧 bug | 修复 | 证据 |
|---|---|---|
| 手写 TCP 栈连接键只用 `srcPort`，不同目标同源端口串连接；重传无上限。 | 键改 `srcPort:dstPort`；重传 >8 次清理连接。 | `git show 72d2ef8` |
| jsexec 不能执行 `fetch(...).then(...)`（返回 `[object Promise]`）。 | `evalJS` 改 async 并 await thenable。 | `git show d6b537b`；`fetch-network.js:78-86` |
| 手写栈不支持 HTTPS；重写后 HTTPS 无法解析 TLS。 | 引入 forge TLS 终结 + 301 到 http；上游由浏览器 fetch 做真实 TLS。 | `da46f9c` |
| 流式请求体在 Chrome/undici 需要 `duplex:"half"` 否则 502。 | 缓冲请求体成 `Uint8Array`（中间一度改流式又 revert）。 | `6a5a70f`、`02a553a`、`71916fd`；`fetch-network.js:157-165` |
| MessageChannel 转移端口/BroadcastChannel 在 SW↔页面不可靠 → 收不到回音、503 超时。 | 标准 `client.postMessage` + `registration.active.postMessage`，普通对象按 id 配对。 | `sw.js:9-15`；`index.html:287-288` |
| 反向代理流式 body 的 `done` 在三段链路竞态导致浏览器转圈；guest keep-alive 不关连接导致 until-close 挂起。 | 页面整体缓冲 body + 强制 `Connection: close` + 2s idle；SW 定长 `new Response(body)`；30s 兜底。 | `sw.js:5-7, 58-66`；`fetch-network.js:404-411, 423-425, 489-506`；`index.html:321-323` |
| 响应头白名单漏掉新头。 | 改黑名单 `drop` 四项。 | `efdcd4f`；`fetch-network.js:175-183` |
| DoH JSON 方案需要自己编码各记录类型，复杂且易错。 | 删除 `vendor/tcpip-dns`，整段 wire 发 RFC 8484 DoH 原样转发。 | `ec3136b`→`0c53ce1` |
| DoH 无超时导致单查询永久挂起。 | 8s `AbortController`。 | `b1f6a38`；`fetch-network.js:247-264` |
| `stack.udp` 的 `socket.readable` 是标准 ReadableStream，没有 `[Symbol.asyncIterator]`，`for await` 抛 `undefined is not a function`。 | 加 `c()/m()` 适配器先 `getReader()` 再 async generator。 | `753e804`；`fetch-network.js:357-371` |
| DNS 查询带 EDNS0/OPT 时，把整段 query 拼到应答里破坏报文；压缩指针处理不对。 | `getQuestionEndOffset` + `extractQuestionSection` 只取 Question。 | `484492e`；`fetch-network.js:209-234` |
| DNS 并发 `writer.write` 触发 `TypeError: Stream locked/busy`。 | Promise 链 `writeChain` 串行写。 | `fetch-network.js:381-385` |
| Hostfs 初版内存写回在页面崩溃/关闭时可能丢数据（仅 `pagehide` flush）。 | 重写为每次 write 直写落盘。 | `9d425b4`；`hostfs.js:370-399` |
| 有 `write/create` 却缺 `flush/fsync` 不符合设备契约。 | 加回空实现。 | `fb71b49`→`d0be956`；`hostfs.js:395-399` |
| 两台实例在同一个 L2 隧道里网关 MAC 固定相同会撞。 | `randMac()` 随机；并过滤对网关 IP 的 ARP。 | `54c062a`；`index.html:392-400`；`webrtc-p2p.js:105-113` |
| P2P answerer 等 DC 打开才返回 answer token，导致 shell 迟迟拿不到 IP；失败无法重来。 | answerer 立即返回 token；`resetP2p` 自动复位；重试先清理旧 pc/端口。 | `b4902e0`、`a4fc3d1`；`webrtc-p2p.js:192-201, 241-265` |
| VLESS 初版 `_stopDns`/`_stopProxy` 停掉本地服务后无法切回；`_startDns` 只出现在注释。 | 终版不再停 DNS/代理，改用 `_vlessMode` 切换 DNS 行为；补 `_startDns`/`switchBackToDirect`；删 `_stopProxy`。 | `37325d9`；`fetch-network.js:732-749`；`vless-gateway.js:959-972` |
| `gw.close()` 里 `dnsServer.close()` 引用不存在变量，严格模式抛 ReferenceError 被空 catch 吞掉，导致后面 `tlsListener/port/tap` 清理全跳过。 | 改为 `gw._dnsServer`；但 `stopTlsAccept()` 仍是同类遗漏（见 §3.10）。 | `37325d9`；`fetch-network.js:755-768` |
| `buildUpstreamUrl` 剥掉 Host 端口再用监听端口补，导致 `example.com:8080` 静默变 `https://example.com/api`。 | Host 端口优先，按 scheme 标准端口省略；支持 `[::1]:8080`。 | `37325d9`；`fetch-network.js:50-76` |
| VLESS 响应头每条消息都剥 → 首字节 0x00 的二进制载荷被误删（SSH-2/MySQL），1–2 字节载荷被误判 EOF。 | 只在首条消息剥一次 `gotRespHeader`；首条仅响应头时直接 return 不当 EOF。 | `vless-gateway.js:86-107` |
| 手写 NAT 要自己维护 TCP 状态/校验和/选项，脆弱；VLESS 初版 `VlessNat` 手写状态机。 | 终版 `LwipNat` 借 lwIP：DNAT+splice，TCP 由真栈负责。 | `37325d9`；`vless-gateway.js:343-346, 554-890` |
| 反向代理手写 HTTP 解析（chunked/头/超时）代码长且易错。 | 复用 `gw._http.fetch`（llhttp wasm），页面侧只做头过滤与 body 缓冲。 | `e5d19e4`；`fetch-network.js:404-509` |

### 12.5 提交数分布（按日期）

| 日期 | 提交数 | 日期 | 提交数 | 日期 | 提交数 |
|---|---|---|---|---|---|
| 07-20 | 1 | 07-25 | 3 | 08-07 | 5 |
| 07-21 | 2 | 07-26 | 1 | 08-08 | 5 |
| 07-22 | 5 | 07-27 | 7 | 08-09 | 1 |
| 07-23 | 6 | 07-29 | 7 | 08-12 | 1 |
| 07-24 | 8 | 07-30 | 4 | 08-14 | 1 |
| | | | | 08-15 | 3 |
| | | | | 08-16 | 1 |
| | | | | 08-17 | 1 |
| | | | | 08-21 | 1 |
| | | | | 08-25 | 1 |
| | | | | 08-30 | 1 |

> 总计 65；7/20–7/30 共 44 个（约 68%）。前 11 天把完整系统从 0 做到 1（网络/反向代理/DoH/COI）；8 月主要加 hostfs、P2P、VLESS 三大能力，其中 8/25 与 8/30 两次提交是 VLESS 的"初版→重写"。

---

## 13. 仓库元数据：README / LICENSE / .nojekyll / SPDX

| 文件 | 内容/事实 | 备注 |
|---|---|---|
| `README.md`（1 行，129 B） | `# Mayx's Blog Terminal` + 换行 + `[Mayx's Blog](https://mabbs.github.io) Terminal, Powered by [tombl/linux](https://github.com/tombl/linux).` | 初版是上游 `@tombl/linux` 的包说明；`a2e45a4`（8/7）迁 vendor 时替换为项目说明；`9d425b4` 仅补句点。 |
| `LICENSE`（24 行，1,227 B） | MIT，`Copyright (c) contributors`。开头两行沿用上游模板："This license applies to the TypeScript and JavaScript source code in this package. The bundled Linux kernel artifact retains the license identified in README.md." | 与 `vendor/linux/LICENSE` **字节相同**（`cmp` 通过）；自 `2b876b2` 未改（`git log -- LICENSE` 仅一条）。根目录现已无 `package.json`，文案里的"this package/README.md"是迁移遗留；但实质许可清楚：JS 代码 MIT（各文件 SPDX `MIT`；`coi-serviceworker.min.js` 头部为双 MIT 来源注释），`vmlinux.wasm` 仍 GPL-2.0-only WITH Linux-syscall-note（`vendor/linux/README.md`）。 |
| `.nojekyll`（0 B） | 空标记文件 | GitHub Pages 看到它就跳过 Jekyll 构建、原样发布仓库文件；否则下划线开头/特殊目录可能被 Jekyll 忽略，WASM/JS 资产分发不可靠。自 `2b876b2` 未改。 |
| 各 JS 文件 SPDX | `fetch-network.js`、`vless-gateway.js`、`webrtc-p2p.js`、`hostfs.js`、`sw.js`：`// SPDX-License-Identifier: MIT`；`coi-serviceworker.min.js`：`/*! coi-serviceworker v0.1.7 … MIT */` + `mini-coi … MIT`；`vendor/tcpip-wire.js` 无 SPDX 头（路径注释起首）；`vendor/tcpip/*` 等为第三方打包。 | 见各文件第 1 行。 |

---

## 14. 给 3D 桌面/网站用的"物件 → 真实功能"映射建议

> 原则：每个物件都能指回真实函数与行号；动效演示"数据真的那样走"，不要发明不存在的机制（尤其别画 XOR/自定义加密、别画 hostfs 甩卖缓存、别画 STUN 服务器）。

| 桌面物件 | 对应真实组件（证据） | 可动画的机制（全部有据） | 一句话标签（中文） |
|---|---|---|---|
| **门牌/信箱「203.0.113.1」** | `syntheticIp`；`buildSyntheticA`（`fetch-network.js:301-318`）；`index.html:401` | 任何域名 A 查询都吐出同一 IP；门牌后隐藏真实目标，只从 `Host` 头分诊（`makeProxyHandler` 143-146）。 | "所有网站都住这里，靠 Host 分诊" |
| **双面网关路由器（tapA/tapB）** | `createTap` ×2（`fetch-network.js:649-655`）；`vendor/tcpip` lwIP WASM（`tcpip.wasm`；100ms 轮询 `process_queued_packets`） | 插上 tapB（203.0.113.1）→ 假 IP 亮灯，SYN 得到 SYN-ACK；拔掉 tapB → 包静默消失（§10.1 实测）。 | "第二块网卡是假 IP 的通行证" |
| **分拣台/传送门（fetch 代理）** | `makeProxyHandler`（141-190）；`buildUpstreamUrl`（54-76）；`fetchWithFallback`（88-109）；`wrapBodyForAbort`（113-132） | guest 明文请求 → 从 Host 还原 `https://…` → 浏览器 `fetch` → 响应流回；直连失败时自动改走 CORS 代理；guest 断开则 abort 上游。 | "把 HTTP 请求变成浏览器的 fetch" |
| **旋转门 + 自签证书印章（443 TLS）** | `serveTlsConn`（516-602）；`generateTlsCert`（32-48）；`forge.js:14796-14830` + TLS 1.2 补丁（runtime.md §8）；`forceHttps`（`index.html:402`） | guest 敲门（TLS 握手，forge 自签 RSA-2048）→ 门内读出 Host → 塞一张 301 车票指向 `http://` → 到 80 号门后又被 `forceHttps` 升级成 `https://` 从浏览器出门。 | "进门脱外套，出门穿浏览器牌防弹衣" |
| **黄页/电话亭（DNS + DoH）** | `startDnsServer`（374-402）；`handleDnsQuery`（341-354）；`forwardViaDoh`（247-264）；`buildSyntheticA/buildEmpty/buildServfail`（301-338） | A → 小黄页直接写 203.0.113.1（TTL 60）；AAAA → "查无 IPv6"；MX/TXT… → 拨 DoH 电话 `dns.mayx.eu.org/dns-query?dns=…`；VLESS 模式下 A 也改拨 DoH 拿真实 IP。 | "查 A 记录？都去 203.0.113.1" |
| **对讲机/后门小窗（jsexec）** | `execHandler`（193-200）；`evalJS`（78-86）；`execPort:20728`（`index.html:403`）；`bin/jsexec`、`bin/mount_host`、`bin/connector`、`bin/open` | guest 里的 wget 把一行 JS POST 到 10.0.2.2:20728 → 宿主页面 eval → 弹文件夹选择器/开窗口/生成 SDP/切 VLESS → 文本回流到终端。 | "Linux 对宿主喊话：帮我点一下" |
| **NAT 转盘/分拣滑槽（LwipNat）** | `LwipNat`（`vless-gateway.js:554-890`）：`handleFrame`（626）、`_handleTcp`（651）、`_serveTcp`（705）、`_udpOut`（820）、`untranslate`（858）；`rewriteFrame`（490-548） | guest 发往真实 IP:port 的帧 → 改写成 `10.0.2.2:natPort`（转盘拨到 20000–60000）→ lwIP 终结 → 拼到一条 WSS → 回程反向改写源 IP:port。可高亮"端口映射表"和 TCP options 原样保留。 | "左边假地址，右边真地址，中间 lwIP 分拣" |
| **wss 隧道口/UUID 身份卡（VLESS）** | `VlessTunnel`（35-151）；`TunnelManager`（156-177）；`buildVlessHeader`（251-264）；`switchToVless`（905-956） | 每 guest 连接拉一条 WSS；首条消息 = VLESS 头（`00 \| UUID \| 00 \| cmd \| port \| atyp \| addr`）；首条回包剥 2 字节响应头；空数据单元 = EOF；建连失败 500ms→…→8s 重试 6 次。 **不画自定义加密/XOR**；可画"UUID 身份证塞进 TLS 信封"。 | "浏览器 TLS 信封里的一张 UUID 身份证" |
| **一根网线 + 两张纸条（P2P）** | `initP2p`（15）；`showLocalSdp`（204）；`connectToPeer`（229）；`makeToken/parseToken`（166-174）；`attachBridge`（116-143）；`connector` | 纸条 = base64(gzip({sdp,role,ip})) 人工传递；插上网线（`network.addPort`）；DataChannel 不可靠无序；ARP 去网关的请求被滤掉；帧指纹 1s 防回环。 | "靠传纸条交换 SDP，再把 DC 当网线" |
| **带 1 秒沙漏的透明文件夹（hostfs）** | `hostfs.js` `BrowserFS`；`fileSystemDevice(...,{tag:"hostfs",cache:true})`（`index.html:425`）；`virtio/fs.js:471-472, 1015-1016`；`mount_host` | 点 `mount_host` → jsexec 弹选目录 → `mount -t virtiofs hostfs /mnt/host`；`echo hi > /mnt/host/a.txt` 时每次 write 走 `createWritable({keepExistingData:true})→seek→write→close` 直写磁盘；`cache:true` 只是目录/属性记忆 1 秒。 | "直写磁盘，不攒缓存" |
| **传达室小窗（sw.js）** | `sw.js` `parseTarget`（31-40）、`proxyToGuest`（108-147）、message（45-93）；页面 `proxyToGuest`（`fetch-network.js:455-509`）；`index.html:283-336` | 地址栏 `/http/80/` → SW 敲窗递纸条 `{type:"guest-proxy", id:"r1", request}` → 终端页用 lwIP 连 guest `10.0.2.15:80` → 把整包 body 塞回 `guest-proxy-resp` → SW `new Response(body)`。可演示 10s/2s/30s 三层计时。 | "浏览器要看 VM 里的网页，先找传达室" |
| **门禁闸机/双封条（COI SW）** | `coi-serviceworker.min.js:4-48`；`index.html:142, 338-343` | 首次访问：注册 → 激活 → 自刷新 → 给同源响应盖 `COOP: same-origin` + `COEP: require-corp` + `CORP: cross-origin` → `crossOriginIsolated` 亮绿灯 → WASM 多线程启动；GET 缓存 `cache-v1`，导航清空。 | "没有两张封条，内核不开机" |
| **交换机（ethernetNetwork）** | `vendor/linux/dist/virtio/net.js:31-74, 103-170`；`index.html:390, 422` | 学习源 MAC→端口；未知/广播泛洪；guest NIC、网关、P2P 桥三个端口。可画 MAC 学习表随帧更新。 | "页内小型学习交换机" |

**不存在的物件（避免误导）**：XOR 加密机、Shadowsocks 插件、STUN/TURN 服务器、DHCP 服务器、独立 DNS 服务器进程（在网关 lwIP 内）、hostfs 写缓存/脏页队列（终版没有）、VLESS mux 复用器（未实现）、/dev/jsexec 设备（前身，不在本仓库历史中）、真正的 curl（guest 里是 wget 包装）。

---

## 15. 遗留缺陷、注释/实现出入与开放问题

### 15.1 静态核对发现的遗留问题（按严重度/确定性）

| # | 位置 | 问题 | 影响/建议 |
|---|---|---|---|
| 1 | `fetch-network.js:729, 763` | `stopTlsAccept()` 从未定义；`tlsListener` 为局部变量且 `close()` 访问不到。`try/catch` 吞掉 ReferenceError。 | `gw.close()` 不会关闭 443 accept loop；端口/tap 清理部分泄漏。与 759-762 注释声称的"清理已修"不符。若页面生命周期内会重建网关（当前没有），会残留旧 listener。 |
| 2 | `fetch-network.js:279-282` vs `341-354` | `dnsOverDoh` 注释称所有类型统一转发，但 VLESS 模式下 AAAA 仍 `buildEmpty`。 | 实际效果（强制 IPv4）对当前单栈网关合理；注释更新即可。 |
| 3 | `sw.js:5-7`、`index.html:321-323`、`fetch-network.js:489-492` | SW 头注释仍描述"流式 postMessage 回 SW"；终版页面已改为一次性 body（legacy chunk 分支保留）。 | 功能正确；文档/代码有历史层。`workerId` 页面不发送，legacy 多页保护有空档（`undefined!==undefined` 为 false）。 |
| 4 | `index.html:232, 239` | hostfs 注释/错误文案仍说"卸载时把内存里的改动写回本地磁盘"；8/8 重写后 `detach` 只解绑、无内存改动。 | 文案误导；建议改"解绑本地文件夹"。 |
| 5 | `vless-gateway.js:735-736` vs `156-172` | `LwipNat._serveTcp` 覆盖 `tunnel.onDown`；`TunnelManager` 的 `tunnels.delete`/`onTunnelDown` 永不触发；`onTunnelDown` 从未赋值。 | 死隧道对象留在 `tunnels` Set 直到 `stop()`/换 manager；内存增长与连接数成正比。无功能错误。 |
| 6 | `webrtc-p2p.js:136, 124` | `peerMac` 从所有 DC 入向帧的源 MAC 学习，包括对端网关广播帧（ARP who-has 对端 guest 等）→ 可能短暂把 `peerMac` 改成对端网关 MAC，导致本端发往对端 guest 的单播被桥丢弃，直到对端 guest 再来一帧。 | 潜在竞态（未实测）。建议只从"源 MAC 已是已学习 guest MAC"或从非网关 MAC 学习，或按源 MAC 维护集合。 |
| 7 | `webrtc-p2p.js:270-272` vs `connector` | offerer 撞 IP 时页面重生 `myIp`，但不输出 `P2P_LOCAL_IP=`、不更新 `gateway.guestIp`；shell 收不到新 IP。 | 1/251 撞车场景下 guest IP 与页面认知不一致。建议返回新 `P2P_LOCAL_IP=` 或避免在 answer 阶段改。 |
| 8 | `webrtc-p2p.js:27-28, 141`；`vless-gateway.js:161, 168`；`fetch-network.js:734-736` | 死代码/死钩子：`b64e/b64d`；`connectedInfo` 在 `onopen` 仅 `console.log`；`_stopDns` 无调用；`TunnelManager.onTunnelDown` 不用。 | 不影响主流程；说明是多轮迭代的沉积层。 |
| 9 | `fetch-network.js:60-74` 注释示例 | `curl http://example.com:8080/api` 在最终拓扑（仅监听 80/443）会先被 lwIP RST，到不了 `buildUpstreamUrl`；该函数修复只在 Host 头带端口且连接落在 80/443 时生效。 | 注释里的动机例子与迁移到 lwIP 后的端口限制不完全一致；单测/复用 handler 场景仍正确。 |
| 10 | `hostfs.js:616-622` vs `create/write/setattr` | `readOnly` 只在 `access()` 检查；`create/write/setattr/rename/unlink` 本身不查 `#readOnly`（依赖设备先调 `access` 或 FSA 抛 `NotAllowedError`）。`attach` 用 `queryPermission/requestPermission` 降级路径；实际 `showDirectoryPicker({mode:"readwrite"})` 一般直接 granted。 | 只读场景可能靠 FSA 兜底；建议所有写方法显式 `if (this.#readOnly) throw EACCES`。 |
| 11 | `hostfs.js` 写入性能 | 每次 `write` 都 `createWritable({keepExistingData:true})` → 整文件 swap/拷贝 → close；大文件或大量小写会明显慢于 8/7 的内存缓冲版；`flush/fsync` 为空。 | 这是 8/8 有意的取舍（简单/直写）；可在桌面物件上标注"直写，无缓存"。 |
| 12 | `index.html:203-219` | `showDirectoryPicker` 通常需要用户激活；jsexec 的 eval 不是手势；`mount_host` 提示用户点页面。 | 真实浏览器可能报 `SecurityError`；属 UX/浏览器策略风险，不是逻辑错误。 |
| 13 | `index.html:280,372` | `window.onresize` 被覆盖；`372` 的版本未直接调 `resizeConsole`（依赖 fit 触发 `term.onResize`）。 | 实际可用；小冗余。 |
| 14 | `bin/comment`（cpio / origin/initramfs） | 在公开脚本里硬编码 `AUTH='Basic …'`（GitHub 令牌）。 | 凭据公开暴露（即便是低权限只读令牌），应由 initramfs 分析报告强调并建议撤销/换方案。 |
| 15 | `LICENSE` | 文案仍称"this package / README.md"，与已变为终端应用的根仓库不符。 | 法律文本可保留；可在网站注明实际许可。 |
| 16 | `index.html` 注释/文档 | `fetch(vendor/linux)` 头注释说 `new consoleDevice(stdin, stdout)` 等旧 API；实际代码用函数式 `consoleDevice(stdin, stdout)`。 | 上游包文档/示例更新，无功能影响。 |

### 15.2 开放问题（本报告未能从仓库内证实，建议网站标注"未验证/设计如此"）

1. **真实 VLESS 服务端兼容性**：`VlessTunnel` 用浏览器 `WebSocket`，无法自定义 `Host`/`User-Agent`/early data；`proxy.mayx.eu.org` 的 WS 路径、是否要求 `?ed=`、是否支持 UDP ASSOCIATE/0x02 命令、是否启用 mux，仓库里没有服务端配置；`10248de` 注释称"已对 proxy.mayx.eu.org 实测验证"一条 WS 一个流，但 UDP 是否实测未知。`wss://` URL 与 UUID 均由用户在运行时提供，不在仓库中（无硬编码 VLESS 服务器或 UUID；`grep` 只有注释里的域名示例）。
2. **forge TLS 与 busybox 1.38 的实际握手**：本地补丁实现了 TLS 1.2（P_SHA256 等）并新增 0x003D/0x003C 套件（注释"兼容 busybox"），但本报告未在真实浏览器跑 busybox wget；Node 探针只验证了套件存在与证书生成、TLS 版本常量。TLS 记录层分片、session ticket、SNI、证书算法/RSA 密钥交换的实际握手边界未验证。
3. **`@tcpip/http` 对 HEAD/204/304/1xx/Upgrade/100-continue、分块上传、并发 pipelining 的完整覆盖**：本报告只验证了它作为代理服务端/客户端的常规路径与 bundle 结构；`proxyToGuest` 明确缓冲 body，不支持流式/SSE/WebSocket。
4. **P2P 真实浏览器连通性**：mDNS 混淆候选、不同浏览器（Chrome/Safari/Firefox）对 `CompressionStream`、不可靠 DataChannel 的支持、LAN AP 隔离等未测试；`maxRetransmits:0` 在部分浏览器与 `ordered:false` 组合的互操作性属标准行为，未实测。
5. **COI SW 在 GitHub Pages 子路径部署**：scope `.` 相对脚本目录（`/linux/`）应正确；但 `cache-v1` 是全局同名（按 origin 共享 Cache Storage，scope 不影响 cache 名）；若同源下另有 SW/站点也用 `cache-v1` 可能冲突（本仓库只此一处）。`coi-serviceworker.min.js` 没传 `updateViaCache:"none"`，更新策略依赖默认。
6. **`vendor/tcpip` 的 lwIP 版本与 `MEMP_NUM_TCP_PCB=256`**：注释（`vless-gateway.js:353-354`）称 PCB 上限 256；本报告未从 wasm 二进制反汇编核实确切配置值，只核实了字符串含 `lwip/src/...` 与导出函数。
7. **VLESS 模式与 P2P 同时开启**：设计上互不干扰（§5.7），但未实测；若 P2P 对端 IP 被误设成非 10.0.2.x 或路由改变，可能被 `LwipNat` 拦截。`switchToVless` 不检查/不关闭 P2P 桥。

---

## 16. 附：最小记忆口诀

- **一个假 IP**：203.0.113.1；**两块 tap**：10.0.2.2 + 203.0.113.1；**四个本地服务**：80 fetch 代理、443 forge TLS→301、20728 jsexec、53 DNS/DoH。
- **去程**：guest → 交换机 → 网关端口 →（VLESS 拦截？）→ tapA → lwIP；**回程**：lwIP →（反向 DNAT？）→ 交换机 → guest。
- **出网三件套**：Direct = DNS 合成 + fetch；VLESS = DoH 真 IP + DNAT + 每连接 WSS；P2P = gzip SDP 纸条 + 不可靠 DC + 交换机端口 + 网关 ARP 过滤。
- **两个 SW**：COI 盖章（COOP/COEP/CORP + cache-v1）；代理传达室（scope `/http/`，postMessage 普通对象，10s/2s/30s，定长 body）。
- **一个文件夹**：FSA → BrowserFS（直写）→ virtio-fs（deviceId 26，tag `hostfs`，1s 元数据缓存）→ `/mnt/host`。
- **一条原则**：能读代码验证的绝不猜；注释与实现冲突时以 HEAD 代码为准并记录出入。

---

*报告完。机器可读摘要见同目录 `network-host.json`。*
