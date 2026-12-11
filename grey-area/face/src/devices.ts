// devices.ts - places the norns, the virtual 16n, the virtual grid and the virtual arc on the
// page, and lets them be put in another order.
//
// The sums are in layout.ts: on a wide window the devices are scaled to fit its height, with
// the first one on the left and the rest stacked on its right when that draws them bigger than
// one column does (or, with the shields face, the instruments at the whole width under it);
// a narrow window keeps one column and scrolls. This file measures the page, moves the blocks
// (#device, #sixteen-wrap, #grid-wrap, #arc-wrap: absolutely placed in #devices) and animates
// them when they move.
//
// The order is changed by dragging a block's grab spot (its top-right corner), or with the arrow
// keys on a focused spot (src/bar/device-handles.tsx draws the spots and calls startDrag, moveBy
// and resetOrder), or by the 16n's menu (setSixteenWhere: above or below the grid, below by
// default). It is saved in this browser as { order: [...] }, an object so a later "drag
// anywhere" can keep positions beside it. The controls help lists the devices in the same
// order (onDevices).
//
// Plain TypeScript, like the face, the grid and the arc: the page lays out without React, and
// the screen's 128 x 64 canvas is only moved and scaled as a whole, never redrawn here.

import { animate } from "motion";
import { cleanOrder, DEVICE_NAMES, DEVICES, fit, moveTo, type Area, type DeviceId, type Fit, type Rect } from "./layout";

type Controls = ReturnType<typeof animate>;

const STORE = "ga-device-layout";
/** window event, with the device's id in `detail`: a block has landed after a glide, so
 * anything drawn inside it can measure itself again (sixteen.ts lines its faders up with the
 * grid, and a block mid-glide is drawn scaled) */
export const SETTLED = "ga-device-settled";
const GAP = 16;
const AIR = 8; // between the strip above the face (the logo, the link, the control bar) and it
const TOP = 8; // and between that strip and the top of the window
const BOTTOM = 16;
const WIDE = 768; // narrower windows keep one column that scrolls (Tailwind's md)
const MIN_SCALE = 0.4; // below this a fitted column scrolls instead of shrinking
const MAX_SCALE = 1.2; // above this the page stops growing: past it the sums stop making sense
// each block's height / width until it can be measured (norns before its skin has loaded). The
// 16n's panel is drawn in the grid's shape (both are 16 x 8), not in its hardware's 254 x 125.73
const FALLBACK: Record<DeviceId, number> = { norns: 1030 / 1575, sixteen: 0.5, grid: 0.5, arc: 0.286 };
// Animate UI's spring.reflow and transition.fade (@animate-ui/react/utils/motion), copied
// here so the layout doesn't load React
const REFLOW = { type: "spring", stiffness: 500, damping: 40 } as const;
const FADE = { duration: 0.2, ease: [0.23, 1, 0.32, 1] } as const;

const container = document.getElementById("devices");
const blocks = {
  norns: document.getElementById("device"),
  sixteen: document.getElementById("sixteen-wrap"),
  grid: document.getElementById("grid-wrap"),
  arc: document.getElementById("arc-wrap"),
} as Record<DeviceId, HTMLElement | null>;
const help = document.getElementById("controls-help");
// the shortcuts under the devices, on windows too narrow to have them at the bottom left
const helpBelow = document.getElementById("controls-help-below");
const banner = document.getElementById("audio-alert");
const announcer = document.getElementById("devices-status");
// the strip above the face: the logo, the link and the control bar. It is fixed (so a narrow
// window's scroll doesn't leave it behind) and this file puts it over the face, which the
// layout leaves room for; the bar mounts into it (src/bar/main.tsx)
const strip = document.getElementById("top-strip");
const reduced = window.matchMedia("(prefers-reduced-motion: reduce)");

let order: DeviceId[] = load();
/** where each shown block rests, in #devices' coordinates */
const rects: Partial<Record<DeviceId, Rect>> = {};
/** each block's glide (FLIP), and separately its fade in: stopping a glide must never leave
 * a block half faded */
const anims = new Map<DeviceId, Controls>();
const fades = new Map<DeviceId, Controls>();
let laidOut = false;

// ---- saving ----

function load(): DeviceId[] {
  try {
    return cleanOrder(JSON.parse(localStorage.getItem(STORE) || "null")?.order);
  } catch {
    return cleanOrder(null);
  }
}

