/**
 * Street mode rules (v0.6): the GTA-style layer on top of the label game. Pure and seeded like engine.ts:
 * the 3D street only decides where you walk; every money, energy or story change happens here, so the
 * balance bot and life sim can test it, and nothing in the 3D code can hand out money.
 *
 *  - Getting around: okada rides, danfo stops (quick travel), your own car (in-game naira only, never gold)
 *  - Side jobs: courier rush jobs (timed, capped 3 a week), "rush the master" to Lagoon FM for a fresh single
 *  - Roadside snacks for energy (capped), a busker to scout once a week (a new way to find artists)
 *  - Paparazzi stars instead of police stars: high hype or payola heat brings bloggers with cameras
 */
import { candidatesFor } from "./artists";
import { PLACES } from "./data";
import { rng } from "./rng";
import { latestRelease } from "./select";
import { remember } from "./story";
import type { ActionResult, PlaceId, Player, Tone } from "./types";
import { applyDeltas, naira } from "./util";

export const STREET = {
  okada: 500,
  danfo: 200,
  snack: 800,
  snackEnergy: 10,
  snackPerWeek: 3,
  car: 1_500_000,
  carLevel: 1, // Studio label or higher
  courierPerWeek: 3,
  courierPay: 6_000,
  courierPayPerLevel: 2_500,
  courierEnergy: 8,
  masterPromo: 15,
  masterWeeks: 3, // a single released in the last 3 weeks
};

const done = (text: string, tone: Tone, p: Player, d: Parameters<typeof applyDeltas>[1]): ActionResult => ({ ok: true, text, tone, deltas: applyDeltas(p, d) });
const no = (text: string): ActionResult => ({ ok: false, text, tone: "bad", deltas: {} });
const used = (p: Player, k: string) => p.used[k] ?? 0;
const bump = (p: Player, k: string) => (p.used[k] = used(p, k) + 1);

// ───────── Getting around ─────────

export type Ride = "okada" | "danfo";

export function payRide(p: Player, ride: Ride): ActionResult {
  const fare = STREET[ride];
  if (p.cash < fare) return no(`You need ${naira(fare)} for the ${ride}.`);
  return done(ride === "okada" ? "Okada! Hold tight." : "Danfo! “Wole, wole!”", "neutral", p, { cash: -fare });
}

export const carLock = (p: Player): string | null =>
  p.car ? "You already own a car." : p.level < STREET.carLevel ? "Car lot sells to Studio labels and up." : p.cash < STREET.car ? `You need ${naira(STREET.car)}.` : null;

export function buyCar(p: Player): ActionResult {
  const why = carLock(p);
  if (why) return no(why);
  p.car = true;
  remember(p, "🚗", "Bought your own car. No more okada in the rain.", "good");
  return done("The car is yours. Park it anywhere on the street.", "good", p, { cash: -STREET.car, rep: 2, hype: 2 });
}

// ───────── Roadside snacks ─────────

export const snackLock = (p: Player): string | null =>
  used(p, "street:snack") >= STREET.snackPerWeek ? "The seller is out of puff-puff this week." : p.cash < STREET.snack ? `You need ${naira(STREET.snack)}.` : p.energy >= 100 ? "You're full of energy." : null;

export function buySnack(p: Player): ActionResult {
  const why = snackLock(p);
  if (why) return no(why);
  bump(p, "street:snack");
  return done("Puff-puff and cold zobo. Energy back.", "good", p, { cash: -STREET.snack, energy: STREET.snackEnergy });
}

// ───────── Side jobs (timed runs) ─────────

export type Job = { kind: "courier" | "master"; to: PlaceId; title: string; songId?: string };

/** A courier rush job from the board, or null when you've done this week's three. */
export function courierOffer(p: Player): Job | null {
  if (used(p, "street:courier") >= STREET.courierPerWeek || p.energy < STREET.courierEnergy) return null;
  const r = rng(p.seed, "courier", p.week, used(p, "street:courier"));
  const open = PLACES.filter((x) => x.minLevel <= p.level && x.id !== "base");
  const to = r.pick(open).id;
  return { kind: "courier", to, title: r.pick(["a hard drive of stems", "a signed contract", "a box of merch", "a beat CD for a client", "a camera lens"]) };
}

