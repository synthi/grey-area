// face.ts - the norns face in a browser window, linked to matron.
//
// matron (portable build) listens on ws://127.0.0.1:5558 (face_link.c). It
// sends a binary frame whenever the panel changes; this page sends back
//   "k <n> <z>"  key n (1-3) down (1) or up (0)
//   "e <n> <d>"  encoder n (1-4) turned d detents (4 is the Fates' extra knob: see below)
//   "f <n> <v>"  the 16n's fader n (1-16) at value v (0-127) (sixteen.ts)
//   "h"          hello: send the current frame
// matron posts the keys and encoders as the same events the device's own
// controls make, and the faders as MIDI into its virtual 16n device.
//
// The norns is a skin: skin.json gives the size of every part (the body, the
// jacks, the glass, the keys and knobs) and where the screen and the six
// controls are, and norns-art.ts draws it from those numbers in the theme's
// colours. A skin can bring its own SVG instead (`art`). Swap skins with
// ?skin=name (a folder in skins/), and a skin's shields face with ?face=shields|full.
//
// A skin may also give a fourth encoder (its fates block): norns has three knobs,
// the Fates has four, and scripts written for it turn enc(4). It is off unless the
// bar's norns menu turns it on (?fates=1|0, remembered as ga-fates), since nothing
// on a Mac has a knob there; no art has one, so it is drawn from the face's own
// numbers (fates.e4 for where it sits, enc for the knob, as the other knobs are)
// and sends "e 4 d" like the rest. matron keeps four slots (lua/core/encoders.lua,
// as the Fates fork does) and face_link.c takes "e 4 ...".

import { ENCMAP, forPageUI, hold, keyFor } from "./keys";
import { W, H, MODE, parseFrame, render, hexToLinear, type Frame } from "./light";
import { statusLine } from "./live-text";
import { keyLight, knobLight, knobTurned, resetKnobs, screenSpill } from "./face-lights";
import { listenForEnding, onEnding, type Ending } from "./run-ending";
import { controlShapes, drawNorns, drawShapes, type LabelSpec, type NornsArtSpec, type RectSpec } from "./norns-art";
import { FADE_MS, TV_OFF_MS, fadeFrame, seeded, shownLevels, tvOffFrame } from "./tv-off";

const params = new URLSearchParams(location.search);
// ---- which skin ---------------------------------------------------------
// A skin is a folder in public/skins: its skin.json, and either its parts or an art SVG. The
// norns menu picks one and this browser remembers it (?skin= picks one for a link or a test, and
// the menu's own pick clears it, so the menu always wins afterwards).

/** the skins that ship with the page, in the norns menu's order */
export const SKINS: readonly { id: string; label: string }[] = [
  { id: "black", label: "norns" },
  { id: "shield", label: "norns shield" },
];
const SKIN_KEY = "ga-skin";

/** drops one of the page's query switches once the menu has picked it, so a link's choice
 * (?skin=, ?face=, ?fates=) doesn't keep winning over the one just made */
function clearQuery(name: string): void {
  const url = new URL(location.href);
  if (!url.searchParams.has(name)) return;
  url.searchParams.delete(name);
  history.replaceState(null, "", url);
}

function loadSkin(): string {
  const asked = params.get("skin"); // ?skin= wins, for testing and links
  if (asked) return asked;
  try {
    return localStorage.getItem(SKIN_KEY) || "black";
  } catch {
    return "black"; // private window
  }
}

let SKIN = loadSkin();
const MATRON_PORT = 5558;
/** matron's address; matronURL() sets it, from what the face server says (?matron= wins) */
let URL_ = params.get("matron") || `ws://127.0.0.1:${MATRON_PORT}`;
/** which norns this face is, for a skin's label ({name} in its lines): A unless ?name= says */
const NAME = params.get("name") || "A";
// level 1's glow, to match the device by eye (light.ts GLOW until photos calibrate it)
const glowParam = parseFloat(params.get("glow") ?? "");
const GLOW_ = Number.isFinite(glowParam) ? glowParam : undefined;
const PX_PER_DETENT_WHEEL = 40; // wheel or trackpad scroll per encoder step
const PX_PER_DETENT_DRAG = 12; // pointer drag per encoder step
const DEG_PER_DETENT = 15; // only for the marker on the knob
// the turn mark, in the skin's own units (the black art is 1 unit per Figma px):
// a rounded line, 5 wide by 15 tall, in the LED colour (--norns-light)
const MARKER_W = 5;
const MARKER_H = 15;

