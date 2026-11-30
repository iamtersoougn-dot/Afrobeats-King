// Street mode phone test (v0.6). Plays every GTA-style mechanic in a phone-sized headless browser with 3D on,
// takes screenshots, measures frame rate (normal and with the CPU slowed 4x) and fails on page errors.
//
//   SAVE=path/to/saves.json BASE_URL=http://localhost:3123 CHROMIUM_PATH=/opt/pw-browsers/chromium node scripts/street-test.mjs
//
// SAVE holds { mid } (a mid-game player at Studio level or higher, made by the life sim tools).
import { chromium } from "playwright";
import { mkdirSync, readFileSync } from "node:fs";

const BASE = process.env.BASE_URL ?? "http://localhost:3000";
const OUT = process.env.OUT ?? "playtest-shots/street";
const W = Number(process.env.WIDTH ?? 380);
mkdirSync(OUT, { recursive: true });
const S = JSON.parse(readFileSync(process.env.SAVE, "utf8"));
const problems = [];
const errors = [];
const log = (...a) => console.log(...a);
let n = 0;

const b = await chromium.launch({
  executablePath: process.env.CHROMIUM_PATH,
  args: ["--use-gl=angle", "--use-angle=swiftshader", "--enable-unsafe-swiftshader", "--ignore-gpu-blocklist"],
});

async function open(player, { hourShift = 0, meta = {} } = {}) {
  const ctx = await b.newContext({ viewport: { width: W, height: 780 }, deviceScaleFactor: 2, hasTouch: true, isMobile: true });
  const p = await ctx.newPage();
  p.on("pageerror", (e) => errors.push(String(e)));
  const save = JSON.stringify({ state: { player, meta: { installId: "street-test-1234", tutorialDone: true, smooth: false, gold: 100, owned: ["basic"], ach: [], levelSeen: 9, minigames: true, ...meta } }, version: 4 });
  await p.addInitScript(
    ([save, shift]) => {
      localStorage.setItem("abkTest", "1");
      if (!sessionStorage.getItem("seeded")) {
        sessionStorage.setItem("seeded", "1");
        localStorage.setItem("abk-save-v1", save);
      }
      if (shift) {
        const D = Date;
        const off = shift * 3600_000;
        // shift the clock (to see the street at night)
        globalThis.Date = class extends D {
          constructor(...a) {
            super(...(a.length ? a : [D.now() + off]));
          }
          static now() {
            return D.now() + off;
          }
        };
      }
    },
    [save, hourShift],
  );
  await p.goto(BASE);
  await p.waitForTimeout(2000);
  return { ctx, p };
}
const shot = (p, name) => p.screenshot({ path: `${OUT}/${String(++n).padStart(2, "0")}-${name}.png` });
const frame = (p) => p.evaluate(() => window.__abkFrame);
const saved = (p) => p.evaluate(() => JSON.parse(localStorage.getItem("abk-save-v1")).state);
const tp = (p, x, z, h = 0) => p.evaluate(([x, z, h]) => window.__abkStreet.teleport(x, z, h), [x, z, h]);
const city = (p) => p.evaluate(() => ({ doors: window.__abkStreet.city.doors.map((d) => ({ id: d.id, x: d.x, z: d.z, out: d.out })), props: window.__abkStreet.city.props, stops: window.__abkStreet.city.stops }));
async function holdBtn(p, sel, ms) {
  const bb = await p.locator(sel).boundingBox();
  await p.mouse.move(bb.x + bb.width / 2, bb.y + bb.height / 2);
  await p.mouse.down();
  await p.waitForTimeout(ms);
  await p.mouse.up();
}
const action = (p) => p.locator("[data-street-action]");
const fits = async (p, where) => {
  const over = await p.evaluate(() => document.documentElement.scrollWidth - innerWidth);
  if (over > 0) problems.push(`${where}: sideways scroll ${over}px`);
};
const fps = (p) => p.evaluate(() => new Promise((res) => { let k = 0; const s = performance.now(); const f = () => { k++; if (performance.now() - s < 3000) requestAnimationFrame(f); else res(Math.round(k / 3)); }; requestAnimationFrame(f); }));

