/**
 * Street mode 3D world (three.js). Imperative on purpose: React only draws the buttons around it.
 * It decides where you are and what you're near; every game change (money, energy, artists) goes
 * back to the store through callbacks and the pure rules in lib/game/street.ts.
 *
 * Camera: third person on the street, first person inside buildings (auto), chase camera on an okada
 * or in your car. The View button can force first or third person. The camera never goes through walls.
 */
import * as THREE from "three";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import { buildCity, clearRay, collide, EXTENT, ROADS, ROAD_W, type Box, type City } from "@/lib/street/city";
import { PLACES } from "@/lib/game/data";
import type { PlaceId } from "@/lib/game/types";
import { crowdLook, makePerson, type Person, type PersonLook } from "./people";

export type Mode = "foot" | "okada" | "car";
export type ViewPref = "auto" | "first" | "third";
export type NearKind = "door" | "okada" | "stop" | "snack" | "jobs" | "carlot" | "car" | "busker" | "getoff" | "artist";
export interface Near {
  kind: NearKind;
  id?: string;
  label: string;
  x: number;
  z: number;
}
export interface Frame {
  x: number;
  z: number;
  heading: number;
  camYaw: number;
  mode: Mode;
  inside: PlaceId | null;
  view: "first" | "third";
  near: Near | null;
  nearKiosk: boolean;
  fps: number;
  /** average milliseconds per frame spent on game logic and on drawing */
  ms: { step: number; draw: number };
  chasers: { x: number; z: number }[];
}
export interface Input {
  fwd: number; // -1..1
  right: number; // -1..1
  look: number; // -1..1 turn the camera
  pitch: number; // -1..1
}
export interface WorldOpts {
  canvas: HTMLCanvasElement;
  look: PersonLook;
  quality: "low" | "high";
  hour: number;
  start?: { x: number; z: number; h: number };
  car?: { x: number; z: number; h: number } | null;
  ownsCar: boolean;
  level: number;
  onFrame: (f: Frame) => void;
  onCaught: () => void;
  onEscaped: () => void;
  onHonk: () => void;
  onSlow: () => void;
}

const SPEED = { foot: 5, okada: 12, car: 16 };
const CAM = { dist: 4.6, height: 2.3, chase: 7, chaseH: 3.2 };

// ───────── small helpers ─────────

class Batch {
  private parts = new Map<string, { mat: THREE.Material; geos: THREE.BufferGeometry[] }>();
  add(key: string, mat: THREE.Material, g: THREE.BufferGeometry, m: THREE.Matrix4) {
    let e = this.parts.get(key);
    if (!e) this.parts.set(key, (e = { mat, geos: [] }));
    const c = g.index ? g.toNonIndexed() : g.clone();
    c.applyMatrix4(m);
    // merged geometries must share attributes
    if (c.getAttribute("uv") === undefined) c.setAttribute("uv", new THREE.BufferAttribute(new Float32Array((c.getAttribute("position").count) * 2), 2));
    e.geos.push(c);
  }
  build(group: THREE.Group, shadows: boolean) {
    for (const { mat, geos } of this.parts.values()) {
      const merged = mergeGeometries(geos, false);
      geos.forEach((g) => g.dispose());
      if (!merged) continue;
      const mesh = new THREE.Mesh(merged, mat);
      mesh.castShadow = shadows;
      mesh.receiveShadow = shadows;
      mesh.matrixAutoUpdate = false;
      group.add(mesh);
    }
  }
}

const M4 = new THREE.Matrix4();
const Q = new THREE.Quaternion();
const V = new THREE.Vector3();
const S = new THREE.Vector3();
const at = (x: number, y: number, z: number, ry = 0, sx = 1, sy = 1, sz = 1, rx = 0, rz = 0) =>
  M4.compose(V.set(x, y, z), Q.setFromEuler(new THREE.Euler(rx, ry, rz)), S.set(sx, sy, sz)).clone();

const BOX = new THREE.BoxGeometry(1, 1, 1);
const CYL = new THREE.CylinderGeometry(0.5, 0.5, 1, 10);
const SPH = new THREE.SphereGeometry(0.5, 12, 8);
const CONE = new THREE.ConeGeometry(0.5, 1, 10);

function textTexture(lines: string[], bg: string, fg = "#ffffff", w = 256, h = 64): THREE.CanvasTexture {
  const c = document.createElement("canvas");
  c.width = w;
  c.height = h;
  const g = c.getContext("2d")!;
  g.fillStyle = bg;
  g.fillRect(0, 0, w, h);
  g.strokeStyle = "rgba(0,0,0,.35)";
  g.lineWidth = 4;
  g.strokeRect(2, 2, w - 4, h - 4);
  g.fillStyle = fg;
  g.textAlign = "center";
  g.textBaseline = "middle";
  const size = lines.length > 1 ? h * 0.32 : h * 0.46;
  g.font = `800 ${size}px system-ui, sans-serif`;
  lines.forEach((l, i) => g.fillText(l, w / 2, h / 2 + (i - (lines.length - 1) / 2) * size * 1.1, w - 12));
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 2;
  return t;
}

