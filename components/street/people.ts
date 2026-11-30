/**
 * People built in code from rounded shapes (no model files): bending elbows and knees, a walk cycle with
 * body bob, breathing, head turns, a seated pose and a talking gesture. Outfits: tee, short sleeves, vest,
 * kaftan, wrapper, with cap, headtie or beret, and ankara print. A lighter version (fewer parts) for crowds.
 * Shapes and materials are shared between people so a crowd stays cheap.
 */
import * as THREE from "three";

export type Outfit = "tee" | "short" | "vest" | "kaftan" | "wrapper";
export type Headwear = "none" | "cap" | "headtie" | "beret";

export interface PersonLook {
  skin: string;
  hue: number; // outfit colour 0-360
  hair?: number;
  outfit?: Outfit;
  head?: Headwear;
  ankara?: boolean;
  lite?: boolean;
  prop?: "camera" | "guitar" | "mic" | "none";
}

export interface Person {
  root: THREE.Group;
  /** walking speed in m/s (0 = idle); phase advances inside */
  update(dt: number, speed: number, t: number): void;
  sit(on: boolean): void;
  ride(on: boolean): void;
  talk(on: boolean): void;
  dance(on: boolean): void;
  lookAt(yaw: number | null): void;
  setVisible(v: boolean): void;
}

const geo = {
  limb: new THREE.CapsuleGeometry(0.065, 0.3, 3, 8),
  limbLite: new THREE.CapsuleGeometry(0.07, 0.62, 2, 6),
  arm: new THREE.CapsuleGeometry(0.05, 0.24, 3, 8),
  armLite: new THREE.CapsuleGeometry(0.05, 0.5, 2, 6),
  torso: new THREE.CapsuleGeometry(0.17, 0.38, 4, 10),
  head: new THREE.SphereGeometry(0.13, 14, 12),
  hair: new THREE.SphereGeometry(0.135, 12, 8, 0, Math.PI * 2, 0, Math.PI / 2),
  kaftan: new THREE.CylinderGeometry(0.19, 0.3, 0.85, 12, 1, true),
  wrapper: new THREE.CylinderGeometry(0.2, 0.24, 0.72, 12, 1, true),
  cap: new THREE.SphereGeometry(0.14, 12, 6, 0, Math.PI * 2, 0, Math.PI / 2),
  brim: new THREE.CylinderGeometry(0.12, 0.12, 0.015, 10, 1, false, -Math.PI / 2, Math.PI),
  headtie: new THREE.TorusKnotGeometry(0.08, 0.045, 32, 6, 2, 3),
  beret: new THREE.SphereGeometry(0.15, 12, 6),
  foot: new THREE.BoxGeometry(0.1, 0.07, 0.22),
  camera: new THREE.BoxGeometry(0.16, 0.11, 0.1),
  lens: new THREE.CylinderGeometry(0.04, 0.04, 0.1, 10),
  guitar: new THREE.BoxGeometry(0.32, 0.42, 0.08),
  neck: new THREE.BoxGeometry(0.05, 0.45, 0.04),
  mic: new THREE.CylinderGeometry(0.02, 0.02, 0.2, 6),
  eye: new THREE.SphereGeometry(0.018, 6, 6),
};

const mats = new Map<string, THREE.Material>();
function mat(color: string, opts: { map?: THREE.Texture; side?: THREE.Side; emissive?: string } = {}) {
  const key = `${color}|${opts.map?.uuid ?? ""}|${opts.side ?? ""}|${opts.emissive ?? ""}`;
  let m = mats.get(key);
  if (!m) {
    m = new THREE.MeshLambertMaterial({ color, map: opts.map, side: opts.side, emissive: opts.emissive ?? "#000000" });
    mats.set(key, m);
  }
  return m;
}

