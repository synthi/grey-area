// norns-art.test.ts - checks norns-art.ts's sums and the black skin's numbers (pnpm test)
import { describe, expect, test } from "vitest";
import { insideLine, nornsShapes, type NornsArtSpec, type RectSpec } from "./norns-art";
import blackJson from "../public/skins/black/skin.json?raw";
import shieldJson from "../public/skins/shield/skin.json?raw";

/** the numbers every face gives: its units, its screen, the glass round it, its controls and its
 * fourth encoder. A face drawn from numbers gives all its parts too (NornsArtSpec); one that
 * brings its own SVG instead gives `art` and only the `enc` its fourth knob is drawn with */
type FaceJson = Partial<NornsArtSpec> & {
  viewBox: number[];
  screen: { x: number; y: number; w: number; h: number };
  glass: RectSpec;
  controls: Record<string, { cx: number; cy: number; r: number }>;
  fates: { e4: { cx: number; cy: number; r: number } };
};

const black = JSON.parse(blackJson) as NornsArtSpec & FaceJson & {
  /** the shields face: an SVG of its own, in its own units */
  shields: FaceJson;
};

const shield = JSON.parse(shieldJson) as NornsArtSpec &
  FaceJson & { width: number; label: { lines: string[] } };

describe("insideLine", () => {
  test("covers exactly r - w/2 to r", () => {
    // a knob's rim: 2.90132 wide inside the gap's edge at 76
    const l = insideLine(76, 2.90132);
    expect(l.r - l["stroke-width"] / 2).toBeCloseTo(76 - 1.45066, 10);
    expect(l.r + l["stroke-width"] / 2).toBeCloseTo(76, 10);
    expect(l).toEqual({ r: 76 - 2.90132 / 4, "stroke-width": 2.90132 / 2 });
  });
});

describe("nornsShapes", () => {
  const shapes = nornsShapes(black, black.controls);

  test("5 jacks, the body, the glass, then 4 circles for each of the 6 controls", () => {
    expect(shapes).toHaveLength(5 + 1 + 1 + 6 * 4);
    expect(shapes.slice(0, 7).map((s) => s.part)).toEqual([
      "jack", "jack", "jack", "jack", "jack", "body", "glass",
    ]);
    expect(shapes.slice(7).map((s) => s.part)).toEqual(
      Array.from({ length: 6 }, () => ["well", "rim", "cap", "bevel"]).flat(),
    );
  });

  test("the jacks sit along the top at their own x", () => {
    expect(shapes.slice(0, 5).map((s) => s.attrs.x)).toEqual([110, 284, 458, 632, 808]);
    for (const s of shapes.slice(0, 5)) expect(s.attrs).toMatchObject({ y: 0, width: 81, height: 26, rx: 6 });
  });

  test("the body and glass outlines are their edge width", () => {
    expect(shapes[5].attrs).toEqual({ x: 1, y: 15, width: 1573, height: 1014, rx: 16, "stroke-width": 3.10855 });
    expect(shapes[6].attrs).toEqual({ x: 125, y: 586, width: 687, height: 355, rx: 6, "stroke-width": 4.14474 });
  });

  test("keys and knobs take their own sizes, round their control's centre", () => {
    const at = (id: string) => {
      const i = Object.keys(black.controls).indexOf(id);
      return shapes.slice(7 + i * 4, 11 + i * 4);
    };
    const [well, , cap] = at("k1");
    expect(well.attrs).toEqual({ cx: 176, cy: 417, r: 48 });
    expect(cap.attrs).toEqual({ cx: 176, cy: 417, r: 38.526 });
    const [ewell, erim, ecap, ebevel] = at("e2");
    expect(ewell.attrs).toEqual({ cx: 1106, cy: 686, r: 76 });
    expect(ecap.attrs).toEqual({ cx: 1106, cy: 686, r: 64.5 });
    expect(erim.attrs.r).toBeCloseTo(76 - 2.90132 / 4, 10);
    expect(ebevel.attrs.r).toBeCloseTo(64.5 - 6.2171 / 4, 10);
  });
});

