"use client";

/**
 * Short mini-games in front of key music actions (from the "3D walk kit" mini-games, drawn in this game's own style):
 *  - take:     record a session — tap when the moving marker is in the green zone (3 takes)
 *  - fader:    mix & master — hold until the ring fills into the green band, then let go (vocals, drums)
 *  - release:  release checklist — sort each card onto "Do it" or "Skip it"
 *  - contract: signing an act — tick the clauses you want; some are traps
 * Every mini-game can be skipped for the normal result (exactly the old one-tap result), and they can be
 * switched off in Settings. They never run in the tutorial, for Quick do or for routines.
 * Moving parts are drawn by writing styles from requestAnimationFrame, so slow phones stay smooth.
 */
import { useEffect, useMemo, useRef, useState } from "react";
import { useGame, type Mini } from "@/lib/store";
import { rng } from "@/lib/game/rng";
import { naira } from "@/lib/game/util";
import { songInProgress } from "@/lib/game/select";
import { Sheet } from "./ui";
import { haptic } from "@/lib/sound";

const TITLES: Record<Mini["kind"], [string, string]> = {
  take: ["🎙️", "Nail the take"],
  fader: ["🎛️", "Ride the faders"],
  release: ["🚀", "Release checklist"],
  contract: ["📝", "Write the contract"],
};

const effect = (k: number, good: string, bad: string) => (k >= 0.55 ? good : k > 0.45 ? "normal result" : bad);
const EFFECT: Record<Mini["kind"], (k: number) => string> = {
  take: (k) => effect(k, "a little better song", "a little rougher song"),
  fader: (k) => effect(k, "a cleaner mix", "a muddier mix"),
  release: (k) => effect(k, "a stronger first week", "a weaker first week"),
  contract: (k) => effect(k, "the artist trusts you more", "the artist trusts you less"),
};

export const verdict = (k: number) => (k >= 0.8 ? "Excellent!" : k >= 0.55 ? "Good" : k >= 0.3 ? "Not bad" : "Rough");

export default function MiniGame() {
  const mini = useGame((s) => s.mini);
  // a fresh game each time one opens (its rounds and verdict start from zero)
  return mini ? <MiniBody key={mini.id} mini={mini} /> : null;
}

function MiniBody({ mini }: { mini: Mini }) {
  const finish = useGame((s) => s.finishMini);
  const [done, setDone] = useState<{ skill: number; harsh: boolean } | null>(null);
  // after the last round: show the verdict for a moment, then do the action
  useEffect(() => {
    if (!done) return;
    const t = setTimeout(() => finish(done.skill, done.harsh), 650);
    return () => clearTimeout(t);
  }, [done, finish]);
  const [icon, title] = TITLES[mini.kind];
  const end = (skill: number, harsh = false) => setDone({ skill: Math.max(0, Math.min(1, skill)), harsh });
  return (
    <Sheet title={title} icon={icon} onClose={() => useGame.setState({ mini: null })} label={`Mini-game: ${title}`}>
      <div className="grid gap-3 pb-3">
        {done ? (
          <div className="grid place-items-center gap-1 py-8 text-center" aria-live="polite">
            <div className="font-display text-[28px] font-black text-danfo">{verdict(done.skill)}</div>
            <div className="text-[13px] text-lilac">
              Score {Math.round(done.skill * 100)}% · {EFFECT[mini.kind](done.skill)}
            </div>
            {done.harsh && <div className="text-[13px] text-okada">Some clauses are one-sided. That may come back later.</div>}
          </div>
        ) : (
          <>
            {mini.kind === "take" && <TakeGame onDone={end} />}
            {mini.kind === "fader" && <FaderGame onDone={end} />}
            {mini.kind === "release" && <ReleaseGame onDone={end} />}
            {mini.kind === "contract" && <ContractGame artistId={mini.artistId!} onDone={end} />}
            <button data-mini="skip" className="btn btn-ghost w-full text-[13.5px]" onClick={() => finish(0.5)}>
              Skip (normal result)
            </button>
            <p className="text-center text-[11.5px] text-lilac">Do well for a small bonus. You can switch mini-games off in Settings.</p>
          </>
        )}
      </div>
    </Sheet>
  );
}