function zincTexture(): THREE.CanvasTexture {
  const c = document.createElement("canvas");
  c.width = 64;
  c.height = 64;
  const g = c.getContext("2d")!;
  for (let x = 0; x < 64; x += 4) {
    g.fillStyle = x % 8 ? "#8d8f94" : "#a6a8ad";
    g.fillRect(x, 0, 4, 64);
  }
  for (let i = 0; i < 40; i++) {
    g.fillStyle = `rgba(${120 + Math.random() * 60},${60 + Math.random() * 30},20,${0.25 + Math.random() * 0.4})`;
    g.fillRect(Math.random() * 64, Math.random() * 64, 3 + Math.random() * 8, 2 + Math.random() * 10);
  }
  const t = new THREE.CanvasTexture(c);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

function groundTexture(): THREE.CanvasTexture {
  const c = document.createElement("canvas");
  c.width = c.height = 128;
  const g = c.getContext("2d")!;
  g.fillStyle = "#c8a979";
  g.fillRect(0, 0, 128, 128);
  for (let i = 0; i < 500; i++) {
    g.fillStyle = `rgba(${90 + Math.random() * 80},${70 + Math.random() * 50},${40 + Math.random() * 30},0.25)`;
    g.fillRect(Math.random() * 128, Math.random() * 128, 2, 2);
  }
  const t = new THREE.CanvasTexture(c);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.repeat.set(30, 30);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

const lam = (color: string, extra: THREE.MeshLambertMaterialParameters = {}) => new THREE.MeshLambertMaterial({ color, ...extra });

// ───────── traffic and walkers ─────────

type Path = { pts: [number, number][]; len: number };
function loopPath(x0: number, z0: number, x1: number, z1: number, lane: number): Path {
  // drive on the right: offset the loop inward/outward by lane
  const pts: [number, number][] = [
    [x0 + lane, z0 + lane],
    [x1 - lane, z0 + lane],
    [x1 - lane, z1 - lane],
    [x0 + lane, z1 - lane],
  ];
  let len = 0;
  for (let i = 0; i < 4; i++) {
    const a = pts[i];
    const b = pts[(i + 1) % 4];
    len += Math.hypot(b[0] - a[0], b[1] - a[1]);
  }
  return { pts, len };
}
function pointOn(path: Path, d: number): { x: number; z: number; h: number } {
  d = ((d % path.len) + path.len) % path.len;
  for (let i = 0; i < path.pts.length; i++) {
    const a = path.pts[i];
    const b = path.pts[(i + 1) % path.pts.length];
    const l = Math.hypot(b[0] - a[0], b[1] - a[1]);
    if (d <= l) {
      const t = d / l;
      return { x: a[0] + (b[0] - a[0]) * t, z: a[1] + (b[1] - a[1]) * t, h: Math.atan2(b[0] - a[0], b[1] - a[1]) };
    }
    d -= l;
  }
  return { x: path.pts[0][0], z: path.pts[0][1], h: 0 };
}

interface Walker {
  p: Person;
  axis: "x" | "z";
  line: number;
  pos: number;
  dir: 1 | -1;
  speed: number;
  pause: number;
}

// ───────── the world ─────────

export class StreetWorld {
  readonly city: City = buildCity();
  input: Input = { fwd: 0, right: 0, look: 0, pitch: 0 };
  viewPref: ViewPref = "auto";

  private o: WorldOpts;
  private renderer: THREE.WebGLRenderer;
  private scene = new THREE.Scene();
  private camera = new THREE.PerspectiveCamera(62, 1, 0.08, 400);
  private cityGroup = new THREE.Group();
  private interior: THREE.Group | null = null;
  private interiorBoxes: Box[] = [];
  private interiorCrowd: Person[] = [];
  private focus: THREE.Vector3 | null = null;
  private sun = new THREE.DirectionalLight("#fff4dc", 2.2);
  private hemi = new THREE.HemisphereLight("#bfe3ff", "#8a6a44", 1.1);
  /** street light that follows you at night (one cheap light instead of lighting every lamp) */
  private nightLight = new THREE.PointLight("#ffd9a0", 0, 22, 1.2);
  private stars: THREE.Points;
  private clouds = new THREE.Group();
  private lampHeads: THREE.Mesh[] = [];
  private lampLights: THREE.PointLight[] = [];
  private windowMat = lam("#2a3550");
  private glowMat = new THREE.MeshBasicMaterial({ color: "#ffd27a" });
  private beam: THREE.Mesh;
  private player: Person;
  private bike: THREE.Group;
  private carMesh: THREE.Group;
  private carForSale: THREE.Group;
  private buskerP: Person;
  private chasers: Person[] = [];
  /** your signed artists hanging around the neighbourhood, with name tags */
  private crew: { id: string; name: string; p: Person; tag: THREE.Sprite; home: { x: number; z: number }; x: number; z: number; t: number }[] = [];
  private showTonight: { name: string; look: PersonLook } | null = null;
  private chaserPos: { x: number; z: number }[] = [];
  private walkers: Walker[] = [];
  private seated: Person[] = [];
  private danfos: { mesh: THREE.Group; path: Path; d: number; speed: number }[] = [];
  private chickens: { mesh: THREE.Group; x: number; z: number; vx: number; vz: number }[] = [];
  private ball: { mesh: THREE.Mesh; x: number; z: number; vx: number; vz: number };
  private dust: { m: THREE.Mesh; life: number }[] = [];
  private smoke: { m: THREE.Mesh; life: number; x: number; z: number; y0: number }[] = [];
  private flag: THREE.Mesh;

  private x: number;
  private z: number;
  private heading: number;
  private speed = 0;
  private camYaw: number;
  private camPitch = 0.12;
  private camPos = new THREE.Vector3();
  private mode: Mode = "foot";
  private inside: PlaceId | null = null;
  private outsideSpot = { x: 0, z: 0, h: 0 };
  private carState: { x: number; z: number; h: number } | null;
  private ownsCar: boolean;
  private buskerSpot: number | null = null;
  private starsWanted = 0;
  private escapeTimer = 0;
  private caughtLock = false;
  private paused = false;
  private raf = 0;
  private last = 0;
  private t = 0;
  private fpsAcc = { n: 0, time: 0, fps: 60, checks: 0 };
  private frameTimer = 0;
  private honkCooldown = 0;
  private disposed = false;
  private quality: "low" | "high";
  private ms = { step: 0, draw: 0 };

  constructor(o: WorldOpts) {
    this.o = o;
    this.quality = o.quality;
    this.renderer = new THREE.WebGLRenderer({ canvas: o.canvas, antialias: o.quality === "high", powerPreference: "high-performance" });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, o.quality === "high" ? 1.75 : 1));
    this.renderer.shadowMap.enabled = o.quality === "high";
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;

    const s = o.start ?? this.city.start;
    this.x = s.x;
    this.z = s.z;
    this.heading = s.h;
    this.camYaw = s.h;
    this.carState = o.car ?? null;
    this.ownsCar = o.ownsCar;

    this.scene.add(this.cityGroup, this.hemi, this.sun, this.sun.target, this.clouds, this.nightLight);
    this.sun.castShadow = o.quality === "high";
    this.sun.shadow.mapSize.set(1024, 1024);
    const sc = this.sun.shadow.camera;
    sc.left = sc.bottom = -30;
    sc.right = sc.top = 30;
    sc.near = 1;
    sc.far = 120;

    this.buildGround();
    this.buildPlaces();
    this.buildHouses();
    this.buildProps();
    this.stars = this.buildStars();
    this.buildClouds();
    this.flag = this.buildFlag();

    // the yellow light beam on the current target
    this.beam = new THREE.Mesh(new THREE.CylinderGeometry(0.9, 0.9, 40, 16, 1, true), new THREE.MeshBasicMaterial({ color: "#ffd23f", transparent: true, opacity: 0.28, depthWrite: false, side: THREE.DoubleSide, blending: THREE.AdditiveBlending }));
    this.beam.position.y = 20;
    this.beam.visible = false;
    this.scene.add(this.beam);

    this.player = makePerson(o.look);
    this.scene.add(this.player.root);
    this.bike = this.buildBike();
    this.bike.visible = false;
    this.scene.add(this.bike);
    this.carMesh = this.buildCar("#d6333f");
    this.carMesh.visible = !!(this.ownsCar && this.carState);
    if (this.carState) {
      this.carMesh.position.set(this.carState.x, 0, this.carState.z);
      this.carMesh.rotation.y = this.carState.h;
    }
    this.scene.add(this.carMesh);
    const lot = this.city.props.find((p) => p.kind === "carlot")!;
    this.carForSale = this.buildCar("#2f7fd6");
    this.carForSale.position.set(lot.x - 2, 0, lot.z);
    this.carForSale.rotation.y = Math.PI / 2;
    this.carForSale.visible = !this.ownsCar;
    this.cityGroup.add(this.carForSale);

    this.buskerP = makePerson({ skin: "#6b4430", hue: 30, outfit: "short", head: "cap", prop: "guitar" });
    this.buskerP.root.visible = false;
    this.cityGroup.add(this.buskerP.root);

    this.buildCrowd();
    this.buildTraffic();
    this.buildChickens();
    this.ball = this.buildBall();

    this.setHour(o.hour);
    this.resize();
    window.addEventListener("resize", this.resize);
    this.last = performance.now();
    this.raf = requestAnimationFrame(this.loop);
  }

  // ───────── public controls ─────────

  resize = () => {
    const c = this.o.canvas;
    const w = c.clientWidth || window.innerWidth;
    const h = c.clientHeight || window.innerHeight;
    this.renderer.setSize(w, h, false);
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
  };

  /** drag on the screen to look around */
  lookBy(dx: number, dy: number) {
    this.camYaw -= dx * 0.006;
    this.camPitch = Math.max(-0.5, Math.min(0.7, this.camPitch + dy * 0.004));
  }
  setPaused(p: boolean) {
    this.paused = p;
  }
  setTarget(t: { x: number; z: number } | null) {
    this.beam.visible = !!t && !this.inside;
    if (t) this.beam.position.set(t.x, 20, t.z);
  }
  setStars(n: number) {
    if (n === this.starsWanted) return;
    this.starsWanted = n;
    this.escapeTimer = 0;
    this.caughtLock = false;
    // bloggers appear (or leave)
    while (this.chasers.length < n) {
      const p = makePerson({ skin: "#5a3a26", hue: 200 + this.chasers.length * 30, outfit: "short", head: this.chasers.length % 2 ? "cap" : "none", prop: "camera", lite: this.quality === "low" });
      const a = this.heading + Math.PI + (this.chasers.length - n / 2) * 0.4;
      const pos = { x: this.x + Math.sin(a) * 28, z: this.z + Math.cos(a) * 28 };
      [pos.x, pos.z] = collide(pos.x, pos.z, 0.4, this.city.colliders);
      p.root.position.set(pos.x, 0, pos.z);
      this.cityGroup.add(p.root);
      this.chasers.push(p);
      this.chaserPos.push(pos);
    }
    while (this.chasers.length > n) {
      const p = this.chasers.pop()!;
      this.chaserPos.pop();
      this.cityGroup.remove(p.root);
    }
  }
  setBusker(spot: number | null) {
    this.buskerSpot = spot;
    const b = spot === null ? null : this.city.props.filter((p) => p.kind === "busker")[spot];
    this.buskerP.root.visible = !!b;
    if (b) {
      this.buskerP.root.position.set(b.x, 0, b.z);
      this.buskerP.root.rotation.y = Math.atan2(-b.x, -b.z);
    }
  }
  setOwnsCar(own: boolean) {
    this.ownsCar = own;
    this.carForSale.visible = !own;
    if (own && !this.carState) {
      const lot = this.city.props.find((p) => p.kind === "carlot")!;
      this.carState = { x: lot.x - 3, z: lot.z + 4, h: -Math.PI / 2 }; // facing the road
      this.carMesh.position.set(this.carState.x, 0, this.carState.z);
      this.carMesh.rotation.y = this.carState.h;
    }
    this.carMesh.visible = own && this.mode !== "car";
  }
  /** your artists: each hangs around a place (base, studio, bar, hub…) and wanders a little */
  setArtists(list: { id: string; name: string; look: PersonLook }[]) {
    const key = list.map((a) => a.id).join(",");
    if (key === this.crew.map((c) => c.id).join(",")) return;
    for (const c of this.crew) this.cityGroup.remove(c.p.root, c.tag);
    const spots: PlaceId[] = ["base", "studio", "bar", "hub", "radio", "mamaput"];
    this.crew = list.map((a, i) => {
      const d = this.city.doors.find((x) => x.id === spots[i % spots.length])!;
      const side = i >= spots.length ? -1 : 1;
      // a few steps off to the side of the door, never in the doorway
      const home = { x: d.x + Math.sin(d.out) * 3.5 + Math.cos(d.out) * 3.5 * side, z: d.z + Math.cos(d.out) * 3.5 - Math.sin(d.out) * 3.5 * side };
      [home.x, home.z] = collide(home.x, home.z, 0.6, this.city.colliders);
      const p = makePerson({ ...a.look, outfit: "short", head: i % 2 ? "cap" : "none", lite: this.quality === "low" });
      p.root.position.set(home.x, 0, home.z);
      const tag = new THREE.Sprite(new THREE.SpriteMaterial({ map: textTexture([`⭐ ${a.name}`], "#14122a", "#ffd23f", 256, 56), depthTest: false }));
      tag.scale.set(2.2, 0.48, 1);
      tag.position.set(home.x, 2.25, home.z);
      this.cityGroup.add(p.root, tag);
      return { id: a.id, name: a.name, p, tag, home, x: home.x, z: home.z, t: i * 1.7 };
    });
  }
  /** a show this week at The Sanctuary: your artist on stage when you walk in */
  setShow(show: { name: string; look: PersonLook } | null) {
    this.showTonight = show;
  }
  setLevel(level: number) {
    this.o.level = level;
  }
  setFocus(kind: "booth" | "stage" | null) {
    if (!this.interior || !kind) {
      this.focus = null;
      return;
    }
    const f = this.interior.userData[kind] as THREE.Vector3 | undefined;
    this.focus = f ?? null;
  }

  /** Okada or car: get on. Payment is checked by the store before this is called. */
  mount(m: "okada" | "car") {
    this.mode = m;
    this.speed = 0;
    if (m === "car" && this.carState) {
      this.x = this.carState.x;
      this.z = this.carState.z;
      this.heading = this.carState.h;
      this.carMesh.visible = true;
    }
    this.bike.visible = m === "okada";
    this.player.ride(true);
    this.player.setVisible(m === "okada");
  }
  /** Get off the okada or out of the car (the car stays parked where you left it). */
  dismount(): { x: number; z: number; h: number } | null {
    const was = this.mode;
    this.mode = "foot";
    this.speed = 0;
    this.player.ride(false);
    this.player.setVisible(true);
    this.bike.visible = false;
    let parked: { x: number; z: number; h: number } | null = null;
    if (was === "car") {
      parked = { x: this.x, z: this.z, h: this.heading };
      this.carState = parked;
      this.carMesh.position.set(this.x, 0, this.z);
      this.carMesh.rotation.y = this.heading;
      this.carMesh.visible = true;
      // step out on the driver's side
      const sx = this.x - Math.cos(this.heading) * 1.6;
      const sz = this.z + Math.sin(this.heading) * 1.6;
      [this.x, this.z] = collide(sx, sz, 0.4, this.city.colliders);
    }
    return parked;
  }
  teleport(x: number, z: number, h: number) {
    [this.x, this.z] = collide(x, z, 0.4, this.city.colliders);
    this.heading = h;
    this.camYaw = h;
    this.camPos.set(this.x - Math.sin(h) * CAM.dist, CAM.height, this.z - Math.cos(h) * CAM.dist);
  }

  /** Walk through a door: a first-person room for that place. */
  enterInterior(id: PlaceId) {
    if (this.mode !== "foot") this.dismount();
    if (this.starsWanted > 0) this.o.onEscaped();
    this.outsideSpot = { x: this.x, z: this.z, h: this.heading };
    this.inside = id;
    this.cityGroup.visible = false;
    this.beam.visible = false;
    this.player.setVisible(false);
    for (const c of this.chasers) c.root.visible = false;
    this.buildInterior(id);
    this.x = 0;
    this.z = 3.2;
    this.heading = Math.PI;
    this.camYaw = Math.PI;
    this.camPitch = 0.02;
  }
  leaveInterior() {
    if (!this.inside) return;
    this.inside = null;
    this.focus = null;
    if (this.interior) {
      this.scene.remove(this.interior);
      this.interior.traverse((o) => {
        const m = o as THREE.Mesh;
        if (m.isMesh && m.geometry !== BOX && m.geometry !== CYL && m.geometry !== SPH) m.geometry.dispose();
      });
    }
    this.interior = null;
    this.interiorCrowd = [];
    this.cityGroup.visible = true;
    this.player.setVisible(true);
    for (const c of this.chasers) c.root.visible = true;
    const d = this.city.doors.find((x) => x.x === this.outsideSpot.x && x.z === this.outsideSpot.z);
    const h = d ? d.out : this.outsideSpot.h + Math.PI;
    this.teleport(this.outsideSpot.x + Math.sin(h) * 1.2, this.outsideSpot.z + Math.cos(h) * 1.2, h);
    this.camPitch = 0.12;
  }

  setHour(hour: number) {
    const night = hour >= 19 || hour < 6;
    const dusk = hour === 18 || hour === 6;
    const sky = night ? "#0b1630" : dusk ? "#f29a5c" : hour < 9 ? "#9fd3f2" : "#7cc4ef";
    this.scene.background = new THREE.Color(sky);
    this.scene.fog = new THREE.Fog(night ? "#0b1630" : dusk ? "#d98a5a" : "#cfd9d6", night ? 25 : 45, night ? 110 : 160);
    this.sun.intensity = night ? 0.45 : dusk ? 1.1 : 2.2;
    this.sun.color.set(dusk ? "#ffb070" : night ? "#8a9aff" : "#fff4dc");
    this.hemi.intensity = night ? 1.0 : dusk ? 0.9 : 1.15;
    this.hemi.color.set(night ? "#7080c8" : "#bfe3ff");
    this.hemi.groundColor.set(night ? "#4a3a30" : "#8a6a44");
    this.nightLight.intensity = night ? 40 : dusk ? 12 : 0;
    const ang = ((hour - 6) / 12) * Math.PI;
    this.sun.position.set(Math.cos(ang) * 60, Math.max(8, Math.sin(ang) * 70), 30);
    this.stars.visible = night;
    this.clouds.visible = !night && this.quality === "high";
    this.windowMat.color.set(night ? "#ffd98a" : "#2a3550");
    this.windowMat.emissive.set(night ? "#a87a2a" : "#000000");
    this.glowMat.color.set(night ? "#ffe08a" : "#d8d2b8");
    this.lampLights.forEach((l) => (l.visible = night && this.quality === "high"));
  }

  dispose() {
    this.disposed = true;
    cancelAnimationFrame(this.raf);
    window.removeEventListener("resize", this.resize);
    this.scene.traverse((o) => {
      const m = o as THREE.Mesh;
      if (m.isMesh) {
        m.geometry?.dispose();
        const mm = m.material as THREE.Material | THREE.Material[];
        (Array.isArray(mm) ? mm : [mm]).forEach((x) => {
          (x as THREE.MeshLambertMaterial).map?.dispose();
          x.dispose();
        });
      }
    });
    this.renderer.dispose();
  }

  // ───────── building the city ─────────

  private buildGround() {
    const g = new THREE.Mesh(new THREE.PlaneGeometry(EXTENT * 2 + 60, EXTENT * 2 + 60), lam("#ffffff", { map: groundTexture() }));
    g.rotation.x = -Math.PI / 2;
    g.receiveShadow = this.quality === "high";
    this.cityGroup.add(g);
    const b = new Batch();
    const road = lam("#4b4652");
    const kerb = lam("#b9b3a6");
    const dash = lam("#f2d14b");
    const L = EXTENT * 2 + 2;
    for (const r of ROADS) {
      b.add("road", road, BOX, at(r, 0.01, 0, 0, ROAD_W, 0.02, L));
      b.add("road", road, BOX, at(0, 0.012, r, 0, L, 0.02, ROAD_W));
      for (const s of [-1, 1]) {
        b.add("kerb", kerb, BOX, at(r + s * (ROAD_W / 2 + 0.6), 0.06, 0, 0, 1.2, 0.12, L));
        b.add("kerb", kerb, BOX, at(0, 0.065, r + s * (ROAD_W / 2 + 0.6), 0, L, 0.12, 1.2));
      }
      for (let d = -EXTENT; d < EXTENT; d += 6) {
        if (ROADS.some((q) => Math.abs(d - q) < ROAD_W / 2 + 1)) continue;
        b.add("dash", dash, BOX, at(r, 0.03, d, 0, 0.18, 0.01, 2.4));
        b.add("dash", dash, BOX, at(d, 0.031, r, 0, 2.4, 0.01, 0.18));
      }
    }
    // the plaza
    b.add("plaza", lam("#d8c9a8"), CYL, at(0, 0.02, 0, 0, 20, 0.04, 20));
    b.build(this.cityGroup, false);
    this.cityGroup.children.forEach((c) => ((c as THREE.Mesh).receiveShadow = this.quality === "high"));
  }

  private buildPlaces() {
    const b = new Batch();
    for (const d of this.city.doors) {
      const bx = d.building;
      const pl = PLACES.find((p) => p.id === d.id)!;
      const wall = lam(d.color);
      b.add(`wall-${d.id}`, wall, BOX, at(bx.x, bx.h / 2, bx.z, 0, bx.w, bx.h, bx.d));
      // roof parapet
      b.add("parapet", lam("#8b8176"), BOX, at(bx.x, bx.h + 0.25, bx.z, 0, bx.w + 0.3, 0.5, bx.d + 0.3));
      // door and sign on the road side
      const fx = Math.sin(d.out);
      const fz = Math.cos(d.out);
      const doorX = bx.x + fx * (fx ? bx.w / 2 : 0) + (fz ? 0 : 0);
      const doorZ = bx.z + fz * (fz ? bx.d / 2 : 0);
      b.add("door", lam("#3b2418"), BOX, at(doorX + fx * 0.05, 1.15, doorZ + fz * 0.05, d.out, 1.6, 2.3, 0.12));
      // windows with bars, two rows if tall
      const along = fz ? bx.w : bx.d;
      const rows = bx.h > 7 ? Math.floor((bx.h - 2) / 3) : 1;
      for (let row = 0; row < rows; row++)
        for (const s of [-1, 1]) {
          for (let k = 1; k <= Math.max(1, Math.floor(along / 8)); k++) {
            const off = s * (1.6 + k * 2.4);
            if (Math.abs(off) > along / 2 - 0.8) continue;
            const wx = doorX + (fz ? off : 0) + fx * 0.07;
            const wz = doorZ + (fx ? off : 0) + fz * 0.07;
            const wy = 1.5 + row * 3;
            b.add("win", this.windowMat, BOX, at(wx, wy, wz, d.out, 1.3, 1.1, 0.06));
            for (let bar = -1; bar <= 1; bar++) b.add("bars", lam("#e9e6df"), BOX, at(wx + (fz ? bar * 0.35 : 0) + fx * 0.04, wy, wz + (fx ? bar * 0.35 : 0) + fz * 0.04, d.out, 0.05, 1.1, 0.04));
          }
        }
      // signboard
      const sign = new THREE.Mesh(new THREE.PlaneGeometry(Math.min(along - 1, 8), 1.4), new THREE.MeshBasicMaterial({ map: textTexture([`${pl.icon} ${pl.name}`], d.id === "sanctuary" ? "#2a1e4a" : "#14122a", "#ffd23f", 512, 96) }));
      sign.position.set(doorX + fx * 0.12, Math.min(bx.h - 0.9, 3.4), doorZ + fz * 0.12);
      sign.rotation.y = d.out;
      this.cityGroup.add(sign);
      if (pl.minLevel > 0) sign.userData.lock = pl.minLevel;
      // a gutter down one corner
      b.add("gutter", lam("#6e6a64"), CYL, at(bx.x + bx.w / 2 - 0.1, bx.h / 2, bx.z + bx.d / 2 - 0.1, 0, 0.12, bx.h, 0.12));
    }
    b.build(this.cityGroup, this.quality === "high");
  }

  private buildHouses() {
    const b = new Batch();
    const zinc = lam("#ffffff", { map: zincTexture(), side: THREE.DoubleSide });
    for (const hs of this.city.houses) {
      const { x, z, w, d, h } = hs.box;
      b.add(`hw-${hs.wall}`, lam(hs.wall), BOX, at(x, h / 2, z, 0, w, h, d));
      // a painted band at the bottom
      b.add("band", lam("#7a6a5a"), BOX, at(x, 0.35, z, 0, w + 0.04, 0.7, d + 0.04));
      if (hs.roof === "zinc") {
        // gable roof: two sloped zinc sheets along the longer side
        const alongX = w >= d;
        const span = (alongX ? d : w) / 2 + 0.4;
        const slope = 0.5;
        const len = (alongX ? w : d) + 0.8;
        for (const s of [-1, 1]) {
          const m = alongX ? at(x, h + Math.sin(slope) * span * 0.5, z + (s * span * Math.cos(slope)) / 2, 0, len, 0.06, span * 1.05, s * slope) : at(x + (s * span * Math.cos(slope)) / 2, h + Math.sin(slope) * span * 0.5, z, 0, span * 1.05, 0.06, len, 0, -s * slope);
          b.add("zinc", zinc, BOX, m);
        }
      } else b.add("parapet", lam("#9a8f82"), BOX, at(x, h + 0.2, z, 0, w + 0.2, 0.4, d + 0.2));
      const fx = Math.sin(hs.facing);
      const fz = Math.cos(hs.facing);
      const fxX = x + fx * (w / 2 + 0.03);
      const fzZ = z + fz * (d / 2 + 0.03);
      b.add("door", lam("#4a3022"), BOX, at(fx ? fxX : x, 1.05, fz ? fzZ : z, hs.facing, 1.1, 2.1, 0.08));
      for (const s of [-1, 1]) {
        const wx = (fx ? fxX : x + s * w * 0.28) + fx * 0.02;
        const wz = (fz ? fzZ : z + s * d * 0.28) + fz * 0.02;
        b.add("win", this.windowMat, BOX, at(wx, 1.6, wz, hs.facing, 1, 0.9, 0.05));
        for (let bar = -1; bar <= 1; bar++) b.add("bars", lam("#e9e6df"), BOX, at(wx + (fz ? bar * 0.28 : 0) + fx * 0.03, 1.6, wz + (fx ? bar * 0.28 : 0) + fz * 0.03, hs.facing, 0.04, 0.9, 0.04));
        if (h > 5) b.add("win", this.windowMat, BOX, at(wx, 4.4, wz, hs.facing, 1, 0.9, 0.05));
      }
      if (hs.sign) {
        const sg = new THREE.Mesh(new THREE.PlaneGeometry(Math.min(Math.max(w, d) - 0.6, 5), 0.8), new THREE.MeshBasicMaterial({ map: textTexture([hs.sign], `hsl(${(hs.sign.length * 37) % 360}, 55%, 35%)`, "#fff", 384, 64) }));
        sg.position.set((fx ? fxX : x) + fx * 0.06, 2.65, (fz ? fzZ : z) + fz * 0.06);
        sg.rotation.y = hs.facing;
        this.cityGroup.add(sg);
      } else if (this.quality === "high") {
        // a show poster on the wall
        const poster = new THREE.Mesh(new THREE.PlaneGeometry(0.8, 1.1), new THREE.MeshBasicMaterial({ map: textTexture(["LIVE", "FRIDAY"], `hsl(${(x * 13 + z * 7 + 720) % 360}, 70%, 45%)`, "#fff", 96, 128) }));
        poster.position.set((fx ? fxX : x + w * 0.3) + fx * 0.05, 1.6, (fz ? fzZ : z + d * 0.3) + fz * 0.05);
        poster.rotation.y = hs.facing;
        this.cityGroup.add(poster);
      }
    }
    b.build(this.cityGroup, this.quality === "high");
  }

  private buildProps() {
    const b = new Batch();
    const metal = lam("#5c5a60");
    const wood = lam("#7a5232");
    const green = lam("#2f7a3a");
    let lights = 0;
    for (const p of this.city.props) {
      const { x, z } = p;
      switch (p.kind) {
        case "lamp": {
          b.add("metal", metal, CYL, at(x, 2.6, z, 0, 0.14, 5.2, 0.14));
          b.add("metal", metal, BOX, at(x - 0.6, 5.15, z - 0.6, Math.PI / 4, 1.8, 0.1, 0.1));
          const head = new THREE.Mesh(SPH, this.glowMat);
          head.scale.set(0.5, 0.25, 0.5);
          head.position.set(x - 1.2, 5.0, z - 1.2);
          this.cityGroup.add(head);
          this.lampHeads.push(head);
          if (this.quality === "high" && lights < 6) {
            const l = new THREE.PointLight("#ffcf7a", 30, 16, 1.6);
            l.position.set(x - 1.2, 4.6, z - 1.2);
            l.visible = false;
            this.cityGroup.add(l);
            this.lampLights.push(l);
            lights++;
          }
          break;
        }
        case "pole":
          b.add("wood", wood, CYL, at(x, 4, z, 0, 0.22, 8, 0.22));
          b.add("wood", wood, BOX, at(x, 7.3, z, 0, 2.2, 0.14, 0.14));
          b.add("metal", metal, CYL, at(x, 6.6, z, 0, 0.5, 0.7, 0.5)); // transformer
          break;
        case "palm": {
          b.add("trunk", lam("#8a6a44"), CYL, at(x, 3, z, 0, 0.32, 6, 0.32, 0.05));
          for (let i = 0; i < 7; i++) {
            const a = (i / 7) * Math.PI * 2;
            b.add("leaf", green, BOX, at(x + Math.sin(a) * 1.3, 5.9, z + Math.cos(a) * 1.3, a, 0.5, 0.05, 2.8, -0.45));
          }
          break;
        }
        case "stall": {
          // umbrella stall: pole, round umbrella in stripes, small table
          b.add("metal", metal, CYL, at(x, 1.2, z, 0, 0.06, 2.4, 0.06));
          b.add(`umb${Math.abs(Math.round(x + z)) % 3}`, lam(["#e2453c", "#2f6fd6", "#f2b632"][Math.abs(Math.round(x + z)) % 3]), CONE, at(x, 2.5, z, 0, 2.6, 0.6, 2.6));
          b.add("wood", wood, BOX, at(x, 0.45, z, 0, 1.2, 0.9, 0.8));
          break;
        }
        case "bin":
          b.add("bin", lam("#2f6b45"), CYL, at(x, 0.5, z, 0, 0.6, 1, 0.6));
          break;
        case "bench":
          b.add("wood", wood, BOX, at(x, 0.45, z, p.r ?? 0, 2.2, 0.1, 0.5));
          b.add("metal", metal, BOX, at(x, 0.22, z, p.r ?? 0, 2, 0.44, 0.1));
          break;
        case "kiosk":
        case "jobs":
        case "snack": {
          const col = p.kind === "kiosk" ? "#2f6f8f" : p.kind === "jobs" ? "#3a3354" : "#e0a04a";
          b.add(`k-${p.kind}`, lam(col), BOX, at(x, 1.1, z, 0, 1.8, 2.2, 1.6));
          b.add("roof", lam("#d94a3a"), BOX, at(x, 2.35, z, 0, 2.3, 0.15, 2.1));
          const sign = new THREE.Mesh(new THREE.PlaneGeometry(1.8, 0.5), new THREE.MeshBasicMaterial({ map: textTexture([p.kind === "kiosk" ? "📻 RADIO" : p.kind === "jobs" ? "📋 RUSH JOBS" : "🍩 PUFF-PUFF"], "#14122a", "#ffd23f", 256, 72) }));
          sign.position.set(x, 2.7, z + 0.9);
          this.cityGroup.add(sign);
          const sign2 = sign.clone();
          sign2.position.set(x, 2.7, z - 0.9);
          sign2.rotation.y = Math.PI;
          this.cityGroup.add(sign2);
          if (p.kind === "snack") {
            const seller = makePerson({ skin: "#5a3a26", hue: 330, outfit: "wrapper", head: "headtie", lite: this.quality === "low" });
            seller.root.position.set(x + 1.4, 0, z);
            seller.root.rotation.y = Math.PI / 2;
            this.cityGroup.add(seller.root);
            this.seated.push(seller);
            // a cooking pot with smoke
            b.add("pot", lam("#2a2a2a"), CYL, at(x - 1.4, 0.45, z + 0.4, 0, 0.7, 0.5, 0.7));
            this.smokeSource = { x: x - 1.4, z: z + 0.4 };
          }
          break;
        }
        case "okada": {
          const bike = this.buildBike();
          bike.position.set(x, 0, z);
          bike.rotation.y = Math.PI / 2;
          this.cityGroup.add(bike);
          const rider = makePerson({ skin: "#4a2e1e", hue: 120, outfit: "vest", head: "cap", lite: this.quality === "low" });
          rider.root.position.set(x + 1.2, 0, z + 0.5);
          rider.sit(true);
          this.cityGroup.add(rider.root);
          this.seated.push(rider);
          b.add("wood", wood, BOX, at(x + 1.2, 0.22, z + 0.5, 0, 0.5, 0.44, 0.5));
          break;
        }
        case "danfo_stop": {
          b.add("metal", metal, CYL, at(x, 1.4, z, 0, 0.1, 2.8, 0.1));
          const s = new THREE.Mesh(new THREE.PlaneGeometry(1.6, 0.6), new THREE.MeshBasicMaterial({ map: textTexture(["🚌 " + (p.label ?? "Bus stop")], "#f2c230", "#14122a", 256, 80), side: THREE.DoubleSide }));
          s.position.set(x, 2.9, z);
          this.cityGroup.add(s);
          b.add("shelter", lam("#3a6a8a"), BOX, at(x + 1.4, 2.3, z, 0, 2.2, 0.1, 3));
          b.add("metal", metal, BOX, at(x + 1.4, 1.15, z - 1.4, 0, 0.08, 2.3, 0.08));
          b.add("metal", metal, BOX, at(x + 1.4, 1.15, z + 1.4, 0, 0.08, 2.3, 0.08));
          break;
        }
        case "carlot": {
          b.add("lot", lam("#5a5560"), BOX, at(x, 0.03, z, 0, 16, 0.04, 18));
          const s = new THREE.Mesh(new THREE.PlaneGeometry(4, 0.9), new THREE.MeshBasicMaterial({ map: textTexture(["🚗 TOKUNBO CARS"], "#14122a", "#ffd23f", 384, 80), side: THREE.DoubleSide }));
          s.position.set(x - 7.5, 3, z);
          s.rotation.y = Math.PI / 2;
          this.cityGroup.add(s);
          b.add("metal", metal, CYL, at(x - 7.5, 1.3, z - 1.8, 0, 0.1, 2.6, 0.1));
          b.add("metal", metal, CYL, at(x - 7.5, 1.3, z + 1.8, 0, 0.1, 2.6, 0.1));
          for (const [ox, oz, col] of [
            [3, -5, "#e9e9e9"],
            [3, 5, "#2b2b2b"],
          ] as const) {
            const c = this.buildCar(col);
            c.position.set(x + ox, 0, z + oz);
            c.rotation.y = Math.PI / 2;
            this.cityGroup.add(c);
            this.city.colliders.push({ x: x + ox, z: z + oz, w: 4.2, d: 2, h: 1.6 });
          }
          break;
        }
        default:
          break;
      }
    }
    b.build(this.cityGroup, this.quality === "high");
  }
  private smokeSource: { x: number; z: number } | null = null;

  private buildStars(): THREE.Points {
    const n = 500;
    const pos = new Float32Array(n * 3);
    for (let i = 0; i < n; i++) {
      const a = Math.random() * Math.PI * 2;
      const e = Math.random() * 0.45 + 0.08;
      pos[i * 3] = Math.cos(a) * Math.cos(e) * 300;
      pos[i * 3 + 1] = Math.sin(e) * 300;
      pos[i * 3 + 2] = Math.sin(a) * Math.cos(e) * 300;
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute("position", new THREE.BufferAttribute(pos, 3));
    const p = new THREE.Points(g, new THREE.PointsMaterial({ color: "#ffffff", size: 1.4, sizeAttenuation: false, fog: false }));
    p.visible = false;
    this.scene.add(p);
    return p;
  }
  private buildClouds() {
    const m = new THREE.MeshLambertMaterial({ color: "#ffffff", transparent: true, opacity: 0.85, fog: false });
    for (let i = 0; i < 8; i++) {
      const c = new THREE.Group();
      for (let k = 0; k < 4; k++) {
        const s = new THREE.Mesh(SPH, m);
        s.scale.set(14 + Math.random() * 10, 5, 9);
        s.position.set(k * 9 - 13, Math.random() * 2, Math.random() * 4);
        c.add(s);
      }
      c.position.set((Math.random() - 0.5) * 300, 70 + Math.random() * 20, (Math.random() - 0.5) * 300);
      this.clouds.add(c);
    }
  }
  private buildFlag(): THREE.Mesh {
    // a green-white-green flag over Lagoon FM, waving
    const d = this.city.doors.find((x) => x.id === "radio")!;
    const c = document.createElement("canvas");
    c.width = 96;
    c.height = 48;
    const g = c.getContext("2d")!;
    g.fillStyle = "#008751";
    g.fillRect(0, 0, 32, 48);
    g.fillStyle = "#ffffff";
    g.fillRect(32, 0, 32, 48);
    g.fillStyle = "#008751";
    g.fillRect(64, 0, 32, 48);
    const tex = new THREE.CanvasTexture(c);
    tex.colorSpace = THREE.SRGBColorSpace;
    const flag = new THREE.Mesh(new THREE.PlaneGeometry(2.4, 1.2, 12, 1), new THREE.MeshLambertMaterial({ map: tex, side: THREE.DoubleSide }));
    const pole = new THREE.Mesh(CYL, lam("#d0d0d0"));
    pole.scale.set(0.08, 5, 0.08);
    pole.position.set(d.building.x, d.building.h + 2.5, d.building.z);
    flag.position.set(d.building.x + 1.2, d.building.h + 4.3, d.building.z);
    this.cityGroup.add(pole, flag);
    return flag;
  }

  private buildBike(): THREE.Group {
    const g = new THREE.Group();
    const tyre = lam("#1b1b1b");
    const body = lam("#c0392b");
    for (const z of [-0.65, 0.65]) {
      const w = new THREE.Mesh(new THREE.TorusGeometry(0.3, 0.08, 8, 16), tyre);
      w.position.set(0, 0.36, z);
      w.rotation.y = Math.PI / 2;
      g.add(w);
    }
    const frame = new THREE.Mesh(BOX, body);
    frame.scale.set(0.3, 0.35, 1.2);
    frame.position.set(0, 0.62, 0);
    const seat = new THREE.Mesh(BOX, lam("#222"));
    seat.scale.set(0.32, 0.1, 0.7);
    seat.position.set(0, 0.84, -0.15);
    const bar = new THREE.Mesh(BOX, lam("#888"));
    bar.scale.set(0.8, 0.05, 0.05);
    bar.position.set(0, 1.0, 0.55);
    g.add(frame, seat, bar);
    return g;
  }
  private buildCar(color: string): THREE.Group {
    const g = new THREE.Group();
    const body = new THREE.Mesh(BOX, lam(color));
    body.scale.set(1.8, 0.7, 4);
    body.position.y = 0.65;
    const cabin = new THREE.Mesh(BOX, lam(color));
    cabin.scale.set(1.6, 0.6, 2.1);
    cabin.position.set(0, 1.25, -0.2);
    const glass = new THREE.Mesh(BOX, lam("#28344a"));
    glass.scale.set(1.62, 0.45, 1.6);
    glass.position.set(0, 1.27, -0.2);
    g.add(body, cabin, glass);
    for (const [x, z] of [
      [-0.9, 1.3],
      [0.9, 1.3],
      [-0.9, -1.3],
      [0.9, -1.3],
    ]) {
      const w = new THREE.Mesh(CYL, lam("#1b1b1b"));
      w.scale.set(0.7, 0.3, 0.7);
      w.rotation.z = Math.PI / 2;
      w.position.set(x, 0.35, z);
      g.add(w);
    }
    for (const x of [-0.6, 0.6]) {
      const l = new THREE.Mesh(BOX, this.glowMat);
      l.scale.set(0.35, 0.18, 0.05);
      l.position.set(x, 0.75, 2.01);
      g.add(l);
    }
    g.traverse((o) => ((o as THREE.Mesh).castShadow = this.quality === "high"));
    return g;
  }
  private buildDanfo(): THREE.Group {
    const g = new THREE.Group();
    const yellow = lam("#f2c230");
    const body = new THREE.Mesh(BOX, yellow);
    body.scale.set(2, 1.9, 4.8);
    body.position.y = 1.25;
    const stripe = new THREE.Mesh(BOX, lam("#141414"));
    stripe.scale.set(2.02, 0.12, 4.82);
    stripe.position.y = 0.9;
    const stripe2 = stripe.clone();
    stripe2.position.y = 1.15;
    const win = new THREE.Mesh(BOX, this.windowMat);
    win.scale.set(2.04, 0.6, 3.8);
    win.position.set(0, 1.7, -0.2);
    const front = new THREE.Mesh(BOX, lam("#28344a"));
    front.scale.set(1.8, 0.7, 0.05);
    front.position.set(0, 1.65, 2.41);
    g.add(body, stripe, stripe2, win, front);
    for (const [x, z] of [
      [-1, 1.6],
      [1, 1.6],
      [-1, -1.6],
      [1, -1.6],
    ]) {
      const w = new THREE.Mesh(CYL, lam("#1b1b1b"));
      w.scale.set(0.8, 0.3, 0.8);
      w.rotation.z = Math.PI / 2;
      w.position.set(x, 0.4, z);
      g.add(w);
    }
    g.traverse((o) => ((o as THREE.Mesh).castShadow = this.quality === "high"));
    return g;
  }

  private buildCrowd() {
    let seed = 7;
    const r = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
    const n = this.quality === "high" ? 16 : 8;
    for (let i = 0; i < n; i++) {
      const p = makePerson(crowdLook(r, this.quality === "low" || i > 10));
      const axis = r() < 0.5 ? "x" : "z";
      const road = ROADS[Math.floor(r() * ROADS.length)];
      const line = road + (r() < 0.5 ? -1 : 1) * (ROAD_W / 2 + 1.3);
      const w: Walker = { p, axis, line, pos: (r() - 0.5) * EXTENT * 1.7, dir: r() < 0.5 ? 1 : -1, speed: 1.1 + r() * 0.6, pause: 0 };
      this.cityGroup.add(p.root);
      this.walkers.push(w);
    }
    // people on stools near the plaza and the stalls
    const spots: [number, number, number][] = [
      [-6.5, 5.6, 0],
      [-4.5, 5.6, 0],
      [5.5, 7, Math.PI],
    ];
    for (const [x, z, ry] of spots) {
      const p = makePerson({ ...crowdLook(r, this.quality === "low"), outfit: "kaftan" });
      p.sit(true);
      p.root.position.set(x, 0, z);
      p.root.rotation.y = ry;
      this.cityGroup.add(p.root);
      this.seated.push(p);
    }
  }
  private buildTraffic() {
    const n = this.quality === "high" ? 5 : 3;
    const loops = [loopPath(-16, -16, 16, 16, 2.4), loopPath(-48, -48, 48, 48, 2.4), loopPath(-48, -16, 16, 48, -2.4), loopPath(16, -48, 48, 16, -2.4), loopPath(-48, -48, -16, 16, 2.4)];
    for (let i = 0; i < n; i++) {
      const mesh = this.buildDanfo();
      this.cityGroup.add(mesh);
      this.danfos.push({ mesh, path: loops[i % loops.length], d: i * 40, speed: 8 + (i % 3) });
    }
  }
  private buildChickens() {
    for (let i = 0; i < 5; i++) {
      const g = new THREE.Group();
      const body = new THREE.Mesh(SPH, lam(i % 2 ? "#f4f1ea" : "#a3532d"));
      body.scale.set(0.3, 0.28, 0.4);
      body.position.y = 0.25;
      const head = new THREE.Mesh(SPH, lam("#f4f1ea"));
      head.scale.set(0.15, 0.17, 0.15);
      head.position.set(0, 0.45, 0.17);
      const comb = new THREE.Mesh(SPH, lam("#d22"));
      comb.scale.set(0.05, 0.08, 0.1);
      comb.position.set(0, 0.55, 0.17);
      g.add(body, head, comb);
      const x = 8 + Math.random() * 3;
      const z = -9 + Math.random() * 3;
      g.position.set(x, 0, z);
      this.cityGroup.add(g);
      this.chickens.push({ mesh: g, x, z, vx: 0, vz: 0 });
    }
  }
  private buildBall() {
    const tex = textTexture(["⚽"], "#ffffff", "#111", 64, 64);
    const mesh = new THREE.Mesh(new THREE.SphereGeometry(0.22, 14, 10), lam("#ffffff", { map: tex }));
    mesh.position.set(-3, 0.22, 2);
    mesh.castShadow = this.quality === "high";
    this.cityGroup.add(mesh);
    return { mesh, x: -3, z: 2, vx: 0, vz: 0 };
  }

  // ───────── interiors (first person) ─────────

  private buildInterior(id: PlaceId) {
    const g = new THREE.Group();
    const W = 10;
    const D = 9;
    const H = 3.4;
    const pal: Record<PlaceId, [string, string]> = {
      base: ["#d9b38c", "#6b4a32"],
      studio: ["#2c2742", "#3a3040"],
      hub: ["#dfe9f2", "#9aa6b2"],
      bar: ["#4a1f34", "#3a2a22"],
      radio: ["#1f4a5f", "#2a2a30"],
      mamaput: ["#f2d8a8", "#8a6a44"],
      law: ["#ece8dc", "#6e5a44"],
      bank: ["#e3eee8", "#5a6a62"],
      creator: ["#ffd6ea", "#c9b8d8"],
      sanctuary: ["#231a3e", "#1a1426"],
    };
    const [wallC, floorC] = pal[id];
    const wall = lam(wallC, { side: THREE.BackSide });
    const room = new THREE.Mesh(BOX, wall);
    room.scale.set(W, H, D);
    room.position.y = H / 2;
    g.add(room);
    const floor = new THREE.Mesh(new THREE.PlaneGeometry(W, D), lam(floorC));
    floor.rotation.x = -Math.PI / 2;
    floor.position.y = 0.01;
    floor.receiveShadow = true;
    g.add(floor);
    const light = new THREE.PointLight(id === "bar" || id === "sanctuary" || id === "studio" ? "#ff9ad8" : "#fff2d8", 26, 14, 1.4);
    light.position.set(0, H - 0.4, 0);
    g.add(light);
    g.add(new THREE.AmbientLight("#ffffff", id === "sanctuary" || id === "bar" || id === "studio" ? 0.5 : 1.0));
    const boxes: Box[] = [
      { x: 0, z: -D / 2 - 0.5, w: W, d: 1, h: H },
      { x: 0, z: D / 2 + 0.5, w: W, d: 1, h: H },
      { x: -W / 2 - 0.5, z: 0, w: 1, d: D, h: H },
      { x: W / 2 + 0.5, z: 0, w: 1, d: D, h: H },
    ];
    const add = (geo: THREE.BufferGeometry, color: string, x: number, y: number, z: number, sx: number, sy: number, sz: number, solid = true, mat?: THREE.Material) => {
      const m = new THREE.Mesh(geo, mat ?? lam(color));
      m.scale.set(sx, sy, sz);
      m.position.set(x, y, z);
      g.add(m);
      if (solid) boxes.push({ x, z, w: sx, d: sz, h: sy });
      return m;
    };
    const crowd: Person[] = [];
    const npc = (look: PersonLook, x: number, z: number, ry: number, pose: "sit" | "stand" | "dance" | "talk" = "stand") => {
      const p = makePerson(look);
      p.root.position.set(x, 0, z);
      p.root.rotation.y = ry;
      if (pose === "sit") p.sit(true);
      if (pose === "dance") p.dance(true);
      if (pose === "talk") p.talk(true);
      g.add(p.root);
      crowd.push(p);
      boxes.push({ x, z, w: 0.6, d: 0.6, h: 1.8 });
    };
    // the door you came in by, behind you
    add(BOX, "#3b2418", 0, 1.15, D / 2 - 0.05, 1.6, 2.3, 0.1, false);
    const sign = new THREE.Mesh(new THREE.PlaneGeometry(3, 0.6), new THREE.MeshBasicMaterial({ map: textTexture([`${PLACES.find((p) => p.id === id)!.icon} ${PLACES.find((p) => p.id === id)!.name}`], "#14122a", "#ffd23f", 384, 72) }));
    sign.position.set(0, H - 0.6, -D / 2 + 0.02);
    g.add(sign);

    if (id === "studio" || id === "base") {
      // mixing desk, two screens, speakers, the vocal booth with glass
      add(BOX, "#1d1b26", 0, 0.45, -1.2, 3, 0.9, 1);
      add(BOX, "#0e0e14", -0.6, 1.25, -1.5, 0.9, 0.55, 0.06, false, new THREE.MeshBasicMaterial({ color: "#2f7fd6" }));
      add(BOX, "#0e0e14", 0.6, 1.25, -1.5, 0.9, 0.55, 0.06, false, new THREE.MeshBasicMaterial({ color: "#8a3fd6" }));
      add(BOX, "#222", -1.9, 0.9, -1.4, 0.5, 1.8, 0.5);
      add(BOX, "#222", 1.9, 0.9, -1.4, 0.5, 1.8, 0.5);
      add(BOX, "#88aacc", 0, 1.3, -3.2, 3.2, 2.6, 0.06, false, new THREE.MeshLambertMaterial({ color: "#88aacc", transparent: true, opacity: 0.35 }));
      boxes.push({ x: 0, z: -3.2, w: 3.2, d: 0.2, h: 2.6 });
      add(CYL, "#333", 0, 0.8, -3.9, 0.06, 1.6, 0.06, false);
      add(SPH, "#555", 0, 1.65, -3.9, 0.16, 0.22, 0.16, false);
      add(BOX, "#5a3a5a", 3.6, 0.4, 2.5, 1.6, 0.8, 2.6); // sofa
      g.userData.booth = new THREE.Vector3(0, 1.5, -3.9);
      npc({ skin: "#5a3a26", hue: 260, outfit: "tee", head: "cap" }, 0.9, -0.3, Math.PI, "sit");
      npc({ skin: "#6b4430", hue: 20, outfit: "short", prop: "mic" }, 0, -3.7, 0, "talk");
    } else if (id === "bar" || id === "sanctuary") {
      const big = id === "sanctuary";
      const show = big ? this.showTonight : null;
      add(BOX, "#2a2030", 0, 0.4, -3.2, big ? 8 : 5, 0.8, 2.2);
      add(CYL, "#333", 0, 1.55, -3.4, 0.05, 1.5, 0.05, false);
      for (const x of [-2.5, 0, 2.5]) add(CONE, "#fff", x, H - 0.3, -2.8, 0.3, 0.4, 0.3, false, new THREE.MeshBasicMaterial({ color: ["#ff4fa0", "#4fd1ff", "#ffd23f"][Math.abs(x) % 3 ? 1 : 0] }));
      g.userData.stage = new THREE.Vector3(0, 1.6, -3.3);
      if (show) {
        // show night: your artist on stage under moving lights, a packed floor and a banner
        npc({ ...show.look, outfit: "kaftan", ankara: true, prop: "mic" }, 0, -3.1, 0, "dance");
        const banner = new THREE.Mesh(new THREE.PlaneGeometry(4.2, 0.66), new THREE.MeshBasicMaterial({ map: textTexture([`🎤 ${show.name} LIVE TONIGHT`], "#2a1e4a", "#ffd23f", 512, 80) }));
        banner.position.set(0, H - 0.35, -D / 2 + 0.05);
        g.add(banner);
        const beams = new THREE.Group();
        for (let k = 0; k < 4; k++) {
          const cone = new THREE.Mesh(new THREE.ConeGeometry(0.9, 3.2, 12, 1, true), new THREE.MeshBasicMaterial({ color: ["#ff4fa0", "#4fd1ff", "#ffd23f", "#7c5cff"][k], transparent: true, opacity: 0.18, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide }));
          cone.position.set(-3 + k * 2, H - 1.6, -2.6);
          beams.add(cone);
        }
        g.add(beams);
        g.userData.beams = beams;
        let sd = 99;
        const rr = () => ((sd = (sd * 16807) % 2147483647) / 2147483647);
        // a packed floor on both sides, with a clear line from the door to the stage
        const xs = [-3.6, -2.4, 2.4, 3.6];
        for (let k = 0; k < 8; k++) npc({ ...crowdLook(rr, k > 3) }, xs[k % 4], -1.6 + Math.floor(k / 4) * 1.5, Math.PI, "dance");
      } else npc({ skin: "#4a2e1e", hue: 300, outfit: "kaftan", ankara: true, prop: "mic" }, 0, -3.1, 0, "dance");
      const tables: [number, number][] = big
        ? [
            [-3, 0],
            [-1, 1],
            [1, 0],
            [3, 1],
            [-2, 2.5],
            [2, 2.5],
          ]
        : [
            [-2.5, 0.5],
            [2.5, 0.5],
            [0, 1.6],
          ];
      let seed = id.length * 13;
      const r = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
      if (!show) tables.forEach(([x, z], i) => {
        if (!big) add(CYL, "#6a4a2a", x, 0.5, z, 0.9, 1, 0.9);
        npc({ ...crowdLook(r, i > 2), lite: i > 2 }, x + (big ? 0 : 0.8), z + 0.3, Math.PI, big ? "dance" : "sit");
      });
      if (!big) add(BOX, "#4a2a1a", 4.2, 0.55, -1, 1.2, 1.1, 4); // the bar counter
    } else if (id === "radio") {
      add(BOX, "#22222a", 0, 0.45, -1.5, 3.2, 0.9, 1.2);
      add(CYL, "#333", -0.5, 1.1, -1.4, 0.04, 0.5, 0.04, false);
      add(BOX, "#c0392b", 0, 2.6, -4.2, 1.8, 0.5, 0.05, false, new THREE.MeshBasicMaterial({ map: textTexture(["ON AIR"], "#c0392b", "#fff", 192, 64) }));
      npc({ skin: "#5a3a26", hue: 190, outfit: "short", head: "none" }, -0.5, -2.4, 0, "sit");
      g.userData.stage = new THREE.Vector3(-0.5, 1.2, -2.4);
    } else if (id === "mamaput") {
      add(BOX, "#8a5a32", 0, 0.5, -2.8, 5, 1, 1);
      for (const x of [-1.6, 0, 1.6]) add(CYL, "#2a2a2a", x, 1.2, -2.8, 0.7, 0.45, 0.7, false);
      npc({ skin: "#4a2e1e", hue: 20, outfit: "wrapper", head: "headtie" }, 0, -3.7, 0, "talk");
      add(BOX, "#7a5232", -2, 0.4, 1.4, 3, 0.8, 0.8);
      npc({ skin: "#6b4430", hue: 90, outfit: "kaftan" }, -2.6, 2.1, Math.PI, "sit");
      npc({ skin: "#5a3a26", hue: 200, outfit: "tee", head: "cap" }, -1.4, 2.1, Math.PI, "sit");
      this.smokeSource = null;
    } else if (id === "hub") {
      for (const [x, z] of [
        [-2.5, -1.5],
        [0, -1.5],
        [2.5, -1.5],
      ]) {
        add(BOX, "#f2f2f2", x, 0.4, z, 1.8, 0.8, 1);
        add(BOX, "#222", x, 0.95, z - 0.2, 0.6, 0.35, 0.05, false, new THREE.MeshBasicMaterial({ color: "#2f7fd6" }));
        npc({ skin: "#5a3a26", hue: x * 40 + 200, outfit: "tee", head: x > 0 ? "beret" : "none" }, x, z + 0.8, Math.PI, "sit");
      }
    } else if (id === "law" || id === "bank") {
      add(BOX, id === "bank" ? "#2f5d50" : "#6e5a44", 0, 0.6, -2.2, 6, 1.2, 1);
      npc({ skin: "#4a2e1e", hue: 220, outfit: id === "bank" ? "short" : "kaftan", head: "none" }, 0, -3, 0, "talk");
      for (const x of [-2, 2]) add(BOX, "#3a3a3a", x, 0.25, 1.5, 0.6, 0.5, 0.6);
    } else if (id === "creator") {
      add(CYL, "#fff", 0, 1.6, -3.5, 1.2, 1.2, 0.08, false, new THREE.MeshBasicMaterial({ color: "#fff6d8" }));
      npc({ skin: "#6b4430", hue: 320, outfit: "short", head: "headtie" }, -0.8, -2.5, 0, "dance");
      npc({ skin: "#4a2e1e", hue: 160, outfit: "vest", head: "cap" }, 0.8, -2.5, 0, "dance");
      add(BOX, "#c9b8d8", 3.2, 0.4, 2, 1.6, 0.8, 2.6);
      g.userData.stage = new THREE.Vector3(0, 1.4, -2.5);
    }
    g.position.set(0, 0, 0);
    this.scene.add(g);
    this.interior = g;
    this.interiorBoxes = boxes;
    this.interiorCrowd = crowd;
  }

  // ───────── the loop ─────────

  private loop = (now: number) => {
    if (this.disposed) return;
    this.raf = requestAnimationFrame(this.loop);
    const dt = Math.min(0.1, (now - this.last) / 1000);
    // under a pop-up: draw a few frames a second only, to save battery
    if (this.paused && now - this.last < 250) return;
    this.last = now;
    this.t += dt;
    const a = performance.now();
    this.step(dt);
    const b = performance.now();
    this.renderer.render(this.scene, this.camera);
    const c = performance.now();
    this.ms.step += (b - a - this.ms.step) * 0.05;
    this.ms.draw += (c - b - this.ms.draw) * 0.05;
    this.measure(dt);
  };

  private measure(dt: number) {
    const f = this.fpsAcc;
    f.n++;
    f.time += dt;
    if (f.time >= 1) {
      f.fps = Math.round(f.n / f.time);
      f.n = 0;
      f.time = 0;
      f.checks++;
      // a slow phone: drop shadows and extra lights by itself (after the first seconds settle)
      if (!this.paused && f.checks >= 3 && f.checks <= 8 && f.fps < 32 && this.quality === "high") {
        this.quality = "low";
        this.renderer.shadowMap.enabled = false;
        this.sun.castShadow = false;
        this.renderer.setPixelRatio(1);
        this.lampLights.forEach((l) => (l.visible = false));
        this.clouds.visible = false;
        this.o.onSlow();
      }
    }
  }

  private step(dt: number) {
    const inp = this.input;
    const boxes = this.inside ? this.interiorBoxes : this.city.colliders;
    // camera turn (look buttons / drag)
    this.camYaw -= inp.look * dt * 2.2;
    this.camPitch = Math.max(-0.5, Math.min(0.7, this.camPitch + inp.pitch * dt * 1.4));

    if (this.mode === "foot") {
      const f = Math.max(-1, Math.min(1, inp.fwd));
      const rt = Math.max(-1, Math.min(1, inp.right));
      const mag = Math.min(1, Math.hypot(f, rt));
      const speed = SPEED.foot * mag * (this.inside ? 0.6 : 1);
      if (mag > 0.05) {
        // move relative to the camera: forward is where the camera looks
        const fx = Math.sin(this.camYaw);
        const fz = Math.cos(this.camYaw);
        const rx = -Math.cos(this.camYaw);
        const rz = Math.sin(this.camYaw);
        const mx = (fx * f + rx * rt) / mag;
        const mz = (fz * f + rz * rt) / mag;
        const want = Math.atan2(mx, mz);
        let dh = want - this.heading;
        dh = Math.atan2(Math.sin(dh), Math.cos(dh));
        this.heading += dh * Math.min(1, dt * 10);
        [this.x, this.z] = collide(this.x + mx * speed * dt, this.z + mz * speed * dt, 0.38, boxes);
      }
      this.speed = speed;
    } else {
      const max = SPEED[this.mode];
      const acc = inp.fwd > 0 ? 9 : inp.fwd < 0 ? -14 : -this.speed * 1.5;
      this.speed = Math.max(-max * 0.35, Math.min(max, this.speed + acc * dt));
      if (Math.abs(this.speed) < 0.05 && inp.fwd === 0) this.speed = 0;
      const steer = inp.right * dt * 1.9 * Math.min(1, Math.abs(this.speed) / 4) * Math.sign(this.speed || 1);
      this.heading -= steer;
      const nx = this.x + Math.sin(this.heading) * this.speed * dt;
      const nz = this.z + Math.cos(this.heading) * this.speed * dt;
      const [cx, cz] = collide(nx, nz, this.mode === "car" ? 1.1 : 0.6, boxes);
      if (Math.hypot(cx - nx, cz - nz) > 0.01) this.speed *= -0.25; // bumped into something
      this.x = cx;
      this.z = cz;
      // the camera swings back behind you when you're not looking around
      if (Math.abs(inp.look) < 0.01) {
        let d = this.heading - this.camYaw;
        d = Math.atan2(Math.sin(d), Math.cos(d));
        this.camYaw += d * Math.min(1, dt * 2.5);
      }
    }

    // the player's body
    this.player.root.position.set(this.x, this.mode === "okada" ? 0 : 0, this.z);
    this.player.root.rotation.y = this.heading;
    this.player.update(dt, this.mode === "foot" ? this.speed : 0, this.t);
    if (this.mode === "okada") {
      this.bike.position.set(this.x, 0, this.z);
      this.bike.rotation.y = this.heading;
      this.bike.rotation.z = -this.input.right * Math.min(1, Math.abs(this.speed) / 8) * 0.25;
    }
    if (this.mode === "car") {
      this.carMesh.position.set(this.x, 0, this.z);
      this.carMesh.rotation.y = this.heading;
    }

    if (!this.inside) this.stepCity(dt);
    else {
      for (const p of this.interiorCrowd) p.update(dt, 0, this.t);
      const beams = this.interior?.userData.beams as THREE.Group | undefined;
      beams?.children.forEach((b, k) => (b.rotation.z = Math.sin(this.t * 1.3 + k) * 0.5));
    }

    this.placeCamera(dt, boxes);
    this.report(dt);
  }

  private stepCity(dt: number) {
    const px = this.x;
    const pz = this.z;
    // walkers along the pavements: they turn their heads to watch you go by
    for (const w of this.walkers) {
      if (w.pause > 0) w.pause -= dt;
      else {
        w.pos += w.dir * w.speed * dt;
        if (Math.abs(w.pos) > EXTENT - 4) {
          w.dir = (w.dir * -1) as 1 | -1;
          w.pause = 1 + Math.random() * 2;
        }
      }
      const x = w.axis === "z" ? w.line : w.pos;
      const z = w.axis === "z" ? w.pos : w.line;
      const h = w.axis === "z" ? (w.dir > 0 ? 0 : Math.PI) : w.dir > 0 ? Math.PI / 2 : -Math.PI / 2;
      w.p.root.position.set(x, 0, z);
      w.p.root.rotation.y = h;
      const d = Math.hypot(px - x, pz - z);
      w.p.lookAt(d < 6 ? Math.atan2(px - x, pz - z) - h : null);
      w.p.update(dt, w.pause > 0 ? 0 : w.speed, this.t);
      // they step around you
      if (d < 0.9 && this.mode === "foot") w.pause = 0.8;
    }
    for (const s of this.seated) {
      const d = Math.hypot(px - s.root.position.x, pz - s.root.position.z);
      s.lookAt(d < 5 ? Math.atan2(px - s.root.position.x, pz - s.root.position.z) - s.root.rotation.y : null);
      s.talk(d < 2.6);
      s.update(dt, 0, this.t);
    }
    if (this.buskerP.root.visible) {
      const b = this.buskerP.root.position;
      const d = Math.hypot(px - b.x, pz - b.z);
      this.buskerP.lookAt(d < 6 ? Math.atan2(px - b.x, pz - b.z) - this.buskerP.root.rotation.y : null);
      this.buskerP.update(dt, 0, this.t);
    }

    // danfos drive their loops; one that hits you honks and pushes you aside
    this.honkCooldown -= dt;
    for (const dn of this.danfos) {
      dn.d += dn.speed * dt;
      const p = pointOn(dn.path, dn.d);
      dn.mesh.position.set(p.x, 0, p.z);
      dn.mesh.rotation.y = p.h;
      const lx = px - p.x;
      const lz = pz - p.z;
      const fwd = lx * Math.sin(p.h) + lz * Math.cos(p.h);
      const side = lx * Math.cos(p.h) - lz * Math.sin(p.h);
      if (Math.abs(fwd) < 2.8 && Math.abs(side) < 1.5 && this.mode !== "car") {
        const push = 1.6 - Math.abs(side);
        this.x += Math.cos(p.h) * push * Math.sign(side || 1);
        this.z -= Math.sin(p.h) * push * Math.sign(side || 1);
        if (this.honkCooldown <= 0) {
          this.honkCooldown = 3;
          this.o.onHonk();
        }
      } else if (Math.abs(fwd) < 3.2 && Math.abs(side) < 1.9 && this.mode === "car") this.speed *= -0.3;
    }

    // chickens scatter when you come close
    for (const c of this.chickens) {
      const dx = c.x - px;
      const dz = c.z - pz;
      const d = Math.hypot(dx, dz);
      if (d < 3.5) {
        c.vx += (dx / (d || 1)) * 14 * dt;
        c.vz += (dz / (d || 1)) * 14 * dt;
      } else if (Math.random() < dt * 0.4) {
        c.vx += (Math.random() - 0.5) * 1.5;
        c.vz += (Math.random() - 0.5) * 1.5;
      }
      c.vx *= 1 - dt * 2;
      c.vz *= 1 - dt * 2;
      [c.x, c.z] = collide(c.x + c.vx * dt, c.z + c.vz * dt, 0.25, this.city.colliders);
      c.mesh.position.set(c.x, Math.abs(Math.sin(this.t * 14)) * Math.min(0.12, Math.hypot(c.vx, c.vz) * 0.05), c.z);
      if (Math.hypot(c.vx, c.vz) > 0.2) c.mesh.rotation.y = Math.atan2(c.vx, c.vz);
    }

    // the football: kick it by walking into it
    const ball = this.ball;
    const bdx = ball.x - px;
    const bdz = ball.z - pz;
    const bd = Math.hypot(bdx, bdz);
    if (bd < 0.65) {
      const k = Math.max(3, this.speed * 1.6 + (this.mode !== "foot" ? 4 : 0));
      ball.vx = (bdx / (bd || 1)) * k;
      ball.vz = (bdz / (bd || 1)) * k;
    }
    ball.vx *= 1 - dt * 0.9;
    ball.vz *= 1 - dt * 0.9;
    const nbx = ball.x + ball.vx * dt;
    const nbz = ball.z + ball.vz * dt;
    const [cbx, cbz] = collide(nbx, nbz, 0.22, this.city.colliders);
    if (cbx !== nbx) ball.vx *= -0.6;
    if (cbz !== nbz) ball.vz *= -0.6;
    ball.x = cbx;
    ball.z = cbz;
    ball.mesh.position.set(ball.x, 0.22, ball.z);
    ball.mesh.rotation.x += ball.vz * dt * 4;
    ball.mesh.rotation.z -= ball.vx * dt * 4;

    // dust at your feet when you move fast, smoke from the cooking pot
    if (this.quality === "high" && Math.abs(this.speed) > 3 && Math.random() < dt * 14) this.puff(this.x, this.z, "#c8a979", 0.6);
    if (this.smokeSource && Math.random() < dt * 4) this.puff(this.smokeSource.x, this.smokeSource.z, "#bbbbbb", 2.2, true);
    for (const d of [...this.dust]) {
      d.life -= dt;
      d.m.position.y += dt * (d.m.userData.rise ?? 0.4);
      d.m.scale.multiplyScalar(1 + dt * 0.8);
      (d.m.material as THREE.MeshBasicMaterial).opacity = Math.max(0, d.life * 0.5);
      if (d.life <= 0) {
        this.cityGroup.remove(d.m);
        (d.m.material as THREE.Material).dispose();
        this.dust.splice(this.dust.indexOf(d), 1);
      }
    }

    // the flag waves
    const pos = this.flag.geometry.getAttribute("position") as THREE.BufferAttribute;
    for (let i = 0; i < pos.count; i++) {
      const x = pos.getX(i);
      pos.setZ(i, Math.sin(x * 2.4 + this.t * 5) * 0.14 * (x + 1.2));
    }
    pos.needsUpdate = true;
    this.clouds.children.forEach((c, i) => (c.position.x = ((c.position.x + dt * (1 + i * 0.2) + 160) % 320) - 160));

    // the four lamp lights follow you (cheaper than lighting every lamp)
    if (this.lampLights.length && this.lampLights[0].visible && Math.floor(this.t * 2) !== Math.floor((this.t - dt) * 2)) {
      const near = [...this.lampHeads].sort((a, b) => Math.hypot(a.position.x - px, a.position.z - pz) - Math.hypot(b.position.x - px, b.position.z - pz));
      this.lampLights.forEach((l, i) => near[i] && l.position.set(near[i].position.x, 4.6, near[i].position.z));
    }

    this.stepChasers(dt);
    this.stepCrew(dt);
  }

  private stepCrew(dt: number) {
    for (const c of this.crew) {
      c.t += dt;
      // stroll a few steps around their spot, pause, come back
      const tx = c.home.x + Math.sin(c.t * 0.35) * 1.4;
      const tz = c.home.z + Math.cos(c.t * 0.27) * 1.0;
      const dx = tx - c.x;
      const dz = tz - c.z;
      const d = Math.hypot(dx, dz);
      const near = Math.hypot(this.x - c.x, this.z - c.z);
      const sp = near < 3 ? 0 : Math.min(1.1, d * 2);
      if (sp > 0.05) {
        [c.x, c.z] = collide(c.x + (dx / (d || 1)) * sp * dt, c.z + (dz / (d || 1)) * sp * dt, 0.38, this.city.colliders);
        c.p.root.rotation.y = Math.atan2(dx, dz);
      } else if (near < 6) c.p.root.rotation.y = Math.atan2(this.x - c.x, this.z - c.z);
      c.p.root.position.set(c.x, 0, c.z);
      c.p.talk(near < 2.6);
      c.p.update(dt, sp, this.t);
      c.tag.position.set(c.x, 2.25, c.z);
      c.tag.visible = near < 22;
    }
  }

  private puff(x: number, z: number, color: string, life: number, rise = false) {
    if (this.dust.length > 30) return;
    const m = new THREE.Mesh(SPH, new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0.5, depthWrite: false }));
    m.scale.setScalar(rise ? 0.4 : 0.3);
    m.position.set(x + (Math.random() - 0.5) * 0.4, rise ? 1 : 0.15, z + (Math.random() - 0.5) * 0.4);
    m.userData.rise = rise ? 0.9 : 0.3;
    this.cityGroup.add(m);
    this.dust.push({ m, life });
  }

  private stepChasers(dt: number) {
    if (!this.chasers.length) return;
    let allFar = true;
    this.chasers.forEach((c, i) => {
      const p = this.chaserPos[i];
      const dx = this.x - p.x;
      const dz = this.z - p.z;
      const d = Math.hypot(dx, dz);
      const sp = 4.1 + i * 0.15;
      if (d > 1.2) [p.x, p.z] = collide(p.x + (dx / d) * sp * dt, p.z + (dz / d) * sp * dt, 0.38, this.city.colliders);
      c.root.position.set(p.x, 0, p.z);
      c.root.rotation.y = Math.atan2(dx, dz);
      c.update(dt, d > 1.2 ? sp : 0, this.t);
      if (d < 38) allFar = false;
      if (d < 1.4 && !this.caughtLock && this.mode === "foot") {
        this.caughtLock = true;
        this.o.onCaught();
      }
    });
    // camera flashes
    if (Math.random() < dt * 2 * this.chasers.length && this.quality === "high") {
      const c = this.chasers[Math.floor(Math.random() * this.chasers.length)];
      this.puff(c.root.position.x, c.root.position.z, "#ffffff", 0.15);
    }
    this.escapeTimer = allFar ? this.escapeTimer + dt : 0;
    if (this.escapeTimer > 5 && !this.caughtLock) {
      this.caughtLock = true;
      this.o.onEscaped();
    }
  }

  private effectiveView(): "first" | "third" {
    if (this.viewPref === "first") return "first";
    if (this.viewPref === "third") return this.inside ? "first" : "third";
    return this.inside ? "first" : "third";
  }

  private placeCamera(dt: number, boxes: Box[]) {
    const view = this.effectiveView();
    const cam = this.camera;
    if (view === "first") {
      const eye = this.mode === "foot" ? 1.62 : this.mode === "okada" ? 1.55 : 1.35;
      const yaw = this.camYaw;
      cam.position.set(this.x + Math.sin(this.heading) * 0.15, eye, this.z + Math.cos(this.heading) * 0.15);
      if (this.focus) {
        // big moment: face the booth or the stage
        const want = Math.atan2(this.focus.x - this.x, this.focus.z - this.z);
        let d = want - this.camYaw;
        d = Math.atan2(Math.sin(d), Math.cos(d));
        this.camYaw += d * Math.min(1, dt * 3);
        this.camPitch += (0.02 - this.camPitch) * Math.min(1, dt * 3);
      }
      V.set(cam.position.x + Math.sin(yaw) * Math.cos(this.camPitch), eye - Math.sin(this.camPitch), cam.position.z + Math.cos(yaw) * Math.cos(this.camPitch));
      cam.lookAt(V);
      this.player.setVisible(this.mode === "okada" ? false : false);
      if (this.mode === "car") this.carMesh.visible = true;
      this.camPos.copy(cam.position);
      return;
    }
    this.player.setVisible(this.mode !== "car");
    const chase = this.mode !== "foot";
    const dist = chase ? CAM.chase : CAM.dist;
    const hgt = (chase ? CAM.chaseH : CAM.height) + this.camPitch * 4;
    const tx = this.x;
    const tz = this.z;
    let cx = tx - Math.sin(this.camYaw) * dist;
    let cz = tz - Math.cos(this.camYaw) * dist;
    // never through a wall: pull in to the first wall between you and the camera
    const t = clearRay(tx, tz, cx, cz, hgt, boxes);
    const k = Math.max(0.3, t * 0.92);
    cx = tx + (cx - tx) * k;
    cz = tz + (cz - tz) * k;
    // a wall close behind you: lift the camera and look down over your shoulder instead
    V.set(cx, hgt + (1 - k) * 2.6, cz);
    this.camPos.lerp(V, Math.min(1, dt * 8));
    if (this.camPos.distanceTo(V) > 20) this.camPos.copy(V);
    cam.position.copy(this.camPos);
    cam.lookAt(tx, 1.4, tz);
    this.nightLight.position.set(this.x, 4.5, this.z);
    this.sun.position.set(this.x + 30, this.sun.position.y, this.z + 20);
    this.sun.target.position.set(this.x, 0, this.z);
  }

  private nearest(): Near | null {
    if (this.inside) return null;
    const px = this.x;
    const pz = this.z;
    if (this.mode !== "foot") return { kind: "getoff", label: this.mode === "car" ? "Get out" : "Get off", x: px, z: pz };
    let best: Near | null = null;
    let bd = Infinity;
    const consider = (n: Near, r = 2.6) => {
      const d = Math.hypot(n.x - px, n.z - pz);
      if (d < r && d < bd) {
        bd = d;
        best = n;
      }
    };
    for (const d of this.city.doors) {
      const pl = PLACES.find((p) => p.id === d.id)!;
      consider({ kind: "door", id: d.id, label: pl.minLevel > this.o.level ? `🔒 ${pl.name}` : d.id === "sanctuary" && this.showTonight ? `🎤 ${this.showTonight.name} live: go in` : `Enter ${pl.name}`, x: d.x, z: d.z }, 2.4);
    }
    for (const p of this.city.props) {
      if (p.kind === "okada") consider({ kind: "okada", label: "Ride okada", x: p.x, z: p.z });
      else if (p.kind === "danfo_stop") consider({ kind: "stop", id: p.label, label: `Danfo at ${p.label}`, x: p.x, z: p.z });
      else if (p.kind === "snack") consider({ kind: "snack", label: "Buy puff-puff", x: p.x, z: p.z }, 3);
      else if (p.kind === "jobs") consider({ kind: "jobs", label: "Rush jobs", x: p.x, z: p.z }, 3);
      else if (p.kind === "carlot" && !this.ownsCar) consider({ kind: "carlot", label: "Car lot", x: p.x - 2, z: p.z }, 4);
    }
    // a door you're standing at always wins over someone nearby
    if (best && (best as Near).kind === "door" && bd < 1.9) return best;
    for (const c of this.crew) consider({ kind: "artist", id: c.id, label: `Talk to ${c.name}`, x: c.x, z: c.z }, 2.4);
    if (this.buskerSpot !== null && this.buskerP.root.visible) consider({ kind: "busker", label: "Listen to the busker", x: this.buskerP.root.position.x, z: this.buskerP.root.position.z }, 3);
    if (this.ownsCar && this.carState && this.carMesh.visible) consider({ kind: "car", label: "Drive your car", x: this.carState.x, z: this.carState.z }, 3.2);
    return best;
  }

  private report(dt: number) {
    this.frameTimer += dt;
    if (this.frameTimer < 0.1) return;
    this.frameTimer = 0;
    const kiosk = this.city.props.find((p) => p.kind === "kiosk")!;
    this.o.onFrame({
      x: this.x,
      z: this.z,
      heading: this.heading,
      camYaw: this.camYaw,
      mode: this.mode,
      inside: this.inside,
      view: this.effectiveView(),
      near: this.nearest(),
      nearKiosk: !this.inside && Math.hypot(kiosk.x - this.x, kiosk.z - this.z) < 7,
      fps: this.fpsAcc.fps,
      ms: { step: Math.round(this.ms.step * 10) / 10, draw: Math.round(this.ms.draw * 10) / 10 },
      chasers: this.chaserPos.map((c) => ({ ...c })),
    });
  }
}

/** Can this phone draw 3D at all? */
export function webglOk(): boolean {
  try {
    const c = document.createElement("canvas");
    return !!(c.getContext("webgl2") || c.getContext("webgl"));
  } catch {
    return false;
  }
}
