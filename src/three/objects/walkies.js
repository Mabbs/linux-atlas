import * as THREE from 'three';
import {
  RBox, box, cyl, sphere, torus, cylinderBetween, group, makeCanvas, canvasTexture, textCanvas,
  labelPlane, canvasPlane, roundRect, addGlow, lightPool, mulberry32,
} from '../utils.js';

/* Two pocket radios whispering over a WebRTC DataChannel (L2 over LAN). */
export function buildWalkies(parent) {
  const g = new THREE.Group();
  g.name = 'walkies';
  g.position.set(-1.43, 0, -0.03);
  g.rotation.y = 0.15;
  parent.add(g);

  const radioA = buildRadio({
    bodyColor: 0xee7d5d, faceColor: 0x192026, accentColor: 0x2b333c, label: 'P2P-01', dark: false,
  });
  radioA.position.set(-0.185, 0, 0.075);
  radioA.rotation.y = 0.34;
  g.add(radioA);

  const radioB = buildRadio({
    bodyColor: 0xe8dcc4, faceColor: 0x1c2d2d, accentColor: 0x263c3b, label: 'P2P-02', dark: true,
  });
  radioB.scale.setScalar(0.9);
  radioB.position.set(0.235, 0, -0.13);
  radioB.rotation.y = -0.24;
  g.add(radioB);

  // soft warm bounce under radios
  const pool = lightPool(0xff9a72, 0.95, 0.72, 0.05);
  pool.position.set(0.02, 0.011, 0.04);
  g.add(pool);

  g.updateMatrixWorld(true);
  const tipA = radioA.localToWorld(new THREE.Vector3(-0.088, 0.7, 0.015));
  const tipB = radioB.localToWorld(new THREE.Vector3(-0.088, 0.7, 0.015));

  const leds = [
    { obj: radioA.userData.led, glow: radioA.userData.glow, color: new THREE.Color(0x80ffe0), phase: 0 },
    { obj: radioB.userData.led, glow: radioB.userData.glow, color: new THREE.Color(0xffc778), phase: 1.7 },
  ];

  return {
    group: g,
    anchor: new THREE.Vector3(0.03, 0.86, 0.02),
    tips: [tipA, tipB],
    update(time) {
      for (const l of leds) {
        // alternating heartbeat: call → answer
        const beat = Math.pow(0.5 + 0.5 * Math.sin(time * 2.5 + l.phase), 4);
        l.obj.color.copy(l.color).multiplyScalar(0.45 + 0.9 * beat);
        l.glow.material.opacity = 0.18 + 0.55 * beat;
        l.glow.scale.setScalar(0.12 + 0.1 * beat);
      }
      // antenna tips breathe together
      for (const r of [radioA, radioB]) {
        const tipGlow = r.userData.tipGlow;
        tipGlow.material.opacity = 0.3 + 0.2 * Math.sin(time * 1.8 + (r === radioA ? 0 : 1.3));
      }
    },
  };
}

