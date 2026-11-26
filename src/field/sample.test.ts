import { describe, expect, it } from "vitest";
import { pairOrder, sampleMask } from "./sample";

// A filled circle of radius r in a w×h mask.
function disc(width: number, r: number, height = width) {
  const alpha = new Uint8Array(width * height);
  for (let y = 0; y < height; y++)
    for (let x = 0; x < width; x++)
      if (Math.hypot(x + 0.5 - width / 2, y + 0.5 - height / 2) <= r) alpha[y * width + x] = 255;
  return { width, height, alpha };
}

describe("sampleMask", () => {
  it("places exactly the asked-for number of dots, all inside the shape", () => {
    const { homes } = sampleMask(disc(200, 80), 3000);
    expect(homes.length).toBe(6000);
    for (let i = 0; i < 3000; i++) expect(Math.hypot(homes[i * 2]!, homes[i * 2 + 1]!)).toBeLessThanOrEqual(1.02);
  });

  it("spreads dots evenly: no two closer than the target gap", () => {
    const n = 2000;
    const { homes, spacing } = sampleMask(disc(200, 80), n);
    expect(spacing).toBeCloseTo(Math.sqrt(Math.PI / n), 2);
    let close = 0;
    for (let i = 0; i < n; i++)
      for (let j = i + 1; j < n; j++)
        if (Math.hypot(homes[i * 2]! - homes[j * 2]!, homes[i * 2 + 1]! - homes[j * 2 + 1]!) < 0.75 * spacing * 0.95) close++;
    expect(close).toBe(0);
  });

  it("reads one byte in four from canvas RGBA data", () => {
    const { width, height, alpha } = disc(64, 20);
    const rgba = new Uint8ClampedArray(width * height * 4);
    alpha.forEach((a, i) => (rgba[i * 4 + 3] = a));
    expect(sampleMask({ width, height, alpha: rgba.subarray(3), stride: 4 }, 200).homes).toEqual(
      sampleMask({ width, height, alpha }, 200).homes,
    );
  });

  it("handles wide masks (a name) and fits the longer side to -1…1", () => {
    const { homes } = sampleMask(disc(300, 20, 60), 500);
    let maxX = 0;
    for (let i = 0; i < 500; i++) maxX = Math.max(maxX, Math.abs(homes[i * 2]!));
    expect(maxX).toBeGreaterThan(0.9);
    expect(maxX).toBeLessThanOrEqual(1.01);
  });

  it("maps through a given frame, so a drawing stays where it was drawn", () => {
    // Disc centred at (50, 50) in a 200×100 mask; origin at the mask centre, 50 px per unit.
    const { width, height, alpha } = disc(100, 10);
    const wide = new Uint8Array(200 * 100);
    for (let y = 0; y < 100; y++) for (let x = 0; x < 100; x++) wide[y * 200 + x] = alpha[y * width + x]!;
    const { homes, source } = sampleMask({ width: 200, height, alpha: wide }, 50, 1, { cx: 100, cy: 50, perUnit: 50 });
    for (let i = 0; i < 50; i++) {
      expect(Math.hypot(homes[i * 2]! + 1, homes[i * 2 + 1]!)).toBeLessThanOrEqual(0.22);
      expect(wide[source[i]!]).toBe(255);
    }
  });

  it("returns zeros for an empty mask instead of failing", () => {
    const r = sampleMask({ width: 8, height: 8, alpha: new Uint8Array(64) }, 10);
    expect(r.homes.every((v) => v === 0)).toBe(true);
    expect(r.spacing).toBe(0);
  });
});

describe("pairOrder", () => {
  it("gives every dot one of the new homes, each used once", () => {
    const from = sampleMask(disc(100, 40), 500, 1).homes;
    const to = sampleMask(disc(100, 20), 500, 2).homes;
    const order = pairOrder(from, to);
    expect(new Set(order).size).toBe(500);
  });

  it("keeps dots on the same side as they fly", () => {
    const from = sampleMask(disc(100, 40), 400, 1).homes;
    const to = sampleMask(disc(100, 40), 400, 5).homes;
    const order = pairOrder(from, to);
    let same = 0;
    for (let i = 0; i < 400; i++) if (Math.sign(from[i * 2]!) === Math.sign(to[order[i]! * 2]!)) same++;
    expect(same / 400).toBeGreaterThan(0.9);
  });
});
