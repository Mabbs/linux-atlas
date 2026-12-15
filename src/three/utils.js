import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';

/* ------------------------------------------------------------------ */
/*  Deterministic randomness + canvas helpers                          */
/* ------------------------------------------------------------------ */

export function mulberry32(seed) {
  let a = seed >>> 0;
  return function () {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function makeCanvas(w, h) {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  return c;
}

export function roundRect(ctx, x, y, w, h, r) {
  const rr = Math.min(r, w / 2, h / 2);
  ctx.beginPath();
  ctx.moveTo(x + rr, y);
  ctx.arcTo(x + w, y, x + w, y + h, rr);
  ctx.arcTo(x + w, y + h, x, y + h, rr);
  ctx.arcTo(x, y + h, x, y, rr);
  ctx.arcTo(x, y, x + w, y, rr);
  ctx.closePath();
}

export function canvasTexture(canvas, opts = {}) {
  const t = new THREE.CanvasTexture(canvas);
  t.colorSpace = opts.srgb === false ? THREE.NoColorSpace : THREE.SRGBColorSpace;
  t.anisotropy = opts.anisotropy ?? 8;
  t.wrapS = opts.wrapS ?? THREE.ClampToEdgeWrapping;
  t.wrapT = opts.wrapT ?? THREE.ClampToEdgeWrapping;
  if (opts.repeat) t.repeat.set(opts.repeat[0], opts.repeat[1]);
  t.minFilter = opts.minFilter ?? THREE.LinearMipmapLinearFilter;
  t.magFilter = THREE.LinearFilter;
  t.generateMipmaps = opts.mipmaps !== false;
  t.needsUpdate = true;
  return t;
}

export function textCanvas(w, h, draw) {
  const c = makeCanvas(w, h);
  const ctx = c.getContext('2d');
  draw(ctx, w, h);
  return c;
}

/* Build a small transparent plane carrying a canvas-drawn label. */
export function labelPlane(draw, w, h, pw, ph, opts = {}) {
  const c = textCanvas(w, h, draw);
  const t = canvasTexture(c, { anisotropy: 8 });
  const mat = new THREE.MeshBasicMaterial({
    map: t,
    transparent: true,
    depthWrite: false,
    toneMapped: false,
    opacity: opts.opacity ?? 1,
    blending: opts.blending ?? THREE.NormalBlending,
    side: opts.side ?? THREE.FrontSide,
  });
  const mesh = new THREE.Mesh(new THREE.PlaneGeometry(pw, ph), mat);
  mesh.renderOrder = opts.renderOrder ?? 2;
  return mesh;
}

/* ------------------------------------------------------------------ */
/*  Geometry + material shortcuts                                      */
/* ------------------------------------------------------------------ */

export function RBox(w, h, d, r, mat, opts = {}) {
  const geo = new RoundedBoxGeometry(w, h, d, opts.seg ?? 3, Math.min(r, w / 2, h / 2, d / 2) * 0.999);
  const m = new THREE.Mesh(geo, mat);
  m.castShadow = opts.castShadow ?? true;
  m.receiveShadow = opts.receiveShadow ?? true;
  return m;
}

export function box(w, h, d, mat, opts = {}) {
  const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat);
  m.castShadow = opts.castShadow ?? true;
  m.receiveShadow = opts.receiveShadow ?? true;
  return m;
}

export function cyl(rt, rb, h, mat, opts = {}) {
  const m = new THREE.Mesh(new THREE.CylinderGeometry(rt, rb, h, opts.segments ?? 32, 1, opts.open ?? false), mat);
  m.castShadow = opts.castShadow ?? true;
  m.receiveShadow = opts.receiveShadow ?? true;
  return m;
}

export function sphere(r, mat, opts = {}) {
  const m = new THREE.Mesh(new THREE.SphereGeometry(r, opts.widthSeg ?? 24, opts.heightSeg ?? 16), mat);
  m.castShadow = opts.castShadow ?? true;
  m.receiveShadow = opts.receiveShadow ?? true;
  return m;
}

export function torus(r, tube, mat, opts = {}) {
  const m = new THREE.Mesh(
    new THREE.TorusGeometry(r, tube, opts.radialSeg ?? 16, opts.tubularSeg ?? 64, opts.arc ?? Math.PI * 2),
    mat
  );
  m.castShadow = opts.castShadow ?? true;
  m.receiveShadow = opts.receiveShadow ?? true;
  return m;
}

const _up = new THREE.Vector3(0, 1, 0);
export function cylinderBetween(a, b, radius, mat, opts = {}) {
  const va = a.isVector3 ? a : new THREE.Vector3(...a);
  const vb = b.isVector3 ? b : new THREE.Vector3(...b);
  const dir = vb.clone().sub(va);
  const len = dir.length();
  const m = new THREE.Mesh(new THREE.CylinderGeometry(opts.rTop ?? radius, opts.rBottom ?? radius, len, opts.seg ?? 14, 1, false), mat);
  m.position.copy(va).addScaledVector(dir, 0.5);
  m.quaternion.setFromUnitVectors(_up, dir.clone().normalize());
  m.castShadow = opts.castShadow ?? true;
  m.receiveShadow = opts.receiveShadow ?? true;
  return m;
}

export function tube(points, radius, mat, opts = {}) {
  const curve = new THREE.CatmullRomCurve3(points.map((p) => (p.isVector3 ? p : new THREE.Vector3(...p))));
  const geo = new THREE.TubeGeometry(curve, opts.segments ?? 64, radius, opts.radialSegments ?? 10, false);
  const m = new THREE.Mesh(geo, mat);
  m.castShadow = opts.castShadow ?? true;
  m.receiveShadow = opts.receiveShadow ?? true;
  m.userData.curve = curve;
  return m;
}

export function setShadow(obj, cast = true, receive = true) {
  obj.traverse((o) => {
    if (o.isMesh) {
      o.castShadow = cast;
      o.receiveShadow = receive;
    }
  });
  return obj;
}

/* Add a group and return it for fluent construction. */
export function group(name, parent, pos = [0, 0, 0], rot = [0, 0, 0]) {
  const g = new THREE.Group();
  g.name = name;
  g.position.set(...pos);
  g.rotation.set(...rot);
  if (parent) parent.add(g);
  return g;
}

export function vec(a) {
  return Array.isArray(a) ? new THREE.Vector3(...a) : a.clone();
}

export const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
export const lerp = (a, b, t) => a + (b - a) * t;
export const smoothstep = (a, b, v) => {
  const t = clamp((v - a) / (b - a), 0, 1);
  return t * t * (3 - 2 * t);
};
export const easeInOutCubic = (t) => (t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2);
export const easeOutExpo = (t) => (t >= 1 ? 1 : 1 - Math.pow(2, -10 * t));

/* Soft radial glow alpha texture used by sprites / light pools. */
export function glowTexture(inner = 'rgba(255,255,255,1)', outer = 'rgba(255,255,255,0)', size = 256, stops = null) {
  return canvasTexture(
    textCanvas(size, size, (ctx) => {
      const g = ctx.createRadialGradient(size / 2, size / 2, 0, size / 2, size / 2, size / 2);
      if (stops) stops.forEach(([p, c]) => g.addColorStop(p, c));
      else {
        g.addColorStop(0, inner);
        g.addColorStop(1, outer);
      }
      ctx.fillStyle = g;
      ctx.fillRect(0, 0, size, size);
    }),
    { alpha: true }
  );
}

export function softSprite(color, size = 1, opacity = 0.6, stops = null) {
  const tex = glowTexture('#fff', '#fff0', 256, stops);
  const mat = new THREE.SpriteMaterial({
    map: tex,
    color,
    transparent: true,
    opacity,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    toneMapped: false,
  });
  const s = new THREE.Sprite(mat);
  s.scale.set(size, size, 1);
  return s;
}

export function addGlow(parent, color, pos, size, opacity = 0.6, stops = null) {
  const s = softSprite(color, size, opacity, stops);
  s.position.set(...pos);
  parent.add(s);
  return s;
}

/* Fixed-orientation additive glow quad. Unlike a billboard Sprite, this stays
 * parallel to the surface it decorates; orbiting the camera can never make its
 * plane cut through the mesh and draw a hard depth-test seam. */
export function glowPlane(color, w, h, opacity = 0.35, stops = null) {
  const tex = glowTexture('#fff', '#fff0', 256, stops);
  const mat = new THREE.MeshBasicMaterial({
    map: tex,
    color,
    transparent: true,
    opacity,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    toneMapped: false,
    fog: false,
  });
  const m = new THREE.Mesh(new THREE.PlaneGeometry(w, h), mat);
  m.renderOrder = 2;
  m.castShadow = false;
  m.receiveShadow = false;
  return m;
}

/* A horizontal additive light pool laid on the desk (fake bounced light). */
export function lightPool(color, w, d, opacity = 0.35) {
  const tex = glowTexture('#fff', '#fff0', 256);
  const mat = new THREE.MeshBasicMaterial({
    map: tex,
    color,
    transparent: true,
    opacity,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    toneMapped: false,
  });
  const m = new THREE.Mesh(new THREE.PlaneGeometry(w, d), mat);
  m.rotation.x = -Math.PI / 2;
  m.position.y = 0.006;
  m.renderOrder = 1;
  return m;
}

/* Build a canvas texture from a draw callback and return a basic plane. */
export function canvasPlane(draw, w, h, pw, ph, opts = {}) {
  const c = textCanvas(w, h, draw);
  const t = canvasTexture(c, { anisotropy: opts.anisotropy ?? 8 });
  const mat = new THREE.MeshBasicMaterial({
    map: t,
    transparent: opts.transparent ?? false,
    depthWrite: opts.depthWrite ?? true,
    toneMapped: opts.toneMapped ?? true,
    opacity: opts.opacity ?? 1,
    side: opts.side ?? THREE.FrontSide,
    blending: opts.blending ?? THREE.NormalBlending,
  });
  return new THREE.Mesh(new THREE.PlaneGeometry(pw, ph), mat);
}

export function disposeTree(obj) {
  if (!obj) return;
  obj.traverse((o) => {
    if (o.isMesh) {
      o.geometry?.dispose?.();
      const mats = Array.isArray(o.material) ? o.material : [o.material];
      for (const m of mats) {
        if (!m) continue;
        for (const k of Object.keys(m)) {
          const v = m[k];
          if (v && v.isTexture) v.dispose?.();
        }
        m.dispose?.();
      }
    }
  });
}
