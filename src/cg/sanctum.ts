/** 旧世界的圣堂：哥特束柱 / 尖拱廊 / 四分肋拱顶 / 玫瑰花窗 / 祭坛 / 废墟与植被 */
import * as THREE from "three";
import { Cage, Geo, P2, P3, Part, arcFrames, circle, clamp, lerp, mat, pathFrames, rect, rng, smooth } from "./kit";
import { U, armorMaterial, floorMaterial, glowMaterial, inject, stoneMaterial } from "./materials";
import { noise2 } from "./textures";
import { swordPart } from "./mech";

export const HX = 15;
const BAY = 15;
export const PIER_Z = [-30, -15, 15, 30, 45, 60, 75, 90, 105];
const SPRING = 36, APEX = 20;
export const ROSE_Y = 27, ROSE_R = 11.6, ROSE_Z = -30;

/** 尖拱：半跨 a、矢高 H，返回 |x| 处高度 */
const pointed = (x: number, a: number, H: number) => {
  const R = (H * H + a * a) / (2 * a);
  const d = Math.min(a, Math.abs(x)) + R - a;
  return Math.sqrt(Math.max(0, R * R - d * d));
};
const vaultH = (x: number, z: number) => {
  const zc = ((((z - 7.5) % BAY) + BAY) % BAY) - 7.5;
  return SPRING + Math.max(pointed(x, HX, APEX), pointed(zc, 7.5, APEX - 1.2));
};

/* ---------------- 束柱 ---------------- */
const cluster = (k: number, y: number, core = 1.3, d = 1.28, r = 0.44, n = 8): P3[] => {
  const o: P3[] = [];
  const M = n * 8;
  for (let i = 0; i < M; i++) {
    const th = (i / M) * Math.PI * 2 + 0.049;
    let rr = core;
    for (let s = 0; s < n; s++) {
      const a = th - (s / n) * Math.PI * 2;
      const q = r * r - (d * Math.sin(a)) ** 2;
      if (q > 0 && Math.cos(a) > 0) rr = Math.max(rr, d * Math.cos(a) + Math.sqrt(q));
    }
    o.push([Math.cos(th) * rr * k, y, Math.sin(th) * rr * k]);
  }
  return o;
};
function pierGeo(top = 21.6, jag = 0) {
  const P = new Part("pier");
  P.add("s", Cage.prism(circle(8, 2.75, Math.PI / 8), -0.4, 0.75).at([0, 0, 0], [-90, 0, 0]), { bevel: 0.09 });
  P.add("s", Cage.lathe([[2.5, 0.75], [2.55, 0.95], [2.4, 1.15], [2.1, 1.2], [2.02, 1.45], [2.15, 1.6], [2.12, 1.78], [1.8, 1.9]], 40), { bevel: 0.03 });
  const rings = [cluster(1.02, 1.85)];
  for (const y of [7.4]) rings.push(cluster(1, y));
  if (jag) {
    rings.push(cluster(1, top - 2.4), cluster(1, top).map(([x, , z]) => [x, top + noise2(x * 1.3 + jag, z * 1.3) * 3.4, z] as P3));
    P.add("s", Cage.loft(rings), { bevel: 0.04, ang: 42 });
    return P.slot("s");
  }
  rings.push(cluster(1, 7.5), cluster(1.1, 7.62), cluster(1.1, 8.0), cluster(1, 8.12), cluster(1, 14.2), cluster(1.1, 14.32), cluster(1.1, 14.7), cluster(1, 14.82), cluster(1, 18.9));
  P.add("s", Cage.loft(rings), { bevel: 0.03, ang: 42 });
  P.add("s", Cage.loft([cluster(1.0, 18.9), cluster(1.12, 19.0), cluster(1.12, 19.25), cluster(1.02, 19.4), cluster(1.16, 20.2), cluster(1.44, 20.85), cluster(1.5, 20.95)]), { bevel: 0.03, ang: 42 });
  P.add("s", Cage.prism(circle(8, 2.85, Math.PI / 8), 20.95, 21.6, 1.05).at([0, 0, 0], [-90, 0, 0]), { bevel: 0.08 });
  for (let i = 0; i < 16; i++) {
    const a = (i / 16) * Math.PI * 2;
    P.add("s", Cage.box(0.34, 0.6, 0.34, { tx: 0.25, tz: 0.25, sz: 0.3 }), { p: [Math.sin(a) * 2.05, 20.35, Math.cos(a) * 2.05], r: [22, (a * 180) / Math.PI, 0], bevel: 0.05 });
  }
  return P.slot("s");
}
/** 沿墙上升的附墙柱 */
function shaftGeo() {
  const P = new Part("shaft");
  const h = (y: number, k: number) => cluster(k * 0.52, y, 1.1, 1.0, 0.5, 6);
  P.add("s", Cage.loft([h(21.6, 1), h(27.6, 1), h(27.75, 1.15), h(28.1, 1.15), h(28.25, 1), h(34.4, 1), h(34.6, 1.15), h(34.9, 1.05), h(35.6, 1.5), h(36.2, 1.62)]), { bevel: 0.02, ang: 42 });
  return P.slot("s");
}

