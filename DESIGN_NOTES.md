# Afrobeats King — Design Notes

> **Read this first in every new work session.** It holds the game's rules, how the code is laid out, the decisions made so far, and what's next.
> **Update it at the end of every session:** add new decisions and refresh "Current status" and "What's next".
> Built on the "Naija life-sim kit" from Campus to Camp (`iamtersoougn-dot/campus-to-camp`) and Japa Journey (`iamtersoougn-dot/japa-journey`). Those repos are the reference for **systems and code patterns only**, never for names, places, art or story.

Last updated: 2026-11-30 · Version: **v0.6.4** (music, scene art, 9-step tutorial, artists on the street, show nights in 3D, bigger text)
Repo: `iamtersoougn-dot/Afrobeats-King` (main) · Hosting: Vercel free plan for testing (owner decides when to move to a paid/commercial host)

---

## 1. The game in one paragraph

A Nigerian music-label life-sim played in the browser. You start in Lagos with either a rich kid's home studio or a hungry producer's laptop. Sign artists at the open-mic bar, record and release singles, push them on Lagoon FM and ClipTok, shoot videos, book shows at The Sanctuary, dodge (or use) payola and streaming farms, keep moody artists happy and survive contract wahala. Grow from **Bedroom** to **Continental** label in 3 in-game years (156 weeks). Everything is fictional: no real artists, songs or lyrics. Inspired by Lagos Life; built to beat it on fun, depth, polish and revenue per player, with near-zero server cost.

## 2. Core loop

1. Read the **objective banner** (yellow "danfo board" under the stats). It shows ONE goal and a deadline chip. Tap it to go there.
2. **Home is the Lagos map.** Tap a place: the camera flies there and its sheet opens (scene, bills payable here, actions).
3. Each action costs ⚡ energy (100 a week); studio work and shoots also cost 📅 days (5 a week). After an action a short scene plays with the result line and every change.
4. **End week**: routines run, streams pay, the chart moves, shows happen, bills and deadlines are checked, artist moods move, the calendar advances, one event may fire (never during the tutorial).
5. Meet the next level's requirements to grow the label. Levels unlock artist slots and places.

## 3. Starting profiles

| | Rich kid with a studio | Club DJ with savings (middle) | Hungry producer with a laptop |
| --- | --- | --- | --- |
| Cash | ₦2,500,000 | ₦600,000 | ₦60,000 |
| Studio | Home studio (level 2, free sessions) | None (pro sessions at Surulere Sound) | Laptop (level 0); pro sessions ₦25k at Surulere Sound |
| Ear / Street cred | 15 / 5 | 30 / 45 | 45 / 35 |
| Hype / Rep | 10 / 15 | 10 / 10 | 5 / 5 |
| Twist | ₦120k a week from Daddy until week 8 | DJ gigs pay well from day one | Ear grows 25% faster; week 1's first act is always affordable |

## 4. Stats

