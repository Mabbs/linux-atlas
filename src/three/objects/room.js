import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';
import {
  RBox, box, cyl, sphere, torus, group, makeCanvas, canvasTexture, textCanvas, roundRect,
  labelPlane, canvasPlane, addGlow, lightPool, mulberry32, cylinderBetween, tube, glowTexture,
} from '../utils.js';
import { makeWoodTexture, makeMousepadTexture } from '../paint.js';

/* ------------------------------------------------------------------ */
/*  Desk, floor, halo, mousepad, keyboard, mouse + small tactile props */
/* ------------------------------------------------------------------ */

export const DESK = {
  topY: 0,
  width: 9.3,
  depth: 4.2,
  xMin: -4.65,
  xMax: 4.65,
  zMin: -2.1,
  zMax: 2.1,
};

const M = {
  steel: new THREE.MeshStandardMaterial({ color: 0x171b22, metalness: 0.82, roughness: 0.34 }),
  steelDark: new THREE.MeshStandardMaterial({ color: 0x0b0e13, metalness: 0.7, roughness: 0.42 }),
  brass: new THREE.MeshStandardMaterial({ color: 0xcaa15e, metalness: 0.9, roughness: 0.3 }),
  rubber: new THREE.MeshStandardMaterial({ color: 0x0a0b0d, roughness: 0.9, metalness: 0.05 }),
};