/* ---------------- 墙板（带洞挤出） ---------------- */
const archPts = (cx: number, y0: number, a: number, spring: number, H: number, n = 9): P2[] => {
  const p: P2[] = [[cx - a, y0], [cx - a, spring]];
  for (let i = 1; i < n; i++) p.push([cx - a + (a * i) / n, spring + pointed(a - (a * i) / n, a, H)]);
  p.push([cx, spring + H]);
  for (let i = n - 1; i >= 1; i--) p.push([cx + a - (a * i) / n, spring + pointed(a - (a * i) / n, a, H)]);
  p.push([cx + a, spring], [cx + a, y0]);
  return p;
};
/** 断墙轮廓：砌块阶梯状崩口 */
const jag = (a: P2, b: P2, n: number, amp: number, seed: number): P2[] => {
  const R = rng(seed), o: P2[] = [a];
  let y = a[1];
  for (let i = 1; i < n; i++) {
    const x = lerp(a[0], b[0], i / n) + (R() - 0.5) * 0.4;
    o.push([x, y]);
    y = lerp(a[1], b[1], i / n) + (R() - 0.5) * amp * 2 * (R() < 0.25 ? 1.8 : 0.8);
    o.push([x + (R() - 0.5) * 0.3, y]);
  }
  o.push([b[0], y], b);
  return o;
};
const toV = (p: P2[]) => p.map(([x, y]) => new THREE.Vector2(x, y));
function extrude(outer: P2[], holes: P2[][], depth: number, bevel = 0.12) {
  const s = new THREE.Shape(toV(outer));
  holes.forEach((h) => s.holes.push(new THREE.Path(toV(h))));
  const g = new THREE.ExtrudeGeometry(s, { depth: depth - bevel * 2, bevelEnabled: bevel > 0, bevelThickness: bevel, bevelSize: bevel, bevelOffset: -bevel, bevelSegments: 2, curveSegments: 1 });
  g.translate(0, 0, -depth / 2 + bevel);
  return Geo.fromBuffer(g);
}
function arcadeGeo() {
  const g = new Geo();
  const a = archPts(0, 21.6, 5.45, 21.6, 9.6, 12);
  const outer: P2[] = [[-7.5, 21.6], ...a.slice(1, -1), [7.5, 21.6], [7.5, 55], [-7.5, 55]];
  const holes: P2[][] = [];
  for (const x of [-4.4, 0, 4.4]) holes.push(archPts(x, 33.4, 1.35, 35.8, 2.2, 6));
  for (const x of [-2.3, 2.3]) holes.push(archPts(x, 40, 1.85, 46, 3.4, 7));
  holes.push(circle(20, 1.45).map(([x, y]) => [x, y + 50.6] as P2));
  g.merge(extrude(outer, holes, 1.7, 0.14));
  // 拱券线脚
  const mould = (k: number, w: number, z: number) => {
    const pts = archPts(0, 21.6, 5.45 - k, 21.6, 9.6 - k * 1.4, 14).slice(1, -1).map(([x, y]) => [x, y, 0] as P3);
    return Cage.sweep(rect(w, w, w * 0.25), pathFrames(pts, 30, [0, 0, 1])).at([0, 0, z]).finish(0.03, 40);
  };
  for (const z of [-0.72, 0.72]) g.merge(mould(0.16, 0.5, z));
  g.merge(mould(0.42, 0.55, 0));
  for (const y of [32.3, 39.0]) g.merge(Cage.box(15, 0.45, 2.3).finish(0.1), mat([0, y, 0]));
  for (let i = 0; i < 20; i++) g.merge(Cage.box(0.32, 0.36, 2.1).finish(0.05), mat([-7.1 + i * 0.747, 38.55, 0]));
  for (const x of [-2.2, 2.2]) g.merge(Cage.lathe([[0.3, 33.4], [0.42, 33.5], [0.42, 33.7], [0.26, 33.85], [0.26, 35.5], [0.4, 35.65], [0.42, 35.9]], 14).finish(0.02), mat([x, 0, 0]));
  return g;
}
function aisleGeo() {
  const g = new Geo();
  g.merge(extrude([[-7.5, -0.4], [7.5, -0.4], [7.5, 25], [-7.5, 25]], [archPts(-2.1, 6.5, 1.55, 13.6, 3.0, 7), archPts(2.1, 6.5, 1.55, 13.6, 3.0, 7), circle(18, 1.15).map(([x, y]) => [x, y + 18.6] as P2)], 1.6, 0.14));
  g.merge(Cage.box(15, 0.5, 2.3).finish(0.1), mat([0, 5.8, 0]));
  g.merge(Cage.box(1.5, 25, 2.6).finish(0.12), mat([7.5, 12.4, 0]));
  return g;
}

/* ---------------- 玫瑰花窗 ---------------- */
const polar = (r: number, a: number): P2 => [Math.cos(a) * r, Math.sin(a) * r];
function roseHoles() {
  const holes: { p: P2[]; k: number }[] = [];
  const TAU = Math.PI * 2;
  const foil = (n: number, r: number, k: number): P2[] => Array.from({ length: n * 6 }, (_, i) => {
    const a = (i / (n * 6)) * TAU;
    return polar(r * (1 + k * Math.abs(Math.sin((a * n) / 2))), a);
  });
  holes.push({ p: foil(8, 0.95, 0.5), k: 0 });
  for (let i = 0; i < 8; i++) {
    const c = polar(2.78, ((i + 0.5) / 8) * TAU);
    holes.push({ p: circle(14, 0.76).map(([x, y]) => [x + c[0], y + c[1]] as P2), k: 1 });
  }
  const N = 16;
  const broken = new Set([2, 3, 11]);
  for (let i = 0; i < N; i++) {
    const a = (i / N) * TAU;
    const p: P2[] = [];
    const m = 0.17;
    const hw = (r: number) => Math.PI / N - m / r;
    if (broken.has(i)) {
      if (i === 3) continue;
      const w = i === 2 ? (Math.PI * 1.5) / N : 0;
      const J = rng(i * 7 + 3);
      const a0 = a - hw(6) + 0.02, a1 = a + w * 1.33 + hw(6);
      const n = 11;
      for (let k = 0; k <= n; k++) p.push(polar(4.0 + J() * 0.5, lerp(a0, a1, k / n)));
      for (let k = n; k >= 0; k--) p.push(polar(10.3 + (J() - 0.5) * 1.1, lerp(a0, a1, k / n)));
      holes.push({ p, k: 9 });
      continue;
    }
    p.push(polar(3.95, a), polar(4.4, a + hw(4.4) * 0.72), polar(5.0, a + hw(5.0)), polar(6.6, a + hw(6.6)), polar(7.7, a + hw(7.7)), polar(8.2, a + hw(8.2) * 0.82), polar(8.6, a + hw(8.6) * 0.42), polar(8.78, a));
    for (const q of [...p.slice(1, -1)].reverse()) {
      const an = Math.atan2(q[1], q[0]), r = Math.hypot(q[0], q[1]);
      p.push(polar(r, 2 * a - an));
    }
    holes.push({ p, k: 2 });
  }
  for (let i = 0; i < N; i++) {
    if (i === 2 || i === 1 || i === 11 || i === 10 || i === 3) continue;
    const c = polar(9.72, ((i + 0.5) / N) * TAU);
    holes.push({ p: circle(16, 0.98).map(([x, y]) => [x + c[0], y + c[1]] as P2), k: 3 });
  }
  return holes;
}

/* ---------------- 主体 ---------------- */
export class Sanctum {
  group = new THREE.Group();
  floor!: THREE.Mesh;
  tris = 0;
  sun = new THREE.DirectionalLight(0xdfeaf6, 6.2);
  sky = new THREE.SpotLight(0xcfe2f5, 5200, 130, 0.36, 0.55, 2);
  hemi = new THREE.HemisphereLight(0x7f97ad, 0x1a1512, 0.5);
  /** 缚在机神肩上的铁链，起身时崩断 */
  binding!: THREE.Mesh;
  private flame!: THREE.InstancedMesh;
  windU = { value: 0.25 };
  steps: (() => void)[];

