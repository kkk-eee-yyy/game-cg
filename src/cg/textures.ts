/** 程序化纹理：全部在加载时由代码生成，无任何外部素材 */
import * as THREE from "three";
import { clamp, lerp, rng, smooth } from "./kit";

/* ---------------- 可平铺 Perlin ---------------- */
const PERM = (() => {
  const R = rng(1977);
  const p = Array.from({ length: 256 }, (_, i) => i);
  for (let i = 255; i > 0; i--) {
    const j = Math.floor(R() * (i + 1));
    [p[i], p[j]] = [p[j], p[i]];
  }
  return new Uint8Array([...p, ...p]);
})();
const GX = new Float32Array(256), GY = new Float32Array(256);
for (let i = 0; i < 256; i++) {
  GX[i] = Math.cos((i / 256) * Math.PI * 2);
  GY[i] = Math.sin((i / 256) * Math.PI * 2);
}
export function noise2(x: number, y: number, per = 256, seed = 0) {
  const xi = Math.floor(x), yi = Math.floor(y);
  const xf = x - xi, yf = y - yi;
  const x0 = ((xi % per) + per) % per, y0 = ((yi % per) + per) % per;
  const x1 = (x0 + 1) % per, y1 = (y0 + 1) % per;
  const u = xf * xf * xf * (xf * (xf * 6 - 15) + 10), v = yf * yf * yf * (yf * (yf * 6 - 15) + 10);
  const h = (a: number, b: number) => PERM[(PERM[(a + seed) & 255] + b) & 255];
  const a = h(x0, y0), b = h(x1, y0), c = h(x0, y1), d = h(x1, y1);
  const n00 = GX[a] * xf + GY[a] * yf, n10 = GX[b] * (xf - 1) + GY[b] * yf;
  const n01 = GX[c] * xf + GY[c] * (yf - 1), n11 = GX[d] * (xf - 1) + GY[d] * (yf - 1);
  return lerp(lerp(n00, n10, u), lerp(n01, n11, u), v) * 1.4;
}
export function fbm2(x: number, y: number, per: number, oct: number, seed = 0) {
  let s = 0, a = 0.5, f = 1;
  for (let i = 0; i < oct; i++) {
    s += a * noise2(x * f, y * f, per * f, seed + i * 17);
    f *= 2;
    a *= 0.5;
  }
  return s;
}
/** 简单 3D 值噪声，给几何体扰动用 */
export function noise3(x: number, y: number, z: number) {
  return (
    (noise2(x + z * 0.71 + 13.1, y - z * 0.37, 256, 3) +
      noise2(y + x * 0.43 - 7.7, z + x * 0.29, 256, 7) +
      noise2(z - y * 0.53 + 3.3, x + y * 0.61, 256, 11)) / 2
  );
}

function fbmMap(size: number, per: number, oct: number, seed: number) {
  const o = new Float32Array(size * size);
  for (let y = 0; y < size; y++)
    for (let x = 0; x < size; x++) o[y * size + x] = fbm2((x / size) * per, (y / size) * per, per, oct, seed);
  return o;
}
const sampleMap = (m: Float32Array, ms: number, x: number, y: number) => {
  const xi = Math.floor(x), yi = Math.floor(y), fx = x - xi, fy = y - yi;
  const w = (v: number) => ((v % ms) + ms) % ms;
  const a = m[w(yi) * ms + w(xi)], b = m[w(yi) * ms + w(xi + 1)], c = m[w(yi + 1) * ms + w(xi)], d = m[w(yi + 1) * ms + w(xi + 1)];
  return lerp(lerp(a, b, fx), lerp(c, d, fx), fy);
};

function canvas(size: number) {
  const c = document.createElement("canvas");
  c.width = c.height = size;
  return c.getContext("2d", { willReadFrequently: true })!;
}
function readGray(ctx: CanvasRenderingContext2D, size: number) {
  const d = ctx.getImageData(0, 0, size, size).data;
  const o = new Float32Array(size * size);
  for (let i = 0; i < o.length; i++) o[i] = d[i * 4] / 255;
  return o;
}

