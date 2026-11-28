"use client";

/**
 * Report card: a grade from A to F, what your choices caused, and a "copy my result to share" button.
 * Shown at the end of a game and, as "so far", on the Profile tab. The grade compares your score with a
 * careful player's at the same week (lib/game/story.ts), so it is fair at any point.
 */
import { useState } from "react";
import { LEVELS } from "@/lib/game/data";
import { netWorth, score } from "@/lib/game/engine";
import { GRADE_WORDS, gradeFor, type Grade } from "@/lib/game/story";
import { naira } from "@/lib/game/util";
import type { Player } from "@/lib/game/types";
import { Fold } from "./ui";

const GRADE_COLOR: Record<Grade, string> = { A: "text-lagoon", B: "text-lagoon", C: "text-danfo", D: "text-danfo", E: "text-okada", F: "text-okada" };

export function reportOf(p: Player) {
  const final = !!p.ended;
  const week = final ? p.ended!.week : p.week;
  const pts = final ? p.ended!.score : score(p);
  const grade = gradeFor(pts, week, p.ended?.kind === "win");
  return { final, week, pts, grade };
}

/** The text that goes on the clipboard: game facts only, no personal data. */
export function shareText(p: Player, origin: string) {
  const { final, week, grade } = reportOf(p);
  const best = (p.story ?? []).filter((s) => s.tone === "good").at(-1);
  return [
    `🎵 Afrobeats King: ${p.label}`,
    `Grade ${grade} (${GRADE_WORDS[grade]}) · ${LEVELS[p.level].name} label · ${final ? "final, " : ""}week ${week}`,
    `👑 ${p.stats.no1} No. 1${p.stats.no1 === 1 ? "" : "s"} · 🔟 ${p.stats.top10} Top 10${p.stats.top10 === 1 ? "" : "s"} · 💼 ${naira(netWorth(p))}`,
    best ? `Best moment: ${best.text}` : "",
    `Can you beat it? ${origin}`,
  ]
    .filter(Boolean)
    .join("\n");
}

export default function ReportCard({ p }: { p: Player }) {
  const { final, week, pts, grade } = reportOf(p);
  const [copied, setCopied] = useState<"yes" | "no" | null>(null);
  const [text, setText] = useState("");
  const story = [...(p.story ?? [])].reverse();
  const copy = async () => {
    const t = shareText(p, window.location.origin);
    setText(t);
    try {
      await navigator.clipboard.writeText(t);
      setCopied("yes");
    } catch {
      setCopied("no"); // show the text so it can be copied by hand
    }
  };
  return (
    <div className="grid gap-3" data-report-card>
      <div className="flex items-center gap-3 rounded-2xl bg-night-3 px-3 py-3">
        <div className={`font-display grid h-16 w-16 shrink-0 place-items-center rounded-2xl bg-night text-[40px] font-black ${GRADE_COLOR[grade]}`} aria-label={`Grade ${grade}`}>
          {grade}
        </div>
        <div className="min-w-0 flex-1">
          <div className="text-[15px] font-bold">{GRADE_WORDS[grade]}</div>
          <div className="text-[12.5px] text-lilac">
            {final ? "Final grade" : `Grade so far (week ${week})`} · score {pts.toLocaleString()}
          </div>
          <div className="mt-0.5 text-[12px] text-lilac">Compared with a careful label boss at the same week.</div>
        </div>
      </div>

      <div>
        <div className="mb-1.5 text-[13.5px] font-bold">What your choices caused</div>
        {story.length ? (
          <ul className="grid gap-1.5">
            <Fold
              items={story}
              limit={6}
              more={(n) => `Show ${n} more`}
              render={(s, i) => (
                <li key={`${s.week}-${i}`} className="flex items-start gap-2 rounded-xl bg-night-3 px-3 py-2 text-[13px] leading-snug">
                  <span>{s.icon}</span>
                  <span className={`min-w-0 flex-1 ${s.tone === "bad" ? "text-okada" : ""}`}>{s.text}</span>
                  <span className="shrink-0 text-[11.5px] text-lilac">wk {s.week}</span>
                </li>
              )}
            />
          </ul>
        ) : (
          <p className="text-[13px] text-lilac">Nothing yet. Big moments and choices that come back later will show here.</p>
        )}
      </div>

      <button className="btn btn-danfo w-full" onClick={copy} data-share-result>
        📋 Copy my result to share
      </button>
      {copied === "yes" && <p className="text-center text-[13px] text-lagoon" aria-live="polite">Copied. Paste it in WhatsApp or anywhere.</p>}
      {copied === "no" && (
        <textarea readOnly value={text} className="h-32 w-full rounded-xl bg-night p-2 text-[12.5px]" aria-label="Your result, ready to copy" onFocus={(e) => e.currentTarget.select()} />
      )}
    </div>
  );
}