function buildRadio({ bodyColor, faceColor, accentColor, label, dark }) {
  const r = new THREE.Group();
  const bodyMat = new THREE.MeshPhysicalMaterial({ color: bodyColor, roughness: 0.4, metalness: 0.05, clearcoat: 0.42, clearcoatRoughness: 0.28 });
  const faceMat = new THREE.MeshStandardMaterial({ color: faceColor, roughness: 0.34, metalness: 0.45 });
  const trimMat = new THREE.MeshStandardMaterial({ color: accentColor, roughness: 0.42, metalness: 0.35 });
  const rubber = new THREE.MeshStandardMaterial({ color: 0x0c0e11, roughness: 0.86 });
  const brass = new THREE.MeshStandardMaterial({ color: 0xcaa15e, metalness: 0.92, roughness: 0.28 });
  const inkOnBody = dark ? 'rgba(46,42,36,0.72)' : 'rgba(255,238,220,0.88)';

  // main body
  const body = RBox(0.215, 0.375, 0.11, 0.05, bodyMat, { seg: 5 });
  body.position.y = 0.19;
  r.add(body);
  // bottom rubber bumper
  const bumper = RBox(0.2, 0.035, 0.105, 0.022, rubber, { seg: 3, castShadow: false });
  bumper.position.y = 0.024;
  r.add(bumper);

  // dark faceplate panel
  const face = RBox(0.166, 0.275, 0.026, 0.03, faceMat, { seg: 4, castShadow: false });
  face.position.set(0, 0.196, 0.049);
  r.add(face);

  // speaker grille
  const grille = RBox(0.135, 0.104, 0.012, 0.014, new THREE.MeshStandardMaterial({ color: 0x0a0e12, roughness: 0.6, metalness: 0.3 }), { seg: 2, castShadow: false });
  grille.position.set(0, 0.276, 0.063);
  r.add(grille);
  for (let i = 0; i < 5; i++) {
    const slot = RBox(0.105, 0.0065, 0.004, 0.002, new THREE.MeshBasicMaterial({ color: 0x28323b }), { castShadow: false });
    slot.position.set(0, 0.246 + i * 0.0155, 0.0702);
    r.add(slot);
  }
  // small grille screws
  for (const sx of [-1, 1]) {
    const screw = cyl(0.006, 0.006, 0.005, brass, { segments: 12 });
    screw.rotation.x = Math.PI / 2;
    screw.position.set(sx * 0.058, 0.322, 0.071);
    r.add(screw);
  }

  // LCD strip
  const lcd = makeCanvas(384, 128);
  const lctx = lcd.getContext('2d');
  drawRadioLcd(lctx, label);
  const lcdTex = canvasTexture(lcd, { anisotropy: 8 });
  const screen = new THREE.Mesh(new THREE.PlaneGeometry(0.138, 0.052), new THREE.MeshBasicMaterial({ map: lcdTex, toneMapped: false }));
  screen.position.set(0, 0.158, 0.0655);
  r.add(screen);
  // LCD glass bezel
  const lcdFrame = RBox(0.148, 0.061, 0.006, 0.012, new THREE.MeshStandardMaterial({ color: 0x070b0d, roughness: 0.25, metalness: 0.4 }), { seg: 2, castShadow: false });
  lcdFrame.position.set(0, 0.158, 0.0618);
  r.add(lcdFrame);

  // LED
  const ledMat = new THREE.MeshBasicMaterial({ color: 0x80ffe0, toneMapped: false });
  const led = sphere(0.009, ledMat, { castShadow: false, widthSeg: 12, heightSeg: 8 });
  led.position.set(0.063, 0.115, 0.0665);
  r.add(led);
  const glow = addGlow(r, 0x80ffe0, [0.063, 0.115, 0.072], 0.12, 0.5);

  // brand microprint at the bottom of faceplate
  const micro = labelPlane((ctx, w, h) => {
    ctx.clearRect(0, 0, w, h);
    ctx.textBaseline = 'middle';
    ctx.fillStyle = 'rgba(238,227,204,0.72)';
    ctx.font = '600 24px "Space Grotesk", sans-serif';
    ctx.letterSpacing = '3px';
    ctx.textAlign = 'left';
    ctx.fillText('MAYX // LINK', 4, h / 2 + 1);
    ctx.fillStyle = 'rgba(255,200,130,0.8)';
    ctx.textAlign = 'right';
    ctx.font = '500 20px "JetBrains Mono", monospace';
    ctx.fillText('L2·DC', w - 2, h / 2 + 1);
  }, 320, 44, 0.138, 0.019, { opacity: 0.94 });
  micro.position.set(0, 0.104, 0.066);
  r.add(micro);

  // PTT button on the left flank
  const ptt = RBox(0.028, 0.105, 0.064, 0.014, trimMat, { seg: 3 });
  ptt.position.set(-0.112, 0.175, 0.002);
  r.add(ptt);
  for (let i = 0; i < 3; i++) {
    const ridge = RBox(0.012, 0.006, 0.054, 0.003, rubber, { castShadow: false });
    ridge.position.set(-0.127, 0.145 + i * 0.028, 0.002);
    r.add(ridge);
  }
  // a small round side button on the right
  const sideBtn = cyl(0.024, 0.024, 0.024, trimMat, { segments: 20 });
  sideBtn.rotation.z = Math.PI / 2;
  sideBtn.position.set(0.111, 0.245, 0.0);
  r.add(sideBtn);
  const sideBtnCap = cyl(0.012, 0.012, 0.028, dark ? brass : new THREE.MeshStandardMaterial({ color: 0xffd28e, roughness: 0.4 }), { segments: 18 });
  sideBtnCap.rotation.z = Math.PI / 2;
  sideBtnCap.position.set(0.116, 0.245, 0.0);
  r.add(sideBtnCap);

  // antenna
  const antBoot = cyl(0.027, 0.032, 0.04, rubber, { segments: 20 });
  antBoot.position.set(-0.07, 0.39, -0.008);
  r.add(antBoot);
  for (let i = 0; i < 2; i++) {
    const rib = torus(0.028, 0.005, trimMat, { radialSeg: 8, tubularSeg: 20 });
    rib.rotation.x = Math.PI / 2;
    rib.position.set(-0.07, 0.38 + i * 0.015, -0.008);
    r.add(rib);
  }
  const a0 = new THREE.Vector3(-0.07, 0.4, -0.008);
  const a1 = new THREE.Vector3(-0.088, 0.7, 0.015);
  const antenna = cylinderBetween(a0, a1, 0.015, rubber, { seg: 16, rTop: 0.008, rBottom: 0.017 });
  r.add(antenna);
  const tip = sphere(0.018, new THREE.MeshStandardMaterial({ color: 0x161b20, roughness: 0.4, metalness: 0.4 }), { castShadow: false, widthSeg: 14, heightSeg: 10 });
  tip.position.copy(a1);
  r.add(tip);
  const tipGlow = addGlow(r, dark ? 0xffc778 : 0x80ffe0, a1.toArray(), 0.22, 0.35);
  tipGlow.scale.set(0.17, 0.17, 1);

  // tuning knob on top
  const knob = cyl(0.029, 0.032, 0.043, trimMat, { segments: 24 });
  knob.position.set(0.055, 0.397, -0.004);
  r.add(knob);
  const knobCap = cyl(0.025, 0.026, 0.012, dark ? brass : rubber, { segments: 24 });
  knobCap.position.set(0.055, 0.422, -0.004);
  r.add(knobCap);
  const tick = box(0.006, 0.003, 0.024, new THREE.MeshBasicMaterial({ color: 0xf5ead6 }), { castShadow: false });
  tick.position.set(0.055, 0.4295, 0.007);
  r.add(tick);

  // wrist strap loop on back-right (tiny detail)
  const strap = torus(0.036, 0.008, rubber, { radialSeg: 8, tubularSeg: 24 });
  strap.position.set(0.1, 0.07, -0.055);
  strap.rotation.x = 0.25;
  r.add(strap);

  r.userData = { led: ledMat, glow, tipGlow };
  return r;
}

