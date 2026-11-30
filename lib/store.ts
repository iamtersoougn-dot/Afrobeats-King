"use client";

/**
 * Game store (zustand, saved on the phone as "abk-save-v1").
 * The rules live in lib/game (pure functions on a cloned player); the store applies results,
 * shows floats/toasts, and keeps the out-of-run things (gold, looks, quests, passes) in `meta`.
 */
import { create } from "zustand";
import { createJSONStorage, persist } from "zustand/middleware";
import { DEFAULT_LOOK, SAVE_VERSION, actionById, actionLock, signLock, type Deal, clone, createPlayer, doAction, dropArtist, endWeek, payObligation, resolveEvent, score, signArtist, type NewGameOpts } from "./game/engine";
import { canQuick, toggleRoutine } from "./kit/routines";
import { NO_ROUTINE, ROUTINES, START_DAY, DAYS_PER_TURN } from "./game/kit.config";
import { ACHIEVEMENTS, questsFor } from "./game/meta";
import { currentGoal } from "./game/goals";
import type { ActionResult, Deltas, Genre, PlaceId, Player, TabId, Tone } from "./game/types";
import { applyDeltas, deltaChips } from "./game/util";
import { SEASON_PTS, SEASON_WEEK_CAP, dailyEvent, eventMatches, lagosDay, seasonWeek } from "./daily";
import { SEASON_TIERS, XP, XP_PER_TIER, currentSeason, freeReward, premiumReward } from "./season";
import { AD_GOLD, DAILY_REWARDS, MAX_ADS_PER_DAY, OFFERS, PRODUCTS, REFILL, itemById, productById } from "./products";
import { DEMO_PURCHASES, PAY_PROVIDER, payWithPaystack, startFlutterwave, verifyFlutterwave, verifyPurchase } from "./pay";
import { analytics } from "./analytics";
import { haptic, setHapticsEnabled, setSoundEnabled, sfx } from "./sound";

export interface Toast {
  id: number;
  icon: string;
  title: string;
  text?: string;
  tone: Tone;
}
export interface Float {
  id: number;
  text: string;
  tone: Tone;
}
export interface Vignette {
  id: number;
  actionId: string;
  place: PlaceId;
  text: string;
  tone: Tone;
  chips: { text: string; tone: Tone }[];
  extra?: string; // daily bonus line
}
export type Sheet = null | "help" | "report" | "recap" | "event" | "settings" | "wardrobe" | "ad" | "level" | "newgame" | "endcheck";

export interface Meta {
  installId: string;
  tutorialDone: boolean;
  smooth: boolean | null; // null = decide from the phone
  sound: boolean;
  livePresence: boolean;
  camp: Genre | null;
  gold: number;
  owned: string[];
  vipUntil: number;
  noAds: boolean;
  pass: { id: string; premium: boolean; xp: number; free: number[]; prem: number[] };
  daily: { last: string; streak: number };
  quests: { day: string; prog: Record<string, number>; claimed: string[] };
  ach: string[];
  season: { week: string; pts: number };
  ref: string | null;
  refSent: boolean;
  offers: Record<string, number>; // offer id → expires at (ms)
  offersSeen: string[];
  purchases: string[]; // payment references already granted
  bought: string[]; // product ids bought (once-only)
  pending: { txRef: string; productId: string; at: number }[];
  rewards: number[]; // server reward ids collected
  lastSeen: number;
  ads: { day: string; n: number };
  refill: string;
  email: string;
  errors: string[];
  submitted: string[]; // run ids sent to the leaderboard
  levelSeen: number; // highest label level whose welcome card was shown
  askedWeek: number; // week we last asked "end an empty week?"
  autoSmooth: boolean; // Smooth mode switched on by the frame-rate check
  smoothNoticed: boolean; // the "Smooth mode is on" notice was shown
  haptics: boolean; // short vibrations on phones that support them
  bigText: boolean; // body text 15% larger
  music: boolean; // the generated afrobeats loop (its own switch, on by default)
  minigames: boolean; // play the short mini-games on music actions and contracts (off = one tap, as before)
  /** Street mode: where you were standing and which view you chose (not game state, just comfort) */
  street?: { x: number; z: number; h: number; view: StreetView; car?: { x: number; z: number; h: number } | null };
}
export type StreetView = "auto" | "first" | "third";

