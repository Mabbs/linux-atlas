import * as THREE from 'three';
import { makeCanvas, mulberry32, roundRect, canvasTexture } from './utils.js';

/* ------------------------------------------------------------------ */
/*  Walnut desktop — procedural grain, pores, soft sheen                */
/* ------------------------------------------------------------------ */
export function makeWoodTexture() {
  const W = 1536;
  const H = 768;
  const c = makeCanvas(W, H);
  const ctx = c.getContext('2d');
  const rnd = mulberry32(20260830);

  // deep walnut base with a warm heart and darker edges
  const base = ctx.createLinearGradient(0, 0, 0, H);
  base.addColorStop(0, '#23150f');
  base.addColorStop(0.35, '#3b2419');
  base.addColorStop(0.62, '#42291c');
  base.addColorStop(1, '#271810');
  ctx.fillStyle = base;
  ctx.fillRect(0, 0, W, H);

  // broad, slow heart-wood bands
  for (let i = 0; i < 22; i++) {
    const y0 = rnd() * H;
    const amp = 10 + rnd() * 36;
    const freq = 0.003 + rnd() * 0.005;
    const phase = rnd() * Math.PI * 2;
    ctx.beginPath();
    for (let x = -20; x <= W + 20; x += 16) {
      const y = y0 + Math.sin(x * freq + phase) * amp + Math.sin(x * freq * 2.3 + phase * 2) * amp * 0.25;
      if (x === -20) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
    }
    const warm = rnd() > 0.45;
    ctx.strokeStyle = warm ? `rgba(132, 82, 48, ${0.05 + rnd() * 0.1})` : `rgba(12, 6, 4, ${0.08 + rnd() * 0.14})`;
    ctx.lineWidth = 4 + rnd() * 24;
    ctx.stroke();
  }

  // fine, long grain fibres
  for (let i = 0; i < 560; i++) {
    const y0 = rnd() * H;
    const drift = (rnd() - 0.5) * 0.0009 + 0.0002;
    const phase = rnd() * 8;
    const amp = 2 + rnd() * 10;
    const len = 120 + rnd() * 520;
    const x0 = rnd() * W - 80;
    ctx.beginPath();
    for (let x = 0; x <= len; x += 14) {
      const y = y0 + Math.sin((x0 + x) * 0.008 + phase) * amp + drift * x + (rnd() - 0.5) * 1.1;
      if (x === 0) ctx.moveTo(x0 + x, y);
      else ctx.lineTo(x0 + x, y);
    }
    ctx.strokeStyle = rnd() > 0.55 ? `rgba(185, 122, 74, ${0.035 + rnd() * 0.1})` : `rgba(8, 4, 3, ${0.05 + rnd() * 0.13})`;
    ctx.lineWidth = 0.6 + rnd() * 1.6;
    ctx.stroke();
  }

  // tiny open pores
  for (let i = 0; i < 4200; i++) {
    const x = rnd() * W;
    const y = rnd() * H;
    const l = 2 + rnd() * 14;
    ctx.strokeStyle = rnd() > 0.4 ? `rgba(10, 5, 3, ${0.06 + rnd() * 0.18})` : `rgba(205, 150, 95, ${0.03 + rnd() * 0.08})`;
    ctx.lineWidth = 0.5 + rnd() * 0.8;
    ctx.beginPath();
    ctx.moveTo(x, y);
    ctx.quadraticCurveTo(x + l * 0.5, y + (rnd() - 0.5) * 2.2, x + l, y + (rnd() - 0.5) * 1.2);
    ctx.stroke();
  }

  // soft vignette baked into the plank
  const vg = ctx.createRadialGradient(W * 0.5, H * 0.45, H * 0.2, W * 0.5, H * 0.5, W * 0.62);
  vg.addColorStop(0, 'rgba(255,180,110,0.06)');
  vg.addColorStop(0.55, 'rgba(0,0,0,0)');
  vg.addColorStop(1, 'rgba(0,0,0,0.35)');
  ctx.fillStyle = vg;
  ctx.fillRect(0, 0, W, H);

  const map = canvasTexture(c, { anisotropy: 16 });
  map.wrapS = map.wrapT = THREE.RepeatWrapping;
  map.repeat.set(1.2, 1);

  // roughness variation: grain is slightly glossier than pores
  const rc = makeCanvas(512, 256);
  const rx = rc.getContext('2d');
  rx.fillStyle = '#b0b0b0';
  rx.fillRect(0, 0, 512, 256);
  for (let i = 0; i < 900; i++) {
    rx.strokeStyle = rnd() > 0.5 ? 'rgba(140,140,140,0.4)' : 'rgba(220,220,220,0.35)';
    rx.lineWidth = 1 + rnd() * 3;
    rx.beginPath();
    const y = rnd() * 256;
    rx.moveTo(0, y);
    rx.bezierCurveTo(170, y + (rnd() - 0.5) * 14, 340, y + (rnd() - 0.5) * 14, 512, y + (rnd() - 0.5) * 8);
    rx.stroke();
  }
  const rough = canvasTexture(rc, { srgb: false });
  rough.wrapS = rough.wrapT = THREE.RepeatWrapping;

  return { map, rough };
}

