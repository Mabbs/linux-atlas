# mabbs-linux 运行时深潜：WASM Linux 内核、virtio、lwIP/llhttp、node-forge 与 xterm

> **分析对象**：`mabbs-linux/vendor/**`（仓库 `37325d9 update`，工作区 clean；vendor 最后一次变更是 `10248de add vless`）。
> **分析日期**：2026-12-15。**作者**：runtime-analyst（task-2）。
> **引用约定**：`路径:行号` 均相对于 `mabbs-linux/` 仓库根。`vendor/tcpip-http/dist/index.js`、`vendor/xterm/dist.js` 等为压缩/单行 bundle，行号之外另注符号名或字节偏移。对 `vmlinux.wasm`、`tcpip.wasm`、`http_parser.wasm` 的结论全部来自 Python 直接解析二进制（section / import / export / custom section / 字符串），不是从文件名猜测。
> **范围声明**：`index.html`、`fetch-network.js`、`hostfs.js`、`vless-gateway.js`、`initramfs.cpio` 属于站点根目录，不在本任务写入范围；本文只在“集成边界”一节引用它们，用来把 vendor 组件接回真实调用点。上游 `tombl/linux` 源码仅作为交叉验证，不冒充 vendored 证据。

---

## 0. 一页结论（TL;DR）

1. **这不是模拟器，是一颗真 Linux 内核编译成的 WebAssembly**：`vendor/linux/vmlinux.wasm` 大小 **4,324,823 字节**，内嵌 banner 为 `Linux version 7.1.5 (nixbld@localhost) (clang version 19.1.7, LLD 19.1.7) # SMP 1970-01-01 00:00:00 UTC`。自定义架构 `arch/wasm`（上游 `arch/wasm/Kconfig`：`MMU=n`、`SMP=y`、64 KiB 页、`HZ=100`、设备树 OF），不是 QEMU、不是 JSLinux 式解释器。`vendor/linux/package.json:2-5` 标明 `@tombl/linux` **0.0.0-5220715e**；GitHub API 核对该版本号对应上游 `tombl/linux` commit `5220715ed3f8d47cc11bdecaa009dde276d75221`（Thomas Stokes，2026-08-09，标题 `wasm: replace squashfs with EROFS (#51)`）。
2. **vCPU / 内核线程 = Web Worker**：主线程加载 `vmlinux` 并调用导出 `boot()`；内核通过导入 `kernel.spawn_worker` 让每个额外 CPU/线程在独立 Worker 中实例化**同一个 `WebAssembly.Module`**，所有实例共享**同一块 `WebAssembly.Memory`**（`shared: true`）。主线程 `vendor/linux/dist/index.js:278-336`；Worker `vendor/linux/dist/worker.js:336-411`。
3. **用户态也是 WebAssembly**：内核带 `arch/wasm/kernel/binfmt_wasm.c` 与 `remote_vm.c`，把 `\0asm` 文件当作可执行程序加载。`vendor/linux/dist/wasm.js:3-8` 只允许用户模块导入 `env.memory`、`linux.syscall`、`linux.get_thread_area`、`linux.copy_siginfo`；`worker.js:99-167` 实现 `compile_begin/compile_write/compile_end` 接收内核读到的 ELF-less WASM 字节并 `new WebAssembly.Module`。根目录 `initramfs.cpio` 里的 `/bin/busybox`（1,230,518 字节，magic `\0asm`）实测导入恰好是这 4 项（`env.memory min=135 max=65536 shared` + `linux.syscall/get_thread_area/copy_siginfo`），是“WASM 内核跑 WASM 用户态”的硬证据。
4. **virtio 不是 PCI，是 `virtio,wasm` 自定义传输**：设备树节点 `virtioN`（`compatible="virtio,wasm"`、`host-id`、`virtio-device-id`、`features`、`config`）描述设备；内核导入 6 个函数 `set_features/setup/reset/enable_vring/disable_vring/notify`，JS 侧以 **packed virtqueue**（64 字节对齐描述符表、间接描述符、AVAIL/USED 位）在共享内存上直接读写，通过内核导出 `trigger_irq(irq)` 回注中断。`vendor/linux/dist/virtio/core.js`。
5. **六种设备**：console (id 3)、entropy (id 4)、net (id 1)、block (id 2)、vsock (id 19)、virtio-fs/FUSE (id 26)。站点实际只接入了 **console、entropy、ethernet、可选 virtio-fs**（`index.html:419-426`）；block 与 vsock 是包自带能力但未在站点 `devices` 列表出现。
6. **`vendor/tcpip/tcpip.wasm` 是 lwIP**（93,857 字节）：二进制数据段含 `lwip/src/core/raw.c`、`lwip/src/netif/ethernet.c`、`lwip/src/core/ipv4/icmp.c`、`Bridge` 相关路径与 `LWIP_UINT32_MAX`、`lwipopts.h` 字符串；JS 侧 73 KB 的 `dist/index.js` 是 rollup 包，内含 `@bjorn3/browser_wasi_shim`、`@tcpip/transport`、`@tcpip/wire`、`@tcpip/dns`、`tcpip`，**唯一导出 `createStack`**。它运行在**浏览器页面**，不是 guest Linux 内的协议栈。
7. **`vendor/tcpip-http/http_parser.wasm` 是 llhttp（Node.js 的 HTTP 解析器）编译的 WASM**（56,324 字节）：含 llhttp 标志性错误串（`Expected HTTP/2 Connection Preface`、`Span callback error in on_version`、`Pause on CONNECT/Upgrade`、`Invalid method for HTTP/x.x request` 等），仅 4 个 `env` 导入回调、8 个导出。JS 包**唯一导出 `createHttp`**，返回 `{fetch, serve}`——只做**明文 HTTP/1.1**：`fetch` 拒绝非 `http:` 协议，`serve` 解析请求并序列化响应；**TLS 不在它里面**。
8. **`vendor/forge/forge.js` 不是原版 node-forge：它是 node-forge 1.4.0 的 esbuild 全量 bundle + mabbs 的 TLS 1.2 补丁**（584,581 字节，42 个 `node-forge/lib/*.js` 模块，入口 `forge-entry.js` 具名导出 `forge`）。证据：把 npm 上 1.3.1–1.4.5 各版本逐一用 esbuild 重打包再与 vendor 对比，1.4.0 最接近（规范化路径后仅 17 个 hunk）；其中 3 个是浏览器构建导致的 Node 分支死代码差异，**其余 14 个 hunk（+111/−18 行，净增 93 行）全在 `tls.js` 与 `aesCipherSuites.js`**：实现了官方至今仍为空壳的 TLS 1.2 能力——`prf_sha256`（P_SHA256 PRF）、TLS 1.2 Finished 的 SHA-256 handshake hash、`hmac_sha256` 记录 MAC、把 `TLS_1_2` 加入 `SupportedVersions`、修正版本协商、新增 `TLS_RSA_WITH_AES_128_CBC_SHA256`(0x003C) 与 `TLS_RSA_WITH_AES_256_CBC_SHA256`(0x003D) 两个套件；中文注释明言为 **busybox 1.38**（`CIPHER_ID1`/主推套件）。官方 npm 1.4.5 仍只有 TLS 1.0/1.1 与两个 AES-CBC-SHA1 套件，所以这是真正的本地补丁。站点用法：`fetch-network.js:19-48` 的二进制/PEM 编解码、SHA-256、默认每次加载生成 2048-bit RSA 自签证书；`fetch-network.js:559-600` 在 raw TCP 443 上跑 TLS 服务端握手，读出明文请求头后返回 `301 Moved Permanently` 到 `http://…`，交给 80 端口 HTTP 代理。补丁后 forge 共 4 个套件（2 个原版 SHA1 + 2 个新增 SHA256），`fetch-network.js:563-568` 把两个 SHA256 套件排在最前。**没有 ECDHE/ECDSA、AEAD（GCM/ChaCha20）、TLS 1.3**。
9. **`vendor/xterm` 是 @xterm/xterm 5.5.0 + @xterm/addon-fit 0.10.0 + @xterm/addon-webgl 0.18.0 的 esbuild 合包**（dist.js 561,010 字节，xterm.css 5,558 字节）。证据：`xterm.css` 与 npm `@xterm/xterm@5.5.0` 的 `css/xterm.css` 逐字节相同（仅缺末尾换行）；bundle 内 xterm 首个 webpack 模块 id 为 `4567`，与 5.5.0 一致（6.0.0 为 `2840` 且大得多）；addon-webgl 模块 id `965` 与 0.18.0 头一致；addon-fit 与 0.10.0 的 token 骨架仅差尾部 sourceMappingURL 注释。导出 `{FitAddon, Terminal, WebglAddon}`。仅用于渲染页面终端，与内核无直接耦合。
10. **vendor 总体量**：42 个文件、**5,920,455 字节**。其中 `vendor/linux` = 4,324,823 (wasm) + 166,546 (dist 下 JS/d.ts) + 元数据；xterm 566,568；forge 584,581；tcpip 167,208；tcpip-http 81,642；tcpip-wire 26,474。

---

## 1. 总览：分层与数据流

```text
┌────────────────────────────── 浏览器主线程（index.html）──────────────────────────────┐
│  xterm: Terminal + FitAddon + WebglAddon（vendor/xterm）                              │
│    stdin:  term.onData → ReadableStream → TextEncoderStream ─┐                        │
│    stdout: WritableStream({write: chunk => term.write(chunk, resolve)}) ←─────────────┤
│                                                               │                        │
│  consoleDevice(stdin, stdout) ── virtio-console(id 3) ── /dev/hvc0（guest tty）       │
│  entropyDevice()             ── virtio-rng(id 4)     ── 填充 crypto.getRandomValues    │
│  ethernetDevice(network)     ── virtio-net(id 1)     ── 12B virtio_net_hdr + 以太帧   │
│         │ ethernetNetwork() 纯 JS 学习型 L2 交换机（MAC 学习/泛洪）                    │
│         ├── 网关端口（fetchInternetGateway）──► 两条 tap 挂到同一 lwIP 栈              │
│         │       tcpip.wasm(lwIP) + dist/index.js  ◄── createHttp ─► http_parser.wasm  │
│         │       ├─ 80 端口：明文 HTTP 代理（上游用浏览器 fetch）                       │
│         │       ├─ 443 端口：raw tcp listener → forge TLS 握手 → 301 到 http://        │
│         │       ├─ execPort(20728)：jsexec HTTP 服务                                   │
│         │       └─ UDP/53：JS DNS 服务（A 合成 / 其它走 DoH，root 代码）               │
│         ├── WebRTC P2P 端口（webrtc-p2p.js，root 代码）                                │
│         └── VLESS NAT 拦截器（vless-gateway.js；用 vendor/tcpip-wire.js 解包 IPv4/TCP/UDP）│
│  fileSystemDevice(hostfs.fs,{tag:"hostfs"}) ── virtio-fs(id 26) ── /mnt/host（可选）   │
│                                                               │                        │
│  spawnMachine(): 生成 FDT + 拷贝 initcpio 到共享内存，实例化 vmlinux 并 boot()          │
└───────────────────────────────────────────────┬────────────────────────────────────────┘
                                                │ 同一块 shared WebAssembly.Memory（64 KiB 页）
                ┌───────────────────────────────┴────────────────────────────────┐
                ▼                                                                ▼
   主线程内核实例（boot CPU / boot()）                            Worker × N（worker.js）
   imports: env.memory, boot.*, kernel.*, user.*(不可用), virtio.*  imports: env.memory, kernel.*, user.*, virtio.*(不可用)
                  │                                                  ├─ kernel instance（同一 Module、同一 memory）
                  │ kernel.spawn_worker(fn,arg,comm,user_mem)        └─ user WASM instance（linux.syscall → 本 worker 内核）
                  ▼
   Worker 内执行入口函数：__indirect_function_table.get(fn)(arg)
   guest 用户态：/bin/busybox.wasm 等（binfmt_wasm 把 \0asm 文件当可执行文件）
```

**两条几乎独立的“网络”路径**（最容易混淆，必须在网站里说清）：

| 路径 | 位置 | 组件 | 作用 |
|---|---|---|---|
| A. guest 内核网络 | Linux 7.1.5 内核内（`vmlinux.wasm`） | 内核自带 TCP/IP、virtio-net 驱动、virtio-fs 等 | 提供 `/proc/net`、socket 系统调用、guest `wget/curl` 看到的网络接口 `eth0` |
| B. 浏览器侧“互联网模拟器” | 主线程 JS + 两个独立 WASM（`tcpip.wasm`、`http_parser.wasm`） | lwIP 协议栈 + llhttp 解析器 + node-forge TLS + 浏览器 `fetch()` | 接入 `ethernetNetwork()` 的网关端口，模拟外网路由器/HTTP 代理/DNS/TLS；把 guest 的帧转成真实的浏览器 `fetch` |

`vendor/tcpip*` 全部属于路径 B；它们和 guest 内核不是同一份网络栈，也不由 guest 内核加载。`vendor/forge` 只服务路径 B 的 443 端口；`vendor/xterm` 只服务 UI。

---

## 2. vendor 文件清单与指纹

| 路径 | 字节数 | SHA-256（前 16 位） | 身份 / 作用 |
|---|---:|---|---|
| `vendor/linux/vmlinux.wasm` | 4,324,823 | `331eb1e500fb6c9a` | Linux 7.1.5 `arch/wasm` 内核，WASM 二进制 |
| `vendor/linux/package.json` | 798 | `79c0e8e4f1354bb2` | `@tombl/linux` 0.0.0-5220715e 元数据 |
| `vendor/linux/dist/*.js` + `*.d.ts`（30 个文件） | 166,546 | — | 内核/设备/Worker 的 JS 运行时与 TS 类型 |
| `vendor/tcpip/tcpip.wasm` | 93,857 | `100e5060d708cc0b` | lwIP 编译的 WASI 模块（真实 TCP/IP） |
| `vendor/tcpip/dist/index.js` | 73,351 | `59fa61b3469c9a40` | tcpip.js 的 JS 绑定（含 WASI shim、DNS、wire、transport） |
| `vendor/tcpip-http/http_parser.wasm` | 56,324 | `5350308c32f5adb7` | llhttp 编译的 WASM 解析器 |
| `vendor/tcpip-http/dist/index.js` | 25,318 | `5038e4e875183efc` | WHATWG fetch/Request/Response ↔ llhttp + lwIP TCP 适配 |
| `vendor/tcpip-wire.js` | 26,474 | `eeea37edb5435042` | 可读的 Ethernet/ARP/IPv4/ICMP/TCP/UDP 报文解析/序列化库 |
| `vendor/forge/forge.js` | 584,581 | `f5eb0b1aff19c177` | node-forge **1.4.0** + mabbs **TLS 1.2 补丁**的 esbuild bundle（ESM，具名导出 `forge`；构建比对见 §8） |
| `vendor/xterm/dist.js` | 561,010 | `48ee95fb8fc0e01f` | @xterm/xterm + addon-fit + addon-webgl bundle |
| `vendor/xterm/xterm.css` | 5,558 | `adb301d19df6ae59` | xterm 5.5.0 样式（与 npm 包仅差末尾换行） |
| **vendor 合计** | **5,920,455**（42 文件） | — | — |

> 以上哈希/大小由 2026-12-15 本地 `sha256sum` 与 Python 实测。`vendor/linux/dist` 的 JS + `.d.ts` 合计 166,546 字节；`vmlinux.wasm` 单独 4,324,823 字节。完整 SHA-256 见 `runtime.json`。

---

## 3. `vendor/linux`（`@tombl/linux`）：WASM 里的 Linux

### 3.1 包元数据与版本

