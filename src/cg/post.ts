/**
 * 电影级后期管线（自研，全 HDR）
 * 场景(MSAA) → AO → 体积光/云海步进 → 景深 → 泛光+变形光斑 → 色差/ACES/调色/颗粒
 */
import * as THREE from "three";
import { U } from "./materials";

const VS = /* glsl */ `out vec2 vUv; void main(){ vUv = position.xy * 0.5 + 0.5; gl_Position = vec4(position.xy, 0.0, 1.0); }`;
const COMMON = /* glsl */ `
precision highp float; precision highp sampler2DShadow; precision highp sampler3D;
in vec2 vUv; out vec4 o;
uniform sampler2D tDepth; uniform vec2 uNF; uniform vec2 uTan; uniform vec2 uPx;
float lz(vec2 uv) { float d = texture(tDepth, uv).r * 2.0 - 1.0; return 2.0 * uNF.x * uNF.y / (uNF.y + uNF.x - d * (uNF.y - uNF.x)); }
float ign(vec2 p) { return fract(52.9829189 * fract(dot(p, vec2(0.06711056, 0.00583715)))); }
`;

const AO_FS = /* glsl */ `${COMMON}
uniform float uRad;
vec3 vp(vec2 uv) { float z = lz(uv); return vec3((uv * 2.0 - 1.0) * uTan * z, -z); }
void main() {
  vec3 p = vp(vUv); float z = -p.z;
  if (z > uNF.y * 0.9) { o = vec4(1.0); return; }
  vec3 l = p - vp(vUv - vec2(uPx.x, 0.0)), r = vp(vUv + vec2(uPx.x, 0.0)) - p;
  vec3 d = p - vp(vUv - vec2(0.0, uPx.y)), u = vp(vUv + vec2(0.0, uPx.y)) - p;
  vec3 n = normalize(cross(abs(l.z) < abs(r.z) ? l : r, abs(d.z) < abs(u.z) ? d : u));
  float R = min(uRad, z * 0.16);
  float rp = R / z / uTan.y * 0.5;
  float phi = ign(gl_FragCoord.xy) * 6.2832, s = 0.0;
  for (int i = 0; i < 14; i++) {
    float a = (float(i) + 0.5) / 14.0, th = a * 6.2832 * 3.0 + phi;
    vec3 v = vp(vUv + vec2(cos(th), sin(th)) * vec2(uTan.y / uTan.x, 1.0) * rp * (a * 0.95 + 0.05)) - p;
    float vv = dot(v, v), vn = dot(v, n) - 0.012 * z * 0.12 - 0.004;
    float f = max(R * R - vv, 0.0) / (R * R);
    s += f * f * max(vn / (sqrt(vv) + 0.01), 0.0);
  }
  o = vec4(pow(max(0.0, 1.0 - s * 2.6 / 14.0), 1.35));
}`;

const BLUR_FS = /* glsl */ `${COMMON}
uniform sampler2D tIn; uniform vec2 uDir;
void main() {
  float z0 = lz(vUv); vec4 s = texture(tIn, vUv) * 0.2; float w = 0.2;
  for (int i = 1; i <= 3; i++) {
    float g = 0.2 - float(i) * 0.042;
    for (int k = -1; k <= 1; k += 2) {
      vec2 uv = vUv + uDir * float(i * k);
      float q = g * exp(-abs(lz(uv) - z0) / (0.02 * z0 + 0.05));
      s += texture(tIn, uv) * q; w += q;
    }
  }
  o = s / w;
}`;