const freshMeta = (): Meta => ({
  installId: "",
  tutorialDone: false,
  smooth: null,
  sound: true, // v0.6.4: on by default for new games (generated on the phone, no data); older saves keep their choice
  livePresence: true,
  camp: null,
  gold: 0,
  owned: ["basic"],
  vipUntil: 0,
  noAds: false,
  pass: { id: "", premium: false, xp: 0, free: [], prem: [] },
  daily: { last: "", streak: 0 },
  quests: { day: "", prog: {}, claimed: [] },
  ach: [],
  season: { week: "", pts: 0 },
  ref: null,
  refSent: false,
  offers: {},
  offersSeen: [],
  purchases: [],
  bought: [],
  pending: [],
  rewards: [],
  lastSeen: 0,
  ads: { day: "", n: 0 },
  refill: "",
  email: "",
  errors: [],
  submitted: [],
  levelSeen: 0,
  askedWeek: 0,
  autoSmooth: false,
  smoothNoticed: false,
  minigames: true,
  haptics: true,
  bigText: false,
  music: true,
});

interface State {
  player: Player | null;
  meta: Meta;
  // screen state (not saved)
  tab: TabId;
  seg: Record<string, string>;
  place: PlaceId | null;
  /** where the boss is standing on the map */
  here: PlaceId;
  sheet: Sheet;
  tour: number | null;
  toasts: Toast[];
  floats: Float[];
  flash: Record<string, number>;
  vignette: Vignette | null;
  /** a mini-game waiting to be played before an action or a signing (not saved) */
  mini: Mini | null;
  /** Street mode (3D) is open (not saved) */
  street: boolean;
  busy: boolean;
  hydrated: boolean;

  // navigation
  setTab: (t: TabId) => void;
  setSeg: (key: string, v: string) => void;
  openPlace: (p: PlaceId | null) => void;
  openSheet: (s: Sheet) => void;
  closeVignette: () => void;
  toast: (t: Omit<Toast, "id">) => void;
  dismissToast: (id: number) => void;
  // tutorial
  setTour: (n: number | null) => void;
  finishTour: (skipped: boolean) => void;
  replayTour: () => void;
  // game
  newGame: (o: Omit<NewGameOpts, "seed"> & { camp: Genre }) => void;
  quitGame: () => void;
  act: (id: string, quick?: boolean, skill?: number) => ActionResult;
  sign: (id: string, deal?: Deal) => ActionResult;
  /** tap "Do it": opens the action's mini-game if it has one (and they're on), else does it straight away */
  startAction: (id: string) => void;
  /** tap "Sign": opens the contract mini-game (if on), else signs straight away */
  startSign: (id: string) => void;
  /** a mini-game ended: skill 0..1 (0.5 when skipped) */
  finishMini: (skill: number, harsh?: boolean) => void;
  /** open or close Street mode */
  openStreet: (on: boolean) => void;
  /** run a Street-mode rule (lib/game/street.ts) on the saved game and show what changed */
  streetAct: (fn: (p: Player) => ActionResult, quiet?: boolean) => ActionResult;
  saveStreet: (s: NonNullable<Meta["street"]>) => void;
  drop: (id: string) => ActionResult;
  pay: (id: string) => ActionResult;
  choose: (i: number) => void;
  endTurn: (force?: boolean) => void;
  /** after the recap or an event: show the next thing waiting (event, then the new level's welcome card) */
  afterRecap: () => void;
  openLevelCard: (level?: number) => void;
  /** which level the welcome card shows (not saved) */
  levelCard: number;
  toggleRoutine: (id: string) => void;
  // meta
  claimDaily: () => void;
  claimQuest: (id: string) => void;
  claimTier: (tier: number, premium: boolean) => void;
  buyItem: (id: string) => void;
  equip: (id: string) => void;
  refillEnergy: () => void;
  adReward: () => void;
  setSetting: (k: "smooth" | "sound" | "livePresence" | "minigames" | "haptics" | "bigText" | "music", v: boolean | null) => void;
  setChill: (v: boolean) => void;
  /** Smooth mode switched itself on (slow phone or low frame rate): turn it on and say so once */
  autoSmooth: (why: "phone" | "fps") => void;
  setLook: (l: Partial<Player["look"]>) => void;
  // money
  buy: (productId: string, email: string) => Promise<{ ok: boolean; message?: string; redirect?: string }>;
  grant: (productId: string, ref: string) => void;
  finishPayReturn: (r: { status: string; txRef: string; transactionId: string | null }) => Promise<void>;
  retryPending: () => Promise<void>;
  onOpen: () => void;
  logError: (msg: string) => void;
}

export type MiniKind = "take" | "fader" | "release" | "contract";
export interface Mini {
  id: number;
  kind: MiniKind;
  /** the action to do after the mini-game, or the act to sign */
  actionId?: string;
  artistId?: string;
}
/** Which actions have a mini-game. */
export const MINI_FOR: Record<string, MiniKind> = { record: "take", pro_session: "take", mix: "fader", pro_mix: "fader", release: "release" };

let uid = 1;
const toastQueue: Omit<Toast, "id">[] = [];
const now = () => Date.now();
const isVip = (m: Meta) => m.vipUntil > now();
export const vipOn = (m: Meta) => isVip(m);