const link = document.getElementById("link") as HTMLElement;
const linkText = statusLine(
  "link",
  document.getElementById("status") as HTMLElement,
  document.getElementById("link-text") as HTMLElement,
);
const device = document.getElementById("device") as HTMLElement;

// ---- face size: the whole panel, or the shields one ----------------------
// A skin can offer a shields face beside its full one (the black skin does):
// the norns shield, which is square, has no controls beside the screen and a
// much bigger one - which also leaves more of the window for the grid. Skins
// without a shields block just stay full (?face=shields|full, or the bar's
// norns menu; remembered here per browser, so an iPad can go shields alone).

export type FaceSize = "full" | "shields";
const FACE_SIZES: readonly FaceSize[] = ["full", "shields"];
const FACE_SIZE_KEY = "ga-face-size";

let faceSize: FaceSize = loadFaceSize();

function isFaceSize(v: string | null): v is FaceSize {
  return FACE_SIZES.includes(v as FaceSize);
}

function loadFaceSize(): FaceSize {
  const asked = params.get("face"); // ?face= wins, for testing and links
  if (isFaceSize(asked)) return asked;
  try {
    const saved = localStorage.getItem(FACE_SIZE_KEY);
    if (isFaceSize(saved)) return saved;
  } catch {
    /* private window */
  }
  return "full";
}

const sizeListeners = new Set<(s: FaceSize) => void>();

/** calls back with the face size (and the one now); returns an unsubscribe */
export function onFaceSize(l: (s: FaceSize) => void): () => void {
  sizeListeners.add(l);
  l(faceSize);
  return () => sizeListeners.delete(l);
}

/** switches the face to another size, redrawing it in place (the link, the
 * keys held and the frame all carry on; only the art and its layers change) */
export function setFaceSize(s: FaceSize): void {
  if (s === faceSize) return;
  faceSize = s;
  try {
    localStorage.setItem(FACE_SIZE_KEY, s);
  } catch {
    /* private window */
  }
  clearQuery("face"); // the menu's pick beats a link's ?face=
  build().catch((err) => {
    console.error(err);
    setStatus(`Can't load skin "${SKIN}"`, "error", `Can't load skin "${SKIN}": ${err}`);
  });
  for (const l of sizeListeners) l(faceSize);
}

// ---- the skin built now --------------------------------------------------
/** what the face is drawn from now: the skin's folder, whether it offers a shields face (the
 * norns menu greys Face out for a skin that has one face only), and whether the face built now
 * gives a fourth encoder (the menu greys Fates out for one that doesn't) */
export type SkinInfo = { name: string; shields: boolean; fates: boolean };
let skinInfo: SkinInfo = { name: SKIN, shields: false, fates: true };
const skinListeners = new Set<(s: SkinInfo) => void>();

/** calls back with the skin built (and whether it has a shields face); returns an unsubscribe */
export function onSkin(l: (s: SkinInfo) => void): () => void {
  skinListeners.add(l);
  l(skinInfo);
  return () => skinListeners.delete(l);
}

/** switches to another skin, redrawing the face in place as setFaceSize does: the link, the keys
 * held and the frame all carry on. The menu's pick clears a link's ?skin= */
export function setSkin(name: string): void {
  if (name === SKIN) return;
  SKIN = name;
  try {
    localStorage.setItem(SKIN_KEY, name);
  } catch {
    /* private window */
  }
  clearQuery("skin");
  build().catch((err) => {
    console.error(err);
    setStatus(`Can't load skin "${SKIN}"`, "error", `Can't load skin "${SKIN}": ${err}`);
  });
}

// ---- the fourth encoder: the Fates' extra knob ---------------------------
// norns has three; the Fates has four, and scripts written for it turn enc(4).
// A skin that can draw one says where and how (skin.json's fates block: both
// faces of the black skin have it). This page's is off until the bar's norns
// menu turns it on, and remembered here per browser, like the face size
// (?fates=1|0 picks one for a link or a test).

const FATES_KEY = "ga-fates";

let fates = loadFates();

function loadFates(): boolean {
  const asked = params.get("fates");
  if (asked === "1" || asked === "0") return asked === "1";
  try {
    return localStorage.getItem(FATES_KEY) === "on";
  } catch {
    return false; // private window
  }
}

const fatesListeners = new Set<(on: boolean) => void>();

/** calls back with whether the fourth encoder is on (and its state now); returns an unsubscribe */
export function onFates(l: (on: boolean) => void): () => void {
  fatesListeners.add(l);
  l(fates);
  return () => fatesListeners.delete(l);
}

