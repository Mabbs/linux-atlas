import * as THREE from 'three';
import { makeCanvas, canvasTexture, roundRect } from './utils.js';
import { TOP_POSTS, SHOW_5_LINES } from '../data-demo.js';

/*
 * The monitor's living terminal. It is a canvas-drawn, fully local piece of
 * stagecraft — not a connection to the real guest VM. Its boot lines and the
 * "list 1" snapshot come from the actual project; the output is performed as
 * ambient theatre on the 3D screen.
 */

const W = 1280;
const H = 768;
const MONO = '"JetBrains Mono", ui-monospace, monospace';
const SANS = '"Space Grotesk", "PingFang SC", sans-serif';
const CN = '"PingFang SC", "Hiragino Sans GB", "Microsoft YaHei", sans-serif';

const C = {
  bgTop: '#071411',
  bgBottom: '#050b0d',
  panel: 'rgba(255,255,255,0.035)',
  border: 'rgba(128,240,214,0.16)',
  text: '#d9e9df',
  dim: '#70877f',
  faint: '#43564f',
  mint: '#7df4cf',
  green: '#8be6a6',
  amber: '#ffc777',
  honey: '#ffb45e',
  coral: '#ff9a7c',
  blue: '#8dd8ff',
  violet: '#c4b1ff',
  pink: '#ff90b3',
};

const SCENES = [];

/* ------------------------- Scene A · boot + `blog` ------------------------- */
SCENES.push({
  name: 'boot-blog',
  duration: 21,
  lines: [
    { t: 0.1, text: '[    0.000000] Linux version 7.1.5 (nixbld@localhost) (clang 19.1.7, LLD 19.1.7) # SMP', color: C.dim, size: 19 },
    { t: 0.32, text: '[    0.000000] random: crng init done', color: C.dim, size: 19 },
    { t: 0.52, text: '[    0.000000] printk: legacy bootconsole [earlycon0] enabled', color: C.dim, size: 19 },
    { t: 0.85, text: 'Linux Mayx-Blog 7.1.5  ·  wasm  ·  tty hvc0', color: C.faint, size: 18, lh: 38 },
    { t: 1.08, text: '$ blog', color: C.amber, weight: 700, size: 23 },
    { t: 1.35, text: '  Mayx Blog Command Line Tool', color: C.amber, weight: 700, size: 23 },
    { t: 1.5, text: '  ──────────────────────────────────────────────', color: C.faint, size: 21 },
    { t: 1.68, text: '  blog        显示此帮助信息', color: C.mint, size: 22 },
    { t: 1.84, text: '  list [N]    列出博客文章 · 每页 10 篇', color: C.text, size: 22 },
    { t: 2.0, text: '  show N      查看文章的 Markdown 内容', color: C.text, size: 22 },
    { t: 2.16, text: '  open N      在浏览器中打开第 N 篇文章', color: C.text, size: 22 },
    { t: 2.32, text: '  comment N   获取第 N 篇文章的评论', color: C.text, size: 22 },
    { t: 2.48, text: '  about       显示博客信息', color: C.text, size: 22 },
    { t: 2.86, text: '  tip  输入 list 1 浏览文章，或 show 5 看一篇关于本机的故事', color: C.faint, size: 19 },
  ],
});

/* ------------------------- Scene B · `list 1` ------------------------- */
{
  const lines = [
    { t: 0.08, text: '$ list 1', color: C.amber, weight: 700, size: 23 },
    { t: 0.28, text: '=== 博客文章列表 ===', color: C.green, weight: 700, size: 22, lh: 38 },
  ];
  TOP_POSTS.forEach((p, i) => {
    lines.push({
      t: 0.42 + i * 0.11,
      text: `  ${String(i + 1).padStart(2, ' ')}.  [${p.date}]  ${p.title}`,
      color: i === 4 ? C.amber : C.text,
      weight: i === 4 ? 700 : 500,
      size: 22,
    });
  });
  lines.push({ t: 1.8, text: `总共 184 篇文章，当前第 1 页，共 19 页`, color: C.blue, size: 20, lh: 40 });
  lines.push({ t: 1.95, text: '使用 show N 查看，open N 在浏览器打开，comment N 获取评论。', color: C.faint, size: 19 });
  SCENES.push({ name: 'list', duration: 15, lines });
}