const VOL_FS = (steps: number) => /* glsl */ `${COMMON}
uniform sampler2DShadow tSun, tSpot; uniform mat4 uSunM, uSpotM, uCamW; uniform vec3 uSunD, uSunC, uSpotP, uSpotD, uSpotC, uAmb; uniform vec2 uCone;
uniform sampler3D tN; uniform float uTime, uDen, uMax, uMist; uniform vec4 uPL[4]; uniform vec3 uPC[4];
float hg(float c, float g) { float g2 = g * g; return (1.0 - g2) / (12.566 * pow(1.0 + g2 - 2.0 * g * c, 1.5)); }
void main() {
  float z = lz(vUv);
  vec3 vd = vec3((vUv * 2.0 - 1.0) * uTan, -1.0); float k = length(vd);
  vec3 ro = uCamW[3].xyz, rd = normalize(mat3(uCamW) * vd);
  float tm = min(z * k, uMax);
  float ph = hg(dot(rd, uSunD), 0.58) * 1.15 + 0.03;
  float j = ign(gl_FragCoord.xy), tr = 1.0, tp = 0.0; vec3 acc = vec3(0.0);
  const float N = float(${steps});
  for (int i = 0; i < ${steps}; i++) {
    float x = (float(i) + 1.0) / N; float te = tm * pow(x, 1.35); float dt = te - tp; float t = tp + dt * j; tp = te;
    vec3 p = ro + rd * t;
    float n = texture(tN, p * 0.021 + vec3(uTime * 0.004, -uTime * 0.0015, uTime * 0.006)).r;
    float n2 = texture(tN, p * 0.074 - vec3(uTime * 0.012, uTime * 0.004, 0.0)).r;
    float h = max(p.y, 0.0);
    float d = uDen * (0.30 + 1.9 * smoothstep(0.28, 0.72, n * 0.62 + n2 * 0.38)) * (0.55 + 0.9 * exp(-h * 0.055)) + uMist * exp(-h * 0.75) * smoothstep(0.32, 0.70, n2);
    vec4 c = uSunM * vec4(p, 1.0);
    float s = (c.x < 0.0 || c.x > 1.0 || c.y < 0.0 || c.y > 1.0) ? 0.0 : texture(tSun, vec3(c.xy, min(c.z, 1.0) - 0.0006));
    vec4 q = uSpotM * vec4(p, 1.0); q.xyz /= q.w;
    vec3 sl = p - uSpotP; float sd = length(sl); float ca = dot(sl / sd, uSpotD);
    float cone = smoothstep(uCone.x, uCone.y, ca);
    float s2 = cone > 0.0 ? texture(tSpot, vec3(q.xy, q.z - 0.0004)) * cone : 0.0;
    vec3 L = uSunC * s * ph + uSpotC * s2 * (0.055 + hg(dot(rd, -sl / sd), 0.45) * 0.55) + uAmb * (0.35 + 0.65 * smoothstep(0.0, 34.0, h));
    float a = exp(-d * dt);
    acc += tr * L * (1.0 - a); tr *= a;
  }
  for (int i = 0; i < 4; i++) {
    if (uPL[i].w <= 0.0) continue;
    vec3 q = ro - uPL[i].xyz; float b = dot(q, rd), D = sqrt(max(dot(q, q) - b * b, 1e-4) + 0.05);
    float v = (atan((tm + b) / D) - atan(b / D)) / D;
    acc += uPC[i] * uPL[i].w * v * uDen;
  }
  o = vec4(acc, tr);
}`;

