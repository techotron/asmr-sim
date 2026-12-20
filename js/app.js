// Lodestone — UI glue: state, panels, canvas input and the animation loop.

import {
  IRON_FINISHES,
  GOO_COLORS,
  GOO_TEXTURES,
  IRON_TOOLS,
  GOO_TOOLS,
  MODE_COPY,
} from './data.js';
import { IronSim } from './iron.js';
import { GooSim } from './goo.js';
import { icon } from './icons.js';
import { clamp, metalGradient } from './util.js';

const STORAGE_KEY = 'lodestone:v1';
const MAX_MAGNETS = 4;
const SIZE_MIN = 16;
const SIZE_MAX = 150;
const root = document.documentElement;

const $ = (sel, el = document) => el.querySelector(sel);
const $$ = (sel, el = document) => Array.from(el.querySelectorAll(sel));

const els = {
  stage: $('#stage'),
  ironCanvas: $('#iron-canvas'),
  gooCanvas: $('#goo-canvas'),
  modeSwitch: $('.mode-switch'),
  modeBtns: $$('.mode-btn'),
  themeBtn: $('#theme-btn'),
  resetBtn: $('#reset-btn'),
  toolList: $('#tool-list'),
  toolsTitle: $('#tools-title'),
  toolsSub: $('#tools-sub'),
  sizeRange: $('#size-range'),
  sizeValue: $('#size-value'),
  materialTitle: $('#material-title'),
  materialBody: $('#material-body'),
  activeToolChip: $('#active-tool-chip'),
  stageReadout: $('#stage-readout'),
  stageHint: $('#stage-hint'),
  brushCursor: $('#brush-cursor'),
  toast: $('#toast'),
};

// ------------------------------------------------------------------- state

const DEFAULT_STATE = {
  theme: null,
  mode: 'iron',
  tool: { iron: 'feather', goo: 'finger' },
  size: { iron: 86, goo: 78 },
  finish: 'graphite',
  color: 'lagoon',
  texture: 'gloss',
  viscosity: 66,
};

function loadState() {
  let saved = {};
  try {
    saved = JSON.parse(localStorage.getItem(STORAGE_KEY) || '{}') || {};
  } catch {
    saved = {};
  }
  const prefersDark = !!(window.matchMedia && window.matchMedia('(prefers-color-scheme: dark)').matches);
  // ?theme=light and ?mode=goo let you deep-link to a specific bench view.
  const query = new URLSearchParams(window.location.search);
  const qTheme = query.get('theme');
  const qMode = query.get('mode');
  const savedTheme = saved.theme === 'dark' || saved.theme === 'light' ? saved.theme : null;
  const savedMode = saved.mode === 'goo' || saved.mode === 'iron' ? saved.mode : null;
  const s = {
    theme: qTheme === 'dark' || qTheme === 'light' ? qTheme : savedTheme || (prefersDark ? 'dark' : 'light'),
    mode: qMode === 'goo' || qMode === 'iron' ? qMode : savedMode || 'iron',
    tool: {
      iron: IRON_TOOLS.some((t) => t.id === saved?.tool?.iron) ? saved.tool.iron : DEFAULT_STATE.tool.iron,
      goo: GOO_TOOLS.some((t) => t.id === saved?.tool?.goo) ? saved.tool.goo : DEFAULT_STATE.tool.goo,
    },
    size: {
      iron: clamp(Number(saved?.size?.iron) || DEFAULT_STATE.size.iron, SIZE_MIN, SIZE_MAX),
      goo: clamp(Number(saved?.size?.goo) || DEFAULT_STATE.size.goo, SIZE_MIN, SIZE_MAX),
    },
    finish: IRON_FINISHES.some((f) => f.id === saved.finish) ? saved.finish : DEFAULT_STATE.finish,
    color: GOO_COLORS.some((c) => c.id === saved.color) ? saved.color : DEFAULT_STATE.color,
    texture: GOO_TEXTURES.some((t) => t.id === saved.texture) ? saved.texture : DEFAULT_STATE.texture,
    viscosity: clamp(Math.round(Number(saved.viscosity ?? DEFAULT_STATE.viscosity)), 0, 100),
  };
  return s;
}

