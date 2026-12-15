import '@fontsource-variable/space-grotesk/index.css';
import '@fontsource-variable/jetbrains-mono/index.css';
import '@fontsource/instrument-serif/latin-400.css';
import '@fontsource/instrument-serif/latin-400-italic.css';
import './style.css';
import { Stage } from './three/stage.js';
import { STATIONS, STATION_BY_ID, CAMERA_POSES } from './data/stations.js';
import { ATLAS_SECTIONS, buildAtlasHTML } from './ui/atlas.js';
import { mountWidget } from './ui/widgets.js';

/* ------------------------------------------------------------------ */
/*  Boot: fonts, stage, DOM references                                 */
/* ------------------------------------------------------------------ */
await Promise.all([
  document.fonts.load('600 40px "Space Grotesk"'),
  document.fonts.load('700 40px "Space Grotesk"'),
  document.fonts.load('500 24px "Space Grotesk"'),
  document.fonts.load('600 24px "JetBrains Mono"'),
  document.fonts.load('500 24px "JetBrains Mono"'),
  document.fonts.load('italic 400 48px "Instrument Serif"'),
  document.fonts.load('400 48px "Instrument Serif"'),
]).catch(() => {});
await document.fonts.ready;

const $ = (sel, root = document) => root.querySelector(sel);
const $$ = (sel, root = document) => Array.from(root.querySelectorAll(sel));
const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

const canvas = $('#stage');
const body = document.body;
const loader = $('#loader');
const hero = $('#hero');
const panel = $('#panel');
const panelInner = $('#panel-inner');
const pinsHost = $('#pins');
const dockHost = $('#dock');
const toastEl = $('#toast');
const atlasEl = $('#atlas');
const atlasContent = $('#atlas-content');
const atlasNav = $('#atlas-nav');
const atlasScroll = $('#atlas-scroll');

const stage = new Stage(canvas);
const QUALITY = new URLSearchParams(location.search).get('quality');
if (QUALITY === 'high') stage.lockQuality(1);
// exposed for QA / debugging and for readers who want to poke at the rig
window.__atlas = { stage, world: stage.world, setRenderScale: (s) => { stage.qualityLocked = true; stage.setRenderScale(s); } };

/* When the visitor orbits away from the curated overview framing, hide the
 * editorial hero so the full desk can take the stage; the hero returns once
 * the camera comes back near the overview pose (e.g. via the 全景 button). */
let exploring = false;
function orbitOf(pos, target) {
  const dx = pos[0] - target[0], dy = pos[1] - target[1], dz = pos[2] - target[2];
  const dist = Math.hypot(dx, dy, dz) || 1;
  return { az: Math.atan2(dx, dz), pol: Math.acos(Math.max(-1, Math.min(1, dy / dist))), dist };
}
function setExploring(v) {
  if (exploring === v) return;
  exploring = v;
  body.classList.toggle('is-exploring', v);
  window.__atlas.exploring = v;
}
function updateExploring() {
  if (!stage || activeId || atlasOpen) return;
  const ov = resolvePose('overview');
  const ref = orbitOf(ov.pos, ov.target);
  const cur = orbitOf(stage.camera.position.toArray(), stage.controls.target.toArray());
  const dAz = Math.abs(Math.atan2(Math.sin(cur.az - ref.az), Math.cos(cur.az - ref.az)));
  const dPol = Math.abs(cur.pol - ref.pol);
  const dDist = Math.abs(cur.dist / ref.dist - 1);
  const away = dAz > 0.085 || dPol > 0.07 || dDist > 0.16;
  if (away) setExploring(true);
  else if (exploring && !stage.flight) setExploring(false);
}

let isMobile = window.innerWidth <= 900;
body.classList.toggle('is-mobile', isMobile);

let activeId = null;
let widgetCleanup = null;
let toastTimer = null;
let pinsVisible = true;
let flowsVisible = true;
let hoverId = null;
let atlasOpen = false;
let atlasLastFocus = null;