/** whether the face built now has a knob 4: the skin gives one and the option is on */
let hasE4 = false;

/** turns the fourth encoder on or off, redrawing the face in place (the link, the keys
 * held and the frame carry on, as with setFaceSize) */
export function setFates(on: boolean): void {
  if (on === fates) return;
  fates = on;
  try {
    localStorage.setItem(FATES_KEY, on ? "on" : "off");
  } catch {
    /* private window */
  }
  clearQuery("fates"); // the menu's pick beats a link's ?fates=
  build().catch((err) => {
    console.error(err);
    setStatus(`Can't load skin "${SKIN}"`, "error", `Can't load skin "${SKIN}": ${err}`);
  });
  for (const l of fatesListeners) l(fates);
}

let ws: WebSocket | null = null;
/** keys that were down when the link dropped */
const stuck = new Set<number>();
let frames = 0;

function send(msg: string) {
  if (ws && ws.readyState === WebSocket.OPEN) ws.send(msg);
}

/** send a line to matron on this link, from the page's other devices (the
 * 16n's faders); false while the link is down */
export function sendFace(msg: string): boolean {
  if (ws && ws.readyState === WebSocket.OPEN) {
    ws.send(msg);
    return true;
  }
  return false;
}

// ---- keys: held from any source (pointer, keyboard, latch) ----------------

/** sources holding each key down, so a click and a keypress don't fight */
const held: Record<number, Set<string>> = { 1: new Set(), 2: new Set(), 3: new Set() };
const keyEls: Record<number, SVGElement> = {};

function press(n: number, source: string, down: boolean) {
  if (hold(held[n], source, down)) {
    const now = held[n].size > 0;
    send(`k ${n} ${now ? 1 : 0}`);
    keyEls[n]?.classList.toggle("down", now);
  }
}

function releaseAll() {
  for (const n of [1, 2, 3]) for (const s of [...held[n]]) press(n, s, false);
}

// ---- encoders: one event per detent, as the device's encoders send ------
// (batching detents into one "e n 5" would change what scripts and the
// menu's acceleration see)

const angle: Record<number, number> = { 1: 0, 2: 0, 3: 0, 4: 0 };
const markerEls: Record<number, SVGElement> = {};

function turn(n: number, d: number) {
  const step = d > 0 ? 1 : -1;
  for (let i = 0; i < Math.abs(d); i++) send(`e ${n} ${step}`);
  angle[n] += d * DEG_PER_DETENT;
  markerEls[n]?.setAttribute("transform", `rotate(${angle[n]})`);
  knobTurned(n, d, angle[n]);
}

// ---- skin ---------------------------------------------------------------

const SVGNS = "http://www.w3.org/2000/svg";

/** the fourth encoder (the Fates' extra knob): where it sits. Only there while the option
 * is on (the bar's norns menu, ?fates=1); the knob itself is drawn from the face's `enc`. */
interface FatesSpec {
  e4: { cx: number; cy: number; r: number };
}

/** one face of a skin: its parts, the screen and the controls, all in its own units (the
 * viewBox). The parts (NornsArtSpec) are drawn by norns-art.ts, unless `art` names an SVG to
 * show instead, drawn in the same units. */
interface SkinSpec extends Partial<Omit<NornsArtSpec, "glass">> {
  /** an SVG in the skin's folder to show instead of drawing the parts (optional) */
  art?: string;
  viewBox: [number, number, number, number];
  screen: { x: number; y: number; w: number; h: number };
  /** the glass round the screen, also the screenshot's margin (a drawn skin needs it; an `art`
   * skin without it gets no margin) */
  glass?: RectSpec;
  controls: Record<string, { cx: number; cy: number; r: number }>;
  /** the fourth encoder, for scripts written for a Fates (optional: no knob 4 without it) */
  fates?: FatesSpec;
  /** the width this face is drawn at, in px (devices.ts scales from it). Skins
   * give it for the shields face, so its knobs and keys come out a size that
   * sits right for its own board; the full face keeps its 760. */
  w?: number;
}

/** skin.json: the full face, and (optional) the shields one beside it */
interface Skin extends SkinSpec {
  /** a description of the skin, for whoever reads skin.json (not shown on the page) */
  note?: string;
  /** the shields face: the same colours and controls on the shield's square
   * board, a bigger screen in the middle and the controls along its edges.
   * Without it the skin has one face only (?face=shields stays full). */
  shields?: SkinSpec;
  /** the widest the face is drawn, in page px (the black norns is 760); the shield is narrower,
   * so both are drawn at one scale beside the grid and arc */
  width?: number;
  /** small text printed on the body, {name} standing for the norns' name (optional) */
  label?: LabelSpec;
}

