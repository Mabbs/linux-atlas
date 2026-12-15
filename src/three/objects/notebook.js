import * as THREE from 'three';
import {
  RBox, box, cyl, sphere, group, makeCanvas, canvasTexture, textCanvas, roundRect,
  addGlow, lightPool, mulberry32, glowTexture, canvasPlane,
} from '../utils.js';

/* An open field notebook: the blog CLI, written down. */
export function buildNotebook(parent) {
  const g = new THREE.Group();
  g.name = 'notebook';
  g.position.set(-2.46, 0, 0.02);
  g.rotation.y = 0.3;
  parent.add(g);

  const coverMat = new THREE.MeshStandardMaterial({ color: 0x7e3d31, roughness: 0.72, metalness: 0.04 });
  const pageMat = new THREE.MeshStandardMaterial({ color: 0xe9dcc2, roughness: 0.9, metalness: 0.0 });
  const paperCream = '#f3e8d3';

  // leather cover
  const cover = RBox(1.5, 0.036, 1.04, 0.035, coverMat, { seg: 4 });
  cover.position.y = 0.02;
  g.add(cover);
  // stitched border on cover
  const stitched = canvasPlane((ctx, w, h) => {
    ctx.clearRect(0, 0, w, h);
    ctx.strokeStyle = 'rgba(255, 222, 180, 0.28)';
    ctx.lineWidth = 3;
    ctx.setLineDash([10, 12]);
    roundRect(ctx, 18, 18, w - 36, h - 36, 38);
    ctx.stroke();
  }, 1200, 832, 1.46, 1.0, { transparent: true, depthWrite: false });
  stitched.rotation.x = -Math.PI / 2;
  stitched.position.y = 0.0405;
  g.add(stitched);

  // page blocks
  const blockL = RBox(0.672, 0.062, 0.94, 0.025, pageMat, { seg: 3 });
  blockL.position.set(-0.342, 0.072, 0);
  g.add(blockL);
  const blockR = RBox(0.672, 0.058, 0.94, 0.025, pageMat, { seg: 3 });
  blockR.position.set(0.342, 0.07, 0);
  g.add(blockR);

  // page surface artwork
  const pageW = 0.642;
  const pageH = 0.902;
  const leftTex = canvasTexture(makeLeftPage(), { anisotropy: 16 });
  const rightTex = canvasTexture(makeRightPage(), { anisotropy: 16 });
  const left = new THREE.Mesh(new THREE.PlaneGeometry(pageW, pageH), new THREE.MeshBasicMaterial({ map: leftTex, toneMapped: false, color: 0xd8cebb }));
  left.rotation.x = -Math.PI / 2;
  left.position.set(-0.335, 0.104, 0);
  g.add(left);
  const right = new THREE.Mesh(new THREE.PlaneGeometry(pageW, pageH), new THREE.MeshBasicMaterial({ map: rightTex, toneMapped: false, color: 0xd8cebb }));
  right.rotation.x = -Math.PI / 2;
  right.position.set(0.335, 0.100, 0);
  g.add(right);

  // shadow in the gutter
  const gutterTex = canvasTexture(textCanvas(128, 32, (ctx, w, h) => {
    const grad = ctx.createLinearGradient(0, 0, w, 0);
    grad.addColorStop(0, 'rgba(45,26,12,0)');
    grad.addColorStop(0.42, 'rgba(45,26,12,0.36)');
    grad.addColorStop(0.5, 'rgba(28,15,7,0.6)');
    grad.addColorStop(0.58, 'rgba(45,26,12,0.36)');
    grad.addColorStop(1, 'rgba(45,26,12,0)');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, w, h);
  }), { anisotropy: 4 });
  const gutter = new THREE.Mesh(new THREE.PlaneGeometry(0.22, 0.925), new THREE.MeshBasicMaterial({ map: gutterTex, transparent: true, depthWrite: false }));
  gutter.rotation.x = -Math.PI / 2;
  gutter.position.set(0, 0.1055, 0);
  gutter.renderOrder = 3;
  g.add(gutter);

  // ribbon marker
  const ribbonMat = new THREE.MeshStandardMaterial({ color: 0xe36f52, roughness: 0.6 });
  const ribbon = RBox(0.043, 0.004, 0.46, 0.002, ribbonMat, { seg: 2, castShadow: false });
  ribbon.position.set(-0.03, 0.106, 0.34);
  ribbon.rotation.y = 0.03;
  g.add(ribbon);
  const ribbonTail = RBox(0.043, 0.005, 0.17, 0.002, ribbonMat, { seg: 2, castShadow: false });
  ribbonTail.position.set(-0.036, 0.06, 0.585);
  ribbonTail.rotation.x = 0.55;
  g.add(ribbonTail);

  // index tabs along the right edge
  const tabDefs = [
    { z: -0.3, color: 0x7ce3c5, label: '01' },
    { z: -0.12, color: 0xffb45e, label: '02' },
    { z: 0.06, color: 0xff8a74, label: '03' },
  ];
  tabDefs.forEach((t) => {
    const mat = new THREE.MeshStandardMaterial({ color: t.color, roughness: 0.62 });
    const tab = RBox(0.13, 0.012, 0.12, 0.006, mat, { seg: 2, castShadow: false });
    tab.position.set(0.72, 0.065, t.z);
    g.add(tab);
    const tag = canvasPlane((ctx, w, h) => {
      ctx.clearRect(0, 0, w, h);
      ctx.fillStyle = 'rgba(20,20,18,0.7)';
      ctx.font = '700 38px "JetBrains Mono", monospace';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(t.label, w / 2, h / 2 + 2);
    }, 96, 96, 0.07, 0.07, { transparent: true, depthWrite: false });
    tag.rotation.x = -Math.PI / 2;
    tag.position.set(0.755, 0.0725, t.z);
    g.add(tag);
  });

  // yellow highlighter resting across the right page (mdhl!)
  const pen = new THREE.Group();
  pen.position.set(0.34, 0.145, 0.355);
  pen.rotation.y = 0.27;
  const penBodyMat = new THREE.MeshStandardMaterial({ color: 0xffc84a, roughness: 0.4, metalness: 0.1 });
  const penCapMat = new THREE.MeshStandardMaterial({ color: 0x262c34, roughness: 0.42, metalness: 0.3 });
  const penTrimMat = new THREE.MeshStandardMaterial({ color: 0xf6ecd9, roughness: 0.5 });
  const bodyC = new THREE.Mesh(new THREE.CylinderGeometry(0.045, 0.043, 0.36, 28), penBodyMat);
  bodyC.rotation.z = Math.PI / 2;
  bodyC.castShadow = true;
  bodyC.position.x = -0.02;
  pen.add(bodyC);
  const tail = new THREE.Mesh(new THREE.SphereGeometry(0.043, 20, 14), penBodyMat);
  tail.scale.set(0.45, 1, 1);
  tail.position.x = -0.2;
  pen.add(tail);
  const cap = new THREE.Mesh(new THREE.CylinderGeometry(0.051, 0.051, 0.15, 28), penCapMat);
  cap.rotation.z = Math.PI / 2;
  cap.castShadow = true;
  cap.position.x = 0.23;
  pen.add(cap);
  const capTip = new THREE.Mesh(new THREE.SphereGeometry(0.05, 20, 14), penCapMat);
  capTip.scale.set(0.38, 1, 1);
  capTip.position.x = 0.305;
  pen.add(capTip);
  const band = new THREE.Mesh(new THREE.CylinderGeometry(0.047, 0.047, 0.022, 28), penTrimMat);
  band.rotation.z = Math.PI / 2;
  band.position.x = 0.148;
  pen.add(band);
  // pocket clip
  const clip = RBox(0.17, 0.013, 0.03, 0.006, penCapMat, { seg: 2, castShadow: false });
  clip.position.set(0.23, 0.045, 0.035);
  pen.add(clip);
  g.add(pen);

  // warm pool under the notebook
  const pool = lightPool(0xffb266, 1.9, 1.45, 0.06);
  pool.position.set(0, 0.006, 0.02);
  g.add(pool);

  return {
    group: g,
    anchor: new THREE.Vector3(-0.22, 0.2, 0.18),
  };
}

