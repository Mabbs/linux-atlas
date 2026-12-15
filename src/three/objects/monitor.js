import * as THREE from 'three';
import { RBox, cyl, sphere, group, labelPlane, lightPool, glowTexture, glowPlane, canvasTexture, textCanvas } from '../utils.js';
import { createTerminalScreen } from '../screen.js';

/* The centrepiece: a frameless studio display, slightly tilted back. */
export function buildMonitor(parent) {
  const g = new THREE.Group();
  g.name = 'monitor';
  g.position.set(0.28, 0, -1.06);
  parent.add(g);

  const metal = new THREE.MeshPhysicalMaterial({ color: 0x1a1e25, metalness: 0.86, roughness: 0.3, clearcoat: 0.22, clearcoatRoughness: 0.35 });
  const metalLight = new THREE.MeshStandardMaterial({ color: 0x2b3038, metalness: 0.85, roughness: 0.28 });
  const blackGlass = new THREE.MeshPhysicalMaterial({ color: 0x030507, metalness: 0.4, roughness: 0.12, clearcoat: 0.9, clearcoatRoughness: 0.1 });
  const warmMetal = new THREE.MeshStandardMaterial({ color: 0xcaa15e, metalness: 0.9, roughness: 0.3 });

  /* ---------------- base + neck ---------------- */
  const base = RBox(1.16, 0.055, 0.64, 0.05, metal, { seg: 4 });
  base.position.set(0, 0.03, 0.06);
  g.add(base);
  const baseEdge = RBox(1.02, 0.014, 0.02, 0.007, warmMetal);
  baseEdge.position.set(0, 0.056, 0.365);
  g.add(baseEdge);

  // two hinge cheeks
  for (const sx of [-1, 1]) {
    const cheek = RBox(0.075, 0.26, 0.2, 0.03, metalLight, { seg: 3 });
    cheek.position.set(sx * 0.155, 0.17, 0.005);
    cheek.rotation.x = -0.12;
    g.add(cheek);
  }
  const neck = RBox(0.215, 0.66, 0.105, 0.045, metal, { seg: 4 });
  neck.position.set(0, 0.4, -0.06);
  neck.rotation.x = -0.11;
  g.add(neck);

  // hinge barrel
  const hinge = cyl(0.064, 0.064, 0.36, metalLight, { segments: 28 });
  hinge.rotation.z = Math.PI / 2;
  hinge.position.set(0, 0.135, 0.0);
  g.add(hinge);
  // tiny brass ring accents on hinge
  for (const sx of [-1, 1]) {
    const ring = cyl(0.068, 0.068, 0.018, warmMetal, { segments: 28 });
    ring.rotation.z = Math.PI / 2;
    ring.position.set(sx * 0.18, 0.135, 0.0);
    g.add(ring);
  }

  // optional subtle backlight cable peeking from the neck
  const cableMat = new THREE.MeshStandardMaterial({ color: 0xb96b46, roughness: 0.62 });
  const cable = new THREE.Mesh(
    new THREE.TubeGeometry(new THREE.CatmullRomCurve3([
      new THREE.Vector3(-0.06, 0.1, -0.2),
      new THREE.Vector3(-0.25, 0.035, -0.32),
      new THREE.Vector3(-0.75, 0.022, -0.42),
      new THREE.Vector3(-1.2, 0.02, -0.34),
    ]), 32, 0.018, 8, false),
    cableMat
  );
  cable.castShadow = true;
  g.add(cable);

  /* ---------------- display head (tilted) ---------------- */
  const head = new THREE.Group();
  head.position.set(0, 1.56, 0.01);
  head.rotation.x = -0.055;
  g.add(head);

  // rear spine panel to thicken the silhouette
  const backSpine = RBox(1.9, 1.12, 0.08, 0.06, metal, { seg: 4 });
  backSpine.position.set(0, 0, -0.075);
  head.add(backSpine);

  // main unibody shell
  const casing = RBox(2.78, 1.73, 0.115, 0.075, metal, { seg: 8 });
  casing.position.set(0, 0, 0);
  head.add(casing);

  // thin warm bezel accent along the bottom
  const bottomTrim = RBox(2.6, 0.016, 0.016, 0.008, new THREE.MeshStandardMaterial({ color: 0x1e222a, metalness: 0.8, roughness: 0.3, emissive: 0xffb45e, emissiveIntensity: 0.5 }), { castShadow: false });
  bottomTrim.position.set(0, -0.873, 0.051);
  head.add(bottomTrim);

  // glossy black glass face
  const face = RBox(2.63, 1.585, 0.028, 0.032, blackGlass, { seg: 3, castShadow: false });
  face.position.set(0, 0.005, 0.056);
  head.add(face);

  // active display
  const screen = createTerminalScreen();
  const SW = 2.5;
  const SH = 1.5;
  const screenMat = new THREE.MeshBasicMaterial({ map: screen.texture, toneMapped: false, color: 0xffffff });
  const screenMesh = new THREE.Mesh(new THREE.PlaneGeometry(SW, SH), screenMat);
  screenMesh.position.set(0, 0.008, 0.0715);
  screenMesh.renderOrder = 1;
  head.add(screenMesh);

  // subtle emissive border around the active area
  const frameMat = new THREE.MeshBasicMaterial({ color: 0x1b3a35, toneMapped: false });
  const frame = new THREE.Mesh(new THREE.PlaneGeometry(SW + 0.025, SH + 0.025), frameMat);
  frame.position.set(0, 0.008, 0.071);
  head.add(frame);

  // curved glass glare: a very faint diagonal reflection that catches the halo
  const glareC = textCanvas(512, 512, (ctx, w, h) => {
    ctx.clearRect(0, 0, w, h);
    const g1 = ctx.createLinearGradient(0, 0, w, h * 0.7);
    g1.addColorStop(0, 'rgba(255,255,255,0.0)');
    g1.addColorStop(0.36, 'rgba(190,235,255,0.055)');
    g1.addColorStop(0.47, 'rgba(255,235,210,0.10)');
    g1.addColorStop(0.52, 'rgba(190,235,255,0.03)');
    g1.addColorStop(0.62, 'rgba(255,255,255,0.0)');
    ctx.fillStyle = g1;
    ctx.fillRect(0, 0, w, h);
    const g2 = ctx.createLinearGradient(0, h, w * 0.7, 0);
    g2.addColorStop(0, 'rgba(255,180,100,0)');
    g2.addColorStop(0.55, 'rgba(255,190,120,0.06)');
    g2.addColorStop(1, 'rgba(255,190,120,0)');
    ctx.fillStyle = g2;
    ctx.fillRect(0, 0, w, h);
  });
  const glare = new THREE.Mesh(
    new THREE.PlaneGeometry(SW, SH),
    new THREE.MeshBasicMaterial({ map: canvasTexture(glareC), transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, toneMapped: false, opacity: 0.36 })
  );
  glare.position.set(0, 0.008, 0.073);
  glare.renderOrder = 2;
  head.add(glare);

  // webcam pinhole
  const camRing = cyl(0.022, 0.022, 0.01, metal, { segments: 20 });
  camRing.rotation.x = Math.PI / 2;
  camRing.position.set(0, 0.803, 0.069);
  head.add(camRing);
  const camLens = sphere(0.013, new THREE.MeshBasicMaterial({ color: 0x0a1a2b, toneMapped: false }), { castShadow: false });
  camLens.position.set(0, 0.803, 0.076);
  head.add(camLens);
  const camGlint = glowPlane(0x65bfff, 0.075, 0.075, 0.6);
  camGlint.position.set(0.003, 0.806, 0.084);
  head.add(camGlint);

  // chin wordmark + LED
  const logo = labelPlane((ctx, w, h) => {
    ctx.clearRect(0, 0, w, h);
    ctx.textBaseline = 'middle';
    ctx.textAlign = 'center';
    ctx.fillStyle = '#eadcc3';
    ctx.font = '700 36px "Space Grotesk", sans-serif';
    ctx.letterSpacing = '9px';
    ctx.fillText('MAYX // LINUX', w / 2, h * 0.48);
    ctx.fillStyle = 'rgba(234,220,195,0.45)';
    ctx.font = '500 16px "JetBrains Mono", monospace';
    ctx.letterSpacing = '5px';
    ctx.fillText('W A S M   M A C H I N E   0 0 1', w / 2, h * 0.82);
  }, 1024, 128, 0.98, 0.122, { opacity: 0.94 });
  logo.position.set(0, -0.792, 0.072);
  head.add(logo);

  const ledMat = new THREE.MeshBasicMaterial({ color: 0x8bffe0, toneMapped: false });
  const led = sphere(0.012, ledMat, { castShadow: false });
  led.position.set(1.05, -0.793, 0.073);
  head.add(led);
  const ledGlow = glowPlane(0x7dffe2, 0.18, 0.18, 0.66);
  ledGlow.position.set(1.05, -0.793, 0.085);
  head.add(ledGlow);

  // temperature info dot on the left of the chin (subtle)
  const chinLeft = labelPlane((ctx, w, h) => {
    ctx.clearRect(0, 0, w, h);
    ctx.fillStyle = 'rgba(234,220,195,0.42)';
    ctx.font = '500 24px "JetBrains Mono", monospace';
    ctx.textBaseline = 'middle';
    ctx.letterSpacing = '4px';
    ctx.fillText('DISPLAY 01 / HVC0', 4, h / 2 + 1);
  }, 512, 64, 0.62, 0.078, { opacity: 0.9 });
  chinLeft.position.set(-0.86, -0.793, 0.072);
  head.add(chinLeft);

  /* ---------------- glow + light spill ---------------- */
  // A soft cyan-teal bloom behind the display. This used to be a 3.6-unit
  // billboard Sprite: as soon as the camera orbited, the billboard tilted
  // through the screen/casing and its depth-tested intersection drew a hard
  // diagonal band across the terminal. A fixed plane parallel to the screen
  // gives the same back-halo and can never cut the model.
  const monitorHalo = glowPlane(0x45e7cd, 4.3, 3.5, 0.16, [
    [0, 'rgba(220,255,246,0.95)'],
    [0.36, 'rgba(140,250,232,0.46)'],
    [0.72, 'rgba(70,225,200,0.12)'],
    [1, 'rgba(40,180,170,0)'],
  ]);
  monitorHalo.position.set(0, 0, -0.16);
  monitorHalo.renderOrder = 0;
  head.add(monitorHalo);
  const spill = lightPool(0x55ead0, 3.2, 1.9, 0.095);
  spill.position.set(0, 0.009, 0.47);
  g.add(spill);
  const warmSpill = lightPool(0xffaf70, 2.2, 1.2, 0.055);
  warmSpill.position.set(-0.45, 0.011, 0.55);
  g.add(warmSpill);

  // soft blue glow on the back wall from the halo
  const screenLight = new THREE.PointLight(0x63f1d5, 6.0, 5.8, 2);
  screenLight.position.set(0, 1.55, 0.85);
  g.add(screenLight);

  // subtle pulsing of the LED
  let screenTexUpdateClock = 0;
  return {
    group: g,
    head,
    screen,
    anchor: new THREE.Vector3(-1.02, 2.34, 0.06),
    update(time) {
      screen.update(time);
      const pulse = 0.82 + 0.18 * Math.sin(time * 1.8);
      ledMat.color.setRGB(0.55 * pulse + 0.2, 0.95 * pulse + 0.05, 0.82 * pulse + 0.05);
      camGlint.material.opacity = 0.42 + 0.16 * Math.sin(time * 0.9 + 1.2);
    },
  };
}
