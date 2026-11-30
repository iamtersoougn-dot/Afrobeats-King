/**
 * Street mode city layout (pure data, no 3D library): roads, building lots, a door for every place on the
 * map, filler houses, street furniture and the boxes you can't walk through. Generated from a fixed seed,
 * so it is the same Lagos neighbourhood every time. Places keep their rough position from the 2D map.
 *
 * Units are metres. x runs east, z runs south (so map y → z). The player is about 1.7 m tall.
 */
import { PLACES } from "@/lib/game/data";
import { rng } from "@/lib/game/rng";
import type { PlaceId } from "@/lib/game/types";

export const ROADS = [-48, -16, 16, 48]; // road centre lines, both directions
export const ROAD_W = 10;
export const EXTENT = 72; // the city runs from -72 to 72 on both axes
const BANDS: [number, number][] = [
  [-EXTENT, -53],
  [-43, -21],
  [-11, 11],
  [21, 43],
  [53, EXTENT],
];

export interface Box {
  x: number; // centre
  z: number;
  w: number; // size on x
  d: number; // size on z
  h: number; // height
}

export interface Door {
  id: PlaceId;
  x: number;
  z: number;
  /** direction you face when walking out (radians, 0 = +z) */
  out: number;
  building: Box;
  color: string;
}

export interface House {
  box: Box;
  wall: string;
  roof: "zinc" | "flat";
  sign?: string;
  facing: number;
}

export type PropKind = "lamp" | "pole" | "palm" | "stall" | "bin" | "bench" | "okada" | "danfo_stop" | "snack" | "jobs" | "kiosk" | "carlot" | "busker";
export interface Prop {
  kind: PropKind;
  x: number;
  z: number;
  r?: number;
  label?: string;
}

export interface City {
  doors: Door[];
  houses: House[];
  props: Prop[];
  colliders: Box[];
  stops: { name: string; x: number; z: number }[];
  start: { x: number; z: number; h: number };
}

const WALLS = ["#e8d7b0", "#f0c987", "#cfe3c1", "#f2b6a0", "#bcd4e6", "#e9e2d0", "#d9c2e8", "#f5e6a8"];
const PLACE_COLOR: Record<PlaceId, string> = {
  base: "#d9b38c",
  studio: "#3a3354",
  hub: "#7fb3d5",
  bar: "#7a2e4a",
  radio: "#2f6f8f",
  mamaput: "#e0a04a",
  law: "#cfcfc4",
  bank: "#2f5d50",
  creator: "#f08ab4",
  sanctuary: "#5b4a8a",
};
const SIGNS = ["Mama Ngozi Provisions", "Tunde Barbing Saloon", "God's Time Electronics", "Blessed Hands Tailoring", "Fresh Fish Depot", "Kingsley Phone Repairs", "Iya Bose Hair Plus", "Aminu Suya Spot", "Terver Pharmacy", "Grace Fashion House", "Mega Charge POS", "Unity Car Wash"];

/** centre of band i on one axis */
const mid = (i: number) => (BANDS[i][0] + BANDS[i][1]) / 2;
const size = (i: number) => BANDS[i][1] - BANDS[i][0];

/** The side of block (bx, bz) that touches a road, nearest the city centre (so doors face traffic). */
function frontOf(bx: number, bz: number): { dx: number; dz: number } {
  const cx = mid(bx);
  const cz = mid(bz);
  if (Math.abs(cz) >= Math.abs(cx)) return { dx: 0, dz: cz > 0 ? -1 : 1 };
  return { dx: cx > 0 ? -1 : 1, dz: 0 };
}