/* ================================================================== */
/*  Page artwork                                                      */
/* ================================================================== */
function paperBase(ctx, W, H, seed = 1) {
  const rnd = mulberry32(seed);
  ctx.fillStyle = '#f3e8d3';
  ctx.fillRect(0, 0, W, H);
  // warm shading toward gutter + edges
  const g = ctx.createLinearGradient(0, 0, W, 0);
  g.addColorStop(0, 'rgba(110,72,36,0.12)');
  g.addColorStop(0.11, 'rgba(110,72,36,0.015)');
  g.addColorStop(0.86, 'rgba(110,72,36,0.0)');
  g.addColorStop(1, 'rgba(110,72,36,0.1)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, W, H);
  // paper fibres + specks
  for (let i = 0; i < 1600; i++) {
    ctx.fillStyle = rnd() > 0.5 ? 'rgba(120,88,50,0.06)' : 'rgba(255,252,240,0.2)';
    ctx.fillRect(rnd() * W, rnd() * H, 1 + rnd() * 2, 1 + rnd() * 2);
  }
}

function makeLeftPage() {
  const W = 720;
  const H = 1020;
  const c = makeCanvas(W, H);
  const ctx = c.getContext('2d');
  paperBase(ctx, W, H, 3);

  // left margin rule
  ctx.strokeStyle = 'rgba(210, 112, 86, 0.35)';
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(64, 0);
  ctx.lineTo(64, H);
  ctx.stroke();
  // dotted grid faint
  ctx.fillStyle = 'rgba(125, 96, 60, 0.14)';
  for (let y = 110; y < H - 40; y += 40) {
    for (let x = 92; x < W - 24; x += 40) {
      ctx.beginPath();
      ctx.arc(x, y, 1.6, 0, Math.PI * 2);
      ctx.fill();
    }
  }

  // top kicker
  ctx.fillStyle = '#8d6a4a';
  ctx.font = '600 21px "JetBrains Mono", monospace';
  ctx.letterSpacing = '5px';
  ctx.fillText('FIELD NOTES  /  VOL. 01', 92, 68);
  ctx.textAlign = 'right';
  ctx.fillStyle = '#b05a45';
  ctx.fillText('2026.08', W - 36, 68);
  ctx.textAlign = 'left';

  // title
  ctx.fillStyle = '#2a221c';
  ctx.font = 'italic 400 103px "Instrument Serif", Georgia, serif';
  ctx.letterSpacing = '-2px';
  ctx.fillText("Mayx's Blog", 86, 178);

  // hand-drawn underline / highlighter swipe
  ctx.save();
  ctx.strokeStyle = 'rgba(255, 195, 82, 0.72)';
  ctx.lineWidth = 24;
  ctx.lineCap = 'round';
  ctx.beginPath();
  ctx.moveTo(94, 204);
  ctx.bezierCurveTo(260, 198, 420, 212, 590, 197);
  ctx.stroke();
  ctx.restore();

  ctx.fillStyle = '#40332a';
  ctx.font = '500 30px "Songti SC", "STSong", "Noto Serif SC", serif';
  ctx.fillText('把博客装进终端里的六个命令', 92, 250);

  // command list
  const rows = [
    { cmd: 'blog', desc: '显示帮助 · 小工具总览', accent: '#d26447', bg: 'rgba(255,196,82,0.48)' },
    { cmd: 'list [N]', desc: '翻页看文章 · 每页 10 篇', accent: '#2e7f72', bg: 'rgba(128,226,199,0.38)' },
    { cmd: 'show N', desc: '抓取 Markdown → mdhl 上色', accent: '#a35a2c', bg: 'rgba(255,178,104,0.36)' },
    { cmd: 'open N', desc: 'window.open 在浏览器打开', accent: '#2e6b9a', bg: 'rgba(132,204,255,0.3)' },
    { cmd: 'comment N', desc: 'GitHub Issues 里的评论', accent: '#a34b61', bg: 'rgba(255,146,172,0.3)' },
    { cmd: 'about', desc: '读 humans.txt · 作者信息', accent: '#6f5a91', bg: 'rgba(188,164,255,0.32)' },
  ];
  let y = 328;
  rows.forEach((r, i) => {
    // highlighter swipe behind command
    ctx.font = '700 37px "JetBrains Mono", monospace';
    const tw = ctx.measureText(r.cmd).width;
    ctx.fillStyle = r.bg;
    roundRect(ctx, 92, y - 25, Math.max(148, tw + 220), 45, 12);
    ctx.fill();
    ctx.fillStyle = r.accent;
    ctx.font = '700 37px "JetBrains Mono", monospace';
    ctx.fillText(r.cmd, 106, y + 4);
    ctx.fillStyle = '#42372d';
    ctx.font = '500 29px "PingFang SC", "Hiragino Sans GB", sans-serif';
    ctx.fillText(r.desc, 108, y + 52);
    // little arrow in margin
    ctx.fillStyle = 'rgba(141,106,74,0.6)';
    ctx.font = '500 22px "JetBrains Mono", monospace';
    ctx.fillText(String(i + 1).padStart(2, '0'), 28, y + 2);
    y += 100;
  });

  // bottom note in "handwriting"
  ctx.strokeStyle = 'rgba(141,106,74,0.32)';
  ctx.lineWidth = 1.5;
  ctx.beginPath();
  ctx.moveTo(92, 914);
  ctx.lineTo(W - 66, 914);
  ctx.stroke();

  ctx.fillStyle = '#876647';
  ctx.font = 'italic 400 35px "Instrument Serif", Georgia, serif';
  ctx.fillText('psst — ', 92, 965);
  ctx.fillStyle = '#4a3a2d';
  ctx.font = '500 26px "PingFang SC", "Hiragino Sans GB", sans-serif';
  ctx.fillText('每个命令，都是 initramfs 里的一枚小脚本。', 206, 962);
  ctx.fillStyle = '#b05a45';
  ctx.font = 'italic 400 31px "Instrument Serif", Georgia, serif';
  ctx.fillText('try  list 1  →', 564, 1002);

  // tiny doodle: a terminal prompt at bottom-right
  ctx.strokeStyle = '#b05a45';
  ctx.lineWidth = 3;
  ctx.strokeRect(612, 108, 58, 42);
  ctx.fillStyle = '#b05a45';
  ctx.font = '700 28px "JetBrains Mono", monospace';
  ctx.fillText('>_', 621, 139);

  return c;
}

function makeRightPage() {
  const W = 720;
  const H = 1020;
  const c = makeCanvas(W, H);
  const ctx = c.getContext('2d');
  paperBase(ctx, W, H, 9);

  // top kicker
  ctx.fillStyle = '#8d6a4a';
  ctx.font = '600 21px "JetBrains Mono", monospace';
  ctx.letterSpacing = '5px';
  ctx.fillText('RENDERED BY  mdhl --highlight', 42, 68);
  ctx.textAlign = 'right';
  ctx.fillStyle = '#b05a45';
  ctx.fillText('ANSI × PAPER', W - 36, 68);
  ctx.textAlign = 'left';

  // title
  ctx.fillStyle = '#2a221c';
  ctx.font = '700 54px "Songti SC", "STSong", "Noto Serif SC", serif';
  ctx.fillText('一次制作', 42, 160);
  ctx.fillText('终端版博客的经历', 42, 230);
  // bright highlight underline
  ctx.fillStyle = 'rgba(255,193,84,0.6)';
  roundRect(ctx, 42, 243, 470, 17, 8);
  ctx.fill();

  // tags
  const tags = ['WASM', '终端', 'Linux', '博客'];
  let tx = 42;
  ctx.font = '600 21px "JetBrains Mono", monospace';
  ctx.letterSpacing = '1px';
  tags.forEach((tag, i) => {
    const tw = ctx.measureText(tag).width + 28;
    ctx.fillStyle = i === 0 ? '#254e46' : i === 1 ? '#7c4a27' : i === 2 ? '#324f6d' : '#6b3d4f';
    roundRect(ctx, tx, 288, tw, 37, 18);
    ctx.fill();
    ctx.fillStyle = '#f4ead7';
    ctx.fillText(tag, tx + 14, 314);
    tx += tw + 10;
  });

  ctx.letterSpacing = '0px';
  ctx.fillStyle = '#5a4a3a';
  ctx.font = 'italic 400 32px "Instrument Serif", Georgia, serif';
  ctx.fillText('“在浏览器上用真的 Linux 访问博客，会是什么样的感觉？”', 42, 390);

  // body copy with highlighter and colored marks, evoking mdhl
  const lines = [
    { t: '在浏览器上用真的 Linux 访问博客会是什么样的感觉？', y: 450, h: false },
    { t: '在去年的时候我为了想在博客上加个终端，写过一篇关于', y: 496, h: false },
    { t: '在浏览器中运行 Linux 的文章。不过那时候只是调查了', y: 542, h: false },
    { t: '有哪些可能的方法，并没有真的做出来……', y: 588, h: false },
  ];
  lines.forEach((l) => {
    ctx.fillStyle = '#3d3229';
    ctx.font = '500 27px "PingFang SC", "Hiragino Sans GB", sans-serif';
    ctx.fillText(l.t, 42, l.y);
  });
  // highlight a phrase
  ctx.fillStyle = 'rgba(255,193,84,0.52)';
  roundRect(ctx, 38, 558, 376, 32, 8);
  ctx.fill();

  // mini terminal card pasted on the page
  const cardX = 42;
  const cardY = 634;
  const cardW = W - 84;
  const cardH = 218;
  ctx.save();
  ctx.shadowColor = 'rgba(40,25,12,0.28)';
  ctx.shadowBlur = 22;
  ctx.shadowOffsetY = 9;
  ctx.fillStyle = '#14191d';
  roundRect(ctx, cardX, cardY, cardW, cardH, 22);
  ctx.fill();
  ctx.restore();
  // card header
  ctx.fillStyle = 'rgba(255,255,255,0.05)';
  roundRect(ctx, cardX, cardY, cardW, 46, 22);
  ctx.fill();
  ctx.fillStyle = '#1a1b26';
  ctx.fillRect(cardX, cardY + 22, cardW, 24);
  ['#ff8c70', '#ffc56e', '#7ae7c6'].forEach((col, i) => {
    ctx.fillStyle = col;
    ctx.beginPath();
    ctx.arc(cardX + 28 + i * 22, cardY + 23, 6.5, 0, Math.PI * 2);
    ctx.fill();
  });
  ctx.fillStyle = 'rgba(244,234,214,0.55)';
  ctx.font = '500 18px "JetBrains Mono", monospace';
  ctx.textAlign = 'right';
  ctx.fillText('root@Mayx-Blog : ~', cardX + cardW - 24, cardY + 29);
  ctx.textAlign = 'left';
  // terminal content
  ctx.font = '600 23px "JetBrains Mono", monospace';
  ctx.fillStyle = '#ffc777';
  ctx.fillText('$ show 5', cardX + 28, cardY + 88);
  ctx.fillStyle = '#7df4cf';
  ctx.fillText('标题: 一次制作终端版博客的经历', cardX + 28, cardY + 124);
  ctx.fillStyle = '#d9e9df';
  ctx.fillText('日期: 2026/08/01', cardX + 28, cardY + 158);
  ctx.fillStyle = '#70877f';
  ctx.fillText('tags: [WASM, 终端, Linux, 博客]', cardX + 28, cardY + 190);

  // footer handwritten-style
  ctx.fillStyle = '#8a6a4b';
  ctx.font = '500 23px "JetBrains Mono", monospace';
  ctx.letterSpacing = '1px';
  ctx.fillText('mdhl: 用 awk 把 Markdown 渲染成带颜色的终端文本', 42, 900);
  ctx.fillStyle = '#b05a45';
  ctx.font = 'italic 400 34px "Instrument Serif", Georgia, serif';
  ctx.fillText('no markdown parser was harmed.', 42, 950);
  // little underline
  ctx.strokeStyle = 'rgba(210,100,74,0.45)';
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(44, 962);
  ctx.bezierCurveTo(170, 968, 330, 956, 432, 964);
  ctx.stroke();

  // small page number
  ctx.fillStyle = 'rgba(141,106,74,0.6)';
  ctx.font = '500 20px "JetBrains Mono", monospace';
  ctx.textAlign = 'right';
  ctx.fillText('— 02 —', W - 40, 1000);
  ctx.textAlign = 'left';

  return c;
}
