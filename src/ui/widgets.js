import { TOP_POSTS, ABOUT_TEXT, SHOW_5_LINES } from '../data-demo.js';

const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

/* ================================================================== */
/*  Widget dispatcher                                                  */
/* ================================================================== */
export function mountWidget(station, host, ctx) {
  switch (station.widget) {
    case 'terminal': return mountTerminal(host, ctx);
    case 'kernel': host.innerHTML = wKernel(); return noop;
    case 'gateway': host.innerHTML = wGateway(); return noop;
    case 'blog': host.innerHTML = wBlog(); return noop;
    case 'hostfs': return mountHostfs(host, ctx);
    case 'p2p': host.innerHTML = wP2p(); return noop;
    case 'vless': return mountVless(host, ctx);
    case 'status': host.innerHTML = wStatus(); return noop;
    case 'isolation': host.innerHTML = wIsolation(); return noop;
    case 'entropy': return mountEntropy(host, ctx);
    default: host.innerHTML = ''; return noop;
  }
}
const noop = () => {};

function widgetShell(station, inner, extraClass = '') {
  return `<div class="widget widget-${station.widget} ${extraClass}">
    <div class="widget-head"><span class="widget-title">${esc(station.widgetTitle || '')}</span><span class="widget-chip">INTERACTIVE DEMO</span></div>
    ${inner}
    ${station.widgetHint ? `<p class="widget-hint">${esc(station.widgetHint)}</p>` : ''}
  </div>`;
}

