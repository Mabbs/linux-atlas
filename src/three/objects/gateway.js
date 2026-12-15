import * as THREE from 'three';
import {
  RBox, box, cyl, sphere, torus, cylinderBetween, group, makeCanvas, canvasTexture, textCanvas,
  labelPlane, roundRect, addGlow, lightPool, mulberry32,
} from '../utils.js';

/* Cream retro-futurist router: the fetch() gateway at 10.0.2.2. */
export function buildGateway(parent) {
  const g = new THREE.Group();
  g.name = 'gateway';
  g.position.set(4.03, 0.32, -0.7);
  g.rotation.y = -0.2;
  parent.add(g);

  const ivory = new THREE.MeshPhysicalMaterial({ color: 0xe9dfca, roughness: 0.38, metalness: 0.06, clearcoat: 0.35, clearcoatRoughness: 0.3 });
  const ivoryDark = new THREE.MeshStandardMaterial({ color: 0xcabfa9, roughness: 0.5, metalness: 0.08 });
  const graphite = new THREE.MeshStandardMaterial({ color: 0x1b2028, metalness: 0.62, roughness: 0.36 });
  const rubber = new THREE.MeshStandardMaterial({ color: 0x0b0d10, roughness: 0.92 });
  const brass = new THREE.MeshStandardMaterial({ color: 0xc9a05c, metalness: 0.92, roughness: 0.28 });
  const amberMat = new THREE.MeshBasicMaterial({ color: 0xffbe76, toneMapped: false });
  const skyMat = new THREE.MeshBasicMaterial({ color: 0x7dd9ff, toneMapped: false });
  const mintMat = new THREE.MeshBasicMaterial({ color: 0x7bf3cf, toneMapped: false });

  // walnut + brass riser shelf so the gateway peeks over the status pod
  const riserWood = new THREE.MeshPhysicalMaterial({ color: 0x2b1b14, roughness: 0.42, metalness: 0.1, clearcoat: 0.35, clearcoatRoughness: 0.3 });
  const riserTop = RBox(1.08, 0.05, 0.64, 0.032, riserWood, { seg: 5 });
  riserTop.position.set(4.03, 0.295, -0.7);
  parent.add(riserTop);
  const riserTrim = RBox(1.0, 0.012, 0.016, 0.005, brass, { castShadow: false });
  riserTrim.position.set(4.03, 0.292, -0.384);
  parent.add(riserTrim);
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) {
    const leg = cyl(0.025, 0.032, 0.28, new THREE.MeshStandardMaterial({ color: 0xcaa15e, metalness: 0.9, roughness: 0.28 }), { segments: 20 });
    leg.position.set(4.03 + sx * 0.43, 0.14, -0.7 + sz * 0.23);
    parent.add(leg);
    const footPad = cyl(0.04, 0.04, 0.012, new THREE.MeshStandardMaterial({ color: 0x090b0e, roughness: 0.9 }), { segments: 20 });
    footPad.position.set(4.03 + sx * 0.43, 0.006, -0.7 + sz * 0.23);
    parent.add(footPad);
  }


  /* ---------------- body ---------------- */
  for (const sx of [-1, 1]) {
    for (const sz of [-1, 1]) {
      const foot = cyl(0.045, 0.05, 0.024, rubber, { segments: 16 });
      foot.position.set(sx * 0.27, 0.012, sz * 0.16);
      g.add(foot);
    }
  }
  // lower shell
  const body = RBox(0.78, 0.14, 0.48, 0.06, ivory, { seg: 5 });
  body.position.set(0, 0.085, 0);
  g.add(body);
  // top elevated cap for a nice stepped silhouette
  const cap = RBox(0.72, 0.06, 0.42, 0.045, ivory, { seg: 5 });
  cap.position.set(0, 0.153, -0.005);
  g.add(cap);
  // dark rubber inlay on top
  const inlay = RBox(0.56, 0.012, 0.28, 0.045, new THREE.MeshStandardMaterial({ color: 0x20262d, roughness: 0.6, metalness: 0.25 }), { seg: 4, castShadow: false });
  inlay.position.set(0, 0.185, -0.02);
  g.add(inlay);

  // top print
  const topPrint = labelPlane((ctx, w, h) => {
    ctx.clearRect(0, 0, w, h);
    ctx.textBaseline = 'middle';
    ctx.fillStyle = '#efe3cb';
    ctx.font = '700 42px "Space Grotesk", sans-serif';
    ctx.letterSpacing = '7px';
    ctx.fillText('GATEWAY', 22, 48);
    ctx.fillStyle = 'rgba(238,227,203,0.55)';
    ctx.font = '500 24px "JetBrains Mono", monospace';
    ctx.letterSpacing = '2px';
    ctx.fillText('10.0.2.2  ·  fetch()', 24, 102);
    // little arrow glyph
    ctx.strokeStyle = '#ffbd74';
    ctx.lineWidth = 5;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(w - 108, 76);
    ctx.lineTo(w - 42, 76);
    ctx.moveTo(w - 62, 53);
    ctx.lineTo(w - 40, 76);
    ctx.lineTo(w - 62, 99);
    ctx.stroke();
    // amber ring
    ctx.strokeStyle = 'rgba(255,189,116,0.9)';
    ctx.lineWidth = 5;
    ctx.beginPath();
    ctx.arc(w - 148, 76, 19, 0, Math.PI * 2);
    ctx.stroke();
    ctx.fillStyle = '#ffbd74';
    ctx.beginPath();
    ctx.arc(w - 148, 76, 7, 0, Math.PI * 2);
    ctx.fill();
  }, 640, 150, 0.52, 0.122, { opacity: 0.96 });
  topPrint.rotation.x = -Math.PI / 2;
  topPrint.position.set(0, 0.1922, -0.02);
  g.add(topPrint);

  // fine vent grooves on the side
  for (let i = 0; i < 6; i++) {
    const groove = box(0.012, 0.05, 0.2, new THREE.MeshBasicMaterial({ color: 0x7c7568 }), { castShadow: false });
    groove.position.set(-0.391, 0.085, -0.09 + i * 0.036);
    g.add(groove);
  }

  /* ---------------- front display + LEDs ---------------- */
  const panel = RBox(0.58, 0.102, 0.02, 0.028, new THREE.MeshStandardMaterial({ color: 0x090d11, roughness: 0.25, metalness: 0.5 }), { seg: 3, castShadow: false });
  panel.position.set(-0.02, 0.092, 0.236);
  g.add(panel);
  const disp = makeCanvas(640, 112);
  const dctx = disp.getContext('2d');
  const dispTex = canvasTexture(disp, { anisotropy: 8 });
  const panelMesh = new THREE.Mesh(new THREE.PlaneGeometry(0.52, 0.082), new THREE.MeshBasicMaterial({ map: dispTex, toneMapped: false }));
  panelMesh.position.set(-0.02, 0.092, 0.248);
  g.add(panelMesh);

  // separate jewel LEDs along the front edge: pwr / wan / lan
  const ledDefs = [
    { x: 0.31, y: 0.115, mat: mintMat, color: 0x7bf3cf, phase: 0.2 },
    { x: 0.31, y: 0.09, mat: amberMat, color: 0xffbe76, phase: 1.1 },
    { x: 0.31, y: 0.065, mat: skyMat, color: 0x7dd9ff, phase: 2.2 },
  ];
  const leds = [];
  for (const def of ledDefs) {
    const socket = cyl(0.017, 0.02, 0.014, graphite, { segments: 18 });
    socket.rotation.x = Math.PI / 2;
    socket.position.set(def.x, def.y, 0.239);
    g.add(socket);
    const led = sphere(0.012, def.mat, { castShadow: false, widthSeg: 16, heightSeg: 12 });
    led.position.set(def.x, def.y, 0.249);
    g.add(led);
    const glow = addGlow(g, def.color, [def.x, def.y, 0.26], 0.15, 0.7);
    leds.push({ ...def, glow });
  }

  // tiny brass badge on lower right of front
  const badge = RBox(0.085, 0.03, 0.012, 0.008, brass, { castShadow: false });
  badge.position.set(0.3, 0.152, 0.239);
  g.add(badge);

  /* ---------------- antennas ---------------- */
  const antennas = [];
  for (const sx of [-1, 1]) {
    const hinge = cyl(0.036, 0.042, 0.06, graphite, { segments: 20 });
    hinge.position.set(sx * 0.24, 0.192, -0.16);
    g.add(hinge);
    const baseP = new THREE.Vector3(sx * 0.24, 0.2, -0.16);
    const tipP = new THREE.Vector3(sx * 0.36, 0.86, -0.25);
    const antenna = cylinderBetween(baseP, tipP, 0.019, rubber, { seg: 16, rTop: 0.013, rBottom: 0.02 });
    g.add(antenna);
    // brass collar
    const collar = cylinderBetween(baseP.clone().lerp(tipP, 0.11), baseP.clone().lerp(tipP, 0.19), 0.026, brass, { seg: 16 });
    g.add(collar);
    // glowing tip
    const tipMat = new THREE.MeshBasicMaterial({ color: sx < 0 ? 0xffbe76 : 0x7bf3cf, toneMapped: false });
    const tip = sphere(0.024, tipMat, { castShadow: false, widthSeg: 14, heightSeg: 10 });
    tip.position.copy(tipP);
    g.add(tip);
    const tipGlow = addGlow(g, sx < 0 ? 0xffb662 : 0x6ff0cb, tipP.toArray(), 0.25, 0.42);
    antennas.push({ tip, tipMat, baseColor: sx < 0 ? new THREE.Color(0xffbe76) : new THREE.Color(0x7bf3cf), glow: tipGlow, phase: sx < 0 ? 0 : 2 });
  }

  /* ---------------- glow + tiny light ---------------- */
  const spill = lightPool(0xffb86e, 1.25, 0.95, 0.06);
  spill.position.set(0.02, 0.012, 0.42);
  g.add(spill);
  const spillCool = lightPool(0x78dcff, 1.1, 0.85, 0.035);
  spillCool.position.set(-0.22, 0.012, 0.36);
  g.add(spillCool);
  const ledLight = null;

  /* ---------------- display ticker ---------------- */
  let lastDraw = -1;
  function drawDisplay(time) {
    const W = 640;
    const H = 112;
    dctx.clearRect(0, 0, W, H);
    dctx.fillStyle = '#071215';
    dctx.fillRect(0, 0, W, H);
    // subtle glow band
    const bg = dctx.createLinearGradient(0, 0, W, 0);
    bg.addColorStop(0, 'rgba(255,190,118,0.12)');
    bg.addColorStop(0.6, 'rgba(255,190,118,0)');
    bg.addColorStop(1, 'rgba(120,220,255,0.07)');
    dctx.fillStyle = bg;
    dctx.fillRect(0, 0, W, H);
    dctx.textBaseline = 'middle';
    dctx.textAlign = 'left';
    dctx.fillStyle = '#ffd08e';
    dctx.font = '700 40px "Space Grotesk", sans-serif';
    dctx.letterSpacing = '4px';
    dctx.fillText('GW-01', 22, 42);
    dctx.fillStyle = 'rgba(245,235,216,0.78)';
    dctx.font = '500 28px "JetBrains Mono", monospace';
    dctx.letterSpacing = '1px';
    dctx.fillText('10.0.2.2', 162, 42);
    dctx.fillStyle = 'rgba(125,243,207,0.8)';
    dctx.font = '500 23px "JetBrains Mono", monospace';
    dctx.fillText('lwIP · fetch-gateway', 22, 86);
    // activity bars
    for (let i = 0; i < 14; i++) {
      const h = 6 + Math.round((0.32 + 0.68 * Math.abs(Math.sin(time * (1.3 + i * 0.17) + i * 1.3))) * 24);
      dctx.fillStyle = i % 4 === 0 ? 'rgba(125,243,207,0.9)' : 'rgba(255,208,142,0.65)';
      dctx.fillRect(W - 240 + i * 15, 82 - h, 8, h);
    }
  }
  drawDisplay(0);

  return {
    group: g,
    anchor: new THREE.Vector3(0.12, 0.94, -0.1),
    tips: [antennas[0].tip, antennas[1].tip],
    update(time) {
      for (const l of leds) {
        const v = 0.65 + 0.35 * Math.sin(time * 2.2 + l.phase);
        l.mat.color.setRGB(1, 1, 1).copy(new THREE.Color(l.color)).multiplyScalar(0.55 + 0.6 * v);
        l.glow.material.opacity = 0.3 + 0.45 * v;
        l.glow.scale.setScalar(0.13 + 0.05 * v);
      }
      for (const a of antennas) {
        const v = 0.72 + 0.28 * Math.sin(time * 1.7 + a.phase);
        a.tipMat.color.copy(a.baseColor).multiplyScalar(0.75 + 0.45 * v);
        a.glow.material.opacity = 0.2 + 0.26 * v;
      }
      if (time - lastDraw > 0.11) {
        lastDraw = time;
        drawDisplay(time);
        dispTex.needsUpdate = true;
      }
    },
  };
}