/** 云海光线步进 */
const CLOUD_FS = (steps: number) => /* glsl */ `${COMMON}
uniform mat4 uCamW; uniform sampler3D tN; uniform float uTime, uBurst; uniform vec3 uSunD, uSunC, uAmb, uHor; uniform vec4 uHole; uniform vec4 uPL[4]; uniform vec3 uPC[4];
float gS;
float dens(vec3 p, float lod) {
  vec3 q = vec3(p.x, p.y * 1.25, p.z) * 0.0056 + vec3(uTime * 0.0016, 0.0, uTime * 0.0042);
  vec2 n = texture(tN, q).rg; vec2 nb = texture(tN, q * 0.31 + 0.2).rg;
  float top = (n.r * 0.50 + n.g * 0.80 + nb.g * 0.55) * 50.0 - 55.0;
  vec2 hd = p.xz - uHole.xy; float hr = length(hd);
  top += uHole.w * (exp(-pow((hr - uHole.z) / 12.0, 2.0)) * 22.0 - 60.0 * smoothstep(uHole.z, uHole.z * 0.25, hr));
  gS = top - p.y;
  float d = gS / 13.0;
  if (d < -0.45) return 0.0;
  if (lod < 0.5) { vec2 m = texture(tN, q * 4.7 + 0.37).rg; vec2 m2 = texture(tN, q * 13.0 - vec3(0.0, uTime * 0.004, 0.0)).rg; d += (m.g - 0.62) * 1.25 + (m2.g - 0.56) * 0.55; }
  return clamp(d * 1.25, 0.0, 1.0);
}
void main() {
  float z = lz(vUv);
  vec3 vd = vec3((vUv * 2.0 - 1.0) * uTan, -1.0); float k = length(vd);
  vec3 ro = uCamW[3].xyz, rd = normalize(mat3(uCamW) * vd);
  float TOP = 26.0, BOT = -62.0;
  float tm = z > uNF.y * 0.95 ? 2600.0 : z * k;
  float t0 = 0.0, t1 = tm;
  if (rd.y < -1e-4) { t0 = max(0.0, (TOP - ro.y) / rd.y); t1 = min(tm, (BOT - ro.y) / rd.y); }
  else if (rd.y > 1e-4) { if (ro.y > TOP) t1 = 0.0; else t1 = min(tm, (TOP - ro.y) / rd.y); }
  float c = dot(rd, uSunD);
  float ph = 0.26 + 1.15 * pow(max(c, 0.0), 10.0) + 0.42 * pow(max(c, 0.0), 2.0);
  vec3 acc = vec3(0.0); float tr = 1.0;
  if (t1 > t0) {
    float t = t0 + ign(gl_FragCoord.xy) * (1.0 + t0 * 0.016);
    for (int i = 0; i < ${steps}; i++) {
      if (t > t1 || tr < 0.012) break;
      vec3 p = ro + rd * t;
      float ms = 1.15 + t * 0.0165;
      float d = dens(p, t > 700.0 ? 1.0 : 0.0), sd = gS;
      if (d > 0.003) {
        float od = dens(p + uSunD * 5.0, t > 260.0 ? 1.0 : 0.0) * 6.0 + dens(p + uSunD * 19.0 + vec3(0.0, 3.0, 0.0), 1.0) * 17.0;
        float li = exp(-od * 0.17) + 0.10 * exp(-od * 0.03);
        float dp = exp(-max(sd, 0.0) * 0.075);
        vec3 L = uSunC * li * ph * (0.30 + 0.70 * (1.0 - exp(-d * 4.0))) + uAmb * (0.10 + 1.25 * dp);
        for (int m = 0; m < 2; m++) { vec3 q = p - uPL[m].xyz; L += uPC[m] * uPL[m].w * 0.9 / (dot(q, q) + 30.0); }
        L = mix(L, uHor * (0.75 + 1.7 * pow(max(c, 0.0), 6.0)), 1.0 - exp(-t * 0.0013));
        float a = exp(-d * ms * 0.21);
        acc += tr * L * (1.0 - a); tr *= a;
        t += ms;
      } else t += max(ms, (-sd - 5.0) * 0.62);
    }
  }
  float haze = 1.0 - exp(-min(tm, 2600.0) * 0.00042);
  vec3 hz = uHor * (0.6 + 1.3 * pow(max(c, 0.0), 6.0));
  acc += tr * hz * haze * step(z, uNF.y * 0.95); tr *= 1.0 - haze * step(z, uNF.y * 0.95);
  for (int i = 0; i < 4; i++) {
    if (uPL[i].w <= 0.0) continue;
    vec3 q = ro - uPL[i].xyz; float b = dot(q, rd), D = sqrt(max(dot(q, q) - b * b, 1e-4) + 0.2);
    acc += uPC[i] * uPL[i].w * (atan((tm + b) / D) - atan(b / D)) / D * 0.0016;
  }
  o = vec4(acc, tr);
}`;

const COMP_FS = /* glsl */ `${COMMON}
uniform sampler2D tCol, tAO, tVol; uniform vec2 uHPx; uniform float uAOk, uFocus, uAper, uMaxC;
void main() {
  float z = lz(vUv);
  vec3 c = min(texture(tCol, vUv).rgb, vec3(90.0));
  vec4 v = vec4(0.0); float a = 0.0, w = 0.0;
  vec2 f = fract(vUv / uHPx - 0.5), b = (floor(vUv / uHPx - 0.5) + 0.5) * uHPx;
  for (int i = 0; i < 4; i++) {
    vec2 k = vec2(i & 1, i >> 1); vec2 uv = b + k * uHPx;
    vec2 q = mix(1.0 - f, f, k);
    float g = (q.x * q.y + 0.002) * (1.0 / (0.004 + abs(lz(uv) - z) / z));
    v += texture(tVol, uv) * g; a += texture(tAO, uv).r * g; w += g;
  }
  v /= w; a /= w;
  float lum = dot(c, vec3(0.3, 0.6, 0.1));
  c *= mix(1.0, a, uAOk * (1.0 - smoothstep(0.8, 3.0, lum)));
  c = c * v.a + v.rgb;
  float coc = clamp(uAper * (z - uFocus) / z, -1.0, 1.0) * uMaxC;
  o = vec4(max(c, 0.0), coc);
}`;