| 项 | 值 | 证据 |
|---|---|---|
| npm 包名 / 版本 | `@tombl/linux` `0.0.0-5220715e` | `vendor/linux/package.json:2-3` |
| 描述 | “Low-level Linux virtual machine and virtio device primitives for JavaScript.” | `vendor/linux/package.json:4` |
| 许可证 | `MIT AND (GPL-2.0-only WITH Linux-syscall-note)`；JS/TS 为 MIT，`vmlinux.wasm` 保留 GPL-2.0-only WITH Linux-syscall-note | `vendor/linux/package.json:5`，`vendor/linux/README.md`、`vendor/linux/LICENSE` |
| 上游仓库/目录 | `git+https://github.com/tombl/linux.git`，`directory: tools/wasm` | `vendor/linux/package.json:8-12` |
| 入口 | `"type":"module"`；导出 `.` → `./dist/index.js`、`./bytes` → `./dist/bytes.js`（`virtio/*` 不是包导出子路径，仅供内部 import） | `vendor/linux/package.json:7,20-29` |
| 上游 commit 核对 | GitHub API：`5220715ed3f8d47cc11bdecaa009dde276d75221`，作者 Thomas Stokes，提交时间 `2026-08-09T10:58:50Z`，标题 `wasm: replace squashfs with EROFS (#51)`；仓库描述 `Linux kernel for WebAssembly`（182 stars，默认分支 `wasm`，检查时） | `curl https://api.github.com/repos/tombl/linux/commits/5220715e`；codeload tarball 已解包到 `/tmp` 对照 |

**复现性备注**：截至检查时 npm registry 上 `@tombl/linux` 可见版本为 `0.0.0-394822d9`、`0.0.0-5e846021`、`0.0.0-b36416c7`、`0.0.0`，**没有** `0.0.0-5220715e`；因此 vendored 这个是上游某次构建（commit 5220715e）的快照，不能直接用 `npm pack` 复现。上游 tarball 的 `tools/wasm/` 只有 `src/`、`test/`、`package.json`（version 字段为 `0.0.0`），没有 `dist/` 或 `vmlinux.wasm`——它们是构建产物。

### 3.2 文件角色逐个说明

| 文件 | 行数/大小 | 职责与关键点 |
|---|---|---|
| `dist/index.js` | 349 行 / 14,510 B | 公共入口：`spawnMachine()`、`MachinePanicError`；重导出 `VirtioController`、各设备工厂。负责加载 wasm、解析自定义段、分配共享内存、生成设备树、把 initcpio 写入内存、组装 imports、实例化、调用 `boot()`、管理 boot console 和 Worker 生命周期。 |
| `dist/index.d.ts` | 3,061 B | 公共类型：`SpawnMachineOptions{cmdline?,cpus?,devices,initcpio?,devicetree?}`、`Machine{memory,bootConsole,closed,close(),[Symbol.dispose]}`、`MachinePanicError`、所有设备/FS 类型重导出。 |
| `dist/platform.js` / `.d.ts` | 78 行 / 2,985 B | 平台抽象：`load_wasm(url)`、`spawn_worker(name,handlers)`、`worker_channel()`、`quit()`。浏览器路径用 `fetch` + `WebAssembly.compileStreaming(response.clone())` 并另读 bytes；Node/Deno 路径在检测到 `process.getBuiltinModule` 时用 `node:fs/promises` + `node:worker_threads`（无顶层 node import，bundle 友好）。`vendor/linux/dist/platform.js:6-78`。 |
| `dist/wasm.js` / `.d.ts` | 154 行 / 6,193 B | `allocate_shared_memory()`、`memory_bytes()`、`kernel_imports()`、`MachineTerminationReason{Clean:0,Panic:1}`、`user_module_imports_supported()`、`HALT_KERNEL`；定义内核 `Imports` 接口（见 §3.4）。 |
| `dist/worker.js` / `.d.ts` | 427 行 / 17,276 B | Worker 侧启动：`start(msg)`；`user_imports()` 实现用户 WASM 进程的编译/实例化/调用/信号/内存/futex；实现 Worker 内的 kernel imports 与 `spawn_worker`（MessageChannel + SharedArrayBuffer 同步）；`forwarded_init` 兼容 WebKit。 |
| `dist/wasm_binary.js` / `.d.ts` | 218 行 / 7,036 B | 极简 WASM 二进制解析器：只解析 import 段与 memory 段，检查头部、LEB128、memory limits flags（含 shared/i64）；返回 `{imports,definitions}`。用于在实例化前知道内核/用户模块的内存需求。 |
| `dist/devicetree.js` / `.d.ts` | 137 行 / 5,332 B | 生成 Flattened Device Tree（FDT，magic `0xd00dfeed`，version 17，last_comp 16，big-endian）。支持 number/bigint/string/typed array/数组属性、嵌套节点、memory reservations。 |
| `dist/bytes.js` / `.d.ts` | 266 行 / 7,290 B | 零依赖二进制工具：`Struct(layout)`、`FixedArray`、`Reader`（LE u8/u16/u32/i32/u64/i64、`cstring()`、`struct()`）、`Bytes`（动态扩容、`alloc(type)`）、各标量类型（U8/U16LE/U32LE/I32LE/U64LE/I64LE/U16BE/U32BE/U64BE）。 |
| `dist/util.js` / `.d.ts` | 8 行 / 244 B | `assert()`、`unreachable()`。 |
| `dist/virtio/core.js` / `.d.ts` | 378 行 / 12,972 B | `VirtioController`（设备侧控制器）、`virtio_imports()`（内核导入实现）、packed virtqueue 解析、特性/配置/IRQ 管理、`close_virtio_device()`、`virtio_device_description()`。 |
| `dist/virtio/console.js` / `.d.ts` | 125 行 / 4,813 B | virtio-console 设备，`/dev/hvc0`，`resize(cols,rows)`。 |
| `dist/virtio/entropy.js` / `.d.ts` | 21 行 / 817 B | virtio-rng 设备，`crypto.getRandomValues`。 |
| `dist/virtio/net.js` / `.d.ts` | 175 行 / 6,534 B | virtio-net NIC + 纯 JS 学习型以太网交换机。 |
| `dist/virtio/block.js` / `.d.ts` | 117 行 / 4,335 B | virtio-blk 设备（读写/FLUSH/GET_ID，512 字节扇区）。 |
| `dist/virtio/vsock.js` / `.d.ts` | 348 行 / 12,220 B | virtio-vsock 流式套接字（host CID 2、guest CID 默认 3），`connect(port,{timeoutMs})`。 |
| `dist/virtio/fs.js` / `.d.ts` | 1,017 行 / 36,404 B | virtio-fs 主机侧：FUSE ABI 7.45 的请求/响应编解码，把 JS `FS<TNode,THandle>` 对象映射成 guest 文件系统。 |
| `vmlinux.wasm` | 4,324,823 B | 内核本体（见 §3.3）。 |

### 3.3 `vmlinux.wasm` 二进制解剖

**banner 与编译信息**（数据段，文件偏移 3,468,930 起）：

```text
Linux version 7.1.5 (nixbld@localhost) (clang version 19.1.7, LLD 19.1.7) # SMP 1970-01-01 00:00:00 UTC
```

- `7.1.5` 与上游 tarball `Makefile` 的 `VERSION=7 PATCHLEVEL=1 SUBLEVEL=5` 一致；`nixbld@localhost` 表 Nix 构建；时间戳 `1970-01-01 00:00:00 UTC` 是 reproducible build 的 `SOURCE_DATE_EPOCH=0` 风格。
- 数据段还含 `virtio_wasm.description=Platform bus driver for WebAssembly virtio devices`、`virtio_wasm.file=arch/wasm/drivers/virtio_wasm`、`virtio_wasm.license=GPL`、`virtio,wasm`、`host-id`、`virtio-device-id`、`wasm: failed to grow kernel memory from %lu to %lu pages`，以及 `arch/wasm/kernel/binfmt_wasm.c`、`arch/wasm/kernel/remote_vm.c`、`arch/wasm/kernel/process.c`、`arch/wasm/mm/init.c`、`arch/wasm/kernel/smp.c`、`arch/wasm/include/asm/processor.h` 等源文件路径。
- **上游交叉验证**（非 vendored 证据）：tarball `arch/wasm/Kconfig` 声明 `MMU def_bool n`、`SMP def_bool y`、`HAVE_PAGE_SIZE_64KB`、`HZ default 100`、`NR_CPUS default 64 if SMP`、`OF/OF_EARLY_FLATTREE/OF_IRQ`、`LD_IS_WASMLD`；`arch/wasm/kernel/binfmt_wasm.c` 注册 `linux_binfmt`，`load_wasm_binary()` 检查前 8 字节 `\0asm\1\0\0\0`，以 256 KiB 块通过 `wasm_user_compile_begin/write/end` 送入宿主编译；`remote_vm.c` 注释说明每个用户 `WebAssembly.Memory` 归其进程 Worker 所有，跨 Worker 访问只经共享内核内存传数值请求。

**WASM 段布局**（Python 解析；offset 为 section payload 起始）：

| 段 | 起始偏移 | 字节数 | 说明 |
|---|---:|---:|---|
| type (1) | 11 | 998 | 类型表 |
| import (2) | 1,012 | 695 | 33 个导入（见下） |
| function (3) | 1,710 | 11,069 | 11,067 个定义函数 |
| table (4) | 12,781 | 7 | 1 张表（`__indirect_function_table`） |
| memory (5) | — | — | **无定义内存段**：只导入 `env.memory`，由 JS 注入共享内存 |
| global (6) | 12,790 | 24 | 全局变量 |
| export (7) | 12,817 | 136 | 8 个导出 |
| start (8) | 12,955 | 1 | 起始函数索引 `0x22`（34），实例化时自动执行 |
| element (9) | 12,959 | 10,235 | 间接函数表初始化 |
| datacount (12) | 23,196 | 2 | bulk-memory 数据段计数 |
| code (10) | 23,203 | 3,285,032 | 约 3.13 MiB 机器码 |
| data (11) | 3,308,239 | 1,015,168 | 约 0.97 MiB 数据（含 banner/字符串/内置 initramfs 等） |
| custom `.linux.sections` | 4,323,410 | 700（payload 684） | JSON：19 个链接器 section 名 → `[偏移, 大小]`（`.data..percpu`、`.data..percpu..shared_aligned`、`.init.setup`、各 `.initcall*.init`、`.con_initcall.init`、`__param`、`__modver`、`.note.Linux` 等） |
| custom `.linux.initramfs` | 4,324,113 | 529（payload 512） | 内核内置 initramfs（cpio newc：`dev/`、`dev/console`、`root/`、`TRAILER!!!`），仅 512 B，不含 shell |
| custom `target_features` | 4,324,645 | 178（payload 162） | WASM 目标特性（见下） |

**`target_features` 自定义段**列出 11 个启用的 WebAssembly 特性：`atomics`、`mutable-globals`、`nontrapping-fptoint`、`simd128`、`bulk-memory`、`sign-ext`、`exception-handling`、`reference-types`、`multivalue`、`extended-const`、`bulk-memory-opt`。其中 `atomics` + 共享内存是“内核 SMP 跨 Worker”能成立的前提。

**导入（33 个；Python 解 import 段）**：

| 模块 | 数量 | 符号与用途 |
|---|---:|---|
| `env` | 1 | `memory`：import memory **min=23、max=65536 页、flags=3（有 max + shared）**。`index.js:24-27` 断言它必须是 imported shared memory32。 |
| `boot` | 2 | `get_devicetree(buf,size)`（JS 把生成的 FDT 写入内核内存，capacity=0 时返回所需长度）、`get_initramfs(buf,size)`（把 `.linux.initramfs` 的 512 B 写入内核内存；`index.js:281-296`）。 |
| `kernel` | 10 | `breakpoint()`（`debugger`）、`return_address(level)`（恒 0）、`boot_console_write(msg,len)`（把早期 console 字节拷成 ArrayBuffer 推到 boot console 流）、`boot_console_close()`、`get_now_nsec()`（`performance.now()+timeOrigin` 量化到 5 µs，返回 BigInt ns）、`halt_worker()`、`spawn_worker(fn,arg,comm,comm_len,user_memory)`、`terminate_machine(reason)`、`get_stacktrace(buf,size)`、`run_on_main(fn,arg)`。`wasm.js:74-154`。 |
| `user` | 14 | `compile_begin(size)`、`compile_write(buf,offset,size)`、`compile_end(maximum_memory_pages)`、`compile_abort()`、`instantiate(fresh_memory)`、`call()`、`switch_entry(fn,arg)`、`call_signal_handler(fn,sig)`、`call_siginfo_handler(trampoline,fn,sig,...)`、`read(to,from,n)`、`write(to,from,n)`、`write_zeroes(to,n)`、`futex_atomic_op(oldval,uaddr,op,oparg)`、`futex_atomic_cmpxchg(oldval,uaddr,expected,replacement)`。即“内核调用宿主来运行用户 WASM 进程”。主线程上这些全部是 `unavailable`（`index.js:309-324`），仅 Worker 有实现（`worker.js:11-300`）。 |
| `virtio` | 6 | `set_features(dev,features:bigint)`、`setup(dev,config_irq,config_addr,config_len)`、`reset(dev)`、`enable_vring(dev,vq,size,desc_addr,irq)`、`disable_vring(dev,vq)`、`notify(dev,vq)`。`virtio/core.js:284-378`。 |

**导出（8 个）**：

| 导出 | 类型 | 索引 | 调用方 / 用途 |
|---|---|---:|---|
| `__indirect_function_table` | table | 0 | 主线程 `run_on_main` 与 Worker 入口都用 `table.get(fn)(arg)` 从函数索引调用内核/用户导出函数（`index.js:240-243`、`worker.js:404-406`）。 |
| `trigger_irq_for_cpu` | func | 111 | 内核内部/供虚拟中断使用；JS 侧只用 `trigger_irq`。 |
| `trigger_irq` | func | 112 | JS 设备/配置/队列完成时调用 `instance.exports.trigger_irq(irq)` 注入中断（`index.js:329-332`、`virtio/core.js:327-335`）。 |
| `boot` | func | 135 | `spawnMachine` 实例化后调用；启动内核。`index.js:335-336`。 |
| `copy_siginfo` / `clear_siginfo` | func | 139 / 140 | 用户信号：`user.copy_siginfo(to)` 转发到内核；`call_siginfo_handler` 结束后 `clear_siginfo()`。`worker.js:70-76,216-236`。 |
| `syscall` | func | 145 | 用户 WASM 模块 `linux.syscall(nr,arg0..arg5)` 的转发目标：`kernel_instance.exports.syscall(...)`。`worker.js:60-68`。 |
| `get_thread_area` | func | 146 | 用户模块 `linux.get_thread_area` 导入直接指向它。`worker.js:69`。 |

### 3.4 内存模型与启动数据流

**页大小与上限**（`vendor/linux/dist/index.js:43-55`）：

