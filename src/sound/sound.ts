// Soft synthesized sounds, no audio files. Everything goes through one quiet master gain and a
// compressor, so many fingers at once never get loud. Notes come from a major pentatonic scale, so
// any mix of them sounds friendly. No noise anywhere: every sound is a small rounded tone.
//
// Browsers only let audio start after a touch, so the context is made on the first `wake()` (called
// from a pointerdown). Muting suspends the context, which also stops all audio work.

// Quiet by default (was 0.5 on 2026-11-26: too loud).
const MASTER = 0.28;
// C major pentatonic across two octaves (C5 up to A6).
const SCALE = [523.25, 587.33, 659.25, 783.99, 880.0, 1046.5, 1174.66, 1318.51, 1567.98, 1760.0];

// Dragging: tiny music-box tinks instead of a rushing noise. One tink per this much finger travel
// (shape units), never closer together than TINK_GAP seconds.
const TINK_TRAVEL = 0.22;
const TINK_GAP = 0.11;
const TINK_LEVEL = 0.045;

let ctx: AudioContext | null = null;
let master: GainNode | null = null;
let muted = false;

function setup(): AudioContext | null {
  if (ctx) return ctx;
  try {
    ctx = new AudioContext();
  } catch {
    return null;
  }
  const comp = ctx.createDynamicsCompressor();
  comp.threshold.value = -24;
  comp.ratio.value = 8;
  comp.connect(ctx.destination);
  master = ctx.createGain();
  master.gain.value = MASTER;
  master.connect(comp);
  return ctx;
}

/** Call from a touch: makes or resumes the audio context (not while muted). */
export function wake() {
  if (muted) return;
  const c = setup();
  if (c && c.state === "suspended") void c.resume();
}

export function setMuted(value: boolean) {
  muted = value;
  if (!ctx) {
    if (!value) wake();
    return;
  }
  if (value) void ctx.suspend();
  else void ctx.resume();
}

function live(): AudioContext | null {
  return !muted && ctx && ctx.state === "running" ? ctx : null;
}

// A rounded note: sine with a soft triangle an octave up, quick attack, gentle tail.
function note(freq: number, at: number, length: number, level: number, bend = 0.82, sparkle = 0.18) {
  const c = live();
  if (!c || !master) return;
  const t = c.currentTime + at;
  const g = c.createGain();
  g.gain.setValueAtTime(0, t);
  g.gain.linearRampToValueAtTime(level, t + 0.008);
  g.gain.exponentialRampToValueAtTime(0.0001, t + length);
  g.connect(master);
  for (const [type, mult, mix] of [["sine", 1, 1], ["triangle", 2, sparkle]] as const) {
    const o = c.createOscillator();
    o.type = type;
    // A little upward bend at the start makes it sound like a bubble.
    o.frequency.setValueAtTime(freq * mult * bend, t);
    o.frequency.exponentialRampToValueAtTime(freq * mult, t + 0.06);
    const m = c.createGain();
    m.gain.value = mix;
    o.connect(m).connect(g);
    o.start(t);
    o.stop(t + length + 0.05);
  }
}

/** A finger landed: a soft pop, higher toward the top of the canvas (y in shape units, -1 top). */
export function tap(y: number) {
  const i = Math.round(((1 - Math.max(-1.2, Math.min(1.2, y))) / 2.4) * (SCALE.length - 1));
  note(SCALE[Math.max(0, Math.min(SCALE.length - 1, i))]!, 0, 0.3, 0.14, 0.7);
}

/** A shape button: a little rising two-note bloop as the dots fly. */
export function shape(index: number) {
  const base = index % 5;
  note(SCALE[base]!, 0, 0.35, 0.16);
  note(SCALE[base + 2]!, 0.09, 0.45, 0.14);
  glide();
}

/** The sparkle button: the drawing turns to dots with a rising four-note run. */
export function sparkle() {
  [0, 2, 4, 7].forEach((n, i) => note(SCALE[n]!, i * 0.07, 0.45, 0.13));
}

/** A crayon or other small button: one soft note. */
export function pick(index: number) {
  note(SCALE[(index * 2) % SCALE.length]!, 0, 0.25, 0.12);
}

/** Dots turning back into the drawing: the sparkle run, downward. */
export function restore() {
  [7, 4, 2, 0].forEach((n, i) => note(SCALE[n]!, i * 0.07, 0.45, 0.13));
}

/** Into the trash: a soft downward slide. */
export function wipe() {
  glide(900, 450);
}

// A quiet sine slide, the "bwoop" of dots taking off.
function glide(from = 420, to = 840) {
  const c = live();
  if (!c || !master) return;
  const t = c.currentTime;
  const o = c.createOscillator();
  o.frequency.setValueAtTime(from, t);
  o.frequency.exponentialRampToValueAtTime(to, t + 0.25);
  const g = c.createGain();
  g.gain.setValueAtTime(0, t);
  g.gain.linearRampToValueAtTime(0.05, t + 0.04);
  g.gain.exponentialRampToValueAtTime(0.0001, t + 0.32);
  o.connect(g).connect(master);
  o.start(t);
  o.stop(t + 0.35);
}

let travel = 0;
let lastTink = 0;
let step = 5;

/** Finger speed from the field, every frame while fingers move: music-box tinks as they travel. */
export function stir(speed: number) {
  const c = live();
  if (!c) return;
  if (speed === 0) {
    travel = 0;
    return;
  }
  travel += speed;
  if (travel < TINK_TRAVEL || c.currentTime - lastTink < TINK_GAP) return;
  travel = 0;
  lastTink = c.currentTime;
  // Wander up and down the top of the scale, a step or two at a time, like a little tune.
  step = Math.max(4, Math.min(SCALE.length - 1, step + (Math.random() < 0.5 ? -1 : 1) * (Math.random() < 0.7 ? 1 : 2)));
  note(SCALE[step]!, 0, 0.14, TINK_LEVEL * (0.7 + Math.random() * 0.3), 0.97, 0.05);
}
