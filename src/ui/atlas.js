import { STATIONS } from '../data/stations.js';
import { INITRAMFS_FILES } from '../data/initramfs-files.js';

export const ATLAS_SECTIONS = [
  { id: 'atlas-overview', label: '总览' },
  { id: 'atlas-runtime', label: '运行栈' },
  { id: 'atlas-network', label: '网络与出网' },
  { id: 'atlas-stations', label: '桌面机关' },
  { id: 'atlas-initramfs', label: 'Initramfs' },
  { id: 'atlas-engineering', label: '工程观察' },
];

const e = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const fmt = (n) => n.toLocaleString('en-US');

function sec(id, num, title, lead, body) {
  return `<section class="atlas-section" id="${id}">
    <div class="atlas-sec-head"><div><div class="ash-num">${num}</div><h2>${title}</h2></div></div>
    ${lead ? `<p class="atlas-sec-lead">${lead}</p>` : ''}
    ${body}
  </section>`;
}

/* ================================================================== */
export function buildAtlasHTML() {
  let html = '';

  /* ------------------------------ 00 · 总览 ------------------------------ */
  html += `<section class="atlas-hero" id="atlas-overview">
    <div class="ah-kicker">THE BLUEPRINT · 全量文件与数据流</div>
    <h2>一张书桌，<em>一整个</em><br/>浏览器原生的 Linux 工作站。</h2>
    <p class="ah-lead"><strong>Mayx's Blog Terminal</strong> 是一个跑在静态网页里的真 Linux 终端：<code>vmlinux.wasm</code> 是 Linux 7.1.5 的 WebAssembly 构建，用户态 BusyBox 也是 WASM；上面再搭出博客 CLI、以太网网关、hostfs、反向代理、WebRTC 点对点隧道与 VLESS 出网。它不是模拟终端，也不是后端服务——整间「机房」由 53 个受版本控制的文件、约 6.6 MB 的静态资源，以及你浏览器里的一个标签页组成。</p>
    <div class="atlas-stats">
      <div class="atlas-stat" style="--sc:var(--mint)"><strong>53<small>files</small></strong><span>TRACKED · 65 COMMITS · 1 AUTHOR</span></div>
      <div class="atlas-stat" style="--sc:var(--amber)"><strong>4.32<small>MB</small></strong><span>VMLINUX.WASM · LINUX 7.1.5</span></div>
      <div class="atlas-stat" style="--sc:var(--sky)"><strong>25<small>files</small></strong><span>INITRAMFS · 378 BUSYBOX APPLETS</span></div>
      <div class="atlas-stat" style="--sc:var(--violet)"><strong>10<small>stations</small></strong><span>DESK OBJECTS MAPPED TO REAL CODE</span></div>
    </div>
    <div class="atlas-hero-grid">
      <div class="atlas-panel">
        <div class="atlas-panel-label">One machine, six layers · 纵向运行栈</div>
        <div class="layer-stack">
          <div class="layer-row"><div class="layer-tag">界面</div><div class="layer-boxes"><div class="layer-box hl-mint"><strong>xterm.js 5.5.0</strong><small>Terminal + FitAddon + WebglAddon</small></div><div class="layer-box"><strong>index.html</strong><small>启动编排 · 事件绑定 · 状态机</small></div><div class="layer-box"><strong>终端里的博客</strong><small>blog / list / show / open / comment / about</small></div></div></div>
          <div class="layer-arrow">↕ stdin · stdout · backpressure</div>
          <div class="layer-row"><div class="layer-tag">宿主桥</div><div class="layer-boxes"><div class="layer-box hl-sky"><strong>fetch-network.js</strong><small>fetch 网关 · lwIP · forge TLS · DoH</small></div><div class="layer-box"><strong>hostfs.js</strong><small>File System Access → virtio-fs</small></div><div class="layer-box"><strong>webrtc-p2p.js</strong><small>DataChannel ↔ Ethernet</small></div><div class="layer-box"><strong>vless-gateway.js</strong><small>LwipNat + VLESS/WSS</small></div></div></div>
          <div class="layer-arrow">↕ virtio,wasm · shared memory · IRQ</div>
          <div class="layer-row"><div class="layer-tag">虚拟硬件</div><div class="layer-boxes"><div class="layer-box hl-amber"><strong>virtio-console</strong><small>hvc0</small></div><div class="layer-box hl-amber"><strong>virtio-net</strong><small>eth0</small></div><div class="layer-box hl-amber"><strong>virtio-fs</strong><small>hostfs → /mnt/host</small></div><div class="layer-box hl-amber"><strong>virtio-entropy</strong><small>crng</small></div><div class="layer-box"><strong>block · vsock</strong><small>已实现未接线</small></div></div></div>
          <div class="layer-arrow">↕ 33 imports · 8 exports · 11,067 functions</div>
          <div class="layer-row"><div class="layer-tag">内核</div><div class="layer-boxes"><div class="layer-box hl-coral"><strong>vmlinux.wasm</strong><small>Linux 7.1.5 (nixbld@localhost) · clang 19.1.7 / LLD 19.1.7 · SMP · wasm32 · 4,324,823 B</small></div></div></div>
          <div class="layer-arrow">↕ binfmt_wasm · linux.syscall · /init</div>
          <div class="layer-row"><div class="layer-tag">用户态</div><div class="layer-boxes"><div class="layer-box hl-mint"><strong>WASM BusyBox</strong><small>v1.38.0.git · 378 applets · 1,230,518 B</small></div><div class="layer-box"><strong>/init + 博客 CLI</strong><small>proc/sys/devtmpfs · blog · httpd</small></div><div class="layer-box"><strong>httpd + status.cgi</strong><small>guest :80 · POSIX sh JSON</small></div></div></div>
          <div class="layer-arrow">↕ COOP/COEP · Service Worker · 外部 WSS / DoH / fetch</div>
          <div class="layer-row"><div class="layer-tag">浏览器</div><div class="layer-boxes"><div class="layer-box hl-violet"><strong>coi-serviceworker</strong><small>crossOriginIsolated 门禁</small></div><div class="layer-box"><strong>sw.js</strong><small>/http/&lt;port&gt;/ 反向代理</small></div><div class="layer-box"><strong>浏览器原生能力</strong><small>fetch · TLS · WebRTC · CSPRNG · FSA</small></div></div></div>
        </div>
      </div>
      <div class="atlas-panel">
        <div class="atlas-panel-label amber">Three counter-intuitive truths · 三个反直觉事实</div>
        <h3>① 不是模拟器，连用户态都是 WASM</h3>
        <p>内核导入 <code>env.memory</code>（shared memory32），把 <code>vmlinux.wasm</code> 真正 <code>boot()</code> 起来；<code>/bin/busybox</code> 开头是 <code>\\0asm</code>，经内核里的 <code>arch/wasm/kernel/binfmt_wasm.c</code> 作为 WASM 进程执行，系统调用直接转发给同 Worker 里的内核实例。</p>
        <h3>② 整个互联网，是一个假 IP 和一次 Host 头还原</h3>
        <p>guest 的 DNS A 记录永远答 <code>203.0.113.1</code>；lwIP 双 tap 接住所有发往这个地址的包，代理从 <code>Host</code> 头还原真实域名，再交给浏览器的 <code>fetch()</code> 真正出网。TLS 在 443 端口被 forge 终结成一张 301 旋转门。</p>
        <h3>③ 宿主与 guest 的总线，是 HTTP 上的一段 eval</h3>
        <p><code>jsexec</code> 把 JS POST 到 <code>10.0.2.2:20728</code>，宿主页使用 <code>(0,eval)(src)</code> 在全局作用域执行并 <code>await</code> 结果。打开浏览器窗口、选择本地文件夹、交换 WebRTC SDP——所有“越界”操作都从这里发生，且没有沙箱。</p>
      </div>
    </div>
  </section>`;

  /* ------------------------------ 01 · 运行栈 ------------------------------ */
  const artifacts = [
    ['vmlinux.wasm', '4,324,823 B', 'Linux 7.1.5 内核 · wasm32 · 11,067 个定义函数 · 33 imports / 8 exports', 'amber'],
    ['initramfs.cpio', '571,922 B', 'gzip 压缩的 newc CPIO → 1,273,856 B；25 文件 + 11 目录；全部 0644/0755 · root:root', 'mint'],
    ['/bin/busybox', '1,230,518 B', 'WASM MVP 用户态 · BusyBox v1.38.0.git (1980-01-01) · 378 applets · 无 WASI，导入 linux.syscall', 'mint'],
    ['tcpip.wasm', '93,857 B', 'lwIP 编译为 WASI WASM：raw/tcp/udp/icmp/etharp/bridgeif；286 个定义函数，被 index.js 包成 createStack()', 'sky'],
    ['http_parser.wasm', '56,324 B', 'llhttp 编译为 WASI WASM：仅 4 个 env 回调，解析 HTTP/1.1 请求与响应，供 tcpip-http 的 fetch/serve 使用', 'sky'],
    ['forge.js', '584,581 B', 'node-forge 1.4.0 + 本地 TLS 1.2 补丁（新增 AES-CBC-SHA256 两套件、PRF_SHA256、verify_data）；不是原版', 'violet'],
    ['xterm/dist.js', '561,010 B', '@xterm/xterm 5.5.0 + addon-fit 0.10.0 + addon-webgl 0.18.0 的单文件合包', 'coral'],
    ['tcpip-wire.js', '26,474 B', '可读的以太网/ARP/IPv4/ICMP/TCP/UDP 编解码与校验和，46 个导出；仅 vless-gateway.js 使用', 'violet'],
  ];
  const virtioRows = [
    ['console', '3', 'hvc0', '2 queues · SIZE 特性', 'on', '串口：xterm stdin/stdout ↔ /dev/hvc0；resize 写 config，触发 SIGWINCH'],
    ['net', '1', 'eth0', 'VIRTIO_NET_F_MAC · 256 帧缓冲', 'on', '12B virtio-net 头 + 以太网帧；ethernetNetwork() 是学习型 L2 交换机'],
    ['entropy', '4', 'crng', '1 queue', 'on', '用 crypto.getRandomValues 填内核随机请求；因共享内存限制先拷普通数组再拷回'],
    ['virtio-fs', '26', 'hostfs', 'FUSE 7.x · max_write 1 MiB · 16 pages', 'opt', 'hostfs.js 的 BrowserFS 后端；cache:true 仅给 FUSE 元数据/名字 1s 缓存'],
    ['block', '2', '—', 'RO/FLUSH · 512B 扇区', 'off', '已实现读写块设备与 GET_ID；站点未接入（早期版本曾用作 8MB RAM 盘）'],
    ['vsock', '19', '—', 'guest CID 3 · 256 KiB credit · 2048B payload', 'off', '流式主机 RPC；站点未接入，宿主通信改走 jsexec HTTP'],
  ];
  html += sec('atlas-runtime', '01 / RUNTIME', '不是虚拟机，是<em>真内核</em>。', '把浏览器当成一块能跑 WebAssembly 的裸机：@tombl/linux 负责把 Linux 内核编译成 WASM、生成设备树、分配共享内存，并在主线程与 Worker 之间调度多个 vCPU / 内核线程。', `
    <div class="atlas-h3">关键工件 <small>KEY ARTIFACTS · 全部来自 vendor/ 实测</small></div>
    <div class="atlas-table-wrap"><div class="atlas-table-scroll"><table class="atlas-table"><thead><tr><th>工件</th><th>大小</th><th>它到底是什么</th></tr></thead><tbody>
      ${artifacts.map(([n, b, d, c]) => `<tr><td><span class="atlas-tag ${c}">${e(n)}</span></td><td class="t-mono">${e(b)}</td><td>${e(d)}</td></tr>`).join('')}
    </tbody></table></div></div>

    <div class="atlas-grid-2" style="margin-top:16px">
      <div class="atlas-card" style="--cc:var(--amber)">
        <div class="ac-kicker"><i></i>BOOT SEQUENCE · spawnMachine()</div>
        <h3>从 23 页内存到 root shell</h3>
        <ul>
          <li>读取 <code>vmlinux.wasm</code> 的内存导入（<code>env.memory</code>，shared memory32，min 23 / max 65,536 页），校验自定义段 <code>.linux.sections</code> 与 <code>.linux.initramfs</code>。</li>
          <li>初始页数 = <code>23 + ceil(571,922 / 65,536) = 32 页 = 2 MiB</code>；JS 侧实际上限 <code>0x1000</code> 页 = <strong>256 MiB</strong>。</li>
          <li>生成设备树：<code>chosen.bootargs = "console=hvc0 quiet"</code>、<code>ncpus</code>、64 字节 <code>rng-seed</code>、initrd 地址范围；每个设备一个 <code>virtioN</code> 节点（<code>compatible:"virtio,wasm"</code>）。</li>
          <li>主线程实例化并 <code>boot()</code>；内核通过 <code>kernel.spawn_worker</code> 让额外 vCPU / 内核线程在独立 Worker 中实例化同一模块并共享同一块内存。</li>
          <li>用户态 WASM 由内核分块读入、校验后实例化；其 <code>linux.syscall</code> 调用直接进入同 Worker 的内核实例。</li>
        </ul>
      </div>
      <div class="atlas-card" style="--cc:var(--coral)">
        <div class="ac-kicker"><i></i>VIRTIO, WASM · 六种虚拟设备</div>
        <h3>不是 PCI，是共享内存里的 virtqueue</h3>
        <p>JS 侧的 packed virtqueue 直接读写共享内存；<code>notify</code> 后经微任务合并，再 <code>trigger_irq(irq)</code> 通知内核。当前站点实际启用的设备是 console、entropy、ethernet 与可选的 virtio-fs：</p>
        <div class="atlas-table-scroll" style="margin-top:8px"><table class="atlas-table"><thead><tr><th>设备</th><th>ID</th><th>状态</th><th>用途</th></tr></thead><tbody>
          ${virtioRows.map(([n, id, tag, feat, st, use]) => `<tr><td><code>${e(n)}</code></td><td class="t-mono">${id}</td><td><span class="atlas-tag ${st === 'on' ? 'on' : st === 'opt' ? 'warn' : 'standby'}">${st === 'on' ? '已接线' : st === 'opt' ? '可选' : '未接线'}</span></td><td>${e(use)}</td></tr>`).join('')}
        </tbody></table></div>
      </div>
    </div>

    <div class="atlas-h3">宿主侧的三个协议引擎 <small>HOST-SIDE ENGINES</small></div>
    <div class="atlas-grid-3">
      <div class="atlas-card" style="--cc:var(--sky)"><div class="ac-kicker"><i></i>TCP/IP · TUNNEL · ROUTER</div><h3>lwIP + llhttp <em>WASM</em></h3><p><code>tcpip.wasm</code> 是 lwIP（不是 smoltcp）：提供 TCP/UDP/ICMP 与 loopback/TUN/TAP/Bridge 接口，每 100 ms 驱动一次定时器。<code>http_parser.wasm</code> 是 llhttp。两者由 <code>createStack()</code> 与 <code>createHttp(tcp)</code> 包成类 Web Streams API；网关同时扮演「模拟互联网的出口」和「反向代理的客户端」。</p></div>
      <div class="atlas-card" style="--cc:var(--violet)"><div class="ac-kicker"><i></i>CRYPTO · TLS 1.2 · PATCHED</div><h3>node-forge 1.4.0 <em>+ 93 行本地补丁</em></h3><p>官方 1.4.0 的 <code>prf_sha256</code> 还是 FIXME，且只支持 AES-CBC-SHA1 套件；本仓库的 forge 补全了 SHA-256 PRF / handshake hash / record MAC，并新增 <code>TLS_RSA_WITH_AES_128/256_CBC_SHA256</code>。没有 ECDHE、AEAD 或 TLS 1.3——只为接住 BusyBox 1.38 的 HTTPS 握手。</p></div>
      <div class="atlas-card" style="--cc:var(--mint)"><div class="ac-kicker"><i></i>TERMINAL · RENDERING</div><h3>xterm.js 5.5.0 <em>+ 两枚 addon</em></h3><p>FitAddon 让终端跟随视口；WebglAddon 在支持的浏览器接管渲染，不支持时 try/catch 静默退回 DOM。真正的流控来自 <code>term.write(data, resolve)</code> 的完成回调与 Readable/WritableStream 的背压，而不是在内存里无界拼接。</p></div>
    </div>
  `);

  /* ------------------------------ 02 · 网络与出网 ------------------------------ */
  html += sec('atlas-network', '02 / NETWORK & EGRESS', '同一张网卡，<em>两套世界观</em>。', 'Direct 模式下，整个互联网被折叠成合成 IP 203.0.113.1，真实目的地从 Host 头里还原；VLESS 模式下，DNS 改答真实 IP，LwipNat 把任意目标改写成 10.0.2.2 的本地 NAT 端口，再 splice 进 WSS 隧道。两套路径共用同一张 lwIP 栈与同一个 guest。', `
    <div class="flow-grid">
      <div class="atlas-flow" style="--fc:var(--sky)">
        <div class="af-title"><i></i>DIRECT MODE · fetch() 网关</div>
        <h4>假 IP 折叠互联网 · 一次 HTTP 请求的完整旅程</h4>
        <ol>
          <li><code>wget http://example.com/</code>：DNS A → <code>203.0.113.1</code>（合成 IP，60s TTL）。AAAA 返回 NOERROR 空答案。</li>
          <li>lwIP 双 tap：<code>tapA = 10.0.2.2/24</code> 回 ARP 与路由；<code>tapB = 203.0.113.1/24</code> 接住真实 SYN，让目标「合法落地」；若只有 tapA，SYN 会被静默丢弃。</li>
          <li>80 端口明文代理：按 <code>Host</code> 头 + 端口后缀规则拼回真实 URL；<code>forceHttps:true</code> 默认把上游升级为 <code>https://</code>，交给浏览器 <code>fetch()</code>，响应流式写回 guest。</li>
          <li>直连 443 的客户端：forge 用 RSA-2048 自签证书终结 TLS 1.2，读出请求头后回 <code>301 Location: http://host/path</code>，再走上一行。就是一张 TLS 旋转门。</li>
          <li>其他 DNS 类型（CNAME/MX/…）按 RFC 8484 wire 格式经 <code>https://dns.mayx.eu.org/dns-query</code> 转发；浏览器 fetch 失败时可退化到 CORS 代理。</li>
        </ol>
      </div>
      <div class="atlas-flow" style="--fc:var(--violet)">
        <div class="af-title"><i></i>VLESS MODE · 秘密隧道</div>
        <h4>DoH 真 IP + LwipNat DNAT/splice · WSS 出网</h4>
        <ol>
          <li><code>window.switchToVless(wssUrl, uuid)</code>：校验 UUID，创建 <code>TunnelManager</code>，置 <code>gw._vlessMode = true</code>，DNS 的 A 查询改走 DoH 拿真实 IP。</li>
          <li>guest SYN → 真实目标 IP:port。拦截器用 <code>tcpip-wire.js</code> 解析以太网 / IPv4 / TCP，校验校验和，<code>rewriteFrame</code> 把目标改成 <code>10.0.2.2:natPort</code>（20000–60000）后注入同一 lwIP 栈，原 TCP options/MSS 保留。</li>
          <li>lwIP 的 listener accept 连接，<code>_serveTcp</code> 从隧道取数据并 splice；回程 <code>untranslate</code> 把源地址从 10.0.2.2:natPort 改回真实目标，guest 完全察觉不到中间商。</li>
          <li>VLESS 请求头是明文 <code>[0x00 | UUID 16B | addons len 0 | cmd | port BE | ATYP | addr]</code>；UDP 用独立的 addr+port+length 封装；安全完全依赖浏览器的 <code>wss://</code> TLS。</li>
          <li>一条 guest 连接 ↔ 一条 WSS（无 mux）；建连失败按 500ms→8s 指数退避最多 6 次；中途断开则通知网关清理 guest 连接。<code>switchBackToDirect()</code> 可完整回到 fetch 模式。</li>
        </ol>
      </div>
      <div class="atlas-flow" style="--fc:var(--amber)">
        <div class="af-title"><i></i>JSEXEC · 宿主总线</div>
        <h4>一段 POST 到 10.0.2.2:20728 的 JavaScript</h4>
        <ol>
          <li>guest 的 <code>/bin/jsexec</code> 用 <code>mktemp</code> 收集 stdin，再 <code>wget --post-file</code> POST 到网关的 HTTP 服务。</li>
          <li><code>execHandler</code> 读取 body，<code>(0,eval)(src)</code> 在当前页面全局作用域执行；Promise 会被 await，最终 <code>String()</code> 化，空值为空串。</li>
          <li>错误也被捕获成 <code>"Error: …"</code> 文本，HTTP 状态永远是 200——所以调用方必须自己判断返回值。</li>
          <li>调用者：<code>fetch_articles</code>、<code>comment</code>、<code>open</code>、<code>mount_host / umount_host</code>、<code>connector</code>。它可以触达 <code>window.open</code>、文件选择器与 WebRTC 全局函数。</li>
        </ol>
      </div>
      <div class="atlas-flow" style="--fc:var(--mint)">
        <div class="af-title"><i></i>HOSTFS · 本地文件夹直通车</div>
        <h4>showDirectoryPicker → BrowserFS → virtio-fs</h4>
        <ol>
          <li><code>createHostDirectoryFS()</code> 先建一个空 root 的 BrowserFS；只有 <code>HOSTFS_SUPPORTED</code>（存在 showDirectoryPicker）时页面才把它作为 <code>fileSystemDevice</code> 加入设备并挂 tag <code>hostfs</code>。</li>
          <li><code>mount_host</code> 经 jsexec 调 <code>window.mountHostFolder()</code>：用户手势中弹出文件夹选择器，<code>attach()</code> 绑定句柄并申请 readwrite 权限。</li>
          <li>guest 执行 <code>mount -t virtiofs hostfs /mnt/host</code>；此后 FUSE 请求变成对 FileSystemDirectoryHandle 的读写。</li>
          <li>终版直写：每次 write 都是 <code>createWritable({keepExistingData:true}) → seek → write → close</code>；flush/fsync 空实现；rename 是非原子复制+删除，失败可能留下不完整目标。</li>
        </ol>
      </div>
      <div class="atlas-flow" style="--fc:var(--coral)">
        <div class="af-title"><i></i>WEBRTC P2P · 局域网二层隧道</div>
        <h4>两个人肉快递的 SDP token</h4>
        <ol>
          <li><code>initP2p(network, gateway)</code> 在终端页初始化时挂上一个交换机端口 bridgePort，按需连到 DataChannel。</li>
          <li><code>showLocalSdp()</code>：随机 10.0.2.3–253 的 IP，建 <code>RTCPeerConnection({iceServers:[]})</code>，DataChannel 设为 <code>{ordered:false, maxRetransmits:0}</code>，等待 ICE 收集后把 <code>{sdp, role, ip}</code> gzip+base64 成单行 token。</li>
          <li><code>connector</code> 把 token 打印给你；对端执行 <code>connector '&lt;token&gt;'</code> 得到 answer token 再贴回。全程没有信令服务器。</li>
          <li>bridge 只放行广播与发给已学 peerMac 的单播；拦截目的为 10.0.2.2 的 ARP，防止对端网关劫持默认路由；64 字节 h*31 指纹 + 1s TTL 防止广播在隧道里回环。</li>
        </ol>
      </div>
      <div class="atlas-flow" style="--fc:var(--violet)">
        <div class="af-title"><i></i>REVERSE PROXY · 敲开 guest 的 80 端口</div>
        <h4>Service Worker × 页面 × lwIP 三段接力</h4>
        <ol>
          <li>sw.js 只注册在 <code>&lt;base&gt;/http/</code> 作用域。浏览器访问 <code>/http/80/</code> 时被它拦截。</li>
          <li>SW 用 <code>clients.matchAll</code> 找到终端页，<code>client.postMessage</code> 发送普通对象 <code>{id, request:{method,path,headers,body,port}}</code>（刻意不用 MessageChannel 转移端口）。</li>
          <li>页面用同一张 lwIP 栈的 <code>gw._http.fetch</code> 访问 <code>10.0.2.15:80</code>；10 秒总超时、body 读取 2 秒空闲截止，最终把完整 Uint8Array 与 Content-Length 一次性回传。</li>
          <li>没有终端页或 30 秒无回音 → 503；页面明确报错 → 502。guest 侧由 busybox <code>httpd -h /var/www/html</code> 提供页面与 <code>status.cgi</code>。</li>
        </ol>
      </div>
    </div>

    <div class="atlas-h3">安全与兼容性边界 <small>SECURITY &amp; CAVEATS · 请勿当作生产安全架构</small></div>
    <div class="atlas-grid-3">
      <div class="atlas-card" style="--cc:var(--coral)"><div class="ac-kicker"><i></i>TRUST BOUNDARY</div><h3>jsexec 是一条不设防的宿主总线</h3><p>guest 里的脚本可以执行任意宿主页面 JS，读取当前源的数据并调用浏览器 API。这不是沙箱逃逸，而是设计本身；只应运行你信任的 initramfs 与 guest 程序。</p></div>
      <div class="atlas-card" style="--cc:var(--coral)"><div class="ac-kicker"><i></i>CREDENTIALS · DO NOT REPRODUCE</div><h3>公开脚本里内嵌了 GitHub Basic 凭据</h3><p><code>bin/comment</code> 中硬编码了一段 Base64 的 <code>Authorization: Basic …</code>，任何人解包 initramfs 都能读到；且它被写进终端命令历史/脚本。建议立即轮换并改为后端代理或细粒度只读令牌。</p></div>
      <div class="atlas-card" style="--cc:var(--amber)"><div class="ac-kicker"><i></i>HOST-SIDE BUGS · STATIC FINDINGS</div><h3>几处需要知道的边角</h3><ul><li><code>fetch-network.js</code> 的 <code>stopTlsAccept()</code> 未定义，443 accept loop 实际不会被 close 关闭。</li><li><code>open N</code> 把远端文章 URL 直接拼进单引号 JS 再交给 jsexec，恶意 search.json 可注入宿主脚本。</li><li><code>show</code> 的 <code>wget | mdhl || echo</code> 会吞掉失败；<code>fetch_articles</code> 的错误文本可能污染缓存。</li><li><code>hostfs.js</code> 的 readOnly 只在 <code>access()</code> 检查；index.html 关于“卸载写回”的注释已过时。</li></ul></div>
    </div>
  `);

  /* ------------------------------ 03 · 桌面机关 ------------------------------ */
  html += sec('atlas-stations', '03 / STATIONS', '十件物品，<em>十层真相</em>。', '每一件 3D 物品都对应仓库里真实存在的一组文件与运行机制。点击卡片可直接回到桌面并聚焦到对应物件；在面板里还能试驾演示终端、拨动 VLESS 出网道岔、模拟 hostfs 挂载/解绑。', `
    <div class="station-cards">
      ${STATIONS.map((s) => `<article class="atlas-station" style="--sc:${s.accent}">
        <div class="as-index">${s.index}</div>
        <div class="as-body">
          <h4>${e(s.name)}<em>${e(s.en)}</em></h4>
          <p>${e(s.tagline)}</p>
          <div class="as-files">${s.files.map((f) => `<span>${e(f)}</span>`).join('')}</div>
          <button type="button" class="as-goto" data-open-station="${s.id}">回到桌面拆解 <span>→</span></button>
        </div>
      </article>`).join('')}
    </div>
    <div class="callout mint"><div class="callout-ico">✦</div><div><strong>关于“真实”的边界</strong><p>网站里的 3D 屏幕终端、状态仪表、熵流与数据流粒子是本地动画/演示，不连接内核；「试驾演示终端」只是复刻真实命令输出格式的本地模拟。要运行真内核，请点右上角「真实启动」打开原版页面。本网站没有修改或重新打包原项目来伪造运行结果。</p></div></div>
  `);

  /* ------------------------------ 04 · Initramfs ------------------------------ */
  const appletDirs = [['/bin', 88], ['/sbin', 63], ['/usr/bin', 173], ['/usr/sbin', 54]];
  html += sec('atlas-initramfs', '04 / INITRAMFS', '开机之后，<em>脚本即系统</em>。', 'initramfs.cpio 是一个 gzip 压缩的 newc CPIO：36 条真实归档条目（25 个常规文件 + 11 个目录），所有文件 root:root；共 1,269,005 字节的常规文件负载。除 BusyBox 外的文本脚本、网页与配置全部在内，下面逐件列出。', `
    <div class="atlas-grid-2">
      <div class="atlas-card" style="--cc:var(--mint)">
        <div class="ac-kicker"><i></i>/init · PID 1 做的事情</div>
        <h3>从 busybox 到博客 shell</h3>
        <ol style="margin:0;padding-left:18px;display:flex;flex-direction:column;gap:6px;font-size:11.5px;line-height:1.8;color:rgba(236,229,214,.6)">
          <li><code>/bin/busybox --install -s</code>：现场创建 378 条 applet 软链，分布在 /bin（88）、/sbin（63）、/usr/bin（173）、/usr/sbin（54）。</li>
          <li><code>mkdir -p /dev /proc /sys /tmp /home</code>，chmod 1777 /tmp；依次挂载 proc、sysfs、devtmpfs、devpts。</li>
          <li>设 hostname 为 <code>Mayx-Blog</code>，导出彩色双行 PS1、<code>TZ=CST-8</code>、<code>HOME=/root</code>、四段 PATH。</li>
          <li>拉起伏 eth0（10.0.2.15/24）、默认路由 10.0.2.2、DNS 10.0.2.2；未找到网卡会打印中文提示。</li>
          <li>执行 <code>blog</code> 显示彩色帮助（即开机横幅），再运行 <code>httpd -h /var/www/html</code> 托管状态页。</li>
          <li><code>while true; do setsid cttyhack sh &lt;/dev/hvc0 &gt;/dev/hvc0 2&gt;&amp;1; done</code>：在 virtio 控制台上不断拉起交互 shell。</li>
        </ol>
      </div>
      <div class="atlas-card" style="--cc:var(--amber)">
        <div class="ac-kicker"><i></i>BUSYBOX · WASM USERLAND</div>
        <h3>378 个 applet，一个 WASM 二进制</h3>
        <p><code>/bin/busybox</code> 是 1,230,518 字节的 WebAssembly MVP 模块（不是 ELF）：导入 <code>env.memory</code>（135 页 shared）与 <code>linux.syscall / get_thread_area / copy_siginfo</code>，仅导出 <code>_start</code> 与间接函数表；没有 WASI。</p>
        <div class="layer-boxes" style="margin:10px 0 8px">
          ${appletDirs.map(([d, n]) => `<div class="layer-box hl-amber" style="flex:1"><strong>${n}<small style="display:inline;margin-left:3px">links</small></strong><small>${d}</small></div>`).join('')}
        </div>
        <p><code>--install -s</code> 运行后，/bin 终态有 107 项（19 个真实文件 + 88 条软链）。归档里没有 /dev 与 /root：它们由内核在运行 /init 前预建（用诊断 initramfs 实测）。</p>
        <p><strong>实机佐证：</strong>在 Node 22 里用 @tombl/linux 启动原始 initramfs，<code>uname -s -n -r -m</code> 得到 <code>Linux Mayx-Blog 7.1.5 wasm</code>，httpd 监听 0.0.0.0:80，status.cgi 返回 JSON。</p>
      </div>
    </div>

    <div class="atlas-h3">25 个常规文件 · 逐件清单 <small>EXACT BYTES · MODE · SHA-256 PREFIX</small></div>
    <div class="atlas-table-wrap"><div class="atlas-table-scroll"><table class="atlas-table" id="initramfs-table">
      <thead><tr><th>路径</th><th>字节</th><th>权限</th><th>SHA-256</th><th>它是什么</th></tr></thead>
      <tbody>${INITRAMFS_FILES.map((f) => `<tr><td><code>${e(f.name)}</code></td><td class="t-mono">${fmt(f.bytes)}</td><td class="t-mono">${f.mode}</td><td class="t-mono t-dim">${e(f.sha)}…</td><td>${e(f.role)}</td></tr>`).join('')}</tbody>
    </table></div></div>

    <div class="atlas-h3">两段值得单说的脚本 <small>mdhl &amp; status.cgi</small></div>
    <div class="atlas-grid-2">
      <div class="atlas-card" style="--cc:var(--amber)">
        <div class="ac-kicker"><i></i>mdhl · 9,196 B · 261 行 AWK</div>
        <h3>把 Markdown 变成 ANSI，只用一个 awk 进程</h3>
        <p>逐行状态机：围栏代码块只染暗白；标题按 H1–H6 用红/绿/黄/蓝/紫/青加粗；分隔线品红、引用暗蓝、列表项单独着色。行内先保护 <code>\`code\`</code> 为不可见控制字符 <code>\\023</code>，再处理图片、链接（输出 OSC 8 超链接）、<code>**粗体**</code>、<code>__粗体__</code>、斜体、删除线，最后用栈式 <code>convert()</code> 还原嵌套样式。实测 H1 红、H2 绿、H3 黄，围栏内不解析粗体。</p>
      </div>
      <div class="atlas-card" style="--cc:var(--sky)">
        <div class="ac-kicker"><i></i>status.cgi · 3,538 B · POSIX SH</div>
        <h3>把 /proc 与 /sys 拼成 JSON</h3>
        <p>一次 <code>uname -s -n -r -m</code> 取四元组；读 <code>/proc/uptime</code>、<code>/proc/cpuinfo</code>、<code>/proc/loadavg</code>、<code>/proc/meminfo</code>（一次 awk 提取五项内存字段）；遍历 <code>/sys/class/net/*</code> 收集 MAC、operstate、rx/tx 字节，再用一次 awk 调 <code>ip -o -4 addr show</code> 合并 IPv4。Node 实测输出约 705 B：hostname=Mayx-Blog、release=7.1.5、machine=wasm、MemTotal=260096 kB、eth0 up 10.0.2.15/24。</p>
      </div>
    </div>
  `);

  /* ------------------------------ 05 · 工程观察 ------------------------------ */
  const tl = [
    ['07-20', 'var(--mint)', '初版：无网络的 Linux 终端', '最早的版本还不能与外界通信，却先用 8MB RAM 的 blockDevice 把内核、initramfs 和 BusyBox 跑了起来。'],
    ['07-22', 'var(--amber)', '手写 814 行 TCP/IP 栈', '第一次尝试联网：自己搓了一套以太网/IP/TCP/UDP 状态机。很快被证明不是长久之计。'],
    ['07-23', 'var(--sky)', '换引擎：lwIP + forge，再换 @tcpip/http', '把协议栈换成编译成 WASM 的 lwIP（tcpip.js 系）与 llhttp，TLS 用 node-forge，并开始本地补丁。'],
    ['07-24', 'var(--violet)', 'Service Worker 反向代理 + CGI 状态页', '浏览器 → SW → 页面 lwIP → guest httpd/status.cgi 的三段接力上线；Linux 里的系统状态第一次能显示在博客终端外。'],
    ['07-27', 'var(--mint)', 'DoH 两版：JSON → RFC 8484 wire', 'DNS 不再只答合成 IP：其他记录类型经 DoH 转发，删掉了多余的 tcpip-dns 依赖。'],
    ['08-07 → 08-08', 'var(--amber)', 'hostfs：从内存缓存重写为直写', '初版用内存缓冲 + dirtyNodes 卸载写回；9d425b4 重写为每次写都 createWritable 的直写式 BrowserFS，index.html 的旧注释留了下来。'],
    ['08-15 → 08-17', 'var(--coral)', 'add p2p：把 DataChannel 当网线', '两台 guest 的以太网交换机通过 WebRTC DataChannel 对接；网关 MAC 随机化避免 L2 撞车；offer/answer 靠人肉复制。'],
    ['08-25', 'var(--violet)', 'add vless：1,052 行手写 VlessNat', '第一次加入 VLESS + WSS 出网，但 NAT 状态机仍是手写的大块逻辑。'],
    ['08-30', 'var(--mint)', '终版 37325d9：LwipNat + 可逆切换', '删去约 683 行手写 NAT，改用 lwIP 本身做 DNAT + splice；补上 switchBackToDirect() 与静态 URL 推导修复。这也是我们分析的 HEAD。'],
  ];
  const ownFiles = [
    ['.nojekyll', '0 B', '空文件：告诉 GitHub Pages 跳过 Jekyll 处理，保证原样托管。'],
    ['README.md', '129 B', '两行说明：Mayx 的博客终端，由 tombl/linux 驱动。'],
    ['LICENSE', '1,227 B', 'MIT 代码许可；与 vendor/linux/LICENSE 字节相同；内核工件仍为 GPL-2.0-only WITH Linux-syscall-note。'],
    ['index.html', '15,339 B', '宿主页面：xterm、COOP/COEP 自检、SW 消息桥、hostfs 控制 API、网关启动、设备组装与 spawnMachine。'],
    ['coi-serviceworker.min.js', '1,807 B', 'mini-coi 版跨源隔离 Service Worker。'],
    ['fetch-network.js', '32,587 B', 'fetch 网关：TLS、HTTP、DNS/DoH、jsexec、反向代理、DHCP 无关的双 tap。'],
    ['hostfs.js', '20,447 B', 'File System Access API → BrowserFS → virtio-fs 适配器。'],
    ['sw.js', '7,506 B', '反向代理 Service Worker：/http/ 作用域与 postMessage 协议。'],
    ['webrtc-p2p.js', '12,464 B', '局域网 WebRTC 二层桥：gzip token、回环抑制、ARP 防护。'],
    ['vless-gateway.js', '39,035 B', 'VLESS 协议封装、VlessTunnel/TunnelManager、LwipNat 与出网切换。'],
    ['initramfs.cpio', '571,922 B', 'gzip newc CPIO：25 文件 + 11 目录，kernel 启动时从 initrd 解包。'],
  ];
  html += sec('atlas-engineering', '05 / ENGINEERING', '一场持续 42 天的<em>周末造物</em>。', '主分支 65 个提交全部由 Mayx 完成（60 次 “update”、add p2p、add vless 与 3 次 revert），时间从 2026-07-20 到 2026-08-30；另有一个孤儿分支 origin/initramfs（16 个提交、25 个文件），其中文本条目的 SHA-256 与 initramfs.cpio 内完全一致。', `
    <div class="atlas-grid-2">
      <div class="atlas-card" style="--cc:var(--mint)">
        <div class="ac-kicker"><i></i>EVOLUTION · 从能跑到能玩</div>
        <h3>关键节点</h3>
        <div class="timeline" style="margin-top:12px">
          ${tl.map(([d, c, t, p]) => `<div class="tl-item" style="--tc:${c}"><div class="tl-date">${d}</div><div class="tl-rail"></div><div class="tl-body"><strong>${t}</strong><p>${p}</p></div></div>`).join('')}
        </div>
      </div>
      <div>
        <div class="atlas-card" style="--cc:var(--sky)">
          <div class="ac-kicker"><i></i>REPOSITORY · 自己的 11 个文件</div>
          <h3>其余 42 个文件是 vendor 零件</h3>
          <div class="atlas-table-scroll" style="margin-top:8px"><table class="atlas-table"><thead><tr><th>文件</th><th>大小</th><th>职责</th></tr></thead><tbody>
            ${ownFiles.map(([n, b, d]) => `<tr><td><code>${e(n)}</code></td><td class="t-mono">${e(b)}</td><td>${e(d)}</td></tr>`).join('')}
          </tbody></table></div>
          <p style="margin-top:10px">vendor 共 42 个文件 / 5,920,455 B：linux（34）、tcpip（2）、tcpip-http（2）、xterm（2）、forge（1）、tcpip-wire.js（1）。另有 LICENSE、README、.nojekyll 等工程文件。</p>
        </div>
        <div class="atlas-card" style="--cc:var(--violet); margin-top:14px">
          <div class="ac-kicker"><i></i>VERIFICATION &amp; OPEN QUESTIONS · 我们实际验证了什么</div>
          <h3>证据与未解</h3>
          <ul>
            <li><strong>已验证：</strong>逐文件读取全部 53 个受版本控制文件；解包并核对 initramfs 的 25 个文件、36 条归档条目与 SHA-256；解析 WASM 的段、自定义节、导入导出与函数数；在 Node 22 中用 @tombl/linux 实启原始 initramfs（378 applets、ethtool/ifconfig 等价配置、httpd:80、status.cgi JSON、博客命令与 mdhl 高亮）；对 lwIP 双 tap、VLESS DNAT 往返做探针。</li>
            <li><strong>浏览器实测：</strong>原版页面在带 COOP/COEP 的 headless Chromium 中能启动到 root shell 并显示 blog 帮助；我们的环境里同时观察到 busybox <code>grep</code> 报 Bad address 与 init 打印“未找到网卡”，而 Node 探针无此问题——真实浏览器下的网卡时序/二进制兼容边界仍值得继续排查。</li>
            <li><strong>未在真实环境端到端验证：</strong>真实 Chromium 的 hostfs 文件选择与读写、两台真机的 WebRTC token 交换、真实 busybox TLS 握手、真实 VLESS 服务端出网、移动端浏览器兼容性。</li>
            <li><strong>演示声明的边界：</strong>本站的 3D 场景、终端屏幕、仪表盘、熵流、出网道岔与数据流均为本地视觉/交互演示；数据快照取自 2026-12-15；「真实启动」链接指向未修改的原版代码副本（仅修正顶部外链指向 Mayx 博客）。</li>
          </ul>
        </div>
      </div>
    </div>

    <div class="atlas-h3">研究底稿 <small>FULL DOSSIERS IN REPOSITORY</small></div>
    <div class="atlas-card" style="--cc:var(--amber)">
      <h3>三份深潜报告 · 约 3,400 行中文分析</h3>
      <p>完整证据、逐行 file:line 引用、WASM 二进制解析、协议时序图、所有脚本逐项行为、368+ 项函数/设备/风险清单均保存在本项目 <code>research/</code> 目录：<code>initramfs.md</code>（约 1,250 行）、<code>runtime.md</code>（664 行）、<code>network-host.md</code>（1,548 行），以及对应 JSON；另有 <code>docs/architecture-report.md</code> 作为综合报告与交付说明。这个图谱页是它们面向浏览者的精编版。</p>
    </div>
    <div class="callout violet"><div class="callout-ico">✦</div><div><strong>Credits &amp; licenses</strong><p>原始项目 <a href="https://github.com/Mabbs/linux" target="_blank" rel="noopener" style="color:var(--violet);text-decoration:underline;text-underline-offset:3px">Mabbs/linux</a> 由 Mayx 制作；WASM Linux 来自 <a href="https://github.com/tombl/linux" target="_blank" rel="noopener" style="color:var(--violet);text-decoration:underline;text-underline-offset:3px">tombl/linux</a>（Thomas Stokes）；并使用了 lwIP、llhttp、tcpip.js、node-forge、xterm.js、coi-serviceworker 等开源工作。原仓库代码为 MIT；<code>vmlinux.wasm</code> 为 GPL-2.0-only WITH Linux-syscall-note。本展示站是对公开仓库的独立可视化与解读，不修改原仓库，也不代表原作者立场。</p></div></div>
  `);

  return html;
}