- `PAGE_SIZE = 0x10000`（64 KiB，wasm32 内存页）。
- `KERNEL_MEMORY_MAXIMUM_PAGES = 0x1000` = 4,096 页 = **256 MiB**。源码注释保留了原方案 `0xffff`（4 GiB−64 KiB）并说明“Leave the final wasm32 page out so the physical-memory size fits in u32”，实际改为 0x1000 作为浏览器友好上限。`index.js:44-46`。
- `kernel_initial_pages = memory.minimum(23) + ceil(initcpio_size / 65536)`（`index.js:47-55`）。以本仓库 `initramfs.cpio` 571,922 B 为例 → `23 + ceil(571922/65536) = 23 + 9 = 32` 页 = 2 MiB 初始内存。内核声明的 `env.memory` min=23 页（1,507,328 B ≈ 1.44 MiB）。
- `allocate_shared_memory(initial, preferred_max)`（`wasm.js:17-38`）：先试 `maximum=min(preferred,4096)`，若引擎抛 `RangeError` 就折半（不低于 initial）重试，直到成功。`index.js:153-154` 用返回的实际 `maximum_pages` 写入设备树 `memory.reg = [0, maximum_pages * 65536]`；`index.js:166`。
- 工作区页面必须 `crossOriginIsolated`（`index.html:338-343` 显式检查；`index.js:75-76` 注释）；仓库用 `coi-serviceworker.min.js` 提供 COOP/COEP。共享内存跨 Worker 是硬前提。
- 用户模块内存走同一 `allocate_shared_memory(min,min(max,rlimit_pages))`；fork 的 `COPY` 模式由新 Worker 分配私有共享内存并整块拷贝（`worker.js:303-330`）。

**`spawnMachine()` 启动时序**（`vendor/linux/dist/index.js:91-348`）：

1. **加载内核资源**（`index.js:21-42`）：`platform.load_wasm(new URL("../vmlinux.wasm", import.meta.url))` → 同时得到 `WebAssembly.Module`（浏览器用 `compileStreaming` 保留原生代码缓存）和原始 bytes；`read_wasm_memories(bytes)` 断言“恰好 1 个 import memory，无定义内存”，且是 `env.memory`、`i32`、`shared`。再用 `WebAssembly.Module.customSections(vmlinux, ".linux.sections")` 与 `".linux.initramfs"` 各取唯一一段；前者 `JSON.parse`，后者为 Uint8Array。
2. **分配共享内存**（`index.js:148-154`）：按 `initcpio` 大小决定 initial pages，`allocate_shared_memory` 创建 `WebAssembly.Memory({initial, maximum, shared:true})`。
3. **构造设备树对象**（`index.js:155-197`）：根 `#address-cells=1`、`#size-cells=1`；`chosen` 含 64 字节随机 `rng-seed`（`crypto.getRandomValues`）、`bootargs="console=hvc0 " + options.cmdline`、`ncpus=options.cpus ?? navigator.hardwareConcurrency`；`memory` 节点 `device_type="memory", reg=[0, maximum_pages*PAGE_SIZE]`；`reserved-memory` 节点；对每个设备 `virtioN` 节点写入 `compatible:"virtio,wasm"`、`host-id:i`、`virtio-device-id`、`features`、`config`（来自 `virtio_device_description()`）。若传入 `devicetree`，递归合并（`merge_devicetree`, `index.js:59-69`）。
4. **放置 initramfs**（`index.js:184-194`）：外部 `initcpio` 被拷到 `initcpio_addr = memory.minimum * PAGE_SIZE`（23×64 KiB = 1,507,328）处；`chosen["linux,initrd-start"]`/`["linux,initrd-end"]` 指向它，并加入 `memory_reservations` 供 FDT `/memreserve/` 使用。注意：内核还另有 `.linux.initramfs` 512 B 内置 initramfs；两者是不同东西（外部 initramfs 由 `linux,initrd-*` 描述，内置的由 `boot.get_initramfs` 提供）。
5. **生成 FDT**（`index.js:198-200` → `devicetree.js:39-137`）：`generate_devicetree(tree,{memory_reservations})` 输出 big-endian 扁平设备树；`chosen.sections` 一并写入（`index.js:195`）。
6. **组装 imports**（`index.js:278-334`）：`env.memory`；`boot.get_devicetree/get_initramfs`（把 FDT/内置 initramfs 写进 `wasm_memory.buffer` 指定地址并返回字节数）；`kernel.*`（`kernel_imports({is_worker:false,...})`，其中 `spawn_worker` 为主线程版，`terminate_machine/run_on_main/get_user_context/worker_exit` 在主线程不可用）；`user.*` 全为 `unavailable()`；`virtio.*` 来自 `virtio_imports({memory,devices,on_error:fail,trigger_irq})`。
7. **实例化并启动**（`index.js:335-336`）：`instance = await WebAssembly.instantiate(vmlinux, imports)`（start 段函数此时自动运行），然后 `instance.exports.boot()`。返回 `Machine{memory, bootConsole: boot_console.readable, closed: closed_promise.promise, close, [Symbol.dispose]:close}`（`index.js:337-343`）。
8. **启动后**：内核运行并主动通过 `kernel.spawn_worker` 拉起 vCPU/线程；主线程 `start_worker()`（`index.js:204-259`）为每个 Worker `new Worker(new URL("./worker.js", import.meta.url), {type:"module", name})`，发送 `InitMessage{type:"init",fn,arg,vmlinux,memory,user,user_copy_status}`；`closed` 在 `terminate_machine(Clean)` 时 resolve，`Panic` 时 reject `MachinePanicError`（`index.js:228-239`）。
9. **boot console**：`TransformStream`；`boot_console_write` 把 `memory.buffer` 的 `[msg,msg+len)` `.slice().buffer` 写出（`wasm.js:94-98`）；`boot_console_close` 关闭；`Machine.bootConsole` 给 `index.html` 的 `bootOut`（暗灰样式）——与 virtio-console 的 `/dev/hvc0` 输出分开。

**Worker 消息协议**（`worker.d.ts:1-42`、`worker.js:413-427`、`index.js:207-254`）：

| 方向 | 消息 | 说明 |
|---|---|---|
| main → worker | `{type:"init", fn,arg,vmlinux,memory,user,user_copy_status}` | 直接 `postMessage` 或经 MessagePort；`vmlinux` 是共享的 `WebAssembly.Module`（结构化克隆共享，不重复编译） |
| main → worker | `{type:"forwarded_init", port}` | Worker 里的内核再 spawn 子 Worker 时，由主线程把 `MessagePort` 转发；子 Worker 收到真实 init 后 `port.close(); start(data)`。注释说明这是绕开 WebKit 回收跨 VM 共享 Wasm 内存的 bug（`worker.js:413-425`） |
| worker → main | `{type:"spawn_worker", name, port}` | 请求主线程新建 Worker（嵌套 Worker 场景） |
| worker → main | `{type:"boot_console_write", message:ArrayBuffer}` / `boot_console_close` | 早期控制台 |
| worker → main | `{type:"terminate_machine", reason}` | Clean(0) → `finish()`；Panic(1) → `fail(new MachinePanicError())`；其他 → Error |
| worker → main | `{type:"run_on_main", fn,arg}` | 主线程用 `instance.exports.__indirect_function_table.get(fn>>>0)(arg)` 执行（`index.js:240-243`） |
| worker → main | `{type:"worker_exit"}` | Worker 有序退出；主线程仅 `workers.delete(worker)` 不 `terminate()`，避免 WebKit 地址空间保留泄漏（`index.js:244-250`） |

**Worker 启动细节**（`worker.js:301-427`）：

- `start()` 可选先做 fork 用户内存拷贝（`user_copy_status` SAB：`Atomics.store/notify`；`worker.js:303-330`）。
- `user_imports({kernel_memory,get_kernel_instance,parent_user})` 创建用户模块 import 对象，并 `prepare()` 若带父用户上下文则先实例化。
- 新建当前 Worker 的 vmlinux `WebAssembly.Instance`（`worker.js:402`）；`virtio.*` 在 Worker 内全为 `unavailable`（`worker.js:393-400`）——设备只挂在主线程实例上。
- `user.prepare()` 后调用 `instance.exports.__indirect_function_table.get(fn>>>0)(arg)` 进入内核线程入口；捕获 `HALT_KERNEL` 表示正常停机（`worker.js:404-411`）。
- `halt_worker()` 先 `worker_exit()` 通知主线程，再 `platform.quit()`，再抛 `HALT_KERNEL`（`wasm.js:79-86`）。

### 3.5 用户态 WASM 进程：内核如何“跑程序”

这是 `@tombl/linux` 最反直觉、也最值得在 3D 桌面上表达的设计：**guest 用户态不是 x86/RISC-V 二进制，而是又一个 WASM 模块**。内核里的 `binfmt_wasm` 负责把它接入 Linux 进程模型。

- **允许的导入白名单**（`wasm.js:3-12`）：`env\0memory\0memory`、`linux\0syscall\0function`、`linux\0get_thread_area\0function`、`linux\0copy_siginfo\0function`。不满足就 `exec format error`。
- **编译路径**（`worker.js:99-167`）：内核 `kernel_read()` 分块（上游 `binfmt_wasm.c` 的 `WASM_EXEC_MAX_CHUNK_SIZE = SZ_256K`）调用 `compile_begin(filesize)` → `compile_write(kernelBuf, offset, size)` → `compile_end(rlimit_pages)`。`compile_write` 从内核内存 `kernel_memory.buffer` 拷到 JS 侧 `pending_module_bytes`；`compile_end` 用 `read_wasm_memories` 检查唯一 `env.memory` 且 shared、有 maximum，再 `new WebAssembly.Module(bytes)`、`user_module_imports_supported(module)` 检查导入，`maximum = min(module max, rlimit pages)`，`allocate_shared_memory(min, maximum)`。失败返回负 errno：`-8` ENOEXEC、`-12` ENOMEM、`-22` EINVAL。
- **实例化与调用**（`worker.js:55-88,172-236`）：`create_instance(context)` 实例化用户模块，`env.memory = context.memory`，`linux.syscall = (...) => kernel_instance.exports.syscall(...)`。注意 syscall 直接转发到**本 Worker 的 vmlinux 实例**；若 syscall 期间用户实例被 `instantiate(fresh_memory)`/exec 替换，则抛出内部 `HALT_USER` 让 `call()` 重新进入新的 `_start`（`worker.js:60-68,175-189`）。入口 `_start()`；若 `_start` 正常返回而非通过 syscall 退出，会抛 “_start reached the end without exiting”（`worker.js:47-53`）。`switch_entry(fn,arg)` 用于 clone 出来的线程入口（间接表查函数、断言 1 参数签名）；`call_signal_handler(fn,sig)` 同理；`call_siginfo_handler(trampoline,fn,sig)` 处理 SA_SIGINFO 并记录 `copy_siginfo` 结果（`worker.js:190-236`）。
- **内存访问**：用户内存私有于其 Worker；内核通过 `read(to,from,n)`（内核内存→用户内存）、`write(to,from,n)`（用户→内核）、`write_zeroes(to,n)` 经由 `copy_bytes` 拷贝（`worker.js:20-32,238-264`），越界返回原长度（表示失败）。futex 用 `Atomics.exchange/add/or/andn/xor` 与 `Atomics.compareExchange` 直接操作共享内存里的 user word（`worker.js:265-297`；op 0..4 对应 FUTEX_OP_SET/ADD/OR/ANDN/XOR）。
- **fork/clone**：`kernel.spawn_worker(fn,arg,comm,comm_len,user_memory)` 的 `user_memory` 取 `0 NONE / 1 SHARE / 2 COPY`（`wasm.js:65-67,128-151`）。Worker 侧 `spawn_worker`（`worker.js:346-373`）用 `MessageChannel` 直接给新 Worker 发 init（含父 `user` 上下文）；`COPY` 时创建 `Int32Array(new SharedArrayBuffer(4))` 作 `user_copy_status`，先 `direct.port2.postMessage(...)`，再 `Atomics.wait(user_copy_status,0,0)` 阻塞到新 Worker 拷贝完成（`Atomics.store 1` 成功 / `-12` 失败）。主线程版 `spawn_worker` 断言 `!copy_user_memory`（`index.js:260-274`），因为主线程没有用户上下文（`get_user_context` unavailable，COPY 请求会返回 `-22`）。
- **上游佐证**：`arch/wasm/kernel/binfmt_wasm.c` 定义 `struct wasm_process_args` 并把 argv/envp/auxv 平铺给 musl；`arch/wasm/kernel/remote_vm.c` 注释说明跨 Worker 访问用户内存的设计。`vmlinux.wasm` 数据段含这些源文件名。
- **本仓库实例**：`initramfs.cpio`（gzip，解压后 1,273,856 B）中 `./bin/busybox` 1,230,518 B 以 `\x00asm\x01\x00\x00\x00` 开头，导入 `env.memory(min=135,max=65536,flags=3)`、`linux.syscall`、`linux.get_thread_area`、`linux.copy_siginfo`，导出 `_start`、`__indirect_function_table`；`./init` 是 `#!/bin/busybox sh` 脚本，`comment/list/ll/open/...` 等也是 shell 或 wasm。→ 启动后 guest 的 shell、coreutils、wget 等本质是 WASM 进程（root 的 initramfs 分析可展开具体命令）。

### 3.6 JS ↔ WASM 通信机制汇总

| 方向/机制 | 实现 | 证据 |
|---|---|---|
| 共享内存（零拷贝数据面） | 内核/设备/用户模块全部读写同一 `WebAssembly.Memory`；JS 用 `new Uint8Array(memory.buffer, addr, len)`（每次取最新 buffer，因可能 grow） | `index.js:24-27,153-154`；`wasm.js:47-64`；`core.js:35-42` |
| 函数调用（内核→JS） | WASM imports：`env/boot/kernel/user/virtio` 五组 | `vmlinux.wasm` import 段；`wasm.js:74-154`；`worker.js:336-401` |
| 函数调用（JS→内核） | WASM exports：`boot()`、`trigger_irq(irq)`、`syscall(...)`、`get_thread_area()`、`copy_siginfo()`、`clear_siginfo()`；以及经 `__indirect_function_table` 按索引调用 | `wasm.d.ts:1-12`；`index.js:329-336`；`worker.js:404-406` |
| 中断 | 设备完成/配置更新 → JS `trigger_irq(irq)` → 内核；内核 kick 设备 → 导入 `virtio.notify(dev,vq)` → JS 驱动队列 | `virtio/core.js:320-340,371-376`；`index.js:329-332` |
| Worker 控制面 | `postMessage`（init、spawn_worker、run_on_main、boot_console_*、terminate_machine、worker_exit） | `index.js:207-254`；`worker.js:374-391,413-427` |
| 时间 | `kernel.get_now_nsec` 用 `performance.now()+timeOrigin` 量化为 5 µs 的 BigInt 纳秒 | `wasm.js:103-114` |
| 调试/栈 | `breakpoint()` → `debugger`；`get_stacktrace` 把 JS Error.stack 第 5 行后写入 guest buffer（容量不足写 `...`）；`return_address` 恒 0 | `wasm.js:76-78,100-102,115-127` |

**共享内存语义注意点**：`crypto.getRandomValues` 不能直接作用于 `SharedArrayBuffer` 视图，所以 entropy 设备先分配普通 `Uint8Array` 再拷回（`virtio/entropy.js:9-15`）；`tcpip` / `http_parser` 各自的 WASM 内存不是共享的，它们在 JS 侧用 `copyToMemory`/`copyFromMemory` 跨边界拷贝（与 Linux 内核的零拷贝共享内存不同，见 §6、§7）。

---

## 4. virtio over WASM：`vendor/linux/dist/virtio/*`

### 4.1 传输层（`virtio/core.js`）