/* ------------------------- Scene C · `show 5` ------------------------- */
{
  const lines = [
    { t: 0.08, text: '$ show 5', color: C.amber, weight: 700, size: 23 },
    { t: 0.28, text: '标题: 一次制作终端版博客的经历', color: C.mint, weight: 700, size: 22 },
    { t: 0.4, text: '日期: 2026/08/01   ·   tags: WASM / 终端 / Linux / 博客', color: C.dim, size: 19 },
    { t: 0.5, text: '────────────────────────────────────────────────────────────', color: C.faint, size: 18, lh: 30 },
  ];
  SCENES.push({ name: 'show', duration: 22, lines, md: SHOW_5_LINES.slice(1, 8), after: 0.56 });
}

export function createTerminalScreen() {
  const canvas = makeCanvas(W, H);
  const ctx = canvas.getContext('2d');
  const texture = canvasTexture(canvas, { anisotropy: 16 });
  let lastTick = -1;
  let ready = false;
  let reduced = false;
  const clock = new Date();

  function wrap(ctx, text, maxWidth) {
    const out = [];
    let line = '';
    for (const ch of Array.from(text)) {
      const test = line + ch;
      if (ctx.measureText(test).width > maxWidth && line.length) {
        out.push(line);
        line = ch;
      } else line = test;
    }
    if (line) out.push(line);
    return out;
  }

  function drawBackdrop() {
    // deep phosphor night glass
    const g = ctx.createLinearGradient(0, 0, 0, H);
    g.addColorStop(0, C.bgTop);
    g.addColorStop(1, C.bgBottom);
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, W, H);

    const rg = ctx.createRadialGradient(W * 0.22, 130, 10, W * 0.22, 130, 820);
    rg.addColorStop(0, 'rgba(70, 220, 183, 0.15)');
    rg.addColorStop(0.45, 'rgba(36, 126, 119, 0.055)');
    rg.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = rg;
    ctx.fillRect(0, 0, W, H);

    // soft secondary warm wash bottom-right
    const rg2 = ctx.createRadialGradient(W * 0.9, H * 0.86, 0, W * 0.9, H * 0.86, 560);
    rg2.addColorStop(0, 'rgba(255, 150, 92, 0.07)');
    rg2.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = rg2;
    ctx.fillRect(0, 0, W, H);

    // faint engineering grid
    ctx.strokeStyle = 'rgba(130, 235, 210, 0.035)';
    ctx.lineWidth = 1;
    for (let x = 0; x < W; x += 64) {
      ctx.beginPath();
      ctx.moveTo(x + 0.5, 70);
      ctx.lineTo(x + 0.5, H);
      ctx.stroke();
    }
    for (let y = 70; y < H; y += 64) {
      ctx.beginPath();
      ctx.moveTo(0, y + 0.5);
      ctx.lineTo(W, y + 0.5);
      ctx.stroke();
    }

    // inner bezel glow/vignette
    const vg = ctx.createRadialGradient(W / 2, H / 2, H * 0.35, W / 2, H / 2, W * 0.72);
    vg.addColorStop(0, 'rgba(0,0,0,0)');
    vg.addColorStop(1, 'rgba(0,0,0,0.52)');
    ctx.fillStyle = vg;
    ctx.fillRect(0, 0, W, H);

    // scanlines
    ctx.fillStyle = 'rgba(0,0,0,0.11)';
    for (let y = 0; y < H; y += 4) ctx.fillRect(0, y, W, 1.5);

    // top sheen
    const sheen = ctx.createLinearGradient(0, 0, W, 0);
    sheen.addColorStop(0, 'rgba(255,255,255,0.055)');
    sheen.addColorStop(0.35, 'rgba(255,255,255,0)');
    ctx.fillStyle = sheen;
    ctx.fillRect(0, 0, W, 72);
  }

  function drawHeader() {
    ctx.save();
    // glass header
    ctx.fillStyle = 'rgba(5, 11, 13, 0.62)';
    ctx.fillRect(0, 0, W, 68);
    ctx.strokeStyle = C.border;
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.moveTo(0, 68.5);
    ctx.lineTo(W, 68.5);
    ctx.stroke();

    // traffic lights
    const dots = ['#ff8e72', '#ffc470', '#77e8c5'];
    dots.forEach((col, i) => {
      ctx.fillStyle = col;
      ctx.beginPath();
      ctx.arc(46 + i * 28, 34, 7, 0, Math.PI * 2);
      ctx.fill();
    });

    ctx.textBaseline = 'middle';
    ctx.textAlign = 'left';
    ctx.fillStyle = '#e9f5ee';
    ctx.font = `600 23px ${MONO}`;
    ctx.fillText('root@Mayx-Blog', 142, 35);
    ctx.fillStyle = C.dim;
    ctx.font = `500 21px ${MONO}`;
    ctx.fillText(': ~', 142 + 226, 35);

    // little brand flag
    ctx.fillStyle = 'rgba(125, 244, 207, 0.1)';
    roundRect(ctx, 432, 19, 190, 31, 9);
    ctx.fill();
    ctx.strokeStyle = 'rgba(125, 244, 207, 0.28)';
    ctx.lineWidth = 1.2;
    ctx.stroke();
    ctx.fillStyle = C.mint;
    ctx.font = `600 16px ${MONO}`;
    ctx.textAlign = 'center';
    ctx.fillText('WASM LINUX TERMINAL', 527, 35.5);

    // right status
    ctx.textAlign = 'right';
    ctx.fillStyle = C.dim;
    ctx.font = `500 18px ${MONO}`;
    ctx.fillText('wasm  ·  linux 7.1.5', W - 48, 35);
    ctx.fillStyle = C.mint;
    ctx.beginPath();
    ctx.arc(W - 328, 34, 5, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }

  function drawFooter(now, sceneT, scene, extra) {
    const y0 = 638;
    ctx.save();
    ctx.fillStyle = 'rgba(6, 14, 15, 0.72)';
    roundRect(ctx, 38, y0, W - 76, 100, 16);
    ctx.fill();
    ctx.strokeStyle = 'rgba(125, 244, 207, 0.12)';
    ctx.lineWidth = 1.2;
    ctx.stroke();

    ctx.textBaseline = 'middle';
    ctx.textAlign = 'left';
    ctx.font = `600 23px ${MONO}`;
    const x = 64;
    // line 1: PS1
    let cx = x;
    ctx.fillStyle = '#86e8b4';
    ctx.fillText('╭─', cx, y0 + 32);
    cx += ctx.measureText('╭─').width + 10;
    ctx.fillStyle = C.mint;
    ctx.fillText('root@Mayx-Blog', cx, y0 + 32);
    cx += ctx.measureText('root@Mayx-Blog').width + 14;
    ctx.fillStyle = C.dim;
    ctx.fillText('[', cx, y0 + 32);
    cx += ctx.measureText('[').width;
    ctx.fillStyle = C.amber;
    const hh = String(clock.getHours()).padStart(2, '0');
    const mm = String(clock.getMinutes()).padStart(2, '0');
    ctx.fillText(`${hh}:${mm}`, cx, y0 + 32);
    cx += ctx.measureText(`${hh}:${mm}`).width;
    ctx.fillStyle = C.dim;
    ctx.fillText(']  [', cx, y0 + 32);
    cx += ctx.measureText(']  [').width;
    ctx.fillStyle = C.coral;
    ctx.fillText('~', cx, y0 + 32);
    cx += ctx.measureText('~').width;
    ctx.fillStyle = C.dim;
    ctx.fillText(']', cx, y0 + 32);

    // line 2: prompt + cursor
    ctx.font = `600 25px ${MONO}`;
    ctx.fillStyle = '#86e8b4';
    ctx.fillText('╰─', x, y0 + 69);
    const px = x + ctx.measureText('╰─').width + 8;
    ctx.fillStyle = C.amber;
    ctx.fillText('$', px, y0 + 69);
    const cursorX = px + ctx.measureText('$').width + 16;
    // command echo typed slowly during the first moments of a scene
    let cursorAfter = cursorX;
    if (extra && extra.cmd && sceneT > 0.02) {
      const shown = Math.min(extra.cmd.length, Math.max(0, Math.floor((sceneT - 0.02) / 0.045)));
      const cmd = extra.cmd.slice(0, shown);
      ctx.fillStyle = '#eaf5ef';
      ctx.fillText(cmd, cursorX, y0 + 69);
      cursorAfter = cursorX + ctx.measureText(cmd).width + 4;
    }
    // blinking cursor
    const blink = Math.floor(now * 1.7) % 2 === 0;
    if (blink || sceneT < 1) {
      ctx.fillStyle = 'rgba(125, 244, 207, 0.9)';
      ctx.fillRect(cursorAfter, y0 + 54, 13, 28);
    }

    // tiny corner label
    ctx.textAlign = 'right';
    ctx.fillStyle = 'rgba(160, 189, 179, 0.56)';
    ctx.font = `500 16px ${MONO}`;
    ctx.fillText('xterm.js  ×  virtio-console  ×  /dev/hvc0', W - 64, y0 + 32);
    ctx.fillStyle = 'rgba(255, 199, 119, 0.7)';
    ctx.fillText(extra && extra.tag ? extra.tag : 'MAYX // LINUX', W - 64, y0 + 69);
    ctx.restore();
  }

  function drawLines(lines, t, maxY) {
    let y = 106;
    let last = null;
    for (const line of lines) {
      if (t < line.t) break;
      const size = line.size ?? 22;
      const lh = line.lh ?? 33;
      ctx.font = `${line.weight ?? 500} ${size}px ${MONO}`;
      const age = t - line.t;
      const a = Math.min(1, age / 0.2);
      ctx.globalAlpha = a;
      // subtle slide-in
      const slide = (1 - Math.min(1, age / 0.22)) * 7;
      ctx.fillStyle = line.color || C.text;
      ctx.fillText(line.text, 56, y + slide);
      ctx.globalAlpha = 1;
      last = { text: line.text, x: 56, y, size, weight: line.weight ?? 500 };
      y += lh;
      if (y > maxY) break;
    }
    return { last, bottom: y };
  }

  function render(now, tGlobal) {
    drawBackdrop();
    drawHeader();
    // choose scene
    let acc = 0;
    let idx = 0;
    let sceneT = 0;
    const total = SCENES.reduce((s, x) => s + x.duration, 0);
    let tt = reduced ? 6.4 : tGlobal % total;
    for (let i = 0; i < SCENES.length; i++) {
      if (tt < acc + SCENES[i].duration) {
        idx = i;
        sceneT = tt - acc;
        break;
      }
      acc += SCENES[i].duration;
    }
    const scene = SCENES[idx];
    const extra = idx === 0 ? { cmd: 'blog', tag: 'WASM LINUX TERMINAL · 001' } : idx === 1 ? { cmd: 'list 1', tag: 'WASM LINUX TERMINAL · 001' } : { cmd: 'show 5', tag: 'WASM LINUX TERMINAL · 001' };

    // content lines
    if (scene.md) {
      let y = 112;
      let last = null;
      const startT = scene.after;
      // draw fixed header first
      for (const line of scene.lines) {
        if (sceneT < line.t) continue;
        ctx.font = `${line.weight ?? 500} ${line.size ?? 22}px ${MONO}`;
        ctx.fillStyle = line.color || C.text;
        ctx.fillText(line.text, 56, y);
        last = { text: line.text, x: 56, y, size: line.size ?? 22, weight: line.weight ?? 500 };
        y += line.lh ?? 33;
      }
      // markdown excerpt, wrapped + colored by markdown role
      let mdClock = startT + 0.1;
      for (const raw of scene.md) {
        if (sceneT < mdClock) break;
        const isH = raw.startsWith('#');
        const size = isH ? 23 : 20;
        ctx.font = `${isH ? 700 : 500} ${size}px ${CN}`;
        const col = raw.startsWith('## ') ? C.blue : raw.startsWith('# ') ? C.amber : C.text;
        const wrapped = wrap(ctx, raw, W - 122);
        for (const w of wrapped) {
          if (y > 602) break;
          const a = Math.min(1, (sceneT - mdClock) / 0.22);
          ctx.globalAlpha = a;
          ctx.font = `${isH ? 700 : 500} ${size}px ${isH ? CN : CN}`;
          ctx.fillStyle = isH ? col : C.text;
          ctx.fillText(w, 56, y);
          last = { text: w, x: 56, y, size, weight: 500 };
          y += isH ? 35 : 30;
          ctx.globalAlpha = 1;
        }
        mdClock += 0.15 + wrapped.length * 0.035;
        if (y > 602) break;
      }
      if (last && sceneT < mdClock + 0.3) {
        // moving cursor at end of last line
      }
      drawFooter(now, sceneT, scene, extra);
      return;
    }

    const maxY = 618;
    const { last } = drawLines(scene.lines, sceneT, maxY);
    // caret at the end of the last revealed line, while the command is still being "typed"
    if (last && (idx === 0 ? sceneT < 1.25 : sceneT < 0.55)) {
      ctx.save();
      ctx.font = `${last.weight} ${last.size}px ${MONO}`;
      const w = ctx.measureText(last.text).width;
      if (Math.floor(now * 3) % 2 === 0) {
        ctx.fillStyle = 'rgba(125, 244, 207, 0.75)';
        ctx.fillRect(last.x + w + 3, last.y - 19, 10, 24);
      }
      ctx.restore();
    }
    drawFooter(now, sceneT, scene, extra);
  }

  const api = {
    canvas,
    texture,
    setReduced(v) {
      reduced = v;
    },
    update(now) {
      const tick = Math.floor(now * 15);
      if (tick === lastTick) return false;
      lastTick = tick;
      render(now, now);
      texture.needsUpdate = true;
      return true;
    },
    forceUpdate(now = performance.now() / 1000) {
      lastTick = -1;
      return api.update(now);
    },
  };
  return api;
}
