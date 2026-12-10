import { useEffect, useRef, useState } from "preact/hooks";
import { Icon } from "./design/Icon";
import type { ColorName } from "./design/palette";
import { startDrawing, type Drawing } from "./draw/draw";
import { startField, type Field } from "./field/field";
import { nameInitial, nameText, pictureFor, pictures, type PictureId } from "./shapes/shapes";
import * as sound from "./sound/sound";

// 5000 felt good on the tablet (2026-11-26).
const COUNT = 5000;
const MUTE_KEY = "purplecat.muted";
// Rainbow order.
const CRAYONS: ColorName[] = ["red", "orange", "yellow", "green", "blue", "purple"];
// How long the drawing flies into the trash.
const TRASH_MS = 380;

const cache = new Map<PictureId, ReturnType<typeof pictureFor>>();
function picture(id: PictureId) {
  let p = cache.get(id);
  if (!p) {
    p = pictureFor(id, COUNT);
    cache.set(id, p);
  }
  return p;
}

function savedMute() {
  try {
    return localStorage.getItem(MUTE_KEY) === "1";
  } catch {
    return false;
  }
}

export function App() {
  const fieldCanvas = useRef<HTMLCanvasElement>(null);
  const inkCanvas = useRef<HTMLCanvasElement>(null);
  const field = useRef<Field | null>(null);
  const drawing = useRef<Drawing | null>(null);
  // What the dots show, and whether the crayons are out.
  const [shown, setShown] = useState<PictureId | "drawing">("cat");
  const [editing, setEditing] = useState(false);
  const [crayon, setCrayon] = useState<ColorName>("purple");
  const [inked, setInked] = useState(false);
  const [nudge, setNudge] = useState(0);
  const trashButton = useRef<HTMLButtonElement>(null);
  // The drawing's flight into the trash: offset from the page's centre to the button.
  const [flight, setFlight] = useState<{ x: number; y: number } | null>(null);
  const [gulp, setGulp] = useState(0);
  const [muted, setMuted] = useState(savedMute);
  const [noGl, setNoGl] = useState(false);

  useEffect(() => {
    sound.setMuted(muted);
    try {
      localStorage.setItem(MUTE_KEY, muted ? "1" : "0");
    } catch {
      // Not saved; it still works for this session.
    }
  }, [muted]);

  useEffect(() => {
    if (!fieldCanvas.current || !inkCanvas.current) return;
    const f = startField(fieldCanvas.current, {
      onTap: (_x, y) => {
        sound.wake();
        sound.tap(y);
      },
      onStir: sound.stir,
    });
    if (!f) {
      setNoGl(true);
      return;
    }
    field.current = f;
    f.reset(picture("cat"));
    drawing.current = startDrawing(inkCanvas.current, () => setInked(true));
    return () => {
      f.dispose();
      drawing.current?.dispose();
      field.current = null;
      drawing.current = null;
    };
  }, []);

  useEffect(() => drawing.current?.setColor(crayon), [crayon]);

  const pick = (id: PictureId, index: number) => {
    setEditing(false);
    if (id === shown) return;
    setShown(id);
    sound.shape(index);
    field.current?.morph(picture(id));
  };

  // Turn the drawing into dots. With nothing drawn, the button just wiggles.
  // The sparkle is a two-way switch: lines → dots, and once the drawing is dots, dots → lines
  // (the dots already sit on the lines, so the crossfade reads as them turning back).
  const sparkle = () => {
    if (!editing && shown === "drawing") {
      sound.restore();
      setEditing(true);
      return;
    }
    const f = field.current;
    const p = f && drawing.current?.toPicture(COUNT, f.geometry());
    if (!f || !p) {
      setNudge((n) => n + 1);
      return;
    }
    sound.sparkle();
    setShown("drawing");
    setEditing(false);
    f.morph(p);
  };

  const edit = () => {
    if (editing) return sparkle();
    sound.pick(3);
    setEditing(true);
  };

  // Trash: the drawing shrinks into the button, the button gulps, the page is fresh.
  const trash = () => {
    if (flight) return;
    const ink = inkCanvas.current?.getBoundingClientRect();
    const btn = trashButton.current?.getBoundingClientRect();
    if (!drawing.current || drawing.current.isEmpty() || !ink || !btn) {
      setGulp((g) => g + 1);
      return;
    }
    sound.wipe();
    setFlight({
      x: btn.left + btn.width / 2 - (ink.left + ink.width / 2),
      y: btn.top + btn.height / 2 - (ink.top + ink.height / 2),
    });
  };

  useEffect(() => {
    if (!flight) return;
    const t = setTimeout(() => {
      drawing.current?.clear();
      setInked(false);
      setFlight(null);
      setGulp((g) => g + 1);
    }, TRASH_MS);
    return () => clearTimeout(t);
  }, [flight]);


  return (
    // Any touch may be the first one, which is when the browser lets audio start.
    <main class="app" onPointerDown={sound.wake}>
      <canvas ref={fieldCanvas} class={`field${editing ? " is-behind" : ""}`} />
      <canvas
        ref={inkCanvas}
        class={`ink${editing ? " is-on" : ""}${flight ? " is-trashing" : ""}`}
        style={flight ? { "--fly-x": `${flight.x}px`, "--fly-y": `${flight.y}px` } : undefined}
      />
      {noGl && <p class="note">WebGL2 isn't available</p>}

      <button
        type="button"
        class="mute"
        aria-label={muted ? "sound on" : "sound off"}
        aria-pressed={muted}
        onClick={() => setMuted((m) => !m)}
      >
        <Icon name={muted ? "speaker-slash" : "speaker-high"} size={32} />
      </button>

      {/* While the drawing is dots, only the sparkle stays, in the same spot, to turn it back. */}
      <div
        class={`tools${editing ? " is-on" : ""}${!editing && shown === "drawing" ? " is-dots" : ""}`}
        aria-hidden={!editing && shown !== "drawing"}
      >
        {CRAYONS.map((c, i) => (
          <button
            type="button"
            key={c}
            class="crayon"
            aria-label={c}
            aria-pressed={c === crayon}
            style={{ color: `var(--${c})` }}
            onClick={() => {
              setCrayon(c);
              sound.pick(i);
            }}
          />
        ))}
        <button
          type="button"
          ref={trashButton}
          key={`trash${gulp}`}
          class={`tool trash${gulp ? " is-gulping" : ""}`}
          aria-label="throw away"
          onClick={trash}
        >
          <Icon name="trash" size={32} />
        </button>
        <button
          type="button"
          key={nudge}
          class={`tool sparkle${inked ? " is-ready" : ""}${nudge ? " is-nudged" : ""}`}
          aria-label="make dots"
          onClick={sparkle}
        >
          <Icon name="sparkle" size={36} />
        </button>
      </div>

      <aside class="controls">
        {pictures.map((p, i) => (
          <button
            type="button"
            key={p.id}
            class={`shape${p.id === "name" ? " is-name" : ""}`}
            aria-label={p.id === "name" ? nameText : p.id}
            aria-pressed={!editing && p.id === shown}
            style={{ color: `var(--${p.colors[0]})` }}
            onClick={() => pick(p.id, i)}
          >
            {p.id === "name" ? <span>{nameInitial}</span> : <Icon name={p.id} size={56} />}
          </button>
        ))}
        <button
          type="button"
          class="shape"
          aria-label="draw"
          aria-pressed={editing || shown === "drawing"}
          style={{ color: "var(--purple)" }}
          onClick={edit}
        >
          <Icon name="paint-brush" size={56} />
        </button>
      </aside>
    </main>
  );
}
