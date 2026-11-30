"use client";

/**
 * Street mode: the GTA-style 3D layer. This file is the screen around the 3D view: the yellow MOVE buttons,
 * LOOK buttons, one action button, the View switch, the goal arrow, the minimap, paparazzi stars, job timer
 * and small pop-ups. The 3D engine (three.js) loads only when Street mode opens, so the map stays light.
 * Every game change goes through lib/game/street.ts (pure rules) via the store.
 */
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useGame, type StreetView } from "@/lib/store";
import { PLACES } from "@/lib/game/data";
import { currentGoal } from "@/lib/game/goals";
import { buildCity } from "@/lib/street/city";
import { STREET, busker, buyCar, buySnack, carLock, courierOffer, finishJob, comeback, jobEnergy, jobReward, jobsLeft, sapaLifeline, masterOffer, papCaught, papEscaped, papStars, payRide, scoutBusker, talkToArtist, type Job } from "@/lib/game/street";
import { latestRelease } from "@/lib/game/select";
import { buildChart } from "@/lib/game/music";
import { GENRES } from "@/lib/game/data";
import { naira, nairaShort } from "@/lib/game/util";
import type { PlaceId } from "@/lib/game/types";
import { useLagosHour } from "@/components/world/useEnv";
import type { Frame, StreetWorld } from "./world";

type Pop = null | { kind: "danfo" } | { kind: "jobs" } | { kind: "carlot" } | { kind: "caught" } | { kind: "busker"; id: string; name: string };

const CITY = buildCity();
const doorOf = (id: PlaceId) => CITY.doors.find((d) => d.id === id)!;