/** the parts to draw, or null when the skin doesn't give them all */
function artSpec(skin: Skin): NornsArtSpec | null {
  const { body, jacks, glass, key, enc } = skin;
  return body && jacks && glass && key && enc ? { body, jacks, glass, key, enc } : null;
}

/** linear r, g, b of a CSS colour (the theme's --screen-pixel), whatever its notation: the
 * browser draws it and reads the pixel back. White if it isn't a colour. */
function colorToLinear(css: string): number[] {
  const c = document.createElement("canvas");
  c.width = c.height = 1;
  const ctx = c.getContext("2d", { willReadFrequently: true });
  if (!ctx || !css) return hexToLinear("#ffffff");
  ctx.fillStyle = "#ffffff";
  ctx.fillStyle = css;
  ctx.fillRect(0, 0, 1, 1);
  const [r, g, b] = ctx.getImageData(0, 0, 1, 1).data;
  return hexToLinear("#" + ((1 << 24) | (r << 16) | (g << 8) | b).toString(16).slice(1));
}

interface Face {
  ctx: CanvasRenderingContext2D;
  tint: number[];
  /** the screen's light on the panel round the glass, from each drawn frame (face-lights.ts) */
  spill: (rgba: Uint8ClampedArray) => void;
}

/** the face as built now (null until the skin has loaded, or if it failed) */
let current: Face | null = null;

let screen: HTMLCanvasElement | null = null;
/** the 128 x 64 screen canvas, once the skin has loaded (the control bar's screenshot) */
export function screenCanvas(): HTMLCanvasElement | null {
  return screen;
}

/** how far the glass reaches past the screen, in screen pixels (each side the same: the
 * average of left and right, and of top and bottom), so a screenshot can keep the black margin
 * the screen has on the device. Zero until the skin has loaded, or if it gives no glass. */
export interface GlassMargin {
  x: number;
  y: number;
}
let glass: GlassMargin = { x: 0, y: 0 };
export function screenGlass(): GlassMargin {
  return glass;
}

/** the norns' art and where the screen sits on it, in the skin's units, for a screenshot or
 * recording of the whole device (null until the skin has loaded, or if it has no art) */
export interface DeviceArt {
  svg: SVGSVGElement;
  viewBox: [number, number, number, number];
  screen: { x: number; y: number; w: number; h: number };
}
let art: DeviceArt | null = null;
export function deviceArt(): DeviceArt | null {
  return art;
}

/** each frame the screen draws, as the canvas's own RGBA (128 x 64 x 4), for the control bar's
 * recording. Only drawn frames: a still screen sends none, so a listener holds the last one. */
type FrameListener = (rgba: Uint8ClampedArray) => void;
const frameListeners = new Set<FrameListener>();
let lastPixels: Uint8ClampedArray | null = null;
export function onScreenFrame(fn: FrameListener): () => void {
  frameListeners.add(fn);
  return () => frameListeners.delete(fn);
}
/** what the screen shows now (null before the first frame); the listener's array is reused */
export function screenPixels(): Uint8ClampedArray | null {
  return lastPixels;
}

/** builds the face for the size picked now: fetches the skin, then clears
 * #device and rebuilds the art, the screen canvas and the controls in it */