const DOFPRE_FS = /* glsl */ `${COMMON}
uniform sampler2D tCol;
void main() {
  vec4 s = vec4(0.0); float w = 0.0, m = 0.0; 
  for (int i = 0; i < 4; i++) { vec2 k = vec2(i & 1, i >> 1) - 0.5; vec4 c = texture(tCol, vUv + k * uPx * 0.5); float q = 1.0 / (1.0 + max(c.r, max(c.g, c.b)) * 0.18); s.rgb += c.rgb * q; w += q; m += c.a; }
  o = vec4(s.rgb / w, m * 0.125);
}`;
const DOF_FS = /* glsl */ `${COMMON}
uniform sampler2D tCol; uniform float uMaxH;
void main() {
  vec4 c = texture(tCol, vUv); float cs = abs(c.a);
  vec3 col = c.rgb; float tot = 1.0, near = 0.0; float r = 0.65; float jit = ign(gl_FragCoord.xy) * 6.2832;
  for (float ang = jit; r < uMaxH; ang += 2.39996323) {
    vec2 uv = vUv + vec2(cos(ang) * 0.92, sin(ang) * 1.06) * uPx * r;
    vec4 s = texture(tCol, uv); float ss = abs(s.a);
    if (s.a > c.a) ss = min(ss, cs * 2.0);
    float m = smoothstep(r - 0.6, r + 0.6, ss);
    col += mix(col / tot, s.rgb, m); tot += 1.0;
    if (s.a < -0.5) near += m;
    r += 0.92 / r * 1.25;
  }
  o = vec4(col / tot, clamp(max(smoothstep(0.25, 1.0, cs), near / tot * 2.4), 0.0, 1.0));
}`;

const DOWN_FS = /* glsl */ `${COMMON}
uniform sampler2D tIn; uniform float uFirst, uThr;
vec3 g(vec2 k) { return texture(tIn, vUv + k * uPx).rgb; }
float kr(vec3 c) { return 1.0 / (1.0 + dot(c, vec3(0.2126, 0.7152, 0.0722))); }
void main() {
  vec3 A = g(vec2(-2, 2)), B = g(vec2(0, 2)), C = g(vec2(2, 2)), D = g(vec2(-2, 0)), E = g(vec2(0)), F = g(vec2(2, 0)), G = g(vec2(-2, -2)), H = g(vec2(0, -2)), I = g(vec2(2, -2));
  vec3 J = g(vec2(-1, 1)), K = g(vec2(1, 1)), L = g(vec2(-1, -1)), M = g(vec2(1, -1));
  if (uFirst > 0.5) {
    vec3 a = (A + B + D + E) * 0.25, b = (B + C + E + F) * 0.25, c = (D + E + G + H) * 0.25, d = (E + F + H + I) * 0.25, e = (J + K + L + M) * 0.25;
    float wa = kr(a) * 0.125, wb = kr(b) * 0.125, wc = kr(c) * 0.125, wd = kr(d) * 0.125, we = kr(e) * 0.5;
    vec3 s = (a * wa + b * wb + c * wc + d * wd + e * we) / (wa + wb + wc + wd + we);
    float l = max(s.r, max(s.g, s.b)); s *= smoothstep(uThr * 0.35, uThr * 1.6, l);
    o = vec4(s, 1.0); return;
  }
  o = vec4(E * 0.125 + (A + C + G + I) * 0.03125 + (B + D + F + H) * 0.0625 + (J + K + L + M) * 0.125, 1.0);
}`;
const UP_FS = /* glsl */ `${COMMON}
uniform sampler2D tIn; uniform float uR;
void main() {
  vec2 d = uPx * uR; vec3 s = texture(tIn, vUv).rgb * 4.0;
  s += (texture(tIn, vUv + vec2(d.x, 0)).rgb + texture(tIn, vUv - vec2(d.x, 0)).rgb + texture(tIn, vUv + vec2(0, d.y)).rgb + texture(tIn, vUv - vec2(0, d.y)).rgb) * 2.0;
  s += texture(tIn, vUv + d).rgb + texture(tIn, vUv - d).rgb + texture(tIn, vUv + vec2(d.x, -d.y)).rgb + texture(tIn, vUv + vec2(-d.x, d.y)).rgb;
  o = vec4(s / 16.0, 1.0);
}`;
const STREAK_FS = /* glsl */ `${COMMON}
uniform sampler2D tIn; uniform float uStep, uThr;
void main() {
  vec3 s = vec3(0.0); float w = 0.0;
  for (int i = -8; i <= 8; i++) { float q = exp(-abs(float(i)) * 0.24); vec3 c = texture(tIn, vUv + vec2(float(i) * uStep * uPx.x, 0.0)).rgb; if (uThr > 0.0) c = max(c - uThr, 0.0); s += c * q; w += q; }
  o = vec4(s / w, 1.0);
}`;