/* ================================================================== */
/*  01 · Interactive terminal (local simulation)                       */
/* ================================================================== */
function mountTerminal(host, ctx) {
  host.innerHTML = `<div class="widget widget-terminal">
    <div class="widget-head"><span class="widget-title">试驾演示终端</span><span class="widget-chip">SIMULATED SHELL</span></div>
    <div class="term-demo" id="term-demo">
      <div class="term-top"><span class="tdots"><i></i><i></i><i></i></span><span class="term-title">root@Mayx-Blog: ~</span><span class="term-live"><i></i> SIMULATED</span></div>
      <div class="term-out" id="term-out" aria-live="polite"></div>
      <div class="term-inputline"><span class="t-prompt">╰─$</span><input id="term-input" class="term-input" type="text" autocomplete="off" autocapitalize="off" spellcheck="false" placeholder="输入 help / blog / list 1 / show 5…" aria-label="演示终端输入" /></div>
    </div>
    <div class="term-quick" role="group" aria-label="快捷命令">
      <button type="button" data-cmd="blog">blog</button>
      <button type="button" data-cmd="list 1">list 1</button>
      <button type="button" data-cmd="show 5">show 5</button>
      <button type="button" data-cmd="about">about</button>
      <button type="button" data-cmd="ls /bin">ls /bin</button>
      <button type="button" data-cmd="clear">clear</button>
    </div>
    <p class="widget-hint">本地交互演示，不连接真实内核。输出与命令逻辑取自 initramfs 里的真实脚本；文章列表为 2026-12-15 的博客快照。</p>
  </div>`;

  const out = host.querySelector('#term-out');
  const input = host.querySelector('#term-input');
  const demo = host.querySelector('#term-demo');
  const history = [];
  let hIdx = 0;

  const C = {
    mint: (s) => `<span class="t-mint">${s}</span>`,
    amber: (s) => `<span class="t-amber">${s}</span>`,
    green: (s) => `<span class="t-green">${s}</span>`,
    blue: (s) => `<span class="t-blue">${s}</span>`,
    coral: (s) => `<span class="t-coral">${s}</span>`,
    dim: (s) => `<span class="t-dim">${s}</span>`,
    faint: (s) => `<span class="t-faint">${s}</span>`,
    bold: (s) => `<span class="t-bold">${s}</span>`,
  };
  const scroll = () => { out.scrollTop = out.scrollHeight; };
  const print = (html, cls = '') => {
    const div = document.createElement('div');
    div.className = 'tl ' + cls;
    div.innerHTML = html;
    out.appendChild(div);
    scroll();
    return div;
  };
  const prompt = (cmd = null) => {
    const d = new Date();
    const hh = String(d.getHours()).padStart(2, '0');
    const mm = String(d.getMinutes()).padStart(2, '0');
    const first = `<span class="t-green">╭─</span> ${C.mint('root@Mayx-Blog')} ${C.dim('[' + hh + ':' + mm + '] [~]')}`;
    const second = `<span class="t-green">╰─</span> ${C.amber('$')} ${cmd === null ? '' : esc(cmd)}`;
    return first + '\n' + second;
  };

  const printBlogHelp = () => {
    print(C.amber('========================================'));
    print(' ' + C.amber(C.bold('Mayx Blog Command Line Tool')));
    print(C.amber('========================================'));
    print('');
    print(` ${C.mint('blog')}        显示此帮助信息`);
    print(` ${C.mint('list [N]')}    列出博客文章 ${C.dim('（每页 10 篇）')}`);
    print(` ${C.mint('show N')}      查看第 N 篇文章的 Markdown 内容`);
    print(` ${C.mint('open N')}      在浏览器中打开第 N 篇文章`);
    print(` ${C.mint('comment N')}   获取第 N 篇文章的评论`);
    print(` ${C.mint('about')}       显示博客信息`);
    print('');
    print(C.dim('提示：桌面面板只是演示，只有命令名、页面文案与输出格式来自真实脚本。'));
  };

  const printAbout = () => {
    ABOUT_TEXT.split('\n').forEach((line) => {
      if (!line.trim()) print('');
      else if (line.startsWith('/*')) print(C.amber(line));
      else print(C.dim(line.replace(/^\t/, '  ')));
    });
  };

  const printList = (pageArg) => {
    const page = pageArg === undefined ? 1 : Number(pageArg);
    if (!Number.isInteger(page) || page < 1) {
      print(C.coral(`demo: 页数必须是正整数: ${esc(pageArg)}`));
      return;
    }
    if (page !== 1) {
      print(C.amber(`=== 博客文章列表 · 第 ${page} 页 ===`));
      print(C.dim('演示快照只内置了最新 10 篇（第 1 页）；真实 guest 中 /tmp/articles 会有全部 184 篇。'));
      print(C.dim('输入 list 1 查看第 1 页。'));
      return;
    }
    print('');
    print(C.green(C.bold('=== 博客文章列表 ===')));
    print('');
    TOP_POSTS.forEach((p, i) => {
      print(` ${C.amber(String(i + 1).padStart(2, ' '))}. ${C.dim('[' + p.date + ']')} ${i === 4 ? C.bold(p.title) : p.title}`);
    });
    print('');
    print(C.blue('总共 184 篇文章，当前第 1 页，共 19 页'));
    print(C.blue('使用 show N 查看，open N 在浏览器打开，comment N 获取评论。'));
  };

  const printShow5 = () => {
    print(`标题: ${C.mint(C.bold('一次制作终端版博客的经历'))}`);
    print(C.dim('日期: 2026/08/01 · tags: WASM / 终端 / Linux / 博客'));
    print(C.faint('========================================'));
    print('');
    SHOW_5_LINES.slice(1, 15).forEach((raw) => {
      if (raw.startsWith('## ')) print(C.blue(C.bold(esc(raw))));
      else if (raw.startsWith('# ')) print(C.amber(C.bold(esc(raw))));
      else if (raw.length > 130) print(esc(raw.slice(0, 130)) + C.dim('…'));
      else print(esc(raw));
    });
    print(C.dim('…（演示截取，完整文章见 mabbs.github.io/2026/08/01/terminal.html）'));
  };

  const run = (raw) => {
    const cmd = raw.trim();
    if (!cmd) {
      print(prompt());
      return;
    }
    print(prompt(cmd));
    history.push(cmd);
    hIdx = history.length;
    const parts = cmd.split(/\s+/);
    const name = parts[0];
    const arg = parts[1];
    switch (name) {
      case 'clear': out.innerHTML = ''; break;
      case 'help':
        print(C.amber('演示终端可用命令：'));
        print(`  ${C.mint('blog')} · list [1] · show 5 · open N · about · ls /bin · uname · whoami · pwd · date · clear`);
        print(C.dim('  ↑ / ↓ 可翻阅历史；真实博客 CLI 还有 comment N 与完整的 184 篇文章。'));
        break;
      case 'blog': printBlogHelp(); break;
      case 'list': printList(arg); break;
      case 'show':
        if (!arg) print(C.coral('用法: show N  （演示内置 N=5）'));
        else if (arg === '5') printShow5();
        else print(C.dim(`演示快照仅内置第 5 篇（作者自述《一次制作终端版博客的经历》）；真实 guest 会去 raw.githubusercontent.com 拉取第 ${esc(arg)} 篇的 Markdown。`));
        break;
      case 'about': printAbout(); break;
      case 'open': {
        const n = Number(arg);
        if (!Number.isInteger(n) || n < 1 || n > 10) { print(C.coral('错误: 找不到该文章（演示内置 1–10）')); break; }
        const p = TOP_POSTS[n - 1];
        print('正在打开: ' + p.title);
        print(C.amber(`已打开: https://mabbs.github.io${p.url}`));
        print(C.dim('（演示模式不会弹出新窗口；真实脚本会经 jsexec 调用宿主 window.open。）'));
        break;
      }
      case 'comment': print(C.dim('演示未内置评论区：真实 comment N 会带认证头访问 GitHub Issues API 取 Gitalk 评论，再用 jsexec 在宿主解析 JSON。')); break;
      case 'ls':
        if (arg && arg !== '/bin' && arg !== 'bin') { print(C.dim(`demo: 目录 ${esc(arg)} 不在演示范围；试试 ls /bin。`)); break; }
        print(C.blue('initramfs 归档里的 /bin 真实文件（另有 busybox --install -s 现场生成的 88 个 applet 软链）：'));
        print('  about  blog  busybox  cls  comment  connector  curl  fetch_articles  jsexec');
        print('  l  la  list  ll  mdhl  mount_host  open  p  show  umount_host');
        break;
      case 'uname': print('Linux Mayx-Blog 7.1.5 wasm GNU/Linux'); break;
      case 'whoami': print('root'); break;
      case 'pwd': print('/root'); break;
      case 'date': print(new Date().toString()); break;
      case 'jsexec':
      case 'mount_host':
      case 'umount_host':
      case 'connector':
        print(C.dim(`demo: ${esc(name)} 需要宿主页面与真实 guest 配合（jsexec → 10.0.2.2:20728），桌面演示不会触发浏览器 API。`));
        break;
      default:
        print(C.dim(`demo: 未内置命令 "${esc(name)}" — 输入 help 查看可用命令。`));
    }
  };

  input.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') {
      e.preventDefault();
      run(input.value);
      input.value = '';
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      if (hIdx > 0) { hIdx--; input.value = history[hIdx]; }
    } else if (e.key === 'ArrowDown') {
      e.preventDefault();
      if (hIdx < history.length - 1) { hIdx++; input.value = history[hIdx]; }
      else { hIdx = history.length; input.value = ''; }
    }
  });
  host.querySelectorAll('.term-quick button').forEach((btn) => {
    btn.addEventListener('click', () => {
      const c = btn.dataset.cmd;
      run(c);
      if (c !== 'clear') input.focus({ preventScroll: true });
    });
  });
  demo.addEventListener('click', (e) => {
    if (!e.target.closest('.term-out')) input.focus({ preventScroll: true });
  });

  // intro
  print(C.faint('demo shell · 所有输出在本地渲染 · 数据快照 2026-12-15'));
  print(C.dim('Linux Mayx-Blog 7.1.5  ·  wasm  ·  tty hvc0'));
  print('');
  run('blog');
  return noop;
}