export function buildRoom(scene, env) {
  const root = new THREE.Group();
  root.name = 'room';
  scene.add(root);

  /* ---------------- dark stage + soft colour pools ---------------- */
  // No hard horizon: the desk floats in a deep-ink void, grounded only by
  // additive light pools that fade to nothing at their edges.
  const floorAura = lightPool(0x5b58ff, 22, 12, 0.075);
  floorAura.position.set(0.1, -0.975, -0.4);
  root.add(floorAura);
  const floorWarm = lightPool(0xff9a5a, 10, 6.5, 0.065);
  floorWarm.position.set(-2.4, -0.972, 0.3);
  root.add(floorWarm);
  const floorCool = lightPool(0x3cd1e8, 9.5, 6.0, 0.05);
  floorCool.position.set(2.3, -0.971, 0.35);
  root.add(floorCool);

  /* ---------------- eclipse halo backdrop ---------------- */
  const haloMat = new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    uniforms: {
      uTime: { value: 0 },
      uAspect: { value: 16 / 9 },
      c1: { value: new THREE.Color('#ff8a3d') },
      c2: { value: new THREE.Color('#ff4f83') },
      c3: { value: new THREE.Color('#8f7bff') },
      c4: { value: new THREE.Color('#39cfff') },
    },
    vertexShader: `
      varying vec2 vUv;
      void main() {
        vUv = uv;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }
    `,
    fragmentShader: `
      precision highp float;
      varying vec2 vUv;
      uniform float uTime;
      uniform float uAspect;
      uniform vec3 c1, c2, c3, c4;

      float hash(vec2 p){ return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
      float noise(vec2 p){
        vec2 i = floor(p), f = fract(p);
        f = f*f*(3.0-2.0*f);
        return mix(mix(hash(i), hash(i+vec2(1,0)), f.x), mix(hash(i+vec2(0,1)), hash(i+vec2(1,1)), f.x), f.y);
      }

      void main() {
        vec2 p = (vUv - 0.5) * vec2(uAspect, 1.0);
        // ring is centred behind the monitor
        float r = length(p);
        float ang = atan(p.y, p.x);

        // angular sunrise gradient
        vec3 col = mix(c1, c2, smoothstep(-2.45, -0.65, ang));
        col = mix(col, c3, smoothstep(-0.45, 1.15, ang));
        col = mix(col, c4, smoothstep(1.25, 2.55, ang));

        float R = 0.233;
        float d = r - R;

        // main luminous rim with soft halo
        float core = exp(-pow(d / 0.0048, 2.0));
        float edge = smoothstep(0.012, 0.0, abs(d)) * 0.42;
        float outerGlow = exp(-abs(d) * 31.0) * 0.62;
        float innerGlow = smoothstep(-0.07, 0.0, d) * exp(-abs(d) * 18.0) * 0.28;

        // slow breathing shimmer
        float breathe = 0.88 + 0.12 * sin(uTime * 0.45 + ang * 2.0);
        vec3 outCol = col * (core * 1.45 + edge * 0.55 + outerGlow * 0.42 + innerGlow * 0.38) * breathe;

        // faint concentric technical orbit lines
        float orbitR = R + 0.058;
        float orbit = smoothstep(0.0018, 0.0, abs(r - orbitR));
        float dash = step(0.35, fract((ang + 3.14159) / 6.28318 * 96.0 + uTime * 0.004));
        outCol += mix(c3, c4, 0.5) * orbit * dash * 0.15;

        float orbit2R = R + 0.092;
        float orbit2 = smoothstep(0.001, 0.0, abs(r - orbit2R));
        outCol += vec3(0.72, 0.8, 1.0) * orbit2 * 0.07 * step(0.82, fract((ang + 3.14159) / 6.28318 * 360.0));

        // tiny drifting stars inside the halo field
        vec2 sp = p * 46.0;
        vec2 cell = floor(sp);
        float star = hash(cell);
        vec2 sf = fract(sp) - 0.5;
        float twinkle = 0.55 + 0.45 * sin(uTime * (0.5 + star * 1.5) + star * 40.0);
        float s = smoothstep(0.085, 0.0, length(sf)) * smoothstep(0.985, 1.0, star) * twinkle;
        outCol += vec3(0.75, 0.86, 1.0) * s * 0.44 * smoothstep(0.46, 0.26, r);

        // darken the centre so the foreground reads clearly
        float vign = smoothstep(0.62, 0.24, r);
        outCol *= 0.22 + 0.78 * (1.0 - vign * 0.86);

        gl_FragColor = vec4(outCol, 1.0);
      }
    `,
  });
  const halo = new THREE.Mesh(new THREE.PlaneGeometry(16, 9), haloMat);
  halo.position.set(0.3, 1.32, -3.6);
  root.add(halo);

  /* ---------------- desk ---------------- */
  const wood = makeWoodTexture();
  const deskMat = new THREE.MeshPhysicalMaterial({
    map: wood.map,
    roughnessMap: wood.rough,
    color: 0xffffff,
    roughness: 0.56,
    metalness: 0.0,
    clearcoat: 0.12,
    clearcoatRoughness: 0.55,
    envMapIntensity: 0.45,
  });
  const desktop = RBox(DESK.width, 0.18, DESK.depth, 0.075, deskMat, { seg: 5 });
  desktop.position.set(0, -0.09, 0);
  desktop.receiveShadow = true;
  root.add(desktop);

  // chamfered dark underside lip
  const lip = RBox(DESK.width - 0.16, 0.07, DESK.depth - 0.14, 0.035, M.steelDark, { seg: 3, castShadow: false });
  lip.position.set(0, -0.2, 0);
  root.add(lip);

  // trestle legs
  for (const sx of [-1, 1]) {
    for (const sz of [-1, 1]) {
      const leg = RBox(0.13, 0.76, 0.5, 0.03, M.steel);
      leg.position.set(sx * 3.75, -0.59, sz * 1.32);
      root.add(leg);
      const foot = RBox(0.26, 0.035, 0.64, 0.016, M.steelDark);
      foot.position.set(sx * 3.75, -0.958, sz * 1.32);
      root.add(foot);
      const bolt = cyl(0.032, 0.032, 0.14, M.brass, { segments: 12 });
      bolt.rotation.z = Math.PI / 2;
      bolt.position.set(sx * 3.75, -0.46, sz * 1.32);
      root.add(bolt);
    }
    const beam = RBox(0.08, 0.1, 2.9, 0.02, M.steel);
    beam.position.set(sx * 3.75, -0.57, 0);
    root.add(beam);
  }
  const backBeam = RBox(7.5, 0.09, 0.09, 0.02, M.steel);
  backBeam.position.set(0, -0.55, -1.32);
  root.add(backBeam);

  // brass maker's plaque on the front edge
  const plaque = RBox(0.56, 0.1, 0.014, 0.01, M.brass);
  plaque.position.set(3.88, -0.095, 2.102);
  plaque.castShadow = false;
  root.add(plaque);
  const plaqueLabel = labelPlane((ctx, w, h) => {
    ctx.clearRect(0, 0, w, h);
    ctx.fillStyle = 'rgba(30,19,10,0.9)';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.font = '700 26px "Space Grotesk", sans-serif';
    ctx.letterSpacing = '3px';
    ctx.fillText('MAYX//LINUX  ·  DESK-01', w / 2, h / 2 + 1);
  }, 512, 96, 0.53, 0.095, { opacity: 0.92 });
  plaqueLabel.position.set(3.88, -0.095, 2.11);
  root.add(plaqueLabel);

  /* ---------------- mousepad ---------------- */
  const padMat = new THREE.MeshStandardMaterial({
    map: makeMousepadTexture(),
    roughness: 0.87,
    metalness: 0.03,
    color: 0xffffff,
  });
  const pad = RBox(3.5, 0.02, 1.43, 0.01, padMat, { seg: 3 });
  pad.position.set(0.3, 0.011, 1.085);
  pad.receiveShadow = true;
  pad.castShadow = false;
  root.add(pad);

  /* ---------------- keyboard ---------------- */
  const keyboard = buildKeyboard();
  keyboard.position.set(0.23, 0.022, 0.99);
  keyboard.rotation.y = 0.028;
  root.add(keyboard);
  env.objects.keyboard = keyboard;

  /* ---------------- mouse ---------------- */
  const mouse = buildMouse();
  mouse.position.set(1.67, 0.026, 0.99);
  mouse.rotation.y = -0.22;
  root.add(mouse);

  /* ---------------- potted plant (ambient life) ---------------- */
  const plant = buildPlant();
  plant.position.set(-1.58, 0, -1.52);
  root.add(plant);

  /* ---------------- sticky notes ---------------- */
  const notes = [
    { pos: [-1.71, 0.012, 1.39], rot: 0.27, bg: '#f6c76a', ink: '#2b2018', l1: 'show 1', l2: '↗ 看文章', mono: true },
    { pos: [-1.98, 0.006, 1.2], rot: -0.12, bg: '#86e3c4', ink: '#10251f', l1: 'open 5', l2: '↗ 浏览器', mono: true },
    { pos: [-1.45, 0.008, 1.22], rot: 0.1, bg: '#ff9b7a', ink: '#2d1510', l1: 'mdhl', l2: 'ANSI 高亮', mono: true },
  ];
  notes.forEach((n, i) => {
    const note = labelPlane((ctx, w, h) => {
      ctx.fillStyle = n.bg;
      ctx.fillRect(0, 0, w, h);
      // faint paper shade + soft top highlight
      const g = ctx.createLinearGradient(0, 0, 0, h);
      g.addColorStop(0, 'rgba(255,255,255,0.24)');
      g.addColorStop(0.3, 'rgba(255,255,255,0)');
      g.addColorStop(1, 'rgba(0,0,0,0.12)');
      ctx.fillStyle = g;
      ctx.fillRect(0, 0, w, h);
      ctx.fillStyle = n.ink;
      ctx.textAlign = 'center';
      ctx.font = '600 58px "JetBrains Mono", monospace';
      ctx.fillText(n.l1, w / 2, h * 0.45);
      ctx.font = '500 32px "PingFang SC", "Hiragino Sans GB", sans-serif';
      ctx.fillStyle = 'rgba(0,0,0,0.62)';
      ctx.fillText(n.l2, w / 2, h * 0.72);
    }, 384, 384, 0.255, 0.255, { opacity: 1 });
    note.rotation.x = -Math.PI / 2;
    note.rotation.z = n.rot;
    note.position.set(...n.pos);
    note.receiveShadow = true;
    root.add(note);
    // slight paper thickness shadow
    const shade = lightPool(0x000000, 0.38, 0.38, 0.3);
    shade.material.blending = THREE.NormalBlending;
    shade.material.color.set(0x000000);
    shade.position.set(n.pos[0] + 0.03, 0.004 + i * 0.002, n.pos[2] + 0.035);
    root.add(shade);
  });

  return {
    root,
    halo,
    haloMat,
    update(time) {
      haloMat.uniforms.uTime.value = time;
    },
  };
}