/** RG = 坡度, B = 缝隙/腔体, A = 污渍噪声 */
function packDetail(size: number, H: Float32Array, B: Float32Array, A: Float32Array, k: number) {
  const out = new Uint8Array(size * size * 4);
  const w = size - 1;
  for (let y = 0; y < size; y++)
    for (let x = 0; x < size; x++) {
      const xm = (x - 1) & w, xp = (x + 1) & w, ym = (y - 1) & w, yp = (y + 1) & w;
      const g = (a: number, b: number) => H[b * size + a];
      const dx = g(xp, ym) + 2 * g(xp, y) + g(xp, yp) - g(xm, ym) - 2 * g(xm, y) - g(xm, yp);
      const dy = g(xm, yp) + 2 * g(x, yp) + g(xp, yp) - g(xm, ym) - 2 * g(x, ym) - g(xp, ym);
      const i = y * size + x;
      out[i * 4] = clamp(0.5 + dx * k) * 255;
      out[i * 4 + 1] = clamp(0.5 + dy * k) * 255;
      out[i * 4 + 2] = clamp(B[i]) * 255;
      out[i * 4 + 3] = clamp(A[i]) * 255;
    }
  const t = new THREE.DataTexture(out, size, size, THREE.RGBAFormat);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.magFilter = THREE.LinearFilter;
  t.minFilter = THREE.LinearMipmapLinearFilter;
  t.generateMipmaps = true;
  t.anisotropy = 8;
  t.needsUpdate = true;
  return t;
}
function boxBlur(src: Float32Array, size: number, r: number) {
  const tmp = new Float32Array(src.length), out = new Float32Array(src.length);
  const w = size - 1, n = 2 * r + 1;
  for (let y = 0; y < size; y++) {
    let s = 0;
    for (let k = -r; k <= r; k++) s += src[y * size + (k & w)];
    for (let x = 0; x < size; x++) {
      tmp[y * size + x] = s / n;
      s += src[y * size + ((x + r + 1) & w)] - src[y * size + ((x - r) & w)];
    }
  }
  for (let x = 0; x < size; x++) {
    let s = 0;
    for (let k = -r; k <= r; k++) s += tmp[(k & w) * size + x];
    for (let y = 0; y < size; y++) {
      out[y * size + x] = s / n;
      s += tmp[((y + r + 1) & w) * size + x] - tmp[((y - r) & w) * size + x];
    }
  }
  return out;
}

