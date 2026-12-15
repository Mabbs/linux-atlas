import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { EffectComposer } from 'three/examples/jsm/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/examples/jsm/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/examples/jsm/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/examples/jsm/postprocessing/OutputPass.js';
import { buildWorld } from './world.js';
import { clamp, easeInOutCubic } from './utils.js';

export class Stage {
  constructor(canvas) {
    this.canvas = canvas;
    this.renderer = new THREE.WebGLRenderer({
      canvas,
      antialias: true,
      alpha: false,
      powerPreference: 'high-performance',
      stencil: false,
    });
    this.baseDpr = Math.min(window.devicePixelRatio || 1, 1.5);
    // Integrated/software GPUs start a little below native internally; the UI
    // stays native resolution. Adaptive sampling then fine-tunes from here.
    let gpuName = '';
    try {
      const gl = this.renderer.getContext();
      const dbg = gl.getExtension('WEBGL_debug_renderer_info');
      gpuName = dbg ? String(gl.getParameter(dbg.UNMASKED_RENDERER_WEBGL)) : '';
    } catch { /* keep defaults */ }
    this.gpuName = gpuName;
    this.weakGpu = /(Intel|KBL|UHD|HD Graphics|llvmpipe|SwiftShader|Software)/i.test(gpuName) && !/(Arc|Iris Xe)/i.test(gpuName);
    this.renderScale = this.weakGpu ? 0.62 : 1; // adaptive internal resolution multiplier
    this.qualityLocked = false;
    this._perf = { acc: 0, frames: 0, highStreak: 0 };
    if (this.weakGpu) document.body.classList.add('is-lowfx');
    this.dpr = this.baseDpr * this.renderScale;
    this.renderer.setPixelRatio(this.dpr);
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.04;
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    // The set is static for shadow purposes (moving parts don't cast), so we
    // render the shadow atlas once and reuse it every frame.
    this.renderer.shadowMap.autoUpdate = false;
    this.renderer.shadowMap.needsUpdate = true;

    this.scene = new THREE.Scene();
    this.camera = new THREE.PerspectiveCamera(31, 1, 0.1, 90);
    this.world = buildWorld(this.scene);

    this.controls = new OrbitControls(this.camera, canvas);
    this.controls.enableDamping = true;
    this.controls.dampingFactor = 0.065;
    this.controls.enablePan = false;
    this.controls.rotateSpeed = 0.52;
    this.controls.zoomSpeed = 0.62;
    this.controls.minDistance = 2.4;
    this.controls.maxDistance = 17;
    this.controls.minPolarAngle = 0.42;
    this.controls.maxPolarAngle = 1.52;
    this.controls.minAzimuthAngle = -0.95;
    this.controls.maxAzimuthAngle = 1.05;
    this.controls.target.set(0, 0.8, 0);

    this.composer = new EffectComposer(this.renderer);
    this.composer.setPixelRatio(this.dpr);
    this.renderPass = new RenderPass(this.scene, this.camera);
    this.composer.addPass(this.renderPass);
    this.bloom = new UnrealBloomPass(new THREE.Vector2(1, 1), 0.46, 0.62, 0.8);
    this.composer.addPass(this.bloom);
    this.outputPass = new OutputPass();
    this.composer.addPass(this.outputPass);

    // view-offset (lens shift) for composing the scene next to UI panels
    this.width = 1;
    this.height = 1;
    this.shiftX = 0;
    this.shiftY = 0;
    this.targetShiftX = 0;
    this.targetShiftY = 0;

    // camera flight
    this.flight = null;
    this.idleLook = null;
    this._onPointerDown = () => {
      if (this.flight) {
        this.flight = null;
        this.controls.enabled = true;
      }
    };
    canvas.addEventListener('pointerdown', this._onPointerDown, { capture: true });
    this.controls.addEventListener('start', () => {
      if (this.flight) {
        this.flight = null;
        this.controls.enabled = true;
      }
    });

    this.raycaster = new THREE.Raycaster();
    this.ndc = new THREE.Vector2();
    this.pickTargets = [];
    this._setupPickTargets();

    this.resize();
    window.addEventListener('resize', () => this.resize());
  }

  _setupPickTargets() {
    const w = this.world;
    const map = [
      ['terminal', w.objects.monitor.group],
      ['terminal', w.root.getObjectByName('keyboard')],
      ['kernel', w.objects.tower.group],
      ['gateway', w.objects.gateway.group],
      ['blog', w.objects.notebook.group],
      ['hostfs', w.objects.drive.group],
      ['p2p', w.objects.walkies.group],
      ['vless', w.objects.portal.group],
      ['status', w.objects.statuspod.group],
      ['isolation', w.objects.lamp.group],
      ['entropy', w.objects.mug.group],
    ];
    this.pickTargets = [];
    for (const [station, root] of map) {
      if (!root) continue;
      root.traverse((o) => {
        o.userData.station = station;
        if (o.isMesh) this.pickTargets.push(o);
      });
    }
  }

  setSize(w, h) {
    this.width = w;
    this.height = h;
    this.renderer.setSize(w, h, false);
    this.composer.setSize(w, h);
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
  }

  resize() {
    const w = window.innerWidth;
    const h = window.innerHeight;
    this.setSize(w, h);
  }

  /* Internal render resolution multiplier. Lowering it is the cheapest way to
   * keep orbiting smooth on integrated GPUs; DOM text and the UI stay native. */
  applyRenderScale() {
    const pr = this.baseDpr * this.renderScale;
    this.dpr = pr;
    this.renderer.setPixelRatio(pr);
    if (this.composer) {
      this.composer.setPixelRatio(pr);
      this.renderer.setSize(this.width, this.height, false);
      this.composer.setSize(this.width, this.height);
    }
  }