- **设备发现**：不使用 PCI/MMIO 配置空间。`spawnMachine` 为 `devices[i]` 生成设备树节点 `virtio{i}`，属性 `compatible:"virtio,wasm"`、`host-id:i`、`virtio-device-id:<id>`、`features:<bigint>`、`config:<bytes>`（`index.js:174-183`）。内核 `virtio_wasm` 平台总线驱动（字符串 `virtio_wasm.file=arch/wasm/drivers/virtio_wasm`）从设备树读这些属性，再调用 `virtio.*` 导入。`host-id` 就是后续 `dev` 参数（`states[dev]` 下标）。
- **传输特性**（自动叠加，`core.js:4-8,208-214`）：`VERSION_1 = 1<<32`、`RING_PACKED = 1<<34`、`INDIRECT_DESC = 1<<28`，再 OR 设备自己的 features。`set_features` 断言 `device.features === features`——内核必须原样接受全部提供特性、不能多要（`core.js:315-319`）。
- **Packed virtqueue**（`core.js:44-155`）：
  - 描述符结构 `VirtqDescriptor{addr:u64 LE, len:u32 LE, id:u16 LE, flags:u16 LE}`（16 字节），位于 guest 提供的 `desc_addr`。
  - flag 位：`NEXT=1`、`WRITE=2`、`INDIRECT=4`、`AVAIL=128`、`USED=32768`（`core.js:9-15`）。
  - `#advance()` 依据 packed ring 的 avail/used 状态位与 wrap 位找可用链；`#pop()` 跟随 NEXT 链或解 INDIRECT 间接描述符表（`len % 16` 检查）；`Chain` 是 `Iterable<{array:Uint8Array,writable:boolean}>`，`release(written)` 把 used 描述符写回并调用 `on_release`。
  - 每个 `chain` 的 `array` 直接是共享内存视图，`writable` 由 `DescriptorFlags.WRITE` 决定。驱动 handler 约定：读请求描述符必须 `!writable`，写回缓冲区必须 `writable`；完成后 `chain.release(n)` 报告写入字节数。
- **通知、中断与异步**：
  - 内核 `notify(dev,vq)` → JS `queue_state.pending=true` → `drain_notifications()`；同一 vq 正在处理时只置 pending，处理完若仍 pending 再补一次（kick 合并）。`handler(queue, controller)` 可返回 Promise；错误经 `on_error` 进入 `fail()`（`core.js:296-313,371-376`）。
  - `enable_vring(dev,vq,size,desc_addr,irq)`：创建 `PackedVirtqueue`；有请求被 `release` 时以 `queueMicrotask` 合并成一次 `trigger_irq(irq)`（同同步批只中断一次）；`disable_vring`/`reset` 使旧 queue `invalidate()`，之后旧迭代器不再产出；`reset` 还调用 `driver.reset()`（`core.js:320-362`）。
  - `setup(dev,config_irq,config_addr,config_len)`：把 guest 的 config 内存视图交给 `device.attach(get_config, raise_config)`，之后 `controller.updateConfig(next)` 写回 guest config 并触发 config IRQ；若 attach 前就更新过，会 pending 到 attach 时补发（`core.js:215-225,253-263,363-370`）。
- **自定义设备 API**：`new VirtioController({deviceId,features?,config?}, {queues:[handler...],reset?,stop?,close?})`；`.device` 挂到机器；`.expose(api)` 把 `resize`、`connect` 等公开方法合并到设备对象上（仅一次）；`.updateConfig`、`.close`。`stop()` 用于关闭时同步解除阻塞（取消流）；`close()` 在 in-flight handler settle 后调用（`core.js:157-271`；`core.d.ts:48-105`）。`virtio_imports` 里 `on_error` 会走 `fail()` → 关闭整机。

### 4.2 设备总表

| 设备 | virtio id | `features`（设备自身） | config 空间 | queues（索引 → 方向） | 工厂 / 站点是否使用 |
|---|---:|---|---|---|---|
| console | 3 | `SIZE=1<<0` | `{columns:u16 LE, rows:u16 LE}`，初值 80×24 | 0 = 接收（host input → guest），1 = 发送（guest → host output）；若 `input=null` 则 queue0 handler 为空函数 | `consoleDevice(input, output)`；**使用**，接 xterm（`index.html:364`） |
| entropy | 4 | 0 | 无 | 0 = 填充可写描述符 | `entropyDevice()`；**使用**（`index.html:421`） |
| net | 1 | `VIRTIO_NET_F_MAC = 1<<5` | 6 字节 MAC | 0 = receive（host→guest），1 = transmit（guest→host） | `ethernetDevice(network,{macAddress?})`；**使用**（`index.html:390,422`） |
| block | 2 | `RO=1<<5`（无 write 时）、`FLUSH=1<<9`（有 flush 时） | `{capacity:u64 LE}`，单位 512 字节扇区 | 0 = request | `blockDevice(storage)`；**未接入**站点 |
| vsock | 19 | 0 | `{guest_cid:u64 LE}`，默认 3 | 0 = RX，1 = TX，2 = event（空实现） | `vsockDevice({guestCid?})`；**未接入**站点 |
| virtio-fs | 26 | 0 | 40 字节：`tag[36]` + `num_request_queues:u32 LE = 1` | 0 = hiprio，1 = request（两者共用同一 `notify`） | `fileSystemDevice(fs,{tag,cache?})`；**可选使用**，接 hostfs（`index.html:425`） |

> `deviceId` 取值见各文件末尾：`console.js:96`、`entropy.js:20`、`net.js:163`、`block.js:116`、`vsock.js:292`、`fs.js:1014-1016`。特性位常量见 `console.js:5-7`、`block.js:5-8`、`net.js:163`。

### 4.3 console（`virtio/console.js`）

- `/dev/hvc0` 的字节管道：`input: ReadableStream<Uint8Array>`（键盘→tty）、`output: WritableStream<Uint8Array>`（tty→终端）；任一可为 `null`（如只读启动日志）。`console.js:13-23`。
- **主机输入与 guest 接收缓冲解耦**：host chunk 进 `pending_input`，guest 交来的可写 chain 进 `receive_chains`，`flush_input()` 两边都有时把 `min(chunk, desc)` 拷入描述符并 `release(n)`；guest 未就绪时输入保留不丢（`console.js:32-61`）。
- **guest 就绪判定**：Linux 在 hvc0 就绪前先暴露 legacy receive queue；第一个 output kick 视为 handoff 完成，`guest_ready=true` 后才 flush 输入（`console.js:78-85`）。`reset()` 清 `receive_chains`/`guest_ready` 但**保留 `pending_input`**（探测期间 reset 不丢键入）（`console.js:40-45`）。
- **输出**：遍历 TX chain 中每个只读 buffer，`await writer?.write(array)` 后累加字节并 `release(n)`——`await` 给 xterm 写入提供真正背压（`console.js:86-94`；`index.html:354-361` 的 `toTerminal` 同样等待 `term.write(data, resolve)`）。
- **`resize(columns, rows)`**：校验为 1..65535 整数；相同值直接返回；更新 config 字节后 `controller.updateConfig(config_bytes)` 触发 config IRQ；guest 收到新 size 并对前台进程发 `SIGWINCH`（`console.js:115-124`；`console.d.ts:5-12`；站点 `index.html:366-371` 在 boot 前 seed 尺寸，之后 `term.onResize → resizeConsole`）。
- 关闭：`stop()` 重置、清空 pending input、取消 reader/abort writer；`close()` 等两者 settle（`console.js:99-113`）。

### 4.4 entropy（`virtio/entropy.js`）

- 唯一队列的每个 chain：对每个 `writable` 描述符，分配同长度普通 `Uint8Array`，`crypto.getRandomValues(arr)`，`array.set(arr)`，累加 `n`，`chain.release(n)`。注释明确“不能对 SharedArrayBuffer 视图直接 getRandomValues”（`entropy.js:6-18`）。
- 即 guest 的 `/dev/hwrng` / 内核随机池由浏览器 CSPRNG 喂给；`index.html:421` 调用 `entropyDevice()`，无参数无 config。

### 4.5 net 与 `ethernetNetwork()`（`virtio/net.js`）

- **virtio-net 头**：`VirtioNetHeader` 12 字节：`flags:u8, gso_type:u8, header_length:u16 LE, gso_size:u16 LE, checksum_start:u16 LE, checksum_offset:u16 LE, buffer_count:u16 LE`（`net.js:5-17`）。现代 virtio-net 即使未提供 mergeable 特性也用 `virtio_net_hdr_mrg_rxbuf` 布局（注释 `net.js:5-6`）；RX 时 `buffer_count=1` 其余为 0。
- **`ethernetNetwork()`**（`net.js:31-80`）：纯 JS 学习型 L2 交换机。
  - `addPort(receive)` 返回 `{send(frame), close()}`；`send` 解析 14 字节 Ethernet 头（dst 6、src 6、type u16 BE），学习 `src MAC → 发送端口`；目的 MAC 已知单播→只发给对应端口（不发回源端口；目的端口已关闭则丢弃）；未知或组播（首字节 bit0=1）→ 泛洪给除源端口外的所有打开端口；每个接收者拿 `frame.slice()` 副本并 `await Promise.all(...)`。
  - 无老化、无 VLAN、无生成树；`close()` 清空端口/学习表。`ports` 集合里既可以是 guest NIC 端口，也可以是网关/WebRTC 等宿主端口。
- **`ethernetDevice(network,{macAddress})`**（`net.js:103-174`）：
  - MAC 默认随机本地管理地址：`crypto.getRandomValues(6)`，`address[0]=(address[0]|0x02)&0xfe`（`net.js:81-85`）。
  - RX：`receive_buffers` 存 guest 可写 chain，`pending_frames` 存到来帧；`flush_receive()` 取帧，构造 `12B 头 + 帧` 的 `Bytes`，`copy_packet` 按描述符顺序分散拷贝（必须全部放下，否则 assert），`release(offset)`。待处理帧上限 `MAX_PENDING_FRAMES=256`，超出丢弃最旧（`net.js:7,107-136`）。
  - TX：按描述符收集所有只读 chunk，跳过前 12 字节 virtio-net 头，把剩余拼成 `frame`，`await port.send(frame.array)`，`chain.release(0)`（无写入数据）（`net.js:137-161`）。
  - `config=Uint8Array.from(macAddress)`；`reset` 清 `receive_buffers`；`close` 关闭 switch 端口并清空队列。
- **站点用法**：`const network = ethernetNetwork()`（`index.html:390`）；`ethernetDevice(network)` 给机器；`fetchInternetGateway(network,{gatewayIp:"10.0.2.2",gatewayMac:randMac(),syntheticIp:"203.0.113.1",...})`（`index.html:398-409`）把自己加入同一个 switch。网关内部再建两个 tap（见 §5.5）。→ 浏览器侧 lwIP 收到的正是 guest 发出的原始 Ethernet 帧，纯 JS 交换机不涉及主机 TCP/IP。

### 4.6 block（`virtio/block.js`，站点未用）

- config `{capacity:u64 LE}` = `storage.capacity / 512`（`block.js:40-41`）；features：`FLUSH=1<<9` 若 `storage.flush`；`RO=1<<5` 若没有 `storage.write`（`block.js:42-46`）。
- 请求：chain 的第 1 个描述符是 16 字节 header `BlockDeviceRequest{type:u32 LE,reserved:u32 LE,sector:u64 LE}`（只读）；最后 1 个描述符是 1 字节 status（可写）；中间是数据描述符。`type`：`IN=0`、`OUT=1`、`FLUSH=4`、`GET_ID=8`；status：`OK=0`、`IOERR=1`、`UNSUPP=2`（`block.js:9-27,49-58`）。
- `IN`：对每个可写数据描述符 `storage.read(offset,len)` → 拷入 → 累加 n；`OUT`：无 write 则 UNSUPP；否则每个只读数据描述符 `storage.write`，若返回字节数不符 → IOERR；`FLUSH`：`storage.flush()`；`GET_ID`：只 `console.log("GET_ID")` 并回 OK（**没有真正写 device ID 数据**，属简化实现/潜在缺口）；默认 UNSUPP。最终 `chain.release(n)`（`block.js:62-114`）。
- 只读模式可直接服务 rootfs 镜像；支持异步 `MakePromise` 存储。站点未创建块设备。

### 4.7 vsock（`virtio/vsock.js`，站点未用）

- host↔guest 的流式套接字；host CID 固定 2，guest CID 默认 3；`VsockConfig{guest_cid:u64 LE}`（`vsock.js:5-6,34,171-173`）。
- 头 44 字节：`src_cid:u64, dst_cid:u64, src_port:u32, dst_port:u32, len:u32, type:u16, op:u16, flags:u32, buf_alloc:u32, fwd_cnt:u32`（均 LE，`vsock.js:7-19`）。`type` 只用 `STREAM=1`；`op`：`REQUEST=1, RESPONSE=2, RST=3, SHUTDOWN=4, RW=5, CREDIT_UPDATE=6, CREDIT_REQUEST=7`；`SHUTDOWN` 标志 `RCV=1,SEND=2`（`vsock.js:20-33`）。
- 流控：`DEFAULT_VSOCK_BUF_ALLOC=256 KiB`，`MAX_VSOCK_PAYLOAD=2048`；`write()` 串行化，按 peer 的 `buf_alloc - (bytes_written - peer_fwd_cnt)` 算可用 credit，为 0 时等 `credit_waiters`；`read()` 每消费 ≥ 64 KiB（buf_alloc/4）发 `CREDIT_UPDATE` 并带 `fwd_cnt=bytes_read`（`vsock.js:35-36,79-131,150-154`）。
- 端口：host 端从 49152 起循环找空位；`connect(port,{timeoutMs=5000})` 发 `REQUEST`，等 `RESPONSE` 后 resolve 为 `VsockConnection{read(),readExactly(n),write(data),close()}`；超时发 RST 并 reject；`SHUTDOWN/RST` 关闭并清理（`vsock.js:177-186,303-346`）。TX 处理 `RESPONSE/RW/CREDIT_UPDATE/CREDIT_REQUEST/SHUTDOWN/RST`；RX 从 guest 可写单描述符 chain 取包（`vsock.js:188-278`）。
- 站点没有 `vsockDevice` 调用（可作未来扩展，如 host 直接连 guest 服务）。

### 4.8 virtio-fs / FUSE（`virtio/fs.js`，站点可选）

**定位**：把 JS 对象实现的文件系统（`FS<TNode,THandle>` 接口，`fs.d.ts:100-160`）经 virtio-fs/FUSE 映射为 guest 内的文件系统。注释明确 wire structs 对照随包内核的 `include/uapi/linux/fuse.h`，little-endian、固定结构 64-bit 对齐（`fs.js:1-8`）。

- **设备配置**：`tag` 1..36 UTF-8 字节，写入 config 前 36 字节；offset 36 处 `num_request_queues=1`（`fs.js:470-476,484-486`）。`cache` 默认 `true` → FUSE entry/attr validity = 1 秒；`false` → 0。**两种都保留 guest 数据页缓存**；不提供 direct I/O、DAX、writeback（`fs.js:471-472`；`fs.d.ts` 注释；OPEN/CREATE 的 `open_flags` 恒 0、`backing_id=-1`，`fs.js:773-806`）。原因见 d.ts：上游 virtio-fs 直接抽取调用者用户页，而 wasm 进程内存私有于其 Worker，无法直接放上共享 virtqueue；支持需额外 kernel bounce-buffer。
- **可写后端契约**：若提供 `write` 或 `create`，必须同时提供 `flush` 与 `fsync`（可 no-op），否则构造时抛错（`fs.js:477-483`）。`hostfs.js:397-399` 提供空 `flush/fsync`。
- **支持的 FUSE opcodes**（`fs.js:11-39`，JS 侧处理）：
  - 元数据：`LOOKUP(1)`、`FORGET(2)`、`GETATTR(3)`、`SETATTR(4)`、`READLINK(5)`、`SYMLINK(6)`、`MKDIR(9)`、`UNLINK(10)`、`RMDIR(11)`、`RENAME(12)`、`ACCESS(34)`、`STATFS(17)`。
  - 文件/目录 IO：`OPEN(14)`、`OPENDIR(27)`、`CREATE(35)`、`READ(15)`、`WRITE(16)`、`RELEASE(18)`、`RELEASEDIR(29)`、`READDIR(28)`、`FLUSH(25)`、`FSYNC(20)`、`FSYNCDIR(30)`。
  - 会话/其他：`INIT(26)`、`INTERRUPT(36)`（忽略）、`DESTROY(38)`、`BATCH_FORGET(42)`。未实现的 opcode 抛 `UnsupportedOperation` → 返回 `-EOPNOTSUPP` 风格错误。
  - 对应 JS `FS` 方法（可选实现；缺省即 EOPNOTSUPP）：`lookup/getattr/setattr/readlink/symlink/mkdir/unlink/rmdir/rename/open/create/read/write/flush/fsync/release/opendir/readdir/releasedir/access/statfs/destroy`。