let state = loadState();
state.selectedMagnet = null;

function saveState() {
  try {
    const { theme, mode, tool, size, finish, color, texture, viscosity } = state;
    localStorage.setItem(STORAGE_KEY, JSON.stringify({ theme, mode, tool, size, finish, color, texture, viscosity }));
  } catch {
    // Private browsing or file:// — settings simply won't persist.
  }
}

// ----------------------------------------------------------------- helpers

const findFinish = (id = state.finish) => IRON_FINISHES.find((f) => f.id === id) || IRON_FINISHES[0];
const findColor = (id = state.color) => GOO_COLORS.find((c) => c.id === id) || GOO_COLORS[0];
const findTexture = (id = state.texture) => GOO_TEXTURES.find((t) => t.id === id) || GOO_TEXTURES[0];
const findIronTool = (id = state.tool.iron) => IRON_TOOLS.find((t) => t.id === id) || IRON_TOOLS[0];
const findGooTool = (id = state.tool.goo) => GOO_TOOLS.find((t) => t.id === id) || GOO_TOOLS[0];
const activeTools = () => (state.mode === 'iron' ? IRON_TOOLS : GOO_TOOLS);
const activeTool = () => (state.mode === 'iron' ? findIronTool() : findGooTool());
const activeSim = () => (state.mode === 'iron' ? iron : goo);

const formatNum = (n) => Number(n).toLocaleString('en-US');
const viscosityWord = (v) => (v < 38 ? 'Runny' : v < 74 ? 'Silky' : 'Thick');
const viscosityText = (v) => `${viscosityWord(v)} · ${v}%`;

function paintRange(input) {
  if (!input) return;
  const min = Number(input.min) || 0;
  const max = input.max === undefined || input.max === '' ? 100 : Number(input.max);
  const val = Number(input.value);
  const pct = max > min ? ((val - min) / (max - min)) * 100 : 0;
  input.style.setProperty('--fill', `${clamp(pct, 0, 100)}%`);
}

let toastTimer = 0;
function toast(message) {
  if (!els.toast) return;
  els.toast.textContent = message;
  els.toast.classList.add('is-visible');
  window.clearTimeout(toastTimer);
  toastTimer = window.setTimeout(() => els.toast.classList.remove('is-visible'), 2300);
}

// ------------------------------------------------------------------- sims

const iron = new IronSim(els.ironCanvas, {
  theme: state.theme,
  finish: findFinish(),
  tool: findIronTool(),
  onMagnetsChanged: () => {
    renderMagnets();
    updateReadout();
  },
});
iron.setSize(state.size.iron);

const goo = new GooSim(els.gooCanvas, {
  theme: state.theme,
  color: findColor(),
  texture: state.texture,
  viscosity: state.viscosity / 100,
  tool: findGooTool(),
  size: state.size.goo,
});

// ------------------------------------------------------------------ theme

function setTheme(theme, { announce = false } = {}) {
  state.theme = theme === 'dark' ? 'dark' : 'light';
  root.dataset.theme = state.theme;
  iron.setTheme(state.theme);
  goo.setTheme(state.theme);
  const next = state.theme === 'light' ? 'dark' : 'light';
  els.themeBtn.setAttribute('aria-label', `Switch to ${next} theme`);
  els.themeBtn.setAttribute('title', `Switch to ${next} theme (T)`);
  els.themeBtn.setAttribute('aria-pressed', state.theme === 'dark' ? 'true' : 'false');
  const meta = document.querySelector('meta[name="theme-color"]');
  if (meta) meta.setAttribute('content', state.theme === 'dark' ? '#10110f' : '#f2efe7');
  saveState();
  if (announce) toast(state.theme === 'dark' ? 'Lights low' : 'Lights up');
}