/* ---------------- 机甲细节：分缝线、铆钉、舱盖、划痕 ---------------- */
export function armorDetail(size = 1024) {
  const R = rng(4242);
  const ctx = canvas(size);
  ctx.fillStyle = "rgb(150,150,150)";
  ctx.fillRect(0, 0, size, size);
  const line = canvas(size);
  line.fillStyle = "#000";
  line.fillRect(0, 0, size, size);
  type Rect = [number, number, number, number];
  const leaves: Rect[] = [];
  const split = (r: Rect, d: number) => {
    const [x, y, w, h] = r;
    if (d === 0 || (w < size * 0.2 && h < size * 0.2) || (d < 3 && R() < 0.3)) return void leaves.push(r);
    const t = lerp(0.3, 0.7, R());
    if (w > h * lerp(0.75, 1.3, R())) {
      split([x, y, w * t, h], d - 1);
      split([x + w * t, y, w * (1 - t), h], d - 1);
    } else {
      split([x, y, w, h * t], d - 1);
      split([x, y + h * t, w, h * (1 - t)], d - 1);
    }
  };
  split([0, 0, size, size], 4);
  const path = (c: CanvasRenderingContext2D, [x, y, w, h]: Rect, k: number) => {
    c.beginPath();
    c.moveTo(x + k, y);
    c.lineTo(x + w, y);
    c.lineTo(x + w, y + h - k);
    c.lineTo(x + w - k, y + h);
    c.lineTo(x, y + h);
    c.lineTo(x, y + k);
    c.closePath();
  };
  for (const r of leaves) {
    const g = 150 + (R() - 0.5) * 16;
    const k = R() < 0.65 ? Math.min(r[2], r[3]) * lerp(0.15, 0.34, R()) : 0;
    ctx.fillStyle = `rgb(${g},${g},${g})`;
    path(ctx, r, k);
    ctx.fill();
    ctx.strokeStyle = "rgb(58,58,58)";
    ctx.lineWidth = 2.8;
    ctx.stroke();
    line.strokeStyle = "#fff";
    line.lineWidth = 2.8;
    path(line, r, k);
    line.stroke();
    const [x, y, w, h] = r;
    if (R() < 0.55 && w > 70 && h > 70) {
      const m = 15;
      for (const [a, b] of [[x + m, y + m], [x + w - m, y + m], [x + m, y + h - m], [x + w - m, y + h - m]] as [number, number][]) {
        ctx.fillStyle = "rgb(70,70,70)";
        ctx.beginPath();
        ctx.arc(a, b, 5, 0, 7);
        ctx.fill();
        ctx.fillStyle = "rgb(172,172,172)";
        ctx.beginPath();
        ctx.arc(a, b, 3.2, 0, 7);
        ctx.fill();
      }
    }
    if (R() < 0.42 && w > 90 && h > 90) {
      const q: Rect = [x + w * lerp(0.2, 0.4, R()), y + h * lerp(0.2, 0.4, R()), w * lerp(0.2, 0.4, R()), h * lerp(0.18, 0.4, R())];
      ctx.lineWidth = 3;
      ctx.fillStyle = `rgb(${g - 14},${g - 14},${g - 14})`;
      path(ctx, q, 8);
      ctx.fill();
      ctx.stroke();
      line.lineWidth = 3;
      path(line, q, 8);
      line.stroke();
      if (R() < 0.6)
        for (let i = 1; i < 5; i++) {
          ctx.strokeStyle = "rgb(80,80,80)";
          ctx.lineWidth = 2.5;
          ctx.beginPath();
          ctx.moveTo(q[0] + 10, q[1] + (q[3] * i) / 5);
          ctx.lineTo(q[0] + q[2] - 10, q[1] + (q[3] * i) / 5);
          ctx.stroke();
        }
    }
  }
  for (let i = 0; i < 420; i++) {
    const x = R() * size, y = R() * size, a = R() * 6.28, l = lerp(6, 90, R() * R());
    const g = R() < 0.6 ? 118 : 172;
    ctx.strokeStyle = `rgba(${g},${g},${g},${lerp(0.15, 0.6, R())})`;
    ctx.lineWidth = lerp(0.6, 1.6, R());
    ctx.beginPath();
    ctx.moveTo(x, y);
    ctx.lineTo(x + Math.cos(a) * l, y + Math.sin(a) * l);
    ctx.stroke();
  }
  const H = readGray(ctx, size);
  const L = readGray(line, size);
  const cav = boxBlur(boxBlur(L, size, 5), size, 5);
  const n1 = fbmMap(512, 5, 6, 31), n2 = fbmMap(256, 16, 3, 71);
  const A = new Float32Array(size * size), B = new Float32Array(size * size);
  for (let y = 0; y < size; y++)
    for (let x = 0; x < size; x++) {
      const i = y * size + x;
      const a = sampleMap(n1, 512, x / 2, y / 2), b = sampleMap(n2, 256, x / 4, y / 4);
      A[i] = clamp(0.5 + a * 0.95 + b * 0.18);
      B[i] = clamp(L[i] * 0.8 + cav[i] * 1.1);
      H[i] += a * 0.05 + b * 0.03;
    }
  return packDetail(size, H, B, A, 0.55);
}