/** Calls fn every animation frame while mounted. */
function useFrame(fn: (t: number) => void) {
  const ref = useRef(fn);
  useEffect(() => {
    ref.current = fn;
  });
  useEffect(() => {
    let id = 0;
    const loop = (t: number) => {
      ref.current(t);
      id = requestAnimationFrame(loop);
    };
    id = requestAnimationFrame(loop);
    return () => cancelAnimationFrame(id);
  }, []);
}

// ───────── 1. Nail the take: tap in the green zone ─────────

const SWEEP_MS = 1100;
const TAKES = 3;

function TakeGame({ onDone }: { onDone: (k: number) => void }) {
  const marker = useRef<HTMLDivElement>(null);
  const start = useRef(0);
  const hold = useRef(0); // freeze the marker briefly after a tap
  const [scores, setScores] = useState<number[]>([]);
  const [last, setLast] = useState<string | null>(null);
  const pos = (t: number) => {
    const x = ((t - start.current) % (2 * SWEEP_MS)) / SWEEP_MS;
    return x <= 1 ? x : 2 - x;
  };
  useFrame((t) => {
    if (!start.current) start.current = t;
    if (hold.current > t) return;
    if (marker.current) marker.current.style.left = `calc(${(pos(t) * 100).toFixed(2)}% - 6px)`;
  });
  const tap = () => {
    if (scores.length >= TAKES || hold.current > performance.now()) return;
    const now = performance.now();
    const off = Math.abs(pos(now) - 0.5);
    const k = Math.max(0, 1 - off / 0.4);
    hold.current = now + 450;
    setLast(off <= 0.04 ? "Perfect!" : off <= 0.1 ? "Good" : "Off-beat");
    if (off <= 0.04) haptic.good();
    else if (off <= 0.1) haptic.tap();
    else haptic.bad();
    const next = [...scores, k];
    setScores(next);
    if (next.length === TAKES) setTimeout(() => onDone(next.reduce((a, b) => a + b, 0) / TAKES), 450);
  };
  return (
    <div className="grid gap-3">
      <p className="text-[13.5px] text-lilac">Tap when the marker is in the green zone. {TAKES} takes.</p>
      <button className="relative h-16 w-full overflow-hidden rounded-2xl bg-night" onClick={tap} aria-label="Tap to record the take">
        <span className="absolute inset-y-0 left-[40%] w-[20%] bg-lagoon/35" />
        <span className="absolute inset-y-0 left-[49%] w-[2%] bg-lagoon" />
        <div ref={marker} className="absolute inset-y-1 w-3 rounded-full bg-danfo shadow-[0_0_12px_var(--danfo)]" style={{ left: "-6px" }} />
      </button>
      <div className="flex items-center justify-between text-[13px]">
        <span className="font-bold">
          Take {Math.min(scores.length + 1, TAKES)} of {TAKES}
        </span>
        <span className="font-bold text-danfo" aria-live="polite">
          {last ?? ""}
        </span>
      </div>
      <button data-mini="tap" className="btn btn-danfo w-full text-[16px]" onClick={tap}>
        🎙️ Tap!
      </button>
    </div>
  );
}

// ───────── 2. Ride the faders: hold until the ring is in the green band ─────────

const FILL_MS = 1500;
const BAND: [number, number] = [0.78, 0.92];
const TRACKS = ["Vocals", "Drums"];
const R = 52;
const CIRC = 2 * Math.PI * R;