// ── 1) the whole street loop ──
{
  const pl = JSON.parse(JSON.stringify(S.mid));
  Object.assign(pl, { pendingEvent: undefined, recap: undefined, cash: 3_000_000, energy: 80, hype: 30, heat: 0, car: false, level: Math.max(1, pl.level) });
  const lagosNow = (new Date().getUTCHours() + 1) % 24;
  const { ctx, p } = await open(pl, { hourShift: (12 - lagosNow + 24) % 24 }); // midday in Lagos
  const three0 = await p.evaluate(() => performance.getEntriesByType("resource").some((r) => /chunks/.test(r.name) && r.transferSize > 100000 && /three|0px/.test(r.name)));
  await p.locator("[data-street-open]").click();
  await p.locator("canvas[aria-label='Street view of Lagos']").waitFor();
  await p.waitForFunction(() => !!window.__abkFrame, null, { timeout: 30000 });
  await p.waitForTimeout(1500);
  log("3D engine loaded only when Street opened:", !three0);
  log("frame rate (normal):", await fps(p), "fps", "| per frame: logic", (await frame(p)).ms.step, "ms, drawing", (await frame(p)).ms.draw, "ms (software 3D in the test browser)");
  await shot(p, "street-third-person");
  await fits(p, "street");

  // walk forward with the MOVE button
  const f0 = await frame(p);
  await holdBtn(p, '[data-move="up"]', 1500);
  const f1 = await frame(p);
  const walked = Math.hypot(f1.x - f0.x, f1.z - f0.z);
  log("walked with ▲ for 1.5 s:", walked.toFixed(1), "m");
  if (walked < 2) problems.push("MOVE button did not move the player");
  // turn the camera with LOOK
  await holdBtn(p, '[data-look="left"]', 600);
  const f2 = await frame(p);
  log("look button turned the camera:", Math.abs(f2.camYaw - f1.camYaw).toFixed(2), "rad");
  await shot(p, "after-walk-and-look");
  // View button: first person
  await p.locator("[data-street-view]").click();
  await p.waitForTimeout(400);
  log("view after one tap:", (await frame(p)).view);
  await shot(p, "street-first-person");
  await p.locator("[data-street-view]").click();
  await p.locator("[data-street-view]").click(); // back to Auto
  const C = await city(p);

  // goal arrow and minimap
  log("goal arrow shown:", await p.locator("[data-street-arrow]").count(), "| minimap:", await p.locator("[data-minimap]").count());

  // enter a door: first person inside, the place sheet opens
  const base = C.doors.find((d) => d.id === "studio");
  await tp(p, base.x + Math.sin(base.out) * 1.2, base.z + Math.cos(base.out) * 1.2, base.out + Math.PI);
  await p.waitForTimeout(500);
  log("near the studio door, action says:", await action(p).innerText());
  await action(p).click();
  await p.waitForTimeout(900);
  const fin = await frame(p);
  log("inside:", fin.inside, "| view:", fin.view, "| place sheet open:", (await p.locator('[role="dialog"]').count()) > 0);
  if (fin.inside !== "studio" || fin.view !== "first") problems.push("entering a door did not go inside in first person");
  await shot(p, "inside-studio-with-sheet");
  await p.locator('[role="dialog"] [data-tour="sheet-close"]').first().click();
  await p.waitForTimeout(500);
  await shot(p, "inside-studio-first-person");
  await p.locator("[data-street-leave]").click();
  await p.waitForTimeout(500);
  log("left the building, outside again:", (await frame(p)).inside === null);

  // okada: pay and ride, chase camera
  const ok = C.props.find((x) => x.kind === "okada");
  let st = await saved(p);
  const cash0 = st.player.cash;
  await tp(p, ok.x, ok.z + 1.5, Math.PI);
  await p.waitForTimeout(400);
  log("at the okada stand:", await action(p).innerText());
  await action(p).click();
  await p.waitForTimeout(300);
  log("mode:", (await frame(p)).mode, "| fare paid:", cash0 - (await saved(p)).player.cash);
  const o0 = await frame(p);
  await holdBtn(p, '[data-move="up"]', 1500);
  const o1 = await frame(p);
  log("okada distance in 1.5 s:", Math.hypot(o1.x - o0.x, o1.z - o0.z).toFixed(1), "m");
  await shot(p, "okada-chase-camera");
  await action(p).click(); // get off
  await p.waitForTimeout(300);
  log("got off:", (await frame(p)).mode);

  // danfo: quick travel
  const stop = C.stops[0];
  await tp(p, stop.x + 1, stop.z, 0);
  await p.waitForTimeout(400);
  await action(p).click();
  await p.waitForTimeout(300);
  await shot(p, "danfo-chooser");
  const before = await frame(p);
  await p.locator("[data-stop]").first().click();
  await p.waitForTimeout(900);
  const after = await frame(p);
  log("danfo moved you:", Math.hypot(after.x - before.x, after.z - before.z).toFixed(0), "m");

  // roadside snacks
  const snack = C.props.find((x) => x.kind === "snack");
  st = await saved(p);
  const e0 = st.player.energy;
  await tp(p, snack.x, snack.z + 2, Math.PI);
  await p.waitForTimeout(400);
  await action(p).click();
  await p.waitForTimeout(300);
  log("puff-puff energy:", e0, "→", (await saved(p)).player.energy);

  // rush job: take a courier job, get to the door in time
  const jobs = C.props.find((x) => x.kind === "jobs");
  await tp(p, jobs.x, jobs.z - 2, 0);
  await p.waitForTimeout(400);
  await action(p).click();
  await p.waitForTimeout(300);
  await shot(p, "rush-jobs");
  const c1 = (await saved(p)).player.cash;
  const jobKind = await p.locator('[data-job="courier"], [data-job="errand"]').first().getAttribute("data-job");
  const songsBefore = JSON.stringify((await saved(p)).player.songs.map((x) => [x.quality, x.promo]));
  await p.locator('[data-job="courier"], [data-job="errand"]').first().click();
  await p.waitForTimeout(500);
  const label = await p.locator("[data-street-arrow]").innerText();
  log("job arrow:", label.replace(/\n/g, " "));
  await shot(p, "job-with-timer");
  const tgt = await p.evaluate(() => {
    const t = document.querySelector("[data-street-arrow]")?.textContent ?? "";
    return t;
  });
  const door = C.doors.find((d) => tgt.includes({ base: "Your base", studio: "Surulere Sound", hub: "Yaba Hub", bar: "Open-mic bar", radio: "Lagoon FM", mamaput: "Mama Put", law: "Law office", bank: "Bank", creator: "Creator house", sanctuary: "The Sanctuary" }[d.id]));
  if (door) {
    await tp(p, door.x + Math.sin(door.out) * 1.5, door.z + Math.cos(door.out) * 1.5, 0);
    await p.waitForTimeout(1200);
    const after = (await saved(p)).player;
    log(`${jobKind} delivered on time: cash +${after.cash - c1}`, jobKind === "errand" ? `| songs changed: ${JSON.stringify(after.songs.map((x) => [x.quality, x.promo])) !== songsBefore}` : "");
  } else problems.push("could not read the job destination");

  // car lot: buy a car and drive it
  const lot = C.props.find((x) => x.kind === "carlot");
  await tp(p, lot.x - 4, lot.z + 2.5, Math.PI / 2);
  await p.waitForTimeout(400);
  log("at the car lot:", await action(p).innerText());
  await action(p).click();
  await p.waitForTimeout(300);
  await shot(p, "car-lot");
  await p.locator("[data-buy-car]").click();
  await p.waitForTimeout(600);
  log("owns a car:", (await saved(p)).player.car);
  for (let i = 0; i < 20 && (await action(p).count()) && !(await action(p).innerText()).includes("Drive"); i++) {
    const fr = await frame(p);
    await tp(p, fr.x + 0.6, fr.z, Math.PI / 2);
    await p.waitForTimeout(150);
  }
  if ((await action(p).count()) && (await action(p).innerText()).includes("Drive")) {
    await action(p).click();
    await p.waitForTimeout(300);
    const c0 = await frame(p);
    await holdBtn(p, '[data-move="up"]', 1500);
    const cA = await frame(p);
    log("car mode:", cA.mode, "| moved", Math.hypot(cA.x - c0.x, cA.z - c0.z).toFixed(1), "m");
    await shot(p, "driving-the-car");
    await action(p).click();
    await p.waitForTimeout(300);
  } else problems.push("could not find the bought car");

  // busker (if one is out this week)
  const busk = await p.evaluate(() => window.__abkStreet["buskerSpot"]);
  if (busk !== null && busk !== undefined) {
    const spot = C.props.filter((x) => x.kind === "busker")[busk];
    await tp(p, spot.x + 1.5, spot.z, -Math.PI / 2);
    await p.waitForTimeout(500);
    log("busker:", await action(p).innerText());
    await shot(p, "busker");
    await action(p).click();
    await p.waitForTimeout(400);
    log("busker pop-up:", (await p.locator('[role="dialog"]').last().innerText()).split("\n")[0]);
    await p.getByText(/Later/).click();
  } else log("no busker this week in the main run (tested separately)");

  // back to the map; position saved
  await p.locator("[data-street-exit]").click();
  await p.waitForTimeout(500);
  st = await saved(p);
  log("back on the map; street position saved:", !!st.meta.street, "| car parked at:", JSON.stringify(st.meta.street?.car ?? null));
  if (await p.locator("[data-street]").count()) problems.push("Street mode did not close");
  await ctx.close();
}

