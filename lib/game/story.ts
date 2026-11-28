/**
 * "What your choices caused": a short story log for the report card, plus the callbacks that bring
 * an earlier choice back weeks later as a follow-up event. Pure and seeded, like the rest of the rules.
 */
import type { Player, Tone } from "./types";

/** Add a line to the story (kept short: the report card shows the most telling ones). */
export function remember(p: Player, icon: string, text: string, tone: Tone = "neutral") {
  p.story ??= [];
  p.story.push({ week: p.week, icon, text, tone });
  if (p.story.length > 40) p.story.splice(0, p.story.length - 40);
}

/** Bring a choice back as follow-up event `id` in `weeks` weeks. Flags are numbers: due week and the week it was set. */
export function schedule(p: Player, id: string, weeks: number) {
  if (p.flags[`cb:${id}`]) return;
  p.flags[`cb:${id}`] = p.week + weeks;
  p.flags[`cbw:${id}`] = p.week;
}

/** The week the original choice was made (for "back in week 12…" lines). */
export const choiceWeek = (p: Player, id: string) => p.flags[`cbw:${id}`] ?? p.week;

/** Is follow-up `id` waiting and due? */
export const isDue = (p: Player, id: string) => !!p.flags[`cb:${id}`] && p.week >= p.flags[`cb:${id}`];

/** Follow-up done: forget it so it can't fire twice. */
export function clearCallback(p: Player, id: string) {
  delete p.flags[`cb:${id}`];
}

// ───────── Grades ─────────

export type Grade = "A" | "B" | "C" | "D" | "E" | "F";

/**
 * Score a typical careful player has reached by a given week (life simulation, v0.5: the middle of the
 * three backgrounds' careful players). A grade compares your score with that, so it is fair at any point in the game.
 */
export const PACE: [week: number, score: number][] = [
  [1, 100],
  [10, 700],
  [26, 4100],
  [52, 9600],
  [104, 25800],
  [156, 47000],
];

export function paceAt(week: number) {
  for (let i = 1; i < PACE.length; i++) {
    const [w1, s1] = PACE[i - 1];
    const [w2, s2] = PACE[i];
    if (week <= w2) return s1 + ((s2 - s1) * (week - w1)) / (w2 - w1);
  }
  return PACE[PACE.length - 1][1];
}

/** A to F against the typical pace for this week. Winning the game is always an A. */
export function gradeFor(score: number, week: number, won = false): Grade {
  if (won) return "A";
  const pace = Math.max(1, paceAt(week));
  const r = score / pace;
  // a careful player lands around B; a sharp one gets A; only hustling (no music) ends near F
  return r >= 1.4 ? "A" : r >= 0.9 ? "B" : r >= 0.6 ? "C" : r >= 0.35 ? "D" : r >= 0.15 ? "E" : "F";
}

export const GRADE_WORDS: Record<Grade, string> = {
  A: "Industry legend in the making",
  B: "Serious label",
  C: "Holding your own",
  D: "Still finding your sound",
  E: "Sapa is winning",
  F: "Back to the drawing board",
};
