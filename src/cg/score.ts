/** 原创配乐与音效：WebAudio 离线合成整条音轨，与时间轴逐帧对齐 */
import { rng } from "./kit";
import { DURATION, T } from "./timeline";

const NAMES: Record<string, number> = { C: 0, "C#": 1, D: 2, Eb: 3, E: 4, F: 5, "F#": 6, G: 7, "G#": 8, A: 9, Bb: 10, B: 11 };
const hz = (n: string) => {
  const m = /^([A-G][b#]?)(-?\d)$/.exec(n)!;
  return 440 * Math.pow(2, (NAMES[m[1]] + (parseInt(m[2]) + 1) * 12 - 69) / 12);
};

export interface ScoreEvents { steps: number[]; hits: { t: number; s: number; x: number }[] }

export async function renderScore(ev: ScoreEvents, sampleRate = 44100): Promise<AudioBuffer> {
  const len = DURATION + 1;
  const c = new OfflineAudioContext(2, Math.ceil(len * sampleRate), sampleRate);
  const R = rng(1234);

  /* ---------- 总线 ---------- */
  const master = c.createGain();
  master.gain.value = 0.59;
  const comp = c.createDynamicsCompressor();
  comp.threshold.value = -16; comp.knee.value = 9; comp.ratio.value = 3.5; comp.attack.value = 0.006; comp.release.value = 0.26;
  const clip = c.createWaveShaper();
  clip.curve = Float32Array.from({ length: 2049 }, (_, i) => { const x = (i / 1024 - 1) * 1.6; return Math.tanh(x) / Math.tanh(1.6); });
  clip.oversample = "2x";
  master.connect(comp).connect(clip).connect(c.destination);

  const noise = (sec: number, seed: number, brown = false) => {
    const b = c.createBuffer(2, Math.floor(sec * sampleRate), sampleRate);
    const Q = rng(seed);
    for (let k = 0; k < 2; k++) {
      const d = b.getChannelData(k);
      let l = 0;
      for (let i = 0; i < d.length; i++) { const w = Q() * 2 - 1; if (brown) { l = (l + 0.02 * w) / 1.02; d[i] = l * 3.5; } else d[i] = w; }
    }
    return b;
  };
  const WHITE = noise(4, 11), BROWN = noise(6, 12, true);

  // 大教堂混响
  const ir = c.createBuffer(2, Math.floor(5.2 * sampleRate), sampleRate);
  for (let k = 0; k < 2; k++) {
    const d = ir.getChannelData(k), Q = rng(90 + k);
    let lp = 0;
    for (let i = 0; i < d.length; i++) {
      const t = i / sampleRate, a = Math.exp(-t * 1.25) * (t < 0.012 ? 0 : 1) * Math.min(1, t * 16);
      const w = Q() * 2 - 1, f = 0.55 * Math.exp(-t * 0.75) + 0.045;
      lp += (w - lp) * f;
      d[i] = lp * a;
    }
    for (let e = 0; e < 9; e++) d[Math.floor((0.017 + Q() * 0.085) * sampleRate)] += (Q() * 2 - 1) * 0.6;
  }
  const verb = c.createConvolver();
  verb.buffer = ir;
  const vg = c.createGain();
  vg.gain.value = .62;
  verb.connect(vg).connect(master);

  const music = c.createGain(), sfx = c.createGain();
  music.connect(master); sfx.connect(master);
  // Give transient details their own space in the supplied score.
  const ride=(node:GainNode,keys:number[][])=>{
    for(const [when,value] of keys)node.gain.linearRampToValueAtTime(value,when);
  };
  ride(master,[[0,.05],[1.6,.58],[47.9,.62],[49.5,.59],[50,.48],[52.9,.72],[53.22,.9],[54.7,.55],[64.3,.53],[84.1,.56],[84.4,.65],[86,.44],[87.3,.65],[88.2,.52],[99.8,.47],[100.2,.6],[102,.44],[105.8,.28],[106.3,.42],[108.6,.45],[109.93,0]]);
  ride(music,[[0,.72],[18.9,.72],[19.4,.42],[23.3,.42],[24,.74],[42,.78],[49.5,.83],[52.9,.73],[53.2,.81],[54.6,.59],[58.51,.38],[58.9,.48],[60,.6],[65.3,.52],[69.9,.56],[70.52,.22],[71.4,.48],[77.6,.54],[78.91,.24],[79.6,.38],[81,.55],[83.8,.46],[84.32,.26],[85,.68],[87.2,.59],[98.9,.52],[100.2,.6],[103,.5],[105.2,.12],[106.6,.12],[109,.02]]);
  ride(vg,[[0,.58],[48.9,.62],[49.65,.25],[52.8,.25],[53.3,.54],[70.2,.48],[70.6,.32],[71.2,.46],[78.5,.46],[79,.25],[80.1,.48],[102.8,.51],[105.7,.11],[107.8,.27],[109.9,0]]);
  const out = (dry: AudioNode, wet: number, pan = 0, bus: AudioNode = music, dryG = 1) => {
    const p = c.createStereoPanner();
    p.pan.value = pan;
    const g = c.createGain(), w = c.createGain();
    g.gain.value = dryG; w.gain.value = wet;
    dry.connect(p); p.connect(g).connect(bus); p.connect(w).connect(verb);
  };
  const env = (g: AudioParam, pts: [number, number][]) => { g.setValueAtTime(Math.max(0, pts[0][1]), Math.max(0, pts[0][0])); for (let i = 1; i < pts.length; i++) g.linearRampToValueAtTime(pts[i][1], pts[i][0]); };
  const osc = (type: OscillatorType, f: number, a: number, b: number, det = 0) => { const o = c.createOscillator(); o.type = type; o.frequency.value = f; o.detune.value = det; o.start(Math.max(0, a)); o.stop(Math.min(len, b)); return o; };
  const src = (b: AudioBuffer, a: number, e: number, rate = 1) => { const s = c.createBufferSource(); s.buffer = b; s.loop = true; s.playbackRate.value = rate; s.start(Math.max(0, a), R() * 3); s.stop(Math.min(len, e)); return s; };
  const filt = (type: BiquadFilterType, f: number, q = 0.7) => { const x = c.createBiquadFilter(); x.type = type; x.frequency.value = f; x.Q.value = q; return x; };

  /* ---------- 乐器 ---------- */
  const pad = (notes: string[], a: number, b: number, g: number, cut = 900, atk = 2.2, rel = 2.6, cut2 = cut) => notes.forEach((n, i) => {
    const f = hz(n), G = c.createGain(), L = filt("lowpass", cut, 0.5);
    env(L.frequency, [[a, cut * 0.5], [a + atk, cut], [b, cut2]]);
    const v = (g / Math.sqrt(notes.length)) * (f < 90 ? 1.25 : f > 500 ? 0.6 : 1);
    env(G.gain, [[a, 0], [a + atk, v], [Math.max(a + atk + 0.01, b), v * 0.9], [b + rel, 0]]);
    for (const d of [-9, 1, 8]) osc("sawtooth", f, a, b + rel + 0.1, d + (R() - 0.5) * 3).connect(L);
    L.connect(G);
    out(G, 0.55, (i / Math.max(1, notes.length - 1) - 0.5) * 0.9);
  });
  const choir = (notes: string[], a: number, b: number, g: number, atk = 0.9, rel = 2.4) => notes.forEach((n, i) => {
    const f = hz(n), S = c.createGain(), G = c.createGain();
    S.gain.value = 0.25;
    for (const d of [-13, -4, 6, 14]) {
      const o = osc("sawtooth", f, a, b + rel + 0.1, d);
      const l = osc("sine", 4.6 + R() * 1.1, a, b + rel + 0.1), lg = c.createGain();
      env(lg.gain, [[a, 0], [a + 0.8, 11]]);
      l.connect(lg).connect(o.detune);
      o.connect(S);
    }
    const br = src(WHITE, a, b + rel + 0.1), bg = c.createGain();
    bg.gain.value = 0.05; br.connect(bg).connect(S);
    for (const [ff, q, k] of [[640, 6, 1], [1080, 8, 0.55], [2650, 10, 0.24], [3300, 10, 0.12], [300, 1.2, 0.35]] as [number, number, number][]) { const B = filt("bandpass", ff, q), k_ = c.createGain(); k_.gain.value = k * 2.2; S.connect(B).connect(k_).connect(G); }
    const v = g / Math.sqrt(notes.length);
    env(G.gain, [[a, 0], [a + atk, v], [Math.max(a + atk + 0.01, b), v], [b + rel, 0]]);
    out(G, 0.85, (i / Math.max(1, notes.length - 1) - 0.5) * 1.1, music, 0.6);
  });
  const brass = (notes: string[], a: number, d: number, g: number, peak = 2200, atk = 0.07) => notes.forEach((n, i) => {
    const f = hz(n), L = filt("lowpass", 300, 1.1), G = c.createGain();
    env(L.frequency, [[a, f * 1.2 + 80], [a + atk * 2, peak], [a + d * 0.6, peak * 0.55], [a + d + 0.5, f + 60]]);
    const v = g / Math.sqrt(notes.length);
    env(G.gain, [[a, 0], [a + atk, v], [a + atk * 3, v * 0.78], [a + d, v * 0.68], [a + d + 0.5, 0]]);
    for (const x of [-7, 0, 7]) osc("sawtooth", f, a, a + d + 0.6, x).connect(L);
    osc("square", f, a, a + d + 0.6, 3).connect(L);
    L.connect(G);
    out(G, 0.42, (i / Math.max(1, notes.length) - 0.5) * 0.5);
  });
  const lead = (n: string, a: number, d: number, g: number) => {
    const f = hz(n), L = filt("lowpass", 3400, 0.6), G = c.createGain();
    for (const x of [-10, -3, 4, 11]) { const o = osc("sawtooth", f, a, a + d + 0.7, x), l = osc("sine", 5.2, a, a + d + 0.7), lg = c.createGain(); env(lg.gain, [[a, 0], [a + 0.35, 12]]); l.connect(lg).connect(o.detune); o.connect(L); }
    env(G.gain, [[a, 0], [a + 0.09, g], [a + d, g * 0.82], [a + d + 0.6, 0]]);
    L.connect(G);
    out(G, 0.6, 0.12);
  };
  const stac = (n: string, a: number, g: number, pan: number) => {
    const L = filt("lowpass", 1700, 1.2), G = c.createGain();
    env(L.frequency, [[a, 2800], [a + 0.22, 500]]);
    env(G.gain, [[a, 0], [a + 0.012, g], [a + 0.12, g * 0.4], [a + 0.27, 0]]);
    for (const x of [-8, 7]) osc("sawtooth", hz(n), a, a + 0.3, x).connect(L);
    L.connect(G);
    out(G, 0.24, pan);
  };
  const bell = (n: string, a: number, g: number, pan = 0, dec = 3.6) => {
    const f = hz(n);
    [[1, 1, 1], [2.003, 0.42, 0.7], [3.01, 0.16, 0.45], [4.21, 0.13, 0.3], [6.8, 0.05, 0.16]].forEach(([m, k, d]) => { const G = c.createGain(); G.gain.setValueAtTime(0, a); G.gain.linearRampToValueAtTime(g * k, a + 0.006); G.gain.exponentialRampToValueAtTime(1e-4, a + dec * d); osc("sine", f * m, a, a + dec * d + 0.05).connect(G); out(G, 0.8, pan, music, 0.7); });
  };
  const taiko = (a: number, g: number, p = 1, pan = 0) => {
    const o = osc("sine", 60, a, a + 1.1), G = c.createGain();
    o.frequency.setValueAtTime(155 * p, a); o.frequency.exponentialRampToValueAtTime(52 * p, a + 0.09); o.frequency.exponentialRampToValueAtTime(40 * p, a + 0.9);
    G.gain.setValueAtTime(0, a); G.gain.linearRampToValueAtTime(g, a + 0.004); G.gain.exponentialRampToValueAtTime(1e-4, a + 0.95);
    o.connect(G); out(G, 0.3, pan);
    const n = src(WHITE, a, a + 0.2), L = filt("bandpass", 420 * p, 0.8), N = c.createGain();
    N.gain.setValueAtTime(g * 0.85, a); N.gain.exponentialRampToValueAtTime(1e-4, a + 0.12);
    n.connect(L).connect(N); out(N, 0.35, pan);
  };
  const boom = (a: number, g: number, dec = 3.6, f0 = 95) => {
    const o = osc("sine", 40, a, a + dec + 0.1), G = c.createGain();
    o.frequency.setValueAtTime(f0, a); o.frequency.exponentialRampToValueAtTime(31, a + 0.55); o.frequency.exponentialRampToValueAtTime(24, a + dec);
    G.gain.setValueAtTime(0, a); G.gain.linearRampToValueAtTime(g, a + 0.006); G.gain.exponentialRampToValueAtTime(1e-4, a + dec);
    o.connect(G); out(G, 0.2, 0, sfx);
    const n = src(BROWN, a, a + dec), L = filt("lowpass", 900, 0.6), N = c.createGain();
    env(L.frequency, [[a, 2600], [a + 0.35, 420], [a + dec, 70]]);
    N.gain.setValueAtTime(g * 1.5, a); N.gain.exponentialRampToValueAtTime(1e-4, a + dec * 0.85);
    n.connect(L).connect(N); out(N, 0.5, 0, sfx);
  };
  const sweep = (a: number, b: number, f0: number, f1: number, g: number, q = 1.2, shape: "rise" | "fall" | "hump" = "hump", pan = 0, wet = 0.4) => {
    const n = src(WHITE, a, b + 0.3), B = filt("bandpass", f0, q), G = c.createGain();
    B.frequency.setValueAtTime(f0, a); B.frequency.exponentialRampToValueAtTime(f1, b);
    env(G.gain, shape === "rise" ? [[a, 0], [a + (b - a) * 0.7, g * 0.35], [b - 0.02, g], [b + 0.05, 0]] : shape === "fall" ? [[a, 0], [a + 0.015, g], [a + (b - a) * 0.3, g * 0.4], [b, 0]] : [[a, 0], [(a + b) / 2, g], [b, 0]]);
    n.connect(B).connect(G); out(G, wet, pan, sfx);
  };
  const clang = (a: number, g: number, base: number, dec: number, pan = 0, parts = [1, 1.47, 2.09, 2.56, 3.42, 4.17, 5.43]) => {
    parts.forEach((m, i) => { const G = c.createGain(), d = dec / (1 + i * 0.42); G.gain.setValueAtTime(0, a); G.gain.linearRampToValueAtTime(g / (1 + i * 0.5), a + 0.002); G.gain.exponentialRampToValueAtTime(1e-4, a + d); osc("sine", base * m * (1 + (R() - 0.5) * 0.01), a, a + d + 0.05).connect(G); out(G, 0.6, pan, sfx); });
    const n = src(WHITE, a, a + 0.12), H = filt("highpass", 2500), G = c.createGain();
    G.gain.setValueAtTime(g * 1.2, a); G.gain.exponentialRampToValueAtTime(1e-4, a + 0.05); n.connect(H).connect(G); out(G, 0.4, pan, sfx);
  };
  const steam = (a: number, d: number, g: number, pan = 0) => sweep(a, a + d, 5200, 2100, g, 0.6, "fall", pan, 0.35);
  /** 机体低吟：巨型金属应力声 */
  const groan = (a: number, d: number, g: number, f0: number, f1: number, pan = 0) => {
    const o = osc("sawtooth", f0, a, a + d + 0.2), m = osc("sine", 7 + R() * 5, a, a + d + 0.2), mg = c.createGain(), B = filt("bandpass", 260, 5), B2 = filt("bandpass", 730, 9), G = c.createGain();
    o.frequency.setValueAtTime(f0, a); o.frequency.linearRampToValueAtTime(f1, a + d); mg.gain.value = 5; m.connect(mg).connect(o.frequency);
    env(B.frequency, [[a, 180], [a + d * 0.5, 420], [a + d, 210]]);
    env(G.gain, [[a, 0], [a + d * 0.25, g], [a + d * 0.7, g * 0.8], [a + d, 0]]);
    o.connect(B).connect(G); o.connect(B2).connect(G); out(G, 0.7, pan, sfx);
  };

  /* ================= 环境声 ================= */
  const amb = (a: number, b: number, f: number, g: number, lf: number) => {
    const n = src(BROWN, a, b + 2), B = filt("bandpass", f, 0.6), G = c.createGain(), l = osc("sine", lf, a, b + 2), lg = c.createGain();
    lg.gain.value = f * 0.45; l.connect(lg).connect(B.frequency);
    env(G.gain, [[a, 0], [a + 2.5, g], [b, g], [b + 1.8, 0]]);
    n.connect(B).connect(G); out(G, 0.3, 0, sfx);
  };
  amb(0, 49.2, 240, 0.34, 0.09);
  amb(0, 49.0, 620, 0.10, 0.13);
  amb(54, 85.4, 260, 0.30, 0.11);
  amb(86.0, 103.9, 520, 0.34, 0.17);
  amb(86.4, 103.9, 1400, 0.12, 0.23);
  // 水滴
  for (let t = 1.6; t < 50; t += 0.9 + R() * 2.4) {
    const f = 620 + R() * 900, o = osc("sine", f, t, t + 0.16), G = c.createGain();
    o.frequency.setValueAtTime(f, t); o.frequency.exponentialRampToValueAtTime(f * 1.75, t + 0.07);
    G.gain.setValueAtTime(0, t); G.gain.linearRampToValueAtTime(0.03 + R() * 0.045, t + 0.003); G.gain.exponentialRampToValueAtTime(1e-4, t + 0.13);
    o.connect(G); out(G, 1.5, (R() - 0.5) * 1.5, sfx, 0.5);
  }
  // 涉水脚步
  ev.steps.forEach((t, i) => {
    if (t < 4 || t > 37.2) return;
    const near = t > 19.3 && t < 23.4 ? 1 : t > 11.7 && t < 19.4 ? 0.5 : t > 31.7 ? 0.16 : 0.13;
    const p = i % 2 ? 0.12 : -0.12;
    sweep(t, t + 0.24, 1500, 480, 0.42 * near, 0.7, "fall", p, 0.7);
    sweep(t + 0.05, t + 0.42, 3200, 1500, 0.12 * near, 0.8, "fall", -p, 0.8);
    const o = osc("sine", 85, t, t + 0.16), G = c.createGain();
    G.gain.setValueAtTime(0.32 * near, t); G.gain.exponentialRampToValueAtTime(1e-4, t + 0.13); o.connect(G); out(G, 0.4, p, sfx);
  });

  /* ================= 第一幕：长夜 ================= */
  pad(["D1", "D2", "A2"], 0.4, 11.4, 0.17, 320, 4, 3);
  pad(["F3", "A3", "E4"], 3.4, 11.4, 0.085, 800, 4, 3);
  pad(["Bb1", "F2", "D3", "A3", "F4"], 11.8, 19.0, 0.15, 820, 2.6, 2.6);
  pad(["G1", "D2", "Bb2", "G3", "D4"], 19.4, 27.2, 0.14, 760, 2.4, 2.6);
  pad(["A1", "E2", "D3", "A3", "E4"], 27.6, 32.4, 0.145, 800, 2.2, 2.2);
  pad(["A1", "E2", "C#3", "A3", "E4"], 32.4, 37.0, 0.15, 900, 1.6, 2.4);
  choir(["A3", "E4"], 28.4, 36.6, 0.05, 3, 2.5);
  // 誓约动机
  ([["A4", 5.2], ["F5", 6.6], ["E5", 8.0], ["D5", 9.4], ["A4", 12.4], ["F5", 13.8], ["G5", 15.2], ["D5", 17.0], ["Bb4", 20.2], ["D5", 21.4], ["G5", 24.2], ["F5", 26.0], ["E5", 28.8], ["A5", 30.4], ["C#5", 33.0], ["E5", 34.4], ["A5", 35.8]] as [string, number][]).forEach(([n, t], i) => bell(n, t, 0.062, (i % 2 ? 1 : -1) * 0.25));

  /* ================= 第二幕：火种 ================= */
  pad(["D2", "A2", "F3", "C4", "E4"], 37.4, 43.0, 0.13, 900, 1.8, 2.2);
  clang(38.5, 0.012, 1900, 1.2, 0.3); clang(40.35, 0.02, 2350, 1.6, 0.25);
  sweep(40.5, 41.6, 700, 3200, 0.05, 1.5, "hump", 0.2, 0.9);
  ["D5", "F5", "A5", "E5"].forEach((n, i) => bell(n, 38.2 + i * 1.3, 0.05, 0.3 - i * 0.2));
  pad(["F2", "C3", "A3", "E4"], 43.4, 46.3, 0.15, 1100, 1.2, 1.4, 1500);
  pad(["G2", "D3", "B3", "D4", "G4"], 46.3, 48.0, 0.16, 1500, 0.8, 1.0, 1900);
  pad(["A2", "E3", "C#4", "E4", "A4"], 48.0, 49.4, 0.19, 1900, 0.6, 0.25, 3000);
  choir(["A4", "C#5", "E5"], 45.8, 49.35, 0.11, 2.8, 0.25);
  const arp = ["F4", "A4", "C5", "E5", "F5", "A5", "C6", "E6"], arp2 = ["G4", "B4", "D5", "G5", "B5", "D6", "G6", "B6"], arp3 = ["A4", "C#5", "E5", "A5", "C#6", "E6", "A6", "C#6"];
  for (let i = 0; i < 44; i++) { const t = 43.5 + i * 0.134; const s = t < 46.3 ? arp : t < 48 ? arp2 : arp3; if (t < 49.4) bell(s[i % 8], t, 0.018 + 0.026 * (i / 44), Math.sin(i * 0.8) * 0.7, 1.4); }
  sweep(47.0, T.core, 300, 6500, 0.15, 0.9, "rise", 0, 0.3);

  /* ================= 寂静 → 心跳 ================= */
  boom(T.core, 0.34, 1.4, 70);
  { const G = c.createGain(); env(G.gain, [[T.core + 0.1, 0], [T.core + 0.5, 0.014], [T.ignite - 0.2, 0.006], [T.ignite - 0.05, 0]]); osc("sine", 3520, T.core, T.ignite).connect(G); out(G, 0.3, 0, sfx); }
  for (const [t, g] of [[T.beat1, 0.62], [T.beat2, 0.85]]) { taiko(t, g, 0.62); taiko(t + 0.26, g * 0.7, 0.55); }
  sweep(T.ignite - 0.75, T.ignite, 160, 5200, 0.42, 0.7, "rise", 0, 0.12);

  /* ================= 第三幕：重燃 ================= */
  boom(T.ignite, 1.0, 5.0, 130);
  sweep(T.ignite, T.ignite + 3.2, 3800, 190, 0.6, 0.45, "fall", 0, 0.7);
  brass(["D1", "D2", "A2", "D3"], T.ignite, 3.6, 0.62, 1700, 0.05);
  brass(["F3", "A3", "D4"], T.ignite + 0.02, 3.2, 0.30, 2300, 0.06);
  choir(["D4", "F4", "A4", "D5"], T.ignite + 0.1, 57.2, 0.34, 0.4, 2.4);
  pad(["D2", "A2", "D3", "F3"], T.ignite, 57.2, 0.2, 1600, 0.2, 2.0, 700);
  taiko(T.ignite, 0.9, 0.8); taiko(T.ignite + 1.2, 0.35, 0.8); taiko(T.ignite + 2.4, 0.42, 0.8); taiko(T.ignite + 3.0, 0.32, 0.9);
  steam(T.ignite + 1.0, 1.6, 0.2, -0.5); steam(T.ignite + 1.15, 1.6, 0.2, 0.5);
  groan(54.6, 2.6, 0.5, 52, 38, -0.2);
  pad(["Bb1", "F2", "Bb2", "D3", "F3"], 57.6, 60.9, 0.2, 760, 0.6, 1.2, 1300);
  steam(T.eye - 0.5, 1.0, 0.14, -0.3); steam(T.eye - 0.4, 1.0, 0.14, 0.3);
  // 睁眼
  clang(T.eye, 0.085, 1480, 2.6); boom(T.eye, 0.5, 2.0, 80); brass(["Bb1", "Bb2", "F3"], T.eye, 1.7, 0.42, 1500, 0.04);
  sweep(T.eye, T.eye + 0.5, 7000, 1800, 0.2, 2.5, "fall", 0, 0.6);
  groan(59.2, 2.0, 0.42, 44, 62, 0.2);
  // 光环十二节
  pad(["C2", "G2", "C3", "E3", "G3"], 61.2, 65.0, 0.2, 900, 0.8, 0.6, 2400);
  choir(["G4", "C5", "E5"], 61.8, 64.9, 0.26, 1.6, 0.6);
  for (let i = 0; i < 12; i++) { const t = T.halo + 0.25 + i * 0.128; clang(t, 0.026 + i * 0.0025, 520 + i * 62, 0.9, Math.sin(i * 0.52) * 0.8); taiko(t, 0.13 + i * 0.012, 1.7, Math.sin(i * 0.52) * 0.5); }
  boom(T.halo + 1.85, 0.5, 2.2, 90); clang(T.halo + 1.85, 0.05, 880, 3.2); sweep(T.halo + 1.4, 64.6, 500, 3000, 0.10, 0.8, "hump", 0, 0.7);
  sweep(64.2, T.rise, 260, 4200, 0.28, 0.8, "rise", 0, 0.2);

  /* ================= 第四幕：起身（100 BPM，8 小节） ================= */
  const B = 0.6, bar = (i: number) => T.rise + i * 4 * B;
  const CH: [string[], string[], string[]][] = [
    [["D1", "D2", "A2"], ["D3", "A3", "D4", "F4", "D4", "A3", "F3", "A3"], ["D4", "F4", "A4"]], [["D1", "D2", "A2"], ["D3", "A3", "D4", "F4", "E4", "D4", "A3", "F3"], ["D4", "F4", "A4"]],
    [["Bb0", "Bb1", "F2"], ["Bb2", "F3", "Bb3", "D4", "Bb3", "F3", "D3", "F3"], ["D4", "F4", "Bb4"]], [["C1", "C2", "G2"], ["C3", "G3", "C4", "E4", "C4", "G3", "E3", "G3"], ["E4", "G4", "C5"]],
    [["D1", "D2", "A2"], ["D3", "A3", "D4", "F4", "D4", "F4", "A4", "F4"], ["D4", "F4", "A4", "D5"]], [["F1", "F2", "C3"], ["F3", "C4", "F4", "A4", "F4", "C4", "A3", "C4"], ["F4", "A4", "C5"]],
    [["G1", "G2", "D3"], ["G3", "D4", "G4", "Bb4", "G4", "D4", "Bb3", "D4"], ["G4", "Bb4", "D5"]], [["A1", "A2", "E3"], ["A3", "E4", "A4", "C#5", "A4", "E4", "C#4", "E4"], ["A4", "C#5", "E5"]],
  ];
  CH.forEach(([lo, os, hi], i) => {
    const t = bar(i), k = 0.55 + i * 0.065;
    brass(lo, t, 4 * B - 0.25, 0.34 * k + 0.06, 900 + i * 130, 0.06);
    pad(lo.slice(1).concat(hi), t, t + 4 * B - 0.1, 0.13 * k, 1300 + i * 160, 0.15, 0.35);
    for (let j = 0; j < 16; j++) { const n = os[j % 8]; stac(n, t + j * B * 0.25 * (i < 2 ? 2 : 1), (i < 2 && j > 7 ? 0 : 1) * 0.085 * k * (j % 4 === 0 ? 1.35 : 0.9), j % 2 ? 0.45 : -0.45); }
    if (i >= 2) choir(hi, t, t + 4 * B - 0.15, 0.17 * k, 0.25, 0.4);
    const pat: [number, number, number][] = i < 2 ? [[0, 0.75, 0.9], [2, 0.42, 0.9], [3, 0.36, 1.1]] : i < 6 ? [[0, 0.85, 0.85], [0.75, 0.3, 1.2], [1.5, 0.5, 1], [2, 0.6, 0.9], [2.75, 0.3, 1.2], [3, 0.5, 1], [3.5, 0.36, 1.25]] : [[0, 0.9, 0.85], [0.5, 0.4, 1.1], [1, 0.55, 1], [1.5, 0.45, 1.1], [2, 0.7, 0.9], [2.5, 0.45, 1.1], [3, 0.6, 1], [3.25, 0.4, 1.2], [3.5, 0.5, 1.2], [3.75, 0.55, 1.3]];
    pat.forEach(([b, g, p], q) => taiko(t + b * B, g * (0.62 + i * 0.045), p, (q % 3 - 1) * 0.3));
  });
  // 主题旋律
  ([["F4", 8, 2], ["D4", 10, 1], ["F4", 11, 1], ["G4", 12, 3], ["E4", 15, 1], ["A4", 16, 3], ["F4", 19, 1], ["C5", 20, 2], ["A4", 22, 2], ["Bb4", 24, 2], ["D5", 26, 2], ["C#5", 28, 3], ["E5", 31, 1]] as [string, number, number][]).forEach(([n, b, d], i) => {
    const t = T.rise + b * B;
    brass([n], t, d * B - 0.08, 0.155 + i * 0.006, 2600, 0.05);
    if (b >= 16) lead(n.replace(/\d/, (x) => String(+x + 1)), t, d * B - 0.05, 0.030 + i * 0.0016);
  });
  groan(T.rise + 0.1, 3.4, 0.55, 40, 66, -0.3); groan(T.rise + 3.2, 2.8, 0.5, 58, 40, 0.3);
  boom(T.rise, 0.7, 3.4, 90);
  steam(T.rise + 0.5, 1.4, 0.18, -0.4); steam(T.rise + 3.0, 1.4, 0.18, 0.4);
  for (const h of ev.hits) { if (h.t > T.white) continue; const g = Math.min(0.42, 0.1 + h.s * 0.11); boom(h.t, g, 1.2 + h.s * 0.3, 110); sweep(h.t, h.t + 0.7, 2600, 500, g * 0.4, 0.6, "fall", Math.max(-0.8, Math.min(0.8, h.x / 14)), 0.5); }
  boom(T.stomp, 1.0, 4.0, 120); clang(T.stomp, 0.05, 210, 2.4); sweep(T.stomp + 0.05, T.stomp + 1.6, 2400, 380, 0.32, 0.6, "fall", 0, 0.5);
  // 拔剑
  sweep(T.sword, T.sword + 3.1, 1300, 5400, 0.17, 7, "hump", 0.1, 0.6); sweep(T.sword, T.sword + 3.2, 2600, 8200, 0.10, 11, "rise", -0.1, 0.7);
  groan(T.sword, 2.6, 0.4, 70, 118, 0);
  clang(T.draw, 0.11, 1120, 4.2, -0.1); clang(T.draw + 0.02, 0.06, 1685, 3.4, 0.2); boom(T.draw, 0.6, 2.4, 100); sweep(T.draw + 0.1, T.draw + 1.5, 600, 2400, 0.2, 1.0, "hump", -0.4, 0.5);
  sweep(82.6, T.launch, 120, 3800, 0.34, 0.7, "rise", 0, 0.25);
  // 腾空
  boom(T.launch, 1.1, 3.2, 140); boom(T.launch + 0.32, 0.7, 2.6, 90); brass(["D1", "D2", "A2", "D3", "D4", "F4"], T.launch, 1.25, 0.7, 2600, 0.03); choir(["D5", "F5", "A5"], T.launch, T.white + 0.05, 0.32, 0.12, 0.8);
  { const n = src(BROWN, T.launch, 87.4), L = filt("lowpass", 900), G = c.createGain(); env(L.frequency, [[T.launch, 700], [T.white, 5200], [87.2, 260]]); env(G.gain, [[T.launch, 0], [T.launch + 0.12, 0.9], [T.white, 1.0], [T.white + 0.35, 0.16], [87.2, 0]]); n.connect(L).connect(G); out(G, 0.3, 0, sfx); }

  /* ================= 终幕：黑日 ================= */
  pad(["D5", "A5"], 85.9, 87.3, 0.05, 3600, 0.7, 0.8);
  sweep(86.3, T.burst, 200, 3600, 0.32, 0.8, "rise", 0, 0.3);
  boom(T.burst, 1.0, 4.4, 120); sweep(T.burst, T.burst + 2.6, 3400, 260, 0.42, 0.5, "fall", 0, 0.7);
  const M = (T.title - T.burst) / 4, m0 = (i: number) => T.burst + i * M;
  const FN: [number, number, string[], string[]][] = [
    [0, 1, ["Bb1", "Bb2", "F3"], ["D4", "F4", "Bb4", "D5"]], [1, 1, ["C2", "C3", "G3"], ["E4", "G4", "C5", "E5"]], [2, 1, ["D2", "D3", "A3"], ["F4", "A4", "D5", "F5"]], [3, 0.5, ["G1", "G2", "D3"], ["G4", "Bb4", "D5"]], [3.5, 0.5, ["A1", "A2", "E3"], ["A4", "C#5", "E5"]],
  ];
  FN.forEach(([i, d, lo, hi]) => { const t = m0(i), e = t + d * M; brass(lo, t, d * M - 0.2, 0.42, 1500, 0.08); pad(lo.concat(hi), t, e - 0.05, 0.24, 2300, 0.25, 0.6); choir(hi, t, e - 0.05, 0.36, 0.3, 0.7); taiko(t, 0.8, 0.85); taiko(t + d * M * 0.5, 0.45, 1); taiko(t + d * M * 0.75, 0.36, 1.1); taiko(t + d * M * 0.875, 0.4, 1.2); });
  ([["F5", 0, 0.5], ["D5", 0.5, 0.25], ["F5", 0.75, 0.25], ["G5", 1, 0.75], ["E5", 1.75, 0.25], ["A5", 2, 0.75], ["D6", 2.75, 0.25], ["Bb5", 3, 0.25], ["D6", 3.25, 0.25], ["C#6", 3.5, 0.5]] as [string, number, number][]).forEach(([n, b, d]) => { lead(n, m0(b), d * M - 0.05, 0.068); brass([n.replace(/\d/, (x) => String(+x - 1))], m0(b), d * M - 0.08, 0.17, 2800, 0.06); });
  for (let i = 0; i < 48; i++) { const t = T.burst + i * (M / 12); const s = i < 12 ? ["Bb3", "D4", "F4"] : i < 24 ? ["C4", "E4", "G4"] : i < 36 ? ["D4", "F4", "A4"] : i < 42 ? ["G4", "Bb4", "D5"] : ["A4", "C#5", "E5"]; stac(s[i % 3], t, 0.075, i % 2 ? 0.5 : -0.5); }
  clang(T.raise + 0.5, 0.05, 1320, 3.4); sweep(T.raise + 0.4, T.raise + 1.8, 900, 4200, 0.13, 1.4, "hump", 0.2, 0.7); sweep(T.title - 1.7, T.title, 180, 6200, 0.4, 0.7, "rise", 0, 0.2);
  // 标题
  boom(T.title, 1.15, 6.0, 130); taiko(T.title, 1.0, 0.75); clang(T.title, 0.07, 587, 6.0);
  brass(["D1", "D2", "A2", "D3"], T.title, 4.2, 0.55, 1500, 0.05); brass(["F#3", "A3", "D4"], T.title, 3.6, 0.26, 2100, 0.06);
  pad(["D2", "A2", "D3", "F#3", "A3", "D4", "F#4"], T.title, 106.2, 0.3, 2400, 0.12, 3.4, 600);
  choir(["D4", "F#4", "A4", "D5", "F#5"], T.title, 105.4, 0.42, 0.25, 3.6);
  lead("D6", T.title, 2.8, 0.05);
  ([["A5", 102.6], ["F#5", 103.7], ["E5", 104.8], ["D5", 106.0]] as [string, number][]).forEach(([n, t]) => bell(n, t, 0.07, 0, 4.4));

  // Contact noises and the return to the empty lantern.
  clang(40.6, .026, 1420, 1.15,.12);
  clang(68.24, .063, 126, 1.3, -.35);
  clang(T.stomp+.08,.084,98,1.7,-.28);
  sweep(T.stomp+.12,T.stomp+.72,3800,820,.16,.7,"fall",-.26,.34);
  groan(T.draw-.82,.8,.45,61,119,-.12);
  clang(T.draw-.56,.05,255,.55,.14);
  sweep(T.draw-.15,T.draw+.03,570,6200,.2,2.7,"rise");
  sweep(99.52,100.27,420,4300,.09,2.1,"hump");
  amb(104.55,108.25,410,.25,.2);
  clang(106.32,.068,1938,2.55,-.1,[1,1.56,2.74,3.18]);
  clang(106.414,.019,2340,1.77,.18,[1,1.44,2.7]);
  sweep(107.4,108.14,1650,490,.045,1,"hump",.2,.65);
  return c.startRendering();
}
