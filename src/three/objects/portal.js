import * as THREE from 'three';
import {
  RBox, box, cyl, sphere, torus, group, makeCanvas, canvasTexture, textCanvas,
  labelPlane, roundRect, glowPlane, lightPool, mulberry32, glowTexture,
} from '../utils.js';

/*
 * A desk-bound "tunnel gate": a small violet vortex that stands for the
 * VLESS + WSS egress mode. In direct mode it idles in standby; flip the
 * egress switch and it wakes up while the scene's data flows reroute.
 */
export function buildPortal(parent, env) {
  const g = new THREE.Group();
  g.name = 'portal';
  g.position.set(2.58, 0, 1.4);
  g.rotation.y = -0.12;
  parent.add(g);

  const graphite = new THREE.MeshPhysicalMaterial({ color: 0x1a1c25, metalness: 0.82, roughness: 0.3, clearcoat: 0.35, clearcoatRoughness: 0.28 });
  const dark = new THREE.MeshStandardMaterial({ color: 0x111319, metalness: 0.7, roughness: 0.38 });
  const brass = new THREE.MeshStandardMaterial({ color: 0xc9a05c, metalness: 0.92, roughness: 0.28 });
  const violet = new THREE.Color(0xb58cff);
  const magenta = new THREE.Color(0xff5fa8);
  const cyan = new THREE.Color(0x66e2ff);

  /* ---------------- base ---------------- */
  const foot = cyl(0.36, 0.37, 0.02, new THREE.MeshStandardMaterial({ color: 0x090b0f, roughness: 0.9 }), { segments: 48 });
  foot.position.y = 0.01;
  g.add(foot);
  const base = cyl(0.32, 0.35, 0.055, graphite, { segments: 56 });
  base.position.y = 0.043;
  g.add(base);
  const baseTop = cyl(0.24, 0.29, 0.022, dark, { segments: 48 });
  baseTop.position.y = 0.08;
  g.add(baseTop);
  const baseBrass = torus(0.323, 0.008, brass, { radialSeg: 8, tubularSeg: 72 });
  baseBrass.rotation.x = Math.PI / 2;
  baseBrass.position.y = 0.065;
  g.add(baseBrass);

  // thin status ring inlaid on the base
  const baseRingMat = new THREE.MeshBasicMaterial({ color: 0xb58cff, toneMapped: false, transparent: true, opacity: 0.35, blending: THREE.AdditiveBlending, depthWrite: false });
  const baseRing = torus(0.275, 0.008, baseRingMat, { radialSeg: 8, tubularSeg: 72 });
  baseRing.rotation.x = Math.PI / 2;
  baseRing.position.y = 0.092;
  g.add(baseRing);

  // pedestal cradle
  const cradle = RBox(0.24, 0.095, 0.17, 0.04, graphite, { seg: 4 });
  cradle.position.set(0, 0.13, 0.05);
  g.add(cradle);
  const cradleTrim = RBox(0.19, 0.018, 0.14, 0.008, brass);
  cradleTrim.position.set(0, 0.173, 0.06);
  g.add(cradleTrim);

  // base nameplate (lying flat on the front lip)
  const plate = labelPlane((ctx, w, h) => {
    ctx.clearRect(0, 0, w, h);
    ctx.textBaseline = 'middle';
    ctx.textAlign = 'center';
    ctx.fillStyle = '#e9dcc5';
    ctx.font = '700 36px "Space Grotesk", sans-serif';
    ctx.letterSpacing = '5px';
    ctx.fillText('VLESS // WSS', w / 2, h * 0.42);
    ctx.fillStyle = 'rgba(181,140,255,0.95)';
    ctx.font = '600 19px "JetBrains Mono", monospace';
    ctx.letterSpacing = '3px';
    ctx.fillText('EGRESS GATE · TUNNEL', w / 2, h * 0.8);
  }, 512, 120, 0.29, 0.068, { opacity: 0.95 });
  plate.rotation.x = -Math.PI / 2;
  plate.position.set(0, 0.0925, 0.235);
  g.add(plate);

  /* ---------------- portal head ---------------- */
  const head = new THREE.Group();
  head.position.set(0, 0.49, 0.015);
  head.rotation.x = -0.28;
  g.add(head);

  // outer structural ring
  const ring = torus(0.293, 0.04, graphite, { radialSeg: 24, tubularSeg: 96 });
  head.add(ring);
  // brass inner inlay ring on the front
  const inlay = torus(0.297, 0.018, brass, { radialSeg: 12, tubularSeg: 96 });
  inlay.position.z = 0.034;
  head.add(inlay);
  // thin outer orbit ring
  const orbit = torus(0.363, 0.006, new THREE.MeshStandardMaterial({ color: 0x6d5c96, metalness: 0.8, roughness: 0.3 }), { radialSeg: 8, tubularSeg: 96 });
  orbit.position.z = -0.018;
  head.add(orbit);
  for (let i = 0; i < 3; i++) {
    const node = sphere(0.018, new THREE.MeshBasicMaterial({ color: i === 0 ? 0xff8ac4 : i === 1 ? 0xb58cff : 0x7ce8ff, toneMapped: false }), { castShadow: false, widthSeg: 12, heightSeg: 8 });
    const a = -0.9 + i * 2.1;
    node.position.set(Math.cos(a) * 0.363, Math.sin(a) * 0.363, -0.015);
    head.add(node);
  }

  // eight brass studs around the ring
  for (let i = 0; i < 8; i++) {
    const a = (i / 8) * Math.PI * 2 + Math.PI / 8;
    const stud = sphere(0.017, brass, { castShadow: false, widthSeg: 14, heightSeg: 10 });
    stud.position.set(Math.cos(a) * 0.293, Math.sin(a) * 0.293, 0.048);
    stud.scale.z = 0.6;
    head.add(stud);
  }

  // swirling vortex disc
  const vortexMat = new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    side: THREE.DoubleSide,
    uniforms: {
      uTime: { value: 0 },
      uPower: { value: 0.45 },
      cA: { value: new THREE.Color('#7a5cff') },
      cB: { value: new THREE.Color('#ff4f9b') },
      cC: { value: new THREE.Color('#4fdcff') },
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
      uniform float uPower;
      uniform vec3 cA, cB, cC;

      void main() {
        vec2 p = vUv * 2.0 - 1.0;
        float r = length(p);
        if (r > 0.985) discard;
        float ang = atan(p.y, p.x);

        // logarithmic spiral arms pulled toward the eye of the tunnel
        float spiralA = ang * 2.0 + log(max(r, 0.03)) * 7.2 - uTime * 2.3;
        float spiralB = ang * 3.0 - log(max(r, 0.03)) * 11.0 + uTime * 3.1;
        float arms = 0.5 + 0.5 * sin(spiralA);
        float ribbons = 0.5 + 0.5 * sin(spiralB + 1.4);

        vec3 col = mix(cA, cB, smoothstep(0.15, 0.9, arms + (1.0 - r) * 0.3));
        col = mix(col, cC, ribbons * 0.42 * smoothstep(0.2, 0.95, r));

        // bright rim, darker throat, gently pulsing eye
        float rim = exp(-pow((r - 0.82) / 0.1, 2.0));
        float mid = smoothstep(0.06, 0.72, r) * (0.45 + 0.55 * arms);
        float eye = exp(-pow(r / 0.16, 2.0));
        float brightness = 0.22 + mid * 0.95 + rim * 1.1 + eye * 0.35;
        brightness *= 0.72 + 0.28 * sin(uTime * 1.4 + r * 6.0);

        // give the throat a deep space-blue centre rather than white
        vec3 finalCol = mix(col, vec3(0.05, 0.08, 0.2), smoothstep(0.48, 0.05, r) * 0.62);
        finalCol *= brightness;
        // faint event-horizon ring
        finalCol += cC * exp(-pow((r - 0.32) / 0.025, 2.0)) * 0.3;

        gl_FragColor = vec4(finalCol * uPower, 1.0);
      }
    `,
  });
  const vortex = new THREE.Mesh(new THREE.PlaneGeometry(0.54, 0.54), vortexMat);
  vortex.position.z = 0.006;
  vortex.renderOrder = 5;
  head.add(vortex);

  // dark breathing ring behind the vortex to give depth against the desk
  const throat = new THREE.Mesh(new THREE.CircleGeometry(0.258, 48), new THREE.MeshBasicMaterial({ color: 0x06040e }));
  throat.position.z = -0.004;
  head.add(throat);

  // spiralling wisps (tiny glowing sprites)
  const wispTex = glowTexture('#fff', '#fff0', 64);
  const wisps = [];
  const rnd = mulberry32(73);
  for (let i = 0; i < 10; i++) {
    const mat = new THREE.SpriteMaterial({ map: wispTex, color: i % 3 === 0 ? 0x7ce8ff : i % 3 === 1 ? 0xff8ac4 : 0xb58cff, transparent: true, opacity: 0.8, depthWrite: false, blending: THREE.AdditiveBlending, toneMapped: false });
    const sp = new THREE.Sprite(mat);
    sp.scale.setScalar(0.06 + rnd() * 0.06);
    sp.position.z = 0.045;
    head.add(sp);
    wisps.push({ sp, phase: rnd(), speed: 0.2 + rnd() * 0.22, dir: rnd() > 0.5 ? 1 : -1, base: 0.045 + rnd() * 0.04 });
  }

  // Bloom/haze behind and in front of the gate. These are fixed quads parallel
  // to the vortex plane rather than billboards: orbiting no longer tilts a
  // camera-facing glow disc through the brass ring / vortex and cuts a seam.
  const halo = glowPlane(0x9a72ff, 1.7, 1.7, 0.34, [
    [0, 'rgba(190,160,255,0.7)'],
    [0.35, 'rgba(150,110,255,0.28)'],
    [0.68, 'rgba(255,100,180,0.1)'],
    [1, 'rgba(0,0,0,0)'],
  ]);
  halo.position.set(0, 0, -0.045);
  halo.renderOrder = 1;
  head.add(halo);
  const frontGlow = glowPlane(0xa37aff, 1.3, 1.3, 0.2, [
    [0, 'rgba(210,180,255,0.75)'],
    [0.4, 'rgba(160,115,255,0.25)'],
    [1, 'rgba(0,0,0,0)'],
  ]);
  frontGlow.position.set(0.0, 0.49, 0.22);
  frontGlow.renderOrder = 3;
  g.add(frontGlow);

  const spill = lightPool(0x9a75ff, 1.25, 0.9, 0.065);
  spill.position.set(0.02, 0.012, 0.27);
  g.add(spill);
  const point = new THREE.PointLight(0xa885ff, 0.75, 2.3, 2);
  point.position.set(0.02, 0.5, 0.42);
  g.add(point);

  let smoothPower = 0.3;

  return {
    group: g,
    anchor: new THREE.Vector3(0.06, 0.92, 0.12),
    update(time, dt) {
      const targetPower = env.state.vlessMode ? 0.58 : 0.3;
      smoothPower += (targetPower - smoothPower) * Math.min(1, dt * 3.2);
      vortexMat.uniforms.uTime.value = time;
      vortexMat.uniforms.uPower.value = smoothPower;
      const active = Math.min(1, (smoothPower - 0.3) / (0.58 - 0.3));
      halo.material.opacity = 0.1 + 0.18 * active;
      frontGlow.material.opacity = 0.045 + 0.12 * active;
      spill.material.opacity = 0.08 + 0.16 * active;
      point.intensity = 0.32 + 0.65 * active;
      baseRingMat.opacity = 0.2 + 0.6 * active * (0.72 + 0.28 * Math.sin(time * 3.2));
      baseRingMat.color.copy(violet).lerp(magenta, active * 0.3);
      orbit.rotation.z = time * 0.12;
      for (const w of wisps) {
        const a = (time * w.speed * w.dir + w.phase) % 1;
        const radius = 0.27 * (1 - a * 0.86);
        const ang = w.phase * 20 + a * 7.2 * w.dir + time * 0.35 * w.dir;
        w.sp.position.set(Math.cos(ang) * radius, Math.sin(ang) * radius, 0.046 + a * 0.035);
        const fade = Math.sin(a * Math.PI);
        w.sp.material.opacity = fade * (0.22 + 0.7 * active);
        w.sp.scale.setScalar((0.045 + 0.045 * (1 - a)) * (0.7 + 0.6 * active));
      }
    },
  };
}