  constructor() {
    const stone = stoneMaterial("std", { color: 0x92938f });
    const fine = stoneMaterial("fine", { color: 0x9a9a94, scale: 0.16, moss: 0.8 });
    const addMesh = (g: Geo, m: THREE.Material, cast = true) => {
      const o = new THREE.Mesh(g.toBuffer(), m);
      o.castShadow = cast;
      o.receiveShadow = true;
      this.group.add(o);
      this.tris += g.tris;
      return o;
    };
    const inst = (g: Geo, m: THREE.Material, ms: THREE.Matrix4[], cast = true) => {
      const o = new THREE.InstancedMesh(g.toBuffer(), m, ms.length);
      ms.forEach((x, i) => o.setMatrixAt(i, x));
      o.castShadow = cast;
      o.receiveShadow = true;
      o.computeBoundingSphere();
      this.group.add(o);
      this.tris += g.tris * ms.length;
      return o;
    };

    this.steps = [
      () => {
        // 束柱：z=30 右侧 与 z=75 左侧为断柱
        const pm: THREE.Matrix4[] = [], sm: THREE.Matrix4[] = [];
        for (const z of PIER_Z)
          for (const s of [-1, 1]) {
            const br = (z === 45 && s === 1) || (z === 75 && s === -1);
            if (!br) pm.push(mat([s * HX, 0, z]));
            if (!br && z !== -30) sm.push(mat([s * (HX - 1.0), 0, z]));
          }
        inst(pierGeo(), stone, pm);
        inst(shaftGeo(), stone, sm);
        const b = new Geo();
        b.merge(pierGeo(11, 3.1), mat([HX, 0, 45]));
        b.merge(pierGeo(8, 9.7), mat([-HX, 0, 75]));
        // 倒塌的柱段
        const R = rng(12);
        const drum = Cage.loft([cluster(1, 0), cluster(1, 3.1), cluster(1, 3.2)]).finish(0.06, 42);
        for (const [x, z, a] of [[8.5, 47, 20], [11.2, 42.5, -35], [7.2, 41.6, 70], [-9.6, 73, 15], [-7.0, 77.6, -50]]) b.merge(drum, mat([x, 1.2 + R() * 0.3, z], [90, a, R() * 40], 0.96));
        addMesh(b, stone);
      },
      () => {
        const am: THREE.Matrix4[] = [], om: THREE.Matrix4[] = [];
        for (const zc of [-22.5, 22.5, 37.5, 52.5, 67.5, 82.5, 97.5])
          for (const s of [-1, 1]) {
            if (!((zc === 37.5 || zc === 52.5) && s === 1) && !(zc === 67.5 && s === -1) && !(zc === 82.5 && s === -1)) am.push(mat([s * HX, 0, zc], [0, 90 * s, 0]));
            om.push(mat([s * 28, 0, zc], [0, 90 * s, 0]));
          }
        for (const s of [-1, 1])
          for (const zc of [-7.5, 7.5]) om.push(mat([s * 40, 0, zc], [0, 90 * s, 0], [1, 1.7, 1]));
        inst(arcadeGeo(), stone, am);
        inst(aisleGeo(), stone, om);
        // 袖廊侧墙 + 侧廊顶
        const g = new Geo();
        for (const s of [-1, 1])
          for (const z of [-15, 15]) g.merge(extrude([[0, -0.4], [24, -0.4], ...jag([24, 27 + s * 3], [0, 55], 22, 3.4, 7 + z + s * 3)], [archPts(12.5, -0.39, 5.6, 14, 8, 10)], 1.7, 0.14), mat([s * HX, 0, z], [0, s > 0 ? 0 : 180, 0]));
        for (const s of [-1, 1])
          for (const [z0, z1] of [[-30, -15], [15, 112]]) g.merge(Cage.box(13, 0.8, z1 - z0).finish(0.05), mat([s * 21.8, 24.6, (z0 + z1) / 2], [0, 0, -s * 4]));
        for (const s of [-1, 1])
          for (const z of PIER_Z.slice(1)) {
            const pts = Array.from({ length: 13 }, (_, i) => { const x = -6 + i; return [s * (21.5 + x), 16.5 + pointed(x, 6, 7), z] as P3; });
            g.merge(Cage.sweep(rect(0.9, 0.9, 0.2), pathFrames(pts, 18, [0, 0, 1])).finish(0.05, 40));
          }
        // 入口端墙
        g.merge(extrude([[-28, -0.4], [28, -0.4], [28, 60], [-28, 60]], [archPts(0, -0.39, 5, 12, 8, 10)], 2, 0.14), mat([0, 0, 113]));
        addMesh(g, stone);
      },
      () => {
        // 玫瑰窗墙
        const g = new Geo();
        const lan = [-9.4, -4.7, 0, 4.7, 9.4].map((x) => archPts(x, 3.6, 1.55, 9.6, 2.9, 7));
        g.merge(extrude([[-15, -0.4], [15, -0.4], ...jag([15, 52], [-15, 57], 24, 2.6, 41)], [circle(64, ROSE_R + 0.1).map(([x, y]) => [x, y + ROSE_Y] as P2), ...lan, ...[-7.5, 0, 7.5].map((x) => archPts(x, 42, 1.7, 47, 3.4, 7))], 2.6, 0.2), mat([0, 0, ROSE_Z - 0.6]));
        for (const s of [-1, 1]) g.merge(extrude([[0, -0.4], [14, -0.4], [14, 25], [0, 25]], [archPts(6.5, 5, 2, 12, 3.6, 8)], 2, 0.14), mat([s * HX, 0, ROSE_Z - 0.6], [0, s > 0 ? 0 : 180, 0]));
        addMesh(g, stone);
        const t = new Geo();
        const holes = roseHoles();
        t.merge(extrude(circle(72, ROSE_R + 0.3), holes.map((h) => h.p), 1.0, 0.13), mat([0, ROSE_Y, ROSE_Z]));
        for (const [r, w] of [[ROSE_R + 0.35, 1.0], [ROSE_R - 0.45, 0.42], [3.72, 0.34], [1.72, 0.26], [8.95, 0.26]] as P2[])
          t.merge(Cage.sweep(rect(w, w * 1.3, w * 0.28), arcFrames(r, 0, 360, 72, true), true).finish(0.03, 40), mat([0, ROSE_Y, ROSE_Z + 0.42]));
        addMesh(t, fine);
        // 残存彩窗
        const R = rng(5);
        const glass = new THREE.MeshBasicMaterial({ vertexColors: true, side: THREE.DoubleSide, transparent: true, opacity: 0.9, depthWrite: false });
        const cols = [[0.05, 0.22, 0.55], [0.55, 0.07, 0.03], [0.75, 0.38, 0.06], [0.03, 0.30, 0.34], [0.30, 0.08, 0.34]];
        for (const h of holes) {
          if (h.k === 9 || R() < (h.k === 2 ? 0.42 : 0.35)) continue;
          const sg = new THREE.ShapeGeometry(new THREE.Shape(toV(h.p)));
          const c = cols[Math.floor(R() * cols.length)], k = lerp(1.6, 3.4, R());
          const n = sg.getAttribute("position").count, ca = new Float32Array(n * 3);
          for (let i = 0; i < n; i++) { const q = k * lerp(0.7, 1.3, R()); ca[i * 3] = c[0] * q; ca[i * 3 + 1] = c[1] * q; ca[i * 3 + 2] = c[2] * q; }
          sg.setAttribute("color", new THREE.BufferAttribute(ca, 3));
          const m = new THREE.Mesh(sg, glass);
          m.position.set(0, ROSE_Y, ROSE_Z);
          this.group.add(m);
        }
      },
      () => {
        // 拱肋
        const g = new Geo();
        const prof: P2[] = [[-0.72, 0.9], [-0.72, 0.1], [-0.5, -0.05], [-0.5, -0.45], [-0.2, -0.62], [0, -0.85], [0.2, -0.62], [0.5, -0.45], [0.5, -0.05], [0.72, 0.1], [0.72, 0.9]];
        const slim: P2[] = prof.map(([x, y]) => [x * 0.62, y * 0.72]);
        const run = (pts: P3[], pr: P2[], n = 44) => {
          const fr = pathFrames(pts, n, [0, 1, 0]).map((f) => (f.y[1] < 0 ? { ...f, x: [-f.x[0], -f.x[1], -f.x[2]] as P3, y: [-f.y[0], -f.y[1], -f.y[2]] as P3 } : f));
          return Cage.sweep(pr, fr).finish(0.04, 40);
        };
        for (const z of PIER_Z) {
          const pts = Array.from({ length: 25 }, (_, i) => { const x = -HX + (i / 24) * 2 * HX; return [x, SPRING + pointed(x, HX, APEX) - 0.5, z] as P3; });
          g.merge(run(z === -30 || z === 105 ? pts : pts, prof));
        }
        const diag = (z0: number, sx: number, t1 = 1) => {
          const pts = Array.from({ length: 23 }, (_, i) => {
            const t = (i / 22) * t1;
            const x = sx * lerp(-HX, HX, t), z = lerp(z0, z0 + BAY, t);
            return [x, SPRING + pointed(x, HX, APEX) - 0.35, z] as P3;
          });
          return run(pts, slim, 36);
        };
        for (const z0 of [-30, 15, 30, 45, 60, 75, 90]) for (const s of [-1, 1]) if (!(z0 === 45 && s === -1) && !(z0 === 60 && s === 1)) g.merge(diag(z0, s, z0 === 60 || z0 === 45 ? 0.42 : 1));
        // 中庭残肋
        for (const s of [-1, 1]) {
          const mk = (z0: number, dz: number, t1: number) => {
            const pts = Array.from({ length: 14 }, (_, i) => { const t = (i / 13) * t1; const x = s * lerp(HX, -HX, t); return [x, SPRING + pointed(x, HX, APEX) - 0.35, z0 + dz * t] as P3; });
            g.merge(run(pts, slim, 24));
          };
          mk(-15, 30, s > 0 ? 0.24 : 0.36);
          mk(15, -30, s > 0 ? 0.33 : 0.2);
        }
        addMesh(g, stone);
      },
      () => this.group.add(this.vault(stone)),
      () => {
        // 祭坛
        const P = new Part("dais");
        P.add("s", Cage.lathe([[0, -0.4], [15.2, -0.4], [15.2, 0.3], [14.3, 0.3], [14.3, 0.6], [13.4, 0.6], [13.4, 0.9], [0, 0.9]], 72), { bevel: 0.06, ang: 20 });
        addMesh(P.slot("s"), stoneMaterial("dais", { color: 0xa09d94, scale: 0.13, moss: 1.05, bump: 1.4 }));
        const q = new Part("inlay");
        for (const [r, w] of [[3.6, 0.1], [7.6, 0.16], [8.1, 0.07], [11.9, 0.16], [12.5, 0.07]] as P2[]) q.add("g", Cage.sweep(rect(w, 0.06), arcFrames(r, 0, 360, 90, true), true), { p: [0, 0.9, 0], r: [-90, 0, 0], bevel: 0.01 });
        for (let i = 0; i < 24; i++) {
          const a = (i * 15 * Math.PI) / 180;
          q.add("g", Cage.box(0.07, 0.06, i % 2 ? 3.4 : 4.0), { p: [Math.sin(a) * (i % 2 ? 10 : 5.6), 0.9, Math.cos(a) * (i % 2 ? 10 : 5.6)], r: [0, i * 15, 0], bevel: 0.01 });
          q.add("g", Cage.prism([[0, -0.42], [0.16, 0], [0, 0.42], [-0.16, 0]], 0, 0.05), { p: [Math.sin(a) * 9.8, 0.9, Math.cos(a) * 9.8], r: [-90, i * 15, 0], bevel: 0.01 });
        }
        addMesh(q.slot("g"), glowMaterial("line"), false);
        this.rubble(stone, inst);
        this.relics(addMesh);
      },
      () => this.flora(inst),
      () => this.candles(inst),
      () => this.banners(),
      () => {
        const fl = new THREE.Mesh(new THREE.PlaneGeometry(110, 170, 1, 1), floorMaterial());
        fl.rotation.x = -Math.PI / 2;
        fl.position.set(0, 0, 45);
        fl.receiveShadow = true;
        this.group.add((this.floor = fl));
        this.lights();
        this.backdrop();
      },
    ];
  }

