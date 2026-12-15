import * as THREE from 'three';
import { tube, RBox, glowTexture, mulberry32 } from '../utils.js';

/*
 * Physical cables + drifting light packets. These are conceptual "data flows"
 * drawn in the air to show which parts of the desk talk to each other — the
 * real protocols live in the station panels.
 */
export function buildFlows(parent, env, anchors = {}) {
  const root = new THREE.Group();
  root.name = 'flows';
  parent.add(root);

  const rubberOrange = new THREE.MeshStandardMaterial({ color: 0xc96f4a, roughness: 0.54, metalness: 0.08 });
  const rubberMint = new THREE.MeshStandardMaterial({ color: 0x3f9788, roughness: 0.5, metalness: 0.1 });
  const rubberViolet = new THREE.MeshStandardMaterial({ color: 0x44375e, roughness: 0.58, metalness: 0.1 });
  const plugDark = new THREE.MeshStandardMaterial({ color: 0x15191e, metalness: 0.55, roughness: 0.36 });
  const plugBrass = new THREE.MeshStandardMaterial({ color: 0xc9a05c, metalness: 0.92, roughness: 0.28 });

  /* ---------------- physical cables ---------------- */
  // router ↔ tower
  const wanCable = tube([
    [3.79, 0.39, -0.66],
    [3.62, 0.2, -0.68],
    [3.5, 0.05, -0.59],
    [3.52, 0.028, -0.47],
    [3.46, 0.075, -0.37],
  ], 0.02, rubberOrange, { segments: 48, radialSegments: 9 });
  root.add(wanCable);
  const plugA = RBox(0.075, 0.055, 0.09, 0.015, plugDark, { seg: 2 });
  plugA.position.set(3.8, 0.392, -0.675);
  plugA.rotation.y = 0.25;
  root.add(plugA);
  const plugB = RBox(0.06, 0.06, 0.085, 0.014, plugDark, { seg: 2 });
  plugB.position.set(3.45, 0.085, -0.345);
  plugB.rotation.y = -0.22;
  root.add(plugB);
  const plugTipB = RBox(0.035, 0.03, 0.045, 0.01, plugBrass, { seg: 2, castShadow: false });
  plugTipB.position.set(3.44, 0.088, -0.305);
  plugTipB.rotation.y = -0.22;
  root.add(plugTipB);

  /* hostfs drive ↔ tower -------------------------------------------------
   * The mint umbilical leaves the drive's USB-C strain relief and ends in a
   * moulded plug seated in a socket on the tower's lower-front panel (tower
   * local -0.30, 0.115, 0.82 → world ≈ 2.388, 0.115, 0.115). Both ends are
   * physical connectors; nothing floats and the tube continues inside the
   * tower shell. */
  const fsCable = tube([
    [2.486, 0.069, 0.356],   // mouth of the drive-side connector
    [2.60, 0.046, 0.405],
    [2.715, 0.03, 0.37],
    [2.752, 0.028, 0.28],
    [2.70, 0.032, 0.20],
    [2.60, 0.042, 0.155],
    [2.49, 0.058, 0.158],
    [2.405, 0.071, 0.165],   // approaches along the socket axis
    [2.362, 0.075, 0.142],   // inside the moulded plug
    [2.369, 0.075, 0.111],   // socket mouth
    [2.38, 0.075, 0.062],    // tucked inside the tower shell
  ], 0.0175, rubberMint, { segments: 72, radialSegments: 9 });
  root.add(fsCable);

  // plug housing on the tower end: aligned with the tower's front normal (-0.22 rad),
  // sitting below the wordplate so it never covers the front lettering.
  const fsPlugTower = RBox(0.092, 0.066, 0.086, 0.022, plugDark, { seg: 3 });
  fsPlugTower.position.set(2.362, 0.075, 0.142);
  fsPlugTower.rotation.y = -0.22;
  root.add(fsPlugTower);
  const fsPlugCollar = RBox(0.104, 0.022, 0.024, 0.008, plugBrass, { seg: 2, castShadow: false });
  fsPlugCollar.position.set(2.353, 0.075, 0.177);
  fsPlugCollar.rotation.y = -0.22;
  root.add(fsPlugCollar);
  const fsPlugLed = RBox(0.03, 0.011, 0.012, 0.005, new THREE.MeshBasicMaterial({ color: 0x8bffe3, toneMapped: false }), { seg: 2, castShadow: false });
  fsPlugLed.position.set(2.335, 0.104, 0.173);
  fsPlugLed.rotation.y = -0.22;
  root.add(fsPlugLed);

  // portal ↔ tower (violet umbilical): runs from under the portal cradle to the
  // tower's lower-right front panel, where it seats in the violet socket.
  const vlessCable = tube([
    [2.8, 0.036, 1.3],
    [3.06, 0.028, 1.12],
    [3.32, 0.028, 0.82],
    [3.37, 0.028, 0.52],
    [3.345, 0.03, 0.37],
    [3.24, 0.052, 0.30],
    [3.09, 0.078, 0.292],
    [3.006, 0.086, 0.287],   // seated inside the plug housing
    [2.986, 0.089, 0.235],   // tucked inside the tower shell
  ], 0.0155, rubberViolet, { segments: 56, radialSegments: 9 });
  root.add(vlessCable);
  // plug on the tower's violet socket (socket world ≈ 3.013, .086, .256; normal (-.218, 0, .976))
  const vPlug = RBox(0.07, 0.058, 0.082, 0.016, plugDark, { seg: 3 });
  vPlug.position.set(3.006, 0.086, 0.287);
  vPlug.rotation.y = -0.22;
  root.add(vPlug);
  const vPlugRing = RBox(0.076, 0.012, 0.012, 0.005, new THREE.MeshBasicMaterial({ color: 0xb58cff, toneMapped: false }), { seg: 2, castShadow: false });
  vPlugRing.position.set(2.996, 0.086, 0.332);
  vPlugRing.rotation.y = -0.22;
  root.add(vPlugRing);

  /* ---------------- glow packet system ---------------- */
  const glowTex = glowTexture('#fff', '#fff0', 128);
  const rnd = mulberry32(1107);

  // anchor fallbacks in case builders didn't supply them
  const towerTop = new THREE.Vector3(3.24, 2.08, -0.62);
  const towerSide = new THREE.Vector3(2.38, 1.72, -0.82);
  const routerTipL = anchors.routerTips?.[0] ?? new THREE.Vector3(3.56, 0.86, -1.28);
  const routerTipR = anchors.routerTips?.[1] ?? new THREE.Vector3(4.27, 0.86, -1.19);
  const radioA = anchors.radioTips?.[0] ?? new THREE.Vector3(-1.72, 0.76, 0.05);
  const radioB = anchors.radioTips?.[1] ?? new THREE.Vector3(-1.37, 0.68, -0.1);
  const portalEye = new THREE.Vector3(2.59, 0.55, 1.43);
  const monitorCorner = new THREE.Vector3(1.63, 2.1, -1.04);

  const mkCurve = (pts) => new THREE.CatmullRomCurve3(pts.map((p) => (p.isVector3 ? p.clone() : new THREE.Vector3(...p))), false, 'catmullrom', 0.5);

  /*
   * Each flow: curve, particle count, palette, speed range, direction (+1 outward
   * toward curve end / -1 reversed), and a weight key controlling visibility per mode.
   */
  const p2pMid = radioA.clone().add(radioB).multiplyScalar(0.5);
  p2pMid.y += 0.34;
  p2pMid.z += 0.08;

  const flowDefs = [
    {
      id: 'screen', curve: mkCurve([monitorCorner, [1.82, 2.3, -0.96], [2.16, 2.24, -0.78], towerSide]),
      n: 6, colors: [0x7df4cf, 0xffc777, 0x7df4cf, 0x8fd8ff], speed: [0.14, 0.22], kind: 'always', size: [0.09, 0.14],
    },
    {
      id: 'gateway', curve: mkCurve([towerTop, [3.58, 2.52, -0.82], [4.06, 2.2, -0.92], routerTipR]),
      n: 7, colors: [0x8fdcff, 0xffc777, 0x8fdcff, 0x8fdcff], speed: [0.16, 0.27], kind: 'direct', size: [0.09, 0.15],
    },
    {
      id: 'wan', curve: mkCurve([routerTipR, [4.64, 1.72, -0.74], [5.08, 2.35, -1.15], [5.94, 3.1, -2.08], [6.8, 3.8, -3.45]]),
      n: 8, colors: [0x8fdcff, 0xffc777, 0xb9ecff, 0x8fdcff], speed: [0.075, 0.13], kind: 'direct', size: [0.1, 0.18], fadeEnd: true,
    },
    {
      id: 'fs', curve: mkCurve([[2.42, 0.34, 0.11], [2.32, 0.6, 0.22], [2.13, 0.64, 0.4], [2.0, 0.42, 0.52]]),
      n: 4, colors: [0x96f18a, 0x7cf4d2, 0xa6f7c8], speed: [0.18, 0.25], kind: 'hostfs', size: [0.07, 0.11],
    },
    {
      id: 'p2p', curve: mkCurve([radioA, [radioA.x + 0.02, radioA.y + 0.22, radioA.z + 0.04], p2pMid, [radioB.x - 0.02, radioB.y + 0.24, radioB.z + 0.05], radioB]),
      n: 6, colors: [0xff8fb6, 0xffc777, 0x8fffe2, 0xff8fb6], speed: [0.2, 0.34], kind: 'always', size: [0.07, 0.11],
    },
    {
      id: 'portal', curve: mkCurve([[3.06, 0.5, 0.16], [3.25, 0.95, 0.58], [2.99, 1.0, 1.13], portalEye]),
      n: 6, colors: [0xc09bff, 0xff7fbd, 0x8feaff, 0xc09bff], speed: [0.17, 0.28], kind: 'vless', size: [0.08, 0.13],
    },
    {
      id: 'vlessUp', curve: mkCurve([portalEye, [3.14, 1.22, 1.62], [3.98, 2.25, 1.78], [4.98, 3.28, 1.02], [5.86, 3.92, -0.42], [6.6, 4.3, -2.1]]),
      n: 10, colors: [0xc9a1ff, 0xff7fbd, 0x8feaff, 0xffd0f0], speed: [0.085, 0.14], kind: 'vless', size: [0.1, 0.19], fadeEnd: true,
    },
  ];

  const flows = flowDefs.map((def) => {
    const curve = def.curve; // already a curve
    const group = new THREE.Group();
    group.name = 'flow-' + def.id;
    root.add(group);
    const parts = [];
    for (let i = 0; i < def.n; i++) {
      const color = def.colors[i % def.colors.length];
      const mat = new THREE.SpriteMaterial({
        map: glowTex, color, transparent: true, opacity: 0.9, depthWrite: false,
        blending: THREE.AdditiveBlending, toneMapped: false,
      });
      const sp = new THREE.Sprite(mat);
      sp.renderOrder = 9;
      group.add(sp);
      parts.push({
        sp,
        mat,
        offset: (i + rnd() * 0.65) / def.n,
        speed: def.speed[0] + rnd() * (def.speed[1] - def.speed[0]),
        reverse: i % 3 === 1,
        size: def.size[0] + rnd() * (def.size[1] - def.size[0]),
        wobble: rnd() * 6.28,
        baseColor: new THREE.Color(color),
      });
    }
    return { ...def, group, parts, weight: 0 };
  });

  const flowById = Object.fromEntries(flows.map((f) => [f.id, f]));
  // set initial weights immediately so first frame is populated
  for (const f of flows) {
    f.weight = initialTarget(f.kind);
  }

  function initialTarget(kind) {
    if (kind === 'always') return 1;
    if (kind === 'hostfs') return 1;
    if (kind === 'vless') return env.state.vlessMode ? 1 : 0;
    if (kind === 'direct') return env.state.vlessMode ? 0.12 : 1;
    return 1;
  }
  function targetFor(kind) {
    if (!env.state.flowsVisible) return 0;
    if (kind === 'always') return 1;
    if (kind === 'hostfs') return env.state.hostfsMounted === false ? 0.12 : 1;
    if (kind === 'vless') return env.state.vlessMode ? 1 : 0;
    if (kind === 'direct') return env.state.vlessMode ? 0.1 : 1;
    return 1;
  }

  const _p = new THREE.Vector3();
  return {
    flows,
    update(time, dt) {
      for (const f of flows) {
        const target = targetFor(f.kind);
        f.weight += (target - f.weight) * Math.min(1, dt * 4.5);
        for (const p of f.parts) {
          let u = ((time * p.speed + p.offset) % 1 + 1) % 1;
          if (p.reverse) u = 1 - u;
          u = Math.min(0.9999, Math.max(0.0001, u));
          f.curve.getPointAt(u, _p);
          // tiny float wobble
          _p.y += Math.sin(time * 1.4 + p.wobble) * 0.015;
          _p.x += Math.cos(time * 0.9 + p.wobble) * 0.01;
          p.sp.position.copy(_p);
          // fade at both ends for graceful appearance/disappearance
          const edge = Math.min(1, u / 0.1, (1 - u) / (f.fadeEnd ? 0.24 : 0.1));
          const twinkle = 0.72 + 0.28 * Math.sin(time * 2.6 + p.wobble);
          const w = Math.max(0, f.weight);
          p.mat.opacity = Math.min(1, w * edge * twinkle * 0.95);
          p.sp.visible = w > 0.015;
          const scale = p.size * (0.8 + 0.28 * twinkle) * (0.65 + 0.45 * Math.min(1.2, w));
          p.sp.scale.setScalar(scale);
          // desaturated dim when flow is suppressed in the other mode
          p.mat.color.copy(p.baseColor).multiplyScalar(0.55 + 0.55 * Math.min(1, w));
        }
      }
    },
  };
}