/** Fill fields that older saves don't have. */
export function migratePlayer(p: Player): Player {
  const q = { ...p } as Player;
  q.look ??= { ...DEFAULT_LOOK };
  q.shows ??= [];
  q.uses ??= {};
  q.routines ??= [];
  q.chill ??= false;
  q.calDay ??= START_DAY + (q.week - 1) * DAYS_PER_TURN;
  q.stats = { ...q.stats, shows: q.stats.shows ?? 0, sellouts: q.stats.sellouts ?? 0, videos: q.stats.videos ?? 0 };
  // version 3: report-card story (older games start with an empty story)
  q.story ??= [];
  // version 4: Street mode car (older games don't own one)
  q.car ??= false;
  q.v = SAVE_VERSION;
  return q;
}

export const useGame = create<State>()(
  persist(
    (set, get) => {
      /** Clone → change → commit. Gold moves to meta; achievements are granted. */
      const mutate = (fn: (p: Player) => void) => {
        const cur = get().player;
        if (!cur) return;
        const p = clone(cur);
        fn(p);
        const meta = { ...get().meta };
        if (p.gold) {
          meta.gold += p.gold;
          p.gold = 0;
        }
        // achievements: granted the moment they're done
        const newly = ACHIEVEMENTS.filter((a) => !meta.ach.includes(a.id) && a.done(p));
        if (newly.length) {
          meta.ach = [...meta.ach, ...newly.map((a) => a.id)];
          meta.gold += newly.reduce((t, a) => t + a.gold, 0);
          meta.pass = addXp(meta, XP.achievement * newly.length);
          for (const a of newly.slice(0, 2)) get().toast({ icon: a.icon, title: `Achievement: ${a.name}`, text: `+${a.gold} 🪙`, tone: "good" });
          analytics("achievement", { id: newly[0].id });
        }
        set({ player: p, meta });
      };

      const showChips = (d: Deltas) => {
        const chips = deltaChips(d);
        if (!chips.length) return chips;
        const floats = chips.map((c) => ({ id: uid++, text: c.text, tone: c.tone }));
        const flash: Record<string, number> = { ...get().flash };
        for (const k of Object.keys(d)) flash[k] = now();
        set((s) => ({ floats: [...s.floats, ...floats].slice(-6), flash }));
        setTimeout(() => set((s) => ({ floats: s.floats.filter((f) => !floats.some((x) => x.id === f.id)) })), 2200);
        return chips;
      };

      const addXp = (m: Meta, xp: number) => {
        const season = currentSeason(new Date());
        const pass = m.pass.id === season.id ? m.pass : { id: season.id, premium: false, xp: 0, free: [], prem: [] };
        return { ...pass, xp: pass.xp + xp };
      };

      /** quests, season points and pass XP for something the player did (routines don't count). */
      const progress = (key: string, pts: number) => {
        const m = { ...get().meta };
        const day = lagosDay(new Date());
        const qs = m.quests.day === day ? { ...m.quests, prog: { ...m.quests.prog } } : { day, prog: {}, claimed: [] };
        for (const q of questsFor(day)) if (q.on.includes(key)) qs.prog[q.id] = Math.min(q.need, (qs.prog[q.id] ?? 0) + 1);
        m.quests = qs;
        const week = seasonWeek(new Date());
        const s = m.season.week === week ? m.season : { week, pts: 0 };
        m.season = { week, pts: Math.min(SEASON_WEEK_CAP, s.pts + pts) };
        m.pass = addXp(m, key === "endweek" ? XP.week : XP.action);
        set({ meta: m });
      };

      const offer = (id: string) => {
        const m = get().meta;
        const def = OFFERS.find((o) => o.id === id);
        if (!def || m.offersSeen.includes(id) || m.bought.includes(def.productId)) return;
        set({ meta: { ...m, offersSeen: [...m.offersSeen, id], offers: { ...m.offers, [id]: now() + def.hours * 3_600_000 } } });
      };

      return {
        player: null,
        meta: freshMeta(),
        tab: "home",
        seg: {},
        place: null,
        here: "base",
        sheet: null,
        tour: null,
        toasts: [],
        floats: [],
        flash: {},
        vignette: null,
        mini: null,
        street: false,
        busy: false,
        hydrated: false,

        setTab: (t) => set({ tab: t, place: null }),
        setSeg: (key, v) => set((s) => ({ seg: { ...s.seg, [key]: v } })),
        openPlace: (pl) => set((s) => ({ place: pl, here: pl ?? s.here, vignette: null })),
        openSheet: (s) => set({ sheet: s }),
        closeVignette: () => set({ vignette: null }),
        toast: (t) => {
          // one message at a time so the screen underneath stays readable; the rest wait their turn (max 3 waiting).
          // During the tutorial only warnings show; the rest wait until it ends.
          if (get().tour !== null && t.tone !== "bad") {
            toastQueue.push(t);
            toastQueue.splice(0, Math.max(0, toastQueue.length - 3));
            return;
          }
          if (get().toasts.length) {
            toastQueue.push(t);
            toastQueue.splice(0, Math.max(0, toastQueue.length - 3));
            return;
          }
          const id = uid++;
          set({ toasts: [{ ...t, id }] });
          setTimeout(() => get().dismissToast(id), t.text ? 3400 : 2600);
        },
        dismissToast: (id) => {
          set((s) => ({ toasts: s.toasts.filter((t) => t.id !== id) }));
          // next one in line, after a short breath
          if (!get().toasts.length && toastQueue.length && get().tour === null) setTimeout(() => !get().toasts.length && toastQueue.length && get().toast(toastQueue.shift()!), 250);
        },

        setTour: (n) => set({ tour: n }),
        finishTour: (skipped) => {
          set((s) => ({ tour: null, meta: { ...s.meta, tutorialDone: true } }));
          // messages held back during the tutorial: show the most recent one only
          const held = toastQueue.splice(0).pop();
          if (held) setTimeout(() => get().toast(held), 600);
          analytics("tutorial_done", { skipped });
        },
        replayTour: () => {
          // never start the tutorial over a decision that's waiting
          if (get().player?.pendingEvent) {
            set({ sheet: "event", place: null });
            get().toast({ icon: "❗", title: "Decide this first, then replay the tutorial", tone: "neutral" });
            return;
          }
          set({ tour: 0, tab: "home", place: null, sheet: null, vignette: null });
        },
        levelCard: 1,
        openLevelCard: (level) => {
          const p = get().player;
          if (!p) return;
          const lv = Math.max(1, Math.min(3, level ?? p.level));
          set((s) => ({ sheet: "level", levelCard: lv, meta: { ...s.meta, levelSeen: Math.max(s.meta.levelSeen, p.level) } }));
        },
        afterRecap: () => {
          const p = get().player;
          if (!p) return set({ sheet: null });
          if (p.pendingEvent) return set({ sheet: "event" });
          if (p.level > get().meta.levelSeen && p.level < 4 && !p.ended) return get().openLevelCard(p.level);
          set({ sheet: null });
        },

        newGame: (o) => {
          const m = { ...get().meta };
          if (!m.installId) m.installId = crypto.randomUUID();
          m.camp = o.camp;
          const seed = `${m.installId.slice(0, 8)}-${now().toString(36)}`;
          const p = createPlayer({ ...o, seed });
          set({ player: p, meta: m, tab: "home", place: null, sheet: null, vignette: null, tour: m.tutorialDone ? null : 0 });
          analytics("life_start", { profile: o.profile, camp: o.camp, chill: !!o.chill });
        },

        quitGame: () => set({ player: null, sheet: null, place: null, vignette: null, mini: null, street: false, tour: null, tab: "home" }),

        startAction: (id) => {
          const p = get().player;
          const a = actionById(id);
          if (!p || !a) return;
          const kind = MINI_FOR[id];
          // straight through: no mini-game for this action, mini-games off, the tutorial, or the action is locked (act explains why)
          if (!kind || !get().meta.minigames || get().tour !== null || actionLock(p, a)) {
            get().act(id);
            return;
          }
          set({ mini: { id: uid++, kind, actionId: id } });
        },
        startSign: (id) => {
          const p = get().player;
          const c = p?.candidates.find((x) => x.id === id);
          if (!p || !c) return;
          if (!get().meta.minigames || get().tour !== null || signLock(p, c)) {
            get().sign(id);
            return;
          }
          set({ mini: { id: uid++, kind: "contract", artistId: id } });
        },
        openStreet: (on) => {
          set({ street: on, place: on ? null : get().place, vignette: null });
          if (on) analytics("street_open", {});
        },
        streetAct: (fn, quiet = false) => {
          let res: ActionResult = { ok: false, text: "", tone: "bad", deltas: {} };
          mutate((p) => (res = fn(p)));
          if (res.ok) {
            showChips(res.deltas);
            if (!quiet) get().toast({ icon: res.tone === "bad" ? "😬" : res.tone === "good" ? "✅" : "🛵", title: res.text, tone: res.tone === "good" ? "good" : res.tone === "bad" ? "bad" : "neutral" });
            if ((res.deltas.cash ?? 0) > 0) sfx.coin();
          } else get().toast({ icon: "🚫", title: res.text, tone: "bad" });
          return res;
        },
        saveStreet: (st) => set((s) => ({ meta: { ...s.meta, street: st } })),
        finishMini: (skill, harsh = false) => {
          const m = get().mini;
          set({ mini: null });
          if (!m) return;
          if (m.kind === "contract" && m.artistId) get().sign(m.artistId, { skill, harsh });
          else if (m.actionId) get().act(m.actionId, false, skill);
        },

        act: (id, quick = false, skill = 0.5) => {
          let res: ActionResult = { ok: false, text: "", tone: "bad", deltas: {} };
          let extra: string | undefined;
          mutate((p) => {
            res = doAction(p, id, 1, skill);
            if (!res.ok) return;
            // today's shared event gives a small bonus on matching actions
            const ev = dailyEvent(new Date());
            if (eventMatches(ev, id)) {
              const b = applyDeltas(p, ev.bonus);
              for (const [k, v] of Object.entries(b) as [keyof Deltas, number][]) res.deltas[k] = (res.deltas[k] ?? 0) + v;
              extra = `${ev.emoji} ${ev.label}`;
            }
          });
          if (!res.ok) {
            get().toast({ icon: "🚫", title: res.text, tone: "bad" });
            return res;
          }
          const chips = showChips(res.deltas);
          progress(id, id === "release" ? SEASON_PTS.release : SEASON_PTS.action);
          const a = actionById(id)!;
          if (res.toast) get().toast(res.toast);
          if (id === "release") {
            sfx.drop();
            haptic.big();
            analytics("release", { week: get().player?.week });
          } else {
            sfx.tap();
            haptic.tap();
          }
          const p = get().player!;
          const skip = quick && canQuick({ uses: p.uses ?? {}, routines: p.routines ?? [] }, id, ROUTINES);
          // the result shows inside the action's card in the place sheet; Quick do skips the scene and just toasts
          set({ vignette: skip ? null : { id: uid++, actionId: id, place: a.place, text: res.text, tone: res.tone, chips, extra } });
          if (skip) get().toast({ icon: a.icon, title: res.text, tone: res.tone });
          return res;
        },

        sign: (id, deal) => {
          let res: ActionResult = { ok: false, text: "", tone: "bad", deltas: {} };
          mutate((p) => (res = signArtist(p, id, deal)));
          if (res.ok) {
            showChips(res.deltas);
            progress("sign", SEASON_PTS.action);
            if (res.toast) get().toast(res.toast);
            sfx.good();
            analytics("signed");
          } else get().toast({ icon: "🚫", title: res.text, tone: "bad" });
          return res;
        },

        drop: (id) => {
          let res: ActionResult = { ok: false, text: "", tone: "bad", deltas: {} };
          mutate((p) => (res = dropArtist(p, id)));
          showChips(res.deltas);
          get().toast({ icon: "👋🏾", title: res.text, tone: res.ok ? "neutral" : "bad" });
          return res;
        },

        pay: (id) => {
          let res: ActionResult = { ok: false, text: "", tone: "bad", deltas: {} };
          mutate((p) => (res = payObligation(p, id)));
          if (res.ok) {
            showChips(res.deltas);
            progress("pay", SEASON_PTS.action);
            sfx.coin();
            if (res.toast) get().toast(res.toast);
          } else get().toast({ icon: "🚫", title: res.text, tone: "bad" });
          return res;
        },

        choose: (i) => {
          let res: ActionResult = { ok: false, text: "", tone: "bad", deltas: {} };
          mutate((p) => (res = resolveEvent(p, i)));
          if (!res.ok) return;
          showChips(res.deltas);
          set((s) => ({ sheet: null, meta: { ...s.meta, pass: addXp(s.meta, XP.event) } }));
          get().afterRecap();
          get().toast({ icon: res.icon ?? "✅", title: res.text, tone: res.tone });
        },

        endTurn: (force = false) => {
          const before = get().player;
          if (!before || before.ended) return;
          const touring = get().tour !== null;
          // ask once if the player would waste a week (nothing done, lots of energy left); never in the tutorial
          const did = Object.values(before.used).reduce((t, n) => t + n, 0);
          // (not when the yellow board itself says to end the week)
          if (!force && !touring && did === 0 && before.energy >= 60 && get().meta.askedWeek !== before.week && currentGoal(before).open !== "endweek") {
            set((s) => ({ sheet: "endcheck", place: null, meta: { ...s.meta, askedWeek: before.week } }));
            return;
          }
          let lvlUp = false;
          let firstNo1 = false;
          let sold = 0;
          let charted = false;
          mutate((p) => {
            const lv = p.level;
            const no1 = p.stats.no1;
            const shows = p.stats.shows;
            const charted0 = p.stats.charted;
            // random events wait until the tutorial is over
            endWeek(p, { events: get().meta.tutorialDone && !touring });
            lvlUp = p.level > lv;
            firstNo1 = no1 === 0 && p.stats.no1 > 0;
            sold = (p.stats.shows - shows) * SEASON_PTS.show + (p.stats.charted - charted0) * SEASON_PTS.chart + (p.stats.no1 - no1) * SEASON_PTS.no1;
            charted = charted0 === 0 && p.stats.charted > 0;
          });
          const p = get().player!;
          progress("endweek", SEASON_PTS.action + sold);
          set({ place: null, vignette: null });
          if (lvlUp) {
            sfx.drop();
            haptic.big();
            offer("level");
            analytics("level", { level: p.level });
          }
          if (firstNo1) offer("no1");
          if (charted) analytics("charted", { week: p.week });
          if (p.cash < 0) offer("sapa");
          if (p.ended) analytics("life_end", { kind: p.ended.kind, week: p.week });
          // no popups while the tutorial is running: the recap waits in the feed
          if (touring) get().toast({ icon: "🌙", title: `Week ${p.week - 1} done`, text: "Your recap is in Phone → Feed.", tone: "neutral" });
          else set({ sheet: "recap" });
        },

        toggleRoutine: (id) => {
          const p = get().player;
          if (!p) return;
          const r = toggleRoutine({ uses: p.uses ?? {}, routines: p.routines ?? [] }, id, ROUTINES, !NO_ROUTINE.includes(id));
          if ("why" in r) return get().toast({ icon: "🔁", title: r.why, tone: "bad" });
          mutate((q) => (q.routines = r.routines));
          const on = r.routines.includes(id);
          get().toast({ icon: "🔁", title: on ? `Routine on: ${actionById(id)?.label}` : "Routine off", text: on ? "It runs by itself at the end of each week for 90% of the reward." : undefined, tone: "neutral" });
        },

        claimDaily: () => {
          const m = { ...get().meta };
          const today = lagosDay(new Date());
          if (m.daily.last === today) return;
          const yesterday = lagosDay(new Date(now() - 86_400_000));
          const streak = m.daily.last === yesterday ? m.daily.streak + 1 : 1;
          let gold = DAILY_REWARDS[(streak - 1) % DAILY_REWARDS.length];
          if (isVip(m)) gold = gold * 2 + 25;
          m.daily = { last: today, streak };
          m.gold += gold;
          m.pass = addXp(m, XP.daily);
          set({ meta: m });
          showChips({ gold });
          get().toast({ icon: "🎁", title: `Day ${streak} reward: +${gold} 🪙`, text: isVip(m) ? "Odogwu Pass doubled it." : "Come back tomorrow for more.", tone: "good" });
          sfx.coin();
        },

        claimQuest: (id) => {
          const m = { ...get().meta };
          const day = lagosDay(new Date());
          const q = questsFor(day).find((x) => x.id === id);
          if (!q || m.quests.day !== day || m.quests.claimed.includes(id) || (m.quests.prog[id] ?? 0) < q.need) return;
          m.quests = { ...m.quests, claimed: [...m.quests.claimed, id] };
          m.gold += q.gold;
          m.pass = addXp(m, XP.quest);
          set({ meta: m });
          showChips({ gold: q.gold });
          sfx.coin();
        },

        claimTier: (tier, premium) => {
          const m = { ...get().meta };
          const season = currentSeason(new Date());
          if (m.pass.id !== season.id) m.pass = addXp(m, 0);
          const pass = { ...m.pass };
          if (tier > SEASON_TIERS || Math.floor(pass.xp / XP_PER_TIER) < tier) return;
          if (premium && !pass.premium) return;
          const list = premium ? pass.prem : pass.free;
          if (list.includes(tier)) return;
          const r = premium ? premiumReward(tier) : freeReward(tier);
          if (premium) pass.prem = [...pass.prem, tier];
          else pass.free = [...pass.free, tier];
          m.pass = pass;
          if (r.kind === "gold") m.gold += r.value as number;
          if (r.kind === "item" && !m.owned.includes(r.value as string)) m.owned = [...m.owned, r.value as string];
          set({ meta: m });
          if (r.kind === "energy") mutate((p) => (p.energy = Math.min(100, p.energy + (r.value as number))));
          get().toast({ icon: "🎟️", title: `Tour Pass: ${r.label}`, tone: "good" });
        },

        buyItem: (id) => {
          const it = itemById(id);
          const m = get().meta;
          if (!it || m.owned.includes(id)) return;
          if (!it.gold) return get().toast({ icon: "🔒", title: "Only from packs, the Tour Pass or awards", tone: "neutral" });
          if (m.gold < it.gold) return get().toast({ icon: "🪙", title: `You need ${it.gold - m.gold} more gold`, tone: "bad" });
          set({ meta: { ...m, gold: m.gold - it.gold, owned: [...m.owned, id] } });
          get().equip(id);
          analytics("gold_item", { id });
        },

        equip: (id) => {
          const it = itemById(id);
          if (!it || !get().meta.owned.includes(id)) return;
          mutate((p) => {
            if (it.slot === "outfit") p.look = { ...p.look, outfit: id, hue: it.hue ?? p.look.hue };
            else if (it.slot === "extra") p.look = { ...p.look, extra: p.look.extra === id ? undefined : id };
            else p.flags[`${it.slot}:${id}`] = p.flags[`${it.slot}:${id}`] ? 0 : 1;
          });
        },

        refillEnergy: () => {
          const m = get().meta;
          const day = lagosDay(new Date());
          if (m.refill === day) return get().toast({ icon: "⚡", title: "One refill a day. Back tomorrow.", tone: "neutral" });
          if (m.gold < REFILL.gold) return get().toast({ icon: "🪙", title: `Needs ${REFILL.gold} gold`, tone: "bad" });
          set({ meta: { ...m, gold: m.gold - REFILL.gold, refill: day } });
          mutate((p) => (p.energy = Math.min(100, p.energy + REFILL.energy)));
          showChips({ energy: REFILL.energy });
        },

        adReward: () => {
          const m = { ...get().meta };
          const day = lagosDay(new Date());
          const ads = m.ads.day === day ? m.ads : { day, n: 0 };
          if (ads.n >= MAX_ADS_PER_DAY) return get().toast({ icon: "📺", title: "That's all the ads for today", tone: "neutral" });
          m.ads = { day, n: ads.n + 1 };
          m.gold += AD_GOLD;
          set({ meta: m });
          showChips({ gold: AD_GOLD });
        },

        autoSmooth: (why) => {
          const m = get().meta;
          if (m.smooth !== null || m.smoothNoticed) return;
          set((s) => ({ meta: { ...s.meta, autoSmooth: why === "fps" ? true : s.meta.autoSmooth, smoothNoticed: true } }));
          get().toast({ icon: "🐢", title: "Smooth mode is on", text: "Fewer moving things so your phone stays fast. Change it in Profile → Settings.", tone: "neutral" });
        },
        setSetting: (k, v) => {
          set((s) => ({ meta: { ...s.meta, [k]: v } }));
          if (k === "sound") setSoundEnabled(!!v);
          if (k === "haptics") setHapticsEnabled(!!v);
        },
        setChill: (v) =>
          mutate((p) => {
            p.chill = v;
            if (v) p.flags.chillEver = 1;
          }),
        setLook: (l) => mutate((p) => (p.look = { ...p.look, ...l })),

        // ───────── payments: the server always checks before anything is granted ─────────
        buy: async (productId, email) => {
          const prod = productById(productId);
          const m = get().meta;
          if (!prod) return { ok: false, message: "Unknown item" };
          if (prod.oncePerAccount && m.bought.includes(productId)) return { ok: false, message: "You already have this." };
          analytics("purchase_click", { productId });
          if (DEMO_PURCHASES) {
            get().grant(productId, `demo-${now()}`);
            return { ok: true, message: "Demo purchase (no real money)." };
          }
          if (!PAY_PROVIDER) return { ok: false, message: "The shop isn't open yet. Try again soon." };
          set({ meta: { ...m, email } });
          if (PAY_PROVIDER === "flutterwave") {
            const r = await startFlutterwave(productId, email, m.installId);
            if (!r.ok) return { ok: false, message: r.message };
            set((s) => ({ meta: { ...s.meta, pending: [...s.meta.pending.filter((x) => now() - x.at < 3 * 86_400_000), { txRef: r.txRef, productId, at: now() }] } }));
            return { ok: true, redirect: r.link };
          }
          const out = await payWithPaystack(prod, email, m.installId);
          if (out.status !== "success") return { ok: false, message: out.status === "cancelled" ? "Payment cancelled." : out.message };
          const v = await verifyPurchase(out.reference, productId, m.installId);
          if (!v.ok) return { ok: false, message: v.message ?? "We couldn't confirm the payment yet." };
          get().grant(productId, out.reference);
          return { ok: true };
        },

        grant: (productId, ref) => {
          const prod = productById(productId);
          const m = { ...get().meta };
          if (!prod || m.purchases.includes(ref)) return;
          m.purchases = [...m.purchases, ref].slice(-200);
          m.bought = m.bought.includes(productId) ? m.bought : [...m.bought, productId];
          m.gold += prod.gold;
          if (prod.vipDays) m.vipUntil = Math.max(now(), m.vipUntil) + prod.vipDays * 86_400_000;
          if (prod.removeAds) m.noAds = true;
          if (prod.items) m.owned = [...new Set([...m.owned, ...prod.items])];
          if (prod.pass) {
            m.pass = addXp(m, 0);
            m.pass = { ...m.pass, premium: true, xp: m.pass.xp + (prod.passTiers ?? 0) * XP_PER_TIER };
          }
          m.pending = m.pending.filter((x) => x.productId !== productId || !ref.startsWith("abk-"));
          set({ meta: m });
          if (prod.cash) mutate((p) => (p.cash += prod.cash!));
          get().toast({ icon: "🎉", title: `${prod.name} unlocked`, text: prod.gold ? `+${prod.gold} 🪙` : undefined, tone: "good" });
          sfx.good();
          analytics("purchase_success", { productId });
        },

        finishPayReturn: async (r) => {
          const pend = get().meta.pending.find((x) => x.txRef === r.txRef);
          if (r.status === "cancelled") return get().toast({ icon: "💳", title: "Payment cancelled", tone: "neutral" });
          const v = await verifyFlutterwave(r.txRef, r.transactionId, get().meta.installId);
          const productId = pend?.productId ?? /^abk-([a-z0-9_]+)-/.exec(r.txRef)?.[1] ?? "";
          if (v.ok) get().grant(productId, r.txRef);
          else get().toast({ icon: "💳", title: v.pending ? "Payment still processing" : "Payment not confirmed", text: v.message, tone: v.pending ? "neutral" : "bad" });
        },

        /** Picks up purchases recorded by the webhook and server rewards (season wins, invites). */
        retryPending: async () => {
          const m = get().meta;
          if (!m.installId) return;
          try {
            const res = await fetch(`/api/entitlements?install=${encodeURIComponent(m.installId)}`);
            const d = (await res.json()) as { purchases?: { reference: string; product_id: string }[]; rewards?: { id: number; gold: number; reason: string }[] };
            for (const pu of d.purchases ?? []) if (!get().meta.purchases.includes(pu.reference) && PRODUCTS.some((x) => x.id === pu.product_id)) get().grant(pu.product_id, pu.reference);
            for (const rw of d.rewards ?? []) {
              if (get().meta.rewards.includes(rw.id)) continue;
              set((s) => ({ meta: { ...s.meta, gold: s.meta.gold + rw.gold, rewards: [...s.meta.rewards, rw.id] } }));
              get().toast({ icon: "🎁", title: `+${rw.gold} 🪙`, text: rw.reason, tone: "good" });
            }
          } catch {
            /* offline: try next time */
          }
        },

        onOpen: () => {
          const m = { ...get().meta };
          if (!m.installId) m.installId = crypto.randomUUID();
          // ?ref=CODE from an invite link (kept until the first week is played)
          try {
            const q = new URLSearchParams(window.location.search);
            const ref = q.get("ref");
            if (ref && !m.ref && /^[\w-]{4,64}$/.test(ref)) m.ref = ref;
          } catch {
            /* ignore */
          }
          const away = m.lastSeen && now() - m.lastSeen > 3 * 86_400_000;
          m.lastSeen = now();
          set({ meta: m });
          setSoundEnabled(m.sound);
          setHapticsEnabled(m.haptics !== false);
          if (away) offer("comeback");
          analytics("session_start", { tutorial: m.tutorialDone, week: get().player?.week ?? 0 });
          get().retryPending();
        },

        logError: (msg) => set((s) => ({ meta: { ...s.meta, errors: [...s.meta.errors, msg.slice(0, 200)].slice(-5) } })),
      };
    },
    {
      name: "abk-save-v1",
      version: SAVE_VERSION,
      storage: createJSONStorage(() => localStorage),
      partialize: (s) => ({ player: s.player, meta: s.meta }),
      migrate: (persisted, version) => {
        const s = (persisted ?? {}) as { player?: Player | null; meta?: Partial<Meta> };
        if (version < SAVE_VERSION && s.player) s.player = migratePlayer(s.player);
        // meta defaults are filled in by merge below, so it can still tell which fields an old save lacked
        return { player: s.player ?? null, meta: s.meta ?? {} } as unknown as State;
      },
      merge: (persisted, current) => {
        const s = (persisted ?? {}) as { player?: Player | null; meta?: Partial<Meta> };
        const meta = { ...freshMeta(), ...(s.meta ?? {}) };
        // older saves: don't greet a player with welcome cards for levels they reached before the cards existed
        if (s.meta && s.meta.levelSeen === undefined) meta.levelSeen = s.player?.level ?? 0;
        return { ...current, player: s.player ? migratePlayer(s.player) : null, meta };
      },
      // localStorage loads synchronously, before `useGame` exists, so flag "ready" on the next tick
      onRehydrateStorage: () => () => {
        setTimeout(() => useGame.setState({ hydrated: true }), 0);
      },
    },
  ),
);

/** Score for the leaderboard (Chill runs don't go on it, kit rule). */
export const runScore = (p: Player) => score(p);