function FaderGame({ onDone }: { onDone: (k: number) => void }) {
  const ring = useRef<SVGCircleElement>(null);
  const pressed = useRef(0);
  const shown = useRef(0); // where you let go, kept on screen until the next press
  const [scores, setScores] = useState<number[]>([]);
  const [last, setLast] = useState<string | null>(null);
  const fillAt = (t: number) => (pressed.current ? (t - pressed.current) / FILL_MS : shown.current);
  const release = () => {
    if (!pressed.current) return;
    const f = fillAt(performance.now());
    pressed.current = 0;
    shown.current = f;
    const off = f < BAND[0] ? BAND[0] - f : f > BAND[1] ? f - BAND[1] : 0;
    const k = Math.max(0, 1 - off / 0.3);
    setLast(f > 1 ? "Clipping!" : off === 0 ? "Perfect level" : f < BAND[0] ? "Too quiet" : "Too loud");
    if (off === 0) haptic.good();
    else haptic.bad();
    const next = [...scores, k];
    setScores(next);
    if (next.length === TRACKS.length) setTimeout(() => onDone(next.reduce((a, b) => a + b, 0) / next.length), 450);
  };
  useFrame((t) => {
    const f = fillAt(t);
    if (ring.current) ring.current.style.strokeDashoffset = String(CIRC * (1 - Math.min(1, f)));
    if (f >= 1.15) release(); // held far too long: it clips
  });
  const down = (e: React.PointerEvent | React.KeyboardEvent) => {
    if ("key" in e && e.key !== " " && e.key !== "Enter") return;
    if (pressed.current || scores.length >= TRACKS.length) return;
    e.preventDefault();
    pressed.current = performance.now();
    setLast(null);
  };
  const bandLen = CIRC * (BAND[1] - BAND[0]);
  return (
    <div className="grid justify-items-center gap-2">
      <p className="w-full text-[13.5px] text-lilac">Hold the button. Let go when the ring is in the green band.</p>
      <svg viewBox="0 0 128 128" className="h-36 w-36 -rotate-90" aria-hidden>
        <circle cx="64" cy="64" r={R} fill="none" stroke="var(--night)" strokeWidth="12" />
        <circle cx="64" cy="64" r={R} fill="none" stroke="var(--lagoon)" strokeOpacity="0.5" strokeWidth="14" strokeDasharray={`${bandLen} ${CIRC}`} transform={`rotate(${BAND[0] * 360} 64 64)`} />
        <circle ref={ring} cx="64" cy="64" r={R} fill="none" stroke="var(--danfo)" strokeWidth="8" strokeLinecap="round" strokeDasharray={CIRC} strokeDashoffset={CIRC} />
      </svg>
      <div className="flex w-full items-center justify-between text-[13px]">
        <span className="font-bold">{TRACKS[Math.min(scores.length, TRACKS.length - 1)]}</span>
        <span className="font-bold text-danfo" aria-live="polite">
          {last ?? ""}
        </span>
      </div>
      <button
        data-mini="hold"
        className="btn btn-danfo w-full touch-none select-none text-[16px]"
        onPointerDown={down}
        onPointerUp={release}
        onPointerLeave={release}
        onPointerCancel={release}
        onKeyDown={down}
        onKeyUp={release}
        onContextMenu={(e) => e.preventDefault()}
      >
        🎛️ Hold
      </button>
    </div>
  );
}

// ───────── 3. Release checklist: sort the cards ─────────

const GOOD = [
  "Send the song to Tunely a week early",
  "Post a 15-second snippet on ClipTok",
  "Send a clean version to Lagoon FM",
  "Get bold, simple cover art",
  "Tell the fans the date on every page",
  "Check the master on a phone speaker",
  "Clear every sample before Friday",
];
const TRAPS = [
  "Buy a million fake streams",
  "Drop it the same Friday as a superstar's album",
  "Leak it yourself on X “by mistake”",
  "Skip the final master check",
  "Tag 200 people in one post",
  "Move the release date twice",
];

function ReleaseGame({ onDone }: { onDone: (k: number) => void }) {
  const p = useGame((s) => s.player)!;
  const song = songInProgress(p);
  const cards = useMemo(() => {
    const r = rng(p.seed, "release-cards", song?.id ?? p.week);
    const g = [...GOOD].sort(() => r.next() - 0.5).slice(0, 4).map((t) => ({ t, good: true }));
    const b = [...TRAPS].sort(() => r.next() - 0.5).slice(0, 2).map((t) => ({ t, good: false }));
    return [...g, ...b].sort(() => r.next() - 0.5);
  }, [p.seed, song?.id, p.week]);
  const [i, setI] = useState(0);
  const [right, setRight] = useState(0);
  const [flash, setFlash] = useState<"right" | "wrong" | null>(null);
  const pick = (doIt: boolean) => {
    if (flash || i >= cards.length) return;
    const ok = cards[i].good === doIt;
    const r2 = right + (ok ? 1 : 0);
    setRight(r2);
    setFlash(ok ? "right" : "wrong");
    if (ok) haptic.tap();
    else haptic.bad();
    setTimeout(() => {
      setFlash(null);
      if (i + 1 >= cards.length) onDone(r2 / cards.length);
      else setI(i + 1);
    }, 380);
  };
  const c = cards[Math.min(i, cards.length - 1)];
  return (
    <div className="grid gap-3">
      <p className="text-[13.5px] text-lilac">
        Getting &ldquo;{song?.title ?? "the single"}&rdquo; out. Sort each card: do it, or skip it?
      </p>
      <div className={`grid min-h-[96px] place-items-center rounded-2xl border-2 px-4 py-4 text-center text-[16px] font-bold transition-colors ${flash === "right" ? "border-lagoon bg-lagoon/15" : flash === "wrong" ? "border-okada bg-okada/15" : "border-line bg-night-3"}`} aria-live="polite">
        {c.t}
      </div>
      <div className="text-center text-[12.5px] text-lilac">
        Card {Math.min(i + 1, cards.length)} of {cards.length}
      </div>
      <div className="grid grid-cols-2 gap-2">
        <button data-mini="skipcard" className="btn btn-ghost text-[15px]" onClick={() => pick(false)}>
          🚫 Skip it
        </button>
        <button data-mini="doit" className="btn btn-danfo text-[15px]" onClick={() => pick(true)}>
          ✅ Do it
        </button>
      </div>
    </div>
  );
}