export default function StreetMode() {
  const p = useGame((s) => s.player)!;
  const meta = useGame((s) => s.meta);
  const place = useGame((s) => s.place);
  const sheet = useGame((s) => s.sheet);
  const mini = useGame((s) => s.mini);
  const openPlace = useGame((s) => s.openPlace);
  const openStreet = useGame((s) => s.openStreet);
  const streetAct = useGame((s) => s.streetAct);
  const saveStreet = useGame((s) => s.saveStreet);
  const startSign = useGame((s) => s.startSign);
  const toast = useGame((s) => s.toast);
  const hour = useLagosHour();

  const canvas = useRef<HTMLCanvasElement>(null);
  const world = useRef<StreetWorld | null>(null);
  const [frame, setFrame] = useState<Frame | null>(null);
  const [loading, setLoading] = useState(true);
  const [failed, setFailed] = useState(false);
  const [pop, setPop] = useState<Pop>(null);
  const [job, setJob] = useState<{ job: Job; ends: number; seconds: number } | null>(null);
  const [now, setNow] = useState(0);
  const [fade, setFade] = useState(false);
  const [view, setView] = useState<StreetView>(meta.street?.view ?? "auto");
  const stars = papStars(p);
  const buskerOut = busker(p);

  // the latest state for callbacks the 3D world calls
  const latest = useRef({ p, stars });
  useEffect(() => {
    latest.current = { p, stars };
  });

  // ── start the 3D world (three.js loads here, not with the rest of the game) ──
  useEffect(() => {
    let alive = true;
    let w: StreetWorld | null = null;
    import("./world")
      .then(({ StreetWorld, webglOk }) => {
        if (!alive || !canvas.current) return;
        if (!webglOk()) {
          setFailed(true);
          return;
        }
        const st = useGame.getState().meta.street;
        const lowEnd = (navigator as Navigator & { deviceMemory?: number }).deviceMemory !== undefined && ((navigator as Navigator & { deviceMemory?: number }).deviceMemory ?? 8) <= 3;
        const smooth = useGame.getState().meta.smooth ?? (useGame.getState().meta.autoSmooth || lowEnd || (navigator.hardwareConcurrency ?? 8) <= 4);
        const pl = useGame.getState().player!;
        w = new StreetWorld({
          canvas: canvas.current,
          // your boss as you dressed them: agbada → kaftan, ankara suit → ankara print, cap stays a cap
          look: { skin: pl.look.skin, hue: pl.look.hue, hair: pl.look.hair, outfit: pl.look.outfit === "gold_agbada" ? "kaftan" : pl.look.outfit === "drip" || pl.look.outfit === "tour_jacket" ? "tee" : "short", ankara: pl.look.outfit === "ankara", head: pl.look.extra === "cap" ? "cap" : "none" },
          quality: smooth ? "low" : "high",
          hour: new Date().getHours(),
          start: st ? { x: st.x, z: st.z, h: st.h } : undefined,
          car: st?.car ?? null,
          ownsCar: !!pl.car,
          level: pl.level,
          onFrame: (f) => {
            if (!alive) return;
            setFrame(f);
            (window as unknown as { __abkFrame?: Frame }).__abkFrame = f;
          },
          onCaught: () => alive && setPop({ kind: "caught" }),
          onEscaped: () => {
            if (!alive || latest.current.stars === 0) return;
            useGame.getState().streetAct(papEscaped);
          },
          onHonk: () => useGame.getState().toast({ icon: "🚌", title: "Danfo! Watch the road.", tone: "neutral" }),
          onSlow: () => useGame.getState().toast({ icon: "🐢", title: "Lighter graphics on", text: "This phone runs smoother without shadows.", tone: "neutral" }),
        });
        w.viewPref = useGame.getState().meta.street?.view ?? "auto";
        world.current = w;
        // automated phone tests can drive the street (set localStorage abkTest = "1"; never on for players)
        try {
          if (localStorage.getItem("abkTest") === "1") (window as unknown as { __abkStreet: StreetWorld }).__abkStreet = w;
        } catch {}
        setLoading(false);
      })
      .catch(() => alive && setFailed(true));
    return () => {
      alive = false;
      w?.dispose();
      world.current = null;
    };
  }, []);

  // ── keep the world in step with the game ──
  useEffect(() => world.current?.setHour(hour), [hour, loading]);
  useEffect(() => world.current?.setStars(stars), [stars, loading]);
  useEffect(() => world.current?.setBusker(buskerOut ? buskerOut.spot : null), [buskerOut, loading]);
  useEffect(() => world.current?.setOwnsCar(!!p.car), [p.car, loading]);
  useEffect(() => world.current?.setLevel(p.level), [p.level, loading]);
  // your artists out on the street, and a show this week at The Sanctuary
  const crewKey = p.artists.map((a) => a.id + a.name).join("|");
  useEffect(() => {
    const pl = useGame.getState().player!;
    world.current?.setArtists(pl.artists.map((a) => ({ id: a.id, name: a.name, look: { skin: a.look.skin, hue: a.look.hue, hair: a.look.hair } })));
  }, [crewKey, loading]);
  const showName = p.shows.find((s) => s.week === p.week)?.artistName ?? null;
  useEffect(() => {
    const pl = useGame.getState().player!;
    const sh = pl.shows.find((s) => s.week === pl.week);
    const a = sh && pl.artists.find((x) => x.id === sh.artistId);
    world.current?.setShow(sh ? { name: sh.artistName, look: { skin: a?.look.skin ?? "#5a3a26", hue: a?.look.hue ?? 300, hair: a?.look.hair ?? 0 } } : null);
  }, [showName, loading]);
  useEffect(() => {
    const w = world.current;
    if (!w) return;
    w.setPaused(!!pop || !!sheet || !!mini || !!place);
    // big moments: the booth when you record, the stage at the bar and The Sanctuary
    w.setFocus(mini?.kind === "take" ? "booth" : place === "bar" || place === "sanctuary" || place === "creator" || place === "radio" ? "stage" : null);
  }, [pop, sheet, mini, place, loading]);

  const goal = currentGoal(p);
  const target = useMemo(() => {
    if (job) return { ...doorOf(job.job.to), label: PLACES.find((x) => x.id === job.job.to)!.name };
    const id = goal.place;
    if (!id) return null;
    return { ...doorOf(id), label: PLACES.find((x) => x.id === id)!.name };
  }, [job, goal.place]);
  useEffect(() => world.current?.setTarget(target && !frame?.inside ? { x: target.x, z: target.z } : null), [target, frame?.inside, loading]);

  // ── save where you are now and then ──
  const save = useCallback(
    (car?: { x: number; z: number; h: number } | null) => {
      const f = frame;
      if (!f) return;
      const st = useGame.getState().meta.street;
      saveStreet({ x: f.inside ? (st?.x ?? f.x) : f.x, z: f.inside ? (st?.z ?? f.z) : f.z, h: f.heading, view, car: car === undefined ? (st?.car ?? null) : car });
    },
    [frame, saveStreet, view],
  );
  const saveRef = useRef(save);
  useEffect(() => {
    saveRef.current = save;
  });
  useEffect(() => {
    const t = setInterval(() => saveRef.current(), 5000);
    return () => clearInterval(t);
  }, []);

  // ── the job clock ──
  useEffect(() => {
    if (!job) return;
    const t = setInterval(() => setNow(Date.now()), 250);
    return () => clearInterval(t);
  }, [job]);
  useEffect(() => {
    if (!job || !frame || !now) return;
    const d = doorOf(job.job.to);
    const left = (job.ends - now) / 1000;
    const arrived = !frame.inside && Math.hypot(frame.x - d.x, frame.z - d.z) < 3.2;
    if (arrived || left <= 0) {
      const j = job.job;
      const t = setTimeout(() => {
        setJob(null);
        streetAct((q) => finishJob(q, j, arrived && left > 0));
      }, 0);
      return () => clearTimeout(t);
    }
  }, [now, job, frame, streetAct]);

  // ── buttons and keys ──
  const keys = useRef({ up: 0, down: 0, left: 0, right: 0, lookL: 0, lookR: 0, lookU: 0, lookD: 0 });
  const push = useCallback(() => {
    const w = world.current;
    if (!w) return;
    const k = keys.current;
    w.input.fwd = k.up - k.down;
    w.input.right = k.right - k.left;
    w.input.look = k.lookR - k.lookL;
    w.input.pitch = k.lookU - k.lookD;
  }, []);
  const press = useCallback(
    (k: keyof typeof keys.current, on: boolean) => {
      keys.current[k] = on ? 1 : 0;
      push();
    },
    [push],
  );

  const cycleView = useCallback(() => {
    const next: StreetView = view === "auto" ? "first" : view === "first" ? "third" : "auto";
    setView(next);
    if (world.current) world.current.viewPref = next;
  }, [view]);

  const act = useCallback(() => {
    const w = world.current;
    const n = frame?.near;
    if (!w || !n) return;
    switch (n.kind) {
      case "door": {
        const id = n.id as PlaceId;
        const pl = PLACES.find((x) => x.id === id)!;
        if (pl.minLevel > p.level) {
          toast({ icon: "🔒", title: `${pl.name} opens to bigger labels`, text: "Grow your label to get in.", tone: "neutral" });
          return;
        }
        save();
        w.enterInterior(id);
        openPlace(id);
        break;
      }
      case "okada":
        if (streetAct((q) => payRide(q, "okada")).ok) w.mount("okada");
        break;
      case "stop":
        setPop({ kind: "danfo" });
        break;
      case "snack":
        streetAct(buySnack);
        break;
      case "jobs":
        setPop({ kind: "jobs" });
        break;
      case "carlot":
        setPop({ kind: "carlot" });
        break;
      case "car":
        w.mount("car");
        break;
      case "busker": {
        let found: string | undefined;
        const r = streetAct((q) => {
          const res = scoutBusker(q);
          found = res.artistId;
          return res;
        });
        if (r.ok && found) {
          const a = useGame.getState().player!.candidates.find((c) => c.id === found);
          if (a) setPop({ kind: "busker", id: a.id, name: a.name });
        }
        break;
      }
      case "artist":
        if (n.id) streetAct((q) => talkToArtist(q, n.id!));
        break;
      case "getoff": {
        const parked = w.dismount();
        if (parked) save(parked);
        break;
      }
    }
  }, [frame, p.level, openPlace, streetAct, toast, save]);

  useEffect(() => {
    const map: Record<string, keyof typeof keys.current> = { w: "up", arrowup: "up", s: "down", arrowdown: "down", a: "left", arrowleft: "left", d: "right", arrowright: "right", z: "lookL", c: "lookR", r: "lookU", f: "lookD" };
    const down = (e: KeyboardEvent) => {
      if ((e.target as HTMLElement)?.tagName === "INPUT") return;
      const k = e.key.toLowerCase();
      if (map[k]) {
        keys.current[map[k]] = 1;
        push();
        e.preventDefault();
      } else if (k === "e" && !e.repeat) act();
      else if (k === "v" && !e.repeat) cycleView();
    };
    const up = (e: KeyboardEvent) => {
      const k = e.key.toLowerCase();
      if (map[k]) {
        keys.current[map[k]] = 0;
        push();
      }
    };
    window.addEventListener("keydown", down);
    window.addEventListener("keyup", up);
    return () => {
      window.removeEventListener("keydown", down);
      window.removeEventListener("keyup", up);
    };
  }, [act, cycleView, push]);

  // drag anywhere on the view to look around
  const drag = useRef<{ id: number; x: number; y: number } | null>(null);
  const onDown = (e: React.PointerEvent) => {
    drag.current = { id: e.pointerId, x: e.clientX, y: e.clientY };
  };
  const onMove = (e: React.PointerEvent) => {
    const d = drag.current;
    if (!d || d.id !== e.pointerId) return;
    world.current?.lookBy(e.clientX - d.x, e.clientY - d.y);
    d.x = e.clientX;
    d.y = e.clientY;
  };
  const onUp = () => (drag.current = null);

  const leaveBuilding = () => {
    openPlace(null);
    world.current?.leaveInterior();
  };
  const exitStreet = () => {
    save();
    openPlace(null);
    openStreet(false);
  };

  // ── what the HUD shows ──
  const inside = frame?.inside ?? null;
  const arrow = target && frame && !inside ? { dist: Math.hypot(target.x - frame.x, target.z - frame.z), ang: Math.atan2(target.x - frame.x, target.z - frame.z) - frame.camYaw } : null;
  const timeLeft = job && now ? Math.max(0, Math.ceil((job.ends - now) / 1000)) : null;
  const news = useMemo(() => {
    const top = buildChart(p)[0];
    const mine = latestRelease(p);
    return [`📻 Lagoon FM: “${top.title}” by ${top.artist} is No. 1 this week.`, `Hot right now: ${GENRES[p.trend.genre].icon} ${GENRES[p.trend.genre].name} (${p.trend.tag}).`, mine?.rank ? `Your “${mine.title}” is No. ${mine.rank}!` : "Your next hit could be on this radio."].join("  ·  ");
  }, [p]);

  if (failed)
    return (
      <div className="fixed inset-0 z-[45] grid place-items-center bg-night p-6 text-center">
        <div>
          <p className="text-[15px]">This phone can&rsquo;t show the 3D street. The map has everything you need.</p>
          <button className="btn btn-danfo mt-4" onClick={() => openStreet(false)}>
            Back to the map
          </button>
        </div>
      </div>
    );

  const courier = courierOffer(p);
  const master = masterOffer(p);
  const startJob = (j: Job) => {
    if (!frame) return;
    const d = doorOf(j.to);
    const dist = Math.hypot(d.x - frame.x, d.z - frame.z);
    const seconds = Math.round(dist / 5 + 14);
    setJob({ job: j, ends: Date.now() + seconds * 1000, seconds });
    setNow(Date.now());
    setPop(null);
    toast({ icon: "⏱️", title: `Get ${j.title} to ${PLACES.find((x) => x.id === j.to)!.name}`, text: `${seconds} seconds. Follow the yellow arrow.`, tone: "neutral" });
  };

  return (
    <div className="fixed inset-0 z-[45] select-none overflow-hidden bg-night touch-none" data-street>
      <canvas ref={canvas} className="absolute inset-0 h-full w-full" onPointerDown={onDown} onPointerMove={onMove} onPointerUp={onUp} onPointerCancel={onUp} aria-label="Street view of Lagos" />
      {fade && <div className="pointer-events-none absolute inset-0 bg-black/90 transition-opacity" />}
      {loading && <div className="absolute inset-0 grid place-items-center text-[15px] text-lilac">Loading the street…</div>}

      {/* top bar */}
      <div className="absolute left-2 right-2 top-[max(8px,env(safe-area-inset-top))] flex items-start gap-1.5">
        <button className="btn btn-ghost h-11 shrink-0 px-3 text-[13px]" onClick={exitStreet} aria-label="Back to the map" data-street-exit>
          🗺️ Map
        </button>
        <div className="flex min-w-0 flex-1 flex-wrap items-center gap-x-2 gap-y-0.5 rounded-2xl bg-night-2/85 px-2.5 py-1.5 text-[12.5px] font-extrabold tabular-nums backdrop-blur">
          <span className="text-danfo">💰 {nairaShort(p.cash)}</span>
          <span>⚡ {Math.round(p.energy)}</span>
          <span className="text-stage">🔥 {Math.round(p.hype)}</span>
          {stars > 0 && (
            <span className="text-danfo" aria-label={`Paparazzi: ${stars} stars`} data-stars={stars}>
              {"📸".repeat(1)} {"★".repeat(stars)}
              <span className="opacity-30">{"★".repeat(5 - stars)}</span>
            </span>
          )}
        </div>
        <button className="btn btn-ghost h-11 w-[58px] shrink-0 flex-col gap-0 p-0 text-[15px] leading-none" onClick={cycleView} aria-label={`View: ${view}`} data-street-view>
          👁<span className="text-[9.5px] font-bold">{view === "auto" ? "Auto" : view === "first" ? "1st" : "3rd"}</span>
        </button>
      </div>

      {/* goal arrow, distance and the job clock */}
      {(arrow || timeLeft !== null) && (
        <div className="pointer-events-none absolute left-2 top-[62px] flex max-w-[calc(100%-124px)] items-center gap-2 rounded-full bg-night-2/85 px-3 py-1.5 text-[13px] font-bold shadow-lg backdrop-blur" data-street-arrow>
          {arrow && (
            <span className="inline-block text-[18px] text-danfo" style={{ transform: `rotate(${(-arrow.ang * 180) / Math.PI}deg)` }}>
              ⬆
            </span>
          )}
          {target && <span className="min-w-0 truncate">{target.label}</span>}
          {arrow && <span className="text-lilac">{Math.round(arrow.dist)} m</span>}
          {timeLeft !== null && <span className={`rounded-md px-1.5 ${timeLeft < 10 ? "bg-okada text-white" : "bg-danfo text-night"}`}>⏱ {timeLeft}s</span>}
        </div>
      )}

      {/* minimap */}
      {!inside && frame && <MiniMap frame={frame} target={target} busker={buskerOut ? CITY.props.filter((x) => x.kind === "busker")[buskerOut.spot] : null} />}

      {/* the radio kiosk talks when you're near */}
      {frame?.nearKiosk && <div className="pointer-events-none absolute left-2 top-[106px] right-[118px] overflow-hidden rounded-xl bg-[#2f6f8f]/90 px-3 py-1.5 text-[12.5px] font-semibold">{news}</div>}

      {/* inside a building */}
      {inside && !place && (
        <div className="absolute left-2 right-2 top-[64px] flex justify-center gap-2">
          <button className="btn btn-danfo h-12 px-4 text-[14px]" onClick={() => openPlace(inside)} data-street-menu>
            📋 {PLACES.find((x) => x.id === inside)!.name}
          </button>
          <button className="btn btn-ghost h-12 px-4 text-[14px]" onClick={leaveBuilding} data-street-leave>
            🚪 Leave
          </button>
        </div>
      )}

      {/* MOVE: yellow buttons, bottom left */}
      <div className="absolute bottom-[max(14px,env(safe-area-inset-bottom))] left-3 grid grid-cols-3 grid-rows-3 gap-1" aria-label="Move">
        <span />
        <PadBtn label="Move forward" k="up" press={press} data-move="up">▲</PadBtn>
        <span />
        <PadBtn label="Move left" k="left" press={press} data-move="left">◀</PadBtn>
        <span className="grid place-items-center text-[10px] font-black text-danfo/80">MOVE</span>
        <PadBtn label="Move right" k="right" press={press} data-move="right">▶</PadBtn>
        <span />
        <PadBtn label="Move back" k="down" press={press} data-move="down">▼</PadBtn>
        <span />
      </div>

      {/* LOOK: bottom right; the action button sits above it */}
      <div className="absolute bottom-[max(14px,env(safe-area-inset-bottom))] right-3 flex flex-col items-end gap-2">
        {frame?.near && (
          <button className="btn btn-danfo h-14 max-w-[52vw] rounded-2xl px-4 text-[14.5px] font-black shadow-xl" onClick={act} data-street-action>
            {frame.near.label}
          </button>
        )}
        <div className="grid grid-cols-3 grid-rows-2 gap-1" aria-label="Look">
          <span />
          <PadBtn label="Look up" ghost k="lookU" press={press}>⤒</PadBtn>
          <span />
          <PadBtn label="Turn left" ghost k="lookL" press={press} data-look="left">↺</PadBtn>
          <PadBtn label="Look down" ghost k="lookD" press={press}>⤓</PadBtn>
          <PadBtn label="Turn right" ghost k="lookR" press={press} data-look="right">↻</PadBtn>
        </div>
      </div>

      {/* pop-ups */}
      {pop?.kind === "danfo" && (
        <Pop title="🚌 Danfo: where to?" onClose={() => setPop(null)}>
          <p className="mb-2 text-[13px] text-lilac">{naira(STREET.danfo)} a ride. Conductor is shouting already.</p>
          <div className="grid gap-1.5">
            {CITY.stops
              .filter((s) => !frame || Math.hypot(s.x - frame.x, s.z - frame.z) > 6)
              .map((s) => (
                <button
                  key={s.name}
                  className="btn btn-ghost justify-start text-[14px]"
                  data-stop={s.name}
                  onClick={() => {
                    if (!streetAct((q) => payRide(q, "danfo")).ok) return;
                    setPop(null);
                    setFade(true);
                    setTimeout(() => {
                      world.current?.teleport(s.x + 1.5, s.z, Math.atan2(-s.x, -s.z));
                      setFade(false);
                    }, 450);
                  }}
                >
                  🚏 {s.name}
                </button>
              ))}
          </div>
        </Pop>
      )}
      {pop?.kind === "jobs" && (
        <Pop title="📋 Rush jobs" onClose={() => setPop(null)}>
          {comeback(p) && <p className="mb-2 rounded-xl bg-stage/20 px-3 py-2 text-[13px] font-bold text-stage">🎉 Welcome back! 2 extra jobs this week, and courier runs pay +50%.</p>}
          {job && <p className="mb-2 text-[13px] text-danfo">Finish the job you have first.</p>}
          {master && (
            <div className="mb-2 rounded-xl bg-night-3 p-3">
              <div className="text-[14px] font-bold">Rush the master to Lagoon FM</div>
              <div className="text-[12.5px] text-lilac">On time: a first-week push for {master.title.replace("the master of ", "")}.</div>
              <button className="btn btn-danfo mt-2 w-full" disabled={!!job} onClick={() => startJob(master)} data-job="master">
                Take it
              </button>
            </div>
          )}
          {courier ? (
            <div className="rounded-xl bg-night-3 p-3">
              {courier.kind === "rescue" ? <div className="mb-1 inline-block rounded-full bg-okada/25 px-2 py-0.5 text-[11.5px] font-bold text-okada">🆘 Last chance: save the label</div> : courier.kind === "errand" ? <div className="mb-1 inline-block rounded-full bg-lagoon/20 px-2 py-0.5 text-[11.5px] font-bold text-lagoon">🎵 Label errand: helps your music</div> : sapaLifeline(p) && !comeback(p) ? <div className="mb-1 inline-block rounded-full bg-danfo/20 px-2 py-0.5 text-[11.5px] font-bold text-danfo">🫙 Sapa bonus: +50% pay, 1 extra job</div> : null}
              <div className="text-[14px] font-bold">
                {courier.kind === "errand" ? "Take" : "Deliver"} {courier.title}
              </div>
              <div className="text-[12.5px] text-lilac">
                To {PLACES.find((x) => x.id === courier.to)!.name}. {courier.kind === "errand" ? "Gives" : "Pays"} {jobReward(p, courier)} if you beat the clock. ⚡ −{jobEnergy(courier)}.{courier.kind === "rescue" ? " Once every 6 months." : ` ${jobsLeft(p)} left this week.`}
              </div>
              <button className="btn btn-danfo mt-2 w-full" disabled={!!job} onClick={() => startJob(courier)} data-job={courier.kind}>
                Take it
              </button>
            </div>
          ) : (
            <p className="text-[13px] text-lilac">{jobsLeft(p) > 0 && p.energy < STREET.jobEnergyFloor ? `You're too tired for rush jobs (they need ⚡ ${STREET.jobEnergyFloor}). Rest or end the week.` : "No more rush jobs this week. Come back next week."}</p>
          )}
        </Pop>
      )}
      {pop?.kind === "carlot" && (
        <Pop title="🚗 Tokunbo cars" onClose={() => setPop(null)}>
          <p className="text-[13.5px]">Clean Belgium-used saloon. Faster than an okada, no fare, park it anywhere on the street.</p>
          <p className="mt-1 text-[12.5px] text-lilac">Paid with label money only (never gold).</p>
          <button
            className="btn btn-danfo mt-3 w-full"
            disabled={!!carLock(p)}
            onClick={() => {
              if (streetAct(buyCar).ok) {
                world.current?.setOwnsCar(true);
                setPop(null);
              }
            }}
            data-buy-car
          >
            {carLock(p) ?? `Buy for ${naira(STREET.car)}`}
          </button>
        </Pop>
      )}
      {pop?.kind === "caught" && (
        <Pop title="📸 The bloggers caught you" onClose={() => undefined}>
          <p className="mb-3 text-[13.5px]">Cameras in your face. “Oga, one word for your fans!”</p>
          <div className="grid gap-2">
            <button
              className="btn btn-danfo"
              data-pap="talk"
              onClick={() => {
                setPop(null);
                streetAct((q) => papCaught(q, true));
              }}
            >
              Give a quick interview
            </button>
            <button
              className="btn btn-ghost"
              data-pap="nocomment"
              onClick={() => {
                setPop(null);
                streetAct((q) => papCaught(q, false));
              }}
            >
              “No comment”
            </button>
          </div>
        </Pop>
      )}
      {pop?.kind === "busker" && (
        <Pop title={`🎸 ${pop.name}`} onClose={() => setPop(null)}>
          <p className="text-[13.5px]">They stop singing and smile. “You be record label? I fit join?”</p>
          <div className="mt-3 grid gap-2">
            <button
              className="btn btn-danfo"
              onClick={() => {
                const id = pop.id;
                setPop(null);
                startSign(id);
              }}
            >
              Sign them now
            </button>
            <button className="btn btn-ghost" onClick={() => setPop(null)}>
              Later (they&rsquo;ll wait at the Open-mic bar)
            </button>
          </div>
        </Pop>
      )}
    </div>
  );
}

