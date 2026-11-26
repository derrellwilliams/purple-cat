// The dot field: a few thousand dots that sit on a shape, scatter under every finger on the glass
// and spring home. Ported from the portfolio's stipple planet (springs, damping, fixed 60 Hz steps,
// push that grows with finger speed), loosened up and made multi-touch for small hands.
//
// Coordinates are in shape units: the shape's longer side spans -1 to 1 around the canvas centre,
// y down. WebGL2 draws the dots as round points; the idle shimmer runs in the vertex shader, so the
// CPU only steps physics while something is moving.

import { palette, type ColorName } from "../design/palette";
import { mulberry32, pairOrder } from "./sample";

const STEP = 1000 / 60;
const DAMPING = 0.87;
const SPEED_GAIN = 0.4;
// Finger reach and resting push, in shape units, and the spring home.
const REACH = 0.3;
const PUSH = 0.007;
const SPRING = 0.07;
// A morph eases the spring in over this long, so dots drift rather than snap to the new shape.
const MORPH_MS = 900;
// Share of the canvas's shorter side that one shape unit takes.
const FIT = 0.4;

const vertexShader = `#version 300 es
in vec2 a_pos;
in float a_size;
in float a_phase;
in vec3 a_color;
uniform vec2 u_scale;
uniform float u_dot;
uniform float u_time;
out vec3 v_color;
void main() {
  float p = a_phase * 6.2832;
  vec2 drift = 0.006 * vec2(sin(u_time * 1.1 + p), cos(u_time * 0.9 + p * 1.7));
  gl_Position = vec4((a_pos + drift) * u_scale * vec2(1.0, -1.0), 0.0, 1.0);
  gl_PointSize = a_size * u_dot * (1.0 + 0.12 * sin(u_time * 1.6 + p));
  v_color = a_color;
}`;

const fragmentShader = `#version 300 es
precision mediump float;
in vec3 v_color;
out vec4 color;
void main() {
  float d = length(gl_PointCoord - 0.5);
  float a = 1.0 - smoothstep(0.38, 0.5, d);
  color = vec4(v_color * a, a);
}`;

function compile(gl: WebGL2RenderingContext, type: number, src: string) {
  const s = gl.createShader(type)!;
  gl.shaderSource(s, src);
  gl.compileShader(s);
  if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(s) ?? "shader");
  return s;
}

type Finger = { x: number; y: number; px: number; py: number; vx: number; vy: number; fresh: boolean };

/** What the dots form: homes in shape units, their spacing, and colours. */
export type Picture = {
  homes: Float32Array;
  spacing: number;
  /** Two palette colours blended top to bottom, or one RGB triple (0–1) per dot. */
  colors: [ColorName, ColorName] | Float32Array;
};

export type Field = {
  /** Fly the dots to a new picture (same dot count). */
  morph(picture: Picture): void;
  /** Start over (dots burst from the middle), also when the count changes. */
  reset(picture: Picture): void;
  /** Shape unit in CSS px, and the canvas size: to map a drawing onto the field. */
  geometry(): { unit: number; width: number; height: number };
  dispose(): void;
};

export type FieldHooks = {
  onFps?: (fps: number) => void;
  /** A finger landed, in shape units (y down). */
  onTap?: (x: number, y: number) => void;
  /** How hard the fingers are stirring: summed finger speed in shape units per step, 0 when still. */
  onStir?: (speed: number) => void;
};