const OVERVIEW_SHIFT_X = 0;
const MOBILE_OVERVIEW = { pos: [2.25, 4.9, 15.25], target: [0.62, 1.42, -0.2], fov: 37 };
// Hand-tuned pixel nudges so the numbered pins kiss each object instead of covering it.
const PIN_OFFSETS = {
  terminal: [152, -22],
  kernel: [2, -10],
  gateway: [-14, 10],
  blog: [46, -28],
  hostfs: [-8, -8],
  p2p: [12, -2],
  vless: [4, -8],
  status: [-8, -10],
  isolation: [47, -14],
  entropy: [-6, 0],
};

function scaledPose(base, k, fov) {
  const tx = base.target[0], ty = base.target[1], tz = base.target[2];
  return {
    pos: [tx + (base.pos[0] - tx) * k, ty + (base.pos[1] - ty) * k + (k - 1) * 0.18, tz + (base.pos[2] - tz) * k],
    target: [tx, ty, tz],
    fov: fov ?? base.fov,
  };
}

function resolvePose(id) {
  if (!isMobile) return CAMERA_POSES[id] || CAMERA_POSES.overview;
  if (id === 'overview' || !id) return MOBILE_OVERVIEW;
  // On phones the detail panel is a bottom sheet; pull the camera back so
  // the chosen object fits in the strip above the sheet.
  const base = CAMERA_POSES[id] || CAMERA_POSES.overview;
  return scaledPose(base, 2.15, 29);
}

/* ------------------------------------------------------------------ */
/*  Toast + clock                                                      */
/* ------------------------------------------------------------------ */
function showToast(msg, ms = 3000) {
  toastEl.textContent = msg;
  toastEl.classList.add('show');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => toastEl.classList.remove('show'), ms);
}

const clockEl = $('#top-clock');
function tickClock() {
  const d = new Date();
  const hh = String(d.getHours()).padStart(2, '0');
  const mm = String(d.getMinutes()).padStart(2, '0');
  const ss = String(d.getSeconds()).padStart(2, '0');
  if (clockEl) clockEl.textContent = `${hh}:${mm}:${ss}`;
}
tickClock();
setInterval(tickClock, 1000);

/* ------------------------------------------------------------------ */
/*  Dock + pins                                                        */
/* ------------------------------------------------------------------ */
const ICON_HOME = `<svg viewBox="0 0 16 16" fill="none" aria-hidden="true"><rect x="1.6" y="1.6" width="5.2" height="5.2" rx="1.3" stroke="currentColor" stroke-width="1.3"/><rect x="9.2" y="1.6" width="5.2" height="5.2" rx="1.3" stroke="currentColor" stroke-width="1.3"/><rect x="1.6" y="9.2" width="5.2" height="5.2" rx="1.3" stroke="currentColor" stroke-width="1.3"/><rect x="9.2" y="9.2" width="5.2" height="5.2" rx="1.3" stroke="currentColor" stroke-width="1.3"/></svg>`;

function buildDock() {
  dockHost.innerHTML =
    `<button type="button" class="dock-item dock-home is-active" data-home aria-label="全景总览"><span class="di-name">全景</span>${ICON_HOME}</button><span class="dock-sep"></span>` +
    STATIONS.map(
      (s) => `<button type="button" class="dock-item" data-station="${s.id}" style="--accent:${s.accent}" title="${esc(s.index)} · ${esc(s.name)} — ${esc(s.en)}"><span class="di-num">${s.index}</span><span class="di-name">${esc(s.short)}</span></button>`
    ).join('');
  dockHost.addEventListener('click', (e) => {
    const btn = e.target.closest('[data-station],[data-home]');
    if (!btn) return;
    if (btn.hasAttribute('data-home')) goOverview();
    else openStation(btn.dataset.station);
  });
}

function buildPins() {
  pinsHost.innerHTML = STATIONS.map(
    (s, i) => `<button type="button" class="pin" data-pin="${s.id}" style="--accent:${s.accent};--pd:${(i * 0.37).toFixed(2)}s" aria-label="${esc(s.index)} ${esc(s.name)} — ${esc(s.en)}">
      <span class="pdot"><span class="pring"></span><span class="pnum">${s.index}</span></span>
      <span class="ptag"><span class="pt-name">${esc(s.name)}</span><span class="pt-en">${esc(s.index)} · ${esc(s.en)}</span></span>
    </button>`
  ).join('');
  pinsHost.addEventListener('click', (e) => {
    const btn = e.target.closest('[data-pin]');
    if (btn) openStation(btn.dataset.pin);
  });
}