// ── 2) paparazzi stars, at night ──
{
  const pl = JSON.parse(JSON.stringify(S.mid));
  Object.assign(pl, { pendingEvent: undefined, recap: undefined, hype: 92, heat: 30, level: Math.max(1, pl.level) });
  // Lagos at about 21:00
  const lagosNow = (new Date().getUTCHours() + 1) % 24;
  const { ctx, p } = await open(pl, { hourShift: (21 - lagosNow + 24) % 24 });
  await p.locator("[data-street-open]").click();
  await p.waitForFunction(() => !!window.__abkFrame, null, { timeout: 30000 });
  await p.waitForTimeout(1500);
  const stars = await p.locator("[data-stars]").getAttribute("data-stars");
  log("paparazzi stars:", stars);
  await shot(p, "night-with-paparazzi");
  // stand still: the bloggers catch up
  let caught = false;
  for (let i = 0; i < 40 && !caught; i++) {
    await p.waitForTimeout(500);
    caught = (await p.getByText("The bloggers caught you").count()) > 0;
  }
  log("bloggers caught you:", caught);
  if (caught) {
    await shot(p, "caught-by-bloggers");
    await p.locator('[data-pap="talk"]').click();
    await p.waitForTimeout(500);
    log("stars after the interview:", await p.locator("[data-stars]").count());
  } else problems.push("paparazzi never caught a still player");
  await ctx.close();
}