/** saves the order, keeping whatever else is saved beside it (positions, later) */
function save() {
  try {
    let saved: unknown = null;
    try {
      saved = JSON.parse(localStorage.getItem(STORE) || "null");
    } catch {
      /* not JSON: start again */
    }
    const rest = saved && typeof saved === "object" && !Array.isArray(saved) ? saved : {};
    localStorage.setItem(STORE, JSON.stringify({ ...rest, order }));
  } catch {
    /* a private window */
  }
}

// ---- for the grab spots and the controls help (src/bar/) ----

export type DevicesState = { order: DeviceId[]; shown: DeviceId[]; dragging: DeviceId | null };
type Listener = (s: DevicesState) => void;
const listeners = new Set<Listener>();
let state: DevicesState = { order, shown: [], dragging: null };

function emit() {
  state = { order: [...order], shown: shown(), dragging: drag?.id ?? null };
  for (const l of listeners) l(state);
}

/** the order, the devices shown and the one being dragged, now */
export function devicesState(): DevicesState {
  return state;
}

/** calls back with each change (and the state now); returns an unsubscribe */
export function onDevices(l: Listener): () => void {
  listeners.add(l);
  l(state);
  return () => listeners.delete(l);
}

/** the block a device is drawn in (its grab spot goes inside it) */
export function deviceBlock(id: DeviceId): HTMLElement | null {
  return blocks[id];
}

// ---- measuring ----

function shown(): DeviceId[] {
  return order.filter((id) => blocks[id] && !blocks[id].hidden);
}

/** height / width, measured: the transform during an animation scales both alike. The 16n is
 * drawn in the grid's own shape, so its box takes the grid's height: the two panels line up
 * edge to edge and a fader sits under each of the grid's columns (sixteen.ts places them) */
function ratio(id: DeviceId) {
  const el = id === "sixteen" ? blocks.grid ?? blocks.sixteen : blocks[id];
  const b = el?.getBoundingClientRect();
  return b && b.width > 0 && b.height > 0 ? b.height / b.width : FALLBACK[id];
}

/** the widest a device is drawn: grid.ts and arc.ts set data-w for each size */
function natural(id: DeviceId) {
  return Number(blocks[id]?.dataset.w) || 760;
}

/** where a block is now, transform included, in #devices' coordinates */
function visual(el: HTMLElement, box: DOMRect) {
  const b = el.getBoundingClientRect();
  return { x: b.left - box.left, y: b.top - box.top, w: b.width };
}

const overlaps = (a: Rect, b: Rect) =>
  a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;

/** the strip above the face: how tall it is, with the air round it (and the window's top edge),
 * measured, as the bar's buttons come and go and its row wraps on a narrow window */
function stripSize() {
  if (!strip) return 38 + AIR + TOP;
  return Math.max(38, strip.offsetHeight) + AIR + TOP;
}

/** puts the strip at the top of the page, centred over the face; with no face drawn, out of the
 * way */
function placeStrip() {
  if (!strip || !container) return;
  const face = rects.norns;
  const box = container.getBoundingClientRect();
  if (!face) {
    strip.hidden = true;
    return;
  }
  strip.hidden = false;
  const w = strip.offsetWidth;
  const centred = box.left + face.x + (face.w - w) / 2;
  strip.style.left = `${Math.min(Math.max(8, centred), Math.max(8, window.innerWidth - w - 8))}px`;
  strip.style.top = `${box.top + TOP}px`;
}

/** the arrangement for the window now. On wide windows the controls help sits at the bottom
 * left; if the devices would cover it, they fit beside it, above it, or with the face above it
 * and the instruments at the window's full height beside it, whichever draws the grid widest. */
function arrange(box: DOMRect): Fit {
  const ids = shown();
  const boxes = ids.map((id) => ({ id, w: natural(id), ratio: ratio(id) }));
  const vh = window.innerHeight;
  const wide = document.documentElement.clientWidth >= WIDE;
  const top = box.top + window.scrollY;
  // the strip (the logo, the link, the control bar) keeps the top of the window to itself, so
  // the grid and the 16n may start right under it
  const head = stripSize();
  const area: Area = { x: 0, y: head, w: box.width, h: (wide ? vh - top : vh) - head - BOTTOM };
  const opts = { gap: GAP, fitHeight: wide, minScale: MIN_SCALE, maxScale: MAX_SCALE };
  const f = fit(boxes, area, opts);
  const hb = help?.getBoundingClientRect();
  if (!wide || !hb || !hb.width || !hb.height) return f;
  const h: Rect = { x: hb.left - box.left, y: hb.top - box.top, w: hb.width, h: hb.height };
  if (!Object.values(f.rects).some((r) => overlaps(r, h))) return f;
  const beside = { ...area, x: h.x + h.w + GAP, w: area.w - (h.x + h.w + GAP) };
  const above = { ...area, h: h.y - GAP - area.y };
  const tries = [beside, above].filter((a) => a.w > 0 && a.h > 0).map((a) => fit(boxes, a, opts));
  // or the face stays above the help while the instruments run the window's full height beside it
  const cut = h.y - GAP - area.y;
  if (cut > 0) tries.push(fit(boxes, area, { ...opts, leftCut: cut }));
  return tries.reduce((best, t) => (t.scale > best.scale ? t : best), tries[0] ?? f);
}