function setPinClasses() {
  $$('.pin', pinsHost).forEach((el) => {
    el.classList.toggle('is-active', el.dataset.pin === activeId);
    if (el.dataset.pin === activeId) el.setAttribute('aria-current', 'true');
    else el.removeAttribute('aria-current');
  });
  $$('.dock-item', dockHost).forEach((el) => {
    const isHome = el.hasAttribute('data-home');
    const on = isHome ? !activeId : el.dataset.station === activeId;
    el.classList.toggle('is-active', on);
    if (on) el.setAttribute('aria-current', 'true');
    else el.removeAttribute('aria-current');
  });
}

/* ------------------------------------------------------------------ */
/*  Lens-shift composition                                             */
/* ------------------------------------------------------------------ */
function applyShiftForState() {
  if (isMobile) {
    if (activeId) {
      const ph = panel.offsetHeight || Math.min(window.innerHeight * 0.72, 660);
      stage.setShift(0, ph * 0.5);
    } else {
      stage.setShift(0, 0);
    }
    return;
  }
  if (activeId) {
    const pw = panel.offsetWidth || 424;
    stage.setShift((pw + 24) / 2, 0);
  } else {
    stage.setShift(OVERVIEW_SHIFT_X, 0);
  }
}

/* ------------------------------------------------------------------ */
/*  Panel                                                              */
/* ------------------------------------------------------------------ */
function fileKind(f) {
  if (f.startsWith('initramfs')) return 'INITRAMFS';
  if (f.startsWith('vendor')) return 'VENDOR';
  if (f.startsWith('index.html')) return 'HOST';
  if (f.startsWith('vite') || f.startsWith('server')) return 'SHELL';
  return 'OWN';
}

const CLOSE_SVG = `<svg viewBox="0 0 12 12" fill="none" aria-hidden="true"><path d="M2 2l8 8M10 2l-8 8" stroke="currentColor" stroke-width="1.6" stroke-linecap="round"/></svg>`;

