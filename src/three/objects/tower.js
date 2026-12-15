import * as THREE from 'three';
import {
  RBox, box, cyl, sphere, torus, group, tube, makeCanvas, canvasTexture, textCanvas,
  labelPlane, canvasPlane, roundRect, glowPlane, lightPool, glowTexture, mulberry32,
} from '../utils.js';

/*
 * The "WASM RIG-01": a glass-fronted tower whose internals are an illustrated
 * cross-section of the machine: vmlinux.wasm at the centre, wired over a
 * visualised virtio bus to console / net / fs / entropy modules.
 */
export function buildTower(parent) {
  const g = new THREE.Group();
  g.name = 'tower';
  g.position.set(2.86, 0, -0.62);
  g.rotation.y = -0.22;
  parent.add(g);

  const W = 1.08;
  const H = 2.12;
  const D = 1.62;
  const bottomY = 0.04;
  const topY = bottomY + H;

  const frameMat = new THREE.MeshPhysicalMaterial({ color: 0x171c23, metalness: 0.82, roughness: 0.31, clearcoat: 0.4, clearcoatRoughness: 0.3 });
  const frameEdge = new THREE.MeshStandardMaterial({ color: 0x2c333d, metalness: 0.9, roughness: 0.26 });
  const trimGold = new THREE.MeshStandardMaterial({ color: 0xcaa15e, metalness: 0.9, roughness: 0.3 });
  const black = new THREE.MeshStandardMaterial({ color: 0x090b0f, roughness: 0.46, metalness: 0.4 });
  const rubber = new THREE.MeshStandardMaterial({ color: 0x08090b, roughness: 0.92 });
  const emissive = (hex, intensity = 1.6) => new THREE.MeshStandardMaterial({ color: 0x0b0d10, emissive: hex, emissiveIntensity: intensity, roughness: 0.4, metalness: 0.2 });

  /* ---------------- feet ---------------- */
  for (const sx of [-1, 1]) {
    for (const sz of [-1, 1]) {
      const foot = cyl(0.075, 0.085, 0.04, rubber, { segments: 20 });
      foot.position.set(sx * 0.4, 0.02, sz * 0.62);
      g.add(foot);
    }
  }

  /* ---------------- shell ---------------- */
  // back slab
  const back = RBox(W, H, 0.17, 0.055, frameMat, { seg: 5 });
  back.position.set(0, bottomY + H / 2, -D / 2 + 0.085);
  g.add(back);

  // side pillars
  for (const sx of [-1, 1]) {
    const pillar = RBox(0.125, H, D - 0.12, 0.045, frameMat, { seg: 5 });
    pillar.position.set(sx * (W / 2 - 0.0625), bottomY + H / 2, 0);
    g.add(pillar);
    // brushed metal edge inlay
    const inlay = RBox(0.018, H - 0.32, 0.024, 0.008, trimGold, { castShadow: false });
    inlay.position.set(sx * (W / 2 + 0.0005), bottomY + H / 2 + 0.02, D / 2 - 0.062);
    g.add(inlay);
    // thin vertical vent slots at the rear of the side panel
    for (let k = 0; k < 5; k++) {
      const slot = box(0.012, 0.16, 0.03, black, { castShadow: false });
      slot.position.set(sx * (W / 2 + 0.001), 0.42 + k * 0.1, -0.38);
      g.add(slot);
    }
  }

  // top and bottom bars
  const topBar = RBox(W, 0.17, D, 0.05, frameMat, { seg: 5 });
  topBar.position.set(0, topY - 0.085, 0);
  g.add(topBar);
  const bottomBar = RBox(W, 0.25, D, 0.05, frameMat, { seg: 5 });
  bottomBar.position.set(0, bottomY + 0.125, 0);
  g.add(bottomBar);
  // lower gold trim line
  const lowerTrim = RBox(W - 0.07, 0.016, 0.018, 0.007, trimGold, { castShadow: false });
  lowerTrim.position.set(0, bottomY + 0.246, D / 2 + 0.001);
  g.add(lowerTrim);

  // brushed top inlay plate
  const topPlate = RBox(W - 0.2, 0.028, D - 0.24, 0.026, frameEdge, { seg: 3, castShadow: false });
  topPlate.position.set(0, topY + 0.002, -0.04);
  g.add(topPlate);

  /* ---------------- side armour: brushed service panels ---------------- */
  // The right/left flanks used to read as one flat black slab when orbiting;
  // these printed aluminium service panels + physical vent trim give the rig a
  // finished rear quarter from every allowed camera angle.
  const drawSidePanel = (ctx, w, h) => {
    const bg = ctx.createLinearGradient(0, 0, w, h);
    bg.addColorStop(0, '#0b1118');
    bg.addColorStop(0.48, '#131c25');
    bg.addColorStop(1, '#090d13');
    ctx.fillStyle = bg;
    ctx.fillRect(0, 0, w, h);
    // brushed metal streaks
    for (let i = 0; i < 190; i++) {
      const x = (i * 97.31) % w;
      ctx.strokeStyle = `rgba(255,255,255,${0.012 + ((i * 13) % 7) * 0.003})`;
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(x, 0);
      ctx.lineTo(x + ((i % 5) - 2) * 9, h);
      ctx.stroke();
    }
    const glow = ctx.createRadialGradient(w * 0.5, -30, 10, w * 0.5, -30, 470);
    glow.addColorStop(0, 'rgba(255,180,110,0.18)');
    glow.addColorStop(1, 'rgba(255,180,110,0)');
    ctx.fillStyle = glow;
    ctx.fillRect(0, 0, w, h);
    // border frame
    ctx.strokeStyle = 'rgba(202,161,94,0.55)';
    ctx.lineWidth = 2.5;
    roundRect(ctx, 16, 16, w - 32, h - 32, 26);
    ctx.stroke();
    ctx.strokeStyle = 'rgba(244,236,220,0.07)';
    ctx.lineWidth = 1;
    roundRect(ctx, 29, 29, w - 58, h - 58, 18);
    ctx.stroke();
    // top legend row
    ctx.textAlign = 'left';
    ctx.textBaseline = 'alphabetic';
    ctx.fillStyle = '#caa15e';
    ctx.font = '600 20px "JetBrains Mono", monospace';
    ctx.letterSpacing = '4px';
    ctx.fillText('MAYX // LINUX', 48, 76);
    ctx.textAlign = 'right';
    ctx.fillStyle = 'rgba(244,236,220,0.42)';
    ctx.font = '500 17px "JetBrains Mono", monospace';
    ctx.letterSpacing = '3px';
    ctx.fillText('RIG-01 / SIDE', w - 48, 76);
    ctx.fillStyle = 'rgba(244,236,220,0.11)';
    ctx.fillRect(48, 94, w - 96, 1.5);
    // big wordmark — measured so the three parts always breathe
    ctx.textAlign = 'left';
    ctx.fillStyle = '#f4ead7';
    ctx.font = '700 96px "Space Grotesk", sans-serif';
    ctx.letterSpacing = '-4px';
    const wasmW = ctx.measureText('WASM').width;
    ctx.fillText('WASM', 42, 196);
    const rigX = 42 + wasmW + 16;
    ctx.fillStyle = '#caa15e';
    ctx.font = 'italic 400 80px "Instrument Serif", serif';
    ctx.letterSpacing = '0px';
    ctx.fillText('Rig', rigX, 190);
    const rigW = ctx.measureText('Rig').width;
    ctx.fillStyle = '#f4ead7';
    ctx.font = '700 56px "Space Grotesk", sans-serif';
    ctx.letterSpacing = '-1px';
    ctx.fillText('01', rigX + rigW + 5, 188);
    ctx.fillStyle = '#8ce8d2';
    ctx.font = '600 18px "JetBrains Mono", monospace';
    ctx.letterSpacing = '3px';
    ctx.fillText('LINUX 7.1.5  ·  WASM32  ·  SMP', 48, 236);
    // radial exhaust drum illustration (3D brass ring overlays it)
    const cx = w / 2, cy = 486, R = 172;
    const vg = ctx.createRadialGradient(cx - 46, cy - 46, 12, cx, cy, R);
    vg.addColorStop(0, '#22323d');
    vg.addColorStop(0.58, '#0e1821');
    vg.addColorStop(1, '#060a0f');
    ctx.fillStyle = vg;
    ctx.beginPath();
    ctx.arc(cx, cy, R, 0, Math.PI * 2);
    ctx.fill();
    ctx.lineCap = 'round';
    for (let i = 0; i < 30; i++) {
      const a = (i / 30) * Math.PI * 2 + 0.08;
      ctx.strokeStyle = i % 3 === 0 ? 'rgba(202,161,94,0.34)' : 'rgba(140,186,200,0.25)';
      ctx.lineWidth = 9;
      ctx.beginPath();
      ctx.moveTo(cx + Math.cos(a) * 76, cy + Math.sin(a) * 76);
      ctx.lineTo(cx + Math.cos(a + 0.12) * R * 0.8, cy + Math.sin(a + 0.12) * R * 0.8);
      ctx.stroke();
    }
    ctx.strokeStyle = 'rgba(244,236,220,0.1)';
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.arc(cx, cy, R - 24, 0, Math.PI * 2);
    ctx.stroke();
    ctx.textAlign = 'center';
    ctx.fillStyle = 'rgba(244,236,220,0.46)';
    ctx.font = '500 16px "JetBrains Mono", monospace';
    ctx.letterSpacing = '5px';
    ctx.fillText('THERMAL EXHAUST', cx, cy + R + 42);
    // spec strip
    ctx.textAlign = 'left';
    ctx.fillStyle = 'rgba(244,236,220,0.13)';
    ctx.fillRect(48, 726, w - 96, 1.5);
    ctx.fillStyle = '#e8dfcc';
    ctx.font = '600 19px "JetBrains Mono", monospace';
    ctx.letterSpacing = '2.2px';
    ctx.fillText('virtio,wasm  ·  PACKED VQ + IRQ', 48, 764);
    ctx.fillStyle = 'rgba(244,236,220,0.4)';
    ctx.font = '500 15px "JetBrains Mono", monospace';
    ctx.letterSpacing = '2.4px';
    ctx.fillText('6 DEVICE SLOTS  ·  4 ACTIVE  ·  1 OPTIONAL', 48, 794);
    // device tags
    const tags = [['CONSOLE', '03', '#8bffe3'], ['NET', '01', '#8bffe3'], ['FS', '26', '#ffcf8e'], ['ENTROPY', '04', '#8bffe3']];
    let tx = 48;
    for (const [name, id, col] of tags) {
      const tw = name.length * 9.6 + 34;
      ctx.strokeStyle = col === '#ffcf8e' ? 'rgba(255,207,142,0.4)' : 'rgba(139,255,227,0.32)';
      ctx.lineWidth = 1.3;
      roundRect(ctx, tx, 816, tw, 36, 9);
      ctx.stroke();
      ctx.fillStyle = col;
      ctx.font = '600 14px "JetBrains Mono", monospace';
      ctx.letterSpacing = '1.2px';
      ctx.fillText(name, tx + 9, 840);
      ctx.fillStyle = 'rgba(244,236,220,0.35)';
      ctx.fillText(id, tx + tw - 25, 840);
      tx += tw + 9;
    }
    ctx.fillStyle = 'rgba(244,236,220,0.3)';
    ctx.font = '500 14px "JetBrains Mono", monospace';
    ctx.letterSpacing = '3px';
    ctx.fillText('ATLAS EDITION  ·  NO. 001  ·  2026', 48, 880);
  };

  const portMat = new THREE.MeshBasicMaterial({ color: 0x8bffe3, toneMapped: false });
  for (const sx of [-1, 1]) {
    const side = new THREE.Group();
    side.position.set(sx * (W / 2 + 0.002), 0, 0);
    side.rotation.y = sx * Math.PI / 2;
    g.add(side);

    const art = canvasPlane(drawSidePanel, 588, 900, 0.98, 1.5, { transparent: false, depthWrite: true, toneMapped: false });
    art.position.set(0, 1.12, 0.012);
    art.castShadow = false;
    side.add(art);

    // raised brass trim ring + machined hub over the printed drum
    const drumRing = torus(0.2867, 0.011, trimGold, { radialSeg: 10, tubularSeg: 72 });
    drumRing.position.set(0, 1.06, 0.03);
    side.add(drumRing);
    const drumHub = cyl(0.088, 0.098, 0.045, new THREE.MeshStandardMaterial({ color: 0x1a232d, metalness: 0.86, roughness: 0.28 }), { segments: 36 });
    drumHub.rotation.x = Math.PI / 2;
    drumHub.position.set(0, 1.06, 0.04);
    side.add(drumHub);
    const hubRing = torus(0.062, 0.007, trimGold, { radialSeg: 8, tubularSeg: 36 });
    hubRing.position.set(0, 1.06, 0.064);
    side.add(hubRing);
    const hubCap = sphere(0.026, new THREE.MeshBasicMaterial({ color: 0xffb45e, toneMapped: false }), { castShadow: false, widthSeg: 16, heightSeg: 12 });
    hubCap.position.set(0, 1.06, 0.068);
    side.add(hubCap);
    // coplanar with the service panel (no billboard → no depth seam while orbiting)
    const hubGlow = glowPlane(0xffa65c, 0.66, 0.66, 0.42, [
      [0, 'rgba(255,240,214,1)'],
      [0.32, 'rgba(255,190,124,0.55)'],
      [0.7, 'rgba(255,160,86,0.15)'],
      [1, 'rgba(255,140,70,0)'],
    ]);
    hubGlow.position.set(0, 1.06, 0.018);
    hubGlow.renderOrder = 1;
    side.add(hubGlow);

    // brass fasteners at the four corners
    for (const ax of [-0.415, 0.415]) {
      for (const ay of [0.45, 1.79]) {
        const screw = cyl(0.019, 0.019, 0.016, trimGold, { segments: 18, castShadow: false });
        screw.rotation.x = Math.PI / 2;
        screw.position.set(ax, ay, 0.026);
        side.add(screw);
        const slot = box(0.022, 0.004, 0.004, black, { castShadow: false });
        slot.position.set(ax, ay, 0.035);
        slot.rotation.z = ax * ay * 3.1;
        side.add(slot);
      }
    }
  }

  /* ---------------- cable sockets on the lower front bar ---------------- */
  // hostfs (mint) — seated below the wordmark; the plug & cable come from flows.js
  const fsPort = RBox(0.13, 0.082, 0.022, 0.013, frameEdge, { seg: 3, castShadow: false });
  fsPort.position.set(-0.32, 0.075, D / 2 + 0.004);
  g.add(fsPort);
  const fsPortRing = torus(0.03, 0.006, trimGold, { radialSeg: 8, tubularSeg: 28 });
  fsPortRing.position.set(-0.32, 0.075, D / 2 + 0.018);
  g.add(fsPortRing);
  const fsPortLed = sphere(0.008, portMat, { castShadow: false, widthSeg: 12, heightSeg: 8 });
  fsPortLed.position.set(-0.374, 0.075, D / 2 + 0.018);
  g.add(fsPortLed);

  // VLESS (violet) — slightly higher on the right, just under the wordmark edge
  const vlPort = RBox(0.105, 0.074, 0.022, 0.012, frameEdge, { seg: 3, castShadow: false });
  vlPort.position.set(0.34, 0.086, D / 2 + 0.004);
  g.add(vlPort);
  const vlPortRing = torus(0.026, 0.0055, trimGold, { radialSeg: 8, tubularSeg: 28 });
  vlPortRing.position.set(0.34, 0.086, D / 2 + 0.018);
  g.add(vlPortRing);
  const vlPortLed = sphere(0.007, new THREE.MeshBasicMaterial({ color: 0xb58cff, toneMapped: false }), { castShadow: false, widthSeg: 12, heightSeg: 8 });
  vlPortLed.position.set(0.382, 0.086, D / 2 + 0.018);
  g.add(vlPortLed);

  /* ---------------- front glass ---------------- */
  const glass = new THREE.Mesh(
    new THREE.PlaneGeometry(0.82, 1.7),
    new THREE.MeshPhysicalMaterial({
      color: 0xbfe8e8,
      transparent: true,
      opacity: 0.105,
      roughness: 0.08,
      metalness: 0.0,
      clearcoat: 1,
      clearcoatRoughness: 0.06,
      depthWrite: false,
      side: THREE.DoubleSide,
    })
  );
  glass.position.set(0, bottomY + 0.28 + 0.85, D / 2 + 0.005);
  glass.renderOrder = 6;
  g.add(glass);

  // glass glare streaks
  const glare = canvasPlane((ctx, w, h) => {
    ctx.clearRect(0, 0, w, h);
    const g1 = ctx.createLinearGradient(0, 0, w, h * 0.8);
    g1.addColorStop(0, 'rgba(255,255,255,0)');
    g1.addColorStop(0.25, 'rgba(200,240,255,0.11)');
    g1.addColorStop(0.34, 'rgba(255,255,255,0.02)');
    g1.addColorStop(0.52, 'rgba(255,220,170,0.075)');
    g1.addColorStop(0.63, 'rgba(255,255,255,0)');
    ctx.fillStyle = g1;
    ctx.fillRect(0, 0, w, h);
    const g2 = ctx.createLinearGradient(w, 0, 0, h);
    g2.addColorStop(0.6, 'rgba(255,255,255,0)');
    g2.addColorStop(0.79, 'rgba(160,235,255,0.05)');
    g2.addColorStop(0.9, 'rgba(255,255,255,0)');
    ctx.fillStyle = g2;
    ctx.fillRect(0, 0, w, h);
  }, 512, 1024, 0.82, 1.7, { transparent: true, depthWrite: false, toneMapped: false, blending: THREE.AdditiveBlending, opacity: 0.9 });
  glare.position.set(0, bottomY + 0.28 + 0.85, D / 2 + 0.011);
  glare.renderOrder = 7;
  g.add(glare);

  // glass rim accents
  for (const sx of [-1, 1]) {
    const rimLight = RBox(0.012, 1.68, 0.014, 0.005, emissive(0xffb45e, 1.25), { castShadow: false });
    rimLight.position.set(sx * 0.414, bottomY + 0.28 + 0.85, D / 2 + 0.008);
    g.add(rimLight);
  }

  /* ---------------- interior PCB backplane ---------------- */
  const pcbW = 0.83;
  const pcbH = 1.71;
  const pcbCenterY = bottomY + 0.28 + pcbH / 2;
  const pcbZ = 0.505;

  const pcCanvas = makeCanvas(768, 1536);
  drawPCB(pcCanvas.getContext('2d'), 768, 1536);
  const pcTex = canvasTexture(pcCanvas, { anisotropy: 16 });
  const pcb = new THREE.Mesh(
    new THREE.PlaneGeometry(pcbW, pcbH),
    new THREE.MeshStandardMaterial({ map: pcTex, roughness: 0.52, metalness: 0.38, color: 0xffffff })
  );
  pcb.position.set(0, pcbCenterY, pcbZ);
  g.add(pcb);

  // dark cavity walls so glass edges don't show straight through
  const cavityBack = new THREE.Mesh(new THREE.PlaneGeometry(0.86, 1.75), new THREE.MeshBasicMaterial({ color: 0x050808 }));
  cavityBack.position.set(0, pcbCenterY, 0.44);
  g.add(cavityBack);

  /* ---------------- the core chip: vmlinux.wasm ---------------- */
  const chipGroup = new THREE.Group();
  chipGroup.position.set(0, 1.375, 0.535);
  g.add(chipGroup);

  // socket base
  const socket = RBox(0.56, 0.56, 0.036, 0.035, new THREE.MeshStandardMaterial({ color: 0x0b0d11, roughness: 0.52, metalness: 0.35 }), { seg: 4 });
  socket.position.z = 0.012;
  chipGroup.add(socket);

  // gold contact pads around socket edge
  const padMat = new THREE.MeshStandardMaterial({ color: 0xd6ad68, metalness: 1, roughness: 0.24, emissive: 0x603a10, emissiveIntensity: 0.25 });
  for (let i = 0; i < 9; i++) {
    const off = -0.216 + i * 0.054;
    for (const s of [-1, 1]) {
      const p1 = RBox(0.026, 0.014, 0.012, 0.004, padMat, { castShadow: false });
      p1.position.set(off, s * 0.288, 0.026);
      chipGroup.add(p1);
      const p2 = RBox(0.014, 0.026, 0.012, 0.004, padMat, { castShadow: false });
      p2.position.set(s * 0.288, off, 0.026);
      chipGroup.add(p2);
    }
  }

  // IHS lid
  const ihs = RBox(0.4, 0.4, 0.042, 0.038, new THREE.MeshPhysicalMaterial({ color: 0x232830, metalness: 0.92, roughness: 0.27, clearcoat: 0.5, clearcoatRoughness: 0.22 }), { seg: 5 });
  ihs.position.z = 0.05;
  chipGroup.add(ihs);

  // iridescent wafer edge
  const wafer = RBox(0.34, 0.34, 0.012, 0.025, new THREE.MeshStandardMaterial({ color: 0x1a2830, metalness: 0.82, roughness: 0.24, emissive: 0x5b4b1c, emissiveIntensity: 0.25 }), { seg: 4 });
  wafer.position.z = 0.069;
  chipGroup.add(wafer);

  // laser-etched chip label
  const chipLabel = labelPlane((ctx, w, h) => {
    ctx.clearRect(0, 0, w, h);
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    // fine frame
    ctx.strokeStyle = 'rgba(234,215,174,0.34)';
    ctx.lineWidth = 2;
    roundRect(ctx, 18, 16, w - 36, h - 32, 22);
    ctx.stroke();
    // tiny top mono line
    ctx.fillStyle = 'rgba(234,215,174,0.6)';
    ctx.font = '600 24px "JetBrains Mono", monospace';
    ctx.letterSpacing = '5px';
    ctx.fillText('MAYX // LINUX  ·  CORE', w / 2, 62);
    // title
    ctx.fillStyle = '#f3e6ce';
    ctx.font = '700 78px "Space Grotesk", sans-serif';
    ctx.letterSpacing = '-2px';
    ctx.fillText('vmlinux', w / 2, 170);
    ctx.fillStyle = '#ffcf8a';
    ctx.font = '600 46px "JetBrains Mono", monospace';
    ctx.letterSpacing = '1px';
    ctx.fillText('.wasm', w / 2, 232);
    // rule
    ctx.strokeStyle = 'rgba(234,215,174,0.24)';
    ctx.beginPath();
    ctx.moveTo(100, 278);
    ctx.lineTo(w - 100, 278);
    ctx.stroke();
    ctx.fillStyle = 'rgba(234,215,174,0.8)';
    ctx.font = '500 28px "JetBrains Mono", monospace';
    ctx.letterSpacing = '3px';
    ctx.fillText('LINUX 7.1.5  /  WASM32', w / 2, 322);
    ctx.fillStyle = 'rgba(255,180,94,0.7)';
    ctx.font = '600 22px "JetBrains Mono", monospace';
    ctx.fillText('4,324,823 BYTES', w / 2, 368);
  }, 720, 500, 0.365, 0.253, { opacity: 0.98 });
  chipLabel.position.z = 0.079;
  chipGroup.add(chipLabel);

  // glow ring orbiting the core
  const haloMat = new THREE.MeshBasicMaterial({ color: 0xffb45e, toneMapped: false, transparent: true, opacity: 0.95, blending: THREE.AdditiveBlending, depthWrite: false });
  const halo = new THREE.Group();
  halo.position.z = 0.034;
  chipGroup.add(halo);
  for (let i = 0; i < 4; i++) {
    const arc = new THREE.Mesh(new THREE.TorusGeometry(0.385, 0.008, 8, 48, Math.PI * 0.38), new THREE.MeshBasicMaterial({ color: i % 2 ? 0x7cf2d8 : 0xffb45e, toneMapped: false, transparent: true, opacity: 0.9, blending: THREE.AdditiveBlending, depthWrite: false }));
    arc.rotation.z = i * (Math.PI / 2) + 0.16;
    halo.add(arc);
  }
  // Warm backlight for the core label. A fixed quad on the chip plane replaces
  // the old 0.95-unit billboard: the glow now stays behind the lettering from
  // every angle and never clips through the silicon / socket.
  const chipAura = glowPlane(0xffa654, 0.7, 0.6, 0.34, [
    [0, 'rgba(255,238,205,1)'],
    [0.34, 'rgba(255,186,110,0.55)'],
    [0.72, 'rgba(255,155,76,0.14)'],
    [1, 'rgba(255,140,60,0)'],
  ]);
  chipAura.position.set(0, 0, 0.064);
  chipAura.renderOrder = 1;
  chipGroup.add(chipAura);

  // tiny SMD components around the socket on the PCB
  const smdMat = new THREE.MeshStandardMaterial({ color: 0x1b1c1f, metalness: 0.4, roughness: 0.4 });
  const smdGold = new THREE.MeshStandardMaterial({ color: 0xc9a365, metalness: 0.9, roughness: 0.28 });
  const rnd = mulberry32(81);
  for (let i = 0; i < 24; i++) {
    const sx = (rnd() > 0.5 ? 1 : -1) * (0.305 + rnd() * 0.06);
    const sy = 1.1 + rnd() * 0.62;
    const part = RBox(0.036, 0.055 + rnd() * 0.03, 0.018, 0.006, rnd() > 0.72 ? smdGold : smdMat, { castShadow: false });
    part.position.set(sx, sy, pcbZ + 0.02);
    g.add(part);
  }

  /* ---------------- small OLED status strip ---------------- */
  const oledW = 0.46;
  const oledH = 0.1;
  const oledBg = RBox(oledW + 0.035, oledH + 0.03, 0.022, 0.022, new THREE.MeshStandardMaterial({ color: 0x07090c, metalness: 0.5, roughness: 0.3 }), { seg: 3, castShadow: false });
  oledBg.position.set(0, 1.895, pcbZ + 0.04);
  g.add(oledBg);
  const oledCanvas = makeCanvas(768, 168);
  const oledCtx = oledCanvas.getContext('2d');
  const oledTex = canvasTexture(oledCanvas, { anisotropy: 8 });
  const oled = new THREE.Mesh(new THREE.PlaneGeometry(oledW, oledH), new THREE.MeshBasicMaterial({ map: oledTex, toneMapped: false }));
  oled.position.set(0, 1.895, pcbZ + 0.052);
  g.add(oled);
  drawOled(oledCtx, 0);
  let lastOledFrame = 0;

  /* ---------------- virtio bus + modules ---------------- */
  const busY = 1.0;
  const amberBar = emissive(0xffb45e, 1.9);
  const tealBar = emissive(0x60f0d6, 1.5);
  const busMat = new THREE.MeshBasicMaterial({ color: 0xffc377, toneMapped: false, transparent: true, opacity: 0.9, blending: THREE.AdditiveBlending, depthWrite: false });
  // vertical trace from core to bus
  const stem = RBox(0.02, 0.095, 0.012, 0.005, busMat, { castShadow: false });
  stem.position.set(0, 1.0 + 0.048, pcbZ + 0.022);
  g.add(stem);
  // main bus line
  const bus = RBox(0.62, 0.016, 0.014, 0.006, busMat, { castShadow: false });
  bus.position.set(0, busY, pcbZ + 0.024);
  g.add(bus);
  // rail end caps
  for (const sx of [-1, 1]) {
    const cap = sphere(0.02, busMat, { castShadow: false });
    cap.position.set(sx * 0.31, busY, pcbZ + 0.026);
    g.add(cap);
  }

  const modules = [
    { key: 'console', label: 'CONSOLE', sub: 'hvc0', color: 0x78f4d2, x: -0.292, icon: '>_' },
    { key: 'net', label: 'NET', sub: 'eth0', color: 0x7bd4ff, x: -0.098, icon: '⇄' },
    { key: 'fs', label: 'FS', sub: 'hostfs', color: 0x9ce67d, x: 0.098, icon: '▤' },
    { key: 'entropy', label: 'ENTROPY', sub: 'rng', color: 0xffc777, x: 0.292, icon: '✦' },
  ];
  const modY = 0.73;
  const modZ = pcbZ + 0.044;
  const ledMats = [];
  const dropMats = [];
  for (const m of modules) {
    // drop line from bus to module
    const drop = RBox(0.011, 0.175, 0.01, 0.004, new THREE.MeshBasicMaterial({ color: m.color, toneMapped: false, transparent: true, opacity: 0.88, blending: THREE.AdditiveBlending, depthWrite: false }), { castShadow: false });
    drop.position.set(m.x, 0.915, pcbZ + 0.026);
    g.add(drop);
    dropMats.push(drop.material);

    const body = RBox(0.162, 0.16, 0.05, 0.022, new THREE.MeshPhysicalMaterial({ color: 0x10161b, metalness: 0.55, roughness: 0.34, clearcoat: 0.3 }), { seg: 4 });
    body.position.set(m.x, modY, modZ);
    g.add(body);

    // inner glow plate + icon
    const capCanvas = makeCanvas(200, 200);
    drawModuleCap(capCanvas.getContext('2d'), m);
    const cap = new THREE.Mesh(new THREE.PlaneGeometry(0.132, 0.132), new THREE.MeshBasicMaterial({ map: canvasTexture(capCanvas), transparent: true, toneMapped: false }));
    cap.position.set(m.x, modY, modZ + 0.027);
    cap.renderOrder = 4;
    g.add(cap);

    // LED
    const ledMat = new THREE.MeshBasicMaterial({ color: m.color, toneMapped: false });
    const led = sphere(0.011, ledMat, { castShadow: false });
    led.position.set(m.x, modY + 0.062, modZ + 0.029);
    g.add(led);
    const glow = glowPlane(m.color, 0.165, 0.165, 0.72);
    glow.position.set(m.x, modY + 0.062, modZ + 0.04);
    g.add(glow);
    ledMats.push({ mat: ledMat, glow, color: new THREE.Color(m.color), phase: Math.random() * 6 });

    // label plane beneath module
    const label = labelPlane((ctx, w, h) => {
      ctx.clearRect(0, 0, w, h);
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillStyle = '#ecdcc1';
      ctx.font = '700 27px "Space Grotesk", sans-serif';
      ctx.letterSpacing = '3px';
      ctx.fillText(m.label, w / 2, 34);
      ctx.fillStyle = 'rgba(236,220,193,0.46)';
      ctx.font = '500 19px "JetBrains Mono", monospace';
      ctx.letterSpacing = '1px';
      ctx.fillStyle = 'rgba(236,220,193,0.46)';
      ctx.font = '500 17px "JetBrains Mono", monospace';
      ctx.letterSpacing = '0px';
      ctx.fillText('virtio-' + (m.key === 'fs' ? 'fs' : m.key === 'console' ? 'console' : m.key === 'net' ? 'net' : 'entropy'), w / 2, 65);
    }, 256, 84, 0.178, 0.058, { opacity: 0.94 });
    label.position.set(m.x, 0.563, pcbZ + 0.035);
    g.add(label);
    m.led = led;
  }

  // little cable loom from modules to a power distribution bar at the bottom
  const loomGroup = new THREE.Group();
  g.add(loomGroup);
  const bar = RBox(0.68, 0.032, 0.035, 0.012, new THREE.MeshStandardMaterial({ color: 0x0d1418, metalness: 0.5, roughness: 0.38 }), { seg: 3 });
  bar.position.set(0, 0.36, pcbZ + 0.035);
  g.add(bar);
  modules.forEach((m, i) => {
    const pts = [
      [m.x, modY - 0.08, pcbZ + 0.06],
      [m.x, modY - 0.15, pcbZ + 0.075],
      [m.x * 0.8 + (i - 1.5) * 0.02, 0.46, pcbZ + 0.075],
      [m.x * 0.62, 0.365, pcbZ + 0.06],
    ];
    const wire = tube(pts, 0.0085, new THREE.MeshStandardMaterial({ color: m.color, roughness: 0.42, metalness: 0.25, emissive: m.color, emissiveIntensity: 0.55 }), { segments: 28, radialSegments: 7, castShadow: false });
    loomGroup.add(wire);
  });

  // silkscreen details at very top / sides of PCB
  const silkTop = labelPlane((ctx, w, h) => {
    ctx.clearRect(0, 0, w, h);
    ctx.fillStyle = 'rgba(230,217,193,0.66)';
    ctx.font = '600 24px "JetBrains Mono", monospace';
    ctx.letterSpacing = '4px';
    ctx.textAlign = 'left';
    ctx.fillText('MAYX // LINUX', 6, h * 0.5);
    ctx.textAlign = 'right';
    ctx.fillStyle = 'rgba(255,190,110,0.75)';
    ctx.fillText('RIG-01 · REV 08.26', w - 6, h * 0.5);
  }, 768, 48, 0.72, 0.045, { opacity: 0.9 });
  silkTop.position.set(0, 2.008, pcbZ + 0.035);
  g.add(silkTop);

  // power rail tiny indicator LEDs at bottom corners
  for (const sx of [-1, 1]) {
    const node = sphere(0.009, new THREE.MeshBasicMaterial({ color: sx < 0 ? 0x7cf4d2 : 0xffc777, toneMapped: false }), { castShadow: false });
    node.position.set(sx * 0.3, 0.36, pcbZ + 0.056);
    g.add(node);
  }

  /* ---------------- exterior top exhaust fan ---------------- */
  const fan = new THREE.Group();
  fan.position.set(0, topY + 0.022, 0.14);
  g.add(fan);
  const fanRingMat = new THREE.MeshStandardMaterial({ color: 0x111418, metalness: 0.75, roughness: 0.35 });
  const fanRing = torus(0.225, 0.02, fanRingMat, { radialSeg: 12, tubularSeg: 48 });
  fanRing.rotation.x = Math.PI / 2;
  fan.add(fanRing);
  const fanGlowRing = torus(0.197, 0.007, new THREE.MeshBasicMaterial({ color: 0xffb45e, toneMapped: false }), { radialSeg: 8, tubularSeg: 48 });
  fanGlowRing.rotation.x = Math.PI / 2;
  fanGlowRing.position.y = -0.005;
  fan.add(fanGlowRing);
  const blades = new THREE.Group();
  fan.add(blades);
  const bladeMat = new THREE.MeshStandardMaterial({ color: 0x2f3740, metalness: 0.55, roughness: 0.35, side: THREE.DoubleSide });
  for (let i = 0; i < 7; i++) {
    const pivot = new THREE.Group();
    pivot.rotation.y = (i / 7) * Math.PI * 2;
    const blade = new RBox(0.155, 0.012, 0.06, 0.018, bladeMat, { seg: 2 });
    blade.position.set(0.1, 0.022, 0);
    blade.rotation.y = 0.55;
    blade.rotation.z = 0.16;
    blade.castShadow = false;
    pivot.add(blade);
    blades.add(pivot);
  }
  const hub = cyl(0.06, 0.066, 0.036, fanRingMat, { segments: 24 });
  hub.position.y = 0.028;
  blades.add(hub);
  const hubCap = cyl(0.038, 0.038, 0.012, trimGold, { segments: 24 });
  hubCap.position.y = 0.05;
  blades.add(hubCap);
  // warm underglow beneath fan blades
  const fanPool = lightPool(0xffa85c, 0.68, 0.68, 0.5);
  fanPool.position.set(0, topY + 0.024, 0.14);
  fanPool.rotation.x = -Math.PI / 2; // lightPool already rotated; reset handled below
  g.add(fanPool);
  fanPool.rotation.x = -Math.PI / 2;

  /* ---------------- front bottom wordmark + controls ---------------- */
  const nameplate = labelPlane((ctx, w, h) => {
    ctx.clearRect(0, 0, w, h);
    ctx.textBaseline = 'middle';
    ctx.fillStyle = '#eadcc3';
    ctx.font = '700 38px "Space Grotesk", sans-serif';
    ctx.letterSpacing = '5px';
    ctx.fillText('MAYX // LINUX', 10, 38);
    ctx.fillStyle = 'rgba(234,220,195,0.48)';
    ctx.font = '500 18px "JetBrains Mono", monospace';
    ctx.letterSpacing = '3px';
    ctx.fillText('ATLAS RIG 01  ·  WASM-32  ·  VIRTIO INSIDE', 12, 76);
  }, 800, 112, 0.8, 0.112, { opacity: 0.96 });
  nameplate.position.set(-0.06, bottomY + 0.14, D / 2 + 0.002);
  g.add(nameplate);

  // power button
  const pwrRing = torus(0.036, 0.007, trimGold, { radialSeg: 10, tubularSeg: 28 });
  pwrRing.position.set(0.43, bottomY + 0.145, D / 2 + 0.008);
  g.add(pwrRing);
  const pwrDot = sphere(0.018, new THREE.MeshBasicMaterial({ color: 0xffb45e, toneMapped: false }), { castShadow: false });
  pwrDot.position.set(0.43, bottomY + 0.145, D / 2 + 0.012);
  g.add(pwrDot);
  const pwrGlow = glowPlane(0xffa95a, 0.32, 0.32, 0.65);
  pwrGlow.position.set(0.43, bottomY + 0.145, D / 2 + 0.03);
  g.add(pwrGlow);

  /* ---------------- amber light spilling on desk ---------------- */
  const spill = lightPool(0xff9e5c, 2.5, 1.5, 0.075);
  spill.position.set(0.02, 0.012, 1.08);
  g.add(spill);
  const innerLight = new THREE.PointLight(0xffa35b, 1.5, 2.4, 2);
  innerLight.position.set(0, 1.32, 0.72);
  g.add(innerLight);

  let pulse = 0;

  return {
    group: g,
    anchor: new THREE.Vector3(-0.58, 2.36, 0.35),
    update(time, dt) {
      // spin the exhaust fan
      blades.rotation.y += dt * 2.1;
      // slow orbit of the chip halo arcs
      halo.rotation.z += dt * 0.16;
      // breathing glow + LED twinkles
      const b = 0.82 + 0.18 * Math.sin(time * 1.4);
      halo.children.forEach((arc, i) => {
        arc.material.opacity = (i % 2 ? 0.55 : 0.8) + 0.2 * Math.sin(time * 1.3 + i * 1.7);
      });
      busMat.opacity = 0.72 + 0.26 * Math.sin(time * 2.2);
      dropMats.forEach((m, i) => (m.opacity = 0.62 + 0.32 * Math.sin(time * 2.6 - i * 0.8)));
      for (const l of ledMats) {
        const v = 0.72 + 0.28 * Math.sin(time * 2.4 + l.phase);
        l.mat.color.copy(l.color).multiplyScalar(0.65 + 0.55 * v);
        l.glow.material.opacity = 0.36 + 0.44 * v;
      }
      innerLight.intensity = 1.4 + 0.25 * Math.sin(time * 1.6);
      pwrGlow.material.opacity = 0.48 + 0.2 * Math.sin(time * 1.8);
      fanGlowRing.material.color.setHSL(0.075, 0.95, 0.55 + 0.08 * Math.sin(time * 1.4));
      // update OLED occasionally (blinking "live" dot)
      if (time - lastOledFrame > 0.25) {
        lastOledFrame = time;
        drawOled(oledCtx, time);
        oledTex.needsUpdate = true;
      }
    },
  };
}