export const courierPay = (p: Player) => STREET.courierPay + STREET.courierPayPerLevel * p.level;

/** Rush the master of a fresh single to Lagoon FM for a first-week push (once per song). */
export function masterOffer(p: Player): Job | null {
  const s = latestRelease(p);
  if (!s || !s.releaseWeek || p.week - s.releaseWeek > STREET.masterWeeks || p.flags[`master:${s.id}`]) return null;
  return { kind: "master", to: "radio", title: `the master of "${s.title}"`, songId: s.id };
}

export function finishJob(p: Player, job: Job, onTime: boolean): ActionResult {
  if (job.kind === "courier") {
    if (used(p, "street:courier") >= STREET.courierPerWeek) return no("No more jobs this week.");
    bump(p, "street:courier");
    if (!onTime) return done("Too late. The client found another rider.", "bad", p, { energy: -STREET.courierEnergy });
    return done(`Delivered ${job.title} on time.`, "good", p, { cash: courierPay(p), energy: -STREET.courierEnergy, cred: 1 });
  }
  const s = p.songs.find((x) => x.id === job.songId);
  if (!s || p.flags[`master:${s.id}`]) return no("That song has had its push.");
  p.flags[`master:${s.id}`] = 1;
  if (!onTime) return done("Lagoon FM's slot passed. Next time.", "bad", p, { energy: -5 });
  s.promo = Math.min(200, s.promo + STREET.masterPromo);
  return done(`Lagoon FM is spinning "${s.title}" tonight.`, "good", p, { energy: -5, hype: 2 });
}

// ───────── The busker ─────────

/** Is a busker singing on the street this week, and on which corner (0-3)? */
export function busker(p: Player): { spot: number } | null {
  if (p.flags[`busk:${p.week}`] || p.artists.length >= 6) return null;
  const r = rng(p.seed, "busker", p.week);
  return r.chance(0.7) ? { spot: r.int(0, 3) } : null;
}

export function scoutBusker(p: Player): ActionResult & { artistId?: string } {
  if (!busker(p)) return no("The corner is quiet now.");
  p.flags[`busk:${p.week}`] = 1;
  const r = rng(p.seed, "busker-pick", p.week);
  const a = candidatesFor(p, p.week + 500)[r.int(0, 2)];
  a.id = `street_${p.week}`;
  a.bio = `Found singing on the street. ${a.bio}`;
  a.loyalty = Math.min(90, a.loyalty + 8); // you found them first
  p.candidates = [...p.candidates.filter((c) => c.id !== a.id), a];
  remember(p, "🎸", `Found ${a.name} singing on a street corner.`, "good");
  return { ...done(`${a.name} can really sing. They'd sign with you.`, "good", p, { ear: 1 }), artistId: a.id };
}

// ───────── Paparazzi stars ─────────

/** 0-5 stars: high hype or payola heat brings bloggers with cameras. None after you've dealt with them this week. */
export function papStars(p: Player): number {
  if (p.flags.papWeek === p.week) return 0;
  const s = Math.floor(Math.max(0, p.hype - 45) / 12) + Math.floor((p.heat ?? 0) / 25);
  return Math.max(0, Math.min(5, s));
}

export function papCaught(p: Player, talk: boolean): ActionResult {
  const stars = papStars(p);
  p.flags.papWeek = p.week;
  if (!talk) return done("“No comment.” They posted it anyway.", "neutral", p, { rep: -1, hype: 1 });
  const r = rng(p.seed, "pap", p.week);
  if ((p.heat ?? 0) >= 40 && r.chance(0.5)) {
    remember(p, "📸", "A street interview turned into payola questions.", "bad");
    return done("They asked about paying DJs. Awkward.", "bad", p, { rep: -4, hype: 3 });
  }
  return done("Quick interview, big clip. The fans loved it.", "good", p, { hype: 2 + stars, rep: 1 });
}

export function papEscaped(p: Player): ActionResult {
  p.flags.papWeek = p.week;
  return done("You lost the bloggers. Street smart.", "good", p, { cred: 1 });
}