const prints = new Map<number, THREE.Texture>();
/** A simple ankara-style print drawn on a canvas (circles and diamonds in two colours). */
function ankara(hue: number): THREE.Texture {
  const h = Math.round(hue / 30) * 30;
  let t = prints.get(h);
  if (t) return t;
  const c = document.createElement("canvas");
  c.width = c.height = 64;
  const g = c.getContext("2d")!;
  g.fillStyle = `hsl(${h}, 70%, 45%)`;
  g.fillRect(0, 0, 64, 64);
  for (let y = 0; y < 4; y++)
    for (let x = 0; x < 4; x++) {
      g.fillStyle = (x + y) % 2 ? `hsl(${(h + 150) % 360}, 80%, 55%)` : "#f6d14b";
      g.beginPath();
      g.arc(x * 16 + 8, y * 16 + 8, 5, 0, Math.PI * 2);
      g.fill();
      g.strokeStyle = "#1b1b2b";
      g.lineWidth = 1.5;
      g.strokeRect(x * 16 + 3, y * 16 + 3, 10, 10);
    }
  t = new THREE.CanvasTexture(c);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.repeat.set(2, 2);
  t.colorSpace = THREE.SRGBColorSpace;
  prints.set(h, t);
  return t;
}

const HAIR = ["#141018", "#2a1a12", "#3b2a20", "#141018", "#5a3a22", "#0e0e10"];