const FINAL_FS = /* glsl */ `${COMMON}
uniform sampler2D tCol, tDof, tBloom, tStreak; uniform float uExp, uBloom, uStreak, uFade, uWhite, uTime, uCA, uVig, uGrain, uSat, uCon; uniform vec3 uLift, uGain, uStreakC; uniform float uDofOn;
vec3 aces(vec3 v) {
  const mat3 A = mat3(0.59719, 0.07600, 0.02840, 0.35458, 0.90834, 0.13383, 0.04823, 0.01566, 0.83777);
  const mat3 B = mat3(1.60475, -0.10208, -0.00327, -0.53108, 1.10813, -0.07276, -0.07367, -0.00605, 1.07602);
  v = A * v; vec3 a = v * (v + 0.0245786) - 0.000090537, b = v * (0.983729 * v + 0.4329510) + 0.238081; return clamp(B * (a / b), 0.0, 1.0);
}
vec3 fetch(vec2 uv) { vec4 c = texture(tCol, uv); if (uDofOn > 0.5) { vec4 d = texture(tDof, uv); c.rgb = mix(c.rgb, d.rgb, max(d.a, smoothstep(0.9, 2.2, abs(c.a)))); } return c.rgb; }
float h21(vec2 p) { p = fract(p * vec2(123.34, 456.21)); p += dot(p, p + 45.32); return fract(p.x * p.y); }
void main() {
  vec2 q = vUv - 0.5; float r2 = dot(q * vec2(1.0, 0.62), q * vec2(1.0, 0.62)); vec2 ca = q * r2 * uCA;
  vec3 c = vec3(fetch(vUv - ca).r, fetch(vUv).g, fetch(vUv + ca).b);
  c += texture(tBloom, vUv).rgb * uBloom + texture(tStreak, vUv).rgb * uStreak * uStreakC;
  c *= uExp * mix(1.0, smoothstep(0.62, 0.05, r2), uVig);
  c = c * uGain + uLift * 0.02;
  c = aces(c * 1.22);
  float l = dot(c, vec3(0.2126, 0.7152, 0.0722));
  c = mix(vec3(l), c, uSat);
  c = mix(c, c * c * (3.0 - 2.0 * c), uCon);
  c += (uLift - dot(uLift, vec3(0.333))) * 0.036 * (1.0 - smoothstep(0.0, 0.45, l));
  c = mix(c, vec3(1.0, 0.985, 0.955), uWhite); c *= uFade;
  c = pow(max(c, 0.0), vec3(1.0 / 2.2));
  float n = h21(vUv * 731.0 + fract(uTime * 7.13)) - 0.5; c += n * uGrain * (1.0 - 0.55 * l);
  o = vec4(c, 1.0);
}`;

export interface Look {
  exposure: number; bloom: number; streak: number; focus: number; aperture: number; fade: number; white: number;
  sat: number; con: number; vig: number; ca: number; lift: [number, number, number]; gain: [number, number, number]; streakC: [number, number, number];
  density: number; mist: number; ao: number; sunScat: number; spotScat: number; amb: [number, number, number];
}
export const LOOK: Look = {
  exposure: 1, bloom: 0.1, streak: 0.05, focus: 20, aperture: 0, fade: 1, white: 0, sat: 1.06, con: 0.28, vig: 0.8, ca: 0.012,
  lift: [-0.35, 0.02, 0.4], gain: [1.03, 1.0, 0.96], streakC: [0.55, 0.75, 1.0], density: 0.0058, mist: 0.012, ao: 0.9, sunScat: 1, spotScat: 1, amb: [0.05, 0.065, 0.08],
};

const HF = { type: THREE.HalfFloatType, depthBuffer: false, minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter } as const;
type Uni = Record<string, THREE.IUniform>;