async function build(): Promise<void> {
  const base = `skins/${SKIN}/`;
  const skin: Skin = await (await fetch(base + "skin.json")).json();
  const spec = faceSize === "shields" && skin.shields ? skin.shields : skin;
  const [vx, vy, vw, vh] = spec.viewBox;

  // a key held while the size changes would stay down in matron: let it up first
  releaseAll();
  for (const n of [1, 2, 3, 4]) {
    delete keyEls[n];
    delete markerEls[n];
  }
  // the knobs' rings and trails go with the face they were drawn in (a fourth one when the
  // Fates option is off, or added when it comes on)
  resetKnobs();
  device.replaceChildren();
  device.style.aspectRatio = `${vw} / ${vh}`;
  // the width the face is drawn at: its own (a skin with a shields face gives the built face
  // one), else the skin's (a skin whose one face is narrower, as the shield), else the black one
  device.dataset.w = String(spec.w ?? skin.width ?? 760); // devices.ts places and scales it

  // the Fates' fourth knob, while the option is on: the art draws it with the other knobs, from
  // the face's own enc numbers, so it looks like its neighbours and takes the theme's colours
  // (a skin that gives no fates block has no knob 4: nothing is drawn, and e 4 is dropped rather
  // than sent to a norns with nothing there - the menu says so, from canE4)
  const canE4 = !!spec.fates;
  const e4 = fates && spec.fates ? spec.fates.e4 : null;
  hasE4 = !!e4;

  const artBox = document.createElement("div");
  artBox.className = "layer";
  const parts = artSpec(spec);
  if (spec.art || !parts) {
    artBox.innerHTML = spec.art ? await (await fetch(base + spec.art)).text() : "";
    const svg = artBox.querySelector("svg");
    svg?.setAttribute("width", "100%");
    svg?.setAttribute("height", "100%");
    if (!spec.art) console.error(`grey-area face: skin ${SKIN} has neither art nor all its parts`);
    // an art face isn't drawn by norns-art, so its knob 4 is the one shape drawn here: the same
    // four circles a control gets, in the same classes and so the same colours. They go into the
    // art's own SVG, in its units, so a whole-device capture (deviceArt, below) has them too
    if (e4 && spec.enc) {
      const shapes = drawShapes(controlShapes(spec.enc, e4), spec.viewBox);
      if (svg) for (const node of [...shapes.childNodes]) svg.appendChild(node);
      else artBox.appendChild(shapes);
    }
  } else {
    // a skin's name plate (the shield's): {name} is this norns' letter, ?name= or A
    const label = skin.label && { ...skin.label, lines: skin.label.lines.map((l) => l.replaceAll("{name}", NAME)) };
    artBox.appendChild(drawNorns(parts, e4 ? { ...spec.controls, e4 } : spec.controls, spec.viewBox, label));
  }
  device.appendChild(artBox);
  const artSvg = artBox.querySelector("svg");
  // the face built now: a skin with a shields face draws in its own units and puts its screen
  // where its own numbers say, not the full face's (the capture menu works the whole device out
  // from these)
  if (artSvg) art = { svg: artSvg, viewBox: spec.viewBox, screen: spec.screen };

  // the screen's light round the glass: a layer between the art and the screen canvas
  const s = spec.screen;
  if (spec.glass) {
    const g = spec.glass;
    const unit = s.w / W; // skin units per screen pixel
    glass = {
      x: (s.x - g.x + (g.x + g.w - (s.x + s.w))) / 2 / unit,
      y: (s.y - g.y + (g.y + g.h - (s.y + s.h))) / 2 / unit,
    };
  }
  const spillLayer = document.createElementNS(SVGNS, "svg") as SVGSVGElement;
  spillLayer.setAttribute("viewBox", spec.viewBox.join(" "));
  spillLayer.setAttribute("class", "layer lights");
  spillLayer.setAttribute("aria-hidden", "true");
  // a lit pixel's colour is the theme's (theme.css)
  const spill = screenSpill(spillLayer, s, "var(--screen-pixel)");
  device.appendChild(spillLayer);

  // the screen: a 128 x 64 canvas scaled up without smoothing
  const canvas = document.createElement("canvas");
  canvas.width = W;
  canvas.height = H;
  canvas.className = "screen";
  // a name for screen readers; attributes don't touch the pixels
  canvas.setAttribute("role", "img");
  canvas.setAttribute("aria-label", "norns screen");
  Object.assign(canvas.style, {
    left: `${((s.x - vx) / vw) * 100}%`,
    top: `${((s.y - vy) / vh) * 100}%`,
    width: `${(s.w / vw) * 100}%`,
    height: `${(s.h / vh) * 100}%`,
  });
  device.appendChild(canvas);
  screen = canvas;

  // the controls: a transparent overlay in the art's own coordinates
  const over = document.createElementNS(SVGNS, "svg");
  over.setAttribute("viewBox", spec.viewBox.join(" "));
  over.setAttribute("class", "layer controls");
  // the skin's own six, then (with the Fates option on) the fourth encoder, whose knob the art
  // has already drawn: here it gets its hit area, ring, trail and turn marker
  const entries: { id: string; at: { cx: number; cy: number; r: number } }[] = Object.entries(
    spec.controls,
  ).map(([id, at]) => ({ id, at }));
  if (e4) entries.push({ id: "e4", at: e4 });
  for (const { id, at: c } of entries) {
    const n = Number(id.slice(1));
    const g = document.createElementNS(SVGNS, "g");
    g.setAttribute("transform", `translate(${c.cx} ${c.cy})`);
    g.setAttribute("class", `control ${id[0] === "k" ? "key" : "enc"}`);
    const hit = document.createElementNS(SVGNS, "circle");
    hit.setAttribute("r", String(c.r));
    hit.setAttribute("class", "hit");
    g.appendChild(hit);
    const title = document.createElementNS(SVGNS, "title");
    title.textContent = id.toUpperCase();
    g.appendChild(title);
    if (id[0] === "k") {
      keyLight(g, c.r);
      keyEls[n] = g;
      wireKey(g, n);
    } else {
      knobLight(g, c.r, n);
      // the real knobs have no marker; this only shows a turn
      const marker = document.createElementNS(SVGNS, "rect");
      marker.setAttribute("x", String(-MARKER_W / 2));
      marker.setAttribute("y", String(-c.r * 0.64 - MARKER_H / 2));
      marker.setAttribute("width", String(MARKER_W));
      marker.setAttribute("height", String(MARKER_H));
      marker.setAttribute("rx", String(MARKER_W / 2));
      marker.setAttribute("class", "marker");
      const spin = document.createElementNS(SVGNS, "g");
      spin.appendChild(marker);
      g.appendChild(spin);
      markerEls[n] = spin;
      if (angle[n]) spin.setAttribute("transform", `rotate(${angle[n]})`);
      wireEncoder(g, n);
    }
    over.appendChild(g);
  }
  device.appendChild(over);
  if (params.has("hits")) device.classList.add("show-hits");

  const pixel = getComputedStyle(document.documentElement).getPropertyValue("--screen-pixel").trim();
  current = {
    ctx: canvas.getContext("2d") as CanvasRenderingContext2D,
    tint: colorToLinear(pixel),
    spill,
  };
  // the link may already be up (a size change, or a late skin): ask for the
  // frame now, so the new canvas doesn't sit blank until the next redraw
  if (ws && ws.readyState === WebSocket.OPEN) send("h");

  // the menu: this skin's name, whether Face means anything for it, and whether it has a knob 4
  skinInfo = { name: SKIN, shields: !!skin.shields, fates: canE4 };
  for (const l of skinListeners) l(skinInfo);
}