/* ================================================================== */
/*  Canvas painting helpers                                           */
/* ================================================================== */

function drawPCB(ctx, W, H) {
  const rnd = mulberry32(202608);
  // base solder-mask
  const bg = ctx.createLinearGradient(0, 0, W, H);
  bg.addColorStop(0, '#071a17');
  bg.addColorStop(0.5, '#081612');
  bg.addColorStop(1, '#050d0c');
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, W, H);

  // soft copper pour clouds
  for (let i = 0; i < 12; i++) {
    const x = rnd() * W;
    const y = rnd() * H;
    const r = 70 + rnd() * 190;
    const rg = ctx.createRadialGradient(x, y, 0, x, y, r);
    rg.addColorStop(0, `rgba(28, 112, 96, ${0.08 + rnd() * 0.1})`);
    rg.addColorStop(1, 'rgba(20,70,65,0)');
    ctx.fillStyle = rg;
    ctx.fillRect(x - r, y - r, r * 2, r * 2);
  }

  // ground-plane hatch
  ctx.fillStyle = 'rgba(180, 230, 200, 0.035)';
  for (let y = 0; y < H; y += 7) ctx.fillRect(0, y, W, 1);

  // routed traces — 45° bends, gold/teal ink
  const traceCols = ['rgba(196, 164, 100, 0.32)', 'rgba(96, 196, 172, 0.26)', 'rgba(196, 164, 100, 0.18)', 'rgba(96, 196, 172, 0.16)'];
  for (let i = 0; i < 74; i++) {
    const startX = 30 + Math.floor(rnd() * 12) * 58 + rnd() * 20;
    const startY = 20 + rnd() * (H - 40);
    const horizontalFirst = rnd() > 0.5;
    const lenA = 30 + rnd() * 170;
    const lenB = 24 + rnd() * 130;
    const dir = rnd() > 0.5 ? 1 : -1;
    ctx.strokeStyle = traceCols[Math.floor(rnd() * traceCols.length)];
    ctx.lineWidth = rnd() > 0.86 ? 4.5 : rnd() > 0.6 ? 2.5 : 1.4;
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    ctx.beginPath();
    ctx.moveTo(startX, startY);
    if (horizontalFirst) {
      ctx.lineTo(startX + dir * lenA, startY);
      ctx.lineTo(startX + dir * (lenA + lenB), startY + (rnd() > 0.5 ? 1 : -1) * lenB);
    } else {
      ctx.lineTo(startX, startY + dir * lenA);
      ctx.lineTo(startX + (rnd() > 0.5 ? 1 : -1) * lenB, startY + dir * (lenA + lenB));
    }
    ctx.stroke();
  }

  // vias / pads
  for (let i = 0; i < 130; i++) {
    const x = 24 + rnd() * (W - 48);
    const y = 24 + rnd() * (H - 48);
    const r = 3 + rnd() * 4;
    ctx.fillStyle = 'rgba(214, 178, 111, 0.55)';
    ctx.beginPath();
    ctx.arc(x, y, r, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#071310';
    ctx.beginPath();
    ctx.arc(x, y, r * 0.45, 0, Math.PI * 2);
    ctx.fill();
  }

  // silkscreen border
  ctx.strokeStyle = 'rgba(225, 214, 184, 0.3)';
  ctx.lineWidth = 2;
  roundRect(ctx, 18, 18, W - 36, H - 36, 18);
  ctx.stroke();

  // tiny corner fiducials
  for (const [x, y] of [[48, 48], [W - 48, 48], [48, H - 48], [W - 48, H - 48]]) {
    ctx.strokeStyle = 'rgba(224, 212, 180, 0.35)';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.arc(x, y, 13, 0, Math.PI * 2);
    ctx.moveTo(x - 20, y);
    ctx.lineTo(x + 20, y);
    ctx.moveTo(x, y - 20);
    ctx.lineTo(x, y + 20);
    ctx.stroke();
  }

  // faint big PCB label bottom
  ctx.save();
  ctx.fillStyle = 'rgba(220, 208, 175, 0.07)';
  ctx.font = '700 122px "Space Grotesk", sans-serif';
  ctx.letterSpacing = '-4px';
  ctx.fillText('WASM', 36, H - 58);
  ctx.restore();

  // little decorative serpentine/meander trace in a corner
  ctx.strokeStyle = 'rgba(220, 180, 108, 0.28)';
  ctx.lineWidth = 3.4;
  ctx.beginPath();
  let ax = W - 148;
  let ay = H - 128;
  ctx.moveTo(ax, ay);
  for (let k = 0; k < 5; k++) {
    ctx.lineTo(ax + 16, ay - 15);
    ctx.lineTo(ax + 28, ay - 2);
    ctx.lineTo(ax + 16, ay + 12);
    ax += 16;
    ay += 4;
  }
  ctx.stroke();
}