export class Post {
  private scene = new THREE.Scene();
  private cam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
  private quad: THREE.Mesh;
  scn!: THREE.WebGLRenderTarget;
  private ao: THREE.WebGLRenderTarget[] = [];
  private vol: THREE.WebGLRenderTarget[] = [];
  private comp!: THREE.WebGLRenderTarget;
  private dof: THREE.WebGLRenderTarget[] = [];
  private bl: THREE.WebGLRenderTarget[] = [];
  private st: THREE.WebGLRenderTarget[] = [];
  private m: Record<string, THREE.ShaderMaterial> = {};
  w = 0;
  h = 0;
  points = Array.from({ length: 4 }, () => ({ p: new THREE.Vector3(), i: 0, c: new THREE.Color() }));
  cloud = { hole: new THREE.Vector4(0, 0, 30, 0), sunD: new THREE.Vector3(0, 0.12, -1).normalize(), sunC: new THREE.Color(2.3, 0.92, 0.36), amb: new THREE.Color(0.075, 0.085, 0.175), hor: new THREE.Color(0.25, 0.115, 0.10) };
  private samples: number;

  constructor(private r: THREE.WebGLRenderer, q: { steps: number; cloudSteps: number; samples: number }) {
    this.samples = q.samples;
    const g = new THREE.BufferGeometry();
    g.setAttribute("position", new THREE.BufferAttribute(new Float32Array([-1, -1, 0, 3, -1, 0, -1, 3, 0]), 3));
    this.quad = new THREE.Mesh(g);
    this.quad.frustumCulled = false;
    this.scene.add(this.quad);
    const base = (): Uni => ({ tDepth: { value: null }, uNF: { value: new THREE.Vector2() }, uTan: { value: new THREE.Vector2() }, uPx: { value: new THREE.Vector2() } });
    const mk = (fs: string, u: Uni = {}, extra: Partial<THREE.ShaderMaterialParameters> = {}) => new THREE.ShaderMaterial({ glslVersion: THREE.GLSL3, vertexShader: VS, fragmentShader: fs, uniforms: { ...base(), ...u }, depthTest: false, depthWrite: false, ...extra });
    const n = (...k: string[]): Uni => Object.fromEntries(k.map((x) => [x, { value: null }]));
    const f = (...k: string[]): Uni => Object.fromEntries(k.map((x) => [x, { value: 0 }]));
    const pl = { uPL: { value: Array.from({ length: 4 }, () => new THREE.Vector4()) }, uPC: { value: Array.from({ length: 4 }, () => new THREE.Vector3()) } };
    this.m.ao = mk(AO_FS, { uRad: { value: 1.7 } });
    this.m.blur = mk(BLUR_FS, { ...n("tIn"), uDir: { value: new THREE.Vector2() } });
    this.m.vol = mk(VOL_FS(q.steps), {
      ...n("tSun", "tSpot"), ...f("uDen", "uMax", "uMist"), uTime: U.uTime, tN: U.uNoise3, ...pl,
      uSunM: { value: new THREE.Matrix4() }, uSpotM: { value: new THREE.Matrix4() }, uCamW: { value: new THREE.Matrix4() },
      uSunD: { value: new THREE.Vector3() }, uSunC: { value: new THREE.Vector3() }, uSpotP: { value: new THREE.Vector3() }, uSpotD: { value: new THREE.Vector3() }, uSpotC: { value: new THREE.Vector3() }, uAmb: { value: new THREE.Vector3() }, uCone: { value: new THREE.Vector2() },
    });
    this.m.cloud = mk(CLOUD_FS(q.cloudSteps), {
      uTime: U.uTime, tN: U.uNoise3, uBurst: { value: 0 }, ...pl, uCamW: { value: new THREE.Matrix4() }, uSunD: { value: this.cloud.sunD }, uSunC: { value: this.cloud.sunC }, uAmb: { value: this.cloud.amb }, uHor: { value: this.cloud.hor }, uHole: { value: this.cloud.hole },
    });
    this.m.comp = mk(COMP_FS, { ...n("tCol", "tAO", "tVol"), uHPx: { value: new THREE.Vector2() }, ...f("uAOk", "uFocus", "uAper", "uMaxC") });
    this.m.dofpre = mk(DOFPRE_FS, n("tCol"));
    this.m.dof = mk(DOF_FS, { ...n("tCol"), uMaxH: { value: 10 } });
    this.m.down = mk(DOWN_FS, { ...n("tIn"), ...f("uFirst", "uThr") });
    this.m.up = mk(UP_FS, { ...n("tIn"), uR: { value: 1 } }, { blending: THREE.AdditiveBlending, transparent: true });
    this.m.streak = mk(STREAK_FS, { ...n("tIn"), ...f("uStep", "uThr") });
    this.m.final = mk(FINAL_FS, { ...n("tCol", "tDof", "tBloom", "tStreak"), ...f("uExp", "uBloom", "uStreak", "uFade", "uWhite", "uCA", "uVig", "uGrain", "uSat", "uCon", "uDofOn"), uTime: U.uTime, uLift: { value: new THREE.Vector3() }, uGain: { value: new THREE.Vector3() }, uStreakC: { value: new THREE.Vector3() } });
  }