describe("the black skin", () => {
  test("each key's hit area is its gap; each knob's sits just inside it", () => {
    for (const [id, c] of Object.entries(black.controls)) {
      if (id[0] === "k") expect(c.r).toBe(black.key.well);
      else expect(c.r).toBeLessThan(black.enc.well);
    }
  });

  test("the screen is inside the glass, 24 units in at the left and 18 at the top", () => {
    const { screen: s, glass: g } = black;
    expect(s.x - g.x).toBe(24);
    expect(s.y - g.y).toBe(18);
    expect(s.x + s.w).toBeLessThan(g.x + g.w);
    expect(s.y + s.h).toBeLessThan(g.y + g.h);
  });

  test("every shape is inside the viewBox (outlines may overhang it by half their width)", () => {
    const [vx, vy, vw, vh] = black.viewBox;
    for (const s of nornsShapes(black, black.controls)) {
      const a = s.attrs;
      const half = (a["stroke-width"] ?? 0) / 2;
      const [x0, y0, x1, y1] =
        s.tag === "rect"
          ? [a.x, a.y, a.x + a.width, a.y + a.height]
          : [a.cx - a.r - half, a.cy - a.r - half, a.cx + a.r + half, a.cy + a.r + half];
      expect(x0).toBeGreaterThanOrEqual(vx);
      expect(y0).toBeGreaterThanOrEqual(vy);
      expect(x1).toBeLessThanOrEqual(vx + vw);
      expect(y1).toBeLessThanOrEqual(vy + vh);
    }
  });

  test("the sizes are the ones read off the Figma export it replaced", () => {
    // the export's paths, e.g. K1's top "M176 455.527 C197.277 455.527 214.526 438.278 ...":
    // r = 214.526 - 176, and the curve's handle 21.277 is 0.5523 r, as for a circle
    expect(black.key).toEqual({ well: 48, rim: 2.90132, cap: 38.526, bevel: 6.2171 });
    expect(black.enc).toEqual({ well: 76, rim: 2.90132, cap: 64.5, bevel: 6.2171 });
    expect(21.277 / black.key.cap).toBeCloseTo(0.5523, 3);
  });
});

describe("the shield skin", () => {
  test("reuses the black norns' keys, knobs, glass and screen, size for size", () => {
    expect(shield.key).toEqual(black.key);
    expect(shield.enc).toEqual(black.enc);
    for (const k of ["w", "h", "r", "edge"] as const) expect(shield.glass[k]).toBe(black.glass[k]);
    expect([shield.screen.w, shield.screen.h]).toEqual([black.screen.w, black.screen.h]);
    expect(shield.screen.x - shield.glass.x).toBe(24);
    expect(shield.screen.y - shield.glass.y).toBe(18);
    for (const [id, c] of Object.entries(shield.controls)) expect(c.r).toBe(black.controls[id].r);
  });

  test("is drawn at the black norns' scale: 760 px for 1575 units", () => {
    expect(shield.width).toBeCloseTo((shield.viewBox[2] * 760) / 1575, 0);
  });

  test("no jacks, the body, the glass, then the same 6 controls", () => {
    const shapes = nornsShapes(shield, shield.controls);
    expect(shapes.slice(0, 2).map((s) => s.part)).toEqual(["body", "glass"]);
    expect(Object.keys(shield.controls).sort()).toEqual(Object.keys(black.controls).sort());
    expect(shapes).toHaveLength(2 + 6 * 4);
  });

  test("every shape is inside the viewBox, and no two controls' gaps touch the glass or each other", () => {
    const [vx, vy, vw, vh] = shield.viewBox;
    for (const s of nornsShapes(shield, shield.controls)) {
      const a = s.attrs;
      const half = (a["stroke-width"] ?? 0) / 2;
      const [x0, y0, x1, y1] =
        s.tag === "rect"
          ? [a.x, a.y, a.x + a.width, a.y + a.height]
          : [a.cx - a.r - half, a.cy - a.r - half, a.cx + a.r + half, a.cy + a.r + half];
      expect(x0).toBeGreaterThanOrEqual(vx);
      expect(y0).toBeGreaterThanOrEqual(vy);
      expect(x1).toBeLessThanOrEqual(vx + vw);
      expect(y1).toBeLessThanOrEqual(vy + vh);
    }
    const well = (id: string) => (id[0] === "k" ? shield.key.well : shield.enc.well);
    const ids = Object.keys(shield.controls);
    const g = shield.glass;
    for (const [i, a] of ids.entries()) {
      const c = shield.controls[a];
      // nearest point of the glass to the control's centre is further than its gap
      const nx = Math.max(g.x, Math.min(c.cx, g.x + g.w)), ny = Math.max(g.y, Math.min(c.cy, g.y + g.h));
      expect(Math.hypot(c.cx - nx, c.cy - ny)).toBeGreaterThan(well(a));
      for (const b of ids.slice(i + 1)) {
        const d = shield.controls[b];
        expect(Math.hypot(c.cx - d.cx, c.cy - d.cy)).toBeGreaterThan(well(a) + well(b));
      }
    }
  });

  test("the label names the norns through {name}", () => {
    expect(shield.label.lines).toContain("{name}");
  });
});