type Key = "up" | "down" | "left" | "right" | "lookL" | "lookR" | "lookU" | "lookD";
/** A hold-to-use button: pressed while your finger is on it (works with several fingers at once). */
function PadBtn({ label, children, ghost, k, press, ...rest }: { label: string; children: React.ReactNode; ghost?: boolean; k: Key; press: (k: Key, on: boolean) => void } & Record<string, unknown>) {
  return (
    <button
      aria-label={label}
      className={`grid h-[52px] w-[52px] touch-none place-items-center rounded-2xl text-[20px] font-black shadow-lg active:scale-95 ${ghost ? "bg-night-2/85 text-paper ring-1 ring-line" : "bg-danfo text-night"}`}
      onPointerDown={(e) => {
        e.preventDefault();
        e.currentTarget.setPointerCapture?.(e.pointerId);
        press(k, true);
      }}
      onPointerUp={() => press(k, false)}
      onPointerCancel={() => press(k, false)}
      onLostPointerCapture={() => press(k, false)}
      onContextMenu={(e) => e.preventDefault()}
      {...rest}
    >
      {children}
    </button>
  );
}

function Pop({ title, children, onClose }: { title: string; children: React.ReactNode; onClose: () => void }) {
  return (
    <div className="absolute inset-0 z-10 flex items-end justify-center bg-black/40 p-3" role="dialog" aria-label={title} onClick={onClose}>
      <div className="w-full max-w-[440px] rounded-3xl bg-night-2 p-4 shadow-2xl" onClick={(e) => e.stopPropagation()}>
        <div className="mb-2 flex items-center justify-between gap-2">
          <h2 className="font-display text-[17px] font-bold">{title}</h2>
        </div>
        {children}
      </div>
    </div>
  );
}

