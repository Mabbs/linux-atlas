import * as THREE from 'three';
import {
  RBox, cyl, torus, labelPlane, lightPool, addGlow, makeCanvas, canvasTexture,
  textCanvas, mulberry32, glowTexture,
} from '../utils.js';

/* Ceramic mug: steam = entropy. Also just a very good cup of coffee. */
export function buildMug(parent) {
  const g = new THREE.Group();
  g.name = 'mug';
  g.position.set(-2.88, 0, 1.0);
  g.rotation.y = 0.18;
  parent.add(g);

  /* ---------------- coaster ---------------- */
  const coasterMat = new THREE.MeshStandardMaterial({ color: 0x14201f, roughness: 0.74, metalness: 0.18 });
  const coaster = cyl(0.345, 0.355, 0.024, coasterMat, { segments: 48 });
  coaster.position.y = 0.012;
  g.add(coaster);
  const coasterRing = torus(0.33, 0.008, new THREE.MeshStandardMaterial({ color: 0xcaa15e, metalness: 0.9, roughness: 0.3 }), { radialSeg: 8, tubularSeg: 64 });
  coasterRing.rotation.x = Math.PI / 2;
  coasterRing.position.y = 0.025;
  g.add(coasterRing);
  // cork-like inner disc
  const cork = cyl(0.3, 0.3, 0.008, new THREE.MeshStandardMaterial({ color: 0x2a2320, roughness: 0.92 }), { segments: 40 });
  cork.position.y = 0.027;
  g.add(cork);

  /* ---------------- mug body (lathed ceramic) ---------------- */
  const ceramic = new THREE.MeshPhysicalMaterial({
    color: 0xf0e2cc,
    roughness: 0.34,
    metalness: 0.02,
    clearcoat: 0.55,
    clearcoatRoughness: 0.24,
    sheen: 0.3,
    sheenColor: new THREE.Color(0xffd7ac),
    side: THREE.DoubleSide,
  });

  const profile = [];
  // outer silhouette
  profile.push(new THREE.Vector2(0.0, 0.04));
  profile.push(new THREE.Vector2(0.15, 0.04));
  profile.push(new THREE.Vector2(0.198, 0.048));
  profile.push(new THREE.Vector2(0.22, 0.078));
  profile.push(new THREE.Vector2(0.232, 0.16));
  profile.push(new THREE.Vector2(0.244, 0.36));
  profile.push(new THREE.Vector2(0.252, 0.53));
  profile.push(new THREE.Vector2(0.25, 0.572));
  // rolled lip
  profile.push(new THREE.Vector2(0.247, 0.593));
  profile.push(new THREE.Vector2(0.235, 0.603));
  profile.push(new THREE.Vector2(0.221, 0.597));
  profile.push(new THREE.Vector2(0.214, 0.58));
  // inner wall
  profile.push(new THREE.Vector2(0.208, 0.54));
  profile.push(new THREE.Vector2(0.198, 0.36));
  profile.push(new THREE.Vector2(0.186, 0.14));
  profile.push(new THREE.Vector2(0.17, 0.095));
  profile.push(new THREE.Vector2(0.1, 0.082));
  profile.push(new THREE.Vector2(0.0, 0.08));
  const bodyGeo = new THREE.LatheGeometry(profile, 72);
  const body = new THREE.Mesh(bodyGeo, ceramic);
  body.castShadow = true;
  body.receiveShadow = true;
  g.add(body);

  /* ---------------- handle ---------------- */
  const handleCurve = new THREE.CatmullRomCurve3([
    new THREE.Vector3(0.218, 0.485, 0),
    new THREE.Vector3(0.34, 0.505, 0),
    new THREE.Vector3(0.435, 0.455, 0),
    new THREE.Vector3(0.468, 0.355, 0),
    new THREE.Vector3(0.455, 0.235, 0),
    new THREE.Vector3(0.385, 0.145, 0),
    new THREE.Vector3(0.265, 0.118, 0),
    new THREE.Vector3(0.215, 0.125, 0),
  ]);
  const handle = new THREE.Mesh(new THREE.TubeGeometry(handleCurve, 48, 0.038, 16, false), ceramic);
  handle.castShadow = true;
  handle.receiveShadow = true;
  g.add(handle);

  /* ---------------- coral stripes + mark ---------------- */
  const coral = new THREE.MeshStandardMaterial({ color: 0xe36e50, roughness: 0.44, metalness: 0.04 });
  for (const y of [0.445, 0.468]) {
    const r = 0.2455 + (y - 0.36) * 0.06;
    const stripe = torus(r, 0.0075, coral, { radialSeg: 8, tubularSeg: 72 });
    stripe.rotation.x = Math.PI / 2;
    stripe.position.y = y;
    stripe.castShadow = false;
    g.add(stripe);
  }
  // little "entropy" decal
  const decal = labelPlane((ctx, w, h) => {
    ctx.clearRect(0, 0, w, h);
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    // spark icon
    ctx.strokeStyle = '#b9553d';
    ctx.lineWidth = 6;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(w / 2, 22);
    ctx.lineTo(w / 2, 74);
    ctx.moveTo(w / 2 - 20, 36);
    ctx.lineTo(w / 2 + 20, 60);
    ctx.moveTo(w / 2 + 20, 36);
    ctx.lineTo(w / 2 - 20, 60);
    ctx.stroke();
    ctx.fillStyle = '#3e3a38';
    ctx.font = '700 46px "Space Grotesk", sans-serif';
    ctx.letterSpacing = '7px';
    ctx.fillText('ENTROPY', w / 2 + 3, 118);
    ctx.fillStyle = 'rgba(62,58,56,0.58)';
    ctx.font = '500 22px "JetBrains Mono", monospace';
    ctx.letterSpacing = '3px';
    ctx.fillText('FRESH RANDOMNESS', w / 2 + 2, 158);
  }, 512, 200, 0.3, 0.118, { opacity: 0.92 });
  decal.position.set(0, 0.31, 0.237);
  g.add(decal);

  /* ---------------- coffee surface ---------------- */
  const coffeeC = makeCanvas(384, 384);
  const cx = coffeeC.getContext('2d');
  const cg = cx.createRadialGradient(192, 192, 12, 192, 192, 192);
  cg.addColorStop(0, '#422313');
  cg.addColorStop(0.55, '#2e170d');
  cg.addColorStop(0.82, '#1e0e08');
  cg.addColorStop(0.9, '#6a3d22');
  cg.addColorStop(0.955, '#c18b55');
  cg.addColorStop(1, '#5a331d');
  cx.fillStyle = cg;
  cx.fillRect(0, 0, 384, 384);
  // crema swirls
  const rnd = mulberry32(33);
  for (let i = 0; i < 22; i++) {
    cx.strokeStyle = `rgba(220, 170, 110, ${0.04 + rnd() * 0.1})`;
    cx.lineWidth = 2 + rnd() * 7;
    cx.beginPath();
    const r = 28 + rnd() * 130;
    const a = rnd() * Math.PI * 2;
    cx.arc(192 + rnd() * 22 - 11, 192 + rnd() * 22 - 11, r, a, a + 0.6 + rnd() * 1.4);
    cx.stroke();
  }
  // specular-ish crescent highlight
  const hg = cx.createLinearGradient(80, 70, 260, 200);
  hg.addColorStop(0, 'rgba(255,225,190,0)');
  hg.addColorStop(0.45, 'rgba(255,225,190,0.18)');
  hg.addColorStop(1, 'rgba(255,225,190,0)');
  cx.fillStyle = hg;
  cx.beginPath();
  cx.ellipse(170, 148, 100, 45, -0.6, 0, Math.PI * 2);
  cx.fill();
  const coffeeTex = canvasTexture(coffeeC, { anisotropy: 8 });
  const coffee = new THREE.Mesh(
    new THREE.CircleGeometry(0.212, 56),
    new THREE.MeshStandardMaterial({ map: coffeeTex, roughness: 0.17, metalness: 0.1 })
  );
  coffee.rotation.x = -Math.PI / 2;
  coffee.position.y = 0.552;
  coffee.receiveShadow = true;
  g.add(coffee);

  // tiny warm reflection on coffee from lamp
  addGlow(g, 0xffc68d, [-0.05, 0.58, 0.03], 0.3, 0.07);

  /* ---------------- steam ---------------- */
  const steamGroup = new THREE.Group();
  g.add(steamGroup);
  const puffTex = canvasTexture(textCanvas(128, 128, (ctx, w, h) => {
    const gr = ctx.createRadialGradient(w / 2, h / 2, 2, w / 2, h / 2, w / 2);
    gr.addColorStop(0, 'rgba(255,244,228,0.6)');
    gr.addColorStop(0.35, 'rgba(255,230,200,0.26)');
    gr.addColorStop(1, 'rgba(255,220,180,0)');
    ctx.fillStyle = gr;
    ctx.fillRect(0, 0, w, h);
  }), { anisotropy: 4 });
  const puffs = [];
  const rnd2 = mulberry32(555);
  for (let i = 0; i < 20; i++) {
    const mat = new THREE.SpriteMaterial({
      map: puffTex,
      transparent: true,
      opacity: 0.1,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      toneMapped: false,
      color: i % 3 === 0 ? 0xffe2c2 : 0xfff4e4,
    });
    const sp = new THREE.Sprite(mat);
    sp.renderOrder = 8;
    steamGroup.add(sp);
    puffs.push({
      sp,
      phase: rnd2(),
      speed: 0.075 + rnd2() * 0.055,
      sway: 0.06 + rnd2() * 0.12,
      swaySpeed: 1.2 + rnd2() * 2.2,
      swayPhase: rnd2() * 8,
      baseX: (rnd2() - 0.5) * 0.16,
      baseZ: (rnd2() - 0.5) * 0.12,
      size: 0.14 + rnd2() * 0.18,
      peak: 0.06 + rnd2() * 0.065,
    });
  }

  return {
    group: g,
    anchor: new THREE.Vector3(0.08, 0.92, 0.05),
    update(time) {
      for (const p of puffs) {
        const a = (time * p.speed + p.phase) % 1;
        // ease upward, with gentle curl
        const y = 0.62 + a * 1.06;
        const drift = Math.sin(a * 5.2 + p.swayPhase + time * 0.35) * p.sway * (0.3 + a * 1.5);
        p.sp.position.set(p.baseX * (0.6 + a * 1.8) + drift, y, p.baseZ + Math.cos(a * 4.4 + p.swayPhase) * p.sway * 0.7);
        const s = p.size * (0.5 + a * 1.9);
        p.sp.scale.set(s * 0.76, s, 1);
        // fade in near the cup, peak, fade out high
        const fade = Math.sin(Math.min(1, a * 1.15) * Math.PI);
        p.sp.material.opacity = fade * p.peak * (1 - a * 0.35);
        p.sp.material.rotation = Math.sin(time * 0.3 + p.phase * 9) * 0.35;
      }
    },
  };
}