  setSize(w: number, h: number) {
    w = Math.max(64, Math.floor(w));
    h = Math.max(32, Math.floor(h));
    if (w === this.w && h === this.h) return;
    this.w = w;
    this.h = h;
    const all = [this.scn, this.comp, ...this.ao, ...this.vol, ...this.dof, ...this.bl, ...this.st];
    all.forEach((t) => { t?.depthTexture?.dispose(); t?.dispose(); });
    const rt = (a: number, b: number, o = {}) => new THREE.WebGLRenderTarget(Math.max(1, Math.floor(a)), Math.max(1, Math.floor(b)), { ...HF, ...o });
    const dt = new THREE.DepthTexture(w, h, THREE.UnsignedIntType);
    this.scn = new THREE.WebGLRenderTarget(w, h, { type: THREE.HalfFloatType, samples: this.samples, depthTexture: dt, depthBuffer: true });
    this.comp = rt(w, h);
    const hw = w / 2, hh = h / 2;
    this.ao = [rt(hw, hh, { type: THREE.UnsignedByteType }), rt(hw, hh, { type: THREE.UnsignedByteType })];
    this.vol = [rt(hw, hh), rt(hw, hh)];
    this.dof = [rt(hw, hh), rt(hw, hh)];
    this.bl = [];
    let a = hw, b = hh;
    for (let i = 0; i < 6; i++) {
      this.bl.push(rt(a, b));
      a /= 2; b /= 2;
      if (b < 4) break;
    }
    this.st = [rt(w / 8, h / 4), rt(w / 8, h / 4)];
  }

  private pass(m: THREE.ShaderMaterial, t: THREE.WebGLRenderTarget | null, clear = false) {
    this.quad.material = m;
    this.r.setRenderTarget(t);
    if (clear) this.r.clear();
    this.r.render(this.scene, this.cam);
  }

