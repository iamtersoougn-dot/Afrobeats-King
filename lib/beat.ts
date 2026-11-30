"use client";

/**
 * A generated background beat for each genre (no audio files to download): kick, clap, shaker, bass and chord
 * stabs drawn with the Web Audio API on a 16-step grid, scheduled a little ahead so it stays in time on slow phones.
 * Quiet by design (it sits under the game), stops when the tab is hidden, switch in Settings → Music.
 */
import type { Genre } from "./game/types";

type Pattern = {
  bpm: number;
  kick: string; // 16 steps, x = hit
  clap: string;
  hat: string; // x = hit, X = accent
  bass: (number | null)[]; // semitones from the root per step (null = rest)
  slide?: boolean; // amapiano log drum / drill 808 glide
  chords: [number, number[]][]; // [step, semitones]
  root: number; // Hz
  swing: number; // 0..0.3
  chordWave: OscillatorType;
};

const _ = null;
const PATTERNS: Record<Genre, Pattern> = {
  afrobeats: { bpm: 104, kick: "x..x..x...x..x..", clap: "....x.......x...", hat: "xXxxxXxxxXxxxXxx", bass: [0, _, _, 0, _, _, 3, _, _, _, 5, _, 3, _, _, _], chords: [[0, [0, 3, 7, 10]], [6, [0, 3, 7, 10]], [8, [5, 9, 12, 15]], [14, [5, 9, 12, 15]]], root: 82.4, swing: 0.12, chordWave: "triangle" },
  amapiano: { bpm: 112, kick: "x...x...x...x...", clap: "........x.......", hat: "..x...x...x...xx", bass: [0, _, _, 0, _, _, 7, _, _, _, 5, _, _, 3, _, _], slide: true, chords: [[2, [0, 4, 7, 11]], [7, [0, 4, 7, 11]], [10, [-3, 0, 4, 7]]], root: 55, swing: 0.18, chordWave: "sine" },
  streethop: { bpm: 100, kick: "x.....x.x.....x.", clap: "....x.......x...", hat: "x.x.x.x.x.x.xxx.", bass: [0, _, _, _, _, _, 0, _, 3, _, _, _, _, _, 5, _], chords: [[0, [0, 3, 7]], [8, [-2, 2, 5]]], root: 73.4, swing: 0.08, chordWave: "square" },
  afrorb: { bpm: 90, kick: "x......x..x.....", clap: "....x.......x...", hat: "x.x.x.x.x.x.x.x.", bass: [0, _, _, _, _, _, _, 0, _, _, 5, _, _, _, _, _], chords: [[0, [0, 4, 7, 11, 14]], [8, [5, 9, 12, 16]]], root: 65.4, swing: 0.15, chordWave: "sine" },
  alte: { bpm: 96, kick: "x.......x..x....", clap: "....x.......x...", hat: ".x.x.x.x.x.x.x.x", bass: [0, _, _, _, 7, _, _, _, 10, _, _, _, 5, _, _, _], chords: [[0, [0, 3, 7, 14]], [4, [0, 3, 7, 14]], [8, [-4, 0, 3, 10]], [12, [-4, 0, 3, 10]]], root: 69.3, swing: 0.1, chordWave: "triangle" },
  gospel: { bpm: 100, kick: "x.......x.......", clap: "....x.......x...", hat: "x.x.x.x.x.x.x.x.", bass: [0, _, _, _, 4, _, _, _, 5, _, _, _, 7, _, _, _], chords: [[0, [0, 4, 7, 12]], [4, [0, 4, 7, 12]], [8, [5, 9, 12, 17]], [12, [7, 11, 14, 19]]], root: 87.3, swing: 0.1, chordWave: "square" },
  drill: { bpm: 140, kick: "x.........x.....", clap: "........x.......", hat: "x.x.x.xxx.x.x.xx", bass: [0, _, _, _, _, _, _, _, _, _, 1, _, _, _, -2, _], slide: true, chords: [[0, [0, 3, 6]], [8, [-1, 2, 6]]], root: 49, swing: 0, chordWave: "sawtooth" },
};

let ctx: AudioContext | null = null;
let master: GainNode | null = null;
let noise: AudioBuffer | null = null;
let timer = 0;
let step = 0;
let nextAt = 0;
let current: Genre | null = null;
let wanted: Genre | null = null;
let enabled = true;
let unlocked = false;