function drawModuleCap(ctx, m) {
  const W = 200;
  const H = 200;
  ctx.clearRect(0, 0, W, H);
  // dark glass inset
  ctx.fillStyle = 'rgba(6, 11, 14, 0.96)';
  roundRect(ctx, 6, 6, W - 12, H - 12, 22);
  ctx.fill();
  ctx.strokeStyle = 'rgba(255,255,255,0.08)';
  ctx.lineWidth = 2;
  ctx.stroke();
  const c = '#' + new THREE.Color(m.color).getHexString();
  // glow tint
  const rg = ctx.createRadialGradient(W / 2, H * 0.46, 4, W / 2, H * 0.46, 80);
  rg.addColorStop(0, c + '44');
  rg.addColorStop(1, c + '00');
  ctx.fillStyle = rg;
  ctx.fillRect(0, 0, W, H);
  // icon
  ctx.fillStyle = c;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  if (m.icon === '>_') {
    ctx.font = '700 74px "JetBrains Mono", monospace';
    ctx.fillText('>_', W / 2, H * 0.46);
  } else if (m.icon === '▤') {
    ctx.font = '700 76px "Space Grotesk", sans-serif';
    ctx.fillText(m.icon, W / 2, H * 0.46);
  } else {
    ctx.font = '700 80px "Space Grotesk", sans-serif';
    ctx.fillText(m.icon, W / 2, H * 0.45);
  }
  // tiny bottom label inside tile
  ctx.fillStyle = 'rgba(240, 230, 214, 0.8)';
  ctx.font = '600 19px "JetBrains Mono", monospace';
  ctx.letterSpacing = '2px';
  ctx.fillText(m.key.toUpperCase(), W / 2, H - 25);
}