/* ================================================================== */
/*  Mechanical keyboard                                                */
/* ================================================================== */
function buildKeyboard() {
  const g = new THREE.Group();
  g.name = 'keyboard';

  const chassisMat = new THREE.MeshStandardMaterial({ color: 0x1a1f27, metalness: 0.62, roughness: 0.34 });
  const plateMat = new THREE.MeshStandardMaterial({ color: 0x0b0e13, metalness: 0.4, roughness: 0.55 });

  const chassis = RBox(2.38, 0.078, 0.87, 0.04, chassisMat, { seg: 4 });
  chassis.position.set(0, 0.039, 0);
  g.add(chassis);

  const plate = RBox(2.24, 0.018, 0.77, 0.012, plateMat, { seg: 2, castShadow: false });
  plate.position.set(0, 0.079, 0);
  g.add(plate);

  // front light-bar (mint → honey → coral) under the keycaps
  const bar = canvasPlane((ctx, w, h) => {
    const grad = ctx.createLinearGradient(0, 0, w, 0);
    grad.addColorStop(0, '#52f4cc');
    grad.addColorStop(0.45, '#ffd27a');
    grad.addColorStop(0.8, '#ff8b67');
    grad.addColorStop(1, '#b597ff');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, w, h);
    ctx.globalCompositeOperation = 'destination-in';
    const mask = ctx.createLinearGradient(0, 0, 0, h);
    mask.addColorStop(0, 'rgba(0,0,0,0.25)');
    mask.addColorStop(0.55, 'rgba(0,0,0,1)');
    mask.addColorStop(1, 'rgba(0,0,0,0.4)');
    ctx.fillStyle = mask;
    ctx.fillRect(0, 0, w, h);
  }, 512, 24, 2.26, 0.032, { transparent: true, toneMapped: false, depthWrite: false, blending: THREE.AdditiveBlending });
  bar.position.set(0, 0.026, 0.438);
  g.add(bar);

  // side accents
  const accentMat = new THREE.MeshStandardMaterial({ color: 0x1c222b, emissive: 0x5eead0, emissiveIntensity: 0.4, roughness: 0.4, metalness: 0.6 });
  for (const sx of [-1, 1]) {
    const strip = RBox(0.014, 0.018, 0.68, 0.007, accentMat, { castShadow: false });
    strip.position.set(sx * 1.196, 0.045, 0);
    g.add(strip);
  }

  // underglow spill on the desk mat
  const glow1 = lightPool(0x58f0d2, 2.8, 1.2, 0.16);
  glow1.position.set(-0.2, 0.04, 0.65);
  g.add(glow1);
  const glow2 = lightPool(0xff8f6a, 2.0, 0.9, 0.12);
  glow2.position.set(0.9, 0.04, 0.35);
  g.add(glow2);

  // key legend helpers
  const ink = '#182128';
  const creamInk = '#f7eedb';
  const keyMatCache = new Map();
  const keyMat = (hex, rough = 0.5) => {
    const k = hex + rough;
    if (!keyMatCache.has(k)) {
      keyMatCache.set(k, new THREE.MeshStandardMaterial({ color: hex, roughness: rough, metalness: 0.04 }));
    }
    return keyMatCache.get(k);
  };
  const CREAM = 0xeee2cb;
  const SAND = 0xdccdb2;
  const CHARCOAL = 0x2b333e;
  const CORAL = 0xf47b5e;
  const MINT = 0x74d9bb;
  const HONEY = 0xe9ae5d;

  const U = 0.146;
  const rows = [
    [
      ['esc', 1, 'coral'], ['1', 1, 'cream'], ['2', 1, 'cream'], ['3', 1, 'cream'], ['4', 1, 'cream'], ['5', 1, 'cream'],
      ['6', 1, 'cream'], ['7', 1, 'cream'], ['8', 1, 'cream'], ['9', 1, 'cream'], ['0', 1, 'cream'], ['-', 1, 'cream'],
      ['=', 1, 'cream'], ['back', 2, 'mod'],
    ],
    [
      ['tab', 1.5, 'mod'], ['q', 1, 'cream'], ['w', 1, 'cream'], ['e', 1, 'cream'], ['r', 1, 'cream'], ['t', 1, 'cream'],
      ['y', 1, 'cream'], ['u', 1, 'cream'], ['i', 1, 'cream'], ['o', 1, 'cream'], ['p', 1, 'cream'], ['[', 1, 'sand'],
      [']', 1, 'sand'], ['\\', 1.5, 'mod'],
    ],
    [
      ['caps', 1.75, 'mod'], ['a', 1, 'cream'], ['s', 1, 'cream'], ['d', 1, 'cream'], ['f', 1, 'cream'], ['g', 1, 'cream'],
      ['h', 1, 'cream'], ['j', 1, 'cream'], ['k', 1, 'cream'], ['l', 1, 'cream'], [';', 1, 'sand'], ["'", 1, 'sand'],
      ['enter', 2.25, 'mint'],
    ],
    [
      ['shift', 2.25, 'mod'], ['z', 1, 'cream'], ['x', 1, 'cream'], ['c', 1, 'cream'], ['v', 1, 'cream'], ['b', 1, 'cream'],
      ['n', 1, 'cream'], ['m', 1, 'cream'], [',', 1, 'sand'], ['.', 1, 'sand'], ['/', 1, 'sand'], ['shift', 2.75, 'mod'],
    ],
    [
      ['ctrl', 1.25, 'mod'], ['opt', 1.25, 'mod'], ['cmd', 1.25, 'mod'], ['space', 6.25, 'cream'],
      ['cmd', 1.25, 'mod'], ['opt', 1.25, 'mod'], ['fn', 1.25, 'mod'], ['ctrl', 1.25, 'mod'],
    ],
  ];

  const capGeoCache = new Map();
  const geoFor = (w) => {
    const key = w.toFixed(3);
    if (!capGeoCache.has(key)) {
      capGeoCache.set(key, new RoundedBoxGeometry(w * U - 0.022, 0.05, 0.108, 3, 0.018));
    }
    return capGeoCache.get(key);
  };

  const legendColor = (kind) => {
    if (kind === 'mint') return ink;
    if (kind === 'coral') return '#2a130d';
    if (kind === 'mod') return creamInk;
    return ink;
  };

  const rowLabels = {
    esc: 'esc', back: '⌫', tab: 'tab', caps: 'caps', enter: 'enter', shift: 'shift',
    ctrl: 'ctrl', opt: 'opt', cmd: 'cmd', fn: 'fn', space: 'MAYX // LINUX',
  };
  const symbols = { '⌫': '⌫' };

  const rnd = mulberry32(4242);
  const keyRefs = [];

  rows.forEach((row, ri) => {
    let cursor = -(15 * U) / 2;
    const z = -0.28 + ri * 0.14;
    row.forEach(([label, w, kind]) => {
      const cx = cursor + (w * U) / 2;
      cursor += w * U;
      const capW = w * U - 0.022;

      let col, mat;
      if (kind === 'cream') { col = ri % 2 && ri !== 4 ? CREAM : SAND; mat = keyMat(col, 0.5); }
      else if (kind === 'sand') { col = SAND; mat = keyMat(col, 0.52); }
      else if (kind === 'mod') { col = CHARCOAL; mat = keyMat(col, 0.54); }
      else if (kind === 'coral') { col = CORAL; mat = keyMat(col, 0.46); }
      else if (kind === 'mint') { col = MINT; mat = keyMat(col, 0.46); }
      else if (kind === 'honey') { col = HONEY; mat = keyMat(col, 0.48); }

      const cap = new THREE.Mesh(geoFor(w), mat);
      cap.position.set(cx, 0.108 + (rnd() - 0.5) * 0.001, z);
      cap.rotation.y = (rnd() - 0.5) * 0.022;
      cap.castShadow = true;
      cap.receiveShadow = true;
      g.add(cap);

      // legend
      let text = rowLabels[label] ?? label;
      if (label === 'space') text = 'MAYX // LINUX';
      let fontSize = 54;
      let weight = 600;
      let fontFam = '"Space Grotesk", sans-serif';
      if (kind === 'mod' || label === 'space') {
        fontFam = '"JetBrains Mono", monospace';
        fontSize = label === 'space' ? 22 : (label.length <= 2 ? 42 : (label === 'enter' ? 31 : 27));
        weight = 600;
        if (label === 'space') fontFam = '"Space Grotesk", sans-serif';
      }
      if (label === '⌫' || label === '⌦') fontSize = 38;
      if (kind === 'mint') { fontFam = '"JetBrains Mono", monospace'; fontSize = 27; weight = 700; }
      if (kind === 'cream' && label.length === 1 && /[a-z]/.test(label)) fontSize = 48;
      if (kind === 'cream' && label === 'space') { fontFam = '"Space Grotesk", sans-serif'; fontSize = 23; weight = 700; }

      const aspect = Math.max(1, capW / 0.108);
      const cw = Math.round(124 * aspect);
      const ch = 124;
      const tex = canvasTexture(textCanvas(cw, ch, (ctx) => {
        ctx.clearRect(0, 0, cw, ch);
        ctx.fillStyle = legendColor(kind);
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.font = `${weight} ${fontSize}px ${fontFam}`;
        if (label === 'space') ctx.letterSpacing = '4px';
        else if (kind === 'mint') ctx.letterSpacing = '1px';
        ctx.fillText(text, cw / 2, ch / 2 + 3);
        if (kind === 'mint') {
          ctx.fillStyle = 'rgba(12,45,38,0.55)';
          ctx.font = '600 20px "Instrument Serif", serif';
          ctx.fillText('↵', cw - 38, ch / 2 - 25);
        }
        if (label === 'space') {
          // tiny orange dot mark at the right end
          ctx.fillStyle = '#e6784f';
          ctx.beginPath();
          ctx.arc(cw - 58, ch / 2, 7, 0, Math.PI * 2);
          ctx.fill();
        }
      }), { anisotropy: 8 });
      const leg = new THREE.Mesh(
        new THREE.PlaneGeometry(capW * 0.84, 0.108 * 0.84),
        new THREE.MeshBasicMaterial({ map: tex, transparent: true, depthWrite: false, toneMapped: false })
      );
      leg.position.set(cx, 0.1345, z);
      leg.rotation.x = -Math.PI / 2;
      leg.renderOrder = 3;
      g.add(leg);

      keyRefs.push({ cap, mat, kind, label, row: ri, baseY: 0.108 });
    });
  });

  // small OLED status strip top-right of keyboard (decorative but factual: boot-ready light)
  const pill = RBox(0.24, 0.024, 0.05, 0.011, keyMat(0x10141a, 0.3), { castShadow: false });
  pill.position.set(1.02, 0.082, -0.39);
  g.add(pill);
  const pillGlow = sphere(0.0105, new THREE.MeshBasicMaterial({ color: 0x77f0cb, toneMapped: false }));
  pillGlow.position.set(0.94, 0.097, -0.39);
  g.add(pillGlow);
  g.userData.led = pillGlow;

  // gentle living wave under the keycaps (all key materials share a tiny emissive lift)
  g.userData.update = (time) => {
    for (const ref of keyRefs) {
      if (ref.kind === 'cream' || ref.kind === 'sand') continue;
      const wave = 0.5 + 0.5 * Math.sin(time * 0.9 + ref.cap.position.x * 3.2 + ref.row * 0.75);
      ref.mat.emissive.setHex(ref.kind === 'mint' ? 0x38ffd0 : ref.kind === 'coral' ? 0xff6c46 : 0x6588ff);
      ref.mat.emissiveIntensity = (ref.kind === 'mod' ? 0.035 : 0.1) * wave;
    }
    // breathing spacebar? keep steady to avoid distraction
  };

  return g;
}

