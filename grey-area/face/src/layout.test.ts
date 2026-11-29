// layout.test.ts - fit() and the order helpers against numbers worked out by hand.
// The shapes are rounded so the sums are easy to follow: norns 760 x 494 (0.65), the grid 128
// 760 x 380 (0.5), the arc 4 760 x 190 (0.25), the 16n 760 x 376 (0.495), the shields norns
// (the shield's own board, 85.09 x 80.01 mm) 564 x 531 (0.941). The area is a 1440 x 900
// window less the page's margins: 16 px each side, 70 px at the top for the strip above the
// face (measured: the logo, the link and the control bar, 54 px today) and 16 at the bottom.
import { describe, expect, it } from "vitest";
import { cleanOrder, fit, fitColumn, fitFill, fitSplit, moveTo, type Box } from "./layout";

const NORNS: Box = { id: "norns", w: 760, ratio: 0.65 };
const GRID: Box = { id: "grid", w: 760, ratio: 0.5 };
const ARC: Box = { id: "arc", w: 760, ratio: 0.25 };
const SIXTEEN: Box = { id: "sixteen", w: 760, ratio: 0.495 };
const SHIELDS: Box = { id: "norns", w: 564, ratio: 801 / 851 };
const WIDE = { x: 16, y: 70, w: 1408, h: 814 };
// an iPad on its side (portrait), less the same margins
const PORTRAIT = { x: 16, y: 70, w: 736, h: 938 };
const OPTS = { gap: 16, fitHeight: true, minScale: 0.4, maxScale: 1 };
const BIG = { ...OPTS, maxScale: 1.2 };
const SCALE = 736 / 760; // the width's scale on the portrait iPad below

describe("fit", () => {
  it("draws norns alone at its full size, centred", () => {
    const f = fit([NORNS], WIDE, OPTS);
    expect(f.mode).toBe("column");
    expect(f.scale).toBe(1);
    // (1408 - 760) / 2 = 324 in from the area's left; (814 - 494) / 2 = 160 down
    expect(f.rects.norns).toEqual({ x: 340, y: 230, w: 760, h: 494 });
  });

  it("puts norns left and grid and arc on its right when all three are on", () => {
    const f = fit([NORNS, GRID, ARC], WIDE, OPTS);
    // split: (1408 - 16) / (760 + 760) = 0.9158 beats the column's 782 / 1064 = 0.7349
    expect(f.mode).toBe("split");
    expect(f.scale).toBeCloseTo(1392 / 1520, 12);
    const { norns, grid, arc } = f.rects;
    // 760 x 0.9158 = 696 each; 696 + 16 + 696 fills the 1408 exactly, so it starts at 16
    expect(norns.x).toBeCloseTo(16, 9);
    expect(norns.w).toBeCloseTo(696, 9);
    expect(grid.x).toBeCloseTo(16 + 696 + 16, 9);
    expect(arc.x).toBeCloseTo(728, 9);
    // norns 452.4 high, centred: 70 + (814 - 452.4) / 2
    expect(norns.y).toBeCloseTo(250.8, 9);
    // grid 348 + 16 + arc 174 = 538, centred on the same middle: 70 + (814 - 538) / 2 = 208
    expect(grid.y).toBeCloseTo(208, 9);
    expect(arc.y).toBeCloseTo(208 + 348 + 16, 9);
    expect(arc.h).toBeCloseTo(174, 9);
  });

  it("keeps a column when it fits the window at full size", () => {
    // norns + arc: 494 + 16 + 190 = 700 fits in 814 at scale 1; the split would be 0.9158
    const f = fit([NORNS, ARC], WIDE, OPTS);
    expect(f.mode).toBe("column");
    expect(f.scale).toBe(1);
    expect(f.rects.norns.y).toBe(70 + (814 - 700) / 2);
    expect(f.rects.arc.y).toBe(f.rects.norns.y + 494 + 16);
  });

  it("puts whichever device is first on the left", () => {
    const f = fit([GRID, NORNS, ARC], WIDE, OPTS);
    expect(f.mode).toBe("split");
    expect(f.rects.grid.x).toBeCloseTo(16, 9);
    expect(f.rects.norns.x).toBeCloseTo(728, 9);
    expect(f.rects.norns.y).toBeLessThan(f.rects.arc.y);
  });

  it("stacks full width on a narrow window and lets the page scroll", () => {
    const narrow = { x: 16, y: 70, w: 360, h: 600 };
    const f = fit([NORNS, GRID, ARC], narrow, { ...OPTS, fitHeight: false });
    expect(f.mode).toBe("column");
    expect(f.scale).toBeCloseTo(360 / 760, 12);
    expect(f.rects.norns.x).toBeCloseTo(16, 9);
    expect(f.rects.norns.y).toBe(70); // from the top: the shortcuts follow straight after
    // (494 + 380 + 190) x 360 / 760 = 504, plus two gaps: only the width set the scale
    expect(f.h).toBeCloseTo(536, 9);
  });

  it("each device still fits the height on its own on a narrow, short window", () => {
    // a phone on its side: 700 wide, 300 high. Width alone allows 700 / 760 = 0.92, but norns
    // must fit 300 high: 300 / 494 = 0.607
    const f = fit([NORNS, GRID], { x: 0, y: 0, w: 700, h: 300 }, { ...OPTS, fitHeight: false });
    expect(f.scale).toBeCloseTo(300 / 494, 12);
  });

  it("stops shrinking a column at minScale and lets it run past the bottom", () => {
    // 300 high: (300 - 32) / 1064 = 0.25 is below 0.4, so 0.4, and 1064 x 0.4 + 32 = 457.6
    const short = { x: 16, y: 70, w: 1408, h: 300 };
    const f = fitColumn([NORNS, GRID, ARC], short, OPTS);
    expect(f.scale).toBe(0.4);
    expect(f.h).toBeCloseTo(457.6, 9);
    expect(f.rects.norns.y).toBe(70); // from the top, not centred off the top of the page
  });

  it("has nothing to place when no device is shown", () => {
    expect(fit([], WIDE, OPTS)).toEqual({ mode: "column", scale: 1, rects: {}, h: 0 });
  });
});

