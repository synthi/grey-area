// sixteen.ts - a virtual 16n faderbank beside or under the norns face (devices.ts places it).
//
// matron carries a real MIDI device named "16n" (device_midi_portable.c): sixteen faders as
// CC 32-47 on channel 1, answering the config request libraries like p3r7's _16n send, so
// scripts pick it up as if the hardware were plugged in. This page only draws the panel and
// moves its faders, over the face's own link to matron (face.ts):
//   "f <n> <v>"  fader n (1-16) at value v (0-127)
// The panel is drawn to the hardware's own size (the 16n's DXF: 254 x 125.73 mm, sixteen 4 mm
// slots), but its faders are placed under the grid's own sixteen columns whenever a
// sixteen-column grid is drawn (columns() measures them: the two blocks' insets - 2.4% and a
// 1.5 px border - don't scale alike, so the arithmetic wouldn't hold at every width). With no
// such grid, the hardware's own spread, 15.24 mm apart and centred on the panel.
// The control bar's 16n menu turns it on and off (src/bar/); that, and the faders' places,
// are remembered in this browser.

import { sendFace } from "./face";
import { SETTLED } from "./devices";
import { onLine } from "./live-text";

const STORE = "ga-sixteen";
const VALUES_STORE = "ga-sixteen-values";
const NS = "http://www.w3.org/2000/svg";
const WIDE = 760; // px at most, as wide as the grid 128 and the arc 4

// the panel, in millimetres (16n-134-top.dxf, y down here)
const PANEL_W = 254;
const PANEL_H = 125.73;
const SLOT_W = 4; // each fader's slot
const PITCH = 15.24; // slot centre to slot centre, as the hardware has them
const X0 = 12.7; // the first slot's centre: the hardware's spread, centred on the panel
const SLOT_MARGIN = 12; // panel left above and below the slots
const CAP_RX = 4.8; // the cap, a rubber boot seen from above: 9.6 x 12 mm
const CAP_RY = 6;
const CAP_GAP = 1; // the cap's end stops, kept inside the slot's ends
// the hardware's slot is 66 mm long, 35 mm down a 125.73 mm panel, its plate keeping room for
// labels; the page's panel is bare, so its slots take the height between two 12 mm margins,
// centred: 101.73 mm, 81% of the panel, which gives the caps 87.73 mm to travel instead of the
// hardware's 50.6
const SLOT_H = PANEL_H - SLOT_MARGIN * 2; // 101.73
const SLOT_TOP = SLOT_MARGIN;
const SLOT_BOTTOM = SLOT_TOP + SLOT_H; // 113.73
const TRAVEL = SLOT_H - CAP_RY * 2 - CAP_GAP * 2; // 87.73: half way is the slot's centre
const CAP_BOTTOM = SLOT_BOTTOM - CAP_RY - CAP_GAP; // the cap centre at value 0
const PX_PER_STEP = 20; // wheel or trackpad scroll per fader step

const wrap = document.getElementById("sixteen-wrap") as HTMLElement;
const svg = document.getElementById("sixteen") as unknown as SVGSVGElement;

wrap.dataset.w = String(WIDE); // devices.ts places and scales it
svg.setAttribute("viewBox", `0 0 ${PANEL_W} ${PANEL_H}`);

let on = false;
try {
  on = localStorage.getItem(STORE) === "on";
} catch {
  /* private window */
}
/** each fader's value, 0-127, where the device has them */
const values: number[] = new Array(16).fill(0);
try {
  const saved = JSON.parse(localStorage.getItem(VALUES_STORE) || "null");
  if (Array.isArray(saved)) {
    for (let i = 0; i < 16; i++) {
      const v = saved[i];
      if (typeof v === "number" && v >= 0 && v <= 127) values[i] = Math.round(v);
    }
  }
} catch {
  /* not JSON: start at the bottom */
}

// ---- for the control bar (src/bar/): the state now, and setSixteenOn ----

type Listener = (on: boolean) => void;
const listeners = new Set<Listener>();

/** calls back with the 16n's state (and the one now); returns an unsubscribe */
export function onSixteen(l: Listener): () => void {
  listeners.add(l);
  l(on);
  return () => listeners.delete(l);
}

/** turns the 16n on or off, and remembers it */
export function setSixteenOn(next: boolean) {
  if (next === on) return;
  on = next;
  try {
    localStorage.setItem(STORE, next ? "on" : "off");
  } catch {
    /* private window */
  }
  show();
  for (const l of listeners) l(on);
}

function show() {
  wrap.hidden = !on;
  if (on) sendAll();
}