  setRenderScale(scale) {
    const s = Math.max(0.5, Math.min(1, scale));
    if (Math.abs(s - this.renderScale) < 0.001) return;
    this.renderScale = s;
    this.applyRenderScale();
    document.body.classList.toggle('is-lowfx', s <= 0.74);
  }

  lockQuality(scale = 1) {
    this.qualityLocked = true;
    this.setRenderScale(scale);
  }

  /* Called every animation frame with the *unclamped* wall-clock delta.
   * Two seconds after boot, watch 1.5 s windows; step down until we clear
   * ~24 fps (or hit the floor), and allow a slow climb back if there is headroom. */
  sampleFrame(realDt, elapsed) {
    if (this.qualityLocked || elapsed < 3.0 || realDt > 0.35) return;
    const p = this._perf;
    p.acc += realDt;
    p.frames += 1;
    if (p.acc < 1.5) return;
    const fps = p.frames / p.acc;
    p.acc = 0;
    p.frames = 0;
    if (fps < 25 && this.renderScale > 0.501) {
      p.highStreak = 0;
      const step = fps < 14 ? 0.72 : fps < 20 ? 0.82 : 0.9;
      this.setRenderScale(Math.max(0.5, this.renderScale * step));
    } else if (fps > 54 && this.renderScale < 0.999) {
      p.highStreak += 1;
      if (p.highStreak >= 3) {
        p.highStreak = 0;
        this.setRenderScale(Math.min(1, this.renderScale * 1.12));
      }
    } else {
      p.highStreak = 0;
    }
  }

  setShift(x, y = 0) {
    this.targetShiftX = x;
    this.targetShiftY = y;
  }

  applyPoseNow(pose) {
    const p = Array.isArray(pose.pos) ? new THREE.Vector3(...pose.pos) : pose.pos.clone();
    const t = Array.isArray(pose.target) ? new THREE.Vector3(...pose.target) : pose.target.clone();
    this.camera.position.copy(p);
    this.controls.target.copy(t);
    if (pose.fov) {
      this.camera.fov = pose.fov;
      this.camera.updateProjectionMatrix();
    }
    this.controls.update();
  }

  flyTo(pose, duration = 1.45) {
    const endPos = Array.isArray(pose.pos) ? new THREE.Vector3(...pose.pos) : pose.pos.clone();
    const endTarget = Array.isArray(pose.target) ? new THREE.Vector3(...pose.target) : pose.target.clone();
    const startPos = this.camera.position.clone();
    const startTarget = this.controls.target.clone();
    const startFov = this.camera.fov;
    const endFov = pose.fov ?? 31;
    this.flight = {
      startPos, startTarget, endPos, endTarget, startFov, endFov,
      elapsed: 0, duration: Math.max(0.01, duration),
    };
    this.controls.enabled = false;
  }

  cancelFlight() {
    if (!this.flight) return;
    this.flight = null;
    this.controls.enabled = true;
  }

  update(dt) {
    // lens shift easing
    const k = 1 - Math.exp(-dt * 6.5);
    this.shiftX += (this.targetShiftX - this.shiftX) * k;
    this.shiftY += (this.targetShiftY - this.shiftY) * k;
    if (Math.abs(this.shiftX) < 0.03) this.shiftX = 0;
    if (Math.abs(this.shiftY) < 0.03) this.shiftY = 0;
    this.camera.setViewOffset(this.width, this.height, this.shiftX, this.shiftY, this.width, this.height);

    if (this.flight) {
      const f = this.flight;
      f.elapsed += dt;
      const u = clamp(f.elapsed / f.duration, 0, 1);
      const e = easeInOutCubic(u);
      this.camera.position.lerpVectors(f.startPos, f.endPos, e);
      // gentle arc in y for a sense of deliberate motion
      const arc = Math.sin(Math.PI * e) * (f.endPos.distanceTo(f.startPos) > 1.5 ? 0.28 : 0.05);
      this.camera.position.y += arc;
      this.controls.target.lerpVectors(f.startTarget, f.endTarget, e);
      this.camera.fov = f.startFov + (f.endFov - f.startFov) * e;
      this.camera.lookAt(this.controls.target);
      this.camera.updateProjectionMatrix();
      if (u >= 1) {
        this.flight = null;
        this.controls.enabled = true;
        this.controls.update();
      }
    } else {
      this.controls.update();
    }
  }

  render() {
    this.composer.render();
  }

  /* Pick a station under the pointer. Returns station id or null. */
  pick(clientX, clientY) {
    const rect = this.canvas.getBoundingClientRect();
    this.ndc.x = ((clientX - rect.left) / rect.width) * 2 - 1;
    this.ndc.y = -((clientY - rect.top) / rect.height) * 2 + 1;
    this.raycaster.setFromCamera(this.ndc, this.camera);
    const hits = this.raycaster.intersectObjects(this.pickTargets, false);
    for (const hit of hits) {
      if (hit.object.userData.station) return hit.object.userData.station;
    }
    return null;
  }

  /* Project a world-space anchor to CSS pixels (already includes lens shift). */
  project(worldVec, out = {}) {
    const v = worldVec.clone().project(this.camera);
    out.x = (v.x * 0.5 + 0.5) * this.width;
    out.y = (-v.y * 0.5 + 0.5) * this.height;
    out.z = v.z;
    out.visible = v.z > -1 && v.z < 1 && out.x > -80 && out.x < this.width + 80 && out.y > -80 && out.y < this.height + 80;
    return out;
  }
}