function drawOled(ctx, time) {
  const W = 768;
  const H = 168;
  ctx.fillStyle = '#061211';
  ctx.fillRect(0, 0, W, H);
  // faint scanlines
  ctx.fillStyle = 'rgba(0,0,0,0.2)';
  for (let y = 0; y < H; y += 5) ctx.fillRect(0, y, W, 2);
  ctx.textBaseline = 'middle';
  // live dot
  const on = Math.floor(time * 1.6) % 2 === 0;
  ctx.fillStyle = on ? '#87f6d5' : 'rgba(135,246,213,0.28)';
  ctx.beginPath();
  ctx.arc(52, 62, 12, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = '#f4eedf';
  ctx.font = '700 58px "Space Grotesk", sans-serif';
  ctx.letterSpacing = '4px';
  ctx.textAlign = 'left';
  ctx.fillText('CORE ONLINE', 82, 64);
  ctx.fillStyle = 'rgba(255,199,119,0.92)';
  ctx.font = '500 31px "JetBrains Mono", monospace';
  ctx.letterSpacing = '2px';
  ctx.fillText('vmlinux.wasm  ·  wasm  ·  virtio × 4', 50, 125);
  // right ticks
  ctx.fillStyle = 'rgba(135,246,213,0.55)';
  for (let i = 0; i < 7; i++) ctx.fillRect(W - 60 - i * 18, 82, 9, 40);
}