/* ================================================================== */
/*  Mouse                                                              */
/* ================================================================== */
function buildMouse() {
  const g = new THREE.Group();
  g.name = 'mouse';
  const shellMat = new THREE.MeshStandardMaterial({ color: 0x1b2129, roughness: 0.36, metalness: 0.35 });
  const rubberMat = new THREE.MeshStandardMaterial({ color: 0x0d1014, roughness: 0.83 });
  const accentMat = new THREE.MeshStandardMaterial({ color: 0x232c32, emissive: 0x68f0d0, emissiveIntensity: 0.7, roughness: 0.4 });

  // sculpted lower body
  const base = RBox(0.27, 0.075, 0.43, 0.07, shellMat, { seg: 4 });
  base.position.y = 0.048;
  // shape: taper front slightly by scaling? RBox uniform; add a raised hump at back
  g.add(base);

  const hump = new THREE.Mesh(new THREE.SphereGeometry(0.14, 28, 20), shellMat);
  hump.scale.set(0.92, 0.66, 1.28);
  hump.position.set(0, 0.079, 0.055);
  hump.castShadow = true;
  hump.receiveShadow = true;
  g.add(hump);

  // dark side grip
  const grip = RBox(0.284, 0.035, 0.33, 0.04, rubberMat, { seg: 3 });
  grip.position.y = 0.036;
  g.add(grip);

  // center seam + scroll wheel
  const seam = new THREE.Mesh(new THREE.PlaneGeometry(0.02, 0.26), new THREE.MeshBasicMaterial({ color: 0x090b0e, toneMapped: false }));
  seam.rotation.x = -Math.PI / 2;
  seam.position.set(0.025, 0.157, -0.085);
  g.add(seam);
  const wheel = new THREE.Mesh(new THREE.CylinderGeometry(0.034, 0.034, 0.032, 20), new THREE.MeshStandardMaterial({ color: 0x0b0d10, roughness: 0.35, metalness: 0.4, emissive: 0x4dffd0, emissiveIntensity: 0.55 }));
  wheel.rotation.z = Math.PI / 2;
  wheel.position.set(0.005, 0.148, -0.078);
  wheel.castShadow = true;
  g.add(wheel);

  // glowing rear trim
  const trim = RBox(0.17, 0.012, 0.02, 0.006, accentMat, { castShadow: false });
  trim.position.set(0, 0.102, 0.205);
  g.add(trim);
  addGlow(g, 0x56f4d0, [0, 0.105, 0.21], 0.22, 0.35);

  // tiny scroll-wheel light leak
  const wheelGlow = sphere(0.012, new THREE.MeshBasicMaterial({ color: 0x7dffe0, toneMapped: false }));
  wheelGlow.position.set(0.005, 0.153, -0.093);
  g.add(wheelGlow);
  return g;
}