// ------------------------------------------------------------------ tools

function renderTools() {
  const mode = state.mode;
  const copy = MODE_COPY[mode];
  els.toolsTitle.textContent = copy.toolsTitle;
  els.toolsSub.textContent = copy.toolsSub;
  const current = state.tool[mode];
  els.toolList.innerHTML = activeTools()
    .map((tool) => {
      const on = tool.id === current;
      return `<button type="button" class="tool-card${on ? ' is-active' : ''}" data-tool="${tool.id}" aria-pressed="${on}" title="${tool.hint}">
        <span class="tool-icon">${icon(tool.icon)}</span>
        <span class="tool-copy"><strong>${tool.name}</strong><small>${tool.blurb}</small></span>
      </button>`;
    })
    .join('');
  els.toolList.scrollTop = 0;
  syncToolUI();
}

function syncToolUI() {
  const tool = activeTool();
  const size = state.size[state.mode];
  for (const card of $$('.tool-card', els.toolList)) {
    const on = card.dataset.tool === tool.id;
    card.classList.toggle('is-active', on);
    card.setAttribute('aria-pressed', on ? 'true' : 'false');
  }
  els.activeToolChip.innerHTML = `<span class="chip-icon">${icon(tool.icon)}</span><span class="chip-copy"><strong>${tool.name}</strong><span>${tool.hint}</span></span>`;
  els.sizeRange.value = String(size);
  els.sizeValue.textContent = `${size} px`;
  paintRange(els.sizeRange);
  updateCursorSize();
}

function selectTool(id) {
  const mode = state.mode;
  const list = activeTools();
  const tool = list.find((t) => t.id === id);
  if (!tool || state.tool[mode] === id) return;
  state.tool[mode] = id;
  state.size[mode] = tool.size;
  const sim = activeSim();
  sim.setTool(tool);
  sim.setSize(tool.size);
  saveState();
  syncToolUI();
}

els.toolList.addEventListener('click', (e) => {
  const card = e.target.closest('.tool-card');
  if (card) selectTool(card.dataset.tool);
});

els.sizeRange.addEventListener('input', () => {
  const v = clamp(Math.round(Number(els.sizeRange.value) || 60), SIZE_MIN, SIZE_MAX);
  state.size[state.mode] = v;
  activeSim().setSize(v);
  els.sizeValue.textContent = `${v} px`;
  paintRange(els.sizeRange);
  updateCursorSize();
  saveState();
});

// --------------------------------------------------------------- material

function renderMaterial() {
  if (state.mode === 'iron') renderIronMaterial();
  else renderGooMaterial();
}

function renderIronMaterial() {
  els.materialTitle.textContent = MODE_COPY.iron.materialTitle;
  els.materialBody.style.removeProperty('--orb');
  els.materialBody.style.removeProperty('--orb2');
  els.materialBody.innerHTML = `<div class="material-scroll">
    <section class="section">
      <div class="section-head"><h3>Filing finish</h3><span class="section-value" id="finish-value">${findFinish().name}</span></div>
      <div class="swatch-grid finish-grid" role="radiogroup" aria-label="Filing finish">
        ${IRON_FINISHES.map((f) => {
          const on = f.id === state.finish;
          return `<button type="button" class="finish-swatch${on ? ' is-selected' : ''}" data-finish="${f.id}" role="radio" aria-checked="${on}" aria-label="${f.name}" title="${f.name}">
            <span class="swatch-dot metal-dot" style="background:${metalGradient(f.color)}"></span>
            <span class="swatch-label">${f.name}</span>
          </button>`;
        }).join('')}
      </div>
    </section>
    <section class="section">
      <div class="section-head"><h3>Electromagnets</h3><button type="button" class="mini-btn" id="add-magnet">${icon('plus')}<span>Add coil</span></button></div>
      <div class="magnet-list" id="magnet-list"></div>
      <p class="tip"><span class="tip-mark">Tip</span> Click a coil on the bench to switch it on or off. Drag it to reshape the field.</p>
    </section>
  </div>`;
  renderMagnets();
}