function audio() {
  if (typeof window === "undefined") return null;
  if (!ctx) {
    const C = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    if (!C) return null;
    ctx = new C();
    master = ctx.createGain();
    master.gain.value = 0.16;
    const comp = ctx.createDynamicsCompressor();
    master.connect(comp).connect(ctx.destination);
    noise = ctx.createBuffer(1, ctx.sampleRate * 0.5, ctx.sampleRate);
    const d = noise.getChannelData(0);
    for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
  }
  return ctx;
}

function kick(t: number) {
  const a = ctx!;
  const o = a.createOscillator();
  const g = a.createGain();
  o.frequency.setValueAtTime(140, t);
  o.frequency.exponentialRampToValueAtTime(45, t + 0.14);
  g.gain.setValueAtTime(0.9, t);
  g.gain.exponentialRampToValueAtTime(0.001, t + 0.3);
  o.connect(g).connect(master!);
  o.start(t);
  o.stop(t + 0.32);
}
function hiss(t: number, dur: number, freq: number, vol: number, type: BiquadFilterType) {
  const a = ctx!;
  const s = a.createBufferSource();
  s.buffer = noise;
  const f = a.createBiquadFilter();
  f.type = type;
  f.frequency.value = freq;
  const g = a.createGain();
  g.gain.setValueAtTime(vol, t);
  g.gain.exponentialRampToValueAtTime(0.001, t + dur);
  s.connect(f).connect(g).connect(master!);
  s.start(t);
  s.stop(t + dur + 0.02);
}
function note(t: number, hz: number, dur: number, wave: OscillatorType, vol: number, slideTo?: number) {
  const a = ctx!;
  const o = a.createOscillator();
  const f = a.createBiquadFilter();
  f.type = "lowpass";
  f.frequency.value = wave === "sine" ? 4000 : 1400;
  const g = a.createGain();
  o.type = wave;
  o.frequency.setValueAtTime(hz, t);
  if (slideTo) o.frequency.exponentialRampToValueAtTime(slideTo, t + dur * 0.6);
  g.gain.setValueAtTime(0.0001, t);
  g.gain.exponentialRampToValueAtTime(vol, t + 0.012);
  g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
  o.connect(f).connect(g).connect(master!);
  o.start(t);
  o.stop(t + dur + 0.02);
}
const st = (root: number, semis: number) => root * Math.pow(2, semis / 12);

function schedule() {
  const a = ctx;
  if (!a || !current) return;
  const p = PATTERNS[current];
  const sixteenth = 60 / p.bpm / 4;
  while (nextAt < a.currentTime + 0.12) {
    const i = step % 16;
    const t = nextAt + (i % 2 ? p.swing * sixteenth : 0);
    if (p.kick[i] === "x") kick(t);
    if (p.clap[i] === "x") hiss(t, 0.16, 1500, 0.5, "bandpass");
    if (p.hat[i] !== ".") hiss(t, 0.04, 7000, p.hat[i] === "X" ? 0.22 : 0.12, "highpass");
    const b = p.bass[i];
    if (b !== null && b !== undefined) note(t, st(p.root, b), sixteenth * 2.6, p.slide ? "sine" : "triangle", 0.5, p.slide ? st(p.root, b - 5) : undefined);
    for (const [at, chord] of p.chords) if (at === i) chord.forEach((c) => note(t, st(p.root * 4, c), sixteenth * 1.6, p.chordWave, 0.045));
    step++;
    nextAt += sixteenth;
  }
}

function start(g: Genre) {
  const a = audio();
  if (!a) return;
  if (a.state === "suspended") a.resume().catch(() => {});
  if (current === g && timer) return;
  current = g;
  step = 0;
  nextAt = a.currentTime + 0.05;
  if (!timer) timer = window.setInterval(schedule, 25);
}
function stop() {
  if (timer) window.clearInterval(timer);
  timer = 0;
  current = null;
}

/** Which beat should play now (null = silence). Starts after the first tap (browsers need one). */
export function playBeat(g: Genre | null) {
  wanted = g;
  if (!enabled || !g || !unlocked || (typeof document !== "undefined" && document.hidden)) return stop();
  start(g);
}
export function setMusicEnabled(v: boolean) {
  enabled = v;
  playBeat(wanted);
}

if (typeof window !== "undefined") {
  const unlock = () => {
    unlocked = true;
    playBeat(wanted);
    window.removeEventListener("pointerdown", unlock);
    window.removeEventListener("keydown", unlock);
  };
  window.addEventListener("pointerdown", unlock);
  window.addEventListener("keydown", unlock);
  document.addEventListener("visibilitychange", () => playBeat(wanted));
}