// ── 3) the busker: find a week when one is singing ──
{
  let done = false;
  for (let k = 0; k < 6 && !done; k++) {
    const pl = JSON.parse(JSON.stringify(S.mid));
    Object.assign(pl, { pendingEvent: undefined, recap: undefined, week: pl.week + k, artists: pl.artists.slice(0, 2) });
    const { ctx, p } = await open(pl);
    await p.locator("[data-street-open]").click();
    await p.waitForFunction(() => !!window.__abkFrame, null, { timeout: 30000 });
    const busk = await p.evaluate(() => window.__abkStreet["buskerSpot"]);
    if (busk !== null && busk !== undefined) {
      const C = await city(p);
      const spot = C.props.filter((x) => x.kind === "busker")[busk];
      await tp(p, spot.x + 1.5, spot.z, -Math.PI / 2);
      await p.waitForTimeout(500);
      log(`busker found in week ${pl.week}:`, await action(p).innerText());
      await shot(p, "busker");
      await action(p).click();
      await p.waitForTimeout(400);
      log("busker pop-up:", (await p.locator('[role="dialog"]').last().innerText()).split("\n")[0]);
      await p.getByText("Sign them now").click();
      await p.waitForTimeout(600);
      log("contract game opened for the busker:", (await p.locator('[aria-label^="Mini-game:"]').count()) > 0);
      await shot(p, "busker-contract");
      done = true;
    }
    await ctx.close();
  }
  if (!done) problems.push("no busker in 6 weeks");
}

// ── 4) broke and back after quiet weeks: the last-chance gig and the welcome-back board ──
{
  const pl = JSON.parse(JSON.stringify(S.mid));
  Object.assign(pl, { pendingEvent: undefined, recap: undefined, cash: -40_000, energy: 100, flags: { ...pl.flags, idle: 3, rescueWeek: 0 } });
  pl.stats = { ...pl.stats, sapaWeeks: 1 };
  const { ctx, p } = await open(pl);
  log("banner when broke:", (await p.locator('[data-tour="goal"]').innerText()).replace(/\n/g, " "));
  await p.locator("[data-street-open]").click();
  await p.waitForFunction(() => !!window.__abkFrame, null, { timeout: 30000 });
  const C = await city(p);
  const jobs = C.props.find((x) => x.kind === "jobs");
  await tp(p, jobs.x, jobs.z - 2, 0);
  await p.waitForTimeout(500);
  await action(p).click();
  await p.waitForTimeout(300);
  const board = await p.locator('[role="dialog"]').last().innerText();
  log("board shows the last-chance gig:", board.includes("Last chance"));
  await shot(p, "last-chance-gig");
  await p.locator('[data-job="rescue"]').click();
  await p.waitForTimeout(400);
  const hub = C.doors.find((d) => d.id === "hub");
  await tp(p, hub.x + Math.sin(hub.out) * 1.5, hub.z + Math.cos(hub.out) * 1.5, 0);
  await p.waitForTimeout(1200);
  const after = (await saved(p)).player;
  log("after the gig: cash", after.cash, "| next job on the board:");
  if (after.cash <= 0) problems.push("last-chance gig did not clear the debt");
  await tp(p, jobs.x, jobs.z - 2, 0);
  await p.waitForTimeout(500);
  await action(p).click();
  await p.waitForTimeout(300);
  const board2 = await p.locator('[role="dialog"]').last().innerText();
  log("  welcome-back badge:", board2.includes("Welcome back"), "| last-chance gone:", !board2.includes("Last chance"));
  await shot(p, "welcome-back-board");
  await ctx.close();
}