  private lights() {
    const s = this.sun;
    s.position.set(-1.5, 60, -100);
    s.target.position.set(0, 0, 0);
    s.castShadow = true;
    s.shadow.mapSize.set(2048, 4096);
    // 光空间：x 为宽度，y 近似 z·sin+y·cos
    Object.assign(s.shadow.camera, { left: -32, right: 32, bottom: -40, top: 66, near: 20, far: 240 });
    s.shadow.bias = -0.0005;
    s.shadow.normalBias = 0.05;
    s.shadow.radius = 2.2;
    this.group.add(s, s.target);
    const k = this.sky;
    k.position.set(9, 88, -16);
    k.target.position.set(0, 9, 1);
    k.castShadow = true;
    k.shadow.mapSize.set(1536, 1536);
    k.shadow.camera.near = 25;
    k.shadow.camera.far = 110;
    k.shadow.bias = -0.0004;
    k.shadow.normalBias = 0.04;
    k.shadow.radius = 2.5;
    this.group.add(k, k.target, this.hemi);
  }

  private backdrop() {
    const m = new THREE.ShaderMaterial({
      side: THREE.BackSide,
      depthWrite: false,
      vertexShader: `varying vec3 vD; void main(){ vD = position; vec4 p = projectionMatrix * mat4(mat3(viewMatrix)) * vec4(position, 1.0); gl_Position = p.xyww; }`,
      uniforms: { uDetail: U.uDetail, uTime: U.uTime },
      fragmentShader: `uniform sampler2D uDetail; uniform float uTime; varying vec3 vD; void main(){ vec3 d = normalize(vD); vec3 s = normalize(vec3(-0.015, 0.6, -1.0));
        float a = max(dot(d, s), 0.0); vec3 c = mix(vec3(0.34,0.43,0.52), vec3(0.50,0.64,0.78), smoothstep(0.0, 0.9, d.y));
        c += vec3(1.9, 2.2, 2.45) * pow(a, 5.0) + vec3(3.2, 3.5, 3.7) * pow(a, 40.0); vec2 q = d.xz / (abs(d.y) + 0.35); float n = texture2D(uDetail, q * 0.07 + uTime * 0.0008).a * 0.65 + texture2D(uDetail, q * 0.19 - uTime * 0.0012).a * 0.35; c *= 0.42 + 1.1 * smoothstep(0.25, 0.78, n); c *= smoothstep(-0.25, 0.1, d.y) * 0.9 + 0.1; gl_FragColor = vec4(c, 1.0); }`,
    });
    const o = new THREE.Mesh(new THREE.SphereGeometry(50, 32, 20), m);
    o.frustumCulled = false;
    o.renderOrder = -10;
    this.group.add(o);
  }

