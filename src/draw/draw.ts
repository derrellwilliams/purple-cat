// Drawing: chunky round crayon strokes on a 2D canvas laid over the dot field, any number of fingers
// at once. `toPicture` turns what's drawn into dots that keep each stroke's colour and stay where
// they were drawn.

import { palette, type ColorName } from "../design/palette";
import type { Picture } from "../field/field";
import { sampleMask } from "../field/sample";

// Stroke width in CSS px: fat enough for a toddler's line to hold plenty of dots.
const LINE = 26;
// The mask is sampled at half the canvas's CSS size: plenty for dots, quick to scan.
const MASK_SCALE = 0.5;

export type Drawing = {
  setColor(color: ColorName): void;
  clear(): void;
  isEmpty(): boolean;
  /** The drawing as dots, mapped through the field's geometry; null if nothing is drawn. */
  toPicture(count: number, field: { unit: number; width: number; height: number }): Picture | null;
  dispose(): void;
};

const css = (c: readonly number[]) => `rgb(${c.map((v) => Math.round(v * 255)).join(" ")})`;

export function startDrawing(canvas: HTMLCanvasElement, onStroke?: () => void): Drawing | null {
  const ctx = canvas.getContext("2d");
  if (!ctx) return null;
  let color: ColorName = "purple";
  let empty = true;
  const last = new Map<number, { x: number; y: number }>();

  // Keep the drawing when the canvas is resized (it only happens on rotation or first layout).
  const resize = () => {
    const dpr = Math.min(devicePixelRatio, 2);
    const { width, height } = canvas.getBoundingClientRect();
    const w = Math.round(width * dpr);
    const h = Math.round(height * dpr);
    if (w === canvas.width && h === canvas.height) return;
    const old = empty ? null : ctx.getImageData(0, 0, canvas.width, canvas.height);
    canvas.width = w;
    canvas.height = h;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.lineCap = "round";
    ctx.lineJoin = "round";
    if (old) ctx.putImageData(old, 0, 0);
  };
  const ro = new ResizeObserver(resize);
  ro.observe(canvas);
  resize();

  const at = (e: PointerEvent) => {
    const r = canvas.getBoundingClientRect();
    return { x: e.clientX - r.left, y: e.clientY - r.top };
  };
  const segment = (a: { x: number; y: number }, b: { x: number; y: number }) => {
    ctx.strokeStyle = css(palette[color]);
    ctx.lineWidth = LINE;
    ctx.beginPath();
    ctx.moveTo(a.x, a.y);
    ctx.lineTo(b.x, b.y);
    ctx.stroke();
  };

  const onDown = (e: PointerEvent) => {
    canvas.setPointerCapture(e.pointerId);
    const p = at(e);
    last.set(e.pointerId, p);
    // A tap leaves a round dab.
    segment(p, p);
    empty = false;
    onStroke?.();
  };
  const onMove = (e: PointerEvent) => {
    const prev = last.get(e.pointerId);
    if (!prev) return;
    // Every point the finger passed, not just the last one per frame, so curves stay smooth.
    const points = e.getCoalescedEvents?.().length ? e.getCoalescedEvents() : [e];
    let a = prev;
    for (const pe of points) {
      const b = at(pe);
      segment(a, b);
      a = b;
    }
    last.set(e.pointerId, a);
  };
  const onUp = (e: PointerEvent) => {
    last.delete(e.pointerId);
  };

  canvas.addEventListener("pointerdown", onDown);
  canvas.addEventListener("pointermove", onMove);
  canvas.addEventListener("pointerup", onUp);
  canvas.addEventListener("pointercancel", onUp);

  return {
    setColor(c) {
      color = c;
    },
    clear() {
      ctx.save();
      ctx.setTransform(1, 0, 0, 1, 0, 0);
      ctx.clearRect(0, 0, canvas.width, canvas.height);
      ctx.restore();
      empty = true;
    },
    isEmpty: () => empty,
    toPicture(count, field) {
      if (empty) return null;
      const w = Math.max(1, Math.round(field.width * MASK_SCALE));
      const h = Math.max(1, Math.round(field.height * MASK_SCALE));
      const small = document.createElement("canvas");
      small.width = w;
      small.height = h;
      const sctx = small.getContext("2d", { willReadFrequently: true });
      if (!sctx) return null;
      sctx.drawImage(canvas, 0, 0, w, h);
      const data = sctx.getImageData(0, 0, w, h).data;
      // The field's origin is its centre; one unit is `unit` CSS px.
      const s = sampleMask({ width: w, height: h, alpha: data.subarray(3), stride: 4 }, count, 5, {
        cx: w / 2,
        cy: h / 2,
        perUnit: field.unit * MASK_SCALE,
      });
      if (s.spacing === 0) return null;
      // Each dot takes the colour under it (ImageData is not premultiplied, so edges keep their hue).
      const colors = new Float32Array(count * 3);
      for (let i = 0; i < count; i++) {
        const p = s.source[i]! * 4;
        for (let c = 0; c < 3; c++) colors[i * 3 + c] = data[p + c]! / 255;
      }
      return { homes: s.homes, spacing: s.spacing, colors };
    },
    dispose() {
      ro.disconnect();
      canvas.removeEventListener("pointerdown", onDown);
      canvas.removeEventListener("pointermove", onMove);
      canvas.removeEventListener("pointerup", onUp);
      canvas.removeEventListener("pointercancel", onUp);
    },
  };
}