/* ================================================================== */
/*  02 · Kernel patch bay                                              */
/* ================================================================== */
function wKernel() {
  const devs = [
    { n: 'console', id: '3', on: true, icon: '>_', sub: '/dev/hvc0', accent: '#7df4cf' },
    { n: 'net', id: '1', on: true, icon: '⇄', sub: 'eth0', accent: '#7bd4ff' },
    { n: 'fs', id: '26', on: true, icon: '▤', sub: '/mnt/host', accent: '#8ff0a4' },
    { n: 'entropy', id: '4', on: true, icon: '✦', sub: 'crng / rng', accent: '#ffc777' },
    { n: 'block', id: '2', on: false, icon: '▣', sub: '仍在零件架', accent: '#6b7280' },
    { n: 'vsock', id: '19', on: false, icon: '⌁', sub: '仍在零件架', accent: '#6b7280' },
  ];
  return `<div class="widget widget-kernel">
    <div class="widget-head"><span class="widget-title">机箱接线板</span><span class="widget-chip">VIRTIO, WASM</span></div>
    <div class="virtio-grid">
      ${devs.map((d) => `<div class="vcard ${d.on ? 'on' : 'off'}" style="--vc:${d.accent}">
        <span class="vcard-led"></span>
        <span class="vcard-icon">${d.icon}</span>
        <div class="vcard-info"><strong>virtio-${d.n}</strong><small>${d.on ? d.sub : d.sub} · id ${d.id}</small></div>
      </div>`).join('')}
    </div>
    <div class="formula">
      <span class="formula-label">SPAWN MACHINE</span>
      <code>pages = 23 + ceil(571,922 / 65,536) = <b>32 pages</b> → 2 MiB</code>
      <code>limit = 0x1000 pages → <b>256 MiB</b> · shared memory32</code>
    </div>
    <p class="widget-hint">当前站点启用了这 4 个设备；block 与 vsock 已在 vendor 实现，但尚未接线。</p>
  </div>`;
}