**Player:** 💰 Cash, ⚡ Energy (0–100, refills weekly), 🔥 Hype (buzz, fades 10% a week, gains halve above 50 and quarter above 80), ⭐ Rep (respect, slow, gains shrink above 60), 🎧 Ear (skill, diminishing), 🧢 Street cred (DJ pay, street acts' loyalty), 🪙 Gold (kept across labels; looks and small extras only). Hidden 🚩 Heat (payola/farms; exposés).

**Artist:** talent, fans (star), ego, loyalty, mood, genre (Afrobeats, Amapiano, Street-hop, Afro-R&B, Alté, Afro-gospel, Afro-drill), advance (half on signing, rest at the Law office within 3 weeks), royalty share. Fans grow from the best-charting song each week (+1.2 Top 10, +0.7 Top 25, +0.3 charting) and fade 1.5% a week; Top 10 and No. 1 give one-off boosts.

**Song:** 3 sessions (quality approaches a ceiling set by talent, ear and studio), then mix & master, then release on Friday. Artists need **3 weeks between singles**.

**Label levels** (`lib/game/data.ts` LEVELS):

| Level | Slots | Needs |
| --- | --- | --- |
| Bedroom | 1 | — |
| Studio | 2 | 1 artist, a Top 50 song, ₦1m net worth. Unlocks the creator house and The Sanctuary |
| Indie | 4 | 2 artists, a Top 10 song, ₦3m |
| Major | 6 | 3 artists, 2 No. 1s, ₦45m |
| Continental | 8 | 4 artists, 4 No. 1s, ₦150m (the win) |

## 5. Music model (seeded, no server, no loophole)

- Every run has a seed. ~46 rival songs (fictional labels, peaks ₦15k–1.1M streams, log-spread) and the ClipTok trend (a genre + tag for 3–5 weeks) come from the seed, never from other players.
- Weekly streams = `(600 + q²·16) × (0.4 + fans/100) × (1 + hype/250) × trend 1.35 × (1 + √promo/20) × video 1.2 × decay 0.84/week × noise`, capped at 2.5M. One viral roll per song (×2.6), likelier on-trend.
- Label income = streams / 1000 × ₦1,000 × (1 − artist royalty), plus **radio spins** each week for every charting song: (51 − chart place) × ₦500.
- **Living cost**: ₦15k a week (food, transport, data; moved by season prices; +₦10k with a leased studio). The banner and the week recap warn when cash won't cover next week.
- Shows at The Sanctuary: ₦400k deposit, ₦800k balance due by show week (unpaid = cancelled, deposit lost); fill = 8% + fans·0.6% + hype·0.3% (+5% with a Top 10); label keeps 35% of 4,000 × ₦3,000 × season demand. One show at a time, 6 weeks apart.
- Music video (creator house, Studio level): ₦250k, +20% streams for that single.

## 6. Places (fictional venues, `lib/game/data.ts` PLACES)

Your base (beats, record, mix, release, rest) · Surulere Sound (pro sessions, pro mix, lease a room) · Yaba Hub (sell beats, mix for others, plugins) · Open-mic bar (sign acts, DJ, network) · Lagoon FM (radio push, interview, payola) · Mama Put (food, gist about the next trend) · Law office (advances) · Bank (loans) · Creator house (ClipTok challenge, music video; Studio level) · The Sanctuary (shows; Studio level). Landmarks: Third Mainland Bridge (tap for a fact), Lagoon FM mast, two paid billboard slots.

## 7. Obligations (real deadlines, paid at a place)

| Obligation | When | Where | If missed (Chill mode: reminder only) |
| --- | --- | --- | --- |
| Advance balance | 3 weeks after signing | Law office | Loyalty and mood fall; artist walks after 2 weeks |
| Release a single with each artist | 8 weeks after signing, then every 4 | Your base | Mood and loyalty fall, hype −3 |
| Studio rent (if leased) | Every 4 weeks | Surulere Sound | +10% late fee, then locked out |
| Loan repayment | Weekly | Bank | Interest and rep hit |
| Show balance | By show week | The Sanctuary | Show cancelled, deposit lost, rep hit |

Broke for 4 weeks in a row = the label folds (not in Chill mode).

## 8. Objective banner (`lib/game/goals.ts`)

Priority: pending event → overdue bill → bill due this week → out of energy/days → sign first artist → record/mix/release the song in progress → push a fresh single → start the next single (release deadlines) → upcoming show balance → next level's first unmet requirement. **Always doable:** if a bill or signing is unaffordable it sends you to earn first (sell beats → mix for artists → DJ → end the week), and it only suggests paid studio time when that still leaves ₦50k plus bills due in the next 3 weeks. The balance bot fails if the banner ever points at a locked action.

## 9. Wahala (`lib/game/events.ts`)

16 events: grid outage, royalty demand, beef on X, streaming-farm offer (45% chance of being caught: pulled 8 weeks, big rep hit), owambe DJ gig, paid blogger, Third Mainland traffic, rival poaching (buyout), uncleared sample, studio vibes, collapse from exhaustion, and (v0.4) a malt-drink jingle deal, a remix feature request, a leaked song, a dance teacher from Kaduna, a sound-engineering masterclass. Each event has a cooldown and a per-game cap (`max`), counted in `flags["ev:<id>"]`, so none repeats more than ~8 times in a 3-year game. Seasons change their odds; Chill mode makes setbacks rarer and turns off the farm and collapse events. Payola adds heat; high heat can trigger an exposé.

**Choices that come back (v0.5, `lib/game/story.ts`).** 13 follow-up events. A choice schedules one (`flags["cb:<id>"]` = due week, `flags["cbw:<id>"]` = the week you chose) 4–20 weeks later; it fires before any random event (one a week), shows "↩️ An earlier choice comes back", and fades if it can't happen within 20 weeks. Links: fake streams → *someone has the receipts* (60%); reporting the farm → *Tunely playlist*; letting a beef ride → *ClipTok battle*; deleting it → *a veteran noticed*; raising a royalty → *loyalty pays*; refusing → *your artist talks on a podcast*; owambe gig → *Aunty's son's wedding*; thanking the Kaduna dance teacher → *dance festival*; paying for a remix → *a free verse*; settling a sample fairly → *highlife remake*; turning down a brand → *a bigger brand*; a one-sided contract → *a lawyer read the contract*; a fair contract → *word gets around*. Follow-ups never roll at random (`followUp: true`, weight 0).

## 10. Economy guards

- Weekly caps and repeat penalties on every hustle (2nd use −30%, then −60%, −80%); seasons move pay and caps together.
- Hustle pay (`HUSTLE` in data.ts) is small and capped by label level (cap × (1 + level × 0.5)), so making music beats hustling once your songs chart.
- **Never buyable with real money:** streams, chart places, hype, rep, artists, label levels, camp points, leaderboard places, in-game naira. Packs give gold and looks only. Gold can never be cashed out.
- Nothing sells back above cost. Loans capped. Gold never buys streams, hype, chart spots or artists.
- **Balance bot** (`npm run balance`): seeded runs × 2 profiles × grinder/risky/chill/idle. Fails on a stuck run, a missing event id, an event with no possible choice, or a banner pointing at a locked action. Latest (40 runs per row): producer grinder Studio wk ~15, Indie ~28, Major ~84, Continental 15% (by ~wk 153); rich kid Indie ~14, Major ~68, Continental ~wk 133 (easier start, by design); Chill producer Major 60%. No run folds when following the banner. Bots play near-perfectly; real players will be slower.

## 11. Content rules

- All artists, songs, labels, venues and platforms are fictional (Tunely, ClipTok, Lagoon FM, The Sanctuary, Big Wave Records…). Names come from generators checked against a blocklist of real artists (`lib/game/names.ts`). No lyrics. No real likenesses.
- Real artists appear only through a paid booking, always labelled "Sponsored", with a link to their own music; the game never hosts their audio.
- Payola and streaming farms are satire with consequences.
- No ads for gambling, loan apps, alcohol or tobacco (booking route rejects them; terms say so).

## 12. Player experience (Campus to Camp playtest lessons)

- **Guided first week** (`components/game/Tour.tsx`): open-mic bar → sign → base → record → Yaba Hub → sell a beat → End week. Taps the real buttons (`data-tour`), follows them on re-render, skippable, replay from Profile/Settings/Help. No events, recap pop-up, ads or vignettes while it runs.
- One objective banner; **5 tabs** (Home = map, Label = artists/songs/Top 50/bills, Wallet = money/shop, Phone = ClipTok feed/Live/Rewards, Profile); sub-sections are segments. "?" in the header everywhere.
- Every change visible: worded floats, flashing stat pills, a result line and scene after each action; toasts (max 2) sit under the banner, never over the stats or the bottom controls.
- Lists: unfinished on top, done at the bottom (quests, achievements, level requirements, Tour Pass tiers, actions in a place).
- Needs panel (energy, money, buzz, team mood, new music) and a thought bubble with **Fix it**; artists' moods listed.
- **Smooth mode**: automatic on low-end phones (≤3 GB, ≤4 cores, data saver, reduced motion) **or a measured frame rate under 40 fps** in the first seconds on the map, with a one-time notice; switch in Settings. Drops walkers, traffic, boats and idle animation.
- **Map speed**: the city is drawn once (`City` is memoized) and only redraws when what it shows changes; panning moves the camera only. All map animation pauses while a pop-up covers it.
- **Mini-games (v0.5, `components/game/MiniGame.tsx`)** in front of music actions and signings: *Nail the take* (record, pro session: tap in the green zone, 3 takes), *Ride the faders* (mix, pro mix: hold until the ring is in the green band; vocals, drums), *Release checklist* (release: sort 6 cards onto "Do it" or "Skip it"; 2 are traps), *Write the contract* (signing: tick at least 3 of 6 clauses; 2 are one-sided traps and 1 is bad for the label). Each gives a skill score 0–1; 0.5 is exactly the old one-tap result. Effects are small: record ±1 quality per session, mix ±2 quality, release ±6 first-week push, contract ±10 loyalty. A one-sided clause gives the label 5% more royalty but −10 loyalty, and schedules the lawyer follow-up. Every game has **Skip (normal result)**, a close button that cancels, and a Settings switch (`meta.minigames`, on by default). Never in the tutorial, Quick do or routines. Moving parts are drawn from requestAnimationFrame (no React re-render per frame).
- **Report card (v0.5, `components/game/ReportCard.tsx`)** on Profile ("grade so far") and on the ending screen ("final grade"): a grade A–F that compares your score with a careful player's at the same week (`PACE` table in `story.ts`, from the life sim; winning is always A), the story of what your choices caused (`player.story`, newest first, 6 shown, "Show more"), and **Copy my result to share** (label, grade, level, No. 1s, Top 10s, net worth, best moment, the game's address; no personal data). If copying is blocked the text appears in a box to copy by hand.
- **Music (v0.6.4, `lib/beat.ts`)**: a generated loop for each of the 7 genres (kick, clap, shaker, bass, chord stabs on a 16-step grid, swing; amapiano log-drum and drill 808 glides), made on the phone with Web Audio (no files, no data). It plays your song in progress in the studio, the hot genre at the bar, The Sanctuary and on the street, and your latest single elsewhere. Starts after the first tap (browsers need one), stops when the tab is hidden. Settings → Music (on by default); the Sound switch silences everything, music included. Sound is now on by default for new games; older saves keep their choice.
- **Bigger text (v0.6.4)**: Settings → Bigger text makes body text 15% larger (the stats bar and tab bar keep their size so they fit at 360px).
- **Tutorial (v0.6.4)**: 9 steps instead of 14: the welcome step points at the yellow board and names the stats, and the tutorial closes each place for you before the next map step (no more "Close the bar" steps).
- **Scene art (v0.6.4)**: Surulere Sound (wood slats, warm lamp, gold record, monitors, a lit vocal booth with mic and pop filter, REC light) and Lagoon FM (window over Ikeja at night, ON AIR glow, wall clock, boom-arm mic, record shelf) redrawn.
- **Messages (v0.6.3)**: one at a time (the rest wait their turn, at most 3), 2.6 s (3.4 s with a second line), tap to dismiss. During the tutorial only warnings show; the latest held message appears when it ends. In Street mode they sit below the street's top bar, arrow and minimap.
- **Locked actions (v0.6.3)** read as a 🔒 note with a dashed outline ("Record a song first"), not a dim yellow button.
- **Tutorial placement (v0.6.3)**: when the highlighted button is inside an action card, the tutorial card sits above the whole action card (lifting it to mid-screen first if needed), so you can read what the button does.
- **Vibration (v0.6.3)**: a short buzz on actions, a pattern on releases and level-ups, and hit/miss buzzes in the mini-games (phones that support it; iPhones ignore it). Settings → Vibration, on by default (`meta.haptics`).
- **Results stay out of the way**: an action's result (words, changes, a small scene) shows inside that action's card, above its buttons, and stays until the next action. The words show first; the scene follows ~0.1 s later.
- **End week asks once** if you did nothing and still have ⚡ 60+ (never in the tutorial, and not when the yellow board itself says to end the week); a second tap ends it.
- **Welcome card at each new label level** (what's new, the next goal, a first-step button); reopen it from "?".
- Home's top shows one slim line (today's bonus · date), tap to expand. The objective wraps to two lines. Long lists fold ("Show N older songs", Top 10 + your songs with "Show the full Top 50", news, achievements) and Rewards has jump buttons.
- Phone-first: 360–380px, 44px tap targets, no sideways scroll (playtest checks all three). Sound is generated and off by default.
- Crash screen with "Back to the map" and "Report a problem"; the last 5 errors go with reports.

