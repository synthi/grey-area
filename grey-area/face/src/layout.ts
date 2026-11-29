// layout.ts - where the norns, the 16n, the grid and the arc sit on the page: the sums only,
// no page. devices.ts measures the page, calls fit() and moves the blocks; these are kept apart
// so the sums can be tested with numbers worked out by hand (layout.test.ts).
//
// Every device has a natural width (the largest it is drawn: norns and the grid 128 are 760 px)
// and a fixed shape (height / width). All of them are scaled by one factor, so they keep their
// sizes relative to each other, and three arrangements are tried:
//   column - one above the other, each centred (the page as it always was)
//   split  - the first device on the left, the rest stacked in a column on its right
//   fill   - the first device above, the rest below it at the area's full width, the first
//            device giving way (narrower) instead of the instruments
// On wide windows the one that draws the grid widest wins (or, with no grid on, the first
// device), sized so it all fits the window's height; the fill only counts when the first
// device is narrower than the instruments (the shields face) and stays over half size. On
// narrow ones it is always the column, and the page scrolls.
//
// The order is a list of device ids, saved in this browser (devices.ts). It is kept in an
// object ({ order }) so a later "drag anywhere" can save positions beside it.

export type Box = { id: string; w: number; ratio: number };
export type Area = { x: number; y: number; w: number; h: number };
export type Rect = { x: number; y: number; w: number; h: number };
export type Fit = {
  mode: "column" | "split" | "fill";
  scale: number;
  rects: Record<string, Rect>;
  h: number;
};
export type FitOptions = {
  gap: number;
  fitHeight: boolean;
  minScale: number;
  maxScale: number;
  /** a height the split's left column may not reach down to, in px: something else drawn under
   * it, the controls help at the bottom left, while the column on its right runs the full
   * height */
  leftCut?: number;
};

export const DEVICES = ["norns", "grid", "sixteen", "arc"] as const;
export type DeviceId = (typeof DEVICES)[number];
/** how the page names each device in running text (the handles, what a screen reader hears) */
export const DEVICE_NAMES: Record<DeviceId, string> = {
  norns: "norns",
  sixteen: "16n",
  grid: "grid",
  arc: "arc",
};

const sum = (xs: number[]) => xs.reduce((a, b) => a + b, 0);

/** one above the other, each centred across, all scaled by one factor: as big as the width allows,
 * and (fitHeight) small enough that the whole column fits the height, or (not fitHeight) that
 * each device fits it on its own, the page scrolling between them. Never below minScale, and
 * never above maxScale, unless the width needs it. */
export function fitColumn(boxes: Box[], area: Area, { gap, fitHeight, minScale, maxScale }: FitOptions): Fit {
  const heights = boxes.map((b) => b.w * b.ratio);
  const byWidth = area.w / Math.max(...boxes.map((b) => b.w));
  const byHeight = fitHeight
    ? (area.h - gap * (boxes.length - 1)) / sum(heights)
    : area.h / Math.max(...heights);
  const scale = Math.min(maxScale, byWidth, Math.max(minScale, byHeight));
  const total = sum(heights) * scale + gap * (boxes.length - 1);
  // centred in the height it fits, else from the top (and on a narrow window, always from the
  // top: what follows on the page comes straight after)
  let y = area.y + (fitHeight ? Math.max(0, (area.h - total) / 2) : 0);
  const rects: Record<string, Rect> = {};
  for (const b of boxes) {
    const w = b.w * scale, h = w * b.ratio;
    rects[b.id] = { x: area.x + (area.w - w) / 2, y, w, h };
    y += h + gap;
  }
  return { mode: "column", scale, rects, h: total };
}

/** the first device on the left, the others stacked on its right, each centred in its
 * column, the two columns centred on the same middle line. Scaled as big as fits both the
 * width and the height, up to maxScale. The left column may be told how far down it can reach
 * (leftCut): the instruments' column keeps the full height, so a face can sit above something
 * drawn under it - the controls help - while the grid and the 16n run beside it. */
export function fitSplit(boxes: Box[], area: Area, { gap, maxScale, leftCut }: FitOptions): Fit {
  const [left, ...right] = boxes;
  const rightW = Math.max(...right.map((b) => b.w));
  const rightH = sum(right.map((b) => b.w * b.ratio));
  const deep = Math.max(1, Math.min(area.h, leftCut ?? area.h));
  const scale = Math.min(
    maxScale,
    (area.w - gap) / (left.w + rightW),
    deep / (left.w * left.ratio),
    (area.h - gap * (right.length - 1)) / rightH,
  );
  const lw = left.w * scale, lh = lw * left.ratio, cw = rightW * scale;
  const x0 = area.x + (area.w - (lw + gap + cw)) / 2;
  const rects: Record<string, Rect> = {};
  rects[left.id] = { x: x0, y: area.y + (deep - lh) / 2, w: lw, h: lh };
  const stack = rightH * scale + gap * (right.length - 1);
  let y = area.y + (area.h - stack) / 2;
  for (const b of right) {
    const w = b.w * scale, h = w * b.ratio;
    rects[b.id] = { x: x0 + lw + gap + (cw - w) / 2, y, w, h };
    y += h + gap;
  }
  return { mode: "split", scale, rects, h: Math.max(lh, stack) };
}

