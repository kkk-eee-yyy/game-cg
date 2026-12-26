/**
 * 程序化硬表面建模工具库
 * ------------------------------------------------------------------
 * Cage  : 低模笼（多边形网格），支持放样 / 扫掠 / 车削 / 内插挤出 / 壳体 / 镶边
 * finish: 按角度自动倒角 + 平滑组 + 加权法线，等价于 DCC 里的 Bevel + Weighted Normal
 * Part  : 一个刚性零件，按材质槽合并几何
 */
import * as THREE from "three";

export type P3 = [number, number, number];
export type P2 = [number, number];
export type Surf = (u: number, v: number) => P3;

export const add = (a: P3, b: P3): P3 => [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
export const sub = (a: P3, b: P3): P3 => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
export const mul = (a: P3, s: number): P3 => [a[0] * s, a[1] * s, a[2] * s];
export const dot = (a: P3, b: P3) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
export const cross = (a: P3, b: P3): P3 => [
  a[1] * b[2] - a[2] * b[1],
  a[2] * b[0] - a[0] * b[2],
  a[0] * b[1] - a[1] * b[0],
];
export const len = (a: P3) => Math.hypot(a[0], a[1], a[2]);
export const norm = (a: P3): P3 => {
  const l = Math.hypot(a[0], a[1], a[2]) || 1;
  return [a[0] / l, a[1] / l, a[2] / l];
};
export const mix3 = (a: P3, b: P3, t: number): P3 => [
  a[0] + (b[0] - a[0]) * t,
  a[1] + (b[1] - a[1]) * t,
  a[2] + (b[2] - a[2]) * t,
];
export const clamp = (x: number, a = 0, b = 1) => Math.min(b, Math.max(a, x));
export const lerp = (a: number, b: number, t: number) => a + (b - a) * t;
export const smooth = (a: number, b: number, x: number) => {
  const t = clamp((x - a) / (b - a));
  return t * t * (3 - 2 * t);
};

export function rng(seed: number) {
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = s;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const RAD = Math.PI / 180;

export function mat(p: P3 = [0, 0, 0], r: P3 = [0, 0, 0], s: number | P3 = 1) {
  const sc = typeof s === "number" ? new THREE.Vector3(s, s, s) : new THREE.Vector3(...s);
  return new THREE.Matrix4().compose(
    new THREE.Vector3(...p),
    new THREE.Quaternion().setFromEuler(new THREE.Euler(r[0] * RAD, r[1] * RAD, r[2] * RAD, "XYZ")),
    sc,
  );
}
const MIRROR = new THREE.Matrix4().makeScale(-1, 1, 1);

/* ------------------------------------------------------------------ */
/* Geo                                                                  */
/* ------------------------------------------------------------------ */
export class Geo {
  p: number[] = [];
  n: number[] = [];
  e: number[] = [];
  i: number[] = [];

  get tris() {
    return this.i.length / 3;
  }
  vert(p: P3, n: P3, e: number) {
    this.p.push(p[0], p[1], p[2]);
    this.n.push(n[0], n[1], n[2]);
    this.e.push(e);
    return this.e.length - 1;
  }
  tri(a: number, b: number, c: number) {
    this.i.push(a, b, c);
  }
  merge(g: Geo, m?: THREE.Matrix4) {
    const base = this.e.length;
    const cnt = g.e.length;
    if (!m) {
      for (let k = 0; k < cnt * 3; k++) {
        this.p.push(g.p[k]);
        this.n.push(g.n[k]);
      }
      for (let k = 0; k < cnt; k++) this.e.push(g.e[k]);
      for (let k = 0; k < g.i.length; k++) this.i.push(g.i[k] + base);
      return this;
    }
    const q = m.elements;
    const nm = new THREE.Matrix3().getNormalMatrix(m).elements;
    const flip = m.determinant() < 0;
    for (let k = 0; k < cnt; k++) {
      const x = g.p[k * 3], y = g.p[k * 3 + 1], z = g.p[k * 3 + 2];
      this.p.push(
        q[0] * x + q[4] * y + q[8] * z + q[12],
        q[1] * x + q[5] * y + q[9] * z + q[13],
        q[2] * x + q[6] * y + q[10] * z + q[14],
      );
      const a = g.n[k * 3], b = g.n[k * 3 + 1], c = g.n[k * 3 + 2];
      let nx = nm[0] * a + nm[3] * b + nm[6] * c;
      let ny = nm[1] * a + nm[4] * b + nm[7] * c;
      let nz = nm[2] * a + nm[5] * b + nm[8] * c;
      const l = Math.hypot(nx, ny, nz) || 1;
      nx /= l; ny /= l; nz /= l;
      this.n.push(nx, ny, nz);
      this.e.push(g.e[k]);
    }
    for (let k = 0; k < g.i.length; k += 3) {
      if (flip) this.i.push(g.i[k] + base, g.i[k + 2] + base, g.i[k + 1] + base);
      else this.i.push(g.i[k] + base, g.i[k + 1] + base, g.i[k + 2] + base);
    }
    return this;
  }
  static fromBuffer(bg: THREE.BufferGeometry, edge = 0) {
    const g = new Geo();
    const pos = bg.getAttribute("position");
    const nor = bg.getAttribute("normal");
    for (let k = 0; k < pos.count; k++) {
      g.p.push(pos.getX(k), pos.getY(k), pos.getZ(k));
      g.n.push(nor.getX(k), nor.getY(k), nor.getZ(k));
      g.e.push(edge);
    }
    if (bg.index) for (let k = 0; k < bg.index.count; k++) g.i.push(bg.index.getX(k));
    else for (let k = 0; k < pos.count; k++) g.i.push(k);
    return g;
  }
  toBuffer() {
    const b = new THREE.BufferGeometry();
    b.setAttribute("position", new THREE.BufferAttribute(new Float32Array(this.p), 3));
    b.setAttribute("normal", new THREE.BufferAttribute(new Float32Array(this.n), 3));
    b.setAttribute("edge", new THREE.BufferAttribute(new Float32Array(this.e), 1));
    b.setIndex(
      this.e.length > 65535
        ? new THREE.BufferAttribute(new Uint32Array(this.i), 1)
        : new THREE.BufferAttribute(new Uint16Array(this.i), 1),
    );
    return b;
  }
}

/* ------------------------------------------------------------------ */
/* polygon helpers                                                      */
/* ------------------------------------------------------------------ */
function newell(pts: P3[]): P3 {
  let x = 0, y = 0, z = 0;
  for (let i = 0; i < pts.length; i++) {
    const a = pts[i], b = pts[(i + 1) % pts.length];
    x += (a[1] - b[1]) * (a[2] + b[2]);
    y += (a[2] - b[2]) * (a[0] + b[0]);
    z += (a[0] - b[0]) * (a[1] + b[1]);
  }
  return [x, y, z];
}

function cornerInset(prev: P3, p: P3, next: P3, n: P3, w: number, sp: boolean, sn: boolean): P3 {
  if (!sp && !sn) return p;
  const d1 = norm(sub(prev, p));
  const d2 = norm(sub(next, p));
  const s = dot(cross(d2, d1), n);
  if (Math.abs(s) < 0.03) return add(p, mul(norm(cross(n, d2)), w));
  const k = clamp(w / s, -5 * w, 5 * w);
  if (sp && sn) return add(p, mul(add(d1, d2), k));
  if (sp) return add(p, mul(d2, k));
  return add(p, mul(d1, k));
}

function safeWidth(pts: P3[], w: number, sharp?: boolean[]) {
  const k = pts.length;
  const use: number[] = [];
  for (let j = 0; j < k; j++) {
    const d1 = norm(sub(pts[(j + k - 1) % k], pts[j]));
    const d2 = norm(sub(pts[(j + 1) % k], pts[j]));
    const c = clamp(dot(d1, d2), -0.999, 0.999);
    use.push(Math.sqrt((1 + c) / (1 - c)) + 0.02);
  }
  let r = w;
  for (let j = 0; j < k; j++) {
    const L = len(sub(pts[(j + 1) % k], pts[j]));
    if (sharp && !sharp[j] && !sharp[(j + 1) % k] && !sharp[(j + k - 1) % k]) continue;
    r = Math.min(r, (0.46 * L) / Math.max(0.35, (use[j] + use[(j + 1) % k]) * 0.5) / 1);
  }
  return r;
}

export function insetPoly(pts: P3[], n: P3, m: number): P3[] {
  const w = safeWidth(pts, m);
  const k = pts.length;
  return pts.map((p, j) => cornerInset(pts[(j + k - 1) % k], p, pts[(j + 1) % k], n, w, true, true));
}

function triangulate(pts: P3[], n: P3): number[][] {
  const k = pts.length;
  if (k === 3) return [[0, 1, 2]];
  const ref: P3 = Math.abs(n[1]) < 0.9 ? [0, 1, 0] : [1, 0, 0];
  const ax = norm(cross(ref, n));
  const ay = cross(n, ax);
  const q = pts.map((p) => new THREE.Vector2(dot(p, ax), dot(p, ay)));
  if (k === 4) {
    let convex = true;
    for (let j = 0; j < 4; j++) {
      const a = q[j], b = q[(j + 1) % 4], c = q[(j + 2) % 4];
      if ((b.x - a.x) * (c.y - b.y) - (b.y - a.y) * (c.x - b.x) < 0) convex = false;
    }
    if (convex) {
      return q[0].distanceToSquared(q[2]) <= q[1].distanceToSquared(q[3])
        ? [[0, 1, 2], [0, 2, 3]]
        : [[1, 2, 3], [1, 3, 0]];
    }
  }
  return THREE.ShapeUtils.triangulateShape(q, []);
}

/* ------------------------------------------------------------------ */
/* Cage                                                                 */
/* ------------------------------------------------------------------ */
export interface Frame {
  o: P3;
  x: P3;
  y: P3;
  s?: number | P2;
}

export class Cage {
  v: P3[] = [];
  f: number[][] = [];

  static box(w: number, h: number, d: number, o: { tx?: number; tz?: number; sx?: number; sz?: number } = {}) {
    const c = new Cage();
    const { tx = 1, tz = 1, sx = 0, sz = 0 } = o;
    const x = w / 2, y = h / 2, z = d / 2;
    c.v = [
      [-x, -y, z], [x, -y, z], [x, -y, -z], [-x, -y, -z],
      [-x * tx + sx, y, z * tz + sz], [x * tx + sx, y, z * tz + sz],
      [x * tx + sx, y, -z * tz + sz], [-x * tx + sx, y, -z * tz + sz],
    ];
    c.f = [[0, 1, 5, 4], [1, 2, 6, 5], [2, 3, 7, 6], [3, 0, 4, 7], [4, 5, 6, 7], [3, 2, 1, 0]];
    return c;
  }

  static loft(rings: P3[][], caps = true, closed = false) {
    const c = new Cage();
    const n = rings[0].length, m = rings.length;
    for (const r of rings) for (const p of r) c.v.push(p);
    for (let i = 0; i < (closed ? m : m - 1); i++) {
      const i2 = (i + 1) % m;
      for (let j = 0; j < n; j++) {
        const j2 = (j + 1) % n;
        c.f.push([i * n + j, i * n + j2, i2 * n + j2, i2 * n + j]);
      }
    }
    if (caps && !closed) {
      c.f.push(Array.from({ length: n }, (_, j) => n - 1 - j));
      c.f.push(Array.from({ length: n }, (_, j) => (m - 1) * n + j));
    }
    return c.weld().orient();
  }

  /** 2D 轮廓沿 z 挤出 */
  static prism(outline: P2[], z0: number, z1: number, s = 1) {
    return Cage.loft([
      outline.map(([x, y]) => [x, y, z0] as P3),
      outline.map(([x, y]) => [x * s, y * s, z1] as P3),
    ]);
  }

  /** 2D 轮廓的边框（镶边） */
  static frame(outline: P2[], w: number, z0: number, z1: number) {
    const pts = outline.map(([x, y]) => [x, y, 0] as P3);
    const n: P3 = newell(pts)[2] > 0 ? [0, 0, 1] : [0, 0, -1];
    const inn = insetPoly(pts, n, w);
    return Cage.loft(
      pts.map((p, i) => [
        [p[0], p[1], z1], [inn[i][0], inn[i][1], z1], [inn[i][0], inn[i][1], z0], [p[0], p[1], z0],
      ] as P3[]),
      false,
      true,
    );
  }

  static lathe(prof: P2[], seg = 24, sx = 1, sz = 1) {
    const rings = prof.map(([r, y]) =>
      Array.from({ length: seg }, (_, j) => {
        const a = (j / seg) * Math.PI * 2;
        return [Math.cos(a) * r * sx, y, Math.sin(a) * r * sz] as P3;
      }),
    );
    const ring = prof[0][0] > 1e-4 && prof[prof.length - 1][0] > 1e-4;
    return ring ? Cage.loft(rings, false, true) : Cage.loft(rings, true);
  }

  static sweep(profile: P2[], frames: Frame[], closed = false) {
    return Cage.loft(
      frames.map((f) => {
        const s = f.s ?? 1;
        const sx = typeof s === "number" ? s : s[0];
        const sy = typeof s === "number" ? s : s[1];
        return profile.map(([a, b]) => add(f.o, add(mul(f.x, a * sx), mul(f.y, b * sy))));
      }),
      true,
      closed,
    );
  }

  static tube(pts: P3[], r: number, seg = 8, n = 20, rib = 0) {
    const fr = pathFrames(pts, n, [0.13, 0.98, 0.17]);
    if (rib > 0) fr.forEach((f, i) => (f.s = i % 2 ? 1 : 1 - rib));
    return Cage.sweep(circle(seg, r), fr);
  }

  /** 参数曲面加厚为壳体；S 为外表面 */
  static shell(S: Surf, nu: number, nv: number, th: number, c: P3 = [0, 0, 0]) {
    const cage = new Cage();
    const sg = surfSign(S, c);
    const W = nu + 1;
    const O: P3[] = [], I: P3[] = [];
    for (let j = 0; j <= nv; j++)
      for (let i = 0; i <= nu; i++) {
        const p = S(i / nu, j / nv);
        const n = mul(surfN(S, i / nu, j / nv), sg);
        O.push(p);
        I.push(sub(p, mul(n, th)));
      }
    cage.v = [...O, ...I];
    const B = O.length;
    const q = (a: number, b: number, cc: number, d: number) => cage.f.push(sg > 0 ? [a, b, cc, d] : [d, cc, b, a]);
    for (let j = 0; j < nv; j++)
      for (let i = 0; i < nu; i++) {
        const a = j * W + i, b = a + 1, cc = a + W + 1, d = a + W;
        q(a, b, cc, d);
        q(B + d, B + cc, B + b, B + a);
      }
    for (let i = 0; i < nu; i++) {
      q(i + 1, i, B + i, B + i + 1);
      const k = nv * W + i;
      q(k, k + 1, B + k + 1, B + k);
    }
    for (let j = 0; j < nv; j++) {
      const k = j * W;
      q(k, k + W, B + k + W, B + k);
      const m = j * W + nu;
      q(m + W, m, B + m, B + m + W);
    }
    return cage.weld();
  }

  /** 沿曲面片边界的镶条：a~b 为距边界的物理距离 */
  static band(S: Surf, nu: number, nv: number, a: number, b: number, lift: number, dep: number, c: P3 = [0, 0, 0], out = 0) {
    const sg = surfSign(S, c);
    let lu = 0, lv = 0;
    for (let i = 0; i < 10; i++) {
      lu += len(sub(S((i + 1) / 10, 0.45), S(i / 10, 0.45)));
      lv += len(sub(S(0.5, (i + 1) / 10), S(0.5, i / 10)));
    }
    const per: P2[] = [];
    for (let i = 0; i < nu; i++) per.push([i / nu, 0]);
    for (let i = 0; i < nv; i++) per.push([1, i / nv]);
    for (let i = 0; i < nu; i++) per.push([1 - i / nu, 1]);
    for (let i = 0; i < nv; i++) per.push([0, 1 - i / nv]);
    const at = (p: P2, d: number): P2 => {
      const wu = Math.min(0.45, d / lu), wv = Math.min(0.45, d / lv);
      return [lerp(wu, 1 - wu, p[0]), lerp(wv, 1 - wv, p[1])];
    };
    const rings = per.map((p) => {
      const [ou, ov] = at(p, a);
      const [iu, iv] = at(p, b);
      let O = S(ou, ov);
      const I = S(iu, iv);
      const n = mul(surfN(S, iu, iv), sg);
      if (out) O = add(O, mul(norm(sub(O, I)), out));
      return [add(O, mul(n, lift)), add(I, mul(n, lift)), sub(I, mul(n, dep)), sub(O, mul(n, dep))] as P3[];
    });
    return Cage.loft(rings, false, true);
  }

  weld(eps = 1e-5) {
    const map = new Map<string, number>();
    const re: number[] = [];
    const nv: P3[] = [];
    this.v.forEach((p, i) => {
      const k = `${Math.round(p[0] / eps)},${Math.round(p[1] / eps)},${Math.round(p[2] / eps)}`;
      let j = map.get(k);
      if (j === undefined) {
        j = nv.length;
        nv.push(p);
        map.set(k, j);
      }
      re[i] = j;
    });
    const nf: number[][] = [];
    for (const face of this.f) {
      const g: number[] = [];
      for (const i of face) {
        const j = re[i];
        if (g[g.length - 1] !== j) g.push(j);
      }
      while (g.length > 1 && g[0] === g[g.length - 1]) g.pop();
      if (new Set(g).size >= 3 && new Set(g).size === g.length) nf.push(g);
    }
    this.v = nv;
    this.f = nf;
    return this;
  }

  orient() {
    let cx = 0, cy = 0, cz = 0;
    for (const p of this.v) { cx += p[0]; cy += p[1]; cz += p[2]; }
    const c: P3 = [cx / this.v.length, cy / this.v.length, cz / this.v.length];
    let vol = 0;
    for (const face of this.f) {
      const a = sub(this.v[face[0]], c);
      for (let j = 1; j < face.length - 1; j++)
        vol += dot(a, cross(sub(this.v[face[j]], c), sub(this.v[face[j + 1]], c)));
    }
    if (vol < 0) this.f.forEach((g) => g.reverse());
    return this;
  }

  normal(fi: number): P3 {
    return norm(newell(this.f[fi].map((i) => this.v[i])));
  }
  center(fi: number): P3 {
    const g = this.f[fi];
    return mul(g.reduce<P3>((a, i) => add(a, this.v[i]), [0, 0, 0]), 1 / g.length);
  }
  faces(pred: (n: P3, c: P3, i: number) => boolean) {
    return this.f.map((_, i) => i).filter((i) => pred(this.normal(i), this.center(i), i));
  }
  /** 面内插 + 沿法线挤出 */
  inset(fi: number, m: number, d = 0) {
    const face = this.f[fi];
    const n = this.normal(fi);
    const pts = insetPoly(face.map((i) => this.v[i]), n, m).map((p) => add(p, mul(n, d)));
    const base = this.v.length;
    pts.forEach((p) => this.v.push(p));
    const k = face.length;
    for (let j = 0; j < k; j++) this.f.push([face[j], face[(j + 1) % k], base + ((j + 1) % k), base + j]);
    this.f[fi] = pts.map((_, j) => base + j);
    return this;
  }
  /** 凹陷(depth>0)/凸起(depth<0) 面板 */
  panel(fi: number | number[], m = 0.12, depth = 0.06, w = 0.03) {
    (Array.isArray(fi) ? fi : [fi]).forEach((i) => {
      this.inset(i, m, 0);
      this.inset(i, w, -depth);
    });
    return this;
  }
  warp(fn: (p: P3) => P3) {
    this.v = this.v.map(fn);
    return this;
  }
  at(p: P3, r: P3 = [0, 0, 0], s: number | P3 = 1) {
    const m = mat(p, r, s);
    const t = new THREE.Vector3();
    this.v = this.v.map((q) => {
      t.set(...q).applyMatrix4(m);
      return [t.x, t.y, t.z];
    });
    if (m.determinant() < 0) this.f.forEach((g) => g.reverse());
    return this;
  }
  join(c: Cage) {
    const b = this.v.length;
    for (const p of c.v) this.v.push(p);
    for (const g of c.f) this.f.push(g.map((i) => i + b));
    return this;
  }

  /** 倒角 + 平滑组 + 加权法线 */
  finish(bevel = 0.04, angle = 35): Geo {
    const g = new Geo();
    const V = this.v, F = this.f, N = V.length;
    const nor: P3[] = [], area: number[] = [];
    for (const face of F) {
      const m = newell(face.map((i) => V[i]));
      const l = len(m);
      nor.push(l > 1e-12 ? mul(m, 1 / l) : [0, 1, 0]);
      area.push(l * 0.5 + 1e-9);
    }
    const em = new Map<number, number>();
    F.forEach((face, fi) => {
      for (let j = 0; j < face.length; j++) em.set(face[j] * N + face[(j + 1) % face.length], fi);
    });
    const cosT = Math.cos(angle * RAD);
    const sharp = F.map((face, fi) =>
      face.map((a, j) => {
        const o = em.get(face[(j + 1) % face.length] * N + a);
        return o === undefined ? false : dot(nor[fi], nor[o]) < cosT;
      }),
    );
    const cp: P3[][] = [], cn: P3[][] = [];
    const vf = new Int32Array(N).fill(-1);
    F.forEach((face, fi) => {
      const k = face.length;
      const pts = face.map((i) => V[i]);
      const w = bevel > 0 ? safeWidth(pts, bevel, sharp[fi]) : 0;
      cp.push(
        pts.map((p, j) =>
          w > 0
            ? cornerInset(pts[(j + k - 1) % k], p, pts[(j + 1) % k], nor[fi], w, sharp[fi][(j + k - 1) % k], sharp[fi][j])
            : p,
        ),
      );
      cn.push(
        face.map((a, j) => {
          vf[a] = fi;
          let s = mul(nor[fi], area[fi]);
          let cur = fi, cj = j, loop = false;
          for (let it = 0; it < 24; it++) {
            if (sharp[cur][cj]) break;
            const nx = F[cur][(cj + 1) % F[cur].length];
            const o = em.get(nx * N + a);
            if (o === undefined) break;
            if (o === fi) { loop = true; break; }
            s = add(s, mul(nor[o], area[o]));
            cur = o;
            cj = F[o].indexOf(a);
          }
          if (!loop) {
            cur = fi; cj = j;
            for (let it = 0; it < 24; it++) {
              const kk = F[cur].length;
              const pj = (cj + kk - 1) % kk;
              if (sharp[cur][pj]) break;
              const o = em.get(a * N + F[cur][pj]);
              if (o === undefined || o === fi) break;
              s = add(s, mul(nor[o], area[o]));
              cur = o;
              cj = F[o].indexOf(a);
            }
          }
          return norm(s);
        }),
      );
    });
    // 主面
    F.forEach((face, fi) => {
      const ids = face.map((_, j) => g.vert(cp[fi][j], cn[fi][j], 0));
      for (const t of triangulate(cp[fi], nor[fi])) g.tri(ids[t[0]], ids[t[1]], ids[t[2]]);
    });
    if (bevel <= 0) return g;
    const near = (a: P3, b: P3) => Math.abs(a[0] - b[0]) + Math.abs(a[1] - b[1]) + Math.abs(a[2] - b[2]) < 2e-5;
    // 倒角边
    F.forEach((face, fi) => {
      for (let j = 0; j < face.length; j++) {
        const a = face[j], j2 = (j + 1) % face.length, b = face[j2];
        const o = em.get(b * N + a);
        if (o === undefined || o <= fi) continue;
        const ob = F[o].indexOf(b), oa = (ob + 1) % F[o].length;
        const fa = cp[fi][j], fb = cp[fi][j2], ga = cp[o][oa], gb = cp[o][ob];
        const da = near(fa, ga), db = near(fb, gb);
        if (da && db) continue;
        const e = sharp[fi][j] ? 1 : 0;
        const i0 = g.vert(ga, cn[o][oa], e);
        const i1 = g.vert(gb, cn[o][ob], e);
        const i2 = g.vert(fb, cn[fi][j2], e);
        const i3 = g.vert(fa, cn[fi][j], e);
        if (da) g.tri(i0, i1, i2);
        else if (db) g.tri(i0, i1, i3);
        else { g.tri(i0, i1, i2); g.tri(i0, i2, i3); }
      }
    });
    // 角点
    for (let a = 0; a < N; a++) {
      const st = vf[a];
      if (st < 0) continue;
      const list: [number, number][] = [];
      let cur = st, closed = false;
      for (let it = 0; it < 40; it++) {
        const j = F[cur].indexOf(a);
        list.push([cur, j]);
        const o = em.get(F[cur][(j + 1) % F[cur].length] * N + a);
        if (o === undefined) break;
        if (o === st) { closed = true; break; }
        cur = o;
      }
      if (!closed || list.length < 3) continue;
      list.reverse();
      const pts: [number, number][] = [];
      for (const q of list) {
        const prev = pts[pts.length - 1];
        if (!prev || !near(cp[prev[0]][prev[1]], cp[q[0]][q[1]])) pts.push(q);
      }
      if (pts.length > 1 && near(cp[pts[0][0]][pts[0][1]], cp[pts[pts.length - 1][0]][pts[pts.length - 1][1]])) pts.pop();
      if (pts.length < 3) continue;
      const ids = pts.map(([f, j]) => g.vert(cp[f][j], cn[f][j], 1));
      for (let j = 1; j < ids.length - 1; j++) g.tri(ids[0], ids[j], ids[j + 1]);
    }
    return g;
  }
}

/* ------------------------------------------------------------------ */
/* surfaces / curves                                                    */
/* ------------------------------------------------------------------ */
function surfN(S: Surf, u: number, v: number): P3 {
  const h = 2e-3;
  const a = clamp(u, 0.006, 0.994), b = clamp(v, 0.006, 0.994);
  return norm(cross(sub(S(a + h, b), S(a - h, b)), sub(S(a, b + h), S(a, b - h))));
}
function surfSign(S: Surf, c: P3) {
  return dot(surfN(S, 0.5, 0.5), sub(S(0.5, 0.5), c)) >= 0 ? 1 : -1;
}

export function bez(c: P3[]) {
  return (t: number): P3 => {
    let a = c;
    while (a.length > 1) {
      const b: P3[] = [];
      for (let i = 0; i < a.length - 1; i++) b.push(mix3(a[i], a[i + 1], t));
      a = b;
    }
    return a[0];
  };
}

/** 四边贝塞尔 Coons 曲面片：top/bottom 从左到右，left/right 从上到下 */
export function coons(top: P3[], bottom: P3[], left: P3[], right: P3[], bulge: P3 = [0, 0, 0]): Surf {
  const T = bez(top), B = bez(bottom), L = bez(left), R = bez(right);
  const a = T(0), b = T(1), c = B(0), d = B(1);
  return (u, v) => {
    const t = T(u), q = B(u), l = L(v), r = R(v);
    const k = 16 * u * (1 - u) * v * (1 - v);
    const o: P3 = [0, 0, 0];
    for (let i = 0; i < 3; i++)
      o[i] =
        (1 - v) * t[i] + v * q[i] + (1 - u) * l[i] + u * r[i] -
        ((1 - u) * (1 - v) * a[i] + u * (1 - v) * b[i] + (1 - u) * v * c[i] + u * v * d[i]) +
        k * bulge[i];
    return o;
  };
}
/** 由四角 + 中间控制点快速生成曲面片（二次边） */
export function quadPatch(
  tl: P3, tr: P3, bl: P3, br: P3,
  o: { t?: P3; b?: P3; l?: P3; r?: P3; bulge?: P3 } = {},
): Surf {
  const m = (a: P3, b: P3, d?: P3): P3[] => (d ? [a, add(mix3(a, b, 0.5), mul(d, 2)), b] : [a, b]);
  return coons(m(tl, tr, o.t), m(bl, br, o.b), m(tl, bl, o.l), m(tr, br, o.r), o.bulge);
}

export function circle(n: number, r: number, rot = 0, sy = 1): P2[] {
  return Array.from({ length: n }, (_, i) => {
    const a = (i / n) * Math.PI * 2 + rot;
    return [Math.cos(a) * r, Math.sin(a) * r * sy] as P2;
  });
}
export function rect(w: number, h: number, c = 0): P2[] {
  const x = w / 2, y = h / 2;
  if (c <= 0) return [[-x, -y], [x, -y], [x, y], [-x, y]];
  return [[-x + c, -y], [x - c, -y], [x, -y + c], [x, y - c], [x - c, y], [-x + c, y], [-x, y - c], [-x, -y + c]];
}

export function pathFrames(pts: P3[], n: number, up: P3 = [0, 1, 0], closed = false, s?: (t: number) => number | P2): Frame[] {
  const cv = new THREE.CatmullRomCurve3(pts.map((p) => new THREE.Vector3(...p)), closed, "centripetal");
  const out: Frame[] = [];
  const cnt = closed ? n : n + 1;
  for (let i = 0; i < cnt; i++) {
    const t = i / n;
    const p = cv.getPoint(t), d = cv.getTangent(t);
    const T: P3 = [d.x, d.y, d.z];
    let x = cross(up, T);
    if (len(x) < 1e-4) x = cross([1, 0, 0.01], T);
    x = norm(x);
    out.push({ o: [p.x, p.y, p.z], x, y: cross(T, x), s: s?.(t) });
  }
  return out;
}

/** XY 平面内的圆弧框架（法线 z） */
export function arcFrames(r: number, a0: number, a1: number, n: number, closed = false): Frame[] {
  const out: Frame[] = [];
  const cnt = closed ? n : n + 1;
  for (let i = 0; i < cnt; i++) {
    const a = lerp(a0, a1, i / n) * RAD;
    const c = Math.cos(a), s = Math.sin(a);
    out.push({ o: [c * r, s * r, 0], x: [c, s, 0], y: [0, 0, 1] });
  }
  return out;
}

/* ------------------------------------------------------------------ */
/* Part                                                                 */
/* ------------------------------------------------------------------ */
export interface Place {
  p?: P3;
  r?: P3;
  s?: number | P3;
  bevel?: number;
  ang?: number;
  mirror?: boolean;
}

export class Part {
  slots = new Map<string, Geo>();
  name: string;
  constructor(name: string) {
    this.name = name;
  }

  slot(s: string) {
    let g = this.slots.get(s);
    if (!g) this.slots.set(s, (g = new Geo()));
    return g;
  }
  add(slot: string, c: Cage | Geo, o: Place = {}) {
    const g = c instanceof Cage ? c.finish(o.bevel ?? 0.035, o.ang ?? 35) : c;
    const m = mat(o.p, o.r, o.s);
    this.slot(slot).merge(g, m);
    if (o.mirror) this.slot(slot).merge(g, MIRROR.clone().multiply(m));
    return this;
  }
  /** 带金边 / 发光嵌线的曲面装甲板 */
  plate(
    S: Surf,
    o: {
      nu?: number; nv?: number; th?: number; bevel?: number; slot?: string;
      trim?: number; trimSlot?: string; lift?: number;
      inlay?: number; inlayW?: number;
      c?: P3; mirror?: boolean; p?: P3; r?: P3;
    } = {},
  ) {
    const { nu = 10, nv = 10, th = 0.14, bevel = 0.03, slot = "armor", trim = 0, trimSlot = "gold", lift = 0.035, inlay = 0, inlayW = 0.045, c = [0, 0, 0] } = o;
    const pl = { p: o.p, r: o.r, mirror: o.mirror };
    this.add(slot, Cage.shell(S, nu, nv, th, c), { ...pl, bevel });
    if (trim > 0) this.add(trimSlot, Cage.band(S, nu, nv, 0, trim, lift, th + 0.02, c, 0.025), { ...pl, bevel: 0.018 });
    if (inlay > 0) this.add("glow", Cage.band(S, nu, nv, inlay, inlay + inlayW, 0.012, 0.03, c), { ...pl, bevel: 0 });
    return this;
  }
  bolt(slot: string, p: P3, r: P3, size = 0.07, mirror = false) {
    return this.add(slot, Cage.prism(circle(6, size), 0, size * 0.55), { p, r, bevel: size * 0.18, mirror });
  }
  /** 两点之间的液压杆 */
  piston(a: P3, b: P3, r = 0.12, mirror = false) {
    const m = mix3(a, b, 0.55);
    this.add("dark", Cage.tube([a, mix3(a, m, 0.5), m], r, 12, 2), { bevel: r * 0.2, mirror });
    this.add("steel", Cage.tube([m, mix3(m, b, 0.5), b], r * 0.6, 10, 2), { bevel: r * 0.1, mirror });
    this.add("gold", Cage.tube([mix3(a, m, 0.9), mix3(a, m, 0.95), m], r * 1.2, 12, 2), { bevel: r * 0.2, mirror });
    return this;
  }
  vent(p: P3, r: P3, w: number, h: number, n: number, mirror = false) {
    this.add("dark", Cage.box(w, h, 0.12).panel(0, 0.05, 0.08, 0.01), { p, r, mirror, bevel: 0.02 });
    const M = mat(p, r);
    const g = new Geo();
    for (let i = 0; i < n; i++) {
      const y = -h / 2 + 0.07 + ((i + 0.5) / n) * (h - 0.14);
      g.merge(Cage.box(w - 0.12, ((h - 0.14) / n) * 0.42, 0.07).finish(0.012), mat([0, y, 0.04], [32, 0, 0]));
    }
    this.slot("armor").merge(g, M);
    if (mirror) this.slot("armor").merge(g, MIRROR.clone().multiply(M));
    return this;
  }
  /** 随机机械细节 */
  greeble(p: P3, r: P3, w: number, h: number, seed: number, n = 24, mirror = false, slot = "dark") {
    const R = rng(seed);
    const g = new Geo();
    for (let i = 0; i < n; i++) {
      const bw = lerp(0.08, w * 0.34, R() * R()), bh = lerp(0.06, h * 0.3, R() * R());
      const x = (R() - 0.5) * (w - bw), y = (R() - 0.5) * (h - bh), d = lerp(0.05, 0.22, R());
      if (R() < 0.2) g.merge(Cage.lathe([[bh * 0.4, 0], [bh * 0.4, d]], 10).finish(0.012), mat([x, y, 0], [90, 0, 0]));
      else g.merge(Cage.box(bw, bh, d).finish(0.014), mat([x, y, d / 2]));
    }
    const M = mat(p, r);
    this.slot(slot).merge(g, M);
    if (mirror) this.slot(slot).merge(g, MIRROR.clone().multiply(M));
    return this;
  }
  mirrored(name: string) {
    const q = new Part(name);
    this.slots.forEach((g, k) => q.slot(k).merge(g, MIRROR));
    return q;
  }
}