/* ================================================================== */
/*  03 · Gateway request journey                                       */
/* ================================================================== */
function wGateway() {
  return `<div class="widget widget-gateway">
    <div class="widget-head"><span class="widget-title">一次请求的旅行</span><span class="widget-chip">FORCEHTTPS: TRUE</span></div>
    <div class="journey">
      <div class="jstep"><span class="jnum">01</span><div><strong>guest 发出的包</strong><p>DNS A 查询先被答成合成 IP <code>203.0.113.1</code>。<br/><code>wget http://example.com/</code> → <code>203.0.113.1:80</code>，被 lwIP 的 tapB 接住。</p></div></div>
      <div class="jstep"><span class="jnum">02</span><div><strong>在 Host 头里还原真相</strong><p>代理从请求里取出 <code>Host: example.com</code> 与路径，拼回 <code>https://example.com/</code>；源合成 IP 只是地址，不是目的地。</p></div></div>
      <div class="jstep"><span class="jnum">03</span><div><strong>明文进门，加密出网</strong><p>80 端口的明文请求由浏览器 <code>fetch()</code> 以 HTTPS 发出。<br/><span class="j-alt">若客户端直连 :443</span> → 打过补丁的 forge 终结 TLS 1.2，回 <code>301 → http://host/path</code>，再走上一行。</p></div></div>
      <div class="jstep"><span class="jnum">04</span><div><strong>流式回家</strong><p>上游响应经 lwIP 写回 guest；客户端断开时 <code>AbortController</code> 取消对应的浏览器 fetch。DoH、CORS 代理仅作为兜底与 DNS 扩展。</p></div></div>
    </div>
    <div class="code-strip"><span>jsexec</span><code>echo 'window.open(...)' | wget --post-file=- 10.0.2.2:20728 → (0,eval)(src)</code></div>
  </div>`;
}