function renderMagnets() {
  const list = $('#magnet-list');
  if (!list) return;
  const mags = iron.getMagnets();
  const addBtn = $('#add-magnet');
  if (addBtn) {
    addBtn.disabled = mags.length >= MAX_MAGNETS;
    addBtn.title = addBtn.disabled ? 'Four coils is plenty for one bench' : 'Place another electromagnet';
  }
  if (state.selectedMagnet !== null && !mags.some((m) => m.id === state.selectedMagnet)) {
    state.selectedMagnet = null;
  }
  if (!mags.length) {
    list.innerHTML = `<div class="empty-state">The bench is quiet. Add a coil to shape the field.</div>`;
    return;
  }
  list.innerHTML = mags
    .map((m) => {
      const pct = Math.round(m.strength * 100);
      const sel = state.selectedMagnet === m.id;
      return `<article class="magnet-card${sel ? ' is-selected' : ''}" data-id="${m.id}">
        <div class="magnet-top">
          <button type="button" class="switch${m.on ? ' is-on' : ''}" role="switch" aria-checked="${m.on}" data-action="toggle" aria-label="${m.name} power" title="${m.on ? 'Switch off' : 'Switch on'}"><span class="switch-knob"></span></button>
          <div class="magnet-info">
            <strong>${m.name}</strong>
            <span class="magnet-state"><i class="led${m.on ? ' is-on' : ''}"></i>${m.on ? 'Energised' : 'Dormant'} · ${pct}%</span>
          </div>
          <div class="magnet-actions">
            <button type="button" class="icon-btn" data-action="rotate" aria-label="Rotate ${m.name} 45 degrees" title="Rotate 45°">${icon('rotate')}</button>
            <button type="button" class="icon-btn danger" data-action="remove" aria-label="Remove ${m.name}" title="Remove coil"${mags.length <= 1 ? ' disabled' : ''}>${icon('trash')}</button>
          </div>
        </div>
        <div class="magnet-slider">
          <label for="field-${m.id}">Field</label>
          <input id="field-${m.id}" class="range range-sm" type="range" min="25" max="100" step="1" value="${pct}" data-action="strength" aria-label="${m.name} field strength">
          <output for="field-${m.id}">${pct}</output>
        </div>
      </article>`;
    })
    .join('');
  for (const input of $$('input[type="range"]', list)) paintRange(input);
}

function renderGooMaterial() {
  els.materialTitle.textContent = MODE_COPY.goo.materialTitle;
  const color = findColor();
  const texture = findTexture();
  const visc = state.viscosity;
  els.materialBody.style.setProperty('--orb', color.color);
  els.materialBody.style.setProperty('--orb2', color.accent);
  els.materialBody.innerHTML = `<div class="material-scroll">
    <section class="section">
      <div class="section-head"><h3>Goo colour</h3><span class="section-value" id="color-value">${color.name}</span></div>
      <div class="swatch-grid color-grid" role="radiogroup" aria-label="Goo colour">
        ${GOO_COLORS.map((c) => {
          const on = c.id === state.color;
          return `<button type="button" class="color-swatch${on ? ' is-selected' : ''}" data-color="${c.id}" role="radio" aria-checked="${on}" aria-label="${c.name}" title="${c.name}" style="--c:${c.color};--c2:${c.accent}"><span class="color-dot"></span></button>`;
        }).join('')}
      </div>
    </section>
    <section class="section">
      <div class="section-head"><h3>Surface finish</h3><span class="section-value" id="texture-value">${texture.name}</span></div>
      <div class="texture-grid" role="radiogroup" aria-label="Surface finish">
        ${GOO_TEXTURES.map((t) => {
          const on = t.id === state.texture;
          return `<button type="button" class="texture-card${on ? ' is-selected' : ''}" data-texture="${t.id}" role="radio" aria-checked="${on}">
            <span class="texture-orb orb-${t.id}"></span>
            <span class="texture-copy"><strong>${t.name}</strong><small>${t.blurb}</small></span>
          </button>`;
        }).join('')}
      </div>
    </section>
    <section class="section">
      <div class="range-head"><label for="viscosity-range">Viscosity</label><output id="viscosity-value" for="viscosity-range">${viscosityText(visc)}</output></div>
      <input id="viscosity-range" class="range" type="range" min="0" max="100" step="1" value="${visc}" aria-label="Viscosity">
      <div class="range-ends"><span>Runny</span><span>Silky</span><span>Thick</span></div>
    </section>
  </div>`;
  paintRange($('#viscosity-range'));
}