export function buildCity(): City {
  const r = rng("street-city", "v1");
  const taken = new Set<string>();
  const doors: Door[] = [];
  const houses: House[] = [];
  const props: Prop[] = [];
  const colliders: Box[] = [];

  // 1) every place gets a block near where it sits on the 2D map (0-100 → band 0-4)
  for (const pl of PLACES) {
    let bx = Math.round((pl.x / 100) * 4);
    let bz = Math.round((pl.y / 100) * 4);
    // the middle block is the plaza; then find the nearest free block
    for (let ring = 0; taken.has(`${bx},${bz}`) || (bx === 2 && bz === 2); ring++) {
      const opts: [number, number][] = [];
      for (let ix = -1; ix <= 1; ix++) for (let iz = -1; iz <= 1; iz++) opts.push([bx + ix, bz + iz]);
      const free = opts.filter(([a, b]) => a >= 0 && a <= 4 && b >= 0 && b <= 4 && !taken.has(`${a},${b}`) && !(a === 2 && b === 2));
      if (free.length) [bx, bz] = free[0];
      else [bx, bz] = [(bx + 1) % 5, bz];
      if (ring > 30) break;
    }
    taken.add(`${bx},${bz}`);
    const f = frontOf(bx, bz);
    const big = pl.id === "sanctuary" || pl.id === "hub" || pl.id === "bank";
    const w = big ? 16 : 12;
    const d = big ? 13 : 10;
    const h = pl.id === "sanctuary" ? 11 : pl.id === "hub" ? 14 : pl.id === "bank" ? 10 : pl.id === "base" ? 4.2 : 6;
    // push the building to the road side of its block
    const cx = mid(bx) + f.dx * (size(bx) / 2 - (f.dx ? w / 2 : 0) - 1.5) * (f.dx ? 1 : 0);
    const cz = mid(bz) + f.dz * (size(bz) / 2 - (f.dz ? d / 2 : 0) - 1.5) * (f.dz ? 1 : 0);
    const bw = f.dx ? d : w;
    const bd = f.dx ? w : d;
    const building: Box = { x: cx, z: cz, w: bw, d: bd, h };
    colliders.push(building);
    const doorX = cx + f.dx * (bw / 2 + 0.6);
    const doorZ = cz + f.dz * (bd / 2 + 0.6);
    doors.push({ id: pl.id, x: doorX, z: doorZ, out: Math.atan2(f.dx, f.dz), building, color: PLACE_COLOR[pl.id] });
  }

  // 2) filler houses in the other blocks (two or three per block), shops on the road side
  for (let bx = 0; bx < 5; bx++)
    for (let bz = 0; bz < 5; bz++) {
      if (taken.has(`${bx},${bz}`) || (bx === 2 && bz === 2) || (bx === 4 && bz === 2)) continue; // (4,2) is the car lot
      const f = frontOf(bx, bz);
      const n = size(bx) > 20 && size(bz) > 20 ? 3 : 2;
      const slot = (f.dx ? size(bz) : size(bx)) / n;
      for (let i = 0; i < n; i++) {
        const w = Math.min(r.range(6, 8.5), slot - 1.2);
        const d = r.range(6, 8);
        const along = (i - (n - 1) / 2) * (f.dx ? size(bz) / n : size(bx) / n);
        const cx = f.dx ? mid(bx) + f.dx * (size(bx) / 2 - d / 2 - 1.5) : mid(bx) + along;
        const cz = f.dz ? mid(bz) + f.dz * (size(bz) / 2 - d / 2 - 1.5) : mid(bz) + along;
        const box: Box = { x: cx, z: cz, w: f.dx ? d : w, d: f.dx ? w : d, h: r.chance(0.3) ? r.range(6, 8) : r.range(3.4, 4.2) };
        colliders.push(box);
        houses.push({ box, wall: r.pick(WALLS), roof: box.h > 5 ? "flat" : "zinc", sign: r.chance(0.6) ? r.pick(SIGNS) : undefined, facing: Math.atan2(f.dx, f.dz) });
      }
      // a palm or a stall in the back yard
      if (r.chance(0.6)) props.push({ kind: "palm", x: mid(bx) - f.dx * 4, z: mid(bz) - f.dz * 4 });
    }

  // 3) street furniture: lamps and poles at corners, a few stalls and bins on the pavement
  for (const x of ROADS)
    for (const z of ROADS) {
      props.push({ kind: "lamp", x: x + 6.2, z: z + 6.2 });
      if (r.chance(0.5)) props.push({ kind: "pole", x: x - 6.2, z: z + 6.2 });
    }
  for (const x of ROADS)
    for (const z of [-60, -32, 0, 32, 60]) {
      if (r.chance(0.35)) props.push({ kind: "stall", x: x + 6.4, z: z + r.range(-3, 3), r: Math.PI / 2 });
      else if (r.chance(0.3)) props.push({ kind: "bin", x: x - 6, z: z + 2 });
    }

  // 4) the plaza (middle block): radio kiosk, job board, roadside snacks, benches
  props.push({ kind: "kiosk", x: -4, z: -4, label: "Radio" });
  props.push({ kind: "jobs", x: 4, z: -4, label: "Rush jobs" });
  props.push({ kind: "snack", x: 4, z: 5, label: "Puff-puff & zobo" });
  props.push({ kind: "bench", x: -5, z: 5, r: 0 });
  props.push({ kind: "palm", x: 0, z: 0 });
  colliders.push({ x: 0, z: 0, w: 1.2, d: 1.2, h: 6 });

  // 5) getting around: okada stands, danfo stops, the car lot
  props.push({ kind: "okada", x: -16 + 6.5, z: 9, label: "Okada" });
  props.push({ kind: "okada", x: 16 - 6.5, z: -40, label: "Okada" });
  props.push({ kind: "okada", x: 48 - 6.5, z: 30, label: "Okada" });
  const stops = [
    { name: "Ojuelegba", x: -16 - 6.5, z: -6 },
    { name: "Yaba", x: 16 + 6.5, z: -30 },
    { name: "Surulere", x: -48 + 6.5, z: 32 },
    { name: "Ikeja Along", x: -16 + 6.5, z: -60 },
    { name: "VI", x: 48 + 6.5, z: 38 },
  ];
  for (const s of stops) props.push({ kind: "danfo_stop", x: s.x, z: s.z, label: s.name });
  props.push({ kind: "carlot", x: mid(4), z: 0, label: "Tokunbo cars" });

  // 6) four street corners where a busker might sing this week
  [
    [-21.5, 21.5],
    [21.5, 21.5],
    [-21.5, -21.5],
    [6.5, 40],
  ].forEach(([x, z]) => props.push({ kind: "busker", x, z }));

  // small props you bump into
  for (const p of props) if (p.kind === "stall" || p.kind === "kiosk" || p.kind === "jobs" || p.kind === "snack") colliders.push({ x: p.x, z: p.z, w: 2, d: 2, h: 2.5 });

  // the city edge: a low wall all round
  const E = EXTENT + 1;
  colliders.push({ x: 0, z: -E, w: 2 * E, d: 1, h: 2 }, { x: 0, z: E, w: 2 * E, d: 1, h: 2 }, { x: -E, z: 0, w: 1, d: 2 * E, h: 2 }, { x: E, z: 0, w: 1, d: 2 * E, h: 2 });

  const home = doors.find((d) => d.id === "base")!;
  // start on the pavement in front of your base, looking back at it (so the camera sits on the open road side)
  return { doors, houses, props, colliders, stops, start: { x: home.x + Math.sin(home.out) * 4.5, z: home.z + Math.cos(home.out) * 4.5, h: home.out + Math.PI } };
}