describe("the fourth encoder", () => {
  // every face that draws one gives it in its own units, from the numbers of its own knobs
  const faces: Record<string, FaceJson> = {
    "the black norns": black,
    "the black skin's shields face": black.shields,
    "the shield skin": shield,
  };

  test("on the full face it is above E3, on E1's row", () => {
    const e4 = black.fates.e4;
    expect(e4.cx).toBe(black.controls.e3.cx);
    expect(e4.cy).toBe(black.controls.e1.cy);
    expect(e4.r).toBe(black.controls.e1.r);
  });

  // on both shields faces E1 stands directly over E3, so above E3 is E1's own place: the knob
  // goes in that same back row, one pitch past K1 (the pair's own step, further out)
  for (const name of ["the black skin's shields face", "the shield skin"]) {
    test(`on ${name} it is E1's row, one pitch past K1`, () => {
      const { k1, e1 } = faces[name].controls;
      const e4 = faces[name].fates.e4;
      expect(e4.cx).toBeCloseTo(k1.cx - (e1.cx - k1.cx), 6);
      expect(e4.cy).toBe(e1.cy);
      expect(e4.r).toBe(e1.r); // its hit area, as the knobs beside it have theirs
    });
  }

  for (const [name, face] of Object.entries(faces)) {
    test(`on ${name} the knob fits the board, clear of the others and the glass`, () => {
      const e4 = face.fates.e4;
      const well = face.enc?.well ?? e4.r;
      const [vx, vy, vw, vh] = face.viewBox;
      expect(e4.cx - well).toBeGreaterThanOrEqual(vx);
      expect(e4.cy - well).toBeGreaterThanOrEqual(vy);
      expect(e4.cx + well).toBeLessThanOrEqual(vx + vw);
      expect(e4.cy + well).toBeLessThanOrEqual(vy + vh);
      for (const [id, c] of Object.entries(face.controls)) {
        // an art face gives no key/enc to read a gap from: its controls' own r (their hit areas)
        const gap = id[0] === "k" ? (face.key?.well ?? c.r) : (face.enc?.well ?? c.r);
        expect(Math.hypot(c.cx - e4.cx, c.cy - e4.cy)).toBeGreaterThan(gap + well);
      }
      const g = face.glass;
      const nx = Math.max(g.x, Math.min(e4.cx, g.x + g.w));
      const ny = Math.max(g.y, Math.min(e4.cy, g.y + g.h));
      expect(Math.hypot(e4.cx - nx, e4.cy - ny)).toBeGreaterThan(well);
    });
  }
});