export function startField(canvas: HTMLCanvasElement, hooks: FieldHooks = {}): Field | null {
  const gl = canvas.getContext("webgl2", { premultipliedAlpha: true, antialias: false });
  if (!gl) return null;

  let count = 0;
  let home: Float32Array = new Float32Array(0);
  let pos: Float32Array = new Float32Array(0);
  let vel: Float32Array = new Float32Array(0);
  let color: Float32Array = new Float32Array(0);
  let colorFrom: Float32Array = new Float32Array(0);
  let colorTo: Float32Array = new Float32Array(0);
  let phase: Float32Array = new Float32Array(0);
  let morphT = 1;
  let unit = 1; // shape unit in CSS px
  // Dot diameter (device px) follows the picture's spacing, easing over during a morph.
  let dotFrom = 1;
  let dotTo = 1;
  let spacing = 0.02;

  const program = gl.createProgram()!;
  gl.attachShader(program, compile(gl, gl.VERTEX_SHADER, vertexShader));
  gl.attachShader(program, compile(gl, gl.FRAGMENT_SHADER, fragmentShader));
  gl.linkProgram(program);
  gl.useProgram(program);

  const attrib = (name: string, n: number) => {
    const buf = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, buf);
    const loc = gl.getAttribLocation(program, name);
    gl.enableVertexAttribArray(loc);
    gl.vertexAttribPointer(loc, n, gl.FLOAT, false, 0, 0);
    return buf;
  };
  const posBuf = attrib("a_pos", 2);
  const sizeBuf = attrib("a_size", 1);
  const phaseBuf = attrib("a_phase", 1);
  const colorBuf = attrib("a_color", 3);
  const uScale = gl.getUniformLocation(program, "u_scale");
  const uDot = gl.getUniformLocation(program, "u_dot");
  const uTime = gl.getUniformLocation(program, "u_time");

  gl.enable(gl.BLEND);
  gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
  gl.clearColor(0, 0, 0, 0);

  const resize = () => {
    const dpr = Math.min(devicePixelRatio, 2);
    const { width, height } = canvas.getBoundingClientRect();
    canvas.width = Math.round(width * dpr);
    canvas.height = Math.round(height * dpr);
    gl.viewport(0, 0, canvas.width, canvas.height);
    unit = Math.min(width, height) * FIT;
    gl.uniform2f(uScale, (unit * 2) / width, (unit * 2) / height);
    dotFrom = dotTo = dotFor(spacing);
    gl.uniform1f(uDot, dotTo);
  };
  // Dots are a bit over half their spacing, so pictures read as stipple, not solid. Thin pictures
  // (a name, a scribble) pack dots closer; past a point they overlap rather than shrink to specks.
  const dotFor = (s: number) => {
    const typical = Math.sqrt(2.4 / Math.max(1, count));
    return unit * Math.min(devicePixelRatio, 2) * 0.6 * Math.max(s, typical * 0.5);
  };
  const ro = new ResizeObserver(resize);
  ro.observe(canvas);
  resize();

  // Colours for homes: blend top to bottom (or take the drawing's own), each dot a touch lighter or
  // darker than its neighbours. `order` maps dot i to picture index order[i].
  const paint = (picture: Picture, order: Int32Array | null, out: Float32Array) => {
    const rand = mulberry32(3);
    const { homes, colors } = picture;
    for (let i = 0; i < count; i++) {
      const j = order ? order[i]! : i;
      const shade = 0.9 + rand() * 0.2;
      if (colors instanceof Float32Array) {
        for (let c = 0; c < 3; c++) out[i * 3 + c] = Math.min(1, colors[j * 3 + c]! * shade);
        continue;
      }
      const ca = palette[colors[0]];
      const cb = palette[colors[1]];
      const t = Math.min(1, Math.max(0, (homes[j * 2 + 1]! + 0.8) / 1.6));
      for (let c = 0; c < 3; c++) out[i * 3 + c] = Math.min(1, (ca[c]! + (cb[c]! - ca[c]!) * t) * shade);
    }
  };

  const fingers = new Map<number, Finger>();

  let stir = 0;
  let stirSent = 0;
  const step = () => {
    stir = 0;
    for (const f of fingers.values()) {
      // Velocity since the last step, eased so one jumpy event doesn't throw dots off the screen.
      const vx = f.fresh ? 0 : f.x - f.px;
      const vy = f.fresh ? 0 : f.y - f.py;
      f.vx += (vx - f.vx) * 0.5;
      f.vy += (vy - f.vy) * 0.5;
      f.px = f.x;
      f.py = f.y;
      f.fresh = false;
      stir += Math.hypot(f.vx, f.vy);
    }
    if (morphT < 1) morphT = Math.min(1, morphT + STEP / MORPH_MS);
    const ease = morphT * morphT * (3 - 2 * morphT);
    const k = SPRING * (0.12 + 0.88 * ease);
    const list = [...fingers.values()];
    let energy = 0;
    for (let i = 0; i < count; i++) {
      const ix = i * 2, iy = ix + 1;
      let ax = (home[ix]! - pos[ix]!) * k;
      let ay = (home[iy]! - pos[iy]!) * k;
      for (const f of list) {
        const dx = pos[ix]! - f.x;
        const dy = pos[iy]! - f.y;
        const d2 = dx * dx + dy * dy;
        if (d2 < REACH * REACH && d2 > 1e-10) {
          const d = Math.sqrt(d2);
          const push = PUSH + Math.hypot(f.vx, f.vy) * SPEED_GAIN;
          const fall = (1 - d / REACH) ** 2;
          // Per-dot variation so the push reads as scatter, not a lens.
          const jitter = 0.5 + ((i * 2654435761) >>> 0) / 4294967296;
          ax += ((dx / d) * push + f.vx * 0.15) * fall * jitter;
          ay += ((dy / d) * push + f.vy * 0.15) * fall * jitter;
        }
      }
      vel[ix] = (vel[ix]! + ax) * DAMPING;
      vel[iy] = (vel[iy]! + ay) * DAMPING;
      pos[ix] = pos[ix]! + vel[ix]!;
      pos[iy] = pos[iy]! + vel[iy]!;
      energy += Math.abs(vel[ix]!) + Math.abs(vel[iy]!);
    }
    return energy;
  };

  // Colours slide over during a morph, dots starting at slightly different moments.
  const blendColors = () => {
    for (let i = 0; i < count; i++) {
      const t = Math.min(1, Math.max(0, morphT * 1.6 - phase[i]! * 0.6));
      for (let c = 0; c < 3; c++) {
        const j = i * 3 + c;
        color[j] = colorFrom[j]! + (colorTo[j]! - colorFrom[j]!) * t;
      }
    }
    gl.bindBuffer(gl.ARRAY_BUFFER, colorBuf);
    gl.bufferSubData(gl.ARRAY_BUFFER, 0, color);
  };

  let moving = true;
  const draw = (now: number) => {
    gl.uniform1f(uTime, now / 1000);
    if (moving) {
      gl.bindBuffer(gl.ARRAY_BUFFER, posBuf);
      gl.bufferSubData(gl.ARRAY_BUFFER, 0, pos);
    }
    gl.clear(gl.COLOR_BUFFER_BIT);
    gl.drawArrays(gl.POINTS, 0, count);
  };

  let raf = 0;
  let last = 0;
  let acc = 0;
  let frames = 0;
  let fpsStart = 0;
  const tick = (now: number) => {
    raf = requestAnimationFrame(tick);
    acc += Math.min(100, now - (last || now));
    last = now;
    const morphing = morphT < 1;
    if (moving || fingers.size > 0 || morphing) {
      let energy = 1;
      while (acc >= STEP) {
        energy = step();
        acc -= STEP;
      }
      if (morphing) {
        blendColors();
        const e = morphT * morphT * (3 - 2 * morphT);
        gl.uniform1f(uDot, dotFrom + (dotTo - dotFrom) * e);
      }
      moving = energy > 1e-4 || fingers.size > 0 || morphT < 1;
      // Still: one last upload so the resting frame is exact.
      if (!moving) {
        gl.bindBuffer(gl.ARRAY_BUFFER, posBuf);
        gl.bufferSubData(gl.ARRAY_BUFFER, 0, pos);
      }
    } else {
      acc = 0;
    }
    if (fingers.size === 0) stir = 0;
    if (stir > 0 || stirSent > 0) {
      hooks.onStir?.(stir);
      stirSent = stir;
    }
    draw(now);
    frames++;
    if (now - fpsStart >= 1000) {
      hooks.onFps?.(Math.round((frames * 1000) / (now - fpsStart)));
      frames = 0;
      fpsStart = now;
    }
  };
  const wake = () => {
    moving = true;
  };
  const onVisibility = () => {
    cancelAnimationFrame(raf);
    raf = 0;
    if (!document.hidden) {
      last = acc = frames = 0;
      fpsStart = performance.now();
      raf = requestAnimationFrame(tick);
    }
  };

  // Finger position in shape units.
  const toUnits = (e: PointerEvent) => {
    const r = canvas.getBoundingClientRect();
    return { x: (e.clientX - r.left - r.width / 2) / unit, y: (e.clientY - r.top - r.height / 2) / unit };
  };

  // A tap pops a ring of dots outward, even before the finger moves.
  const ripple = (x: number, y: number) => {
    const reach = REACH * 1.5;
    for (let i = 0; i < count; i++) {
      const dx = pos[i * 2]! - x;
      const dy = pos[i * 2 + 1]! - y;
      const d = Math.hypot(dx, dy);
      if (d >= reach || d < 1e-6) continue;
      const f = 0.045 * (1 - d / reach) ** 2;
      vel[i * 2] = vel[i * 2]! + (dx / d) * f;
      vel[i * 2 + 1] = vel[i * 2 + 1]! + (dy / d) * f;
    }
  };

  const onDown = (e: PointerEvent) => {
    canvas.setPointerCapture(e.pointerId);
    const { x, y } = toUnits(e);
    fingers.set(e.pointerId, { x, y, px: x, py: y, vx: 0, vy: 0, fresh: true });
    ripple(x, y);
    hooks.onTap?.(x, y);
    wake();
  };
  const onMove = (e: PointerEvent) => {
    const f = fingers.get(e.pointerId);
    if (!f) return;
    const { x, y } = toUnits(e);
    f.x = x;
    f.y = y;
    wake();
  };
  const onUp = (e: PointerEvent) => {
    fingers.delete(e.pointerId);
    wake();
  };

  canvas.addEventListener("pointerdown", onDown);
  canvas.addEventListener("pointermove", onMove);
  canvas.addEventListener("pointerup", onUp);
  canvas.addEventListener("pointercancel", onUp);
  document.addEventListener("visibilitychange", onVisibility);

  const load = (picture: Picture) => {
    count = picture.homes.length / 2;
    home = picture.homes.slice();
    // Start bunched in the middle, then burst out into the shape.
    const rand = mulberry32(11);
    pos = new Float32Array(count * 2);
    vel = new Float32Array(count * 2);
    for (let i = 0; i < count * 2; i++) {
      pos[i] = (rand() - 0.5) * 0.1;
      vel[i] = (rand() - 0.5) * 0.08;
    }
    const size = new Float32Array(count);
    phase = new Float32Array(count);
    for (let i = 0; i < count; i++) {
      size[i] = 0.75 + rand() * 0.5;
      phase[i] = rand();
    }
    color = new Float32Array(count * 3);
    colorFrom = new Float32Array(count * 3);
    colorTo = new Float32Array(count * 3);
    paint(picture, null, colorTo);
    colorFrom.set(colorTo);
    color.set(colorTo);
    gl.bindBuffer(gl.ARRAY_BUFFER, posBuf);
    gl.bufferData(gl.ARRAY_BUFFER, pos, gl.DYNAMIC_DRAW);
    gl.bindBuffer(gl.ARRAY_BUFFER, sizeBuf);
    gl.bufferData(gl.ARRAY_BUFFER, size, gl.STATIC_DRAW);
    gl.bindBuffer(gl.ARRAY_BUFFER, phaseBuf);
    gl.bufferData(gl.ARRAY_BUFFER, phase, gl.STATIC_DRAW);
    gl.bindBuffer(gl.ARRAY_BUFFER, colorBuf);
    gl.bufferData(gl.ARRAY_BUFFER, color, gl.DYNAMIC_DRAW);
    spacing = picture.spacing;
    dotFrom = dotTo = dotFor(spacing);
    gl.uniform1f(uDot, dotTo);
    morphT = 0;
    wake();
  };

  onVisibility();

  return {
    reset: load,
    geometry() {
      const r = canvas.getBoundingClientRect();
      return { unit, width: r.width, height: r.height };
    },
    morph(picture) {
      if (picture.homes.length !== home.length) return load(picture);
      const order = pairOrder(pos, picture.homes);
      for (let i = 0; i < count; i++) {
        home[i * 2] = picture.homes[order[i]! * 2]!;
        home[i * 2 + 1] = picture.homes[order[i]! * 2 + 1]!;
      }
      colorFrom.set(color);
      paint(picture, order, colorTo);
      const e = morphT * morphT * (3 - 2 * morphT);
      dotFrom = dotFrom + (dotTo - dotFrom) * e;
      spacing = picture.spacing;
      dotTo = dotFor(spacing);
      // A little burst outward from the middle, so the change feels like a pop.
      const rand = mulberry32(Math.floor(performance.now()));
      for (let i = 0; i < count; i++) {
        vel[i * 2] = vel[i * 2]! + pos[i * 2]! * 0.03 * rand() + (rand() - 0.5) * 0.01;
        vel[i * 2 + 1] = vel[i * 2 + 1]! + pos[i * 2 + 1]! * 0.03 * rand() + (rand() - 0.5) * 0.01;
      }
      morphT = 0;
      wake();
    },
    dispose() {
      cancelAnimationFrame(raf);
      ro.disconnect();
      document.removeEventListener("visibilitychange", onVisibility);
      canvas.removeEventListener("pointerdown", onDown);
      canvas.removeEventListener("pointermove", onMove);
      canvas.removeEventListener("pointerup", onUp);
      canvas.removeEventListener("pointercancel", onUp);
      gl.deleteProgram(program);
      [posBuf, sizeBuf, phaseBuf, colorBuf].forEach((b) => gl.deleteBuffer(b));
    },
  };
}