describe("growing past the natural size (maxScale)", () => {
  it("draws a device alone bigger than 760, centred", () => {
    const f = fit([NORNS], WIDE, BIG);
    expect(f.mode).toBe("column");
    expect(f.scale).toBe(1.2);
    // 760 x 1.2 = 912 wide, 592.8 high; (1408 - 912) / 2 = 248 in from the left,
    // (814 - 592.8) / 2 = 110.6 down
    expect(f.rects.norns?.x).toBe(264);
    expect(f.rects.norns?.w).toBeCloseTo(912, 9);
    expect(f.rects.norns?.h).toBeCloseTo(592.8, 9);
    expect(f.rects.norns?.y).toBeCloseTo(180.6, 9);
  });

  it("still keeps one scale in the split, so the devices grow together", () => {
    // the split is width-bound here: 1392 / (760 + 380) = 1.22 would be 1.2, but the grid
    // 64's 380 only; with the grid 128 the split keeps 0.9158 and maxScale changes nothing
    const f = fit([NORNS, GRID], WIDE, BIG);
    expect(f.mode).toBe("split");
    expect(f.scale).toBeCloseTo(1392 / 1520, 12);
  });
});

describe("fill: the face gives way, the instruments keep the width", () => {
  // the portrait iPad's numbers, worked out from the shapes: the instruments at the width's
  // scale (SCALE), the face with the height that is left
  const FACE_H = 564 * (801 / 851);

  it("is a column with three devices: the shield face is nearly square", () => {
    // the shields face, the 16n and the grid do not fit the height at the width's scale,
    // and the face has to shrink for the fill: under half size, so it stands down and the
    // column (one scale for all) wins
    const f = fit([SHIELDS, SIXTEEN, GRID], PORTRAIT, BIG);
    expect(f.mode).toBe("column");
    expect(f.scale).toBeCloseTo(906 / (FACE_H + 756.2), 12);
  });

  it("is just the column at the width's scale when nothing needs to give way", () => {
    // the shields face and one grid fit the height at the width's scale: both draw 736
    // wide, and the column (one scale for all) is preferred on the tie
    const f = fit([SHIELDS, GRID], PORTRAIT, BIG);
    expect(f.mode).toBe("column");
    expect(f.scale).toBeCloseTo(SCALE, 12);
    expect(f.rects.grid?.w).toBeCloseTo(736, 9);
  });

  it("stays out of the way when the face is as wide as the instruments", () => {
    // the full-size face: shrinking it would only shrink the screen, so the split and the
    // column decide as before - here the column, on a window taller than wide
    const f = fit([NORNS, GRID, ARC], PORTRAIT, BIG);
    expect(f.mode).toBe("column");
    expect(f.scale).toBeCloseTo(906 / 1064, 12);
  });

  it("gives the face room on a wide window instead of squeezing it under half size", () => {
    // the shields face and the grid on the 1440 x 900 window: the instruments take 912
    // (1.2 x 760) and leave the face 342 high - over half its 531, so the fill stands:
    // everything grows, and the grid is 20% wider than its natural 760
    const f = fit([SHIELDS, GRID], WIDE, BIG);
    expect(f.mode).toBe("fill");
    expect(f.rects.grid?.w).toBeCloseTo(912, 9);
    expect(f.rects.norns?.w).toBeCloseTo(342 / (801 / 851), 9);
  });

  it("lets the split keep a face that would drop under half size", () => {
    // the shields face, the 16n and the grid on the 1440 x 900 window: at the whole width
    // the face would fall under half its size, so the fill stands down and the split (one
    // scale for all) wins, everything side by side and near full size
    const f = fit([SHIELDS, SIXTEEN, GRID], WIDE, BIG);
    expect(f.mode).toBe("split");
    expect(f.scale).toBeCloseTo(1392 / 1324, 12);
  });
});