function renderPanel(st) {
  const idx = STATIONS.findIndex((s) => s.id === st.id);
  const prev = STATIONS[idx - 1];
  const next = STATIONS[idx + 1];
  panelInner.style.setProperty('--accent', st.accent);
  panelInner.innerHTML = `
    <div class="sheet-grip" aria-hidden="true"></div>
    <div class="panel-top">
      <div class="panel-crumb"><span class="pc-mark">STATION</span><span class="pc-num">${st.index}</span><span class="pc-total">/ ${String(STATIONS.length).padStart(2, '0')}</span><span class="pc-cat">${esc(st.en)}</span></div>
      <button type="button" class="panel-close" id="panel-close" aria-label="关闭详情，返回全景">${CLOSE_SVG}</button>
    </div>
    <div class="panel-title-wrap">
      <span class="panel-ghost" aria-hidden="true">${st.index}</span>
      <div class="panel-kicker"><span class="pk-line"></span>${esc(st.en)}<span class="pk-cn">/ ${esc(st.short)}机关</span></div>
      <h2 class="panel-h2">${esc(st.name)}</h2>
      <p class="panel-tagline">${esc(st.tagline)}</p>
    </div>
    <div class="panel-scroll" id="panel-scroll" tabindex="-1">
      <p class="panel-desc">${esc(st.description)}</p>
      <div class="metric-grid">${st.metrics.map((m) => `<div class="metric"><span class="metric-k">${esc(m.k)}</span><span class="metric-v">${esc(m.v)}</span><span class="metric-s">${esc(m.s)}</span></div>`).join('')}</div>
      <div class="widget-host" id="widget-host"></div>
      <h3 class="pblock-title">拆解细节 <span>MECHANISM</span></h3>
      <ul class="detail-list">${st.bullets.map((b) => `<li>${formatInline(b)}</li>`).join('')}</ul>
      <h3 class="pblock-title">对应真实文件 <span>SOURCE</span></h3>
      <div class="files">${st.files.map((f) => `<div class="file-row"><span class="file-ico">◇</span><span>${esc(f)}</span><em>${fileKind(f)}</em></div>`).join('')}</div>
      <div style="height:8px"></div>
    </div>
    <div class="panel-foot">
      <button type="button" class="foot-btn prev" id="panel-prev" ${prev ? '' : 'disabled'}>← 上一站</button>
      <div class="foot-mid" aria-hidden="true">${STATIONS.map((_, i) => `<span class="foot-dot ${i === idx ? 'on' : i < idx ? 'done' : ''}"></span>`).join('')}</div>
      <button type="button" class="foot-btn next" id="panel-next">${next ? '下一站 →' : '完成导览 ✓'}</button>
    </div>`;
  // safe lightweight inline code formatting for `backticks` in bullets
  function formatInline(text) {
    return esc(text).replace(/`([^`]+)`/g, '<code>$1</code>');
  }
  const scroll = $('#panel-scroll', panel);
  if (scroll) scroll.scrollTop = 0;
  $('#panel-close', panel).addEventListener('click', () => goOverview());
  $('#panel-prev', panel).addEventListener('click', () => { if (prev) openStation(prev.id); });
  $('#panel-next', panel).addEventListener('click', () => {
    if (next) openStation(next.id);
    else {
      goOverview();
      showToast('导览完成 · 桌面上的十件机关都已拆开。现在可以自由探索，或打开右上角「架构图谱」。', 4200);
    }
  });
  try {
    widgetCleanup = mountWidget(st, $('#widget-host', panel), {
      world: stage.world,
      toast: showToast,
      getCamera: () => stage.camera,
    });
  } catch (err) {
    console.warn('[widget]', err);
  }
}

function clearWidget() {
  if (typeof widgetCleanup === 'function') {
    try { widgetCleanup(); } catch { /* noop */ }
  }
  widgetCleanup = null;
}

/* ------------------------------------------------------------------ */
/*  Navigation state                                                   */
/* ------------------------------------------------------------------ */
function hideHover() {
  if (!hoverId) return;
  hoverId = null;
  body.classList.remove('hover-object');
  $$('.pin.is-hover', pinsHost).forEach((p) => p.classList.remove('is-hover'));
}

function openStation(id, { instant = false, fromHistory = false } = {}) {
  const st = STATION_BY_ID[id];
  if (!st) return;
  const wasSame = activeId === id;
  hideHover();
  closeAtlas({ restoreFocus: false, silent: true });
  clearWidget();
  activeId = id;
  panel.style.setProperty('--accent', st.accent);
  body.classList.add('has-panel');
  panel.setAttribute('aria-hidden', 'false');
  document.title = `${st.index} ${st.name} · ${st.en} — MAYX//LINUX`;
  renderPanel(st);
  setPinClasses();
  if (!instant) {
    if (wasSame) {
      // re-center if the user has orbited away
    }
    stage.flyTo(resolvePose(id), 1.55);
  } else {
    stage.cancelFlight();
    stage.applyPoseNow(resolvePose(id));
  }
  // Wait a frame so the panel has layout and its real width/height is known.
  requestAnimationFrame(() => applyShiftForState());
  applyShiftForState();
  if (!fromHistory) {
    const hash = '#' + id;
    if (location.hash !== hash) history.pushState({ station: id }, '', hash);
  }
}

function goOverview({ instant = false, fromHistory = false, closeAtlasToo = false } = {}) {
  if (closeAtlasToo) closeAtlas({ restoreFocus: false, silent: true });
  const hadPanel = !!activeId;
  hideHover();
  clearWidget();
  activeId = null;
  body.classList.remove('has-panel');
  panel.setAttribute('aria-hidden', 'true');
  document.title = 'MAYX//LINUX — 把一台 Linux，摆上桌面。';
  setPinClasses();
  if (instant) {
    stage.cancelFlight();
    stage.applyPoseNow(resolvePose('overview'));
  } else {
    stage.flyTo(resolvePose('overview'), 1.45);
  }
  requestAnimationFrame(() => applyShiftForState());
  applyShiftForState();
  if (!fromHistory) {
    if (location.hash) history.pushState({ station: null }, '', location.pathname + location.search);
  }
  if (hadPanel && !instant) showToast('已回到全景 · 拖拽旋转，或点击任意物件继续拆解', 2400);
}