- **INIT 协商**（`fs.js:615-647`）：要求 major=7；回复 `major:7, minor:min(init.minor,45)`；支持 flags = `ASYNC_READ(1<<0) | BIG_WRITES(1<<5) | AUTO_INVAL_DATA(1<<12) | MAX_PAGES(1<<22) | INIT_EXT(1<<30)`；`max_readahead=min(init.max_readahead,1 MiB)`、`max_write=1 MiB`、`max_pages=16`、`max_background=12`、`congestion_threshold=9`、`time_gran=1`、`map_alignment=0`、`flags2=0`。若内核 major>7，则只回 major=7/minor=45 让其重试（`fs.js:617-623`）。
- **节点/句柄管理**：root nodeid=1；`next_nodeid` 从 2 递增；JS 对象 → record（`node,parent,id,lookups,handles,children`）用 WeakMap 反查；`FORGET/BATCH_FORGET` 减少 `lookups`，为 0 且无 handles/children 时递归回收父引用；`add_handle/remove_handle` 维护 fh→{node,handle,directory}；`finalize()` 在 close/DESTROY 时 release 所有 open handles 并调 `destroy?.()`（`fs.js:487-602,1014-1016`）。`READDIR` 用重建的 `.`、`..` + 后端条目数组，`off` 是数组下标；每个 dirent 24 字节头 + name 按 8 字节对齐（`fs.js:865-915`）。
- **请求/响应处理**（`fs.js:951-1013`）：`notify` 遍历 chain；把只读描述符拼成请求字节（`concatenate`），可写描述符总容量为 `capacity`；要求“可写不得出现在可读之前”；解析 `FuseInHeader{len,opcode,unique,nodeid,uid,gid,pid,...}`；`header.len` 必须等于请求总长且 ≥ header size；capacity 需满足 `minimum_response_capacity(opcode)`；`process()` 生成 payload；响应 `FuseOutHeader{len,error:0,unique}` + payload 用 `scatter` 写回 buffers，`release(response.array.byteLength)`。出错时回 `FuseOutHeader{len:40,error:-errno,unique}`（`FSError`→对应 errno；`RangeError`/畸形请求→`EINVAL`；其他 JS 异常→`EIO`），`release(FuseOutHeader.size)`（`fs.js:991-1011`）。`FORGET/BATCH_FORGET/INTERRUPT` 无响应直接 `release(0)`。
- **细节**：`validate_name` 要求单个合法 UTF-8 路径组件；`READ` 读上限受 guest capacity 约束；`WRITE` 返回非法长度→EIO；`STATFS` 缺省 `bsize=4096, namelen=255`；`mkdir` 的 mode 与 `FileType.directory` 组合；错误码表 `fs.js:80-98`。
- **站点消费**：`hostfs.js` 把浏览器 File System Access API 目录适配为 `FS`，`index.html:182` `HOSTFS_TAG="hostfs"`，`index.html:425` `fileSystemDevice(hostfs.fs,{tag:"hostfs",cache:true})`，用户可见挂载点 `/mnt/host`（`index.html:208,222-225`）。未选择目录时无 virtio-fs 设备。

### 4.9 小结：站点未使用的 vendor 能力

`blockDevice`、`vsockDevice`、`VirtioController` 自定义设备、`devicetree` 覆盖选项、`Machine.bootConsole`/`closed` 是包已暴露但站点未完全使用的 API。网站若要做“可插拔设备”演示，可把它们作为扩展素材；但描述当前站点时不要声称 block/vsock 已接入。

---

## 5. `vendor/tcpip`：lwIP in WASM + JS 绑定

### 5.1 它是什么（身份验证）

`vendor/tcpip/tcpip.wasm`（93,857 B）不是手写 JS 协议栈，也不是 smoltcp：
- 数据段含大量 lwIP 源文件路径：`lwip/src/core/raw.c`、`lwip/src/core/tcp_out.c`、`lwip/src/netif/ethernet.c`、`lwip/src/core/timeouts.c`、`lwip/src/core/ipv4/etharp.c`、`lwip/src/core/ipv4/icmp.c`、`lwip/src/core/udp.c`、`lwip/src/core/tcp.c`、`lwip/src/core/tcp_in.c`、`lwip/src/core/mem.c`、`lwip/src/core/ipv4/ip4_frag.c`、`lwip/src/core/pbuf.c`、`lwip/src/core/netif.c`、`lwip/src/netif/bridgeif.c`、`lwip/src/netif/bridgeif_fdb.c`、`lwip/src/core/ipv4/ip4.c`。
- 字符串 `Increase LWIP_NUM_NETIF_CLIENT_DATA in lwipopts.h`、`tcp_slowtmr: first pcb == ...`、`Timeout time too long, max is LWIP_UINT32_MAX/4 msecs`。
- 具体 lwIP 版本未嵌入，**不可考**（无 package.json/version 串）；只能确定是 lwIP（含 bridgeif、raw API、ip4_frag、etharp）。
- 编译目标：WASI（`wasi_snapshot_preview1` 5 个导入）+ 自定义 `env` 12 个回调；`_initialize` 导出、`malloc/free` 导出、内存初始 3 页（196,608 B）无最大限制，由 JS 侧 `browser_wasi_shim` 提供 WASI 环境。286 个定义函数。

**导出（31 个，Python 解 export 段）**：

| 类别 | 导出 |
|---|---|
| 内存/运行时 | `memory`、`_initialize`、`malloc`、`free` |
| 接口管理 | `create_loopback_interface`、`remove_loopback_interface`、`create_tun_interface`、`remove_tun_interface`、`send_tun_interface`、`create_tap_interface`、`remove_tap_interface`、`send_tap_interface`、`create_bridge_interface`、`remove_bridge_interface`、`get_interface_mac_address`、`get_interface_ip4_address`、`get_interface_ip4_netmask` |
| 驱动 | `process_queued_packets`、`process_timeouts` |
| TCP | `create_tcp_listener`、`create_tcp_connection`、`send_tcp_chunk`、`update_tcp_receive_buffer`、`close_tcp_connection`、`shutdown_tcp_connection_write` |
| UDP | `open_udp_socket`、`send_udp_datagram`、`close_udp_socket` |
| ICMP | `open_icmp_socket`、`send_icmp_echo_request`、`close_icmp_socket` |

**导入（17 个）**：

| 模块 | 导入 |
|---|---|
| `env`（12，lwIP → JS 回调） | `register_loopback_interface`、`receive_packet`、`register_tun_interface`、`receive_frame`、`register_tap_interface`、`closed_tcp_connection`、`receive_tcp_chunk`、`sent_tcp_chunk`、`accept_tcp_connection`、`connected_tcp_connection`、`receive_udp_datagram`、`receive_icmp_echo_reply` |
| `wasi_snapshot_preview1`（5） | `clock_time_get`、`fd_close`、`fd_fdstat_get`、`fd_seek`、`fd_write`（WASI shim 提供；用于时钟/日志等） |

### 5.2 JS bundle 构成与导出

`vendor/tcpip/dist/index.js` 2,176 行 / 73,351 B。头部注释保留 rollup 输入路径（`../../../../../private/tmp/vendorbuild/node_modules/...`），按行分段：

| 行范围 | 来源包 | 作用 |
|---|---|---|
| 1-35 | `tcpip/dist/chunk-T54CGJHW.js` | rollup 公共 chunk（显式资源管理 `Symbol.dispose`/`SuppressedError` 等 helpers） |
| 36-958 | `@bjorn3/browser_wasi_shim/dist/wasi_defs.js`、`debug.js`、`wasi.js`、`fd.js`、`fs_mem.js` | 浏览器 WASI 实现：`WASI`、`Fd`、`OpenFile`、`File`、`ConsoleStdout`、`Inode` 等；tcpip.wasm 实例化时提供 `wasi_snapshot_preview1` |
| 959-975 | `@tcpip/transport/dist/index.js` | 传输层公共 helper（如 hooks、可释放 Number 包装 `O2`、等待 Map `A2`、带 lock 回调的 ReadableStream `x2`、WASM 模块基类 `h2` 的 `smartMalloc/copyToMemory/copyFromMemory/viewFromMemory`） |
| 976-1082 | `@tcpip/wire/dist/index.js` | IP/MAC/字节解析小工具（`U/P/u/v/we` 等：MAC 字符串→字节、IPv4 字符串/CIDR→字节等） |
| 1083-1303 | `@tcpip/dns/dist/index.js` | JS DNS 报文编解码（record type/class/opcode/rcode 常量、`g` DNS 客户端） |
| 1304-2176 | `tcpip/dist/index.js` | 各接口/协议类与 `createStack()`；段首 1398-1400 有 lwIP `err_t` 常量表 |

**公开导出仅 `createStack`**（`tcpip/dist/index.js:2099-2101,2174-2176`）：`async function createStack(options = {})` 构造 `new Stack(options)` 并 `await stack.ready` 后返回。可用选项（仅从构造器读出）：`initializeLoopback`（默认 `true`；为真时自动建 `127.0.0.1/8` 环回接口）、`nameServer`（默认 `{ip:"127.0.0.1",port:53}`）。其他字段未被读取（也无 d.ts 随包，版本/接口以代码为准）。

**Stack API**（`tcpip/dist/index.js:2103-2173`）：

| 成员 | 签名/返回 | 说明 |
|---|---|---|
| `ready` | `Promise<void>` | 内部 `#d()`：实例化 `tcpip.wasm`、注册 exports、`setInterval(...,100)`；构造器随后可建 loopback |
| `tcp.listen({host?, port})` | `Promise<Listener>`；`for await (const conn of listener)` | `create_tcp_listener(hostPtr|null, port)`；listener 是异步可迭代对象，`accept_tcp_connection` 回调把新连接 `W2` 推入队列 |
| `tcp.connect({host, port})` | `Promise<Connection>` | `create_tcp_connection`，等 `connected_tcp_connection` 回调 resolve；失败/被 RST 时 reject |
| `conn.readable` / `conn.writable` | `ReadableStream<Uint8Array>` / `WritableStream<Uint8Array>` | 双向流；`conn[Symbol.asyncIterator]()` 迭代读取；`conn.close()`；`writable.close()` 触发半关闭（`shutdown_tcp_connection_write`）；可读流高水位 1448 字节（`Q2=1448`、`Ee=Q2`，`index.js:1713-1716`） |
| `udp.open({host?, port?})` | `Promise<UdpSocket>` | `open_udp_socket`；socket 有 `readable`（收到 `{host,port,data}`）、`writable`（写 `{host,port,data}`）、`close()`、异步迭代 |
| `ping.createSession({host, timeout=1000})` | `Promise<PingSession>` | 先解析 host（IPv4 字面量或 DNS A）；`session.ping(payload?, {payload?, timeout?})` 发 ICMP echo；默认 payload 为 56 字节 `[0..55]`；resolve `{host,identifier,sequenceNumber,payload,roundTripTime}`；`session.close()` |
| `interfaces.createLoopback({ip?})` | `Promise<LoopbackInterface>` | 类型 `"loopback"`，有 `.ip`、`.netmask` |
| `interfaces.createTun({ip?})` | `Promise<TunInterface>` | 类型 `"tun"`：raw IP packet 的 `readable`/`writable` 流，`listen()`/异步迭代；`send_tun_interface` 发包 |
| `interfaces.createTap({ip?, mac?})` | `Promise<TapInterface>` | 类型 `"tap"`：Ethernet frame 的 `readable`/`writable` 流，`listen()`/异步迭代；`send_tap_interface` 发包 |
| `interfaces.createBridge({ip?, mac?, ports:[tap...]})` | `Promise<BridgeInterface>` | 类型 `"bridge"`：把多个 tap 端口桥接成 lwIP bridge（`bridgeif.c`）；有 `.mac/.ip/.netmask` |
| `interfaces.remove(iface)` | `Promise<void>` | 按 `.type` 分派移除；`[Symbol.iterator]` 遍历所有接口 |
| 快捷方法 | `createLoopbackInterface()/createTunInterface()/createTapInterface()/createBridgeInterface()/removeInterface()/listenTcp()/connectTcp()/openUdp()/createPingSession()` | 转发到对应子对象（`index.js:2146-2172`） |

> `stack.tcp`、`stack.udp`、`stack.ping`、`stack.interfaces` 均为子门面；`createHttp(stack.tcp)` 只用 `.connect/.listen`。

### 5.3 运行时机制

- **实例化**（`index.js:2126-2137`）：`new WASI([], [], [OpenFile(new File([])), ConsoleStdout.lineBuffered(log), ConsoleStdout.lineBuffered(warn)])`；`fetch(new URL("../tcpip.wasm", import.meta.url))`（Node 下改用 `fs.createReadStream` + `stream.Readable.toWeb` 包装，`index.js:2092-2097`）；`WebAssembly.instantiateStreaming(response, {wasi_snapshot_preview1: wasi.wasiImport, env:{...loopback.imports,...tun.imports,...tap.imports,...bridge.imports,...tcp.imports,...udp.imports,...ping.imports}})`；`register(instance.exports)` 分发给 7 个子模块；`wasi.initialize(instance)`；`setInterval(() => { exports.process_queued_packets(); exports.process_timeouts(); }, 100)`。即 lwIP 不是后台线程：**所有收发包、超时都靠 100 ms 定时器 + 回调驱动**，在页面主线程执行。
- **内存边界**：tcpip.wasm 拥有自己的非共享内存（初始 3 页）；JS → WASM 用 `copyToMemory`（`malloc` + 写入）传 MAC/IP/数据，WASM → JS 用 `copyFromMemory`（`memory.buffer.slice`）取数据；`smartMalloc` 是带 `.free()` 的 Number 包装（`index.js:1325-1396`）。描述符里的 buffer 生命周期用 `Symbol.dispose`/显式 free 管理。收发回调里先 `copyFromMemory`，再 `await queueMicrotask` 让出，避免在 WASM 调用栈内重入 JS 流逻辑（如 `index.js:1421-1433`）。
- **地址/回调链路**：
  - **tap**（`index.js:1400-1497`）：`register_tap_interface(e)` 建 JS TapInterface；`sendFrame` 调 `send_tap_interface(e,ptr,len)`；`receive_frame(e,ptr,len)` 回调从 WASM 拷出帧，`await w3()` 后 `TapInterface#receiveFrame` 入队 readable 流；`writable` 写帧→`sendFrame`。`create({mac?, ip?})` 生成随机 MAC/IPv4 指针并调 `create_tap_interface`。
  - **tun**（`index.js:1846-1977`）：同样结构，但 `receive_packet`/`send_tun_interface` 处理 raw IP packet。
  - **loopback**（`index.js:1663-1701`）：`register_loopback_interface` → `LoopbackInterface`；只有 `.ip/.netmask` getters，无流。
  - **bridge**（`index.js:1498-1558`）：`create_bridge_interface(macPtr,ipPtr,netmaskPtr,portsU32Ptr,ports.length)`；ports 从外部的 tap 接口 `handle` 取；返回 `BridgeInterface`。
  - **TCP**（`index.js:1717-1845`）：`accept_tcp_connection(listenerHandle, connHandle)` → 新 `W2` 连接，配 `send/updateReceiveBuffer/close/closeWrite` 方法，入 listener 队列；`connected_tcp_connection` → 新 `W2` 放入待连接的 `#r` 等待表，`tcp.connect` 的 Promise 由此 resolve；`closed_tcp_connection` → 标记并结束 readable；`receive_tcp_chunk` → 把数据推入连接的 `#e` 队列；`sent_tcp_chunk` → 唤醒发送等待（`#n`）与关闭等待（`#s`）。发送侧 `send_tcp_chunk` 若只写一部分，则等 `sent_tcp_chunk` 后再发剩余（`index.js:1733-1746` 等）。可读流高水位 1448，`#a()` 按 `desiredSize` 批量 enqueue，并调 `update_tcp_receive_buffer(e)` 告知 lwIP 已腾出的窗口。
  - **UDP**（`index.js:1978-2012`）：`open_udp_socket(hostPtr|null, port ?? 0)`；`receive_udp_datagram(handle, srcIpPtr, srcPort, dataPtr, dataLen)` → 解出 `{host,port,data}` 推入 readable；writable 写 `{host,port,data}` 时 DNS 解析 host → `send_udp_datagram`；`close_udp_socket`。
  - **ICMP ping**（`index.js:1559-1640`）：`open_icmp_socket()`；发送前 `send_icmp_echo_request(socket, hostPtr, identifier, sequence, payloadPtr, payloadLen)`；`receive_icmp_echo_reply(srcIpPtr, id, seq, payloadPtr, payloadLen)` 按 `host:id:seq` 匹配请求、校验 payload、记录 RTT、清 timeout。WASM 另导出 `close_icmp_socket`，但 JS 绑定中未见调用（ping socket 打开后不关闭，`session.close()` 只清 JS 侧等待表与 timeout）。