function MiniMap({ frame, target, busker }: { frame: Frame; target: { x: number; z: number } | null; busker: { x: number; z: number } | null }) {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const c = ref.current;
    if (!c) return;
    const g = c.getContext("2d");
    if (!g) return;
    const S = c.width;
    const k = S / 150;
    const tx = (x: number) => S / 2 + x * k;
    const tz = (z: number) => S / 2 + z * k;
    g.clearRect(0, 0, S, S);
    g.fillStyle = "rgba(20,18,42,.85)";
    g.fillRect(0, 0, S, S);
    g.fillStyle = "#5b5566";
    for (const r of [-48, -16, 16, 48]) {
      g.fillRect(tx(r) - 5 * k, 0, 10 * k, S);
      g.fillRect(0, tz(r) - 5 * k, S, 10 * k);
    }
    for (const d of CITY.doors) {
      g.fillStyle = d.color;
      g.fillRect(tx(d.building.x - d.building.w / 2), tz(d.building.z - d.building.d / 2), d.building.w * k, d.building.d * k);
    }
    const dot = (x: number, z: number, col: string, r: number) => {
      g.fillStyle = col;
      g.beginPath();
      g.arc(tx(x), tz(z), r, 0, Math.PI * 2);
      g.fill();
    };
    if (busker) dot(busker.x, busker.z, "#c77dff", 3.5);
    if (target) dot(target.x, target.z, "#ffd23f", 5);
    for (const ch of frame.chasers) dot(ch.x, ch.z, "#ff5470", 3);
    // you: an arrow pointing where you face
    g.save();
    g.translate(tx(frame.x), tz(frame.z));
    g.rotate(-frame.heading + Math.PI);
    g.fillStyle = "#4fd1c5";
    g.beginPath();
    g.moveTo(0, -6);
    g.lineTo(4.5, 5);
    g.lineTo(-4.5, 5);
    g.closePath();
    g.fill();
    g.restore();
  }, [frame, target, busker]);
  return <canvas ref={ref} width={112} height={112} className="pointer-events-none absolute right-3 top-[62px] h-[96px] w-[96px] rounded-2xl ring-1 ring-line" aria-hidden data-minimap />;
}