function wireKey(el: SVGElement, n: number) {
  el.addEventListener("pointerdown", (e) => {
    e.preventDefault();
    // shift-click latches the key down (click again to let go), so two keys
    // can be held with one mouse
    if (e.shiftKey) {
      press(n, "latch", !held[n].has("latch"));
      return;
    }
    el.setPointerCapture(e.pointerId);
    press(n, `p${e.pointerId}`, true);
  });
  const up = (e: PointerEvent) => press(n, `p${e.pointerId}`, false);
  el.addEventListener("pointerup", up);
  el.addEventListener("pointercancel", up);
}

function wireEncoder(el: SVGElement, n: number) {
  let wheel = 0;
  el.addEventListener(
    "wheel",
    (e) => {
      e.preventDefault();
      // scrolling up (or two fingers up on a trackpad) turns clockwise
      // deltaMode 1 is lines, 2 is pages: turn both into pixels
      const scale = e.deltaMode === 1 ? 16 : e.deltaMode === 2 ? 16 * 20 : 1;
      wheel -= e.deltaY * scale;
      const d = Math.trunc(wheel / PX_PER_DETENT_WHEEL);
      if (d !== 0) {
        wheel -= d * PX_PER_DETENT_WHEEL;
        turn(n, d);
      }
    },
    { passive: false },
  );
  // drag up or right to turn clockwise
  let drag: { id: number; acc: number; x: number; y: number } | null = null;
  el.addEventListener("pointerdown", (e) => {
    e.preventDefault();
    el.setPointerCapture(e.pointerId);
    drag = { id: e.pointerId, acc: 0, x: e.clientX, y: e.clientY };
    el.classList.add("active");
  });
  el.addEventListener("pointermove", (e) => {
    if (!drag || e.pointerId !== drag.id) return;
    drag.acc += e.clientX - drag.x - (e.clientY - drag.y);
    drag.x = e.clientX;
    drag.y = e.clientY;
    const d = Math.trunc(drag.acc / PX_PER_DETENT_DRAG);
    if (d !== 0) {
      drag.acc -= d * PX_PER_DETENT_DRAG;
      turn(n, d);
    }
  });
  const end = () => {
    drag = null;
    el.classList.remove("active");
  };
  el.addEventListener("pointerup", end);
  el.addEventListener("pointercancel", end);
}

// ---- keyboard ---------------------------------------------------------

