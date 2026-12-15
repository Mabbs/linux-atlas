import * as THREE from 'three';
import {
  RBox, box, cyl, sphere, torus, group, makeCanvas, canvasTexture, textCanvas,
  labelPlane, roundRect, glowPlane, lightPool, glowTexture, mulberry32,
} from '../utils.js';

/*
 * A miniature status instrument showing a stylised live view of the guest's
 * status.cgi. Values animate locally for atmosphere; the real JSON fields
 * and pipeline are documented in the station panel.
 */
export function buildStatusPod(parent) {
  const g = new THREE.Group();
  g.name = 'statuspod';
  g.position.set(3.62, 0, 0.68);
  g.rotation.y = -0.18;
  parent.add(g);

  const graphite = new THREE.MeshPhysicalMaterial({ color: 0x1b2028, metalness: 0.8, roughness: 0.31, clearcoat: 0.35, clearcoatRoughness: 0.28 });
  const dark = new THREE.MeshStandardMaterial({ color: 0x0e1117, metalness: 0.62, roughness: 0.4 });
  const brass = new THREE.MeshStandardMaterial({ color: 0xc9a05c, metalness: 0.92, roughness: 0.27 });
  const blackGlass = new THREE.MeshPhysicalMaterial({ color: 0x04070a, metalness: 0.4, roughness: 0.12, clearcoat: 0.9, clearcoatRoughness: 0.12 });
  const rubber = new THREE.MeshStandardMaterial({ color: 0x08090b, roughness: 0.92 });
  const cyanMat = new THREE.MeshBasicMaterial({ color: 0x7ce9ff, toneMapped: false });
  const mintMat = new THREE.MeshBasicMaterial({ color: 0x7cf4d3, toneMapped: false });

  // feet + base
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) {
    const foot = cyl(0.032, 0.036, 0.014, rubber, { segments: 14 });
    foot.position.set(sx * 0.3, 0.007, sz * 0.15);
    g.add(foot);
  }
  const base = RBox(0.82, 0.056, 0.46, 0.046, graphite, { seg: 5 });
  base.position.y = 0.04;
  g.add(base);
  const baseTop = RBox(0.72, 0.02, 0.35, 0.03, dark, { seg: 4, castShadow: false });
  baseTop.position.y = 0.074;
  g.add(baseTop);
  const baseTrim = RBox(0.73, 0.012, 0.014, 0.005, brass, { castShadow: false });
  baseTrim.position.set(0, 0.046, 0.229);
  g.add(baseTrim);

  // two brass knobs with indicator ticks
  const knobs = [];
  for (let i = 0; i < 2; i++) {
    const kx = 0.245 + i * 0.115;
    const knob = cyl(0.033, 0.038, 0.05, brass, { segments: 28 });
    knob.position.set(kx, 0.098, 0.17);
    g.add(knob);
    const cap = cyl(0.026, 0.03, 0.012, graphite, { segments: 24 });
    cap.position.set(kx, 0.128, 0.17);
    g.add(cap);
    const tick = box(0.005, 0.004, 0.024, new THREE.MeshBasicMaterial({ color: 0xffd18c }), { castShadow: false });
    tick.position.set(kx, 0.135, 0.18);
    tick.rotation.y = i === 0 ? 0.6 : -0.7;
    g.add(tick);
    knobs.push(knob);
  }

  // neck
  const neck = RBox(0.23, 0.135, 0.11, 0.035, graphite, { seg: 4 });
  neck.position.set(0, 0.135, -0.035);
  neck.rotation.x = -0.12;
  g.add(neck);
  const neckRing = RBox(0.19, 0.018, 0.09, 0.007, brass, { castShadow: false });
  neckRing.position.set(0, 0.182, -0.03);
  neckRing.rotation.x = -0.12;
  g.add(neckRing);

  /* ---------------- head ---------------- */
  const head = new THREE.Group();
  head.position.set(0, 0.375, 0.015);
  head.rotation.x = -0.085;
  g.add(head);

  const casing = RBox(0.9, 0.57, 0.12, 0.065, graphite, { seg: 6 });
  head.add(casing);
  // side brass inlays
  for (const sx of [-1, 1]) {
    const strip = RBox(0.014, 0.44, 0.02, 0.006, brass, { castShadow: false });
    strip.position.set(sx * 0.441, 0.01, 0.025);
    head.add(strip);
  }
  // black glass front
  const glass = RBox(0.844, 0.505, 0.024, 0.036, blackGlass, { seg: 4, castShadow: false });
  glass.position.set(0, 0.018, 0.058);
  head.add(glass);

  // top vent slots
  for (let i = 0; i < 7; i++) {
    const slot = box(0.26, 0.006, 0.012, new THREE.MeshBasicMaterial({ color: 0x06080b }), { castShadow: false });
    slot.position.set(0, 0.288, -0.1 + i * 0.032);
    head.add(slot);
  }

  // active screen
  const SW = 0.772;
  const SH = 0.428;
  const canvas = makeCanvas(1024, 568);
  const ctx = canvas.getContext('2d');
  const tex = canvasTexture(canvas, { anisotropy: 16 });
  const screen = new THREE.Mesh(new THREE.PlaneGeometry(SW, SH), new THREE.MeshBasicMaterial({ map: tex, toneMapped: false }));
  screen.position.set(0, 0.018, 0.0715);
  screen.renderOrder = 2;
  head.add(screen);

  // glare
  const glare = new THREE.Mesh(
    new THREE.PlaneGeometry(SW, SH),
    new THREE.MeshBasicMaterial({ map: canvasTexture(textCanvas(256, 256, (c, w, h) => {
      c.clearRect(0, 0, w, h);
      const gr = c.createLinearGradient(0, 0, w, h);
      gr.addColorStop(0.05, 'rgba(255,255,255,0)');
      gr.addColorStop(0.24, 'rgba(200,235,255,0.1)');
      gr.addColorStop(0.34, 'rgba(255,255,255,0.02)');
      gr.addColorStop(0.48, 'rgba(255,200,150,0.06)');
      gr.addColorStop(0.58, 'rgba(255,255,255,0)');
      c.fillStyle = gr;
      c.fillRect(0, 0, w, h);
    })), transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, toneMapped: false, opacity: 0.85 })
  );
  glare.position.set(0, 0.018, 0.0735);
  glare.renderOrder = 3;
  head.add(glare);

  // chin badge
  const badge = labelPlane((ctx2, w, h) => {
    ctx2.clearRect(0, 0, w, h);
    ctx2.textBaseline = 'middle';
    ctx2.fillStyle = 'rgba(236,224,204,0.9)';
    ctx2.font = '700 29px "Space Grotesk", sans-serif';
    ctx2.letterSpacing = '6px';
    ctx2.fillText('STATUS.CGI', 4, h / 2 + 1);
    ctx2.fillStyle = 'rgba(124,233,255,0.85)';
    ctx2.font = '500 25px "JetBrains Mono", monospace';
    ctx2.textAlign = 'right';
    ctx2.fillText(':80', w - 4, h / 2 + 1);
    ctx2.textAlign = 'left';
  }, 512, 64, 0.46, 0.052, { opacity: 0.94 });
  badge.position.set(-0.07, -0.245, 0.0712);
  head.add(badge);

  // status LEDs
  const ledMat = new THREE.MeshBasicMaterial({ color: 0x7cf4d3, toneMapped: false });
  const led = sphere(0.011, ledMat, { castShadow: false, widthSeg: 14, heightSeg: 10 });
  led.position.set(0.37, -0.243, 0.0715);
  head.add(led);
  // LED glints and the pod halo are fixed quads on the dashboard plane (the
  // old billboards could cut across the tilted screen while orbiting).
  const ledGlow = glowPlane(0x7df5d4, 0.165, 0.165, 0.5);
  ledGlow.position.set(0.37, -0.243, 0.084);
  head.add(ledGlow);
  const led2 = sphere(0.009, cyanMat, { castShadow: false, widthSeg: 14, heightSeg: 10 });
  led2.position.set(0.325, -0.243, 0.0715);
  head.add(led2);
  const led2Glow = glowPlane(0x7ce9ff, 0.13, 0.13, 0.42);
  led2Glow.position.set(0.325, -0.243, 0.084);
  head.add(led2Glow);

  // halo around pod
  const podHalo = glowPlane(0x57d8e8, 1.8, 1.62, 0.16);
  podHalo.position.set(0, 0.02, -0.1);
  podHalo.renderOrder = 1;
  head.add(podHalo);
  const spill = lightPool(0x62dfe8, 1.25, 0.86, 0.06);
  spill.position.set(0.02, 0.012, 0.35);
  g.add(spill);
  const point = null;

  let last = -1;
  return {
    group: g,
    anchor: new THREE.Vector3(0.08, 0.86, 0.02),
    update(time) {
      const v = 0.74 + 0.26 * Math.sin(time * 2.6);
      ledMat.color.setRGB(0.45 + 0.4 * v, 0.85 + 0.12 * v, 0.75 + 0.15 * v);
      ledGlow.material.opacity = 0.28 + 0.28 * v;
      led2.material.color.setRGB(0.45 + 0.35 * v, 0.78 + 0.17 * v, 0.88 + 0.1 * v);
      if (time - last > 0.2) {
        last = time;
        drawDashboard(ctx, time);
        tex.needsUpdate = true;
      }
    },
  };
}