/* ================================================================== */
/*  04 · Blog / mdhl sample                                            */
/* ================================================================== */
function wBlog() {
  const lines = [
    { c: 'mint', t: '标题: 一次制作终端版博客的经历' },
    { c: 'dim', t: '日期: 2026/08/01  ·  tags: WASM / 终端 / Linux / 博客' },
    { c: 'faint', t: '────────────────────────────────────────' },
    { c: 'amber b', t: '## 基于WASM Linux的版本' },
    { c: 'text hi', t: '在之前的文章里，我其实更倾向于WASM Linux的方案……' },
    { c: 'text', t: '因为它相比于虚拟机更轻量，效率更高，而且还能在Safari中运行。' },
    { c: 'amber b', t: '# 起因' },
    { c: 'text hi2', t: '在浏览器上用真的Linux访问博客会是什么样的感觉？' },
  ];
  return `<div class="widget widget-blog">
    <div class="widget-head"><span class="widget-title">手账里的一页</span><span class="widget-chip">mdhl --highlight</span></div>
    <div class="md-demo">
      <div class="md-top"><span class="md-dot"></span><span>show 5 · _posts/2026-08-01-terminal.md</span><span class="md-stamp">AWK · 261 行</span></div>
      <div class="md-body">${lines.map((l, i) => `<div class="md-line"><span class="md-ln">${String(i + 1).padStart(2, '0')}</span><span class="md-tx t-${l.c.split(' ')[0]} ${l.c.includes('b') ? 't-bold' : ''} ${l.c.includes('hi2') ? 't-hi' : ''} ${l.c.includes('hi ') ? 't-hi' : ''}">${esc(l.t)}</span></div>`).join('')}</div>
    </div>
    <p class="widget-hint">来自作者 2026-08-01 的项目自述；黄色高亮对应 mdhl 的粗体黄 / 行内代码暗黄风格。完整原文在 mabbs.github.io。</p>
  </div>`;
}

/* ================================================================== */
/*  05 · Hostfs mount toggle                                           */
/* ================================================================== */
function mountHostfs(host, ctx) {
  host.innerHTML = `<div class="widget widget-hostfs">
    <div class="widget-head"><span class="widget-title">挂载状态</span><span class="widget-chip">BROWSER FS ↔ VIRTIO-FS</span></div>
    <div class="hostfs-visual">
      <div class="hf-side">
        <span class="hf-label">HOST · 浏览器</span>
        <div class="hf-folder"><span class="hf-folder-ico">▱</span><div><strong>Documents/</strong><small>FileSystemDirectoryHandle</small></div></div>
        <div class="hf-wire"><i></i><i></i><i></i><i></i><i></i></div>
      </div>
      <div class="hf-side">
        <span class="hf-label">GUEST · 内核视角</span>
        <div class="hf-mount"><span class="hf-led" id="hf-led"></span><div><strong>/mnt/host</strong><small>virtiofs · tag “hostfs”</small></div></div>
        <div class="hf-slot"><span id="hf-state-text">已挂载 · 可读写</span></div>
      </div>
    </div>
    <div class="hf-actions">
      <button class="btn-mini" id="hf-toggle" type="button"><span class="bm-dot"></span><span id="hf-toggle-text">模拟解绑 umount_host</span></button>
      <span class="mini-note" id="hf-note">刷新页面可恢复初始挂载状态</span>
    </div>
    <p class="widget-hint">切换只改变 3D 演示状态（指示灯与数据流），不会访问你的磁盘。当前浏览器 <code>showDirectoryPicker()</code>：<b id="hf-support">检测中…</b></p>
  </div>`;
  const led = host.querySelector('#hf-led');
  const stateText = host.querySelector('#hf-state-text');
  const btn = host.querySelector('#hf-toggle');
  const btnText = host.querySelector('#hf-toggle-text');
  const note = host.querySelector('#hf-note');
  const support = host.querySelector('#hf-support');
  support.textContent = typeof window.showDirectoryPicker === 'function' ? '可用' : '不可用（仅 Chromium 支持）';
  support.style.color = typeof window.showDirectoryPicker === 'function' ? 'var(--accent)' : '#ffb07a';
  let mounted = ctx.world.env.state.hostfsMounted !== false;
  const sync = () => {
    host.querySelector('.hostfs-visual').classList.toggle('is-umounted', !mounted);
    led.style.background = mounted ? '#8ff0c4' : '#ffb86e';
    led.style.boxShadow = mounted ? '0 0 12px #8ff0c4' : '0 0 10px #ffb86e';
    stateText.textContent = mounted ? '已挂载 · 可读写' : '已解绑 · 数据流暂停';
    btnText.textContent = mounted ? '模拟解绑 umount_host' : '模拟挂载 mount_host';
    note.textContent = mounted ? 'virtio-fs 数据流正在流动' : '已断开 · 刷新页面可恢复初始状态';
  };
  sync();
  btn.addEventListener('click', () => {
    mounted = !mounted;
    ctx.world.setHostfsMounted(mounted);
    sync();
    if (ctx.toast) ctx.toast(mounted ? '已模拟挂载 hostfs → /mnt/host（视觉演示）' : '已模拟解绑 hostfs（视觉演示）');
  });
  return noop;
}

