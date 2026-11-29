// sixteen.ts - a virtual 16n faderbank beside or under the norns face (devices.ts places it).
//
// matron carries a real MIDI device named "16n" (device_midi_portable.c): sixteen faders as
// CC 32-47 on channel 1, answering the config request libraries like p3r7's _16n send, so
// scripts pick it up as if the hardware were plugged in. This page only draws the panel and
// moves its faders, over the face's own link to matron (face.ts):
//   "f <n> <v>"  fader n (1-16) at value v (0-127)
// The panel is drawn to the hardware's own size (the 16n's DXF: 254 x 125.73 mm, sixteen
// 4 x 66 mm slots 15.24 mm apart), so at the grid 128's width the faders come out life size.
// The control bar's 16n menu turns it on and off (src/bar/); that, and the faders' places,
// are remembered in this browser.

import { sendFace } from "./face";
import { onLine } from "./live-text";

const STORE = "ga-sixteen";
const VALUES_STORE = "ga-sixteen-values";
const NS = "http://www.w3.org/2000/svg";
const WIDE = 760; // px at most, as wide as the grid 128 and the arc 4

// the panel, in millimetres (16n-134-top.dxf, y down here)
const PANEL_W = 254;
const PANEL_H = 125.73;
const SLOT_W = 4; // each fader's slot
const SLOT_H = 66;
const PITCH = 15.24; // slot centre to slot centre
const X0 = 23.4; // the first slot's centre
const CAP_RX = 5.4; // the cap, a rubber boot seen from above: 10.8 x 13.4 mm
const CAP_RY = 6.7;
const CAP_GAP = 1; // the cap's end stops, kept inside the slot's ends
const SLOT_TOP = PANEL_H - 90.66; // the slot's top edge, 35.07 down
const SLOT_BOTTOM = SLOT_TOP + SLOT_H; // 101.07
const TRAVEL = SLOT_H - CAP_RY * 2 - CAP_GAP * 2; // 50.6: half way is the slot's centre
const CAP_BOTTOM = SLOT_BOTTOM - CAP_RY - CAP_GAP; // the cap centre at value 0, 93.37 down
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
    const cx = X0 + PITCH * i;
    frag.appendChild(
      el("rect", { class: "slot", x: cx - SLOT_W / 2, y: SLOT_TOP, width: SLOT_W, height: SLOT_H, rx: SLOT_W / 2 }),
    );
    const cap = el("g", { class: "cap", transform: `translate(${cx} ${capY(values[i])})` });
    cap.appendChild(el("ellipse", { rx: CAP_RX, ry: CAP_RY }));
    cap.appendChild(el("ellipse", { class: "top", rx: CAP_RX - 2.3, ry: CAP_RY - 3, cy: -1.6 }));
    // the indicator, across the cap's middle (it brightens with the fader's value)
    cap.appendChild(el("line", { class: "line", x1: -CAP_RX + 2.4, y1: 0, x2: CAP_RX - 2.4, y2: 0 }));
    frag.appendChild(cap);
    caps.push(cap);
  }
  svg.replaceChildren(frag);
  for (let i = 0; i < 16; i++) light(i);
}

/** how lit a fader's line looks, 0-1: the fader's own place, read like the arc's LEDs */
function light(i: number) {
  caps[i]?.style.setProperty("--l", String(values[i] / 127));
}

function place(i: number) {
  const cx = X0 + PITCH * i;
  caps[i]?.setAttribute("transform", `translate(${cx} ${capY(values[i])})`);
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
  const i = Math.max(0, Math.min(15, Math.round((x - X0) / PITCH)));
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
// the link coming up (or back) is when the device learns the faders' places, as a real 16n
// sends its own; until then the sends just wait for the next change
onLine("link", ({ state }) => {
  if (state === "ok" && on) sendAll();
});