/* ------------------------------------------------------------------ */
/*  Atlas overlay                                                      */
/* ------------------------------------------------------------------ */
function initAtlas() {
  atlasNav.innerHTML = ATLAS_SECTIONS.map((s, i) => `<button type="button" data-atlas-target="${s.id}" class="${i === 0 ? 'is-active' : ''}">${esc(s.label)}</button>`).join('');
  atlasContent.innerHTML = buildAtlasHTML();
  atlasNav.addEventListener('click', (ev) => {
    const btn = ev.target.closest('[data-atlas-target]');
    if (!btn) return;
    const target = document.getElementById(btn.dataset.atlasTarget);
    if (target) target.scrollIntoView({ behavior: 'smooth', block: 'start' });
  });
  atlasContent.addEventListener('click', (ev) => {
    const btn = ev.target.closest('[data-open-station]');
    if (!btn) return;
    const id = btn.dataset.openStation;
    closeAtlas({ restoreFocus: false, silent: true });
    setTimeout(() => openStation(id), 60);
  });
  let ticking = false;
  atlasScroll.addEventListener('scroll', () => {
    if (ticking) return;
    ticking = true;
    requestAnimationFrame(() => {
      ticking = false;
      const top = atlasScroll.scrollTop;
      let cur = ATLAS_SECTIONS[0].id;
      for (const s of ATLAS_SECTIONS) {
        const el = document.getElementById(s.id);
        if (el && el.offsetTop - 130 <= top) cur = s.id;
      }
      $$('[data-atlas-target]', atlasNav).forEach((b) => b.classList.toggle('is-active', b.dataset.atlasTarget === cur));
    });
  });
}

function openAtlas() {
  if (atlasOpen) return;
  atlasLastFocus = document.activeElement;
  atlasOpen = true;
  hideHover();
  atlasEl.classList.add('is-open');
  atlasEl.setAttribute('aria-hidden', 'false');
  body.classList.add('atlas-open');
  setTimeout(() => $('#close-atlas')?.focus({ preventScroll: true }), 80);
}

function closeAtlas({ restoreFocus = true, silent = false } = {}) {
  if (!atlasOpen) return;
  atlasOpen = false;
  atlasEl.classList.remove('is-open');
  atlasEl.setAttribute('aria-hidden', 'true');
  body.classList.remove('atlas-open');
  if (restoreFocus && atlasLastFocus && typeof atlasLastFocus.focus === 'function') {
    setTimeout(() => atlasLastFocus.focus({ preventScroll: true }), 60);
  }
  if (!silent && activeId) {
    // panel was already open underneath; nothing else to do
  }
}

/* ------------------------------------------------------------------ */
/*  Pointer picking on the 3D stage                                    */
/* ------------------------------------------------------------------ */
let pointerDown = null;
let dragging = false;
let lastPickAt = 0;

function updateHoverPick(clientX, clientY) {
  if (atlasOpen || dragging || !stage) return;
  const now = performance.now();
  if (now - lastPickAt < 70) return;
  lastPickAt = now;
  const id = stage.pick(clientX, clientY);
  if (id === hoverId) return;
  hoverId = id;
  $$('.pin.is-hover', pinsHost).forEach((p) => p.classList.remove('is-hover'));
  if (id) {
    const pin = pinsHost.querySelector(`[data-pin="${id}"]`);
    if (pin) pin.classList.add('is-hover');
  }
  body.classList.toggle('hover-object', !!id);
}