- **DNS 客户端**（`index.js:1268-1298`）：JS 类 `g`，用本栈的 UDP socket 向 `nameServer`（默认 `127.0.0.1:53`）发查询；`lookup(host)` 查 A 记录返回 IPv4；`reverse(ip)` 查 PTR。`tcp.connect/listen`、`udp.open`、`ping.createSession` 的 host 先尝试 IPv4 字面量，否则走 `lookup()`。**没有 DoH/DoT**；`@tcpip/dns` 只负责 DNS wire 编解码。
- **错误码**：`index.js:1398` 的 `ERR_*` 即 lwIP `err_t`（`ERR_OK=0, ERR_MEM=-1, ..., ERR_ABRT=-13, ERR_RST=-14, ERR_CLSD=-15, ERR_ARG=-16`）；JS 调 WASM 导出返回非 OK 时抛 `Error("failed to ...: <code>")`。
- **关闭/清理**：Stack 本身没有公开 `close()`；各接口有 `remove`，listener 连接需自行关闭。`setInterval` 没有清理句柄。站点 `fetchInternetGateway` 的清理逻辑是 root 层自己维护的（不在 vendor 内）。

### 5.4 在站点里的接线（root 边界，供交叉核对）

`fetch-network.js` 顶部注释（`:5-10`）自述：用浏览器 `fetch()` 模拟互联网的网关，挂在 `@tombl/linux` 的 `ethernetNetwork()` 上。实测接线：

1. `const stack = await createStack();`（`fetch-network.js:647`）。
2. `tapA = await stack.interfaces.createTap({ip: gw.gatewayIp + "/24", mac: gw.gatewayMac})`（`:649-652`，默认 gatewayIp `10.0.2.2`、随机 MAC）；`tapB = await stack.interfaces.createTap({ip: gw.syntheticIp + "/24"})`（`:653-656`，默认 `203.0.113.1`）。两个 tap 在同一 lwIP 栈内，等于给 lwIP 两个网段。
3. `network.addPort(async frame => { ...筛选目的 MAC 为本网关或广播、跳过自身发出帧、学习 guest 源 IP、VLESS 拦截...; tapAWriter.write(frame) })`（`:659-694`）；`tapA.readable`/`tapB.readable` 输出帧经 `port.send` 发回 Ethernet 交换机（`:697-707`）。
4. `const http = await createHttp(stack.tcp);`（`:722`）；`http.serve({port:80}, makeProxyHandler(...))` 明文代理（`:725`）；`http.serve({host:gw.gatewayIp, port:execPort}, execHandler)`（`:726`，默认 execPort 20728）；`gw._http = http` 供反向代理 `proxyToGuest` 复用 `http.fetch`（`:723`、注释 `:404-410`）。`makeProxyHandler` 用 `createHttp.fetch` 之外的 `fetchWithFallback`/浏览器 `fetch` 取上游；`@tcpip/http` 负责序列化请求/解析响应。
5. `let tlsListener = await stack.tcp.listen({port:443}); acceptLoop(gw, tlsListener, conn => serveTlsConn(gw, conn));`（`:729-730`）→ forge TLS 握手 → 读明文请求 → 回 301 到 `http://host/path` → 客户端再走 80 端口明文代理。即 **HTTPS 只做“升级重定向”，不做真正的 TLS→上游转发**。
6. DNS：`startDnsServer(gw, stack)`（`:374`、`:746-750`）在 lwIP 栈的 UDP 上起 JS DNS 服务；A 记录合成 `syntheticIp`，其余类型转发 DoH（`:203-282`）；VLESS 模式下全部走 DoH（`:279-285`）。这些是 root 文件逻辑，vendor 只提供 UDP socket 与 DNS wire 编解码。
7. VLESS 模式：`vless-gateway.js:7` 导入 `vendor/tcpip-wire.js` 的 `parseIPv4Packet/parseTcpSegment/parseUdpDatagram/serializeIPv4PseudoHeader`，其 `LwipNat`（`:344` 注释）用 lwIP 栈替换手写 NAT 状态机；vendor `tcpip-wire.js` 只在此时被 root 直接 import。

> 结论：站点里 **lwIP 是浏览器的“外网协议栈”**，不是 guest 的。guest 发出的 Ethernet 帧经 JS switch 到 lwIP tap，lwIP 按 `10.0.2.2`/`203.0.113.1` 路由到自己的 TCP/UDP 端点，再由 HTTP/DNS/TLS 宿主逻辑转成浏览器 `fetch()`/DoH/WebRTC/VLESS。这解释了为何 `tcpip.wasm` 只有 93 KB 却能“上网”。

---

## 6. `vendor/tcpip-http`：llhttp WASM + WHATWG HTTP 适配层

### 6.1 身份与产物

| 产物 | 大小 | 关键事实 |
|---|---:|---|
| `vendor/tcpip-http/http_parser.wasm` | 56,324 B | llhttp C 库编译为 WASM；77 个定义函数；仅 **4 个 `env` 导入**（`parsed_http_headers`、`parsed_http_body`、`completed_http_message`、`failed_http_parse`），**无 WASI 导入**；导出 8 个：`memory`、`_initialize`、`create_http_parser`、`execute_http_parser`、`finish_http_parser`、`free_http_parser`、`free`、`malloc`。内存初始 2 页（131,072 B）。无版本字符串。 |
| `vendor/tcpip-http/dist/index.js` | 25,318 B，12 行（代码几乎全在第 11 行，17,666 字符） | 单文件压缩 bundle；ESM 唯一导出 `createHttp`（第 12 行；`createHttp` 字节偏移 25,306）。内含 llhttp 绑定 + WASI shim 副本 + WHATWG Request/Response/Headers/Streams 适配；无 package.json/类型声明/版本元数据。源码路径注释已被压缩掉。 |

**llhttp 判定证据**（`http_parser.wasm` 数据段字符串）：`Expected HTTP/2 Connection Preface`、`Expected HTTP/, RTSP/ or ICE/`、`Span callback error in on_version`、`Pause on CONNECT/Upgrade`、`Invalid method for HTTP/x.x request`、`Invalid header token`、`Duplicate Content-Length`、`Transfer-Encoding can't be present with Content-Length`、`Invalid character in chunk extensions`、`on_message_begin pause` 等，与 llhttp 生成的 C 错误/回调文案一致；导出命名 `create_http_parser/execute_http_parser/finish_http_parser` 与 JS 外部 API 对应。**版本未嵌入**，无法确定 llhttp 次版本。

### 6.2 `createHttp` API（`tcpip-http/dist/index.js:11-12`）

```js
const { fetch, serve } = await createHttp(tcpTransport, { parser? } = {});
// tcpTransport: 任何有 connect({host,port}) 与 listen(options) 的对象；站点传 stack.tcp
// 返回 { fetch(input, init?), serve(options|handler, handler?) }
```

- `createHttp` 是 `async`：先 `const parser = options.parser ?? new V; await parser.ready?.()`（提前实例化 llhttp wasm），返回 `{fetch: se(transport, parser), serve: async (optsOrHandler, maybeHandler) => ne(transport, parser, opts, handler)}`（字节偏移：`function qt(` 25,129；`createHttp` 别名 25,306）。`parser` 可注入自定义实现（接口需有 `ready/createParser/executeParser/finishParser/freeParser` 等，属内部细节）。
- **`fetch(input, init?)`**（`function se(` 字节 5,591）：
  - `new Request(input, init)`；仅允许 `url.protocol === "http:"`，否则 `TypeError("unsupported protocol: ...")`（文件开头字节 0-64 `function Q(s){return new TypeError(...)}`）——**没有 HTTPS**。
  - `transport.connect({host: url.hostname, port: Number(url.port || 80)})`；打开 TCP 连接。
  - **响应解析先启动**：`const parser = new x(parserImpl, "response")`（类 `x` 在字节 65，负责 llhttp parser handle 与消息队列；`nextMessage()` 返回 Promise）；请求体读取 `te(request, bodyOverride)`（`function te(` 字节 4,062）→ `pipeTo(conn.writable, {preventClose: true})`；同时 `Ue(conn.readable, parser)`（`async function Ue(` 字节 5,351）把 TCP 读到的 chunk 写进解析器、结束调 `finish()`，忽略 `"tcp connection closed"` 错误。
  - 等 `nextMessage()`；断言是 `response`；响应体为流式 `ReadableStream`（`be(...)` 包装，取消时关闭 TCP）；无 body 状态（204/205/304/1xx，或 HEAD 请求）直接 `close()` 并返回 `new Response(null, {status, statusText, headers})`。若有 body：返回 `new Response(stream, {status, statusText, headers})`，并让读取任务错误只 `console.error` 不 unhandled。
  - 请求序列化（`te`）：`${method} ${pathname}${search} HTTP/1.1` + headers；若无 `host` 则用 URL.host；若无 `connection` 加 `connection: close`；有 body 时若既无 `content-length` 也无 `transfer-encoding`：已知长度加 `content-length`，否则 `transfer-encoding: chunked`；body 以 `ReadableStream` 逐块写，chunked 时每块编码 `hex\r\n<bytes>\r\n`，结束 `0\r\n\r\n`（`xe`）。
- **`serve(options?, handler?)`**（`function qt` 内 `o = async (l,r) => ne(...)`；`function ne(` 字节 7,388；`async function Pe(` 字节 6,579）：
  - 参数重载：`serve(handler)` → `{options:{port:80},handler}`；`serve({handler,...options})`；`serve(options, handler)`；缺 handler 抛 TypeError（`Ve`, `de={port:80}`）。
  - `if (!transport.listen) throw TypeError("http serve requires a listen-capable transport")`；`const listener = await transport.listen(options)`（默认端口 80；`host` 可选）；后台 `for await (conn of listener)`，若 `close()` 被调则后续连接直接 `conn.close()`；否则 `Pe(conn, parser, handler)` 并发处理（不 await，逐连接独立）。返回 `{close(){ closed = true }}`（**只置标志，不直接关闭底层 listener**；root 的 `_stopDns`/切换逻辑负责）。
  - `Pe`：新建 `"request"` 解析器；一边读 `conn.readable` 喂 `parser.write(chunk)`，结束 `parser.finish()`；等首条消息（必须 `type === "request"`），构造 `{method, headers}`；GET/HEAD 无 body；其他方法若浏览器支持 streaming Request body（`De = Fe()`，检测 `new Request(url,{method:"POST",body:stream,duplex:"half"}).body === stream`）则 `body = parser 消息的 ReadableStream, duplex:"half"`，否则 `body = await new Response(bodyStream).arrayBuffer()`（整体缓冲）；`new Request("http://" + (host header ?? "localhost") + url, init)`（URL 的 `pathname+search` 来自解析结果）；`const response = await handler(request)`；`re(response)` 序列化为 HTTP/1.1 字节流 → `pipeTo(conn.writable,{preventClose:true})`；随后关闭 writer。异常只 `console.error("error handling http connection:", e)`，不让服务循环崩。
  - 响应序列化（`re`，字节 4,310）：`HTTP/1.1 <status> <statusText>`；`statusText` 为空时用内置状态码表 `Ee`（200..504 常见状态）；headers 无 `connection` 则补 `connection: close`；有 body 且无 `content-length`/`transfer-encoding` 时补 `transfer-encoding: chunked`；`J()` 判断是否需要 chunked；`ee()` 流式写 body（chunk 编码 + 结束 `0\r\n\r\n`）；204/205/304/1xx 或 HEAD 不写 body（`q(status)`、`Ce`）。状态码表见文件开头 `Ee=new Map([...])`（200,201,202,203,204,205,206,300,301,302,303,304,307,308,400,401,403,404,405,408,409,410,413,414,415,418,422,425,429,500,501,502,503,504）。
- **解析器绑定类**（`x` 与 `V`）：`x` 是面向调用方的消息对象：构造时 `parserImpl.createParser(type, {headers, body, complete, error})`；`write(bytes)`→`executeParser(handle, bytes)`；`finish()`→`finishParser(handle)`；`close/free` 释放；`nextMessage()` 取队列或等待。`headers` 回调构造 `ReadableStream` 作为 body，把 `headers` 变成 `Headers`；request 消息校验 `method/url` 必填，response 校验 `statusCode !== undefined`；字段：`{type:"request",method,url,httpMajor,httpMinor,headers,body,shouldKeepAlive,upgrade}` 或 `{type:"response",statusCode,statusText,httpMajor,httpMinor,headers,body,shouldKeepAlive,upgrade}`。`V`（`function V`）是 llhttp wasm 载入器：`imports.env` 四个回调：
  - `parsed_http_headers(handle, parserType, methodPtr, methodLen, urlPtr, urlLen, statusCode, statusTextPtr, statusTextLen, httpMajor, httpMinor, headersPtr, headersLen, shouldKeepAlive, upgrade)` → 调用对应 parser 的 `headers({...})`；`parserType` 0=request、1=response；method/url/statusText 从 wasm 内存解码；headers 为 `\0` 分隔的 `name:value` 对（`#o` 按 `\0` 分割、首个 `:` 分割）；`shouldKeepAlive = h===1`、`upgrade = p===1`。
  - `parsed_http_body(handle, ptr, len)` → 拷贝 wasm 内存为 `Uint8Array` 推入 body 流。
  - `completed_http_message(handle)` → `complete()`：关闭 body 流并释放 parser。
  - `failed_http_parse(handle, code, messagePtr)` → `error(new Error("http parse failed with code <code>: <msg>"))`；`execute_http_parser` 返回非 0 时也直接抛 `http parse failed with code <ret>`。`finish_http_parser` 非 0 抛 `http parser finish failed`。
  - WASI shim 副本（类 `K`、`P`、`T`、`b`、`H`、`C` 等）仍在 bundle 中，但 `http_parser.wasm` 实际没有 WASI 导入；只是实例化时多传一个未使用的 `wasi_snapshot_preview1` 对象，并调用 `_initialize`。