/* ---------------- 石材：砌块 + 风化 + 裂缝 ---------------- */
export function stoneDetail(size = 1024) {
  const R = rng(90210);
  const ctx = canvas(size), line = canvas(size);
  ctx.fillStyle = "rgb(128,128,128)";
  ctx.fillRect(0, 0, size, size);
  line.fillStyle = "#000";
  line.fillRect(0, 0, size, size);
  const rows = 8, rh = size / rows;
  for (let r = 0; r < rows; r++) {
    let x = -R() * size * 0.12;
    const cuts: number[] = [];
    while (x < size * 0.92) {
      cuts.push(x);
      x += size * lerp(0.13, 0.27, R());
    }
    cuts.push(cuts[0] + size);
    for (let c = 0; c < cuts.length - 1; c++) {
      const g = 128 + (R() - 0.5) * 34;
      for (const off of [0, size]) {
        ctx.fillStyle = `rgb(${g},${g},${g})`;
        ctx.fillRect(cuts[c] + off, r * rh, cuts[c + 1] - cuts[c], rh);
        for (const [q, w] of [[ctx, 6], [line, 7]] as [CanvasRenderingContext2D, number][]) {
          q.strokeStyle = q === ctx ? "rgb(52,52,52)" : "#fff";
          q.lineWidth = w * 0.7;
          q.strokeRect(cuts[c] + off, r * rh, cuts[c + 1] - cuts[c], rh);
        }
      }
    }
  }
  for (let i = 0; i < 26; i++) {
    let x = R() * size, y = R() * size, a = R() * 6.28;
    for (let s = 0; s < 46; s++) {
      const nx = x + Math.cos(a) * 7, ny = y + Math.sin(a) * 7;
      for (const q of [ctx, line]) {
        q.strokeStyle = q === ctx ? "rgba(20,20,20,.85)" : "rgba(255,255,255,.55)";
        q.lineWidth = lerp(3.2, 0.6, s / 46);
        for (const ox of [-size, 0, size])
          for (const oy of [-size, 0, size]) {
            q.beginPath();
            q.moveTo(x + ox, y + oy);
            q.lineTo(nx + ox, ny + oy);
            q.stroke();
          }
      }
      x = nx;
      y = ny;
      a += (R() - 0.5) * 1.0;
    }
  }
  const H = readGray(ctx, size), L = readGray(line, size);
  const tone = boxBlur(H, size, 3);
  const cav = boxBlur(boxBlur(L, size, 6), size, 6);
  const n1 = fbmMap(512, 6, 6, 5), n2 = fbmMap(512, 40, 3, 55);
  const A = new Float32Array(size * size), B = new Float32Array(size * size);
  for (let y = 0; y < size; y++)
    for (let x = 0; x < size; x++) {
      const i = y * size + x;
      const a = sampleMap(n1, 512, x / 2, y / 2), b = sampleMap(n2, 512, x / 2, y / 2);
      const pit = smooth(0.18, 0.42, b);
      H[i] = H[i] * 0.55 + a * 0.32 + b * 0.12 - pit * 0.18;
      A[i] = clamp(0.5 + a * 0.8 + (tone[i] - 0.5) * 0.9);
      B[i] = clamp(L[i] * 0.6 + cav[i] * 1.2 + pit * 0.25);
    }
  return packDetail(size, H, B, A, 0.62);
}