  private vault(stone: THREE.Material) {
    const g = new Geo();
    const c = 0.75, nx = 40;
    const z0 = -30, z1 = 105, nz = Math.round((z1 - z0) / c);
    const keep = (i: number, j: number) => {
      if (i < 0 || j < 0 || i >= nx || j >= nz) return false;
      const x = -HX + (i + 0.5) * c, z = z0 + (j + 0.5) * c;
      const n = noise2(x * 0.16 + 9, z * 0.16) * 0.62 + noise2(x * 0.55, z * 0.55 + 4) * 0.3;
      let h = 0.40;
      if (z > -16.5 && z < 16.5) h = lerp(-0.7, -0.12, smooth(7, 16.5, Math.abs(z))) - (Math.abs(x) < 12 ? 0.35 : 0);
      h -= 1.15 * Math.exp(-(((x - 6) / 6) ** 2 + ((z - 50) / 6.5) ** 2));
      h -= 1.1 * Math.exp(-(((x + 7) / 6) ** 2 + ((z - 76) / 7) ** 2));
      h -= 0.8 * Math.exp(-(((x + 3) / 4) ** 2 + ((z - 30) / 4) ** 2));
      return n < h;
    };
    const P = (i: number, j: number, up: number): P3 => {
      const x = -HX + i * c, z = z0 + j * c;
      return [x, vaultH(x, z) + up + noise2(x * 0.9, z * 0.9) * 0.05, z];
    };
    const N = (i: number, j: number): P3 => {
      const x = clamp(-HX + i * c, -HX + 0.4, HX - 0.4), z = z0 + j * c, e = 0.3;
      const dx = (vaultH(x + e, z) - vaultH(x - e, z)) / (2 * e), dz = (vaultH(x, z + e) - vaultH(x, z - e)) / (2 * e);
      const l = Math.hypot(dx, 1, dz);
      return [-dx / l, 1 / l, -dz / l];
    };
    const T = 0.55;
    for (let j = 0; j < nz; j++)
      for (let i = 0; i < nx; i++) {
        if (!keep(i, j)) continue;
        const q: [number, number][] = [[i, j], [i, j + 1], [i + 1, j + 1], [i + 1, j]];
        const t = q.map(([a, b]) => g.vert(P(a, b, T), N(a, b), 0));
        g.tri(t[0], t[1], t[2]); g.tri(t[0], t[2], t[3]);
        const u = q.map(([a, b]) => { const n = N(a, b); return g.vert(P(a, b, 0), [-n[0], -n[1], -n[2]], 0); });
        g.tri(u[2], u[1], u[0]); g.tri(u[3], u[2], u[0]);
        const side = (a: [number, number], b: [number, number], n: P3) => {
          const k = [g.vert(P(...a, 0), n, 0), g.vert(P(...b, 0), n, 0), g.vert(P(...b, T), n, 0), g.vert(P(...a, T), n, 0)];
          g.tri(k[0], k[1], k[2]); g.tri(k[0], k[2], k[3]);
        };
        if (!keep(i - 1, j)) side(q[0], q[1], [-1, 0, 0]);
        if (!keep(i, j + 1)) side(q[1], q[2], [0, 0, 1]);
        if (!keep(i + 1, j)) side(q[2], q[3], [1, 0, 0]);
        if (!keep(i, j - 1)) side(q[3], q[0], [0, 0, -1]);
      }
    const m = new THREE.Mesh(g.toBuffer(), stone);
    m.castShadow = m.receiveShadow = true;
    this.tris += g.tris;
    return m;
  }

  private rubble(stone: THREE.Material, inst: (g: Geo, m: THREE.Material, ms: THREE.Matrix4[], c?: boolean) => THREE.InstancedMesh) {
    const R = rng(99);
    const rocks = [0, 1, 2, 3].map((s) => rockGeo(s * 13 + 1));
    const ms: THREE.Matrix4[][] = [[], [], [], []];
    const put = (x: number, z: number, s: number, y = 0) => ms[Math.floor(R() * 4)].push(mat([x, y + s * 0.18, z], [R() * 360, R() * 360, R() * 360], [s * lerp(0.8, 1.5, R()), s * lerp(0.55, 0.9, R()), s * lerp(0.8, 1.3, R())]));
    const pile = (cx: number, cz: number, n: number, rad: number, big: number) => {
      for (let i = 0; i < n; i++) {
        const a = R() * 6.28, r = rad * Math.sqrt(R());
        const s = lerp(0.12, big, Math.pow(R(), 2.6));
        put(cx + Math.cos(a) * r, cz + Math.sin(a) * r, s, Math.max(0, (1 - r / rad) * big * 0.55 * R()));
      }
    };
    pile(10, 46, 90, 7, 2.1);
    pile(-10, 75, 80, 6.5, 1.9);
    pile(-17, -8, 60, 6, 2.4);
    pile(18, 6, 60, 6, 2.2);
    pile(-19, 11, 40, 4, 1.7);
    pile(16, -10, 40, 4, 1.5);
    pile(-13, 26, 40, 4, 1.2);
    pile(12, 22, 26, 3, 0.9);
    for (let i = 0; i < 120; i++) put((R() - 0.5) * 26, 8 + R() * 90, lerp(0.05, 0.34, R() * R()));
    for (let i = 0; i < 46; i++) { const a = R() * 6.28, r = lerp(5, 13, R()); put(Math.sin(a) * r, Math.cos(a) * r, lerp(0.08, 0.5, R() * R()), 0.9); }
    // 剑尖裂石
    for (let i = 0; i < 16; i++) { const a = (i / 16) * 6.28; const r = 1.2 + R() * 0.9; ms[i % 4].push(mat([Math.cos(a) * r, 0.95, 7.6 + Math.sin(a) * r * 0.75], [lerp(-35, 35, R()), R() * 360, lerp(-35, 35, R())], lerp(0.35, 0.95, R()))); }
    rocks.forEach((g, i) => inst(g, stone, ms[i]));
  }