function drawRadioLcd(ctx, label) {
  ctx.fillStyle = '#061210';
  ctx.fillRect(0, 0, 384, 128);
  // soft inner glow
  const g = ctx.createLinearGradient(0, 0, 384, 128);
  g.addColorStop(0, 'rgba(100,255,215,0.11)');
  g.addColorStop(1, 'rgba(255,190,120,0.05)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, 384, 128);
  // scanlines
  ctx.fillStyle = 'rgba(0,0,0,0.25)';
  for (let y = 0; y < 128; y += 4) ctx.fillRect(0, y, 384, 1.5);
  // text
  ctx.textBaseline = 'middle';
  ctx.fillStyle = '#88ffe2';
  ctx.font = '700 49px "JetBrains Mono", monospace';
  ctx.textAlign = 'left';
  ctx.fillText(label, 22, 50);
  ctx.fillStyle = 'rgba(255,208,142,0.95)';
  ctx.font = '600 25px "JetBrains Mono", monospace';
  ctx.letterSpacing = '2px';
  ctx.fillText('DATACHANNEL', 24, 100);
  // signal bars
  for (let i = 0; i < 4; i++) {
    ctx.fillStyle = i < 3 ? '#ffd08e' : 'rgba(255,208,142,0.28)';
    ctx.fillRect(318 + i * 13, 100 - (6 + i * 7), 8, 6 + i * 7);
  }
  // small rec dot
  ctx.fillStyle = '#ff9478';
  ctx.beginPath();
  ctx.arc(336, 36, 9, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = 'rgba(255,208,142,0.6)';
  ctx.font = '500 19px "JetBrains Mono", monospace';
  ctx.textAlign = 'right';
  ctx.fillText('LIVE', 312, 38);
}