/* ================================================================== */
/*  06 · P2P handshake                                                 */
/* ================================================================== */
function wP2p() {
  return `<div class="widget widget-p2p">
    <div class="widget-head"><span class="widget-title">三步人肉握手</span><span class="widget-chip">NO SIGNALING SERVER</span></div>
    <div class="p2p-flow">
      <div class="p2p-radio"><span class="pr-dot a"></span><div><strong>对讲机 A</strong><small>offerer · 10.0.2.3–253</small></div></div>
      <div class="p2p-steps">
        <div class="p2p-step"><span class="ps-n">1</span><div><code>connector</code><p>经 jsexec 调 showLocalSdp()，打印 OFFER token</p></div></div>
        <div class="p2p-step"><span class="ps-n">2</span><div><code>connector '&lt;TOKEN&gt;'</code><p>对端生成 ANSWER token；把返回值再贴回 A</p></div></div>
        <div class="p2p-step"><span class="ps-n">3</span><div><code>connector '&lt;ANSWER&gt;'</code><p>DataChannel 打开，两台 guest 的 eth0 改用随机 IP</p></div></div>
      </div>
      <div class="p2p-radio"><span class="pr-dot b"></span><div><strong>对讲机 B</strong><small>answerer · 局域网直连</small></div></div>
    </div>
    <div class="token-strip"><span>TOKEN</span><code>H4sIA…gz + base64(JSON{sdp, role, ip})…</code><em>单行 · 人工复制</em></div>
    <p class="widget-hint">真正复杂的是壳脚本：connector 从 jsexec 输出里抠出 token 与 P2P_LOCAL_IP，再用 busybox 的 ip addr / route 重配 eth0；两台机器需在同一局域网且未开 AP 隔离。</p>
  </div>`;
}

/* ================================================================== */
/*  07 · VLESS egress toggle                                           */
/* ================================================================== */
function mountVless(host, ctx) {
  host.innerHTML = `<div class="widget widget-vless">
    <div class="widget-head"><span class="widget-title">出网道岔</span><span class="widget-chip">SWITCHTOVLESS()</span></div>
    <div class="egress" id="egress">
      <div class="egress-path">
        <div class="ep-node"><span class="ep-ico">▤</span><strong>GUEST</strong><small>10.0.2.15</small></div>
        <div class="ep-link"><i></i><i></i><i></i><span class="ep-label">eth0</span></div>
        <div class="ep-node"><span class="ep-ico">⇄</span><strong>LwipNat</strong><small id="egress-nat">未启用</small></div>
        <div class="ep-link"><i></i><i></i><i></i><span class="ep-label" id="egress-tag">fetch</span></div>
        <div class="ep-node ep-sink" id="egress-sink"><span class="ep-ico" id="egress-sink-ico">◎</span><strong id="egress-sink-name">INTERNET</strong><small id="egress-sink-sub">浏览器 fetch()</small></div>
      </div>
      <div class="egress-status"><span class="eg-dot" id="eg-dot"></span><span id="egress-status-text">DIRECT · 网关用浏览器 fetch() 出网</span></div>
    </div>
    <button class="btn-mini btn-vless" id="vless-toggle" type="button"><span class="bm-dot"></span><span id="vless-toggle-text">切换为 VLESS 隧道</span></button>
    <p class="widget-hint">仅视觉演示：会点亮 3D 紫色隧道并把数据流从路由器改道；不会建立真实连接或修改 guest 路由。若执行 switchBackToDirect()，DNS 恢复合成 IP、拦截器与反向 DNAT 被摘除。</p>
  </div>`;
  const btn = host.querySelector('#vless-toggle');
  const btnText = host.querySelector('#vless-toggle-text');
  const statusText = host.querySelector('#egress-status-text');
  const dot = host.querySelector('#eg-dot');
  const tag = host.querySelector('#egress-tag');
  const nat = host.querySelector('#egress-nat');
  const sink = host.querySelector('#egress-sink');
  const sinkIco = host.querySelector('#egress-sink-ico');
  const sinkName = host.querySelector('#egress-sink-name');
  const sinkSub = host.querySelector('#egress-sink-sub');
  let on = !!ctx.world.env.state.vlessMode;
  const sync = () => {
    document.body.classList.toggle('is-vless', on);
    host.querySelector('#egress').classList.toggle('on', on);
    btn.classList.toggle('is-on', on);
    btnText.textContent = on ? '切回 DIRECT · fetch 网关' : '切换为 VLESS 隧道';
    statusText.textContent = on ? 'VLESS · 经 WSS 隧道到远端，由服务端出网' : 'DIRECT · 网关用浏览器 fetch() 出网';
    dot.style.background = on ? '#d4b3ff' : '#7bd4ff';
    dot.style.boxShadow = on ? '0 0 12px #c4a1ff' : '0 0 10px #7bd4ff';
    tag.textContent = on ? 'WSS' : 'fetch';
    nat.textContent = on ? '20000–60000' : '未启用';
    sinkIco.textContent = on ? '◈' : '◎';
    sinkName.textContent = on ? 'VLESS PROXY' : 'INTERNET';
    sinkSub.textContent = on ? '远端 wss:// 服务端' : '浏览器 fetch()';
    sink.classList.toggle('vless', on);
  };
  sync();
  btn.addEventListener('click', () => {
    on = !on;
    ctx.world.setVlessMode(on);
    sync();
    if (ctx.toast) ctx.toast(on ? 'VLESS 隧道已点亮 · 数据流改道紫色传送门（视觉演示）' : '已切回 DIRECT · 数据流回到路由器（视觉演示）');
  });
  return noop;
}

