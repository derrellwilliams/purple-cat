import { shapePaths, type ShapeName } from "../design/icons.gen";
import type { ColorName } from "../design/palette";
import type { Picture } from "../field/field";
import { sampleMask } from "../field/sample";
import { childName } from "./name.gen";

export type PictureId = ShapeName | "name";

// Each picture's two colours: dots blend from the first (top) to the second (bottom).
export const pictures: { id: PictureId; colors: [ColorName, ColorName] }[] = [
  { id: "cat", colors: ["purple", "blue"] },
  { id: "heart", colors: ["red", "purple"] },
  { id: "star", colors: ["yellow", "red"] },
  { id: "circle", colors: ["blue", "purple"] },
  { id: "fish", colors: ["blue", "yellow"] },
  { id: "sun", colors: ["yellow", "red"] },
  { id: "flower", colors: ["red", "yellow"] },
  { id: "butterfly", colors: ["purple", "red"] },
  ...(childName ? [{ id: "name" as const, colors: ["purple", "red"] as [ColorName, ColorName] }] : []),
];

export const nameText = childName?.text ?? "";
/** The name's first letter, for its button. */
export const nameInitial = [...nameText][0]?.toUpperCase() ?? "";

// Mask pixels on the longer side: enough detail for 5000 dots.
const MASK = 320;
// A name is wide and short, so it spans a little past the shapes' -1…1 to stay big enough to read.
const NAME_SCALE = 1.3;

function mask(width: number, height: number, draw: (ctx: CanvasRenderingContext2D) => void) {
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext("2d", { willReadFrequently: true });
  if (!ctx) return null;
  draw(ctx);
  // Alpha is every 4th byte, starting at 3.
  return { width, height, alpha: ctx.getImageData(0, 0, width, height).data.subarray(3), stride: 4 };
}

/** Dot homes for a picture: its outline drawn to a canvas, then stippled. */
export function pictureFor(id: PictureId, count: number): Picture {
  const entry = pictures.find((p) => p.id === id) ?? pictures[0]!;
  const seed = id.length * 31 + 7;
  if (id === "name" && childName) {
    const { path, width, height } = childName;
    const w = MASK * 2;
    const h = Math.ceil((w * height) / width);
    const m = mask(w, h, (ctx) => {
      ctx.scale(w / width, h / height);
      ctx.fill(new Path2D(path));
    });
    if (m) {
      const s = sampleMask(m, count, seed);
      for (let i = 0; i < s.homes.length; i++) s.homes[i] = s.homes[i]! * NAME_SCALE;
      return { homes: s.homes, spacing: s.spacing * NAME_SCALE, colors: entry.colors };
    }
  }
  const shape = (id === "name" ? "cat" : id) as ShapeName;
  const m = mask(MASK, MASK, (ctx) => {
    ctx.scale(MASK / 256, MASK / 256);
    ctx.fill(new Path2D(shapePaths[shape]));
  });
  if (!m) return { homes: new Float32Array(count * 2), spacing: 0.02, colors: entry.colors };
  const s = sampleMask(m, count, seed);
  return { homes: s.homes, spacing: s.spacing, colors: entry.colors };
}