function setRadio(selector, attr, value) {
  for (const btn of $$(selector, els.materialBody)) {
    const on = btn.dataset[attr] === value;
    btn.classList.toggle('is-selected', on);
    btn.setAttribute('aria-checked', on ? 'true' : 'false');
  }
}

function selectFinish(id) {
  const finish = findFinish(id);
  if (state.finish === finish.id) return;
  state.finish = finish.id;
  iron.setFinish(finish);
  setRadio('[data-finish]', 'finish', finish.id);
  const label = $('#finish-value');
  if (label) label.textContent = finish.name;
  saveState();
}

function selectColor(id) {
  const color = findColor(id);
  if (state.color === color.id) return;
  state.color = color.id;
  goo.setPalette(color);
  els.materialBody.style.setProperty('--orb', color.color);
  els.materialBody.style.setProperty('--orb2', color.accent);
  setRadio('[data-color]', 'color', color.id);
  const label = $('#color-value');
  if (label) label.textContent = color.name;
  saveState();
}

function selectTexture(id) {
  const texture = findTexture(id);
  if (state.texture === texture.id) return;
  state.texture = texture.id;
  goo.setTexture(texture.id);
  setRadio('[data-texture]', 'texture', texture.id);
  const label = $('#texture-value');
  if (label) label.textContent = texture.name;
  saveState();
  updateReadout();
}

els.materialBody.addEventListener('click', (e) => {
  const target = e.target;
  if (!(target instanceof Element)) return;

  const finishBtn = target.closest('[data-finish]');
  if (finishBtn) {
    selectFinish(finishBtn.dataset.finish);
    return;
  }
  const colorBtn = target.closest('[data-color]');
  if (colorBtn) {
    selectColor(colorBtn.dataset.color);
    return;
  }
  const textureBtn = target.closest('[data-texture]');
  if (textureBtn) {
    selectTexture(textureBtn.dataset.texture);
    return;
  }
  if (target.closest('#add-magnet')) {
    const added = iron.addMagnet();
    if (added) toast(`${added.name} placed — flick the switch to feel it`);
    return;
  }
  const actionBtn = target.closest('button[data-action]');
  const card = target.closest('.magnet-card');
  if (actionBtn && card) {
    const id = Number(card.dataset.id);
    state.selectedMagnet = id;
    const action = actionBtn.dataset.action;
    if (action === 'toggle') iron.toggleMagnet(id);
    else if (action === 'rotate') iron.rotateMagnet(id, Math.PI / 4);
    else if (action === 'remove') {
      if (iron.removeMagnet(id)) toast('Coil removed');
    }
    return;
  }
  if (card && state.mode === 'iron' && !target.closest('input')) {
    const id = Number(card.dataset.id);
    if (state.selectedMagnet !== id) {
      state.selectedMagnet = id;
      renderMagnets();
    }
  }
});