window.addEventListener("keydown", (e) => {
  if (e.metaKey || e.ctrlKey || e.altKey) return;
  if (forPageUI(e)) return; // typed into a menu, the panel or a field (keys.ts)
  const k = keyFor(e.code);
  if (k) {
    // also keeps Space from scrolling the page or pressing a focused button (Enter still does)
    e.preventDefault();
    // each key is its own source, so Space and 1 both down keep K1 held until both are up
    if (!e.repeat) press(k, e.code, true);
    return;
  }
  const enc = ENCMAP[e.code];
  if (enc && (enc[0] !== 4 || hasE4)) {
    e.preventDefault();
    turn(enc[0], enc[1]); // holding the key keeps turning, at the key repeat rate
  }
});
window.addEventListener("keyup", (e) => {
  const k = keyFor(e.code);
  if (!k) return;
  // a button presses itself on Space's key up, so the up needs stopping too, while Space was
  // holding K1 (it wasn't if it went down in a menu or a field)
  if (held[k].has(e.code)) e.preventDefault();
  press(k, e.code, false);
});
// a key held while the window loses focus would otherwise stay down in matron
window.addEventListener("blur", releaseAll);

// ---- link -----------------------------------------------------------

/** the link line at the top left: its text, and its dot's colour (ok, wait or error). The text
 * is announced once per change and shimmers while it waits (live-text.ts). It is one word, next
 * to the logo; the hover text adds matron's address (and is all there is on narrow windows,
 * where only the dot shows) */
function setStatus(text: string, state: string, hover = `${text} - matron at ${URL_}`) {
  linkText(text, state);
  link.title = hover;
  link.dataset.state = state;
  // the key and knob rings breathe faintly until matron answers (face-lights.ts)
  device.classList.toggle("waiting", state === "wait");
}

/** true between a lost link and the next one: the line keeps saying "Reconnecting" through
 * the retries, rather than flipping to "Connecting" and back every second */
let retrying = false;

/** why Grey Area went, when the run script said (run-ending.ts): "stop" until the next
 * start, "restart" while it comes back, "" when it didn't say (matron alone went) */
let ending: "" | Ending = "";
/** a restart that hasn't come back in this long has failed somewhere (the terminal or
 * lifecycle.log says where): the line goes back to Reconnecting rather than shimmer forever */
const RESTART_MS = 60000;
let restartTimer = 0;

/** the line while the link is down: Stopped and Restarting say what the run script is doing;
 * otherwise matron went on its own, and the page keeps trying */
function showDown() {
  if (ending === "stop") setStatus("Stopped", "off", "Stopped - start again with grey-area/run");
  else setStatus(ending === "restart" ? "Restarting" : "Reconnecting", "wait");
}

onEnding((why) => {
  ending = why;
  clearTimeout(restartTimer);
  if (why === "stop") switchOff();
  if (why === "restart") {
    restartTimer = window.setTimeout(() => {
      ending = "";
      if (!(ws && ws.readyState === WebSocket.OPEN)) showDown();
    }, RESTART_MS);
  }
  // the link may still be up for a moment: matron is stopped at the same time as the server
  if (!(ws && ws.readyState === WebSocket.OPEN)) showDown();
});

/** what the face server said about this run (/api/info), asked once */
interface FaceInfo {
  grid?: boolean;
  lan?: string | null;
  lanurl?: string | null;
}
let infoReq: Promise<FaceInfo | null> | null = null;
/** /api/info, or null when something else serves the page (a plain static server has none) */
function faceInfo(): Promise<FaceInfo | null> {
  infoReq ??= fetch("/api/info", { headers: { "X-Grey-Area": "1" }, cache: "no-store" })
    .then((r) => (r.ok ? (r.json() as Promise<FaceInfo>) : null))
    .catch(() => null);
  return infoReq;
}

/** The address to reach matron on. On this Mac it listens on 127.0.0.1 (face_link.c); with the
 * face served to this network too (the bar's iPad / LAN setting, which run-norns-mac.sh passes
 * to matron as GA_FACE_URL) it listens on every address, and this page must use the address the
 * bar shows rather than its own: on an iPad 127.0.0.1 is the iPad itself, which is what left the
 * screen black and the line saying Reconnecting while the grid, which goes through the face
 * server, kept working. */
async function matronURL(): Promise<string> {
  const given = params.get("matron");
  if (given) return given;
  const info = await faceInfo();
  const onThisMac = ["localhost", "127.0.0.1", "[::1]", "::1"].includes(location.hostname);
  if (info?.lan === "on" && !onThisMac) {
    // the address the bar shows, when the server names one: an IPv4 address, where a .local
    // name also answers with IPv6 addresses that matron doesn't listen on
    let host = location.hostname;
    try {
      if (info.lanurl) host = new URL(info.lanurl).hostname;
    } catch {
      // not a URL: the name the page was opened by, then
    }
    return `ws://${host}:${MATRON_PORT}`;
  }
  return `ws://127.0.0.1:${MATRON_PORT}`;
}