/* ------------------------------------------------------------------ */
/*  Desk mat print — deep ink fabric with an architectural print       */
/* ------------------------------------------------------------------ */
export function makeMousepadTexture() {
  const W = 2048;
  const H = 852;
  const c = makeCanvas(W, H);
  const ctx = c.getContext('2d');
  const rnd = mulberry32(77);

  const bg = ctx.createLinearGradient(0, 0, W, H);
  bg.addColorStop(0, '#0b1b1e');
  bg.addColorStop(0.5, '#0c161d');
  bg.addColorStop(1, '#101622');
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, W, H);

  // fabric-like noise
  for (let i = 0; i < 26000; i++) {
    ctx.fillStyle = rnd() > 0.5 ? `rgba(180,240,230,${rnd() * 0.035})` : `rgba(0,0,0,${rnd() * 0.09})`;
    ctx.fillRect(rnd() * W, rnd() * H, 1 + rnd() * 2, 1 + rnd() * 2);
  }

  // blueprint grid
  ctx.strokeStyle = 'rgba(128, 220, 214, 0.055)';
  ctx.lineWidth = 1;
  for (let x = 0; x <= W; x += 64) {
    ctx.beginPath();
    ctx.moveTo(x, 0);
    ctx.lineTo(x, H);
    ctx.stroke();
  }
  for (let y = 0; y <= H; y += 64) {
    ctx.beginPath();
    ctx.moveTo(0, y);
    ctx.lineTo(W, y);
    ctx.stroke();
  }

  // big concentric drafting arcs on the right half
  const cx = W * 0.79;
  const cy = H * 0.52;
  for (let r = 120; r <= 760; r += 64) {
    ctx.strokeStyle = r % 128 === 0 ? 'rgba(128, 220, 214, 0.11)' : 'rgba(128, 220, 214, 0.055)';
    ctx.lineWidth = 1.2;
    ctx.beginPath();
    ctx.arc(cx, cy, r, Math.PI * 0.68, Math.PI * 1.56);
    ctx.stroke();
  }
  for (let a = 0; a < 12; a++) {
    const ang = Math.PI * 0.68 + (a / 11) * Math.PI * 0.88;
    ctx.strokeStyle = 'rgba(128,220,214,0.08)';
    ctx.beginPath();
    ctx.moveTo(cx + Math.cos(ang) * 92, cy + Math.sin(ang) * 92);
    ctx.lineTo(cx + Math.cos(ang) * 740, cy + Math.sin(ang) * 740);
    ctx.stroke();
  }

  // drafting crosshairs
  for (const [x, y, col] of [
    [236, 180, 'rgba(255,180,94,0.5)'],
    [1780, 664, 'rgba(108,201,255,0.45)'],
    [420, 672, 'rgba(108,245,207,0.4)'],
  ]) {
    ctx.strokeStyle = col;
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.arc(x, y, 13, 0, Math.PI * 2);
    ctx.moveTo(x - 26, y);
    ctx.lineTo(x + 26, y);
    ctx.moveTo(x, y - 26);
    ctx.lineTo(x, y + 26);
    ctx.stroke();
  }

  // giant ghost wordmark, cropped by the mat edges
  ctx.save();
  ctx.font = '700 330px "Space Grotesk", "Helvetica Neue", sans-serif';
  ctx.letterSpacing = '-14px';
  ctx.fillStyle = 'rgba(160, 235, 226, 0.055)';
  ctx.fillText('MAYX//LINUX', 86, 500);
  ctx.strokeStyle = 'rgba(160, 235, 226, 0.075)';
  ctx.lineWidth = 2;
  ctx.strokeText('MAYX//LINUX', 86, 500);
  ctx.restore();

  ctx.save();
  ctx.font = '500 30px "JetBrains Mono", monospace';
  ctx.letterSpacing = '10px';
  ctx.fillStyle = 'rgba(244, 234, 214, 0.5)';
  ctx.fillText('DESKTOP OBSERVATORY  /  ARCHITECTURE ATLAS  /  RIG-01', 104, 98);
  ctx.fillStyle = 'rgba(128, 220, 214, 0.55)';
  ctx.fillText('WASM32  ·  LINUX 7.1.5  ·  VIRTIO  ·  LWIP  ·  WEBRTC  ·  VLESS', 104, H - 74);
  ctx.textAlign = 'right';
  ctx.fillStyle = 'rgba(244, 234, 214, 0.4)';
  ctx.fillText('FETCH://NIGHT-SHIFT', W - 104, 98);
  ctx.fillStyle = 'rgba(255, 180, 94, 0.6)';
  ctx.fillText('10.0.2.0/24  //  203.0.113.1', W - 104, H - 74);
  ctx.restore();

  // stitching
  ctx.strokeStyle = 'rgba(244, 234, 214, 0.18)';
  ctx.lineWidth = 2.5;
  ctx.setLineDash([10, 10]);
  roundRect(ctx, 34, 34, W - 68, H - 68, 46);
  ctx.stroke();
  ctx.setLineDash([]);
  ctx.strokeStyle = 'rgba(0,0,0,0.4)';
  ctx.lineWidth = 6;
  roundRect(ctx, 18, 18, W - 36, H - 36, 56);
  ctx.stroke();

  // orange highlight tick marks
  for (let i = 0; i < 9; i++) {
    ctx.fillStyle = i === 0 ? 'rgba(255,180,94,0.75)' : 'rgba(244,234,214,0.25)';
    ctx.fillRect(104 + i * 26, H - 118, i === 0 ? 36 : 12, 3);
  }

  const map = canvasTexture(c, { anisotropy: 16 });
  return map;
}

/* ------------------------------------------------------------------ */
/*  Small shared decal helpers                                         */
/* ------------------------------------------------------------------ */
export function drawTinyLabel(ctx, text, x, y, color = 'rgba(244,234,214,0.78)', size = 22, spacing = 4, weight = 600, align = 'left') {
  ctx.save();
  ctx.font = `${weight} ${size}px "JetBrains Mono", ui-monospace, monospace`;
  ctx.letterSpacing = `${spacing}px`;
  ctx.fillStyle = color;
  ctx.textAlign = align;
  ctx.textBaseline = 'middle';
  ctx.fillText(text, x, y);
  ctx.restore();
}