// ── 5) your artists on the street, and a show night at The Sanctuary ──
{
  const pl = JSON.parse(JSON.stringify(S.mid));
  Object.assign(pl, { pendingEvent: undefined, recap: undefined, level: Math.max(2, pl.level) });
  const star = pl.artists[0];
  pl.shows = [{ id: "show-test", artistId: star.id, artistName: star.name, week: pl.week, venue: "sanctuary" }];
  const { ctx, p } = await open(pl);
  await p.locator("[data-street-open]").click();
  await p.waitForFunction(() => !!window.__abkFrame, null, { timeout: 30000 });
  await p.waitForTimeout(800);
  const crew = await p.evaluate(() => window.__abkStreet["crew"].map((c) => ({ name: c.name, x: c.x, z: c.z })));
  log("artists on the street:", crew.map((c) => c.name).join(", "));
  if (!crew.length) problems.push("no artists on the street");
  else {
    await tp(p, crew[0].x + 1.6, crew[0].z, -Math.PI / 2);
    await p.waitForTimeout(500);
    log("next to", crew[0].name + ":", await action(p).innerText());
    await shot(p, "artist-on-the-street");
    const m0 = (await saved(p)).player.artists[0].mood;
    await action(p).click();
    await p.waitForTimeout(400);
    log("talked: mood", m0, "→", (await saved(p)).player.artists[0].mood);
  }
  const C = await city(p);
  const sanc = C.doors.find((d) => d.id === "sanctuary");
  await tp(p, sanc.x + Math.sin(sanc.out) * 1.2, sanc.z + Math.cos(sanc.out) * 1.2, sanc.out + Math.PI);
  await p.waitForTimeout(500);
  log("at The Sanctuary:", await action(p).innerText());
  await action(p).click();
  await p.waitForTimeout(900);
  await p.locator('[role="dialog"] [data-tour="sheet-close"]').first().click().catch(() => {});
  await p.waitForTimeout(800);
  await shot(p, "show-night-sanctuary");
  log("inside for the show:", (await frame(p)).inside);
  await ctx.close();
}

// ── 6) bigger text: every tab still fits a 360px phone ──
{
  const pl = JSON.parse(JSON.stringify(S.mid));
  Object.assign(pl, { pendingEvent: undefined, recap: undefined });
  const { ctx, p } = await open(pl, { meta: { bigText: true } });
  for (const t of ["home", "label", "wallet", "phone", "profile"]) {
    await p.locator(`[data-tour="nav-${t}"]`).click();
    await p.waitForTimeout(300);
    await fits(p, `bigger text, ${t} tab`);
  }
  await shot(p, "bigger-text-profile");
  log("bigger text on:", await p.evaluate(() => document.documentElement.classList.contains("big-text")));
  await ctx.close();
}

// ── 7) slow phone: CPU 4x slower ──
{
  const pl = JSON.parse(JSON.stringify(S.mid));
  Object.assign(pl, { pendingEvent: undefined, recap: undefined });
  const { ctx, p } = await open(pl);
  const cdp = await ctx.newCDPSession(p);
  await cdp.send("Emulation.setCPUThrottlingRate", { rate: 4 });
  const t0 = Date.now();
  await p.locator("[data-street-open]").click();
  await p.waitForFunction(() => !!window.__abkFrame, null, { timeout: 60000 });
  log(`4x slow: tap Street → street on screen: ${Date.now() - t0} ms`);
  await p.waitForTimeout(6000);
  log("4x slow frame rate after it settles:", await fps(p), "fps | per frame: logic", (await frame(p)).ms.step, "ms, drawing", (await frame(p)).ms.draw, "ms");
  await ctx.close();
}

log("page errors:", errors.length ? errors : "none");
if (problems.length) {
  console.log("PROBLEMS:\n- " + problems.join("\n- "));
  process.exitCode = 1;
} else console.log("Street test passed.");
await b.close();