// ---- laying out ----

const near = (a: number, b: number) => Math.abs(a - b) < 0.05;
const same = (a: Rect | undefined, b: Rect) => !!a && near(a.x, b.x) && near(a.y, b.y) && near(a.w, b.w);

function layout(move: boolean) {
  if (!container) return;
  const box = container.getBoundingClientRect();
  const f = arrange(box);
  const glide = move && laidOut && !reduced.matches;
  laidOut = true;
  // where each block is now, before anything moves
  const before: Partial<Record<DeviceId, { x: number; y: number; w: number }>> = {};
  for (const id of DEVICES) {
    const el = blocks[id];
    if (el && rects[id] && f.rects[id]) before[id] = visual(el, box);
  }
  for (const id of DEVICES) {
    const el = blocks[id];
    const r = f.rects[id];
    if (!el) continue;
    if (!r) {
      delete rects[id];
      continue;
    }
    const was = rects[id];
    if (!same(was, r)) {
      el.style.left = `${r.x}px`;
      el.style.top = `${r.y}px`;
      el.style.width = `${r.w}px`;
    }
    // the 16n's panel is the grid's box: same width (above) and same height (here), so the two
    // line up edge to edge; its own CSS fills whatever it is given (style.css)
    if (id === "sixteen" && Math.abs(el.offsetHeight - r.h) >= 0.5) el.style.height = `${r.h}px`;
    rects[id] = r;
    if (drag?.id === id) {
      follow();
    } else if (glide && !was) {
      // just turned on: fade in where it lands
      fades.get(id)?.stop();
      const a = animate(el, { opacity: [0, 1] }, FADE);
      fades.set(id, a);
      a.finished.then(() => {
        if (fades.get(id) === a) fades.delete(id);
      });
    } else if (glide && before[id] && !same(was, r)) {
      flip(id, el, before[id], r);
    }
  }
  // the grab spots' size (device-handles.tsx): the grid's frame, 2.4% of its width (style.css),
  // or the grid 128's at this scale when no grid is on, the same on every device
  const grab = f.rects.grid ? f.rects.grid.w * 0.024 : 760 * 0.024 * f.scale;
  container.style.setProperty("--grab", `${grab.toFixed(2)}px`);
  // as tall as the lowest device reaches; on a wide window at least to the bottom margin, unless
  // the shortcuts follow underneath (768-1279 px), which then come straight after the devices
  const bottom = Math.max(0, ...Object.values(f.rects).map((r) => r.y + r.h));
  const below = !!helpBelow && helpBelow.offsetHeight > 0;
  const fill =
    document.documentElement.clientWidth >= WIDE && !below ? window.innerHeight - box.top - window.scrollY - BOTTOM : 0;
  container.style.height = `${Math.ceil(Math.max(bottom, fill))}px`;
  placeStrip();
  if (shown().join() !== state.shown.join()) emit();
}

/** glide a block from where it was to where it now rests: it is drawn moved and scaled back
 * to where it was, then springs to nothing (the FLIP technique) */
function flip(id: DeviceId, el: HTMLElement, from: { x: number; y: number; w: number }, to: Rect) {
  anims.get(id)?.stop();
  const x = from.x - to.x, y = from.y - to.y, scale = from.w / to.w;
  if (Math.abs(x) < 0.5 && Math.abs(y) < 0.5 && Math.abs(scale - 1) < 0.002) {
    el.style.transform = "";
    if (drag?.id !== id) el.style.zIndex = "";
    return;
  }
  // set the first frame now, so the browser never paints the block at its new place unmoved
  el.style.transform = `translateX(${x}px) translateY(${y}px) scale(${scale})`;
  const a = animate(el, { x: [x, 0], y: [y, 0], scale: [scale, 1] }, REFLOW);
  anims.set(id, a);
  a.finished.then(() => {
    if (anims.get(id) !== a) return;
    anims.delete(id);
    el.style.transform = "";
    if (drag?.id !== id) el.style.zIndex = "";
    window.dispatchEvent(new CustomEvent(SETTLED, { detail: id }));
  });
}