describe("fitFill on its own", () => {
  it("fills the width with the instruments and what is left with the face", () => {
    const f = fitFill([SHIELDS, GRID], PORTRAIT, BIG);
    expect(f.mode).toBe("fill");
    expect(f.rects.grid?.w).toBeCloseTo(736, 9);
    // the face never grows past the instruments' scale: as wide as the grid, not wider
    expect(f.rects.norns?.w).toBeCloseTo(564 * SCALE, 9);
    expect(f.h).toBeCloseTo(564 * SCALE * (801 / 851) + 368 + 16, 9);
  });
});

describe("leftCut: the face above the help, the instruments at the full height", () => {
  // the controls help sits at the bottom left: the face's column may not reach down into it,
  // while the grid and the 16n beside it run the window's whole height
  it("holds the face's column short and leaves the instruments their height", () => {
    // the cut at 400: 400 / (564 x 801/851 = 530.86) = 0.7535, under the width's 1392 / 1324
    const f = fit([SHIELDS, GRID, SIXTEEN], WIDE, { ...OPTS, leftCut: 400 });
    expect(f.mode).toBe("split");
    expect(f.scale).toBeCloseTo(400 / (564 * (801 / 851)), 9);
    // the face is as tall as its column allows (400), centred in it, from the area's top
    expect(f.rects.norns?.h).toBeCloseTo(400, 6);
    expect(f.rects.norns?.y).toBeCloseTo(70, 6);
    // the instruments are centred in the whole 814, not in the 400
    expect(f.rects.grid?.h).toBeCloseTo(760 * f.scale * 0.5, 9);
    expect(f.rects.grid?.y).toBeCloseTo(70 + (814 - (756.2 * f.scale + 16)) / 2, 6);
    expect(f.rects.sixteen?.y).toBeCloseTo((f.rects.grid?.y ?? 0) + (f.rects.grid?.h ?? 0) + 16, 6);
  });

  it("changes nothing when the cut is lower than the area", () => {
    const plain = fitSplit([SHIELDS, GRID, SIXTEEN], WIDE, OPTS);
    const cut = fitSplit([SHIELDS, GRID, SIXTEEN], WIDE, { ...OPTS, leftCut: WIDE.h + 100 });
    expect(cut.scale).toBe(plain.scale);
    expect(cut.rects).toEqual(plain.rects);
  });
});

describe("moveTo", () => {
  it("moves a device to a place in the order", () => {
    expect(moveTo(["norns", "grid", "arc"], "arc", 0)).toEqual(["arc", "norns", "grid"]);
    expect(moveTo(["norns", "grid", "arc"], "norns", 1)).toEqual(["grid", "norns", "arc"]);
    expect(moveTo(["norns", "grid", "arc"], "norns", 9)).toEqual(["grid", "arc", "norns"]);
    expect(moveTo(["norns", "grid", "arc"], "grid", -1)).toEqual(["grid", "norns", "arc"]);
  });
});

describe("cleanOrder", () => {
  it("keeps a good saved order", () => {
    expect(cleanOrder(["arc", "norns", "grid", "sixteen"])).toEqual(["arc", "norns", "grid", "sixteen"]);
  });
  it("drops unknown and repeated ids and adds missing ones in their usual place", () => {
    expect(cleanOrder(["grid", "tape", "grid"])).toEqual(["grid", "norns", "sixteen", "arc"]);
  });
  it("falls back to norns, grid, 16n, arc for anything that isn't a list", () => {
    expect(cleanOrder(null)).toEqual(["norns", "grid", "sixteen", "arc"]);
    expect(cleanOrder("arc")).toEqual(["norns", "grid", "sixteen", "arc"]);
  });
  it("puts a 16n saved before it existed below the grid, not at the end", () => {
    expect(cleanOrder(["norns", "grid", "arc"])).toEqual(["norns", "grid", "sixteen", "arc"]);
    expect(cleanOrder(["arc", "norns"])).toEqual(["arc", "norns", "grid", "sixteen"]);
  });
});