  private relics(addMesh: (g: Geo, m: THREE.Material, c?: boolean) => THREE.Mesh) {
    // 殉葬巨剑
    const p = swordPart();
    const st = armorMaterial({ key: "relic", color: 0x5b5a58, metal: 0.85, rough: 0.55, wear: 0x9a968e, wearAmt: 0.8, scale: 0.12, bump: 0.8, moss: 1.2 });
    const go = armorMaterial({ key: "relicg", color: 0x6d5430, metal: 0.9, rough: 0.5, wear: 0xb09058, wearAmt: 0.6, scale: 0.2, bump: 0.6, moss: 0.9 });
    const spots: [P3, P3, number][] = [
      [[-11.5, 10.2, -13], [6, 30, -9], 0.9], [[12.2, 9.4, -11], [-4, -20, 12], 0.86], [[-19.5, 8.6, 24], [8, 60, -14], 0.8],
      [[21, 9.4, 33], [-9, 100, 8], 0.85], [[-22, 7.8, 50], [12, 20, 17], 0.78], [[20.5, 8.8, 62], [5, 70, -13], 0.8], [[-10.4, 8.2, 41], [-7, 15, 15], 0.74], [[23.5, 10, -2], [10, 80, 16], 0.95], [[-25, 9.6, 3], [-8, 70, -12], 0.92],
    ];
    const a = new Geo(), b = new Geo();
    for (const [o, r, s] of spots) {
      const m = mat(o, r, s);
      for (const k of ["steel", "dark", "armor"]) a.merge(p.slot(k), m);
      b.merge(p.slot("gold"), m);
    }
    addMesh(a, st);
    addMesh(b, go);
    // 铁链
    const link = Cage.sweep(circle(6, 0.05), [...arcFrames(0.16, -90, 90, 6).map((f) => ({ ...f, o: [f.o[0] + 0.12, f.o[1], 0] as P3 })), ...arcFrames(0.16, 90, 270, 6).map((f) => ({ ...f, o: [f.o[0] - 0.12, f.o[1], 0] as P3 }))], true).finish(0, 60);
    const g = new Geo();
    const R = rng(3);
    const chain = (A: P3, B: P3, sag: number) => {
      const L = Math.hypot(A[0] - B[0], A[1] - B[1], A[2] - B[2]) + sag;
      const n = Math.floor(L / 0.42);
      const cv = new THREE.QuadraticBezierCurve3(new THREE.Vector3(...A), new THREE.Vector3((A[0] + B[0]) / 2, (A[1] + B[1]) / 2 - sag * 2, (A[2] + B[2]) / 2), new THREE.Vector3(...B));
      for (let i = 0; i < n; i++) {
        const q = cv.getPointAt((i + 0.5) / n), t = cv.getTangentAt((i + 0.5) / n);
        const m = new THREE.Matrix4().compose(q, new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(1, 0, 0), t).multiply(new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(1, 0, 0), i % 2 ? Math.PI / 2 : 0)), new THREE.Vector3(1.15, 1.15, 1.15));
        g.merge(link, m);
      }
    };
    for (let i = 0; i < 7; i++) { const x = lerp(-12, 12, R()), z = [15, 30, 60, 75, -15][i % 5]; const y = SPRING + pointed(x, HX, APEX) - 1.4; chain([x, y, z], [x + 0.01, y - lerp(7, 17, R()), z], 0); }
    addMesh(g, st);
    g.p.length = g.n.length = g.e.length = g.i.length = 0;
    chain([-14, 33, -15], [-4.6, 13.8, -2.8], 2.5);
    chain([14, 34, -15], [5.2, 14.4, -2.6], 2.2);
    chain([-14, 30, -15], [-3.0, 9.0, -3.6], 2.8);
    this.binding = addMesh(g, st);
  }

  /** 摆动顶点：风 */
  private windy(m: THREE.MeshStandardMaterial, key: string, amp: number) {
    return inject(m, {
      key: "wind-" + key,
      uniforms: { uTime: U.uTime, uWind: this.windU, uWave: U.uWave, uCore: U.uCore, uEmber: U.uEmber },
      vPars: "uniform float uTime, uWind;",
      vMain: /* glsl */ `
        #ifdef USE_INSTANCING
        { vec3 o = instanceMatrix[3].xyz; float k = max(0.0, position.y);
          float w = sin(uTime * 1.7 + o.x * 0.6 + o.z * 0.45) * 0.5 + sin(uTime * 3.9 + o.x * 1.9) * 0.2 * (0.3 + uWind);
          vec2 delta = o.xz-vec2(-2.6,-1.8);
          float lag = uTime-70.6-length(delta)/22.0;
          float shock = step(0.,lag)*exp(-max(0.,lag)*4.)*sin(lag*26.);
          transformed.xz += delta/(length(delta)+.01)*k*k*shock*.72;
          transformed.xz += vec2(w * 0.5 + uWind * 0.35, w * 0.35 + uWind * 0.6) * k * k * ${amp.toFixed(2)} * (0.35 + uWind); }
        #endif`,
      pars: "uniform float uWave; uniform vec3 uCore, uEmber;",
      color: "diffuseColor.rgb *= 0.55 + 0.7 * fract(sin(dot(floor(vWP.xz * 2.0), vec2(12.9, 78.2))) * 43758.5);",
      emissive: "{ float dc = distance(vWP, uCore) - uWave; totalEmissiveRadiance += uEmber * exp(-dc * dc * 0.4) * step(0.01, uWave) * exp(-uWave * 0.04) * 2.0; }",
    });
  }

  private flora(inst: (g: Geo, m: THREE.Material, ms: THREE.Matrix4[], c?: boolean) => THREE.InstancedMesh) {
    const R = rng(2024);
    // 草
    const blade = new Geo();
    for (let k = 0; k < 4; k++) {
      const a = k * 1.7, h = [0.62, 0.48, 0.55, 0.36][k], b = 0.16;
      const dx = Math.cos(a), dz = Math.sin(a), ox = dx * 0.05, oz = dz * 0.05;
      let prev: number[] = [];
      for (let i = 0; i <= 3; i++) {
        const t = i / 3, w = 0.022 * (1 - t * 0.92), y = h * t, bd = b * t * t;
        const n: P3 = [dx * 0.4, 0.9, dz * 0.4];
        const p0: P3 = [ox + dx * bd - dz * w, y, oz + dz * bd + dx * w], p1: P3 = [ox + dx * bd + dz * w, y, oz + dz * bd - dx * w];
        const ids = [blade.vert(p0, n, 0), blade.vert(p1, n, 0)];
        if (i) { blade.tri(prev[0], prev[1], ids[1]); blade.tri(prev[0], ids[1], ids[0]); }
        prev = ids;
      }
    }
    const gm: THREE.Matrix4[] = [], fm: THREE.Matrix4[] = [];
    const patch = (cx: number, cz: number, r: number, n: number, y: number, fl: number) => {
      for (let i = 0; i < n; i++) {
        const a = R() * 6.28, q = r * Math.sqrt(R());
        const x = cx + Math.cos(a) * q, z = cz + Math.sin(a) * q;
        if (noise2(x * 0.33 + 5, z * 0.33) < -0.08) continue;
        const s = lerp(0.6, 1.5, R());
        (R() < fl ? fm : gm).push(mat([x, y, z], [lerp(-9, 9, R()), R() * 360, lerp(-9, 9, R())], s));
      }
    };
    patch(0, 0, 13.2, 5200, 0.9, 0.12);
    patch(0, 9, 5, 1100, 0.9, 0.3);
    patch(-15, -8, 6, 700, 0.05, 0.08);
    patch(16, 6, 6, 700, 0.05, 0.08);
    patch(11, 45, 5, 420, 0.05, 0.06);
    patch(-10, 75, 5, 380, 0.05, 0.06);
    for (const z of PIER_Z.slice(1)) for (const s of [-1, 1]) patch(s * 14, z + 1.5, 2.7, 80, 0.05, 0.08);
    const grass = this.windy(new THREE.MeshStandardMaterial({ color: 0x50602e, roughness: 0.75, side: THREE.DoubleSide, envMapIntensity: 0.5 }), "grass", 1.5);
    inst(blade, grass, gm, false);
    // 白花
    const flower = new Geo();
    flower.merge(Cage.tube([[0, 0, 0], [0.02, 0.25, 0.01], [0.05, 0.52, 0.02]], 0.008, 4, 4).finish(0, 80));
    const petal = new Geo();
    for (let k = 0; k < 6; k++) {
      const a = (k / 6) * 6.283, c = Math.cos(a), s = Math.sin(a);
      const p = (r: number, w: number, y: number): P3 => [0.05 + c * r - s * w, 0.52 + y, 0.02 + s * r + c * w];
      const n: P3 = [c * 0.3, 0.95, s * 0.3];
      const i0 = petal.vert(p(0.01, 0, 0), n, 0), i1 = petal.vert(p(0.06, -0.034, 0.035), n, 0), i2 = petal.vert(p(0.115, 0, 0.03), n, 0), i3 = petal.vert(p(0.06, 0.034, 0.035), n, 0);
      petal.tri(i0, i1, i2); petal.tri(i0, i2, i3);
    }
    inst(flower, grass, fm, false);
    inst(petal, this.windy(new THREE.MeshStandardMaterial({ color: 0xf3efe4, roughness: 0.6, side: THREE.DoubleSide, emissive: 0x8fa3b8, emissiveIntensity: 0.10 }), "petal", 1.5), fm, false);
    // 垂藤
    const vine = new Geo();
    const lm: THREE.Matrix4[] = [];
    const strand = (o: P3, L: number) => {
      const pts: P3[] = [];
      let x = o[0], z = o[2];
      const n = Math.max(3, Math.floor(L / 1.4));
      for (let i = 0; i <= n; i++) {
        pts.push([x, o[1] - (L * i) / n, z]);
        x += (R() - 0.5) * 0.35; z += (R() - 0.5) * 0.35;
      }
      vine.merge(Cage.tube(pts, 0.035, 5, n * 2).finish(0, 80));
      const cv = new THREE.CatmullRomCurve3(pts.map((p) => new THREE.Vector3(...p)));
      const m = Math.floor(L * 5);
      for (let i = 0; i < m; i++) { const p = cv.getPoint(R()); lm.push(mat([p.x, p.y, p.z], [lerp(20, 80, R()), R() * 360, lerp(-30, 30, R())], lerp(0.16, 0.42, R()))); }
    };
    for (let i = 0; i < 58; i++) {
      const s = R() < 0.5 ? -1 : 1;
      if (i < 26) { const z = [-15, 15][i % 2], x = lerp(-13, 13, R()); strand([x, SPRING + pointed(x, HX, APEX) - 1.1, z + (R() - 0.5)], lerp(3, 15, R() * R())); }
      else if (i < 46) strand([s * (HX - 0.9), lerp(30, 39, R()), lerp(16, 100, R())], lerp(3, 12, R()));
      else { const a = R() * 6.28; strand([Math.cos(a) * ROSE_R * 0.99, ROSE_Y + Math.sin(a) * ROSE_R * 0.99, ROSE_Z + 0.9], lerp(2, 7, R())); }
    }
    const vm = new THREE.Mesh(vine.toBuffer(), new THREE.MeshStandardMaterial({ color: 0x2b2a18, roughness: 0.9 }));
    vm.castShadow = true;
    this.group.add(vm);
    const leaf = new Geo();
    const n: P3 = [0, 0.96, 0.28];
    const L = ([[0, 0, 0], [0.32, 0.05, 0.3], [0.38, 0.0, 0.72], [0, -0.05, 1.25], [-0.38, 0.0, 0.72], [-0.32, 0.05, 0.3], [0, 0.1, 0.55]] as P3[]).map((p) => leaf.vert(p, n, 0));
    for (let i = 0; i < 6; i++) leaf.tri(L[6], L[i], L[(i + 1) % 6]);
    inst(leaf, this.windy(new THREE.MeshStandardMaterial({ color: 0x3f5226, roughness: 0.6, side: THREE.DoubleSide, envMapIntensity: 0.6 }), "leaf", 0.25), lm, true);
  }

  private candles(inst: (g: Geo, m: THREE.Material, ms: THREE.Matrix4[], c?: boolean) => THREE.InstancedMesh) {
    const R = rng(66);
    const body = Cage.lathe([[0.055, 0], [0.06, 0.02], [0.05, 0.05], [0.047, 0.26], [0.052, 0.31], [0.034, 0.325], [0.01, 0.30], [0, 0.30]], 10).finish(0.004, 40);
    const ms: THREE.Matrix4[] = [], fl: THREE.Matrix4[] = [];
    const put = (x: number, y: number, z: number) => {
      const s = lerp(1.0, 2.1, R()), h = s * lerp(0.6, 1.7, R());
      ms.push(mat([x, y, z], [0, R() * 360, 0], [s, h, s]));
      fl.push(new THREE.Matrix4().makeTranslation(x, y + 0.325 * h, z).scale(new THREE.Vector3(s, s, s)));
    };
    for (let i = 0; i < 150; i++) { const a = lerp(-1.25, 1.25, R()) + (R() < 0.12 ? Math.PI : 0), k = Math.floor(R() * 3); const r = [14.72, 13.85, 12.95][k] + (R() - 0.5) * 0.5; if (Math.abs(a) > 0.44) put(Math.sin(a) * r, [0.3, 0.6, 0.9][k], Math.cos(a) * r); }
    for (const z of PIER_Z.slice(2, 7)) for (const s of [-1, 1]) for (let i = 0; i < 13; i++) { const a = lerp(-1.5, 1.5, R()); const r = lerp(2.9, 4.0, R()); put(s * HX - s * Math.cos(a) * r, 0.02, z + Math.sin(a) * r); }
    inst(body, new THREE.MeshStandardMaterial({ color: 0xcbbf9e, roughness: 0.55, emissive: 0x4a2208, emissiveIntensity: 0.12 }), ms, false);
    const q = new THREE.PlaneGeometry(0.17, 0.30).translate(0, 0.085, 0);
    const m = new THREE.ShaderMaterial({
      transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
      uniforms: { uTime: U.uTime, uWave: U.uWave, uCore: U.uCore },
      vertexShader: `varying vec2 vUv; varying float vOn; uniform float uTime, uWave; uniform vec3 uCore;
        void main(){ vUv = uv; vec3 o = (modelMatrix * instanceMatrix * vec4(0.,0.,0.,1.)).xyz; float s = length(instanceMatrix[0].xyz);
          float d = distance(o, uCore); vOn = smoothstep(uWave, uWave - 4.0, d) * step(0.01, uWave); vOn *= 0.8 + 0.2 * sin(uTime * 13.0 + o.x * 9.0 + o.z * 7.0) * sin(uTime * 7.3 + o.z * 5.0);
          vec3 r = normalize(vec3(viewMatrix[0][0], 0.0, viewMatrix[2][0])); vec3 p = o + (r * (position.x + sin(uTime * 6.0 + o.x * 7.0) * 0.02 * position.y) + vec3(0.,1.,0.) * position.y * (0.6 + 0.4 * vOn)) * s;
          gl_Position = projectionMatrix * viewMatrix * vec4(p, 1.0); }`,
      fragmentShader: `varying vec2 vUv; varying float vOn; void main(){ vec2 p = (vUv - vec2(0.5, 0.0)) * vec2(2.0, 1.0); float y = p.y;
          float w = 0.002 + 0.36 * sin(pow(clamp(y * 1.12, 0.0, 1.0), 0.55) * 3.1416); float f = (1.0 - smoothstep(w * 0.25, w, abs(p.x))) * step(0.02, y) * step(y, 0.885);
          float g = exp(-dot(p - vec2(0.0, 0.34), p - vec2(0.0, 0.34)) * 7.0) * 0.12;
          vec3 c = mix(vec3(1.0, 0.36, 0.08), vec3(1.0, 0.78, 0.42), f) * (f * 9.0 + g * 3.0) * vOn; gl_FragColor = vec4(c, 1.0); }`,
    });
    this.flame = new THREE.InstancedMesh(q, m, fl.length);
    fl.forEach((x, i) => this.flame.setMatrixAt(i, x));
    this.flame.frustumCulled = false;
    this.group.add(this.flame);
  }

  private banners() {
    const S = 512;
    const c = document.createElement("canvas");
    c.width = S / 2; c.height = S * 2;
    const x = c.getContext("2d")!;
    x.fillStyle = "#4a1012"; x.fillRect(0, 0, c.width, c.height);
    x.fillStyle = "#390b0d"; for (let i = 0; i < 90; i++) x.fillRect(i * 3, 0, 1, c.height);
    x.strokeStyle = "#a8823c"; x.lineWidth = 9; x.strokeRect(16, -20, c.width - 32, c.height + 60); x.lineWidth = 3; x.strokeRect(30, -20, c.width - 60, c.height + 60);
    x.translate(c.width / 2, 330);
    x.lineWidth = 8; x.beginPath(); x.arc(0, 0, 62, 0, 7); x.stroke(); x.lineWidth = 3; x.beginPath(); x.arc(0, 0, 48, 0, 7); x.stroke();
    x.fillStyle = "#a8823c";
    for (let i = 0; i < 16; i++) { x.save(); x.rotate((i * Math.PI) / 8); x.beginPath(); x.moveTo(-6, -70); x.lineTo(0, i % 2 ? -92 : -118); x.lineTo(6, -70); x.fill(); x.restore(); }
    x.beginPath(); x.moveTo(-9, -30); x.lineTo(9, -30); x.lineTo(5, 330); x.lineTo(0, 380); x.lineTo(-5, 330); x.fill(); x.fillRect(-44, -30, 88, 11);
    const tex = new THREE.CanvasTexture(c);
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.anisotropy = 8;
    const w = 4.0, h = 16;
    const g = new THREE.PlaneGeometry(w, h, 24, 70).translate(0, -h / 2, 0);
    const pos = g.getAttribute("position");
    for (let i = 0; i < pos.count; i++) { const X = pos.getX(i), Y = pos.getY(i); pos.setZ(i, Math.sin(X * 2.6 + 0.6) * 0.13 * (0.3 - Y / h) + Math.sin(Y * 0.7 + X) * 0.12); }
    g.computeVertexNormals();
    const mk = (seed: number) => inject(new THREE.MeshStandardMaterial({ map: tex, roughness: 0.92, side: THREE.DoubleSide, envMapIntensity: 0.35 }), {
      key: "banner" + seed,
      uniforms: { uTime: U.uTime, uWind: this.windU, uStone: U.uStone },
      vPars: "uniform float uTime, uWind;",
      vMain: `{ float k = clamp(-position.y / 16.0, 0.0, 1.0); transformed.z += (sin(uTime * 1.1 + position.y * 0.5 + ${seed.toFixed(1)}) * 0.22 + sin(uTime * 2.7 + position.x * 1.4 + position.y * 0.9) * 0.07) * k * (1.0 + uWind * 4.0) + uWind * k * k * 2.6; }`,
      pars: "uniform sampler2D uStone;",
      color: `{ vec4 n = texture2D(uStone, vOP.xy * vec2(0.07, 0.045) + ${(seed * 0.17).toFixed(2)}); float e = -vOP.y / 16.0; float a = n.a * 0.75 + n.b * 0.12 + (1.0 - smoothstep(0.55, 1.02, e)) * 0.62 + smoothstep(1.0, 0.9, abs(vOP.x) / 2.0) * 0.10; if (a < 0.56) discard; diffuseColor.rgb *= 0.35 + 0.85 * n.a; }`,
    });
    [[-1, 15, 1.2], [1, 15, 4.1], [-1, 30, 2.6], [1, 30, 6.0], [-1, 60, 3.3], [1, 60, 8.2], [1, 75, 5.2], [-1, 45, 7.4]].forEach(([s, z, sd]) => {
      const m = new THREE.Mesh(g, mk(sd));
      m.position.set(s * (HX - 2.6), 31.5, z);
      m.rotation.y = -s * 0.32;
      m.receiveShadow = true;
      m.castShadow = true;
      this.group.add(m);
      const rod = new THREE.Mesh(Cage.lathe([[0, -2.4], [0.12, -2.35], [0.09, -2.1], [0.07, 0], [0.09, 2.1], [0.12, 2.35], [0, 2.4]], 10).at([0, 0, 0], [0, 0, 90]).finish(0.01).toBuffer(), new THREE.MeshStandardMaterial({ color: 0x5a4526, metalness: 0.9, roughness: 0.5 }));
      rod.position.copy(m.position);
      rod.rotation.y = m.rotation.y;
      this.group.add(rod);
    });
  }
}

export function rockGeo(seed: number) {
  const b = new THREE.IcosahedronGeometry(0.5, 1);
  const c = new Cage();
  const p = b.getAttribute("position");
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i), y = p.getY(i), z = p.getZ(i);
    const k = 1 + noise2(x * 2.2 + seed, y * 2.2 + z * 1.7) * 0.55 + noise2(z * 4 + seed * 2, x * 4 - y * 3) * 0.2;
    const cl = (v: number, m: number) => clamp(v, -m, m);
    c.v.push([cl(x * k, 0.42), cl(y * k, 0.36), cl(z * k, 0.45)]);
    if (i % 3 === 2) c.f.push([i - 2, i - 1, i]);
  }
  return c.weld(1e-3).finish(0.022, 16);
}