## 12b. Street mode (v0.6, GTA-style 3D)

A **🚶 Street** button on Home (hidden in the tutorial and on phones without 3D) opens a walkable 3D Lagos neighbourhood. The 2D map stays the main way to play; Street mode is a second way to get around, with the same places, money and save. three.js 0.180 (MIT, npm) loads **only when Street mode opens** (its own ~138 KB gzipped chunk).

- **City** (`lib/street/city.ts`, pure, fixed seed): 4×4 road grid, 144 m across; every place has a building and door in the block nearest its 2D-map position; filler houses with painted walls, rusty zinc gable roofs, barred windows, doors, shop signboards (fictional names), show posters, gutters; lamps, electric poles with transformers, palms, umbrella stalls, bins, a plaza with a radio kiosk, rush-jobs board, puff-puff stall, benches, a football and chickens. Box colliders with heights.
- **People** (`components/street/people.ts`): built in code from rounded shapes, bending elbows and knees, walk cycle with body bob, breathing, head turns to watch you, a talking gesture, sitting and riding poses, dancing. Outfits: tee, short sleeves, vest, kaftan, wrapper; cap, headtie, beret; ankara print; a lighter version for crowds. Your boss wears your look (agbada → kaftan, ankara suit → ankara, cap).
- **Controls**: yellow MOVE buttons bottom left (▲▼◀▶, move relative to the camera), LOOK buttons bottom right (↺ ↻ turn, ⤒ ⤓ up/down), drag anywhere to look, one yellow action button when you're near something, 👁 View button (Auto → 1st → 3rd), 🗺️ Map to go back. Keyboard: W A S D / arrows, E action, V view, Z C turn, R F look up/down.
- **Camera**: third person behind you on the street (never through walls: it pulls in and rises over your shoulder), **first person inside buildings automatically**, chase camera on an okada or in your car. Big moments: the camera turns to the vocal booth when a recording take starts, and to the stage at the bar, The Sanctuary, Lagoon FM and the Creator house.
- **Doors**: walk to any place's door and tap Enter: a first-person room for that place (studio with desk, screens and glass booth; bar and Sanctuary with stage, lights and crowd; Lagoon FM with ON AIR; Mama Put with pots and benches; Yaba Hub laptops; law and bank counters; Creator house ring light and dancers) and that place's normal menu opens. 📋 reopens the menu, 🚪 Leave goes back out. Locked places show 🔒.
- **Finding your way**: a yellow light beam on the target door, an arrow with name and distance at the top, a minimap (roads, places, you, target, bloggers, the busker). Target = your rush job, else the yellow board's place.
- **Getting around** (`lib/game/street.ts`): okada ₦500 a ride (×2.4 walking speed, chase cam, Get off anywhere), danfo ₦200 quick travel between 5 stops (Ojuelegba, Yaba, Surulere, Ikeja Along, VI), your own car from the Tokunbo lot (₦1.5m in-game naira, Studio label and up, **never gold**; ×3.2 speed; stays parked where you leave it). Danfos drive loops; one that reaches you honks and pushes you aside.
- **Side jobs**: rush-jobs board in the plaza. Courier runs (deliver to a place before the clock runs out: distance ÷ 5 m/s + 14 s; pays ₦6,000 + ₦2,500 × label level on time, ⚡ −8; 3 a week). "Rush the master to Lagoon FM" once per fresh single (released in the last 3 weeks): +15 first-week push on time. Jobs need ⚡ 30+, so they only use energy left over after music. Two conditions (v0.6.1):
  - **Sapa lifeline**: when cash is below two weeks of living costs, courier runs pay +50% and there's one extra job that week (the board shows "🫙 Sapa bonus").
  - **Welcome back** (v0.6.2): after 2+ quiet weeks in a row (nothing done but street jobs; counted in `flags.idle` at each week end), that week's board has 2 extra jobs and courier runs pay +50% (a banner at the top of the board says so).
  - **Last-chance gig** (v0.6.2): when you ended a week broke (not in Chill mode) and haven't been rescued in 26 weeks, a gig appears: on the street board as a timed run to Yaba Hub (60% pay if late), and as a 🆘 action at Yaba Hub for map players (hidden the rest of the time). It pays enough to clear the debt and cover two weeks of living (₦30k minimum, ₦200k × (1 + level) maximum). The yellow board and the broke warning point to it.
  - **Label errands** (Studio label and up): one of the week's jobs is an errand that helps your music instead of paying cash, at ⚡ −4: stems to a producer (+2 quality on the song you're recording), promo CDs to Lagoon FM (+10 push on a single from the last 4 weeks), or your least loyal artist's papers to the law office (+5 loyalty). Shown as "🎵 Label errand".