let queued = false;
let queuedMove = false;
/** lays out once, at the next frame, however many things asked; it glides if any of them
 * asked to (a device turned on or off, the order, the help) and jumps if not (the window
 * being resized, a block's own size following its new width) */
function schedule(move: boolean) {
  queuedMove ||= move;
  if (queued) return;
  queued = true;
  requestAnimationFrame(() => {
    queued = false;
    const m = queuedMove;
    queuedMove = false;
    layout(m);
  });
}

/** the blocks in the page in the order shown, so Tab goes through the grab spots in that order;
 * focus stays where it was (moving an element in the page would drop it) */
function reorderPage() {
  if (!container) return;
  const focused = document.activeElement;
  const els = order.map((id) => blocks[id]).filter((el): el is HTMLElement => !!el);
  if (els.every((el, i) => container.children[i] === el)) return;
  container.append(...els);
  if (focused instanceof HTMLElement && document.activeElement !== focused) focused.focus({ preventScroll: true });
}

function setOrder(next: DeviceId[]) {
  if (next.join() === order.join()) return;
  order = next;
  save();
  emit();
}

// ---- moving with the keys ----

/** moves a device one place earlier (-1) or later (+1) among those shown, or (by = -Infinity
 * or Infinity) to the first or last place, and says where it went for screen readers */
export function moveBy(id: DeviceId, by: number) {
  const list = shown();
  const at = list.indexOf(id);
  if (at < 0) return;
  const target = list[Math.max(0, Math.min(list.length - 1, at + by))];
  if (target === id) return;
  if (!target || drag) return;
  setOrder(moveTo(order, id, order.indexOf(target)));
  reorderPage();
  layout(true);
  const now = shown();
  if (announcer) announcer.textContent = `Moved ${DEVICE_NAMES[id]}, ${now.indexOf(id) + 1} of ${now.length}`;
}

/** puts the 16n just above or below the grid (the bar's 16n menu); returns whether it moved */
export function setSixteenWhere(where: "above" | "below"): boolean {
  if (drag) return false;
  const rest = order.filter((id) => id !== "sixteen");
  const grid = rest.indexOf("grid");
  if (grid < 0) return false;
  const next = moveTo(order, "sixteen", where === "above" ? grid : grid + 1);
  if (next.join() === order.join()) return false;
  setOrder(next);
  reorderPage();
  layout(true);
  return true;
}

/** back to norns, grid, 16n, arc (a double click on any grab spot) */
export function resetOrder() {
  if (drag) return;
  setOrder([...DEVICES]);
  reorderPage();
  layout(true);
}

// ---- dragging ----

let drag: {
  id: DeviceId;
  /** where the block was grabbed, as a fraction of its width and height */
  fx: number;
  fy: number;
  /** the pointer, in #devices' coordinates */
  px: number;
  py: number;
  /** the order before the drag, for Escape */
  from: DeviceId[];
  /** the device just swapped with: not swapped back until the pointer has left it */
  skip: DeviceId | null;
  handle: HTMLElement;
  pointer: number;
} | null = null;

/** the dragged block, under the pointer, at the size of the place it would land in */
function follow() {
  if (!drag) return;
  const el = blocks[drag.id];
  const r = rects[drag.id];
  if (!el || !r) return;
  const x = drag.px - drag.fx * r.w - r.x;
  const y = drag.py - drag.fy * r.h - r.y;
  el.style.transform = `translateX(${x}px) translateY(${y}px)`;
}

const inside = (x: number, y: number, r: Rect | undefined) =>
  !!r && x >= r.x && x <= r.x + r.w && y >= r.y && y <= r.y + r.h;

function onMove(e: PointerEvent) {
  if (!drag || e.pointerId !== drag.pointer || !container) return;
  const box = container.getBoundingClientRect();
  drag.px = e.clientX - box.left;
  drag.py = e.clientY - box.top;
  follow();
  if (drag.skip && !inside(drag.px, drag.py, rects[drag.skip])) drag.skip = null;
  // over another device's place: take it, and the others make room
  const over = shown().find((id) => id !== drag!.id && id !== drag!.skip && inside(drag!.px, drag!.py, rects[id]));
  if (over) {
    drag.skip = over;
    setOrder(moveTo(order, drag.id, order.indexOf(over)));
    layout(true);
  }
}