### 6.3 能力边界（写网站/交互时必须准确）

| 能力 | 是否支持 | 说明 |
|---|---|---|
| HTTP/1.1 请求/响应解析 | ✅ | llhttp；支持 chunked、Content-Length、keep-alive 字段、upgrade 字段（但连接层默认 `connection: close`、响应后关闭；不做连接复用池） |
| HTTP/1.0 | llhttp 可解析版本号/消息 | 序列化固定 `HTTP/1.1`；HTTP/0.9、HTTP/2、HTTP/3 不在支持范围 |
| HTTP/2 / HTTP/3 | ❌ | llhttp 只解析 HTTP/1.x 文本；`Expected HTTP/2 Connection Preface` 只是升级错误串 |
| HTTPS / TLS | ❌（本包） | `fetch` 明确拒绝 `https:`；需要像站点那样在 raw `stack.tcp.listen({port:443})` 上用 forge 自行做 TLS，或直接走浏览器 `fetch` 上游 |
| 真正的 HTTP 代理/转发 | ❌ | 本包只做端点：接收/发送 HTTP 消息；`fetch` 走 lwIP TCP 到指定 host:port；代理逻辑在 `fetch-network.js` |
| streaming 请求体 | 视浏览器 | 支持时 `duplex:"half"` 流式；否则整体缓冲成 ArrayBuffer |
| streaming 响应体 | ✅ | 返回 `Response` with `ReadableStream`；HEAD/204/205/304/1xx 无 body |
| WebSocket / CONNECT 隧道 | ❌ | 解析器会 pause 在 CONNECT/Upgrade，但适配层不实现升级/双向转发 |
| 100-continue | 未实现 | 不发送 `Expect` 处理；由 llhttp 解析，但 wrapper 无对应行为 |
| 连接复用 | ❌ | 每请求 `connect` 一次；默认 `connection: close`；`serve` 每连接处理后关闭 |

---

## 7. `vendor/tcpip-wire.js`：可读的报文编解码库

- 26,474 B / 910 行 **可读源码**（未压缩），来自 `tcpip.js/packages/wire/src/*`；按行分段：`util.ts`(1)、`icmp.ts`(48)、`tcp.ts`(182)、`udp.ts`(266)、`ipv4.ts`(329)、`ethernet.ts`(575)、`arp.ts`(688)、`ipv6.ts`(775)，导出列表在 863-910 行。**无 package.json/版本号**；与 `vendor/tcpip/dist/index.js` 内嵌的 `@tcpip/wire/dist`（976-1082 行）同一上游项目的不同构建（此处是保留注释的可读版；被 root 直接 import 的是它）。
- **导出 46 项**：4 个常量（`ICMP_ECHO_HEADER_LENGTH=8`、`IPV4_HEADER_LENGTH`、`TCP_HEADER_MIN_LENGTH=20`、`UDP_HEADER_LENGTH=8`）+ 42 个函数：
  - 通用：`calculateChecksum(data, checksumOffset)`（16-bit 反码和；可跳过校验和字段）、`parseUint`、`parseHex`。
  - Ethernet/ARP：`parseEthernetFrame`、`serializeEthernetFrame`、`parseEthernetType`、`serializeEthernetType`、`parseMacAddress`、`serializeMacAddress`、`generateMacAddress`、`parseArpMessage`、`serializeArpMessage`、`parseHardwareType`、`serializeHardwareType`、`parseProtocolType`、`serializeProtocolType`、`parseOpcode`、`serializeOpcode`。
  - IPv4：`parseIPv4Address`、`serializeIPv4Address`、`parseIPv4Protocol`、`serializeIPv4Protocol`、`serializeIPv4Cidr`、`generateNetmask`、`getPrefixLength`、`serializeIPv4PseudoHeader`、`parseIPv4Packet`、`serializeIPv4Packet`。
  - ICMP：`parseIcmpMessage`、`serializeIcmpMessage`、`parseIcmpType`、`serializeIcmpType`、`parseIcmpCode`、`serializeIcmpCode`。
  - TCP/UDP：`parseTcpSegment`、`serializeTcpSegment`、`parseUdpDatagram`、`serializeUdpDatagram`。
  - IPv6：仅 `parseIPv6Address`、`serializeIPv6Address`、`compressIPv6`、`expandIPv6`（**无 IPv6 报文/ICMPv6 解析**）。
- 行为要点：`parseIPv4Packet` 校验首部 checksum 与 `totalLength === data.length`，按 protocol 递归解析 ICMP/TCP/UDP payload（TCP 校验需要 `pseudoHeader`；不传则只 warn 跳过）；TCP 解析支持 options 切片、flags、window 等；serialize 时计算校验和（TCP/UDP 需 pseudo header）。`tcpip-wire.js:329-460` 等。
- **站点唯一使用点**：`vless-gateway.js:7` 导入 4 个符号（`parseIPv4Packet, parseTcpSegment, parseUdpDatagram, serializeIPv4PseudoHeader`）；该文件 `LwipNat`（`:344` 起）用它在 guest 帧进 lwIP 前做用户态 NAT/解包、回程伪造 TCP/UDP 段。lwIP 栈本身不需要它（lwIP 是完整协议栈）；`tcpip-wire` 是给 JS 侧“窥视/改写报文”的。`tcpip/dist/index.js` 不 import 它。

---

## 8. `vendor/forge/forge.js`：node-forge 1.4.0 + mabbs TLS 1.2 补丁（纯 JS 密码学/PKI/TLS）

### 8.1 身份验证

| 检查 | 结果 |
|---|---|
| 文件头 | `var self = ...; var window = ...; var __create = Object.create; ...` esbuild 的 `__commonJS` wrapper（`forge.js:1-30`） |
| 模块注释 | `// node_modules/node-forge/lib/*.js`，共 **42 个**模块（`forge.js:32-17954`）；另有 `// (disabled):crypto`、`// forge-entry.js` |
| 入口/导出 | 尾部 `// forge-entry.js`：`var import_node_forge = __toESM(require_lib()); var export_forge = import_node_forge.default; export { export_forge as forge };`（`forge.js:17956-17961`）→ ESM 具名导出 **唯一 `forge`** |
| 模块集合 | 与 npm `node-forge` 1.4.0 / 1.4.5 的 `lib/` 对照：bundle 的 42 个全部存在；只缺浏览器网络/Worker 专用文件 `form.js, http.js, index.all.js, prime.worker.js, socket.js, tlssocket.js, xhr.js`。→ 是 node-forge 的**完整核心库**（非裁剪版） |
| 基线版本（反推） | **node-forge 1.4.0 + mabbs 本地 TLS 1.2 补丁**（高置信，重建比对）。bundle 内没有版本号/package.json；把 npm 的 1.3.1、1.3.2、1.3.3、1.4.0、1.4.1、1.4.2、1.4.3、1.4.4、1.4.5 逐一用同一 esbuild 配置（`--bundle --format=esm --platform=browser` + 相同 banner）重打包、规范化模块路径后与 vendor `diff`，变化行数分别约 425 / 193 / 192 / **137** / 455 / 456 / 969 / 993 / 1198；1.4.0 唯一接近。 |
| 本地补丁 | 与 1.4.0 的 17 个 diff hunk 中，3 个是“无 Node 环境”构建造成的死代码（`util.nextTick` → `if(false)`、`util.isNodejs=false`、`process.versions` → `(void 0).versions`）；其余 **14 个 hunk、+111/−18 行（净增 93 行）全部是 TLS 1.2 能力补丁**，位于 `tls.js`（vendor 行 12720-14752）与 `aesCipherSuites.js`（14796-14847）。详见 §8.2。**不能把它当原版 node-forge 描述。** |

**bundle 覆盖能力**（模块名即证据）：`aes, aesCipherSuites, asn1, asn1-validator, baseN, cipher, cipherModes, des, ed25519, hmac, jsbn, kem, log, md, md.all, md5, mgf, mgf1, oids, pbe, pbkdf2, pem, pkcs1, pkcs12, pkcs7, pkcs7asn1, pki, pss, random, rc2, rsa, sha1, sha256, sha512, ssh, tls, util, x509` 等。→ 对称/非对称加密、摘要、HMAC/PBKDF2、ASN.1、X.509 证书、CSR、PKCS#1/#7/#12、PEM、RSA 密钥生成、Ed25519、TLS 1.x 客户端/服务端状态机、SSH 等。全部纯 JavaScript 实现（含 `jsbn` 大整数），**不依赖 WebCrypto/OpenSSL**；`// (disabled):crypto` 表示打包时把 Node `crypto` 可选依赖置空，走纯 JS。

### 8.2 TLS 1.2 补丁细节（mabbs 对 node-forge 1.4.0 的本地修改）

**上游基线事实**（npm `node-forge@1.4.0`，检查时最新的 1.4.5 也一样）：`lib/tls.js` 里 `Versions.TLS_1_2 = {3,3}` 只是占位；`prf_sha256` 函数体是 `// FIXME: implement me for TLS 1.2`（空函数）；`SupportedVersions = [TLS_1_1, TLS_1_0]`，根本不协商 TLS 1.2；`MACAlgorithm.hmac_sha256` 只有枚举；`lib/aesCipherSuites.js` 只注册 `TLS_RSA_WITH_AES_128_CBC_SHA`(id `[0,47]`=0x002F) 与 `TLS_RSA_WITH_AES_256_CBC_SHA`(id `[0,53]`=0x0035)。即官方 node-forge 的 TLS 服务端最多到 TLS 1.1、记录 MAC 只支持 HMAC-SHA1，无法与只提供/优先 TLS 1.2 + SHA256 CBC 的 busybox 1.38 客户端正常握手。

**vendor 补丁内容**（都在 `vendor/forge/forge.js`）：

| 位置（vendor 行号） | 修改 | 作用 |
|---|---|---|
| 12720-12737 | 实现 `prf_sha256(secret,label,seed,length)`：P_SHA256（`A(i)=HMAC-SHA256(secret,A(i-1))`，输出 `HMAC(secret, A(i)+label+seed)` 串联并截断） | TLS 1.2 PRF |
| 12738-12751 | `tls_handshakeHash(c)`：TLS 1.2 取 `c.session.sha256.digest()`，旧版拼 MD5+SHA1；`prfForVersion(c)` 按版本选 `prf_sha256`/`prf_TLS1` | Finished 的种子与 PRF 选择 |
| 12766-12779 | 实现 `hmac_sha256(key,seqNum,record)`（与 `hmac_sha1` 同构，HMAC 算法换 SHA256） | TLS 1.2 SHA256 记录 MAC |
| 12826-12835 | `TLS_1_2` 加入 `tls.SupportedVersions = [TLS_1_2, TLS_1_1, TLS_1_0]`，默认 `tls.Version = TLS_1_2` | 服务端最高支持 TLS 1.2 |
| 13136-13152 | 版本协商改为“从 SupportedVersions 选 ≤ 客户端版本的第一个（最高）项”，没有则回退最低；修掉原来从 index 1 开始遍历的写法 | 正确接受 TLS 1.2 ClientHello，同时兼容旧客户端 |
| 13380-13383、13519-13521、13664-13672、14261-14265 | 会话新增 `sha256: forge2.md.sha256.create()`；在握手消息、CertificateVerify、Finished 等处与 md5/sha1 一起 `sha256.update(...)` | 维护 TLS 1.2 握手哈希 |
| 13496-13508、14225-14232 | `tls.handleFinished` 与 `tls.createFinished` 用 `prfForVersion(c)` 与 `tls_handshakeHash(c)` 计算/校验 12 字节 `verify_data` | TLS 1.2 Finished |
| 13825-13843 | `tls.generateKeys` 的 master secret 与 key expansion 都用 `prfForVersion(c)`；key expansion 的 seed 仍为 `server_random + client_random` | TLS 1.2 密钥导出 |
| 14751 | `forge2.tls.hmac_sha256 = hmac_sha256` | 给套件层使用 |
| 14796-14830 | 新增 `TLS_RSA_WITH_AES_128_CBC_SHA256`（id `[0,60]`=**0x003C**，enc_key 16，HMAC-SHA256，mac_length 32）与 `TLS_RSA_WITH_AES_256_CBC_SHA256`（id `[0,61]`=**0x003D**，enc_key 32，HMAC-SHA256，mac_length 32）；中文注释：“TLS 1.2 套件，busybox 1.38 主推”“busybox 1.38 的 CIPHER_ID1” | 补齐 busybox 优先的 CBC-SHA256 套件 |
| 14831-14847 | `initConnectionState` 中 `macFunc = sp.mac_algorithm === hmac_sha256 ? tls.hmac_sha256 : tls.hmac_sha1`；AES-CBC 加解密沿用已有 `encrypt_aes_cbc_sha1`/`decrypt_aes_cbc_sha1`，MAC 长度取 `sp.mac_length` | 让新 SHA256 套件真正用 HMAC-SHA256 记录 MAC（否则会静默用 SHA1） |

> **一句话**：官方 node-forge 只有 TLS 1.0/1.1 + AES-CBC-SHA1；mabbs 把它补成了 **TLS 1.2 + AES-CBC-SHA256** 的服务端，以便接住 guest 里 busybox wget 的 HTTPS 请求（随后 301 到明文代理）。补丁只改 TLS/套件层，没有改 RSA、X.509、ASN.1、AES 等其它模块。**注意：官方 npm 1.4.5 仍没有这些实现**；上游 1.4.5 反而在 ASN.1/GCM/base64 等方面有更多安全修复，所以“升级到官方新版”会丢掉该补丁且行为不等价，需重新移植。
>
> 另 3 个非补丁差异是平台构建产物：`util.nextTick` 分支变为 `if(false)`、`util.isNodejs=false`、`process.versions` 变 `(void 0).versions`（esbuild 在无 Node 环境下的死代码消除），不改变浏览器功能。

### 8.3 站点实际用法（`fetch-network.js`）

| 用法 | 位置 | 细节 |
|---|---|---|
| 二进制 ↔ Latin-1 字符串 | `fetch-network.js:9,19-23` | `forge.util.binary.raw.encode(u8)` / `.decode(str)`；网关在 `tlsDataReady/dataReady` 回调里用 `decBin(c.tlsData.getBytes())` 等（`:574-591`） |
| PEM 规范化 | `:25-29` | `forge.pki.certificateToPem(c)` / `privateKeyToPem(k)`；若传入的是 PEM 字符串则原样用 |
| 生成自签证书 | `:32-48` | `forge.pki.rsa.generateKeyPair({bits:2048})`；`forge.pki.createCertificate()`；序列号 `"01"`；有效期 now → +20 年；subject=issuer=`commonName="fetch-gateway"`；`cert.sign(keys.privateKey, forge.md.sha256.create())`；返回 `{cert,key}` PEM。网关初始化时若未传 `tlsCert/tlsKey` 就调用（`:623-625`）。**每次页面加载生成新 RSA-2048 密钥，纯 JS，可能消耗数百 ms 到数秒主线程**（实际耗时取决于浏览器；node-forge 大整数生成在浏览器主线程）。 |
| TLS 服务端（443） | `:512-602`，`createConnection` 在 `:559` | `forge.tls.createConnection({server:true, getCertificate, getPrivateKey, cipherSuites:[TLS_RSA_WITH_AES_256_CBC_SHA256, TLS_RSA_WITH_AES_128_CBC_SHA256, TLS_RSA_WITH_AES_256_CBC_SHA, TLS_RSA_WITH_AES_128_CBC_SHA], verifyClient:false, connected, tlsDataReady, dataReady, closed, error})`。仅这 4 个 **RSA 密钥交换 + AES-CBC + HMAC-SHA1/SHA-256** 套件（前两个 SHA256 套件是 mabbs 补丁新增，后两个 SHA1 套件是 node-forge 原有）；没有 ECDHE/ECDSA、没有 AEAD（GCM/ChaCha20）、没有 TLS 1.3。`tlsDataReady` 把密文写回 TCP；`dataReady` 收集明文直到 `\r\n\r\n`，解析请求行 path 与 Host 头，调用 `sendRedirect()`：`tls.prepare("HTTP/1.1 301 Moved Permanently\r\nLocation: http://host/path\r\nContent-Length: 0\r\nConnection: close\r\n\r\n"); tls.process(); tls.close()`；再关闭 TCP 写端。注意 `tls.prepare()` 要**原始二进制字符串**（`encBin` 的 Latin-1 字符串），不能传 `Uint8Array`（`:547-552` 注释）。 |
| 其他 API 引用 | 全文件 grep | 仅上述 + `forge.tls.CipherSuites`；没有用 forge 做上游 HTTPS 客户端（上游用浏览器 `fetch`）。 |