- **Busker**: most weeks (70%) someone sings on one of four corners. Listen: they join your Open-mic list with +8 loyalty (you found them first), and you can sign them on the spot (contract mini-game).
- **Roadside snacks**: puff-puff & zobo ₦800, ⚡ +10, 3 a week. **Radio kiosk**: stand near it for a news ticker (No. 1 song, the hot genre, your song's place).
- **Paparazzi stars** (instead of police stars): 1 per 12 hype above 45 plus 1 per 25 payola heat, up to 5. Bloggers with cameras follow you. If they reach you: give a quick interview (+hype, but with heat 40+ there's a 50% chance they ask about payola: −4 rep) or "No comment" (−1 rep). Lose them (all 38 m away for 5 s) or duck into a building: +1 cred. Either way they're gone for the week.
- **Atmosphere**: sky colour, sun and fog follow the Lagos clock (morning, day, dusk, night with stars, glowing lamps, lit windows, a warm street light around you at night), clouds, dust at your feet, smoke from the cooking pot, a waving green-white-green flag on Lagoon FM.
- **Speed**: static city merged into a few dozen draw calls; walkers and traffic fewer on low quality; drawn at 4 frames a second under a pop-up; Smooth mode or a cheap phone starts on light graphics; if the first seconds run under 32 fps it drops shadows and extra lights by itself with a short notice; phones without 3D never see the button.
- **Your artists (v0.6.4)**: every signed artist hangs around a place (base, studio, bar, Yaba Hub, Lagoon FM, Mama Put), strolling a little, with a ⭐ name tag. Walk up and "Talk to …": +5 mood, once per artist per week, and a line from them. Doors always win over a nearby artist for the action button.
- **Show nights in 3D (v0.6.4)**: when a show is booked this week, The Sanctuary's door says "🎤 <artist> live: go in" and inside your artist is on stage under sweeping coloured lights, a "LIVE TONIGHT" banner and a dancing crowd on both sides.
- **Saves**: save version 4 adds `player.car`; where you stood, your View choice and where your car is parked live in `meta.street`. Old saves load with no car.

## 13. Coming back and playing together

- **Live map**: other bosses appear at the place they're at (first name, label, look); tap to wave. Notice board with set phrases only. Heartbeat ~45 s while active, half speed after 2 idle minutes, none after 5 or in a hidden tab; only changes are fetched; server can slow everyone (`LIVE_INTERVAL_SEC`) or switch it off (`LIVE_OFF=1`).
- **Genre camps** (weekly season): pick a camp at the start; every action +1, release +5, chart entry +5, show +15, No. 1 +30; cap 600 a week; the server accepts at most +80 per heartbeat; everyone in the winning camp gets 60 🪙 once. Routines earn no points.
- **Today in Lagos**: one shared daily event (same for everyone that day) with a bonus on matching actions.
- **Invite codes** (NAME-XXXX): inviter gets 100 🪙 and the friend 50 🪙 once the friend has played 4 weeks.
- Daily reward (7-day cycle, VIP doubles +25), 3 daily quests, 16 achievements, monthly **Tour Pass** (30 tiers, free + premium tracks), leaderboard (best score per phone, server rejects impossible scores; Chill labels skip it).
- Shared kit (`lib/kit/`, copied unchanged): seasonal calendar (Detty December, Long January, harmattan, rainy season, festival and awards seasons, festivals), **Chill mode** (no game-over or late fees, fewer setbacks, money as words), **routines** (Quick do after 5 uses, routine after 10, max 3, 90% reward).

## 14. Money

- **Flutterwave first** (`NEXT_PUBLIC_PAYMENTS_PROVIDER=flutterwave`), Paystack as backup. Flutterwave: `/api/flutterwave/init` (price from the server's product list, reference `abk-<item>-<time>-<rand>`) → player pays on Flutterwave's page → back to `/?pay=flw` → `/api/flutterwave/verify` asks Flutterwave and checks paid, naira, amount ≥ price, the item from our reference, **the same phone started it**, and **a reference unlocks only once**. Signed webhook (`verif-hash`/HMAC, then re-checked with the API) records purchases so **Restore purchases** delivers them. Paystack verify does the same checks; its webhook checks the HMAC SHA-512 signature. The browser never grants anything alone. Free test purchases only without a payment provider outside production (or `NEXT_PUBLIC_DEMO_PURCHASES=true` on a preview).
- Products (`lib/products.ts`): gold packs ₦500–₦10,000, Bedroom starter pack, Odogwu Pass (VIP 30 days), Tour Pass (+10 tiers option), remove ads, time-limited offer cards (sapa relief, first No. 1, level up, welcome back), never pop-ups. Gold buys looks (outfits, extras, studio looks, rides parked at your base) and one +40 energy refill a day.
- Rewarded ads (Google H5 games ads) with a house/sponsored-song fallback, 10 a day, never in the tutorial; VIP/remove-ads players load no ad script.
- **Advertisers and artists**: `/advertise` self-serve booking (sponsored song ₦5k, Lagoon FM spot ₦7.5k, Third Mainland billboard ₦15k, Sanctuary banner ₦25k, virtual concert ₦50k per week; 1/2/4 weeks), live preview, pay online with Flutterwave, private weekly report link (`/advertise/report`, signed with `AD_REPORT_SECRET`) counting views and taps. Live placements are set with `NEXT_PUBLIC_SPONSORS_JSON` (ids `b<booking>`).

## 15. Code map

| Area | Files |
| --- | --- |
| Rules (pure, no React) | `lib/game/engine.ts` (create, actions, signing, obligations, shows, endWeek, levels, endings), `story.ts` (story log, follow-up scheduling, grades), `street.ts` (Street mode rules: rides, car, snacks, rush jobs, busker, paparazzi), `lib/street/city.ts` (Street mode layout and collisions), `select.ts`, `music.ts`, `artists.ts`, `events.ts`, `goals.ts`, `meta.ts` (quests, achievements, needs, task sorting), `names.ts`, `data.ts`, `kit.config.ts`, `rng.ts`, `util.ts`, `types.ts` |
| Shared kit | `lib/kit/` (calendar, chill, routines; copied from Campus to Camp unchanged) |
| State | `lib/store.ts` (zustand, saved as `abk-save-v1`, version 4 with `migratePlayer`; v3 adds `player.story`, optional `artist.deal`, `meta.minigames`; v4 adds `player.car`, `meta.street`; the open mini-game and Street mode itself are not saved) |
| Client services | `lib/liveClient.ts`, `lib/live.ts`, `lib/daily.ts`, `lib/season.ts`, `lib/products.ts`, `lib/pay.ts`, `lib/ads.ts`, `lib/sponsors.ts`, `lib/analytics.ts`, `lib/sound.ts`, `lib/device.ts` |
| Screens | `components/game/` (Game, Creation, Shell, Tour, PlaceSheet, Vignette, MiniGame, ReportCard, Sheets, AdSheet, LiveBeat, ErrorBoundary, `tabs/*`) |
| World | `components/world/` (WorldView map, buildings, Figure with poses, scenes + ACT table, usePanZoom, useEnv clock and Smooth mode) |
| Street mode (3D) | `components/street/` (`StreetMode.tsx` buttons, arrow, minimap, pop-ups; `world.ts` three.js scene, camera, vehicles, traffic, paparazzi, interiors; `people.ts` people built in code) |
| Server | `lib/server/*`, `app/api/*` (live, wave, board, camps, ambassador, referral, entitlements, leaderboard, report, track, privacy/delete, flutterwave/*, paystack/*, advertise) |
| Pages | `/` game, `/advertise`, `/advertise/report`, `/privacy`, `/terms` |
| Database | `supabase/schema.sql` (all tables `abk_*`, RLS on, views `abk_retention`, `abk_funnel`, `abk_revenue`, `abk_ad_inbox`, `abk_ad_report`, `abk_reports_inbox`, daily clean-up) |
| Tests | `scripts/balance.ts` (`npm run balance`), `scripts/lifesim.ts` (`npx tsx scripts/lifesim.ts`, RUNS=100: 3 backgrounds × careful/grinder/slacker/crammer/hustler; money at weeks 10/26/52/104, broke %, folds, stuck, music vs hustle ₦, event repeats, score and final grade spread, story lines; `SKILL=0.8` plays the mini-games well, `SKILL=0.2` badly, `HARSH=1` signs everyone on one-sided contracts), `STREET=1` plays the street every week), `scripts/playtest.mjs` (Playwright; checks the tutorial counter and plays every mini-game it meets), `scripts/street-test.mjs` (Street mode: walk, look, view, doors, okada, danfo, snacks, rush job, car, busker, paparazzi at night, 4× slow CPU; screenshots in `playtest-shots/street/`) |

Conventions: rules work on `structuredClone(player)` and the store applies results; React 19 lint is strict (render never reads the clock: use `useNow()`); read `node_modules/next/dist/docs/` before new Next APIs (`searchParams` is a Promise); no secrets or personal emails in code (`.env.example` lists names only); commit as the GitHub no-reply address.

## 16. How to test

```bash
npm install
npm run lint && npx tsc --noEmit && npm run build
npm run balance                      # RUNS=200 for a bigger sample
npm start                            # http://localhost:3000
BASE_URL=http://localhost:3000 CHROMIUM_PATH=/opt/pw-browsers/chromium node scripts/playtest.mjs   # PROFILE=richkid for the other start
SAVE=saves.json BASE_URL=http://localhost:3000 CHROMIUM_PATH=/opt/pw-browsers/chromium node scripts/street-test.mjs   # needs a mid-game save { mid }; WIDTH=360
```

## 16b. Build matrix

What is built, where it lives, and how it is tested. ✅ built and tested · 🟡 built, needs a real account or real phone · ⬜ not built.

| Feature | Status | Where | Tested by |
| --- | --- | --- | --- |
| Core loop (places, actions, weeks, songs, chart, levels, endings) | ✅ | `lib/game/engine.ts`, `music.ts` | balance bot, life sim, playtest |
| Objective banner (always doable) | ✅ | `goals.ts` | balance bot |
| Events + cooldowns/caps | ✅ | `events.ts` | balance bot, life sim (repeats) |
| Choices that come back (13 follow-ups) | ✅ v0.5 | `events.ts`, `story.ts` | life sim (counts), probe (event sheet) |
| Mini-games: take, faders, release, contract | ✅ v0.5 | `MiniGame.tsx`, `store.ts` | playtest plays them; probe (4× slow, off switch); life sim SKILL/HARSH |
| Report card: grade, story, copy to share | ✅ v0.5 | `ReportCard.tsx`, `story.ts` | probe (Profile, ending, clipboard); life sim grade spread |
| Three starts (poor, middle, rich) | ✅ | `data.ts` | life sim |
| Living cost warning, hustle caps, radio spins | ✅ | `engine.ts`, `data.ts` | life sim |
| Tutorial with correct counter, level welcome cards | ✅ | `Tour.tsx`, `Sheets.tsx` | playtest |
| Map drawn once, paused under pop-ups, Smooth mode | ✅ / 🟡 | `components/world/*` | probe; frame-rate trigger needs a real cheap phone |
| Chill mode, seasons, routines (shared kit) | ✅ | `lib/kit/*` | balance bot (chill) |
| Saves versioned + migrate (now v4) | ✅ | `store.ts` | probe loads v1 and v2 saves; street test uses v4 |
| Street mode: 3D city, doors to every place, interiors | ✅ v0.6 | `components/street/*`, `lib/street/city.ts` | street test (360 and 380px) |
| Street mode: MOVE/LOOK buttons, drag, keyboard, View button, auto 1st person indoors, chase cam, walls never block the camera | ✅ v0.6 | `StreetMode.tsx`, `world.ts` | street test |
| Street mode: beam, arrow, minimap | ✅ v0.6 | `StreetMode.tsx` | street test |
| Street mode: okada, danfo, own car | ✅ v0.6 | `street.ts`, `world.ts` | street test; life sim |
| Street mode: rush jobs, master run, busker, snacks, radio kiosk | ✅ v0.6 | `street.ts` | street test; life sim `STREET=1` |
| Music loop per genre, Music switch, sound on for new games | ✅ v0.6.4 | `lib/beat.ts`, `Shell.tsx` | build; needs a listen on a real phone |
| Bigger text | ✅ v0.6.4 | `globals.css`, `Shell.tsx` | street test: all 5 tabs fit at 360px |
| 9-step tutorial with auto-close | ✅ v0.6.4 | `Tour.tsx` | playtests (counter 1/9 … 9/9, both starts, 360 and 380px) |
| Scene art: Surulere Sound, Lagoon FM | ✅ v0.6.4 | `components/world/scenes.tsx` | screenshots |
| Artists on the street, talk; show nights in 3D | ✅ v0.6.4 | `street.ts`, `world.ts`, `StreetMode.tsx` | street test |
| UX polish: message queue, tutorial placement, locked-action notes, vibration | ✅ v0.6.3 | `store.ts`, `Tour.tsx`, `globals.css`, `sound.ts`, `MiniGame.tsx` | playtests (both starts, 360px), screenshots |
| Welcome-back board, last-chance gig (street + Yaba Hub) | ✅ v0.6.2 | `street.ts`, `engine.ts`, `goals.ts` | life sim (folds); street test (broke → gig → cash back, welcome-back banner) |
| Street jobs with conditions: sapa lifeline, label errands, ⚡ 30 floor | ✅ v0.6.1 | `street.ts`, `StreetMode.tsx` | life sim `STREET=1` (all 5 styles × 3 starts); street test (errand) |
| Street mode: paparazzi stars | ✅ v0.6 | `street.ts`, `world.ts` | street test (night) |
| Street mode: day/night, crowds, traffic, chickens, football, smoke, flag | ✅ v0.6 | `world.ts`, `people.ts` | screenshots |
| Street mode speed on real phones | 🟡 | `world.ts` | only measured in a software-3D test browser; needs a real cheap Android |
| Live presence, camps, leaderboard, invites | 🟡 | `lib/server/*`, `app/api/*` | needs Supabase |
| Payments (Flutterwave, Paystack backup), gold-only packs | 🟡 | `lib/pay.ts`, `app/api/flutterwave/*` | stand-in checks; needs real keys (move to Vercel Pro first) |
| Report a problem, Privacy, Terms, Delete my data | 🟡 | `app/*`, `app/api/*` | pages load; delete needs Supabase |
| Vercel deploy | ⬜ | — | owner to link the repo |
| 3D kit items 4–8 (beam, night map, outfits, street touches, 3D venue) | ✅ v0.6 | in Street mode | covered by Street mode |

## 17. Decision log (newest first)

| Date | Decision | Why |
| --- | --- | --- |
| 2026-11-30 | v0.6.4: owner said "Implement all" to the audit follow-ups: music, scene art, shorter tutorial, artists and show nights in Street mode, bigger text | Audit list |
| 2026-11-30 | The Sound switch silences the music too (separate Music switch inside it) | Owner's rule: the Sound setting silences every sound |
| 2026-11-30 | The tutorial only closes a place the previous step left open | First version closed the bar while the player was opening it (playtest caught it) |
| 2026-11-30 | v0.6.3 UX audit (owner: think like a game developer, graphics and UI/UX designer, audit and improve): one message at a time and none over the tutorial; tutorial card never covers the action it explains; locked actions as 🔒 notes; vibration with a switch; "First million" now means money earned (the rich start got it on day one) | Screenshots of every screen at 360px: stacked messages covered the Label and Wallet headings, the tutorial hid "Record a session", locked buttons looked tappable |
| 2026-11-30 | v0.6.2: owner asked to "implement the best enjoyable part" for the two open points. Players who play in bursts: a welcome-back board after 2+ quiet weeks and a once-in-6-months last-chance gig that saves a label from folding. Careful players: keep the faster rise (the reward for engaged play) | A comeback moment is more fun than a quiet penalty; folding is the least fun outcome |
| 2026-11-30 | v0.6.1: street jobs pay out under two conditions (owner: "Can the two options be implemented with certain conditions" → yes): sapa lifeline (+50% pay, 1 extra job when cash < 2 weeks of costs) and label errands (Studio+, one a week, music reward instead of cash, ⚡ −4) | v0.6 street jobs rescued casual players but cost careful players ₦7m by week 104 |
| 2026-11-30 | Rush jobs need ⚡ 30+ | The life sim found jobs done before music drained the energy for music and pushed bursty players into debt (97% broke) |
| 2026-11-30 | v0.6.0: Street mode, GTA-style 3D streets next to the map (owner: "add GTA style mechanics… first and second person view… buttons for movement and view"; then "Finish all steps starting with 1"). "Second person" read as third person (camera behind you); first person indoors | Owner request; keeps the map and every rule, adds a way to play |
| 2026-11-30 | three.js 0.180 from npm, loaded only when Street mode opens | Free (MIT); the map stays as light as before |
| 2026-11-30 | Paparazzi stars instead of police stars; no crime mechanics | Keeps the game about music, not crime |
| 2026-11-30 | Car costs in-game naira only (₦1.5m, Studio label+), never gold | Fair to free players; nothing that speeds progress is sold |
| 2026-11-30 | Rush jobs capped at 3 a week and cost energy | Life sim: they rescue casual players (broke 36% → 4%) but a careful player who does them every week ends lower (₦52.6m → ₦45.5m at week 104), so they're a choice, not a must |
| 2026-11-30 | Colours passed to three.js as `hsl(h, s%, l%)` with commas | Space-separated hsl made every outfit white |
| 2026-11-28 | v0.5.0: owner asked to use the PVC to Power "3D walk kit"; picked the suggested items 1–3 (mini-games, choices that come back, report card). The 3D city, Heat stars, patrol car and multiple roles were judged not to fit a turn-based label game | Ranked list, owner said "Implement your suggestions" |
| 2026-11-28 | Mini-game bonus kept small (record ±1/session, mix ±2, release ±6 push, contract ±10 loyalty) and 0.5 = old result | First version moved skilled players to Major 9 weeks sooner and ₦76.6m at week 104 (+48%); now ₦60.6m (+15%) |
| 2026-11-28 | One-sided contract clauses pay the label 5% more royalty but cost loyalty and bring a lawyer back later | A real choice: money now vs trust later (sim: one-sided only +2% cash) |
| 2026-11-28 | Grades compare you with a careful player at the same week, not a fixed score | Fair at week 10 and week 156; careful ≈ B, sharp ≈ A, side-jobs only ≈ F |
| 2026-11-28 | Next.js 16.4.3 → 16.4.6 (same version line) | Security patch; the build refused to run on 16.4.3 |
| 2026-11-28 | Save version 3 (story log); old saves start with an empty story | Never break saves |
| 2026-11-11 | v0.4.0: owner picked all 11 items of the improvement list | Campus to Camp lessons template |
| 2026-11-11 | Hustle pay cut and capped by level; ₦1,000 per 1,000 streams; radio spins for charting songs; Major ₦45m, Continental ₦150m | Hustling out-earned making music (hustler ₦17.5m vs careful producer ₦5.4m at week 52) |
| 2026-11-11 | Weekly living cost shown before it bites (banner + recap) | 22% of careful producers went broke without warning |
| 2026-11-11 | Event cooldowns + per-game caps; 5 new events | Grid outage up to 22 times and traffic 18 times a game |
| 2026-11-11 | Shop packs give gold and looks, never in-game naira (starter: 220 gold + snapback + neon; "Comeback pack" 120 gold). **Revertible** in `lib/products.ts` | Keeps money earned in play; fair to free players |
| 2026-11-11 | Middle start "Club DJ with savings" | Owner's template asks for poor/average/rich starts |
| 2026-11-11 | Name boxes on the first creation screen fit the phone (were 412px wide: sideways scroll at 360–380px); playtest now checks that screen too | Found in this session's playtest screenshots |
| 2026-11-11 | Map starts hidden at full size (not near-zero scale) | Chrome laid SVG text out at zero width at a tiny scale, and the drawn-once city kept the blank labels |
| 2026-11-07 | v0.3.0: slices 1–4 built in one go (owner: "implement slice 1 and all other recommendations") | Audit recommendations |
| 2026-11-07 | Flutterwave is the main payment provider, Paystack kept as backup; verify checks the buyer's phone and grant-once on top of Campus to Camp's checks | Owner verified with Flutterwave (Nov 2026) |
| 2026-11-07 | All Supabase tables prefixed `abk_` | Lets this game share the owner's free Supabase project |
| 2026-11-07 | Tab 2 is **Label** (artists, songs, Top 50, bills) instead of a second map, because Home is the map | Every screen within 2 taps without a duplicate map |
| 2026-11-07 | Weekly group = **genre camps** | Fits the game; no real-world data needed |
| 2026-11-07 | Economy retuned with the bot: flatter stream multipliers, hype fades 10%/week, fan growth capped per artist, 3 weeks between singles, ₦800 per 1,000 streams, Sanctuary shows at Studio level, Indie ₦3m, Major 2 No. 1s, Continental ₦100m + 4 No. 1s, Daddy ₦120k until week 8 | v0.2 bot reached Continental by week ~45 |
| 2026-11-07 | Players can let an artist go (Label → Artists) | Chill mode artists never leave, so rosters clogged |
| 2026-11-07 | Shared kit copied in; Chill mode, seasonal calendar, routines; Report a problem, Privacy, Terms, Delete my online data, traffic limits from Campus to Camp v2.12–v2.14 | Same launch-safety bar as Campus to Camp |
| 2026-11-07 | Look: night indigo, danfo yellow, stage magenta, lagoon teal; Unbounded display font; objective banner as a danfo destination board; street-front buildings (not isometric) | Own identity, not a Campus to Camp reskin |
| 2026-11-01 | Upgrade audit (section 19); events file written so the build works; Next.js 16.4.3 | Build was broken; security advisories |
| 2026-11-01 | Test on Vercel's free plan until the owner says otherwise | Owner decision; Hobby is non-commercial, so move before real money |
| 2026-10-16 | Seeded music model; gold never buys streams/chart | No money loophole, no server cost |

## 18. Current status

- **v0.6.2** (life sim, 100 runs per row): folds across all 1,500 street runs 1 → **0**; across 1,500 map-only runs 0 → 0. Money for every style unchanged from v0.6.1 (the gig only appears when a label is about to fold; welcome-back only adds jobs when there's energy left). Being broke for a while during long absences is still common for burst players (27%): the welcome-back boost rewards coming back, it doesn't pay you for being away. Balance bot: no stuck runs, no missing events. Street test: broke at −₦40k → banner "Last-chance gig at Yaba Hub: ₦72,000" → gig on the board → delivered → cash ₦32k, gig gone, welcome-back banner shown. Playtests pass for both starts at 360px.
- **v0.6.1 street jobs with conditions** (life sim, 100 runs per row, median; `STREET=1` now does the street after the week's music):

| Start · style | wk 104 cash: no street → v0.6 street → v0.6.1 street | Major by wk (no street → v0.6.1) | Ever broke (no street → v0.6.1) |
| --- | --- | --- | --- |
| producer careful | ₦52.6m → ₦45.5m → **₦59.9m** | 96 → 89 | 0% → 0% |
| producer grinder | ₦78.3m → — → **₦89.2m** | 80 → 76 | 1% → 1% |
| producer slacker | ₦6.0m → ₦12.1m → **₦12.1m** | — | 36% → **2%** |
| producer crammer | ₦6.5m → — → ₦7.6m | — | 28% → 27% (1 fold in 100) |
| producer hustler only | ₦14.9m → ₦13.1m → ₦14.8m | never | 0% |
| dj careful | ₦53.1m → ₦45.6m → **₦62.2m** | 95 → 88 | 0% |
| richkid careful | ₦78.8m → ₦65.8m → **₦91.5m** | 77 → 71 | 0% |

  All three targets met: careful players who use the street now come out ahead, casual players keep the lifeline, side jobs alone still never beat making music. 0 stuck games. Balance bot: no stuck runs, no missing events. Street test and 360px playtest pass.
- **v0.6.0 Street mode** (life sim, 100 runs per row, median; `STREET=1` does the master run, 3 rush jobs (1 in 5 late), snacks, the busker and paparazzi interviews every week):

| Start · style | wk 104 cash without → with street | Major by wk | Ever broke |
| --- | --- | --- | --- |
| producer careful | ₦52.6m → ₦45.5m | 96 → 104 | 0% → 0% |
| producer slacker | ₦6.0m → ₦12.1m | — | 36% → 4% |
| producer hustler only | ₦14.9m → ₦13.1m | never | 0% |
| richkid careful | ₦78.8m → ₦65.8m | 77 → 84 | 0% |

  Rush jobs earn about ₦3.6m over a 3-year game. 0 stuck games. Balance bot: no stuck runs, no missing events.
- **Street test** (headless Chrome with software 3D, 360 and 380px): walk 4.7 m in 1.5 s with ▲, look buttons turn the camera, View → 1st, enter Surulere Sound in first person with its menu, leave, okada 10 m in 1.5 s (₦500), danfo moves you 51 m (₦200), puff-puff ⚡ 80 → 90, courier job delivered on time (+₦11,000), car bought and driven 10–11 m in 1.5 s and left parked, busker found and signed through the contract game, 4 paparazzi stars at night, bloggers caught a still player, interview cleared them, position saved on the way out, no page errors, no sideways scroll. Per frame: game logic 0.4–2 ms; drawing is slow in the test browser because it draws 3D in software (7–16 fps there; 22–24 fps with the CPU slowed 4× after it switched itself to light graphics). Real phones draw with their graphics chip, so they should be much faster, but this still needs a real cheap Android. Opening Street mode takes ~3 s on a 4× slowed CPU (downloading and building the city).
- **v0.5.0 numbers** (life sim, 100 runs per row, median). Mini-games skipped (0.5) play exactly as v0.4; the follow-up events add a little:

| Start · style | wk 104 cash v0.4 → v0.5 | Major by wk | Final grade |
| --- | --- | --- | --- |
| producer careful | ₦51.6m → ₦52.6m | 97 → 96 | B 83%, C 15% |
| producer slacker | ₦3.8m → ₦6.0m | not reached | E 100% |
| producer hustler only | ₦14.9m → ₦14.9m | never | F 100% |
| dj careful | ₦52.6m → ₦53.1m | 96 → 95 | B 86% |
| richkid careful | ₦76.6m → ₦78.8m | 76 → 77 | A 78% |

  Mini-games played well (`SKILL=0.8`): producer careful ₦60.6m at week 104, Major week 88, grade A 22% / B 77%. Played badly (`SKILL=0.2`): ₦45.6m, Major week 104, B 43% / C 57%. One-sided contracts for everyone (`HARSH=1`): ₦53.6m, B 86%. Follow-ups per 3-year game (careful): 1–5 each, never more than 5. 0 stuck games, 0 folds. Balance bot: no stuck runs, no missing events.
- **Phone checks v0.5** (simulated phone, Chrome with CPU slowed 4×, 360px): tap Record → take game open 178 ms; the take game runs at 59 fps; tap Sign → contract game open 330–369 ms; every mini-game finishes and does its action; with mini-games switched off, one tap does the action; contract game, report card and Profile have no sideways scroll; copy-to-share works; the ending shows the final grade; a version-2 save loads as version 3 with an empty story and plays on. Phone playtests pass for the poor and rich starts at 360 and 380px (tutorial, 3 more weeks with the take, fader and release games played, all tabs, no errors).
- **v0.4.0 numbers** (life sim, 100 runs per row, median; producer = poor start, dj = middle, richkid = rich):

| Start · style | Cash wk 26 | wk 52 | wk 104 | Ever broke | Major by wk |
| --- | --- | --- | --- | --- | --- |
| producer careful (before) | ₦1.3m | ₦5.4m | — | 22% | 107 |
| producer careful (now) | ₦1.4m | ₦10.3m | ₦51.6m | 0% | 97 |
| producer grinder | ₦493k | ₦13.6m | ₦76.4m | 1% | 81 |
| producer slacker / crammer | ₦127k / ₦139k | ₦446k / ₦1.0m | ₦3.8m / ₦5.3m | 35% / 30% | not reached |
| producer hustler only (before → now) | ₦8.0m → ₦3.5m | ₦17.5m → ₦7.3m | ₦14.9m | 0% | never |
| dj careful | ₦1.5m | ₦11.0m | ₦52.6m | 0% | 96 |
| richkid careful / grinder | ₦6.7m / ₦11.8m | ₦17.4m / ₦42.5m | ₦76.6m / ₦135m | 0% | 76 / 55 |

  0 stuck games, 0 folds in 1,500 runs. Making music beats hustling from about week 40; before week 26 hustling still earns more (by design: you hustle to fund your first songs). Events per game now at most 7–8 (was up to 22). Balance bot: no stuck runs, no missing events.
- **Speed** (simulated phone: Chrome with CPU slowed 4×, 360px, a week-121 save): tap an action → result on screen 77–136 ms (measured inside the page); tap a place → sheet ~0.5 s; End week → recap ~0.3 s. Panning changes nothing inside the city drawing. Map animations stop under pop-ups and restart after.
- Old saves: a version-1 save loads, migrates to version 2, keeps its week and cash, plays on, and is not greeted with welcome cards for levels reached earlier.
- **Playable** at 360–380px: creation, tutorial, full loop, world, scenes, all tabs, shop (test mode), live/season/invites/leaderboard (need Supabase), payments (need keys), advertiser page.
- Checks passing: lint, types, build, balance bot (no stuck runs, no missing events, banner always doable), 380px playtest for both profiles (tutorial, 3 more weeks, all tabs and sheets, no sideways scroll, no errors), payment checks against a stand-in Flutterwave (wrong phone 403, underpaid 402, bad reference 400, unsigned webhook 401, Paystack signature checked).
- Not yet run against a real Supabase or real Flutterwave account. Grant-once needs the database.
- Not linked to Vercel yet (owner will do it later).

## 19. What's next

- [ ] Listen to the music loops on a real phone (volume, mix) and tune.

- [ ] Try Street mode on a real cheap Android phone (frame rate, battery, the buttons with thumbs) and with a few players.
- [ ] Street mode: more interiors detail, artists you've signed walking around, show nights at The Sanctuary in 3D, sound (footsteps, danfo horn, radio).

- [ ] Watch real players: do they skip the mini-games? If most skip, make them shorter; if most play, add one more (e.g. a beat-making rhythm tap).
- [ ] More follow-ups for later events (masterclass, song leak, poach) and a second step on a few chains.
- [ ] Optional from the 3D kit list (not picked yet): way-finding beam/arrow on the map (4), livelier night map (5), more outfits on map people (6), small street touches (7), a 3D walk-in view of one venue (8).

- [ ] **Owner:** link the repo to a Vercel project; set env vars from `.env.example`; run `supabase/schema.sql` in Supabase; set the Flutterwave webhook URL and secret hash; set `AD_REPORT_SECRET`.
- [ ] Real-phone playtest with a few people; watch `abk_retention` and `abk_funnel`.
- [ ] Shared weekly **chart race** between players (server-checked from seed + action log).
- [ ] Cloud saves (sign-in) so purchases survive a lost phone.
- [ ] More depth: Lagoon Dome and tours (Accra, Nairobi, Jo'burg), Golden Mic Awards, contract renegotiation, more events, interiors.
- [ ] Close the early gap: hustling still out-earns music before week ~26 (owner to decide if that's wanted).
- [ ] Check the Smooth-mode frame-rate trigger on a real cheap Android phone.
- [ ] Optional generated beat loop (off on mobile data).

## 20. Upgrade audit against Campus to Camp (2026-11-01, done in v0.3.0)

| Lesson | Status in v0.3.0 |
| --- | --- |
| Phone-first 380px / 44px / no sideways scroll, Smooth mode | Done (playtest enforces it) |
| Home is the world, slim stats bar | Done |
| Guided first session, one objective banner, 5 tabs, "?" everywhere | Done |
| Every change visible; unfinished tasks on top | Done |
| Nothing can freeze (every event/modal exists) | Done (bot + crash screen) |
| Zoomable map, buildings, people, traffic, day/night, landmarks | Done in this game's own style |
| Fly to place + place scene; activity scenes with natural movement | Done (knee-lift steps, seated at desks) |
| Needs panel + thought bubble with Fix it | Done |
| Light multiplayer, weekly group season, daily shared event, invite codes, retention/funnel views | Done (need Supabase) |
| Server-verified payments + webhook; gold/VIP/passes; rewarded ads; billboards, `/advertise`, sponsored songs, reports | Done (need keys) |