canvas.addEventListener('pointerdown', (e) => {
  pointerDown = { x: e.clientX, y: e.clientY, button: e.button };
  dragging = false;
  body.classList.add('is-dragging');
});
window.addEventListener('pointermove', (e) => {
  if (pointerDown && e.buttons) {
    if (Math.hypot(e.clientX - pointerDown.x, e.clientY - pointerDown.y) > 5) dragging = true;
  }
  if (e.target === canvas) updateHoverPick(e.clientX, e.clientY);
});
window.addEventListener('pointerup', (e) => {
  body.classList.remove('is-dragging');
  if (!pointerDown) return;
  const moved = Math.hypot(e.clientX - pointerDown.x, e.clientY - pointerDown.y);
  const wasDrag = dragging || moved > 6;
  const button = pointerDown.button;
  pointerDown = null;
  dragging = false;
  if (!wasDrag && button === 0 && e.target === canvas && !atlasOpen) {
    const id = stage.pick(e.clientX, e.clientY);
    if (id) openStation(id);
  }
});
canvas.addEventListener('pointerleave', () => {
  hideHover();
  body.classList.remove('is-dragging');
});

/* ------------------------------------------------------------------ */
/*  Buttons + toggles + keyboard                                       */
/* ------------------------------------------------------------------ */
$('#brand').addEventListener('click', (e) => {
  e.preventDefault();
  goOverview({ closeAtlasToo: true });
});
$('#btn-tour').addEventListener('click', () => {
  const first = STATIONS[0];
  openStation(first.id);
  showToast('导览开始 · 跟着右侧面板逐件拆解十件桌面机关；点击「下一站 →」继续，Esc 可随时回到全景。', 4600);
});
$('#btn-explore').addEventListener('click', () => {
  // a tiny camera nudge + hint makes the desk feel awake
  stage.flyTo({ ...resolvePose('overview'), pos: [CAMERA_POSES.overview.pos[0] + 0.5, CAMERA_POSES.overview.pos[1] + 0.08, CAMERA_POSES.overview.pos[2] - 0.35] }, 1.8);
  showToast('桌上的每件物品都能点击 · 拖拽旋转视角，滚轮靠近细看；底部「全景」可随时回到这里。', 4000);
});
$('#open-atlas').addEventListener('click', openAtlas);
$('#close-atlas').addEventListener('click', () => closeAtlas());
$('#atlas-footer-close').addEventListener('click', () => closeAtlas());
atlasEl.addEventListener('click', (e) => {
  if (e.target === atlasEl) closeAtlas();
});

$('#toggle-flows').addEventListener('click', () => {
  flowsVisible = !flowsVisible;
  stage.world.setFlowsVisible(flowsVisible);
  const b = $('#toggle-flows');
  b.classList.toggle('is-on', flowsVisible);
  b.setAttribute('aria-pressed', String(flowsVisible));
  showToast(flowsVisible ? '数据流粒子已开启 · 这些光点是概念示意，不是真实抓包' : '数据流粒子已隐藏 · 物理线缆仍在', 2400);
});
$('#toggle-pins').addEventListener('click', () => {
  pinsVisible = !pinsVisible;
  pinsHost.classList.toggle('is-hidden', !pinsVisible);
  const b = $('#toggle-pins');
  b.classList.toggle('is-on', pinsVisible);
  b.setAttribute('aria-pressed', String(pinsVisible));
  if (pinsVisible) updatePins(true);
  showToast(pinsVisible ? '3D 标注已开启' : '3D 标注已隐藏 · 底部导航仍可切换机关', 2200);
});

window.addEventListener('keydown', (e) => {
  if (e.key === 'Escape') {
    if (atlasOpen) { e.preventDefault(); closeAtlas(); return; }
    if (activeId) { e.preventDefault(); goOverview(); return; }
  }
  if (atlasOpen) return;
  const tag = (e.target && e.target.tagName) || '';
  if (tag === 'INPUT' || tag === 'TEXTAREA' || (e.target && e.target.isContentEditable)) return;
  if (!activeId) {
    if (e.key === 'ArrowRight') {
      e.preventDefault();
      openStation(STATIONS[0].id);
    }
    return;
  }
  const idx = STATIONS.findIndex((s) => s.id === activeId);
  if (e.key === 'ArrowRight' && idx < STATIONS.length - 1) { e.preventDefault(); openStation(STATIONS[idx + 1].id); }
  if (e.key === 'ArrowLeft' && idx > 0) { e.preventDefault(); openStation(STATIONS[idx - 1].id); }
});