/* ================================================================== */
/*  08 · Status CGI JSON sample                                        */
/* ================================================================== */
function wStatus() {
  const code = [
    ['{', ''],
    ['  "hostname": "Mayx-Blog",', ''],
    ['  "kernel": { "name": "Linux", "release": "7.1.5", "machine": "wasm" },', ''],
    ['  "uptime": { "seconds": 7, "human": "0d 0h 0m" },', ''],
    ['  "cpu": { "cores": 2 },', ''],
    ['  "load_average": { "1min": 0.08, "5min": 0.02, "15min": 0.01 },', ''],
    ['  "memory": { "total_kb": 260096, "available_kb": … },', ''],
    ['  "network": [', ''],
    ['    { "name": "eth0", "state": "up", "ipv4": ["10.0.2.15/24"],', ''],
    ['      "rx_bytes": …, "tx_bytes": … }', ''],
    ['  ]', ''],
    ['}', ''],
  ];
  return `<div class="widget widget-status">
    <div class="widget-head"><span class="widget-title">仪表读数从哪来</span><span class="widget-chip">CGI · POSIX SH</span></div>
    <div class="status-json"><div class="sj-top"><span class="md-dot mint"></span><span>GET /cgi-bin/status.cgi → 200 OK</span><span class="sj-note">实测字段 · Node 启动原始 initramfs</span></div><pre>${code.map(([l]) => esc(l)).join('\n')}</pre></div>
    <div class="status-chain"><span>浏览器 /http/80/</span><i>→</i><span>sw.js</span><i>→</i><span>postMessage</span><i>→</i><span>页面 lwIP fetch</span><i>→</i><span>10.0.2.15:80</span><i>→</i><span>httpd + status.cgi</span></div>
    <p class="widget-hint">仪表盘屏幕上的 uptime / 内存 / 网络曲线是用时间驱动的本地动画示意；上表字段来自在 Node 22 中实启原始 initramfs 后的真实 CGI 输出（部分值随运行环境与时间变化）。</p>
  </div>`;
}

