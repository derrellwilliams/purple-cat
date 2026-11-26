// Turns a filled mask into exactly `count` evenly spaced dots, like the portfolio stipple: random
// throws are rejected when they land closer than `gap` to a dot already placed, so dots spread like
// an engraver's stipple instead of clumping. A grid of cell `gap` keeps the neighbour check cheap.
// Every shape and drawing yields the same count, so dots can fly from one picture to the next.

export type Mask = {
  width: number;
  height: number;
  /** Coverage per pixel (≥128 counts as filled), read every `stride` bytes. */
  alpha: Uint8Array | Uint8ClampedArray;
  stride?: number;
};

/** Mask pixel that maps to the origin, and mask pixels per output unit. */
export type Frame = { cx: number; cy: number; perUnit: number };

export type Sampled = {
  /** Interleaved x, y in output units (y down). */
  homes: Float32Array;
  /** Mean distance between neighbouring dots, in output units: sets the dot size. */
  spacing: number;
  /** For each dot, the mask pixel it came from (to pick up a drawing's colours). */
  source: Int32Array;
};

// Deterministic PRNG so a shape looks the same every time.
export function mulberry32(seed: number) {
  return () => {
    seed |= 0;
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/**
 * Dots inside the mask. Without a `frame`, the filled area is centred and its longer side spans
 * -1 to 1; with one, pixels map through it as given (a drawing stays where it was drawn).
 */
export function sampleMask(mask: Mask, count: number, seed = 7, frame?: Frame): Sampled {
  const { width, height, alpha } = mask;
  const stride = mask.stride ?? 1;
  const inside: number[] = [];
  let minX = width, minY = height, maxX = -1, maxY = -1;
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      if ((alpha[(y * width + x) * stride] ?? 0) < 128) continue;
      inside.push(y * width + x);
      if (x < minX) minX = x;
      if (x > maxX) maxX = x;
      if (y < minY) minY = y;
      if (y > maxY) maxY = y;
    }
  }
  const homes = new Float32Array(count * 2);
  const source = new Int32Array(count);
  if (inside.length === 0) return { homes, spacing: 0, source };

  const { cx, cy, perUnit } = frame ?? {
    cx: (minX + maxX + 1) / 2,
    cy: (minY + maxY + 1) / 2,
    perUnit: Math.max(maxX - minX + 1, maxY - minY + 1) / 2,
  };
  // Filled area in output units.
  const area = inside.length / (perUnit * perUnit);
  const spacing = Math.sqrt(area / count);
  // Random throws stall at about 0.7·area/gap² dots; aim a little past `count` so it's reached.
  const gap = 0.75 * spacing;

  // Neighbour grid over the filled area's bounding box.
  const ox = (minX - cx) / perUnit;
  const oy = (minY - cy) / perUnit;
  const cols = Math.ceil((maxX - minX + 1) / perUnit / gap) + 1;
  const rows = Math.ceil((maxY - minY + 1) / perUnit / gap) + 1;
  const grid = new Int32Array(cols * rows).fill(-1);
  const next = new Int32Array(count).fill(-1);

  const rand = mulberry32(seed);
  let placed = 0;
  const tries = count * 40;
  for (let n = 0; n < tries && placed < count; n++) {
    const p = inside[Math.floor(rand() * inside.length)]!;
    const x = ((p % width) + rand() - cx) / perUnit;
    const y = (Math.floor(p / width) + rand() - cy) / perUnit;
    const gx = Math.min(cols - 1, Math.max(0, Math.floor((x - ox) / gap)));
    const gy = Math.min(rows - 1, Math.max(0, Math.floor((y - oy) / gap)));
    let ok = true;
    search: for (let j = Math.max(0, gy - 1); j <= Math.min(rows - 1, gy + 1); j++) {
      for (let i = Math.max(0, gx - 1); i <= Math.min(cols - 1, gx + 1); i++) {
        for (let k = grid[j * cols + i]!; k !== -1; k = next[k]!) {
          const dx = homes[k * 2]! - x;
          const dy = homes[k * 2 + 1]! - y;
          if (dx * dx + dy * dy < gap * gap) {
            ok = false;
            break search;
          }
        }
      }
    }
    if (!ok) continue;
    homes[placed * 2] = x;
    homes[placed * 2 + 1] = y;
    source[placed] = p;
    next[placed] = grid[gy * cols + gx]!;
    grid[gy * cols + gx] = placed;
    placed++;
  }
  // Rarely short (thin shapes): top up with plain random points inside.
  for (; placed < count; placed++) {
    const p = inside[Math.floor(rand() * inside.length)]!;
    homes[placed * 2] = ((p % width) + rand() - cx) / perUnit;
    homes[placed * 2 + 1] = (Math.floor(p / width) + rand() - cy) / perUnit;
    source[placed] = p;
  }
  return { homes, spacing, source };
}

/**
 * Which new home each dot flies to: both sets are ranked by angle around their centre and paired by
 * rank, so dots on the left go to the left and the morph swirls instead of crossing in a tangle.
 * Returns the order: dot i flies to new home `order[i]`.
 */
export function pairOrder(from: Float32Array, to: Float32Array): Int32Array {
  const n = Math.min(from.length, to.length) / 2;
  const rank = (pts: Float32Array) => {
    let mx = 0, my = 0;
    for (let i = 0; i < n; i++) {
      mx += pts[i * 2]!;
      my += pts[i * 2 + 1]!;
    }
    mx /= n;
    my /= n;
    const keys = new Float64Array(n);
    for (let i = 0; i < n; i++) keys[i] = Math.atan2(pts[i * 2 + 1]! - my, pts[i * 2]! - mx);
    return Array.from({ length: n }, (_, i) => i).sort((a, b) => keys[a]! - keys[b]!);
  };
  const a = rank(from);
  const b = rank(to);
  const order = new Int32Array(n);
  for (let r = 0; r < n; r++) order[a[r]!] = b[r]!;
  return order;
}