/* ------------------------------------------------------------------ */
/*  Location hash sync                                                 */
/* ------------------------------------------------------------------ */
function stationFromHash() {
  const id = location.hash.replace(/^#/, '');
  return STATION_BY_ID[id] ? id : null;
}
window.addEventListener('popstate', () => {
  const id = stationFromHash();
  if (id) openStation(id, { fromHistory: true });
  else goOverview({ fromHistory: true });
});

/* ------------------------------------------------------------------ */
/*  Responsive behaviour                                               */
/* ------------------------------------------------------------------ */
window.addEventListener('resize', () => {
  const nextMobile = window.innerWidth <= 900;
  if (nextMobile !== isMobile) {
    isMobile = nextMobile;
    body.classList.toggle('is-mobile', isMobile);
    stage.cancelFlight();
    stage.applyPoseNow(resolvePose(activeId || 'overview'));
    if (isMobile) hideHover();
  }
  requestAnimationFrame(() => applyShiftForState());
  applyShiftForState();
});

/* ------------------------------------------------------------------ */
/*  Pin projection + animation loop                                    */
/* ------------------------------------------------------------------ */
const pinEls = new Map();
const proj = {};

function updatePins(force = false) {
  if (!pinsVisible || atlasOpen || activeId || isMobile) return;
  if (!pinEls.size) STATIONS.forEach((s) => pinEls.set(s.id, pinsHost.querySelector(`[data-pin="${s.id}"]`)));
  const W = window.innerWidth, H = window.innerHeight;
  for (const s of STATIONS) {
    const el = pinEls.get(s.id);
    if (!el) continue;
    const world = stage.world.anchors[s.id];
    if (!world) continue;
    stage.project(world, proj);
    const off = PIN_OFFSETS[s.id] || [0, 0];
    const px = Math.round((proj.x + off[0]) * 10) / 10;
    const py = Math.round((proj.y + off[1]) * 10) / 10;
    const hide = !proj.visible || px < -30 || px > W + 30;
    const left = px > W * 0.7;
    // Writing transforms (not left/top) keeps pins on the compositor. While the
    // camera is still the rounded values are unchanged, so skip the DOM write.
    if (!force && el._px === px && el._py === py && el._hide === hide && el._left === left) continue;
    el._px = px; el._py = py; el._hide = hide; el._left = left;
    el.classList.toggle('is-under', !!hide);
    el.classList.toggle('is-left', left);
    el.style.transform = `translate3d(${px}px, ${py}px, 0)`;
  }
}

let lastNow = performance.now();
const startTime = lastNow;
let firstFrame = false;
let ready = false;
const loaderFallback = setTimeout(() => markReady(), 3200);

function markReady() {
  if (ready) return;
  ready = true;
  clearTimeout(loaderFallback);
  body.classList.add('is-ready');
}

function frame(now) {
  const rawDt = (now - lastNow) / 1000;
  const dt = clamp(rawDt, 0, 0.08);
  lastNow = now;
  const elapsed = Math.max(0, (now - startTime) / 1000);
  try {
    stage.update(dt);
    updateExploring();
    stage.world.update(dt, elapsed);
    stage.render();
    if (pinsVisible && !activeId && !atlasOpen) updatePins();
    stage.sampleFrame(rawDt, elapsed);
    if (!firstFrame) {
      firstFrame = true;
      window.__atlas.firstFrameAt = performance.now();
      markReady();
    }
  } catch (err) {
    console.error('[frame]', err);
  }
  requestAnimationFrame(frame);
}

/* ------------------------------------------------------------------ */
/*  Initialise                                                         */
/* ------------------------------------------------------------------ */
buildDock();
buildPins();
initAtlas();
stage.applyPoseNow(resolvePose('overview'));
applyShiftForState();

const initialStation = stationFromHash();
setPinClasses();
if (initialStation) {
  // Let the first paint & GPU setup settle, then slide the deep-linked
  // panel in normally (also avoids a Chromium transition edge case when a
  // transformed element's class is toggled before the first style flush).
  setTimeout(() => openStation(initialStation, { instant: true, fromHistory: true }), 90);
}
requestAnimationFrame(frame);