function drawDashboard(ctx, t) {
  const W = 1024;
  const H = 568;
  ctx.clearRect(0, 0, W, H);
  // background
  const bg = ctx.createLinearGradient(0, 0, W, H);
  bg.addColorStop(0, '#07171d');
  bg.addColorStop(0.55, '#061118');
  bg.addColorStop(1, '#08141a');
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, W, H);
  // glows
  let rg = ctx.createRadialGradient(800, 90, 0, 800, 90, 520);
  rg.addColorStop(0, 'rgba(62, 205, 225, 0.15)');
  rg.addColorStop(1, 'rgba(62, 205, 225, 0)');
  ctx.fillStyle = rg;
  ctx.fillRect(0, 0, W, H);
  rg = ctx.createRadialGradient(140, 500, 0, 140, 500, 400);
  rg.addColorStop(0, 'rgba(255, 180, 100, 0.09)');
  rg.addColorStop(1, 'rgba(255, 180, 100, 0)');
  ctx.fillStyle = rg;
  ctx.fillRect(0, 0, W, H);
  // faint grid
  ctx.strokeStyle = 'rgba(120,230,235,0.045)';
  ctx.lineWidth = 1;
  for (let x = 0; x <= W; x += 56) {
    ctx.beginPath();
    ctx.moveTo(x + 0.5, 0);
    ctx.lineTo(x + 0.5, H);
    ctx.stroke();
  }
  for (let y = 0; y <= H; y += 56) {
    ctx.beginPath();
    ctx.moveTo(0, y + 0.5);
    ctx.lineTo(W, y + 0.5);
    ctx.stroke();
  }

  const cream = '#f1e8d6';
  const muted = 'rgba(196,214,212,0.56)';
  const cyan = '#7ce9ff';
  const mint = '#82f5d4';
  const amber = '#ffc87c';
  const ink = '#07161a';
  ctx.textBaseline = 'middle';

  /* ---------- header ---------- */
  ctx.fillStyle = cream;
  ctx.font = '700 46px "Space Grotesk", sans-serif';
  ctx.letterSpacing = '-0.5px';
  ctx.textAlign = 'left';
  ctx.fillText('Mayx-Blog', 44, 62);
  // online pill
  ctx.fillStyle = 'rgba(130,245,212,0.13)';
  roundRect(ctx, 264, 37, 147, 46, 23);
  ctx.fill();
  ctx.strokeStyle = 'rgba(130,245,212,0.34)';
  ctx.lineWidth = 2;
  ctx.stroke();
  ctx.fillStyle = mint;
  ctx.beginPath();
  ctx.arc(289, 60, 7 + 1.2 * Math.sin(t * 2.4), 0, Math.PI * 2);
  ctx.fill();
  ctx.font = '600 24px "JetBrains Mono", monospace';
  ctx.letterSpacing = '2px';
  ctx.fillText('ONLINE', 307, 61);

  // right: uptime / request
  ctx.textAlign = 'right';
  ctx.fillStyle = muted;
  ctx.font = '500 22px "JetBrains Mono", monospace';
  ctx.letterSpacing = '2px';
  ctx.fillText('GUEST :80', W - 46, 42);
  ctx.fillStyle = amber;
  ctx.font = '700 34px "JetBrains Mono", monospace';
  ctx.letterSpacing = '1px';
  const up = 12847 + Math.floor(t);
  const hh = String(Math.floor(up / 3600)).padStart(2, '0');
  const mm = String(Math.floor((up % 3600) / 60)).padStart(2, '0');
  const ss = String(up % 60).padStart(2, '0');
  ctx.fillText(`UP ${hh}:${mm}:${ss}`, W - 46, 87);
  ctx.textAlign = 'left';

  // rule
  ctx.strokeStyle = 'rgba(150,220,220,0.16)';
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(44, 121);
  ctx.lineTo(W - 44, 121);
  ctx.stroke();

  /* ---------- left card: system ---------- */
  ctx.fillStyle = 'rgba(255,255,255,0.035)';
  roundRect(ctx, 44, 146, 422, 326, 22);
  ctx.fill();
  ctx.strokeStyle = 'rgba(160,230,230,0.1)';
  ctx.lineWidth = 1.6;
  ctx.stroke();

  ctx.fillStyle = muted;
  ctx.font = '600 20px "JetBrains Mono", monospace';
  ctx.letterSpacing = '3px';
  ctx.fillText('SYSTEM / uname', 68, 184);
  ctx.fillStyle = cyan;
  ctx.beginPath();
  ctx.arc(422, 182, 5, 0, Math.PI * 2);
  ctx.fill();

  const rows = [
    ['KERNEL', 'Linux 7.1.5'],
    ['ARCH', 'wasm'],
    ['LOAD', `${(0.42 + 0.07 * Math.sin(t * 0.7)).toFixed(2)}  ${(0.36 + 0.04 * Math.sin(t * 0.5 + 1)).toFixed(2)}  ${(0.31 + 0.03 * Math.sin(t * 0.3 + 2)).toFixed(2)}`],
  ];
  let ry = 242;
  for (const [k, v] of rows) {
    ctx.fillStyle = muted;
    ctx.font = '500 24px "JetBrains Mono", monospace';
    ctx.letterSpacing = '1px';
    ctx.fillText(k, 68, ry);
    ctx.fillStyle = cream;
    ctx.font = '600 27px "JetBrains Mono", monospace';
    ctx.textAlign = 'right';
    ctx.fillText(v, 440, ry);
    ctx.textAlign = 'left';
    ry += 48;
  }

  // memory bar
  const pct = 0.38 + 0.07 * Math.sin(t * 0.24);
  ctx.fillStyle = muted;
  ctx.font = '500 22px "JetBrains Mono", monospace';
  ctx.letterSpacing = '1px';
  ctx.fillText('MEM / MemAvailable', 68, 398);
  ctx.fillStyle = mint;
  ctx.textAlign = 'right';
  ctx.fillText(`${Math.round((1 - pct) * 100)}% used`, 440, 398);
  ctx.textAlign = 'left';
  ctx.fillStyle = 'rgba(255,255,255,0.09)';
  roundRect(ctx, 68, 420, 372, 14, 7);
  ctx.fill();
  const grad = ctx.createLinearGradient(68, 0, 440, 0);
  grad.addColorStop(0, '#5fe6cf');
  grad.addColorStop(1, '#ffc87c');
  ctx.fillStyle = grad;
  roundRect(ctx, 68, 420, 372 * pct, 14, 7);
  ctx.fill();
  // tiny ticks
  ctx.fillStyle = 'rgba(255,255,255,0.16)';
  for (let i = 1; i < 10; i++) ctx.fillRect(68 + (372 * i) / 10, 444, 1.5, 6);
  ctx.fillStyle = muted;
  ctx.font = '500 19px "JetBrains Mono", monospace';
  ctx.fillText('0', 68, 460);
  ctx.textAlign = 'right';
  ctx.fillText('meminfo', 440, 460);
  ctx.textAlign = 'left';

  /* ---------- right card: network ---------- */
  ctx.fillStyle = 'rgba(255,255,255,0.035)';
  roundRect(ctx, 490, 146, 490, 326, 22);
  ctx.fill();
  ctx.strokeStyle = 'rgba(160,230,230,0.1)';
  ctx.lineWidth = 1.6;
  ctx.stroke();

  ctx.fillStyle = muted;
  ctx.font = '600 20px "JetBrains Mono", monospace';
  ctx.letterSpacing = '3px';
  ctx.fillText('NETWORK / eth0', 516, 184);
  ctx.fillStyle = mint;
  ctx.beginPath();
  ctx.arc(908, 182, 5 + Math.sin(t * 2.2) * 1.2, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = mint;
  ctx.textAlign = 'right';
  ctx.fillText('UP', 956, 184);
  ctx.textAlign = 'left';

  // big rates (illustrative, animated locally)
  const rxv = 8.2 + 2.4 * Math.abs(Math.sin(t * 1.1)) + 1.2 * Math.abs(Math.sin(t * 2.7));
  const txv = 2.6 + 0.9 * Math.abs(Math.sin(t * 0.8 + 1.3)) + 0.5 * Math.abs(Math.cos(t * 2.1));
  ctx.fillStyle = muted;
  ctx.font = '500 21px "JetBrains Mono", monospace';
  ctx.letterSpacing = '1px';
  ctx.fillText('↓ RX', 518, 232);
  ctx.fillText('↑ TX', 750, 232);
  ctx.fillStyle = cyan;
  ctx.font = '700 44px "Space Grotesk", sans-serif';
  ctx.letterSpacing = '-1px';
  ctx.fillText(rxv.toFixed(1), 590, 233);
  ctx.fillStyle = amber;
  ctx.fillText(txv.toFixed(1), 820, 233);
  ctx.fillStyle = muted;
  ctx.font = '500 20px "JetBrains Mono", monospace';
  ctx.fillText('KB/s', 706, 238);
  ctx.fillText('KB/s', 898, 238);
  // light divider
  ctx.strokeStyle = 'rgba(160,230,230,0.08)';
  ctx.beginPath();
  ctx.moveTo(518, 276);
  ctx.lineTo(952, 276);
  ctx.stroke();

  // sparkline: RX (cyan) + TX (amber)
  const chartL = 518;
  const chartR = 952;
  const chartT = 302;
  const chartB = 420;
  ctx.strokeStyle = 'rgba(160,230,230,0.08)';
  ctx.lineWidth = 1;
  for (let i = 0; i <= 4; i++) {
    const y = chartT + ((chartB - chartT) * i) / 4;
    ctx.beginPath();
    ctx.moveTo(chartL, y);
    ctx.lineTo(chartR, y);
    ctx.stroke();
  }
  function plot(fn, color, fill) {
    ctx.beginPath();
    const N = 60;
    for (let i = 0; i <= N; i++) {
      const x = chartL + ((chartR - chartL) * i) / N;
      const v = fn(i / N);
      const y = chartB - (chartB - chartT) * v;
      if (i === 0) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
    }
    if (fill) {
      ctx.lineTo(chartR, chartB);
      ctx.lineTo(chartL, chartB);
      ctx.closePath();
      const gr = ctx.createLinearGradient(0, chartT, 0, chartB);
      gr.addColorStop(0, 'rgba(124,233,255,0.24)');
      gr.addColorStop(1, 'rgba(124,233,255,0)');
      ctx.fillStyle = gr;
      ctx.fill();
      ctx.beginPath();
      for (let i = 0; i <= N; i++) {
        const x = chartL + ((chartR - chartL) * i) / N;
        const v = fn(i / N);
        const y = chartB - (chartB - chartT) * v;
        if (i === 0) ctx.moveTo(x, y);
        else ctx.lineTo(x, y);
      }
    }
    ctx.strokeStyle = color;
    ctx.lineWidth = 3.2;
    ctx.lineJoin = 'round';
    ctx.lineCap = 'round';
    ctx.stroke();
  }
  plot((u) => 0.28 + 0.18 * Math.sin(u * 13 + t * 1.3) + 0.13 * Math.sin(u * 29 - t * 2.1) + 0.09 * Math.sin(u * 7 + t * 0.4), cyan, true);
  plot((u) => 0.16 + 0.11 * Math.sin(u * 17 - t * 1.7 + 1) + 0.08 * Math.sin(u * 35 + t * 2.4) + 0.05 * Math.sin(u * 6 + t * 0.7), amber, false);
  // endpoint beads
  const endRx = 0.28 + 0.18 * Math.sin(13 + t * 1.3) + 0.13 * Math.sin(29 - t * 2.1) + 0.09 * Math.sin(7 + t * 0.4);
  ctx.fillStyle = cyan;
  ctx.beginPath();
  ctx.arc(chartR, chartB - (chartB - chartT) * endRx, 5, 0, Math.PI * 2);
  ctx.fill();

  ctx.fillStyle = muted;
  ctx.font = '500 20px "JetBrains Mono", monospace';
  ctx.letterSpacing = '1px';
  ctx.fillText('IPv4  10.0.2.15 / 24', 518, 446);
  ctx.textAlign = 'right';
  ctx.fillText('gw 10.0.2.2', 952, 446);
  ctx.textAlign = 'left';

  /* ---------- bottom request strip ---------- */
  ctx.fillStyle = 'rgba(124,233,255,0.065)';
  roundRect(ctx, 44, 496, 936, 48, 14);
  ctx.fill();
  ctx.strokeStyle = 'rgba(124,233,255,0.16)';
  ctx.lineWidth = 1.4;
  ctx.stroke();
  ctx.fillStyle = cyan;
  ctx.font = '600 23px "JetBrains Mono", monospace';
  ctx.letterSpacing = '1px';
  ctx.fillText('GET /cgi-bin/status.cgi', 66, 522);
  ctx.fillStyle = mint;
  ctx.fillText('200 OK', 404, 522);
  ctx.fillStyle = muted;
  ctx.font = '500 20px "JetBrains Mono", monospace';
  ctx.textAlign = 'right';
  ctx.fillText('sw.js  ⇄  lwIP  ⇄  10.0.2.15:80', 958, 522);
  ctx.textAlign = 'left';

  // scanlines + vignette
  ctx.fillStyle = 'rgba(0,0,0,0.09)';
  for (let y = 0; y < H; y += 4) ctx.fillRect(0, y, W, 1.4);
  const vg = ctx.createRadialGradient(W / 2, H / 2, H * 0.3, W / 2, H / 2, W * 0.68);
  vg.addColorStop(0, 'rgba(0,0,0,0)');
  vg.addColorStop(1, 'rgba(0,0,0,0.38)');
  ctx.fillStyle = vg;
  ctx.fillRect(0, 0, W, H);
}