els.materialBody.addEventListener('input', (e) => {
  const target = e.target;
  if (!(target instanceof HTMLInputElement)) return;

  if (target.id === 'viscosity-range') {
    const v = clamp(Math.round(Number(target.value) || 0), 0, 100);
    state.viscosity = v;
    goo.setViscosity(v / 100);
    paintRange(target);
    const out = $('#viscosity-value');
    if (out) out.textContent = viscosityText(v);
    saveState();
    updateReadout();
    return;
  }
  if (target.dataset.action === 'strength') {
    const card = target.closest('.magnet-card');
    if (!card) return;
    const id = Number(card.dataset.id);
    const v = clamp(Math.round(Number(target.value) || 50), 25, 100);
    iron.setMagnetStrength(id, v / 100);
    paintRange(target);
    const out = card.querySelector('output');
    if (out) out.textContent = String(v);
    const m = iron.getMagnets().find((mm) => mm.id === id);
    const info = card.querySelector('.magnet-state');
    if (info && m) info.innerHTML = `<i class="led${m.on ? ' is-on' : ''}"></i>${m.on ? 'Energised' : 'Dormant'} · ${v}%`;
    updateReadout();
  }
});

// ------------------------------------------------------------------- modes

function updateStageHint() {
  els.stageHint.innerHTML = `<span class="hint-icon">${icon('mouse')}</span><span>${MODE_COPY[state.mode].hint}</span>`;
}

function updateReadout() {
  if (state.mode === 'iron') {
    const n = iron.getParticleCount();
    const active = iron.getActiveCount();
    els.stageReadout.innerHTML = `<i class="live-dot${active ? ' is-live' : ''}"></i>${formatNum(n)} filings <span class="dot-sep">·</span> ${active} coil${active === 1 ? '' : 's'} live`;
  } else {
    const tex = findTexture().name;
    const v = state.viscosity;
    els.stageReadout.innerHTML = `<i class="live-dot is-live goo"></i>${tex} <span class="dot-sep">·</span> ${viscosityWord(v)} ${v}%`;
  }
}

function setMode(mode) {
  if (mode !== 'iron' && mode !== 'goo') return;
  endDrag();
  iron.pointerUp();
  goo.pointerUp();
  hideBrushCursor();
  state.mode = mode;
  root.dataset.mode = mode;
  for (const btn of els.modeBtns) {
    const on = btn.dataset.mode === mode;
    btn.classList.toggle('is-active', on);
    btn.setAttribute('aria-selected', on ? 'true' : 'false');
    btn.tabIndex = on ? 0 : -1;
  }
  els.ironCanvas.classList.toggle('is-active', mode === 'iron');
  els.gooCanvas.classList.toggle('is-active', mode === 'goo');
  const sim = activeSim();
  const tool = activeTool();
  sim.setTool(tool);
  sim.setSize(state.size[mode]);
  renderTools();
  renderMaterial();
  updateStageHint();
  updateReadout();
  saveState();
}

els.modeSwitch.addEventListener('click', (e) => {
  const btn = e.target.closest('.mode-btn');
  if (btn) setMode(btn.dataset.mode);
});