// ───────── 4. Write the contract: tick clauses, avoid the traps ─────────

type Clause = { t: string; kind: "good" | "harsh" | "weak" };
const CLAUSES: Clause[] = [
  { t: "Release at least one single every 8 weeks", kind: "good" },
  { t: "Royalty exactly as agreed at the bar", kind: "good" },
  { t: "Rest of the advance paid within 3 weeks", kind: "good" },
  { t: "The artist keeps their stage name", kind: "good" },
  { t: "Either side can walk away after 2 years", kind: "good" },
  { t: "The label owns the artist's name forever", kind: "harsh" },
  { t: "The label takes 50% of all show money", kind: "harsh" },
  { t: "The artist can never leave (lifetime deal)", kind: "harsh" },
  { t: "Pay the whole advance today", kind: "weak" },
  { t: "No release deadline at all", kind: "weak" },
];
const MIN_TICKS = 3;

function ContractGame({ artistId, onDone }: { artistId: string; onDone: (k: number, harsh?: boolean) => void }) {
  const p = useGame((s) => s.player)!;
  const c = p.candidates.find((x) => x.id === artistId);
  const list = useMemo(() => {
    const r = rng(p.seed, "contract", artistId);
    const pick = (kind: Clause["kind"], n: number) => CLAUSES.filter((x) => x.kind === kind).sort(() => r.next() - 0.5).slice(0, n);
    return [...pick("good", 3), ...pick("harsh", 2), ...pick("weak", 1)].sort(() => r.next() - 0.5);
  }, [p.seed, artistId]);
  const [ticked, setTicked] = useState<number[]>([]);
  const flip = (i: number) => setTicked((t) => (t.includes(i) ? t.filter((x) => x !== i) : [...t, i]));
  const sign = () => {
    const right = list.filter((cl, i) => (cl.kind === "good") === ticked.includes(i)).length;
    const harsh = list.some((cl, i) => cl.kind === "harsh" && ticked.includes(i));
    onDone(right / list.length, harsh);
  };
  if (!c) return <p className="text-[13.5px] text-lilac">That act has left.</p>;
  return (
    <div className="grid gap-2">
      <p className="text-[13.5px] text-lilac">
        Signing <b className="text-paper">{c.name}</b>: {naira(c.advance)} advance, {Math.round(c.royalty * 100)}% royalty. Tick the clauses to put in the contract. Some are traps.
      </p>
      <ul className="grid gap-1.5">
        {list.map((cl, i) => {
          const on = ticked.includes(i);
          return (
            <li key={cl.t}>
              <button data-mini={`clause-${cl.kind}`} className={`flex min-h-[48px] w-full items-center gap-3 rounded-xl px-3 py-2 text-left text-[13.5px] ${on ? "bg-danfo/15 ring-1 ring-danfo" : "bg-night-3"}`} onClick={() => flip(i)} role="checkbox" aria-checked={on}>
                <span className="w-5 text-center text-[16px]">{on ? "☑️" : "⬜"}</span>
                <span className="min-w-0 flex-1">{cl.t}</span>
              </button>
            </li>
          );
        })}
      </ul>
      <button data-mini="sign" className="btn btn-danfo mt-1 w-full text-[15px]" disabled={ticked.length < MIN_TICKS} onClick={sign}>
        {ticked.length < MIN_TICKS ? `Tick at least ${MIN_TICKS} clauses` : `✍🏾 Sign ${c.name.split(" ")[0]}`}
      </button>
    </div>
  );
}