export function makePerson(look: PersonLook): Person {
  const lite = !!look.lite;
  const outfit = look.outfit ?? "tee";
  const skin = mat(look.skin);
  const cloth = look.ankara ? mat("#ffffff", { map: ankara(look.hue) }) : mat(`hsl(${look.hue}, 60%, 50%)`);
  const clothDark = mat(`hsl(${look.hue}, 45%, 30%)`);
  const trousers = outfit === "wrapper" ? skin : mat(outfit === "kaftan" ? `hsl(${look.hue}, 40%, 35%)` : "#2b2546");
  const sleeve = outfit === "vest" ? skin : cloth;
  const shoe = mat("#1d1a24");

  const root = new THREE.Group();
  const body = new THREE.Group(); // bobs while walking
  root.add(body);
  const hips = new THREE.Group();
  hips.position.y = 0.92;
  body.add(hips);

  const torso = new THREE.Mesh(geo.torso, cloth);
  torso.position.y = 0.36;
  hips.add(torso);
  if (outfit === "kaftan") {
    const k = new THREE.Mesh(geo.kaftan, mat(look.ankara ? "#ffffff" : `hsl(${look.hue}, 60%, 50%)`, { map: look.ankara ? ankara(look.hue) : undefined, side: THREE.DoubleSide }));
    k.position.y = -0.18;
    hips.add(k);
  }
  if (outfit === "wrapper") {
    const w = new THREE.Mesh(geo.wrapper, mat("#ffffff", { map: ankara(look.hue + 90), side: THREE.DoubleSide }));
    w.position.y = -0.38;
    hips.add(w);
  }

  const neck = new THREE.Group();
  neck.position.y = 0.66;
  hips.add(neck);
  const head = new THREE.Mesh(geo.head, skin);
  head.position.y = 0.06;
  neck.add(head);
  if (!lite) {
    for (const s of [-1, 1]) {
      const e = new THREE.Mesh(geo.eye, mat("#120c18"));
      e.position.set(s * 0.045, 0.08, 0.115);
      neck.add(e);
    }
  }
  const hw = look.head ?? "none";
  if (hw === "none") {
    const hair = new THREE.Mesh(geo.hair, mat(HAIR[(look.hair ?? 0) % HAIR.length]));
    hair.position.y = 0.075;
    neck.add(hair);
  } else if (hw === "cap") {
    const cap = new THREE.Mesh(geo.cap, clothDark);
    cap.position.y = 0.08;
    const brim = new THREE.Mesh(geo.brim, clothDark);
    brim.position.set(0, 0.085, 0.1);
    neck.add(cap, brim);
  } else if (hw === "headtie") {
    const t = new THREE.Mesh(geo.headtie, mat("#ffffff", { map: ankara(look.hue + 60) }));
    t.position.y = 0.16;
    t.scale.set(1.3, 0.9, 1.2);
    neck.add(t);
  } else {
    const b = new THREE.Mesh(geo.beret, mat(`hsl(${(look.hue + 200) % 360}, 50%, 30%)`));
    b.position.set(0.02, 0.15, 0);
    b.scale.set(1.1, 0.35, 1.1);
    neck.add(b);
  }

  type Limb = { upper: THREE.Group; lower: THREE.Group };
  const limb = (x: number, y: number, isArm: boolean, parent: THREE.Object3D): Limb => {
    const upper = new THREE.Group();
    upper.position.set(x, y, 0);
    parent.add(upper);
    if (lite) {
      const m = new THREE.Mesh(isArm ? geo.armLite : geo.limbLite, isArm ? sleeve : trousers);
      m.position.y = isArm ? -0.3 : -0.42;
      upper.add(m);
      return { upper, lower: new THREE.Group() };
    }
    const um = new THREE.Mesh(isArm ? geo.arm : geo.limb, isArm ? (outfit === "short" || outfit === "vest" ? (outfit === "vest" ? skin : cloth) : cloth) : trousers);
    um.position.y = isArm ? -0.15 : -0.21;
    upper.add(um);
    const lower = new THREE.Group();
    lower.position.y = isArm ? -0.3 : -0.43;
    upper.add(lower);
    const lm = new THREE.Mesh(isArm ? geo.arm : geo.limb, isArm ? (outfit === "tee" || outfit === "kaftan" ? skin : skin) : outfit === "wrapper" ? skin : trousers);
    lm.position.y = isArm ? -0.14 : -0.21;
    lower.add(lm);
    if (!isArm) {
      const f = new THREE.Mesh(geo.foot, shoe);
      f.position.set(0, -0.44, 0.05);
      lower.add(f);
    }
    return { upper, lower };
  };
  const lArm = limb(0.24, 0.55, true, hips);
  const rArm = limb(-0.24, 0.55, true, hips);
  const lLeg = limb(0.1, 0, false, hips);
  const rLeg = limb(-0.1, 0, false, hips);

  // things people carry
  if (look.prop === "camera") {
    const cam = new THREE.Mesh(geo.camera, mat("#1a1a1a"));
    const lens = new THREE.Mesh(geo.lens, mat("#333"));
    lens.rotation.x = Math.PI / 2;
    lens.position.z = 0.08;
    cam.add(lens);
    cam.position.set(0, -0.3, 0.12);
    rArm.lower.add(cam);
  } else if (look.prop === "guitar") {
    const g = new THREE.Mesh(geo.guitar, mat("#a0642a"));
    const n = new THREE.Mesh(geo.neck, mat("#3a2414"));
    n.position.y = 0.4;
    g.add(n);
    g.position.set(0, 0.25, 0.22);
    g.rotation.z = -0.9;
    hips.add(g);
  } else if (look.prop === "mic") {
    const m = new THREE.Mesh(geo.mic, mat("#222"));
    m.position.set(0, -0.28, 0.04);
    rArm.lower.add(m);
  }

  root.traverse((o) => {
    if ((o as THREE.Mesh).isMesh) o.castShadow = !lite;
  });

  let phase = Math.random() * 6;
  let seated = false;
  let riding = false;
  let talking = false;
  let dancing = false;
  let headYaw: number | null = null;

  return {
    root,
    sit(on) {
      seated = on;
    },
    ride(on) {
      riding = on;
    },
    talk(on) {
      talking = on;
    },
    dance(on) {
      dancing = on;
    },
    lookAt(yaw) {
      headYaw = yaw;
    },
    setVisible(v) {
      root.visible = v;
    },
    update(dt, speed, t) {
      const moving = speed > 0.2 && !seated && !riding;
      phase += dt * (moving ? 2.6 + speed * 1.1 : 0);
      const s = Math.sin(phase);
      const amp = moving ? Math.min(1, speed / 4) : 0;
      if (seated || riding) {
        hips.position.y = riding ? 0.78 : 0.48;
        lLeg.upper.rotation.x = rLeg.upper.rotation.x = -1.45;
        lLeg.lower.rotation.x = rLeg.lower.rotation.x = riding ? 1.2 : 1.5;
        lLeg.upper.rotation.z = riding ? 0.25 : 0;
        rLeg.upper.rotation.z = riding ? -0.25 : 0;
        lArm.upper.rotation.x = rArm.upper.rotation.x = riding ? -1.1 : -0.3;
        lArm.lower.rotation.x = rArm.lower.rotation.x = riding ? -0.2 : -0.9;
        body.position.y = 0;
      } else {
        hips.position.y = 0.92;
        lLeg.upper.rotation.z = rLeg.upper.rotation.z = 0;
        lLeg.upper.rotation.x = s * 0.55 * amp;
        rLeg.upper.rotation.x = -s * 0.55 * amp;
        // knees bend on the back swing
        lLeg.lower.rotation.x = Math.max(0, -Math.cos(phase)) * 0.9 * amp + 0.05;
        rLeg.lower.rotation.x = Math.max(0, Math.cos(phase)) * 0.9 * amp + 0.05;
        lArm.upper.rotation.x = -s * 0.5 * amp;
        rArm.upper.rotation.x = s * 0.5 * amp;
        lArm.lower.rotation.x = rArm.lower.rotation.x = -0.25 - 0.35 * amp;
        body.position.y = Math.abs(Math.cos(phase)) * 0.045 * amp;
      }
      // breathing when still
      torso.scale.y = 1 + Math.sin(t * 2.1 + phase) * 0.012;
      // talking: one hand gestures
      if (talking && !moving) {
        rArm.upper.rotation.x = -0.9 + Math.sin(t * 5) * 0.25;
        rArm.upper.rotation.z = -0.2;
        rArm.lower.rotation.x = -1.0 + Math.sin(t * 7) * 0.2;
      } else rArm.upper.rotation.z = 0;
      if (dancing && !moving) {
        lArm.upper.rotation.x = -2.2 + Math.sin(t * 6) * 0.4;
        rArm.upper.rotation.x = -2.2 + Math.cos(t * 6) * 0.4;
        body.position.y = Math.abs(Math.sin(t * 6)) * 0.06;
        hips.rotation.y = Math.sin(t * 3) * 0.3;
      } else hips.rotation.y = 0;
      if (look.prop === "camera" && !moving) {
        rArm.upper.rotation.x = -1.5;
        rArm.lower.rotation.x = -0.6;
      }
      if (look.prop === "guitar") {
        rArm.upper.rotation.x = -0.6;
        rArm.lower.rotation.x = -0.9 + Math.sin(t * 9) * 0.25;
      }
      // turn the head towards someone (the player), within limits
      const target = headYaw === null ? 0 : Math.max(-1.1, Math.min(1.1, headYaw));
      neck.rotation.y += (target - neck.rotation.y) * Math.min(1, dt * 4);
    },
  };
}

/** Random-but-repeatable outfit for a crowd member. */
export function crowdLook(r: () => number, lite: boolean): PersonLook {
  const SK = ["#5a3a26", "#6b4430", "#7d5236", "#4a2e1e", "#8a5a3c", "#3c2418"];
  const pick = <T,>(a: T[]) => a[Math.floor(r() * a.length)];
  const outfit = pick<Outfit>(["tee", "short", "vest", "kaftan", "wrapper", "tee", "short"]);
  return {
    skin: pick(SK),
    hue: Math.floor(r() * 360),
    hair: Math.floor(r() * 5),
    outfit,
    head: outfit === "wrapper" ? pick<Headwear>(["headtie", "headtie", "none"]) : pick<Headwear>(["none", "none", "cap", "beret"]),
    ankara: r() < 0.35,
    lite,
  };
}