**它不是什么**：不是 guest 内核里的 TLS；不是 lwIP 的一部分；不是 HTTP 解析器；不提供 HTTPS 上游代理（443 仅重定向）。站点里的“HTTPS 站点可访问”实际链路是：guest `https://` → 443 forge 握手 → 301 到 `http://` → 80 端口 `createHttp` 代理 → 浏览器 `fetch("https://…")`（真实 TLS 由浏览器完成）。所以在 3D 桌面中 forge 应被建模为“**TLS 终结/升级重定向 + 本地证书生成**”，不是“加密整个互联网流量”。

---

## 9. `vendor/xterm`：终端渲染库

| 项 | 值 | 证据 |
|---|---|---|
| 文件 | `dist.js` 561,010 B（7,997 行，`wc -l` 为 7,996 因末行无换行；按注释分成 4 段）+ `xterm.css` 5,558 B | `vendor/xterm/dist.js:27,6086,6122,7986`；`xterm.css` |
| 组成 | `@xterm/xterm/lib/xterm.js`（行 27-6085，约 413,683 B）、`@xterm/addon-fit/lib/addon-fit.js`（6086-6121，约 2,113 B）、`@xterm/addon-webgl/lib/addon-webgl.js`（6122-7985，约 143,466 B）、`xterm/src.js` 入口（7986-7997） | 分段字节数按注释偏移计算 |
| 版本 | **xterm 5.5.0**（强证据：`xterm.css` 与 npm `@xterm/xterm@5.5.0/package/css/xterm.css` 仅差末尾换行；xterm 部分首个 webpack 模块 id `4567` 与 5.5.0 相同，6.0.0 为 `2840` 且代码量约为 1.7 倍）；**addon-fit 0.10.0**（与 npm 0.10.0 的 token 骨架除末尾 sourceMappingURL 注释外一致）；**addon-webgl 0.18.0**（模块 id `965`、开头常量与 0.18.0 一致；0.19.0 代码量约为其 2.4 倍，明显不是）。源码经 esbuild 重新格式化/重命名变量（如 `e2/t2`），因此不能直接哈希比对 JS；CSS 是逐字节证据。 | `vendor/xterm/dist.js:27-32`；npm 包下载到 `/tmp/xtermcheck` 对照 |
| 导出 | `export { export_FitAddon as FitAddon, export_Terminal as Terminal, export_WebglAddon as WebglAddon }`（`dist.js:7986-7997`） | 三个具名导出；无默认导出 |
| 作用 | 页面 DOM 终端：`new Terminal({convertEol:true,font...,theme:{...}})`、`FitAddon.fit()`、`term.open(...)`、`WebglAddon` 加载（try/catch 降级）；与 `consoleDevice` 通过 `term.onData`/`term.write(data, resolve)` 桥接（`index.html:163,248-282,345-371`）。仅渲染，无内核/网络逻辑。 | 站点根文件 |

> xterm.js 的公开 API 面很大（Terminal buffer、parser、Unicode、renderer、addons 等），但站点只用了上述三个类；网站若列功能请以 `Terminal/FitAddon/WebglAddon` 为准。`xterm.css` 被 `index.html:9` `@import`。

---

## 10. 站点集成事实（root 边界，用于交叉核对，不在本任务写入范围）

| 集成点 | 代码 | 事实 |
|---|---|---|
| 终端输入/输出 | `index.html:345-364` | `term.onData` → ReadableStream → `TextEncoderStream` → `consoleDevice(stdin, stdout)`；stdout 用 `term.write(data, resolve)` 返回 Promise 形成背压 |
| 终端尺寸 | `index.html:366-371` | boot 前 `resizeConsole()` 写入 term 当前 cols/rows；之后 `term.onResize → ttyConsole.resize`；窗口 resize 触发 `termFit.fit()` |
| 设备列表 | `index.html:419-426` | `[ttyConsole, entropyDevice(), ethernetDevice(network)]`，可选 `fileSystemDevice(hostfs.fs,{tag:"hostfs",cache:true})`；没有 block/vsock |
| 启动参数 | `index.html:429-434` | `cpus: Math.min(8, navigator.hardwareConcurrency)`、`cmdline:"quiet"`、`initcpio: new Uint8Array(initcpio)`（`initramfs.cpio` 为 gzip，571,922 B）、`devices` |
| 跨源隔离 | `index.html:338-343`；`coi-serviceworker.min.js` | 未隔离直接报错退出；共享内存要求 COOP/COEP |
| 网关/交换机 | `index.html:390-409`；`fetch-network.js:647-730` | `ethernetNetwork()` → `ethernetDevice(network)` + `fetchInternetGateway(network, {gatewayIp:"10.0.2.2", gatewayMac:randMac(), syntheticIp:"203.0.113.1", forceHttps:true, execPort:20728, ...})`；内部 2×tap + `createStack` + `createHttp(stack.tcp)` + forge TLS |
| hostfs | `hostfs.js:1-6,637`；`index.html:182,425` | File System Access API 目录 → `FS` 后端 → `fileSystemDevice`（tag `"hostfs"`）→ guest `/mnt/host`；不支持浏览器时不加该设备 |
| VLESS/P2P | `vless-gateway.js:7,344`；`webrtc-p2p.js`；`index.html:163-167` | `vless-gateway.js` 是 `tcpip-wire.js` 唯一直接消费者；WebRTC P2P 向同一个 `ethernetNetwork` 注入端口；均由 root 分析覆盖 |

**“3D 桌面物件 → 真实功能”建议映射（基于以上事实）**：

| 桌面物件 | 对应真实组件 | 一句话真实功能 | 可展示的硬事实 |
|---|---|---|---|
| 显示器/终端屏幕 | xterm 5.5.0 + virtio-console `/dev/hvc0` | 把 guest tty 字节流渲染成可交互终端 | 80×24 初始；`resize` → config IRQ → SIGWINCH；stdout 写入 await xterm 背压 |
| 电源/主板/CPU 芯片 | `vmlinux.wasm` Linux 7.1.5 `arch/wasm` + `spawnMachine` | 单文件 4.32 MB 内核，在浏览器里启动多 vCPU | 33 imports / 8 exports；共享内存；`cpus ≤ 8`；`boot()` |
| 一串“应用程序/进程”积木 | `binfmt_wasm` + Worker 用户模块 | guest 里每个命令本质是 WASM 程序（busybox 1.23 MB） | 仅允许 4 种导入；`compile_begin/write/end`；fork 拷贝内存 |
| 随机数骰子/熵源 | `entropyDevice` (virtio-rng, id 4) | 给内核随机池喂 `crypto.getRandomValues` | 因 SAB 限制需先拷到普通数组再拷回 |
| 网线/交换机 | `ethernetNetwork()` + `ethernetDevice` | 纯 JS 学习型 L2 交换机，MAC 学习/泛洪 | 帧上限 256 待处理；12 字节 virtio-net 头；随机本地管理 MAC |
| 路由器/猫 | `tcpip.wasm`（lwIP）+ `tcpip/dist` | 浏览器侧真实 TCP/IP 协议栈（TAP/TUN/bridge/loopback、TCP/UDP/ICMP、DNS 客户端） | 93 KB lwIP WASM；100 ms 定时驱动；`createStack` 唯一导出 |
| 浏览器/网页面板 | `tcpip-http/http_parser.wasm`（llhttp）+ `createHttp` | HTTP/1.1 客户端 `fetch` 与服务端 `serve` | 56 KB llhttp WASM；4 个 env 回调；仅 `http:`；chunked/streaming |
| 挂锁/证书/信封 | `forge`（node-forge） | 生成 RSA-2048 自签证书，在 443 终止 TLS 并 301 升级到明文代理 | 42 模块 584 KB；纯 JS；RSA-CBC 套件；每次加载重新生成密钥 |
| 文件柜/USB 盘 | `hostfs` → `fileSystemDevice`（virtio-fs, id 26） | 把本地文件夹经 FUSE 7.45 挂进 guest `/mnt/host` | max_write/readahead 1 MiB；无 DAX/direct I/O；写后端必须 flush+fsync |
| 网卡/集线器小盒 | `virtio-net` + `tap/bridge` | guest NIC 与 lwIP tap 在同一切换机交换帧 | 双 TAP：10.0.2.2/24 + 203.0.113.1/24 |
| 电缆/接线盒（可选） | `tcpip-wire.js` | JS 侧直接拆装 Ethernet/ARP/IPv4/ICMP/TCP/UDP 报文 | 46 导出；仅 VLESS NAT 使用；IPv6 只有地址工具 |
| 未插上的扩展卡（可选） | `blockDevice` / `vsockDevice` | 包自带但站点未启用的 virtio 设备 | block 2 / vsock 19；仅 API 展示，不要标为“运行中” |

---

## 11. 限制、未解问题与严谨性说明

1. **node-forge 版本是“重建比对”反推，不是声明值**：bundle 无版本字段；但重建 1.3.1–1.4.5 各发布版后，1.4.0 以 17 hunk（含 3 个构建死代码差异 + 14 个 TLS 补丁 hunk）显著最接近，其余版本差异 192–1198 行。可写“node-forge 1.4.0 + mabbs TLS 1.2 补丁（据源码重建比对推断）”。补丁功能（P_SHA256、hmac_sha256、TLS 1.2、两个 SHA256 CBC 套件）是代码级确定事实，不依赖版本推断。
2. **lwIP / llhttp 版本未知**：`tcpip.wasm`、`http_parser.wasm` 均无版本串或 producers 段；只能按源码路径/错误串确认项目身份。`tcpip`/`tcpip-http`/`tcpip-wire`/`forge`/`xterm` 目录都没有 `package.json`，因此 npm 版本号不可从仓库直接得出（xterm 通过 CSS/模块 id 反推；forge 通过 esbuild 重建比对反推出 1.4.0 基线并识别出 TLS 补丁）。
3. **@tombl/linux 0.0.0-5220715e 不在 npm 公开版本列表**：已用 GitHub API 核对上游 commit 5220715e 存在且日期/标题吻合；tarball 的 `tools/wasm` 无 dist/vmlinux，所以无法做字节级“上游发布包 vs vendor”对照。vendored package.json 版本串、commit 日期、内核 banner 三者相互吻合。
4. **`vmlinux.wasm` 的 start 段函数（索引 34）未反编译**；`trigger_irq_for_cpu` 仅知导出名/索引，JS 不直接调用。`boot()` 内部流程只从导入/导出/字符串与运行代码推断，未做内核源码级逐函数验证（上游源码可作为进一步深挖）。
5. **block `GET_ID`** 仅记录日志并返回 OK，没有填充 ID 数据；若 guest 依赖该命令会拿到未初始化内容（非本站使用路径，但应如实记录）。
6. **vsock/block 未在站点启用**：它们存在于 vendor 导出与 `index.html` import 列表之外；`index.html:164` 的 import 只有 `consoleDevice, entropyDevice, spawnMachine, ethernetDevice, ethernetNetwork, fileSystemDevice`。因此任何“站点里运行着块设备/vsock”的说法都不成立。
7. **“CPU 数 = Worker 数”是文档简化**：d.ts 说 one Web Worker per virtual CPU，但实际代码是主线程实例化内核并 `boot()`，Worker 由内核 `spawn_worker` 按需创建（含额外 vCPU 与内核线程）。`cpus` 写入设备树 `chosen.ncpus`；站点传 `Math.min(8, hardwareConcurrency)`。不要断言“每个 vCPU 一定各占一个 Worker 且主线程不跑内核”。
8. **`tcpip-wire.js` 与 `vendor/tcpip/dist/index.js` 内嵌 `@tcpip/wire` 不是同一份构建**：前者可读、含注释、46 导出，后者是压缩进 bundle 的内部工具（仅内部小函数），版本/内容可能有差异；root 只用前者。
9. **`xterm` 版本为反推**：CSS 逐字节匹配 5.5.0 是最强证据；JS 经 esbuild 重格式化，故未做哈希级全文件相等证明。addon 版本同理（fit 0.10.0 很强、webgl 0.18.0 高置信）。
10. 文中所有运行时数字（大小/行数/hash/imports/exports/wasm 内存限制）均为本次实测；`vendor/tcpip/dist/index.js` 等压缩文件的行号以当前工作区文件为准。

---

## 12. 复现命令（供其他分析员验证）

```bash
# 大小与哈希
cd mabbs-linux/vendor
sha256sum linux/vmlinux.wasm tcpip/tcpip.wasm tcpip-http/http_parser.wasm forge/forge.js xterm/dist.js

# 解析任意 wasm 的 import/export/section（Python 标准库即可；完整实现见 /tmp 脚本或本文 §3.3/§5.1）
python3 - <<'PY'
b=open('linux/vmlinux.wasm','rb').read()
print(len(b), b.find(b'Linux version'), b[b.find(b'Linux version'):b.find(b'Linux version')+110])
PY

# 提取 wasm 内字符串
strings -n 8 tcpip/tcpip.wasm | grep -E 'lwip|LWIP' | head
strings -n 8 tcpip-http/http_parser.wasm | grep -E 'Expected HTTP|llhttp|Invalid method' | head

# node-forge 模块清单
grep -n '^// node_modules/node-forge/lib/' forge/forge.js | wc -l

# forge 补丁检查：中文注释 + TLS 1.2 新增符号
grep -n 'busybox 1.38\|prf_sha256\|hmac_sha256\|TLS_RSA_WITH_AES_128_CBC_SHA256\|TLS_RSA_WITH_AES_256_CBC_SHA256' forge/forge.js | head -20
# 重建上游 1.4.0 做 diff（esbuild 来自 mabbs-linux-atlas/node_modules/.bin/esbuild）：
#   out-1.4.0.js 与 vendor 规范化路径后 diff；预期仅 Node 死代码 3 处 + TLS 补丁 14 hunk

# 运行时关联（root）
grep -n 'createStack\|createHttp\|forge\.' fetch-network.js | head -30
grep -n 'consoleDevice\|entropyDevice\|ethernetDevice\|fileSystemDevice\|spawnMachine' index.html
```

---

### 附：机器可读摘要

同目录 `runtime.json` 包含：全部产物大小/完整 SHA-256、vmlinux 段表/完整 imports/exports、virtio 设备参数表、tcpip/tcpip-http 完整 ABI、createStack/createHttp API、forge 模块清单、xterm 版本推断证据、站点集成字段与“物件 → 功能”映射，适合网站构建脚本直接消费。