/** sends every fader, first fader first, as the device sends its own values */
function sendAll() {
  for (let i = 0; i < 16; i++) send(i, values[i]);
}

function send(i: number, v: number) {
  if (sendFace(`f ${i + 1} ${v}`)) sent[i] = v;
}

// ---- where the faders sit: under the grid's columns ----

/** each fader's centre across the panel, in millimetres: under the grid's own columns when a
 * sixteen-column grid is drawn, else the hardware's spread */
let xs: number[] = spread();

/** the hardware's own spread, centred on the panel */
function spread(): number[] {
  return Array.from({ length: 16 }, (_, i) => X0 + PITCH * i);
}

/** whether a block is drawn as it is laid out, not scaled by a glide: devices.ts animates the
 * whole block, and a scaled box would put the faders in the wrong place */
function settled(el: HTMLElement, box: DOMRect) {
  return Math.abs(box.width - el.offsetWidth) < 1;
}

/** the sixteen columns' centres, in the panel's millimetres; null when no sixteen-column grid
 * is drawn, or it can't be measured (still hidden, or mid-glide) */
function columns(): number[] | null {
  const grid = document.getElementById("grid");
  const gwrap = document.getElementById("grid-wrap");
  if (!grid || !gwrap || wrap.hidden || grid.children.length < 16) return null;
  if (Number(getComputedStyle(grid).getPropertyValue("--cols")) !== 16) return null;
  const wbox = wrap.getBoundingClientRect();
  const gbox = gwrap.getBoundingClientRect();
  if (!settled(wrap, wbox) || !settled(gwrap, gbox)) return null;
  const box = svg.getBoundingClientRect();
  if (!box.width) return null;
  const perMM = PANEL_W / box.width;
  const out: number[] = [];
  for (let i = 0; i < 16; i++) {
    const c = (grid.children[i] as HTMLElement).getBoundingClientRect();
    if (!c.width) return null;
    out.push((c.left + c.width / 2 - box.left) * perMM);
  }
  // a fader has to stay on the panel (a grid wider than the 16n's own panel isn't ours to fix)
  return out.every((x) => x > CAP_RX && x < PANEL_W - CAP_RX) ? out : null;
}

/** puts the faders under the grid's columns, or back to the hardware's spread, and rebuilds the
 * panel when they really moved; returns whether they did */
function align(): boolean {
  const next = columns() ?? spread();
  if (!next.some((x, i) => Math.abs(x - xs[i]) >= 0.05)) return false;
  xs = next;
  build();
  return true;
}

let aligning = false;
/** aligns once, at the next frame, however many things asked */
function alignSoon() {
  if (aligning) return;
  aligning = true;
  requestAnimationFrame(() => {
    aligning = false;
    align();
  });
}

// ---- drawing ----

function el(name: string, attrs: Record<string, string | number>) {
  const e = document.createElementNS(NS, name);
  for (const [k, v] of Object.entries(attrs)) e.setAttribute(k, String(v));
  return e;
}

/** where fader i's cap centre sits, at value v */
const capY = (v: number) => CAP_BOTTOM - (v / 127) * TRAVEL;

const caps: SVGElement[] = [];

function build() {
  caps.length = 0;
  const frag = document.createDocumentFragment();
  // the four mounting holes in the panel's corners
  for (const [x, y] of [
    [6, 6],
    [PANEL_W - 6, 6],
    [6, PANEL_H - 6],
    [PANEL_W - 6, PANEL_H - 6],
  ]) {
    frag.appendChild(el("circle", { class: "hole", cx: x, cy: y, r: 1.25 }));
  }
  for (let i = 0; i < 16; i++) {
    const cx = xs[i];
    frag.appendChild(
      el("rect", { class: "slot", x: cx - SLOT_W / 2, y: SLOT_TOP, width: SLOT_W, height: SLOT_H, rx: SLOT_W / 2 }),
    );
    const cap = el("g", { class: "cap", transform: `translate(${cx} ${capY(values[i])})` });
    cap.appendChild(el("ellipse", { rx: CAP_RX, ry: CAP_RY }));
    cap.appendChild(el("ellipse", { class: "top", rx: CAP_RX - 2.3, ry: CAP_RY - 3, cy: -1.6 }));
    // the indicator, across the cap's middle (it brightens with the fader's value)
    cap.appendChild(el("line", { class: "line", x1: -CAP_RX + 2.2, y1: 0, x2: CAP_RX - 2.2, y2: 0 }));
    frag.appendChild(cap);
    caps.push(cap);
  }
  svg.replaceChildren(frag);
  for (let i = 0; i < 16; i++) light(i);
  // a rebuild while a finger (or the pointer) holds a fader keeps it taken
  for (const i of drags.values()) caps[i]?.classList.add("drag");
}

