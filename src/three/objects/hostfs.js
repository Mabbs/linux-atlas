import * as THREE from 'three';
import {
  RBox, box, cyl, sphere, torus, group, makeCanvas, canvasTexture, textCanvas,
  labelPlane, roundRect, addGlow, lightPool, glowTexture, mulberry32,
} from '../utils.js';

/* A pocket-sized jade SSD: File System Access API → virtio-fs → /mnt/host. */
export function buildHostfs(parent) {
  const g = new THREE.Group();
  g.name = 'hostfs';
  g.position.set(1.92, 0, 0.47);
  g.rotation.y = 0.24;
  g.scale.setScalar(1.16);
  parent.add(g);

  const jade = new THREE.MeshPhysicalMaterial({ color: 0x1d5a52, metalness: 0.78, roughness: 0.28, clearcoat: 0.45, clearcoatRoughness: 0.24 });
  const graphite = new THREE.MeshStandardMaterial({ color: 0x191e22, metalness: 0.6, roughness: 0.4 });
  const rubber = new THREE.MeshStandardMaterial({ color: 0x080a0c, roughness: 0.94 });
  const brass = new THREE.MeshStandardMaterial({ color: 0xc9a05c, metalness: 0.9, roughness: 0.28 });
  const mint = new THREE.MeshBasicMaterial({ color: 0x86ffe2, toneMapped: false });

  // rubber feet
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) {
    const foot = cyl(0.035, 0.035, 0.014, rubber, { segments: 14 });
    foot.position.set(sx * 0.25, 0.007, sz * 0.15);
    g.add(foot);
  }

  // lower unibody
  const body = RBox(0.7, 0.094, 0.45, 0.042, jade, { seg: 5 });
  body.position.set(0, 0.06, 0);
  g.add(body);

  // dark top glass inlay
  const top = RBox(0.64, 0.026, 0.39, 0.028, graphite, { seg: 4, castShadow: false });
  top.position.set(0, 0.109, 0);
  g.add(top);

  // top artwork
  const topArt = labelPlane((ctx, w, h) => {
    ctx.clearRect(0, 0, w, h);
    // deep jade glass bg
    const gr = ctx.createLinearGradient(0, 0, w, h);
    gr.addColorStop(0, '#123a36');
    gr.addColorStop(1, '#0d2624');
    ctx.fillStyle = gr;
    roundRect(ctx, 0, 0, w, h, 34);
    ctx.fill();
    // faint grid
    ctx.strokeStyle = 'rgba(134,255,226,0.06)';
    ctx.lineWidth = 1.5;
    for (let x = 30; x < w; x += 42) {
      ctx.beginPath();
      ctx.moveTo(x, 0);
      ctx.lineTo(x, h);
      ctx.stroke();
    }
    for (let y = 30; y < h; y += 42) {
      ctx.beginPath();
      ctx.moveTo(0, y);
      ctx.lineTo(w, y);
      ctx.stroke();
    }
    // folder glyph
    ctx.save();
    ctx.translate(76, 112);
    ctx.strokeStyle = '#8bffe3';
    ctx.lineWidth = 9;
    ctx.lineJoin = 'round';
    ctx.beginPath();
    ctx.moveTo(0, 20);
    ctx.lineTo(0, 0);
    ctx.lineTo(52, 0);
    ctx.lineTo(68, 22);
    ctx.lineTo(142, 22);
    ctx.lineTo(142, 114);
    ctx.lineTo(0, 114);
    ctx.closePath();
    ctx.stroke();
    // little cloud/link arrow inside
    ctx.strokeStyle = 'rgba(255,206,138,0.92)';
    ctx.lineWidth = 8;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(36, 72);
    ctx.lineTo(102, 72);
    ctx.moveTo(82, 50);
    ctx.lineTo(104, 72);
    ctx.lineTo(82, 94);
    ctx.stroke();
    ctx.restore();

    // text
    ctx.fillStyle = '#f2ead9';
    ctx.font = '700 96px "Space Grotesk", sans-serif';
    ctx.letterSpacing = '-2px';
    ctx.textBaseline = 'alphabetic';
    ctx.fillText('hostfs', 256, 148);
    ctx.fillStyle = '#8bffe3';
    ctx.font = '600 32px "JetBrains Mono", monospace';
    ctx.letterSpacing = '3px';
    ctx.fillText('LOCAL FOLDER  →  /mnt/host', 82, 250);
    ctx.fillStyle = 'rgba(238,226,205,0.6)';
    ctx.font = '500 30px "JetBrains Mono", monospace';
    ctx.letterSpacing = '2px';
    ctx.fillText('virtio-fs  ·  READ / WRITE', 82, 310);
    ctx.fillStyle = 'rgba(139,255,227,0.58)';
    ctx.font = '500 26px "JetBrains Mono", monospace';
    ctx.fillText('showDirectoryPicker()  //  File System Access API', 82, 366);
    // amber corner tag
    ctx.fillStyle = '#ffca82';
    roundRect(ctx, w - 228, 262, 174, 58, 28);
    ctx.fill();
    ctx.fillStyle = '#1b2d28';
    ctx.font = '700 30px "JetBrains Mono", monospace';
    ctx.letterSpacing = '1px';
    ctx.textAlign = 'center';
    ctx.fillText('RW', w - 141, 301);
    ctx.textAlign = 'left';
    // mint border
    ctx.strokeStyle = 'rgba(139,255,227,0.28)';
    ctx.lineWidth = 3;
    roundRect(ctx, 10, 10, w - 20, h - 20, 28);
    ctx.stroke();
  }, 1024, 600, 0.6, 0.352, { opacity: 1 });
  topArt.rotation.x = -Math.PI / 2;
  topArt.position.set(0, 0.1232, 0);
  g.add(topArt);

  // edge light strips around the lower body
  const edgeMat = new THREE.MeshBasicMaterial({ color: 0x73f4d7, toneMapped: false, transparent: true, opacity: 0.72, blending: THREE.AdditiveBlending, depthWrite: false });
  const front = RBox(0.48, 0.012, 0.012, 0.005, edgeMat, { castShadow: false });
  front.position.set(0, 0.041, 0.226);
  g.add(front);
  const back = RBox(0.48, 0.012, 0.012, 0.005, edgeMat, { castShadow: false });
  back.position.set(0, 0.041, -0.226);
  g.add(back);

  // front LED jewel + tiny brass screw
  const ledSocket = cyl(0.017, 0.017, 0.018, graphite, { segments: 16 });
  ledSocket.rotation.x = Math.PI / 2;
  ledSocket.position.set(0.26, 0.046, 0.226);
  g.add(ledSocket);
  const led = sphere(0.012, mint, { castShadow: false, widthSeg: 14, heightSeg: 10 });
  led.position.set(0.26, 0.046, 0.238);
  g.add(led);
  const ledGlow = addGlow(g, 0x7cffe0, [0.26, 0.046, 0.25], 0.18, 0.62);

  // USB-C port on the right edge
  const port = RBox(0.02, 0.042, 0.1, 0.014, new THREE.MeshStandardMaterial({ color: 0x07090b, metalness: 0.5, roughness: 0.4 }), { seg: 2, castShadow: false });
  port.position.set(0.354, 0.06, 0.02);
  g.add(port);
  // brass cable strain relief
  const strain = cyl(0.036, 0.045, 0.075, brass, { segments: 22 });
  strain.rotation.z = Math.PI / 2;
  strain.position.set(0.39, 0.06, 0.02);
  g.add(strain);
  for (let i = 0; i < 3; i++) {
    const ring = torus(0.041, 0.007, graphite, { radialSeg: 8, tubularSeg: 24 });
    ring.rotation.y = Math.PI / 2;
    ring.position.set(0.37 + i * 0.02, 0.06, 0.02);
    g.add(ring);
  }
  // moulded connector: the mint umbilical starts exactly at its mouth
  const usbPlug = cyl(0.038, 0.043, 0.07, rubber, { segments: 22 });
  usbPlug.rotation.z = Math.PI / 2;
  usbPlug.position.set(0.462, 0.06, 0.02);
  g.add(usbPlug);
  const usbRing = torus(0.043, 0.005, brass, { radialSeg: 8, tubularSeg: 24 });
  usbRing.rotation.y = Math.PI / 2;
  usbRing.position.set(0.476, 0.06, 0.02);
  g.add(usbRing);

  // spill / local glow
  const spill = lightPool(0x65ecd0, 1.15, 0.82, 0.055);
  spill.position.set(0.02, 0.012, 0.36);
  g.add(spill);
  const point = null;

  let mounted = true;
  const mintCol = new THREE.Color(0x86ffe2);
  const dimCol = new THREE.Color(0x6b7f7b);

  return {
    group: g,
    anchor: new THREE.Vector3(0.05, 0.34, 0.12),
    setMounted(v) {
      mounted = !!v;
    },
    isMounted() {
      return mounted;
    },
    update(time) {
      const pulse = 0.74 + 0.26 * Math.sin(time * 2.0);
      if (mounted) {
        mint.color.copy(mintCol).multiplyScalar(0.65 + 0.55 * pulse);
        ledGlow.material.color.set(0x7cffe0);
        ledGlow.material.opacity = 0.36 + 0.32 * pulse;
        edgeMat.opacity = 0.46 + 0.26 * pulse;
      } else {
        mint.color.copy(dimCol);
        ledGlow.material.color.set(0xffb86e);
        ledGlow.material.opacity = 0.16 + 0.08 * pulse;
        edgeMat.opacity = 0.12;
      }
      ledGlow.scale.setScalar(0.17 + 0.04 * pulse);
    },
  };
}