/** Push a circle (the player, r ≈ 0.4) out of every box it overlaps. Returns the corrected position. */
export function collide(x: number, z: number, radius: number, boxes: Box[]): [number, number] {
  for (const b of boxes) {
    const hx = b.w / 2 + radius;
    const hz = b.d / 2 + radius;
    const dx = x - b.x;
    const dz = z - b.z;
    if (Math.abs(dx) < hx && Math.abs(dz) < hz) {
      const px = hx - Math.abs(dx);
      const pz = hz - Math.abs(dz);
      if (px < pz) x += px * Math.sign(dx || 1);
      else z += pz * Math.sign(dz || 1);
    }
  }
  return [x, z];
}

/** How far a camera can sit back from (tx,tz) towards (cx,cz) before hitting a building (0..1 of the way). */
export function clearRay(tx: number, tz: number, cx: number, cz: number, camY: number, boxes: Box[]): number {
  let t = 1;
  for (const b of boxes) {
    if (b.h < camY - 0.3) continue;
    // slab test in 2D
    const minX = b.x - b.w / 2 - 0.3;
    const maxX = b.x + b.w / 2 + 0.3;
    const minZ = b.z - b.d / 2 - 0.3;
    const maxZ = b.z + b.d / 2 + 0.3;
    const dx = cx - tx;
    const dz = cz - tz;
    let t0 = 0;
    let t1 = 1;
    for (const [o, dd, lo, hi] of [
      [tx, dx, minX, maxX],
      [tz, dz, minZ, maxZ],
    ] as const) {
      if (Math.abs(dd) < 1e-6) {
        if (o < lo || o > hi) {
          t0 = 2;
          break;
        }
      } else {
        let a = (lo - o) / dd;
        let c = (hi - o) / dd;
        if (a > c) [a, c] = [c, a];
        t0 = Math.max(t0, a);
        t1 = Math.min(t1, c);
        if (t0 > t1) break;
      }
    }
    if (t0 <= t1 && t0 < t) t = Math.max(0, t0);
  }
  return t;
}

/** Is a point on a road (for traffic and for parking the car)? */
export const onRoad = (x: number, z: number) => ROADS.some((r) => Math.abs(x - r) < ROAD_W / 2) || ROADS.some((r) => Math.abs(z - r) < ROAD_W / 2);