/* ---------------- 地面：石板，A=高度（决定积水） ---------------- */
export function floorDetail(size = 1024) {
  const R = rng(777);
  const N = 6, ts = size / N;
  const H = new Float32Array(size * size), L = new Float32Array(size * size), A = new Float32Array(size * size);
  const tiles = Array.from({ length: N * N }, () => ({ h: R() * 0.16, a: (R() - 0.5) * 0.12, b: (R() - 0.5) * 0.12 }));
  const n1 = fbmMap(512, 4, 6, 15), n2 = fbmMap(512, 36, 3, 25);
  for (let y = 0; y < size; y++)
    for (let x = 0; x < size; x++) {
      const i = y * size + x;
      const tx = Math.floor(x / ts), ty = Math.floor(y / ts);
      const fx = (x / ts) % 1, fy = (y / ts) % 1;
      const t = tiles[ty * N + tx];
      const wob = sampleMap(n2, 512, x / 2, y / 2) * 0.012;
      const e = Math.min(fx, 1 - fx, fy, 1 - fy) + wob;
      const j = 1 - smooth(0.008, 0.028, e);
      const a = sampleMap(n1, 512, x / 2, y / 2), b = sampleMap(n2, 512, x / 2, y / 2);
      const base = t.h + t.a * (fx - 0.5) + t.b * (fy - 0.5);
      const cr = 1 - smooth(0.0, 0.018, Math.abs(sampleMap(n1, 512, x / 2 + 200, y / 2 + 77)));
      const crack = cr * smooth(0.05, 0.25, sampleMap(n1, 512, x / 4 + 50, y / 4 + 10));
      H[i] = base * 0.9 + a * 0.1 + b * 0.05 - j * 0.3 - crack * 0.18;
      L[i] = clamp(j + crack * 0.7);
      A[i] = clamp(0.5 + (base - 0.08) * 1.3 + a * 0.85 - j * 0.25);
    }
  return packDetail(size, H, L, A, 0.7);
}

/* ---------------- 3D 噪声：雾、云 ---------------- */
export function volumeNoise(size = 48) {
  const R = rng(31337);
  const data = new Uint8Array(size * size * size * 2);
  const G = 6;
  const pts: number[][] = Array.from({ length: G * G * G }, () => [R(), R(), R()]);
  const grid = (per: number, seed: number) => {
    const Q = rng(seed);
    const v = Float32Array.from({ length: per * per * per }, () => Q());
    return (x: number, y: number, z: number) => {
      const xi = Math.floor(x), yi = Math.floor(y), zi = Math.floor(z);
      const s = (t: number) => t * t * (3 - 2 * t);
      const fx = s(x - xi), fy = s(y - yi), fz = s(z - zi);
      const g = (a: number, b: number, c: number) => v[((c % per) * per + (b % per)) * per + (a % per)];
      return lerp(
        lerp(lerp(g(xi, yi, zi), g(xi + 1, yi, zi), fx), lerp(g(xi, yi + 1, zi), g(xi + 1, yi + 1, zi), fx), fy),
        lerp(lerp(g(xi, yi, zi + 1), g(xi + 1, yi, zi + 1), fx), lerp(g(xi, yi + 1, zi + 1), g(xi + 1, yi + 1, zi + 1), fx), fy),
        fz,
      );
    };
  };
  const o1 = grid(4, 1), o2 = grid(8, 2), o3 = grid(16, 3);
  let i = 0;
  for (let z = 0; z < size; z++)
    for (let y = 0; y < size; y++)
      for (let x = 0; x < size; x++) {
        const u = x / size, v = y / size, w = z / size;
        const f = o1(u * 4, v * 4, w * 4) * 0.55 + o2(u * 8, v * 8, w * 8) * 0.3 + o3(u * 16, v * 16, w * 16) * 0.15;
        const gx = u * G, gy = v * G, gz = w * G;
        const cx = Math.floor(gx), cy = Math.floor(gy), cz = Math.floor(gz);
        let d = 9;
        for (let a = -1; a <= 1; a++)
          for (let b = -1; b <= 1; b++)
            for (let c = -1; c <= 1; c++) {
              const q = pts[(((cz + c + G) % G) * G + ((cy + b + G) % G)) * G + ((cx + a + G) % G)];
              const dx = cx + a + q[0] - gx, dy = cy + b + q[1] - gy, dz = cz + c + q[2] - gz;
              d = Math.min(d, dx * dx + dy * dy + dz * dz);
            }
        data[i++] = clamp(f) * 255;
        data[i++] = clamp(1 - Math.sqrt(d)) * 255;
      }
  const t = new THREE.Data3DTexture(data, size, size, size);
  t.format = THREE.RGFormat;
  t.type = THREE.UnsignedByteType;
  t.wrapS = t.wrapT = t.wrapR = THREE.RepeatWrapping;
  t.minFilter = t.magFilter = THREE.LinearFilter;
  t.unpackAlignment = 1;
  t.needsUpdate = true;
  return t;
}