els.modeSwitch.addEventListener('keydown', (e) => {
  if (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight') return;
  e.preventDefault();
  const next = state.mode === 'iron' ? 'goo' : 'iron';
  setMode(next);
  const btn = els.modeBtns.find((b) => b.dataset.mode === next);
  if (btn) btn.focus();
});

els.themeBtn.addEventListener('click', () => setTheme(state.theme === 'light' ? 'dark' : 'light', { announce: true }));

function resetActive() {
  activeSim().reset();
  state.selectedMagnet = null;
  if (state.mode === 'iron') renderMagnets();
  updateReadout();
  toast(state.mode === 'iron' ? 'Fresh dusting — filings scattered' : 'Fresh puddle — goo replenished');
}

els.resetBtn.addEventListener('click', resetActive);

// ----------------------------------------------------------- stage pointer

let drag = null;

function canvasPos(canvas, e) {
  const r = canvas.getBoundingClientRect();
  return { x: e.clientX - r.left, y: e.clientY - r.top };
}

function cursorRadiusPx() {
  const tool = activeTool();
  return state.size[state.mode] * tool.radius;
}

function updateCursorSize() {
  const d = Math.max(14, cursorRadiusPx() * 2);
  els.brushCursor.style.width = `${d}px`;
  els.brushCursor.style.height = `${d}px`;
  els.brushCursor.style.setProperty('--cursor-r', `${d / 2}px`);
}

function updateBrushCursor(x, y, visible) {
  updateCursorSize();
  els.brushCursor.style.transform = `translate(${x}px, ${y}px) translate(-50%, -50%)`;
  els.brushCursor.classList.toggle('is-visible', !!visible);
}

function hideBrushCursor() {
  els.brushCursor.classList.remove('is-visible', 'is-painting');
}

function endDrag() {
  if (!drag) return;
  try {
    drag.canvas.releasePointerCapture(drag.pointerId);
  } catch {
    // The pointer may already be released.
  }
  drag = null;
  iron.pointerUp();
  goo.pointerUp();
  els.ironCanvas.style.cursor = '';
  hideBrushCursor();
}

// ---- Iron filings

els.ironCanvas.addEventListener('pointerdown', (e) => {
  if (e.pointerType === 'mouse' && e.button !== 0) return;
  e.preventDefault();
  const { x, y } = canvasPos(els.ironCanvas, e);
  const magnet = iron.getMagnetAt(x, y);
  try {
    els.ironCanvas.setPointerCapture(e.pointerId);
  } catch {
    // ignore
  }
  if (magnet) {
    drag = {
      type: 'magnet',
      canvas: els.ironCanvas,
      pointerId: e.pointerId,
      id: magnet.id,
      startX: x,
      startY: y,
      moved: false,
    };
    state.selectedMagnet = magnet.id;
    renderMagnets();
    els.ironCanvas.style.cursor = 'grabbing';
    hideBrushCursor();
  } else {
    drag = { type: 'iron-brush', canvas: els.ironCanvas, pointerId: e.pointerId };
    iron.pointerDown(x, y);
    updateBrushCursor(x, y, e.pointerType !== 'touch');
    els.brushCursor.classList.add('is-painting');
  }
});

els.ironCanvas.addEventListener('pointermove', (e) => {
  const { x, y } = canvasPos(els.ironCanvas, e);
  if (drag && drag.canvas === els.ironCanvas && drag.pointerId === e.pointerId) {
    if (drag.type === 'magnet') {
      if (!drag.moved && Math.hypot(x - drag.startX, y - drag.startY) > 4) drag.moved = true;
      if (drag.moved) iron.moveMagnet(drag.id, x, y);
    } else {
      iron.pointerMove(x, y, performance.now());
      updateBrushCursor(x, y, e.pointerType !== 'touch');
    }
    return;
  }
  if (drag) return;
  const magnet = iron.getMagnetAt(x, y);
  els.ironCanvas.style.cursor = magnet ? 'grab' : 'crosshair';
  updateBrushCursor(x, y, !magnet && e.pointerType !== 'touch');
});

function ironPointerEnd(e) {
  if (!drag || drag.canvas !== els.ironCanvas || drag.pointerId !== e.pointerId) return;
  const wasMagnet = drag.type === 'magnet';
  const moved = drag.moved;
  const id = drag.id;
  drag = null;
  try {
    els.ironCanvas.releasePointerCapture(e.pointerId);
  } catch {
    // ignore
  }
  if (wasMagnet) {
    if (!moved && e.type === 'pointerup') iron.toggleMagnet(id);
    const { x, y } = canvasPos(els.ironCanvas, e);
    els.ironCanvas.style.cursor = iron.getMagnetAt(x, y) ? 'grab' : 'crosshair';
  } else {
    iron.pointerUp();
    hideBrushCursor();
  }
}

els.ironCanvas.addEventListener('pointerup', ironPointerEnd);
els.ironCanvas.addEventListener('pointercancel', ironPointerEnd);
els.ironCanvas.addEventListener('lostpointercapture', ironPointerEnd);
els.ironCanvas.addEventListener('pointerleave', () => {
  if (!drag) hideBrushCursor();
});
els.ironCanvas.addEventListener('contextmenu', (e) => e.preventDefault());

// ---- Goo

els.gooCanvas.addEventListener('pointerdown', (e) => {
  if (e.pointerType === 'mouse' && e.button !== 0) return;
  e.preventDefault();
  const { x, y } = canvasPos(els.gooCanvas, e);
  try {
    els.gooCanvas.setPointerCapture(e.pointerId);
  } catch {
    // ignore
  }
  drag = { type: 'goo', canvas: els.gooCanvas, pointerId: e.pointerId };
  goo.pointerDown(x, y, performance.now());
  updateBrushCursor(x, y, e.pointerType !== 'touch');
  els.brushCursor.classList.add('is-painting');
});

els.gooCanvas.addEventListener('pointermove', (e) => {
  const { x, y } = canvasPos(els.gooCanvas, e);
  if (drag && drag.canvas === els.gooCanvas && drag.pointerId === e.pointerId) {
    goo.pointerMove(x, y, performance.now());
    updateBrushCursor(x, y, e.pointerType !== 'touch');
  } else if (!drag) {
    updateBrushCursor(x, y, e.pointerType !== 'touch');
  }
});

function gooPointerEnd(e) {
  if (!drag || drag.canvas !== els.gooCanvas || drag.pointerId !== e.pointerId) return;
  drag = null;
  try {
    els.gooCanvas.releasePointerCapture(e.pointerId);
  } catch {
    // ignore
  }
  goo.pointerUp();
  hideBrushCursor();
}

els.gooCanvas.addEventListener('pointerup', gooPointerEnd);
els.gooCanvas.addEventListener('pointercancel', gooPointerEnd);
els.gooCanvas.addEventListener('lostpointercapture', gooPointerEnd);
els.gooCanvas.addEventListener('pointerleave', () => {
  if (!drag) hideBrushCursor();
});
els.gooCanvas.addEventListener('contextmenu', (e) => e.preventDefault());

// --------------------------------------------------------------- resizing

function resizeSims() {
  const w = els.stage.clientWidth;
  const h = els.stage.clientHeight;
  if (w < 20 || h < 20) return;
  const dpr = Math.min(window.devicePixelRatio || 1, 2);
  iron.resize(w, h, dpr);
  goo.resize(w, h, dpr);
  updateReadout();
}

if ('ResizeObserver' in window) {
  const ro = new ResizeObserver(() => resizeSims());
  ro.observe(els.stage);
} else {
  window.addEventListener('resize', resizeSims);
}

// --------------------------------------------------------------- keyboard

window.addEventListener('keydown', (e) => {
  if (e.defaultPrevented || e.metaKey || e.ctrlKey || e.altKey) return;
  const t = e.target;
  if (t instanceof HTMLElement) {
    const tag = t.tagName;
    if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || t.isContentEditable) return;
  }
  if (e.key === 'r' || e.key === 'R') resetActive();
  else if (e.key === 't' || e.key === 'T') setTheme(state.theme === 'light' ? 'dark' : 'light', { announce: true });
});

// ------------------------------------------------------------------- boot

setTheme(state.theme);
// Initial mode wiring needs the panels to exist but does not depend on size.
setMode(state.mode);
resizeSims();

let last = performance.now();
let readoutAcc = 0;
function frame(now) {
  const dt = clamp((now - last) / 1000, 0.001, 0.033);
  last = now;
  if (state.mode === 'iron') {
    iron.update(dt);
    iron.render();
  } else {
    goo.update(dt);
    goo.render();
  }
  readoutAcc += dt;
  if (readoutAcc >= 0.35) {
    readoutAcc = 0;
    updateReadout();
  }
  requestAnimationFrame(frame);
}
requestAnimationFrame(frame);

// Tiny debugging hook for tests and tinkerers; safe to ignore.
window.__lodestone = { iron, goo, state };