function onKey(e: KeyboardEvent) {
  if (drag && e.key === "Escape") {
    e.preventDefault();
    e.stopPropagation();
    setOrder(drag.from);
    endDrag();
  }
}

function onUp(e: PointerEvent) {
  if (drag && e.pointerId === drag.pointer) endDrag();
}

function endDrag() {
  if (!drag) return;
  const { handle, pointer, id } = drag;
  handle.removeEventListener("pointermove", onMove);
  handle.removeEventListener("pointerup", onUp);
  handle.removeEventListener("pointercancel", onUp);
  handle.removeEventListener("lostpointercapture", onUp);
  window.removeEventListener("keydown", onKey, true);
  if (handle.hasPointerCapture(pointer)) handle.releasePointerCapture(pointer);
  document.documentElement.classList.remove("dragging-device");
  const el = blocks[id];
  delete el?.dataset.dragging;
  drag = null;
  // land: glide from under the pointer to its place, still on top of the others
  const r = rects[id];
  if (el && r && container) {
    const from = visual(el, container.getBoundingClientRect());
    if (reduced.matches) {
      el.style.transform = "";
      el.style.zIndex = "";
    } else flip(id, el, from, r);
  }
  emit();
  reorderPage();
  layout(true);
}

/** starts dragging a device by its grab spot (a pointerdown on it) */
export function startDrag(id: DeviceId, e: PointerEvent, handle: HTMLElement) {
  const el = blocks[id];
  const r = rects[id];
  if (drag || e.button !== 0 || !el || !r || !container) return;
  e.preventDefault();
  anims.get(id)?.stop(); // its glide only: a fade in carries on
  anims.delete(id);
  const box = container.getBoundingClientRect();
  const v = visual(el, box);
  const px = e.clientX - box.left, py = e.clientY - box.top;
  const vh = v.w * (r.h / r.w);
  drag = {
    id,
    fx: v.w ? (px - v.x) / v.w : 0.5,
    fy: vh ? (py - v.y) / vh : 0,
    px,
    py,
    from: [...order],
    skip: null,
    handle,
    pointer: e.pointerId,
  };
  handle.setPointerCapture(e.pointerId);
  handle.addEventListener("pointermove", onMove);
  handle.addEventListener("pointerup", onUp);
  handle.addEventListener("pointercancel", onUp);
  handle.addEventListener("lostpointercapture", onUp);
  window.addEventListener("keydown", onKey, true);
  document.documentElement.classList.add("dragging-device");
  el.dataset.dragging = "";
  el.style.zIndex = "20";
  follow();
  emit();
}

// ---- start ----

if (container) {
  // the blocks are placed from here on (style.css keeps them in one plain column until then)
  container.dataset.placed = "";
  reorderPage();
  emit();
  layout(false);
  window.addEventListener("resize", () => schedule(false));
  // the strip above the face: its height is room taken from the face, its width what the split
  // must leave it, so a bar that grows (a button appearing) lays the devices out again; and a
  // page that scrolls (a narrow window) moves the face, so the strip follows it
  if (strip) new ResizeObserver(() => schedule(false)).observe(strip);
  let scrolling = false;
  window.addEventListener(
    "scroll",
    () => {
      if (scrolling) return;
      scrolling = true;
      requestAnimationFrame(() => {
        scrolling = false;
        placeStrip();
      });
    },
    { passive: true },
  );
  // a device turned on or off, or a new size (grid.ts and arc.ts set hidden and data-w)
  const mo = new MutationObserver(() => schedule(true));
  // a block's height following its width, or norns' shape once its skin has loaded
  const ro = new ResizeObserver(() => schedule(false));
  for (const id of DEVICES) {
    const el = blocks[id];
    if (!el) continue;
    mo.observe(el, { attributes: true, attributeFilter: ["hidden", "data-w"] });
    ro.observe(el);
  }
  // the controls help growing, shrinking or hidden, at the bottom left or underneath
  const helpRo = new ResizeObserver(() => schedule(true));
  if (help) helpRo.observe(help);
  if (helpBelow) helpRo.observe(helpBelow);
  // #devices narrowing (a scrollbar) or moving down (the sound-stopped banner above it)
  ro.observe(container);
  if (banner) {
    ro.observe(banner);
    mo.observe(banner, { attributes: true, attributeFilter: ["hidden"] });
  }
}