/* ================================================================== */
/*  09 · Isolation checklist                                           */
/* ================================================================== */
function wIsolation() {
  const rows = [
    ['服务已就绪', 'coi-serviceworker.min.js · 自刷新一次后接管页面'],
    ['COOP: same-origin', '把顶层窗口关进同源进程组'],
    ['COEP: require-corp', '页面内每个资源都必须显式允许嵌入'],
    ['CORP: cross-origin', '让静态资源可被隔离页面加载'],
    ['window.crossOriginIsolated', 'index.html 在 spawnMachine() 前检查；失败即抛错'],
    ['SharedArrayBuffer', 'env.memory · 内核与多个 Worker 共享内存32'],
    ['spawnMachine() → boot()', 'Linux 7.1.5 开始执行 /init'],
  ];
  return `<div class="widget widget-isolation">
    <div class="widget-head"><span class="widget-title">通电检查清单</span><span class="widget-chip">CROSS-ORIGIN ISOLATION</span></div>
    <div class="iso-head">
      <div class="iso-meter"><span id="iso-bar"></span></div>
      <div class="iso-state"><span class="iso-bulb"></span><span><strong>POWER ON</strong><small>crossOriginIsolated === true</small></span></div>
    </div>
    <div class="checklist">
      ${rows.map((r, i) => `<div class="check-row"><span class="check-box">✓</span><div><strong>${r[0]}</strong><small>${r[1]}</small></div><span class="check-tag">PASS</span></div>`).join('')}
    </div>
    <div class="code-strip"><span>headers</span><code>Cross-Origin-Opener-Policy: same-origin · Cross-Origin-Embedder-Policy: require-corp</code></div>
    <p class="widget-hint">没有灯亮（无隔离）时，页面会在终端里写下红色 “Error: not cross origin isolated” 并停止启动。这里用暖灯与光锥指代这道不可见的电源门禁。</p>
  </div>`;
}

/* ================================================================== */
/*  10 · Entropy stream                                                */
/* ================================================================== */
function mountEntropy(host, ctx) {
  host.innerHTML = `<div class="widget widget-entropy">
    <div class="widget-head"><span class="widget-title">新鲜出炉的随机数</span><span class="widget-chip">CSPRNG STREAM</span></div>
    <div class="entropy-box">
      <div class="ent-top"><span><i class="ent-led"></i> crypto.getRandomValues(new Uint8Array(32))</span><span id="ent-count">0 B drawn</span></div>
      <div class="ent-stream" id="ent-stream"></div>
      <div class="ent-foot"><span>virtio-entropy · id 4 · queue 1</span><span>guest /dev/hwrng</span></div>
    </div>
    <div class="ent-actions"><button class="btn-mini" id="ent-more" type="button"><span class="bm-dot"></span><span>再萃取一杯</span></button><span class="mini-note">仅面板演示；与真实 guest 熵流无连接</span></div>
    <p class="widget-hint">真实实现里，entropyDevice() 用浏览器 CSPRNG 填满内核请求的共享内存缓冲区并触发中断；spawnMachine() 另外在启动时为设备树 rng-seed 写入 64 字节随机种子。</p>
  </div>`;
  const stream = host.querySelector('#ent-stream');
  const countEl = host.querySelector('#ent-count');
  let bytes = 0;
  const addRow = () => {
    const b = new Uint8Array(24);
    crypto.getRandomValues(b);
    bytes += b.length;
    const hex = Array.from(b, (x) => x.toString(16).padStart(2, '0')).join(' ');
    const row = document.createElement('div');
    row.className = 'ent-row';
    row.innerHTML = `<span class="ent-off">${(bytes - 24).toString(16).padStart(4, '0')}</span><span class="ent-hex">${hex.slice(0, 34)}</span><span class="ent-hex alt">${hex.slice(35, 70)}</span>`;
    stream.appendChild(row);
    while (stream.children.length > 5) stream.removeChild(stream.firstChild);
    countEl.textContent = `${bytes} B drawn`;
  };
  addRow(); addRow(); addRow();
  const timer = setInterval(addRow, 900);
  host.querySelector('#ent-more').addEventListener('click', () => { addRow(); addRow(); if (ctx.toast) ctx.toast('已用 crypto.getRandomValues 萃取 48 字节（本地演示）'); });
  return () => clearInterval(timer);
}