/* ================================================================== */
/*  Potted plant — ambient life                                         */
/* ================================================================== */
function buildPlant() {
  const g = new THREE.Group();
  g.name = 'plant';
  const rnd = mulberry32(933);

  const potMat = new THREE.MeshStandardMaterial({ color: 0xb76246, roughness: 0.78, metalness: 0.04 });
  const potDark = new THREE.MeshStandardMaterial({ color: 0x7e3e2d, roughness: 0.86 });
  const creamMat = new THREE.MeshStandardMaterial({ color: 0xf0e2c8, roughness: 0.62 });

  const pot = new THREE.Mesh(new THREE.CylinderGeometry(0.145, 0.105, 0.25, 36, 1, false), potMat);
  pot.position.y = 0.125;
  pot.castShadow = true;
  pot.receiveShadow = true;
  g.add(pot);
  // rolled rim
  const rim = torus(0.143, 0.018, potMat, { radialSeg: 12, tubularSeg: 40 });
  rim.rotation.x = Math.PI / 2;
  rim.position.y = 0.248;
  g.add(rim);
  // band
  const band = new THREE.Mesh(new THREE.CylinderGeometry(0.137, 0.127, 0.055, 36, 1, true), creamMat);
  band.position.y = 0.162;
  g.add(band);
  // soil
  const soil = new THREE.Mesh(new THREE.CircleGeometry(0.13, 32), new THREE.MeshStandardMaterial({ color: 0x1d120c, roughness: 1 }));
  soil.rotation.x = -Math.PI / 2;
  soil.position.y = 0.246;
  g.add(soil);

  // little brass plant tag
  const tag = RBox(0.035, 0.095, 0.008, 0.006, M.brass);
  tag.position.set(0.075, 0.31, 0.035);
  tag.rotation.z = -0.2;
  g.add(tag);

  // leaves — extruded curved blades fanning out
  const leafShape = new THREE.Shape();
  leafShape.moveTo(0, 0);
  leafShape.bezierCurveTo(0.085, 0.055, 0.105, 0.23, 0.025, 0.4);
  leafShape.bezierCurveTo(0.0, 0.46, -0.02, 0.44, -0.028, 0.4);
  leafShape.bezierCurveTo(-0.085, 0.23, -0.06, 0.06, 0, 0);
  const leafGeo = new THREE.ExtrudeGeometry(leafShape, { depth: 0.008, bevelEnabled: false, curveSegments: 14 });
  leafGeo.translate(0, 0, -0.004);
  const greens = [0x2f6f56, 0x3d8865, 0x4a9c76, 0x2b634f];
  const count = 9;
  for (let i = 0; i < count; i++) {
    const mat = new THREE.MeshStandardMaterial({ color: greens[i % greens.length], roughness: 0.5, metalness: 0.04, side: THREE.DoubleSide });
    const leaf = new THREE.Mesh(leafGeo, mat);
    leaf.castShadow = true;
    leaf.receiveShadow = true;
    const ang = (i / count) * Math.PI * 2 + 0.3 + (rnd() - 0.5) * 0.25;
    const tilt = 0.22 + rnd() * 0.42;
    const scale = 0.78 + rnd() * 0.5;
    leaf.scale.setScalar(scale);
    leaf.position.set(Math.cos(ang) * 0.025, 0.245, Math.sin(ang) * 0.025);
    leaf.rotation.order = 'YXZ';
    leaf.rotation.y = Math.PI / 2 - ang;
    leaf.rotation.x = -tilt;
    // curl of leaf: keep art-directed random yaw
    g.add(leaf);
  }
  // a couple of fresh shoots
  for (let i = 0; i < 3; i++) {
    const ang = i * 2.1 + 0.6;
    const stem = cylinderBetween([0.02 * Math.cos(ang), 0.24, 0.02 * Math.sin(ang)], [0.08 * Math.cos(ang), 0.44 + i * 0.028, 0.08 * Math.sin(ang)], 0.007, new THREE.MeshStandardMaterial({ color: 0x5fae80, roughness: 0.6 }), { seg: 8 });
    g.add(stem);
  }
  return g;
}
