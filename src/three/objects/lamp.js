import * as THREE from 'three';
import {
  RBox, box, cyl, sphere, torus, cylinderBetween, tube, makeCanvas, canvasTexture, textCanvas,
  roundRect, addGlow, glowTexture, mulberry32,
} from '../utils.js';

/* Articulated architect lamp — the warm key light. Maps to COOP/COEP isolation power. */
export function buildLamp(parent) {
  const g = new THREE.Group();
  g.name = 'lamp';
  g.position.set(-3.46, 0, -1.16);
  parent.add(g);

  const graphite = new THREE.MeshPhysicalMaterial({ color: 0x1b2328, metalness: 0.82, roughness: 0.32, clearcoat: 0.3, clearcoatRoughness: 0.32 });
  const brass = new THREE.MeshStandardMaterial({ color: 0xc79e5c, metalness: 0.92, roughness: 0.27 });
  const brassDark = new THREE.MeshStandardMaterial({ color: 0x80643a, metalness: 0.88, roughness: 0.36 });
  const rubber = new THREE.MeshStandardMaterial({ color: 0x090b0e, roughness: 0.9 });
  const shadeOuter = new THREE.MeshPhysicalMaterial({ color: 0x214240, metalness: 0.52, roughness: 0.34, clearcoat: 0.45, clearcoatRoughness: 0.24, side: THREE.FrontSide });
  const shadeInner = new THREE.MeshStandardMaterial({ color: 0xffd7a4, emissive: 0xffa854, emissiveIntensity: 0.75, roughness: 0.62, metalness: 0.05, side: THREE.BackSide });
  const shadeRim = new THREE.MeshStandardMaterial({ color: 0xd9b274, metalness: 0.9, roughness: 0.28 });

  /* ---------------- weighted base ---------------- */
  const base = cyl(0.31, 0.35, 0.07, graphite, { segments: 56 });
  base.position.y = 0.035;
  g.add(base);
  const baseTop = cyl(0.26, 0.3, 0.025, new THREE.MeshStandardMaterial({ color: 0x283238, metalness: 0.8, roughness: 0.3 }), { segments: 56 });
  baseTop.position.y = 0.082;
  g.add(baseTop);
  const baseRing = torus(0.322, 0.011, brass, { radialSeg: 10, tubularSeg: 72 });
  baseRing.rotation.x = Math.PI / 2;
  baseRing.position.y = 0.071;
  g.add(baseRing);
  const baseFoot = cyl(0.36, 0.36, 0.018, rubber, { segments: 56 });
  baseFoot.position.y = 0.009;
  g.add(baseFoot);
  // touch dimple with amber halo
  const dimple = cyl(0.052, 0.052, 0.012, brassDark, { segments: 28 });
  dimple.position.set(0.1, 0.098, 0.16);
  g.add(dimple);
  const dimpleLight = sphere(0.023, new THREE.MeshBasicMaterial({ color: 0xffc478, toneMapped: false }), { castShadow: false });
  dimpleLight.position.set(0.1, 0.108, 0.16);
  g.add(dimpleLight);
  const dimpleGlow = addGlow(g, 0xffb15e, [0.1, 0.112, 0.165], 0.24, 0.6);

  /* ---------------- arms ---------------- */
  const A = new THREE.Vector3(-0.02, 0.115, 0.0);
  const E = new THREE.Vector3(-0.11, 1.4, -0.3);
  const Hj = new THREE.Vector3(0.7, 1.97, 0.26);

  // base swivel
  const swivel = cyl(0.085, 0.1, 0.11, graphite, { segments: 28 });
  swivel.position.set(A.x, 0.15, A.z);
  g.add(swivel);
  const swivelRing = torus(0.088, 0.01, brass, { radialSeg: 8, tubularSeg: 36 });
  swivelRing.rotation.x = Math.PI / 2;
  swivelRing.position.set(A.x, 0.19, A.z);
  g.add(swivelRing);

  // lower arm + an elegant parallel tension rod
  g.add(cylinderBetween(A, E, 0.029, graphite, { seg: 20 }));
  const A2 = new THREE.Vector3(0.045, 0.19, 0.01);
  const E2 = new THREE.Vector3(0.012, 1.36, -0.255);
  g.add(cylinderBetween(A2, E2, 0.009, brass, { seg: 12 }));
  // upper arm
  g.add(cylinderBetween(E, Hj, 0.025, graphite, { seg: 20 }));
  const E3 = new THREE.Vector3(-0.02, 1.42, -0.265);
  const H3 = new THREE.Vector3(0.67, 1.935, 0.22);
  g.add(cylinderBetween(E3, H3, 0.008, brass, { seg: 12 }));
  // a third tiny strut for a mechanical look on the upper arm
  const M1 = new THREE.Vector3(0.12, 1.63, -0.12);
  const M2 = new THREE.Vector3(0.31, 1.77, -0.01);
  g.add(cylinderBetween(M1, M2, 0.007, brassDark, { seg: 10 }));

  // elbow + head joints
  const elbow = sphere(0.077, graphite, { widthSeg: 28, heightSeg: 20 });
  elbow.position.copy(E);
  g.add(elbow);
  const elbowCap = cyl(0.055, 0.055, 0.185, brass, { segments: 24 });
  elbowCap.rotation.x = Math.PI / 2;
  elbowCap.position.copy(E);
  g.add(elbowCap);
  const elbowCap2 = cyl(0.035, 0.035, 0.198, graphite, { segments: 20 });
  elbowCap2.rotation.x = Math.PI / 2;
  elbowCap2.position.copy(E);
  g.add(elbowCap2);

  const headJoint = sphere(0.066, graphite, { widthSeg: 28, heightSeg: 20 });
  headJoint.position.copy(Hj);
  g.add(headJoint);
  const hjCap = cyl(0.046, 0.046, 0.16, brass, { segments: 22 });
  hjCap.rotation.z = Math.PI / 2;
  hjCap.position.copy(Hj);
  g.add(hjCap);

  // trailing power cable, beautifully slack
  const cableMat = new THREE.MeshStandardMaterial({ color: 0x101316, roughness: 0.68, metalness: 0.14 });
  const cable = tube([
    [0.69, 1.95, 0.22],
    [0.52, 1.82, 0.04],
    [0.28, 1.55, -0.13],
    [0.03, 1.34, -0.3],
    [-0.19, 1.05, -0.33],
    [-0.28, 0.72, -0.23],
    [-0.3, 0.37, -0.1],
    [-0.3, 0.1, -0.06],
  ], 0.011, cableMat, { segments: 64, radialSegments: 8 });
  g.add(cable);
  // inline cable switch
  const sw = RBox(0.075, 0.035, 0.11, 0.016, new THREE.MeshStandardMaterial({ color: 0x222a2f, roughness: 0.45, metalness: 0.35 }), { seg: 2 });
  sw.position.set(-0.3, 0.5, -0.14);
  sw.rotation.y = 0.15;
  g.add(sw);
  const swLed = sphere(0.011, new THREE.MeshBasicMaterial({ color: 0xffc478, toneMapped: false }), { castShadow: false });
  swLed.position.set(-0.3, 0.522, -0.13);
  g.add(swLed);

  /* ---------------- shade + bulb ---------------- */
  const targetLocal = new THREE.Vector3(1.23, 0.02, 1.24);
  const dir = targetLocal.clone().sub(Hj).normalize(); // from head toward target
  const shadeGroup = new THREE.Group();
  shadeGroup.position.copy(Hj).addScaledVector(dir, 0.025);
  shadeGroup.quaternion.setFromUnitVectors(new THREE.Vector3(0, -1, 0), dir);
  g.add(shadeGroup);

  // outer cone
  const outer = new THREE.Mesh(new THREE.CylinderGeometry(0.1, 0.335, 0.36, 48, 1, true), shadeOuter);
  outer.position.y = -0.175;
  outer.castShadow = true;
  shadeGroup.add(outer);

  // inner reflector
  const inner = new THREE.Mesh(new THREE.CylinderGeometry(0.092, 0.32, 0.35, 48, 1, true), shadeInner);
  inner.position.y = -0.178;
  shadeGroup.add(inner);

  // rolled rim
  const rim = torus(0.333, 0.012, shadeRim, { radialSeg: 10, tubularSeg: 64 });
  rim.rotation.x = Math.PI / 2;
  rim.position.y = -0.355;
  shadeGroup.add(rim);

  // top cap + finial
  const cap = cyl(0.115, 0.105, 0.055, graphite, { segments: 36 });
  cap.position.y = 0.02;
  shadeGroup.add(cap);
  const capRing = torus(0.107, 0.012, brass, { radialSeg: 10, tubularSeg: 40 });
  capRing.rotation.x = Math.PI / 2;
  capRing.position.y = 0.036;
  shadeGroup.add(capRing);
  const knob = sphere(0.035, brass, { widthSeg: 20, heightSeg: 14 });
  knob.position.y = 0.065;
  shadeGroup.add(knob);

  // vent slots around the top
  for (let i = 0; i < 10; i++) {
    const a = (i / 10) * Math.PI * 2;
    const vent = box(0.044, 0.035, 0.008, new THREE.MeshBasicMaterial({ color: 0x0a0c0e }), { castShadow: false });
    vent.position.set(Math.sin(a) * 0.128, 0.012, Math.cos(a) * 0.128);
    vent.rotation.y = a;
    shadeGroup.add(vent);
  }

  // warm bulb
  const bulbMat = new THREE.MeshBasicMaterial({ color: 0xfff1d4, toneMapped: false });
  const bulb = sphere(0.09, bulbMat, { castShadow: false, widthSeg: 28, heightSeg: 20 });
  bulb.position.y = -0.225;
  shadeGroup.add(bulb);
  const filament = torus(0.042, 0.009, new THREE.MeshBasicMaterial({ color: 0xfff6e3, toneMapped: false }), { radialSeg: 8, tubularSeg: 24 });
  filament.rotation.x = Math.PI / 2;
  filament.position.y = -0.27;
  shadeGroup.add(filament);

  const bulbGlow = addGlow(shadeGroup, 0xffc27a, [0, -0.24, 0], 1.55, 0.64, [
    [0, 'rgba(255,241,214,1)'],
    [0.18, 'rgba(255,208,146,0.78)'],
    [0.45, 'rgba(255,170,95,0.26)'],
    [1, 'rgba(255,160,80,0)'],
  ]);

  // halo flare slightly outside the shade
  const flare = addGlow(g, 0xffb66e, [Hj.x + dir.x * 0.3, Hj.y + dir.y * 0.3, Hj.z + dir.z * 0.3], 2.2, 0.11, [
    [0, 'rgba(255,225,180,0.8)'],
    [0.3, 'rgba(255,186,115,0.32)'],
    [1, 'rgba(255,170,95,0)'],
  ]);

  /* ---------------- world-space light cone ---------------- */
  g.updateMatrixWorld(true);
  const bulbWorld = new THREE.Vector3(0, -0.24, 0).applyMatrix4(shadeGroup.matrixWorld);
  const targetWorld = new THREE.Vector3(-2.3, 0.0, 0.14);
  // aim with the actual direction
  const dirW = targetWorld.clone().sub(bulbWorld).normalize();
  const beamStart = bulbWorld.clone().addScaledVector(dirW, 0.24);
  // The shaft ends on the desk plane instead of stabbing through it. A plain
  // additive cylinder read as a hard translucent sheet clipping objects when
  // the camera orbited; the shader below fades its silhouette toward the rim so
  // only a soft column of light remains, whatever the viewing angle.
  const tHit = Math.max(1.4, (0.015 - beamStart.y) / dirW.y);
  const beamLen = tHit * 0.985;
  const beamR = 0.3;
  const beamRBottom = beamR + (1.36 - beamR) * (beamLen / 2.8);
  const beamTex = canvasTexture(textCanvas(32, 256, (ctx, w, h) => {
    const gr = ctx.createLinearGradient(0, 0, 0, h);
    gr.addColorStop(0, 'rgba(255,214,158,0.5)');
    gr.addColorStop(0.16, 'rgba(255,198,130,0.3)');
    gr.addColorStop(0.48, 'rgba(255,180,108,0.12)');
    gr.addColorStop(0.8, 'rgba(255,170,95,0.035)');
    gr.addColorStop(1, 'rgba(255,170,95,0.0)');
    ctx.fillStyle = gr;
    ctx.fillRect(0, 0, w, h);
  }), { anisotropy: 4 });
  const beamGeo = new THREE.CylinderGeometry(beamR, beamRBottom, beamLen, 56, 1, true);
  const beamMat = new THREE.ShaderMaterial({
    uniforms: {
      uMap: { value: beamTex },
      uOpacity: { value: 0.62 },
      uColor: { value: new THREE.Color(0xfff1dc) },
    },
    vertexShader: `
      varying vec2 vUv;
      varying vec3 vNormalV;
      varying vec3 vViewV;
      void main() {
        vUv = uv;
        vec4 mv = modelViewMatrix * vec4(position, 1.0);
        vNormalV = normalize(normalMatrix * normal);
        vViewV = normalize(-mv.xyz);
        gl_Position = projectionMatrix * mv;
      }
    `,
    fragmentShader: `
      uniform sampler2D uMap;
      uniform float uOpacity;
      uniform vec3 uColor;
      varying vec2 vUv;
      varying vec3 vNormalV;
      varying vec3 vViewV;
      void main() {
        vec4 tex = texture2D(uMap, vUv);
        // Fade toward the cylinder silhouette: no hard sides when orbiting.
        float facing = abs(dot(normalize(vNormalV), normalize(vViewV)));
        float soft = smoothstep(0.0, 0.82, facing);
        soft = soft * soft * (3.0 - 2.0 * soft);
        float a = tex.a * soft * uOpacity;
        gl_FragColor = vec4(tex.rgb * uColor, a);
      }
    `,
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    side: THREE.DoubleSide,
    toneMapped: false,
  });
  const beam = new THREE.Mesh(beamGeo, beamMat);
  const beamCenter = beamStart.clone().addScaledVector(dirW, beamLen / 2);
  beam.position.copy(beamCenter);
  beam.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), dirW.clone().negate());
  beam.renderOrder = 5;
  beam.frustumCulled = false;
  parent.add(beam);

  /* ---------------- real lights ---------------- */
  const spot = new THREE.SpotLight(0xffb36e, 13.5, 12, 0.74, 0.9, 1.4);
  spot.position.copy(bulbWorld);
  spot.target.position.copy(targetWorld);
  spot.castShadow = true;
  spot.shadow.mapSize.set(1024, 1024);
  spot.shadow.camera.near = 0.25;
  spot.shadow.camera.far = 10;
  spot.shadow.bias = -0.00045;
  spot.shadow.normalBias = 0.018;
  spot.shadow.radius = 3.5;
  parent.add(spot);
  parent.add(spot.target);

  // gentle bounce from the lit desk back up toward mug/notebook
  const bounce = new THREE.PointLight(0xffa063, 0.55, 4.5, 2);
  bounce.position.set(-2.0, 0.8, 0.4);
  parent.add(bounce);

  /* ---------------- dust motes floating in the beam ---------------- */
  const rnd = mulberry32(90210);
  const N = 90;
  const positions = new Float32Array(N * 3);
  const seeds = [];
  for (let i = 0; i < N; i++) {
    const s = 0.12 + rnd() * 0.82;
    const radius = beamR + (beamRBottom - beamR) * s;
    const rr = Math.sqrt(rnd()) * radius * 0.72;
    const aa = rnd() * Math.PI * 2;
    const base = beamStart.clone().addScaledVector(dirW, s * beamLen);
    const perpA = new THREE.Vector3(0, 0, 1).cross(dirW).normalize();
    const perpB = dirW.clone().cross(perpA).normalize();
    const offset = perpA.multiplyScalar(Math.cos(aa) * rr).add(perpB.multiplyScalar(Math.sin(aa) * rr));
    base.add(offset);
    positions[i * 3] = base.x;
    positions[i * 3 + 1] = base.y;
    positions[i * 3 + 2] = base.z;
    seeds.push({ base: base.clone(), phase: rnd() * 10, speed: 0.15 + rnd() * 0.35, amp: 0.035 + rnd() * 0.085, size: 0.028 + rnd() * 0.05 });
  }
  const dustGeo = new THREE.BufferGeometry();
  dustGeo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  const dustMat = new THREE.PointsMaterial({
    color: 0xffd6a2,
    size: 0.035,
    map: glowTexture('#fff', '#fff0', 64),
    transparent: true,
    opacity: 0.62,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    sizeAttenuation: true,
    toneMapped: false,
  });
  const dust = new THREE.Points(dustGeo, dustMat);
  dust.frustumCulled = false;
  dust.renderOrder = 6;
  parent.add(dust);
  const posAttr = dustGeo.attributes.position;

  return {
    group: g,
    anchor: new THREE.Vector3(0.76, 2.16, 0.33),
    spot,
    update(time) {
      // living filament: tiny breathing + rare slow shimmer
      const breathe = 0.97 + 0.03 * Math.sin(time * 1.15) + 0.012 * Math.sin(time * 5.3);
      spot.intensity = 13.5 * breathe;
      bulbGlow.material.opacity = 0.58 + 0.06 * Math.sin(time * 1.15);
      dimpleGlow.material.opacity = 0.5 + 0.16 * Math.sin(time * 1.7);
      // drifting dust in the beam
      for (let i = 0; i < N; i++) {
        const sd = seeds[i];
        const t = time * sd.speed + sd.phase;
        posAttr.array[i * 3] = sd.base.x + Math.sin(t) * sd.amp + Math.sin(t * 0.43 + 1) * sd.amp * 0.8;
        posAttr.array[i * 3 + 1] = sd.base.y + Math.sin(t * 0.72 + 2.1) * sd.amp * 1.4 - ((time * 0.012 * (i % 5 + 1)) % 0.14);
        posAttr.array[i * 3 + 2] = sd.base.z + Math.cos(t * 0.83) * sd.amp;
      }
      posAttr.needsUpdate = true;
    },
  };
}