/** the first device above, the rest below it as wide as the area is. The instruments (the
 * grid, the 16n, the arc) keep the whole width; the first device (the face) gives way: it
 * takes only the height left over, drawn narrower at its own scale, so a tall window wastes
 * no width on the panel above. The instruments never shrink below minScale (then the page
 * scrolls, as the column's does), and the face never grows past the instruments' scale. */
export function fitFill(boxes: Box[], area: Area, { gap, maxScale, minScale }: FitOptions): Fit {
  const [first, ...rest] = boxes;
  if (!rest.length) return fitColumn(boxes, area, { gap, fitHeight: false, minScale, maxScale });
  const restW = Math.max(...rest.map((b) => b.w));
  const restH = sum(rest.map((b) => b.w * b.ratio));
  // the instruments as wide as the width allows, and as tall as the face at minScale leaves
  const byWidth = area.w / restW;
  const byHeight = (area.h - gap * rest.length - minScale * first.w * first.ratio) / restH;
  const scale = Math.min(maxScale, byWidth, Math.max(minScale, byHeight));
  // the face takes the height that is left, at its own scale
  const left = area.h - restH * scale - gap * rest.length;
  const firstScale = Math.max(minScale, Math.min(scale, left / (first.w * first.ratio)));
  const firstW = Math.min(first.w * firstScale, area.w);
  const total = firstW * first.ratio + restH * scale + gap * rest.length;
  const rects: Record<string, Rect> = {};
  let y = area.y + Math.max(0, (area.h - total) / 2);
  rects[first.id] = { x: area.x + (area.w - firstW) / 2, y, w: firstW, h: firstW * first.ratio };
  y += firstW * first.ratio + gap;
  for (const b of rest) {
    const w = b.w * scale, h = w * b.ratio;
    rects[b.id] = { x: area.x + (area.w - w) / 2, y, w, h };
    y += h + gap;
  }
  return { mode: "fill", scale, rects, h: total };
}

/** what an arrangement is worth: the grid drawn as wide as it can be is what the layout is
 * for (the grid and the 16n are played with, the rest is watched); with no grid shown, the
 * first device in the order */
function worth(f: Fit, first: string): number {
  return f.rects.grid?.w ?? f.rects[first]?.w ?? 0;
}

/** the arrangement for these devices, in this order: on a wide window, whichever of the
 * three draws the grid (or the first device) widest, preferring the split, then the column,
 * when two are within half a pixel. The fill only counts when it has a job: the face is
 * narrower than the instruments are (the shields face beside a full-width grid) and stays
 * over half size - with the full-width face the split and the column already use the whole
 * width, and shrinking the face would only shrink the screen. */
export function fit(boxes: Box[], area: Area, opts: FitOptions): Fit {
  if (!boxes.length) return { mode: "column", scale: 1, rects: {}, h: 0 };
  const column = fitColumn(boxes, area, opts);
  if (!opts.fitHeight || boxes.length < 2) return column;
  const first = boxes[0];
  const split = fitSplit(boxes, area, opts);
  const fill = fitFill(boxes, area, opts);
  const fr = fill.rects[first.id];
  const restW = Math.max(...boxes.slice(1).map((b) => b.w));
  const offers = !!fr && first.w < restW && fr.w >= first.w / 2;
  const tries = offers ? [split, column, fill] : [split, column];
  const best = Math.max(...tries.map((f) => worth(f, first.id)));
  return tries.find((f) => worth(f, first.id) >= best - 0.5) ?? column;
}

/** `order` with `id` moved to index `to` (clamped to the list) */
export function moveTo<T>(order: readonly T[], id: T, to: number): T[] {
  const rest = order.filter((x) => x !== id);
  const at = Math.max(0, Math.min(rest.length, to));
  return [...rest.slice(0, at), id, ...rest.slice(at)];
}

/** a saved order made safe: known ids only, each once, and any missing ones slipped in
 * where they belong - a 16n saved before it existed goes above the grid, not at the end */
export function cleanOrder(saved: unknown): DeviceId[] {
  const ids = Array.isArray(saved) ? saved : [];
  const out: DeviceId[] = [];
  for (const id of ids) if ((DEVICES as readonly unknown[]).includes(id) && !out.includes(id)) out.push(id);
  for (const id of DEVICES) {
    if (out.includes(id)) continue;
    // after the last known device that comes before it in the usual order, else at the end
    let best = -1;
    for (let i = 0; i < DEVICES.indexOf(id); i++) {
      const seen = out.indexOf(DEVICES[i]);
      if (seen >= 0) best = Math.max(best, seen);
    }
    out.splice(best >= 0 ? best + 1 : out.length, 0, id);
  }
  return out;
}