  render(scene: THREE.Scene, cam: THREE.PerspectiveCamera, L: Look, mode: "sanctum" | "sky", sun?: THREE.DirectionalLight, spot?: THREE.SpotLight) {
    const r = this.r, { w, h, m } = this;
    const ac = r.autoClear;
    r.setRenderTarget(this.scn);
    r.autoClear = true;
    r.render(scene, cam);
    r.autoClear = false;
    const tan = Math.tan((cam.fov * Math.PI) / 360);
    const D = this.scn.depthTexture;
    for (const k in m) {
      const u = m[k].uniforms;
      u.tDepth.value = D;
      u.uNF.value.set(cam.near, cam.far);
      u.uTan.value.set(tan * cam.aspect, tan);
    }
    const hw = Math.floor(w / 2), hh = Math.floor(h / 2);
    m.ao.uniforms.uPx.value.set(1 / w, 1 / h);
    this.pass(m.ao, this.ao[0]);
    const blur = (a: THREE.WebGLRenderTarget, b: THREE.WebGLRenderTarget, s = 1) => {
      m.blur.uniforms.tIn.value = a.texture; m.blur.uniforms.uDir.value.set(s / hw, 0); this.pass(m.blur, b);
      m.blur.uniforms.tIn.value = b.texture; m.blur.uniforms.uDir.value.set(0, s / hh); this.pass(m.blur, a);
    };
    blur(this.ao[0], this.ao[1]);

    const vm = mode === "sky" ? m.cloud : m.vol, v = vm.uniforms;
    v.uCamW.value.copy(cam.matrixWorld);
    this.points.forEach((p, i) => { v.uPL.value[i].set(p.p.x, p.p.y, p.p.z, p.i); v.uPC.value[i].set(p.c.r, p.c.g, p.c.b); });
    if (mode === "sanctum" && sun && spot) {
      v.tSun.value = sun.shadow.map?.depthTexture ?? null;
      v.tSpot.value = spot.shadow.map?.depthTexture ?? null;
      v.uSunM.value.copy(sun.shadow.matrix);
      v.uSpotM.value.copy(spot.shadow.matrix);
      v.uSunD.value.copy(sun.position).sub(sun.target.position).normalize();
      v.uSunC.value.set(sun.color.r, sun.color.g, sun.color.b).multiplyScalar(sun.intensity * L.sunScat);
      v.uSpotP.value.copy(spot.position);
      v.uSpotD.value.copy(spot.target.position).sub(spot.position).normalize();
      v.uSpotC.value.set(spot.color.r, spot.color.g, spot.color.b).multiplyScalar((spot.intensity / 5500) * L.spotScat);
      v.uCone.value.set(Math.cos(spot.angle), Math.cos(spot.angle * (1 - spot.penumbra)));
      v.uDen.value = L.density; v.uMist.value = L.mist; v.uMax.value = 150;
      v.uAmb.value.set(...L.amb);
    }
    v.uPx.value.set(1 / hw, 1 / hh);
    this.pass(vm, this.vol[0]);
    blur(this.vol[0], this.vol[1]);

    const c = m.comp.uniforms;
    c.tCol.value = this.scn.texture; c.tAO.value = this.ao[0].texture; c.tVol.value = this.vol[0].texture;
    c.uHPx.value.set(1 / hw, 1 / hh); c.uAOk.value = L.ao; c.uFocus.value = L.focus; c.uAper.value = L.aperture; c.uMaxC.value = h * 0.026;
    this.pass(m.comp, this.comp);

    const dofOn = L.aperture > 0.002;
    if (dofOn) {
      m.dofpre.uniforms.tCol.value = this.comp.texture; m.dofpre.uniforms.uPx.value.set(1 / hw, 1 / hh);
      this.pass(m.dofpre, this.dof[0]);
      m.dof.uniforms.tCol.value = this.dof[0].texture; m.dof.uniforms.uPx.value.set(1 / hw, 1 / hh); m.dof.uniforms.uMaxH.value = h * 0.013;
      this.pass(m.dof, this.dof[1]);
    }

    const B = this.bl;
    B.forEach((t, i) => {
      const s = i ? B[i - 1] : this.comp;
      m.down.uniforms.tIn.value = s.texture; m.down.uniforms.uFirst.value = i ? 0 : 1; m.down.uniforms.uThr.value = 1.0;
      m.down.uniforms.uPx.value.set(1 / s.width, 1 / s.height);
      this.pass(m.down, t);
    });
    m.streak.uniforms.tIn.value = B[1].texture; m.streak.uniforms.uPx.value.set(1 / this.st[0].width, 0); m.streak.uniforms.uStep.value = 0.9; m.streak.uniforms.uThr.value = 1.6;
    this.pass(m.streak, this.st[0]);
    m.streak.uniforms.tIn.value = this.st[0].texture; m.streak.uniforms.uStep.value = 5.5; m.streak.uniforms.uThr.value = 0;
    this.pass(m.streak, this.st[1]);
    for (let i = B.length - 1; i > 0; i--) {
      m.up.uniforms.tIn.value = B[i].texture; m.up.uniforms.uPx.value.set(1 / B[i].width, 1 / B[i].height);
      this.pass(m.up, B[i - 1]);
    }

    const f = m.final.uniforms;
    f.tCol.value = this.comp.texture; f.tDof.value = this.dof[1].texture; f.tBloom.value = B[0].texture; f.tStreak.value = this.st[1].texture;
    f.uDofOn.value = dofOn ? 1 : 0; f.uExp.value = L.exposure; f.uBloom.value = L.bloom; f.uStreak.value = L.streak; f.uFade.value = L.fade; f.uWhite.value = L.white;
    f.uCA.value = L.ca; f.uVig.value = L.vig; f.uGrain.value = 0.021 * L.fade; f.uSat.value = L.sat; f.uCon.value = L.con;
    f.uLift.value.set(...L.lift); f.uGain.value.set(...L.gain); f.uStreakC.value.set(...L.streakC);
    this.pass(m.final, null);
    r.autoClear = ac;
  }
}