/** how lit a fader's line looks, 0-1: the fader's own place, read like the arc's LEDs */
function light(i: number) {
  caps[i]?.style.setProperty("--l", String(values[i] / 127));
}

function place(i: number) {
  caps[i]?.setAttribute("transform", `translate(${xs[i]} ${capY(values[i])})`);
  light(i);
}

// ---- moving: values gathered per fader and sent once a frame ----

const sent = new Array<number>(16).fill(-1);
let pending = false;

function move(i: number, v: number) {
  if (i < 0 || i >= 16) return;
  v = Math.max(0, Math.min(127, Math.round(v)));
  if (v === values[i]) return;
  values[i] = v;
  try {
    localStorage.setItem(VALUES_STORE, JSON.stringify(values));
  } catch {
    /* private window */
  }
  place(i);
  if (!pending) {
    pending = true;
    requestAnimationFrame(flush);
  }
}

function flush() {
  pending = false;
  for (let i = 0; i < 16; i++) {
    if (sent[i] !== values[i]) send(i, values[i]);
  }
}

// ---- pointers: a touch or click takes a fader and moves it ----

/** pointer id -> the fader it holds */
const drags = new Map<number, number>();

/** where a pointer is on the panel: which fader, and what value sits under it */
function locate(e: PointerEvent | WheelEvent) {
  const box = svg.getBoundingClientRect();
  if (!box.width) return null;
  const scale = PANEL_W / box.width; // millimetres per px
  const x = (e.clientX - box.left) * scale;
  const y = (e.clientY - box.top) * scale;
  // the nearest fader: they are not evenly spaced when they follow a grid's columns
  let i = 0;
  for (let k = 1; k < 16; k++) if (Math.abs(xs[k] - x) < Math.abs(xs[i] - x)) i = k;
  return { i, v: ((CAP_BOTTOM - y) / TRAVEL) * 127 };
}

svg.addEventListener("pointerdown", (e) => {
  const at = locate(e);
  if (!at) return;
  e.preventDefault();
  svg.setPointerCapture(e.pointerId);
  drags.set(e.pointerId, at.i);
  caps[at.i]?.classList.add("drag");
  move(at.i, at.v);
});

svg.addEventListener("pointermove", (e) => {
  const i = drags.get(e.pointerId);
  if (i === undefined) return;
  const at = locate(e);
  if (at) move(i, at.v); // the fader stays taken; only its value follows
});

function pointerUp(e: PointerEvent) {
  const i = drags.get(e.pointerId);
  if (i === undefined) return;
  drags.delete(e.pointerId);
  caps[i]?.classList.remove("drag");
  send(i, values[i]); // the last word, past the frame's batching
}
svg.addEventListener("pointerup", pointerUp);
svg.addEventListener("pointercancel", pointerUp);
svg.addEventListener("lostpointercapture", pointerUp);
svg.addEventListener("contextmenu", (e) => e.preventDefault());

svg.addEventListener(
  "wheel",
  (e) => {
    const at = locate(e);
    if (!at) return;
    e.preventDefault();
    // deltaMode 1 is lines, 2 is pages: turn both into pixels (as face.ts does)
    const scale = e.deltaMode === 1 ? 16 : e.deltaMode === 2 ? 16 * 20 : 1;
    const steps = Math.trunc((-e.deltaY * scale) / PX_PER_STEP);
    if (steps) move(at.i, values[at.i] + steps);
  },
  { passive: false },
);

// ---- start ----

build();
show();
alignSoon();
// the faders follow the grid's columns, so they follow the grid: another size (its cells are
// rebuilt), either block resized (the window, the face's size, the arrangement), a glide landing
// (devices.ts says so: a scaled block can't be measured), or the 16n turned off and on again
window.addEventListener("resize", alignSoon);
window.addEventListener(SETTLED, alignSoon);
const ro = new ResizeObserver(alignSoon);
ro.observe(wrap);
const gridWrap = document.getElementById("grid-wrap");
if (gridWrap) ro.observe(gridWrap);
const gridEl = document.getElementById("grid");
if (gridEl) new MutationObserver(alignSoon).observe(gridEl, { childList: true });
// the link coming up (or back) is when the device learns the faders' places, as a real 16n
// sends its own; until then the sends just wait for the next change
onLine("link", ({ state }) => {
  if (state === "ok" && on) sendAll();
});