/** the server says why it is going on the grid's and arc's streams; with no virtual grid or
 * arc neither is open, so listen on a stream of its own (run-ending.ts). Served by any other
 * static server /api/info doesn't answer, and the line says Reconnecting as before. */
async function watchRun() {
  const info = await faceInfo();
  if (!info || info.grid) return;
  listenForEnding(new EventSource("/api/run/events"));
}

// ---- switching off ----------------------------------------------------

const reducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)");
/** the last frame matron sent, which the switch-off starts from */
let lastFrame: Frame | null = null;
/** the switch-off's animation frame while it plays: matron's own frames are ignored meanwhile */
let offRaf = 0;
let switchingOff = false;

/** the screen goes off like an old TV (tv-off.ts), or fades under reduced motion. Page only:
 * the run script is already stopping Grey Area, so this never holds it up. It draws into
 * whichever face is built now (`current`), as the frames do. */
function switchOff() {
  const face = current;
  if (!face || !lastFrame || switchingOff) return;
  switchingOff = true;
  const ctx = face.ctx;
  const img = ctx.createImageData(W, H);
  const from = shownLevels(lastFrame);
  // drawn with the last frame's panel settings, so the greys match what was showing
  const f: Frame = { ...lastFrame, on: true, mode: MODE.NORMAL, pixels: new Uint8Array(W * H) };
  const fade = reducedMotion.matches;
  const length = fade ? FADE_MS : TV_OFF_MS;
  const rand = seeded(Date.now());
  const start = performance.now();
  const step = () => {
    const t = performance.now() - start;
    if (fade) fadeFrame(t, from, f.pixels);
    else tvOffFrame(t, from, rand, f.pixels);
    render(f, face.tint, img.data, GLOW_);
    ctx.putImageData(img, 0, 0);
    face.spill(img.data);
    offRaf = t < length ? requestAnimationFrame(step) : 0;
  };
  offRaf = requestAnimationFrame(step);
}

/** the link to matron. It outlives skin rebuilds (a size change rebuilds the
 * face but keeps this socket), and renders into whatever face is built now. */
function connect() {
  const img = new ImageData(W, H);
  if (!retrying) setStatus("Connecting", "wait");
  // matron's socket is a nanomsg bus, which only answers this subprotocol
  ws = new WebSocket(URL_, "bus.sp.nanomsg.org");
  ws.binaryType = "arraybuffer";
  ws.onopen = () => {
    retrying = false;
    ending = "";
    // back on: matron's frames draw again, over whatever the switch-off left
    cancelAnimationFrame(offRaf);
    switchingOff = false;
    clearTimeout(restartTimer);
    setStatus("Connected", "ok");
    // a key that was down when the link dropped never got its key up
    for (const n of stuck) send(`k ${n} 0`);
    stuck.clear();
    send("h");
  };
  ws.onmessage = (ev) => {
    if (!(ev.data instanceof ArrayBuffer)) return;
    const f = parseFrame(ev.data);
    if (!f) return;
    lastFrame = f;
    if (switchingOff || !current) return;
    render(f, current.tint, img.data, GLOW_);
    current.ctx.putImageData(img, 0, 0);
    current.spill(img.data);
    frames++;
    lastPixels = img.data;
    for (const fn of frameListeners) fn(img.data);
  };
  ws.onclose = () => {
    // keys held here are gone with the link: clear our side, and send their
    // key up as soon as the link is back
    for (const n of [1, 2, 3]) {
      if (held[n].size > 0) stuck.add(n);
      held[n].clear();
      keyEls[n]?.classList.remove("down");
    }
    retrying = true;
    showDown();
    setTimeout(() => connect(), 1000);
  };
}

watchRun();
build()
  .then(async () => {
    URL_ = await matronURL(); // before connect, so the hover text names the one in use
    connect();
  })
  .catch((err) => {
    console.error(err);
    // the line stays short; the hover text (and the console) has the details, not matron's address
    setStatus(`Can't load skin "${SKIN}"`, "error", `Can't load skin "${SKIN}": ${err}`);
  });

// for the screenshot loop and tests
Object.assign(window, { gaFace: { frames: () => frames, turn, press, setFates } });
