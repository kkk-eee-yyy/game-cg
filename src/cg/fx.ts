/** 粒子与能量特效：全部为时间的确定性函数，可自由跳转时间轴 */
import * as THREE from "three";
import { P3, clamp, lerp, rng, smooth } from "./kit";
import { U } from "./materials";
import { Mech } from "./mech";
import { rockGeo } from "./sanctum";
import { noise2 } from "./textures";

const add = { transparent: true, depthWrite: false, blending: THREE.AdditiveBlending } as const;

/* ---------------- 空气尘埃（采样阴影图，仅在光束中发亮） ---------------- */
export class Dust {
  pts: THREE.Points;
  u = { uTime: U.uTime, uCam: { value: new THREE.Vector3() }, uSunM: { value: new THREE.Matrix4() }, tSun: { value: null as THREE.Texture | null }, uPx: { value: 500 }, uAmt: { value: 1 }, uBox: { value: 34 }, uC: { value: new THREE.Color(0.9, 1.0, 1.1) } };
  constructor(n: number) {
    const R = rng(8), p = new Float32Array(n * 3), s = new Float32Array(n);
    for (let i = 0; i < n; i++) { p[i * 3] = R(); p[i * 3 + 1] = R(); p[i * 3 + 2] = R(); s[i] = lerp(0.008, 0.034, Math.pow(R(), 3)); }
    const g = new THREE.BufferGeometry();
    g.setAttribute("position", new THREE.BufferAttribute(p, 3));
    g.setAttribute("aS", new THREE.BufferAttribute(s, 1));
    this.pts = new THREE.Points(g, new THREE.ShaderMaterial({
      ...add, uniforms: this.u,
      vertexShader: `uniform float uTime, uPx, uBox, uAmt; uniform vec3 uCam; uniform mat4 uSunM; uniform highp sampler2DShadow tSun; attribute float aS; varying float vB;
        void main(){ vec3 d = vec3(uTime * 0.10, -uTime * 0.045, uTime * 0.16) + 0.5 * vec3(sin(uTime * 0.31 + position.y * 40.0), sin(uTime * 0.23 + position.x * 50.0), cos(uTime * 0.27 + position.z * 45.0));
          vec3 p = mod(position * uBox + d - uCam + 0.5 * uBox, uBox) - 0.5 * uBox + uCam; vec4 c = uSunM * vec4(p, 1.0);
          float s = texture(tSun, vec3(c.xy, c.z - 0.0008)); vec4 mv = viewMatrix * vec4(p, 1.0); float px = uPx * aS / max(0.2, -mv.z);
          float e = smoothstep(0.5, 0.36, length(p - uCam) / uBox) * smoothstep(0.3, 1.4, -mv.z);
          vB = (0.045 + s * 0.9) * e * uAmt * min(1.0, px * px) * step(0.02, p.y); gl_PointSize = clamp(px * 2.0, 1.0, 16.0); gl_Position = projectionMatrix * mv; }`,
      fragmentShader: `uniform vec3 uC; varying float vB; void main(){ vec2 q = gl_PointCoord - 0.5; float a = smoothstep(0.25, 0.0, dot(q, q)); gl_FragColor = vec4(uC * a * vB, 1.0); }`,
    }));
    this.pts.frustumCulled = false;
    this.pts.layers.set(1);
  }
}

/* ---------------- 重燃余烬：从机体表面剥落上升 ---------------- */
export class Embers {
  pts: THREE.Points;
  u = { uTime: U.uTime, uCore: U.uCore, uT0: { value: 1e9 }, uV: { value: 7.5 }, uPx: { value: 500 }, uAmt: { value: 1 }, uLoop: { value: 0 }, uUp: { value: 1 }, uOff: { value: new THREE.Vector3() } };
  constructor(mech: Mech, n: number) {
    const R = rng(21), p = new Float32Array(n * 3), a = new Float32Array(n * 4), v = new THREE.Vector3();
    const ms = mech.meshes.filter((m) => /armor|gold|dark/.test(m.name));
    for (let i = 0; i < n; i++) {
      const m = ms[Math.floor(R() * ms.length)];
      const k = Math.floor(R() * m.geometry.getAttribute("position").count);
      m.getVertexPosition(k, v);
      v.applyMatrix4(m.matrixWorld);
      p.set([v.x, v.y, v.z], i * 3);
      a.set([R(), R(), R(), R()], i * 4);
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute("position", new THREE.BufferAttribute(p, 3));
    g.setAttribute("aR", new THREE.BufferAttribute(a, 4));
    this.pts = new THREE.Points(g, new THREE.ShaderMaterial({
      ...add, uniforms: this.u,
      vertexShader: `uniform float uTime, uT0, uV, uPx, uAmt, uLoop, uUp; uniform vec3 uCore, uOff; attribute vec4 aR; varying vec3 vC;
        void main(){ vec3 b = position + uOff; float d = distance(b, uCore); float life = mix(2.0, 6.5, aR.x); float t = uTime - uT0 - d / uV - aR.y * 0.7;
          if (uLoop > 0.5 && t > 0.0) t = mod(t, life * 1.25);
          float q = t / life; float on = step(0.0, t) * step(q, 1.0); vec3 p = b;
          float s = uTime * 0.9 + aR.z * 40.0; float up = (0.6 * t + 0.42 * t * t) * mix(0.5, 1.6, aR.w) * uUp;
          p += normalize(b - uCore + 0.001) * (1.0 - exp(-t * 1.8)) * mix(0.3, 2.6, aR.z);
          p += vec3(sin(s + p.y * 0.7), 0.0, cos(s * 1.1 + p.y * 0.6)) * t * 0.36; p.y += up;
          vec4 mv = viewMatrix * vec4(p, 1.0); float px = uPx * mix(0.018, 0.075, aR.w * aR.w * aR.w) * (1.0 - q * 0.6) / max(0.4, -mv.z);
          float f = on * smoothstep(0.0, 0.05, q) * pow(max(0.0, 1.0 - q), 1.3) * (0.7 + 0.3 * sin(uTime * 22.0 + aR.y * 90.0));
          vC = mix(vec3(1.0, 0.20, 0.03), vec3(1.0, 0.52, 0.16), pow(max(0.0, 1.0 - q), 2.0)) * f * 9.0 * uAmt * min(1.0, px * px * 0.8 + 0.1);
          gl_PointSize = on > 0.5 ? clamp(px * 2.0, 1.4, 22.0) : 0.0; gl_Position = on > 0.5 ? projectionMatrix * mv : vec4(2.0, 2.0, 2.0, 1.0); }`,
      fragmentShader: `varying vec3 vC; void main(){ vec2 q = gl_PointCoord - 0.5; float d = dot(q, q); float a = smoothstep(0.25, 0.02, d); gl_FragColor = vec4(vC * a, 1.0); }`,
    }));
    this.pts.frustumCulled = false;
  }
}

/* ---------------- 火种 + 拖尾 ---------------- */
export class Seed {
  group = new THREE.Group();
  private trail: THREE.Points;
  private glow: THREE.Mesh;
  private R: Float32Array;
  private N = 420;
  u = { uTime: U.uTime, uPx: { value: 500 }, uI: { value: 1 }, uS: { value: 1 } };
  constructor() {
    const N = this.N, R = rng(55);
    this.R = Float32Array.from({ length: N * 4 }, () => R());
    const g = new THREE.BufferGeometry();
    g.setAttribute("position", new THREE.BufferAttribute(new Float32Array(N * 3), 3).setUsage(THREE.DynamicDrawUsage));
    g.setAttribute("aA", new THREE.BufferAttribute(new Float32Array(N * 2), 2).setUsage(THREE.DynamicDrawUsage));
    this.trail = new THREE.Points(g, new THREE.ShaderMaterial({
      ...add, uniforms: this.u,
      vertexShader: `uniform float uPx, uI; attribute vec2 aA; varying vec3 vC; void main(){ vec4 mv = viewMatrix * vec4(position, 1.0); float px = uPx * aA.y / max(0.1, -mv.z); vC = mix(vec3(1.0, 0.18, 0.03), vec3(1.0, 0.6, 0.25), aA.x) * aA.x * uI * 7.0 * min(1.0, px * px); gl_PointSize = aA.x <= 0.0 ? 0.0 : clamp(px * 2.0, 1.3, 20.0); gl_Position = projectionMatrix * mv; }`,
      fragmentShader: `varying vec3 vC; void main(){ vec2 q = gl_PointCoord - 0.5; gl_FragColor = vec4(vC * smoothstep(0.25, 0.0, dot(q, q)), 1.0); }`,
    }));
    this.trail.frustumCulled = false;
    this.glow = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), new THREE.ShaderMaterial({
      ...add, uniforms: this.u,
      vertexShader: `uniform float uS; varying vec2 vQ; void main(){ vQ = uv * 2.0 - 1.0; vec4 c = viewMatrix * vec4(modelMatrix[3].xyz, 1.0); c.xy += position.xy * uS; gl_Position = projectionMatrix * c; }`,
      fragmentShader: `uniform float uTime, uI; varying vec2 vQ; void main(){ float r = length(vQ); float a = atan(vQ.y, vQ.x); float fl = 0.9 + 0.1 * sin(uTime * 17.0) * sin(uTime * 7.7);
        float core = smoothstep(0.085, 0.03, r) * 26.0; float h = exp(-r * 9.0) * 3.2 + exp(-r * 3.4) * 0.34; float ray = pow(0.5 + 0.5 * sin(a * 5.0 + uTime * 0.9), 6.0) * exp(-r * 7.0) * 0.9 + pow(0.5 + 0.5 * sin(a * 3.0 - uTime * 0.6), 10.0) * exp(-r * 5.0) * 0.6;
        vec3 c = vec3(1.0, 0.82, 0.55) * core + vec3(1.0, 0.36, 0.09) * (h + ray); gl_FragColor = vec4(c * uI * fl * smoothstep(1.0, 0.7, r), 1.0); }`,
    }));
    this.glow.frustumCulled = false;
    this.group.add(this.trail, this.glow);
  }
  update(t: number, path: (t: number) => THREE.Vector3, trail: number, size: number, I: number) {
    this.u.uI.value = I;
    this.u.uS.value = size;
    this.glow.position.copy(path(t));
    this.group.visible = I > 0.001;
    const p = this.trail.geometry.getAttribute("position") as THREE.BufferAttribute, a = this.trail.geometry.getAttribute("aA") as THREE.BufferAttribute;
    for (let i = 0; i < this.N; i++) {
      const r0 = this.R[i * 4], r1 = this.R[i * 4 + 1], r2 = this.R[i * 4 + 2], r3 = this.R[i * 4 + 3];
      const life = lerp(0.5, 2.2, r3), lag = ((t * 1.0 + r0 * 7) % life), q = lag / life;
      const o = path(t - lag), s = (0.03 + lag * 0.2) * size;
      p.setXYZ(i, o.x + (r1 - 0.5) * s * 2 + Math.sin(t * 2 + i) * lag * 0.05, o.y + (r2 - 0.4) * s * 1.6 + lag * lag * 0.12, o.z + (r0 * 13 % 1 - 0.5) * s * 2);
      a.setXY(i, trail * Math.pow(1 - q, 1.5), lerp(0.006, 0.026, r1 * r1) * size);
    }
    p.needsUpdate = a.needsUpdate = true;
  }
}

/* ---------------- 坠石 + 烟尘 ---------------- */
export interface Fall { p: P3; t: number; s: number; hit: number; y1: number; ax: THREE.Vector3; w: number; v: P3 }
export class Debris {
  mesh: THREE.InstancedMesh;
  list: Fall[] = [];
  constructor(mat: THREE.Material, t0: number, n = 120) {
    const R = rng(404);
    for (let i = 0; i < n; i++) {
      const big = i < 16;
      const a = R() * 6.28, r = big ? lerp(9, 14.5, R()) : lerp(3, 15, Math.sqrt(R()));
      const x = Math.cos(a) * r, z = Math.sin(a) * r * 1.15 + 2, y = lerp(38, 54, R());
      const y1 = Math.hypot(x, z) < 13.4 ? 0.9 : 0;
      const t = t0 + (big ? lerp(0.6, 8.5, R()) : lerp(0, 9.5, Math.pow(R(), 0.8)));
      const v: P3 = [(R() - 0.5) * 2.4, 0, (R() - 0.5) * 2.4];
      const fall = Math.sqrt((2 * (y - y1)) / 9.8);
      this.list.push({ p: [x, y, z], t, s: big ? lerp(1.1, 2.6, R()) : lerp(0.08, 0.55, R() * R()), hit: t + fall, y1, ax: new THREE.Vector3(R() - 0.5, R() - 0.5, R() - 0.5).normalize(), w: lerp(1, 5, R()), v });
    }
    this.mesh = new THREE.InstancedMesh(rockGeo(77).toBuffer(), mat, n);
    this.mesh.castShadow = this.mesh.receiveShadow = true;
    this.mesh.frustumCulled = false;
  }
  update(t: number) {
    const m = new THREE.Matrix4(), q = new THREE.Quaternion(), p = new THREE.Vector3(), s = new THREE.Vector3();
    this.list.forEach((d, i) => {
      const k = clamp(t - d.t, 0, d.hit - d.t);
      const vis = t > d.t - 0.02 ? 1 : 0;
      const u = Math.max(0,t-d.hit), slide = .24*(1-Math.exp(-u*3.4));
      const v = Math.min(3.3, 9.8*(d.hit-d.t)*.16/(1+.78*d.s));
      const rebound = (s:number,h:number) => Math.max(0,s*(h-4.9*s));
      const hop = rebound(u,v)+rebound(u-v/4.9,v*.36);
      p.set(d.p[0]+d.v[0]*(k+slide), d.p[1]-4.9*k*k+d.s*.2+hop, d.p[2]+d.v[2]*(k+slide));
      q.setFromAxisAngle(d.ax,d.w*(k+slide));
      s.setScalar(d.s * vis + 1e-4);
      this.mesh.setMatrixAt(i, m.compose(p, q, s));
    });
    this.mesh.instanceMatrix.needsUpdate = true;
  }
}

export interface Puff { p: P3; t: number; v: P3; life: number; s0: number; s1: number; a: number; k: number }
export class Puffs {
  mesh: THREE.Mesh;
  u = { uTime: U.uTime, uDetail: U.uDetail, uLit: { value: new THREE.Color(0.30, 0.37, 0.44) }, uHot: { value: new THREE.Color(1.6, 0.55, 0.16) }, uAmt: { value: 1 } };
  constructor(list: Puff[]) {
    const g = new THREE.InstancedBufferGeometry();
    const q = new THREE.PlaneGeometry(2, 2);
    g.index = q.index;
    g.setAttribute("position", q.getAttribute("position"));
    const n = list.length, A = new Float32Array(n * 4), B = new Float32Array(n * 4), C = new Float32Array(n * 4);
    list.forEach((p, i) => { A.set([...p.p, p.t], i * 4); B.set([...p.v, p.life], i * 4); C.set([p.s0, p.s1, p.a, p.k], i * 4); });
    g.setAttribute("aA", new THREE.InstancedBufferAttribute(A, 4));
    g.setAttribute("aB", new THREE.InstancedBufferAttribute(B, 4));
    g.setAttribute("aC", new THREE.InstancedBufferAttribute(C, 4));
    g.instanceCount = n;
    this.mesh = new THREE.Mesh(g, new THREE.ShaderMaterial({
      transparent: true, depthWrite: false, uniforms: this.u,
      vertexShader: `uniform float uTime; attribute vec4 aA, aB, aC; varying vec2 vQ; varying vec4 vI; varying float vS;
        void main(){ float t = uTime - aA.w, q = t / aB.w; if (t < 0.0 || q > 1.0) { gl_Position = vec4(2.0, 2.0, 2.0, 1.0); return; }
          float dr = (1.0 - exp(-t * 1.5)) / 1.5; vec3 p = aA.xyz + aB.xyz * dr + vec3(0.0, t * 0.12, 0.0); float s = mix(aC.x, aC.y, 1.0 - pow(1.0 - q, 2.4)); vQ = position.xy; vS = aA.w * 7.31 + aA.x;
          vec4 c = viewMatrix * vec4(p, 1.0); float r = aA.x * 3.0 + t * 0.12; c.xy += mat2(cos(r), sin(r), -sin(r), cos(r)) * position.xy * s; vI = vec4(aC.z * smoothstep(0.0, 0.05, q) * pow(1.0 - q, 1.5) * smoothstep(0.6, 3.5, -c.z), aC.w, q, 0.0); gl_Position = projectionMatrix * c; }`,
      fragmentShader: `uniform sampler2D uDetail; uniform vec3 uLit, uHot; uniform float uTime, uAmt; varying vec2 vQ; varying vec4 vI; varying float vS;
        void main(){ float r = length(vQ); float n = texture2D(uDetail, vQ * 0.13 + vS).a, m = texture2D(uDetail, vQ * 0.31 - vS + uTime * 0.01).a; float a = smoothstep(1.0, 0.15, r + (n - 0.5) * 0.9) * smoothstep(0.25, 0.75, n * 0.6 + m * 0.5) * vI.x * uAmt;
          vec3 c = mix(uLit * (0.45 + 0.9 * m), uHot * (0.4 + m), vI.y); gl_FragColor = vec4(c, a); }`,
    }));
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = 5;
  }
}

/* ---------------- 光翼 / 光环光芒 / 剑芒 / 推进焰 ---------------- */
const VERT = `varying vec2 vUv; varying float vD; uniform float uSeed; void main(){ vUv = uv; vec4 mv = modelViewMatrix * vec4(position, 1.0); vD = -mv.z; gl_Position = projectionMatrix * mv; }`;
export class Energy {
  group = new THREE.Group();
  private wings: THREE.Mesh[] = [];
  private halo: THREE.Mesh;
  private aura: THREE.Mesh[] = [];
  private jets: THREE.Mesh[] = [];
  private shell: THREE.Mesh;
  u = { uWing: { value: 0 }, uJet: { value: 0 }, uAura: { value: 0 }, uShell: { value: 0 } };
  constructor() {
    const g = new THREE.PlaneGeometry(1, 1, 6, 16);
    const pos = g.getAttribute("position");
    for (let i = 0; i < pos.count; i++) { const y = pos.getY(i) - 0.5; pos.setY(i, y); pos.setZ(i, -0.12 * y * y); }
    for (let i = 0; i < 10; i++) {
      const m = new THREE.ShaderMaterial({
        ...add, side: THREE.DoubleSide, uniforms: { uTime: U.uTime, uDetail: U.uDetail, uP: this.u.uWing, uSeed: { value: i * 0.137 } }, vertexShader: VERT,
        fragmentShader: `uniform float uTime, uP, uSeed; uniform sampler2D uDetail; varying vec2 vUv; varying float vD; void main(){ float x = vUv.x * 2.0 - 1.0, y = 1.0 - vUv.y; float g = clamp(uP * 1.6 - y * 0.6, 0.0, 1.0);
          float w = mix(0.25, 1.0, smoothstep(0.0, 0.28, y)) * pow(max(0.0, 1.0 - y), 0.62); float n = texture2D(uDetail, vec2(x * 0.22 + uSeed * 3.0, y * 0.30 - uTime * 0.20 + uSeed)).a; float n2 = texture2D(uDetail, vec2(x * 0.9 + uSeed, y * 0.16 - uTime * 0.33)).a;
          float e = abs(x) / max(w, 0.001) + (n - 0.5) * 0.7; float b = smoothstep(1.0, 0.0, e); float st = smoothstep(0.42, 0.74, n2 * 0.75 + n * 0.3); float c0 = exp(-e * e * 26.0);
          vec3 c = mix(vec3(1.0, 0.13, 0.02), vec3(1.0, 0.45, 0.12), b) * (b * 0.32 + st * b * 1.25) + vec3(1.0, 0.74, 0.42) * c0 * 1.7 * (1.0 - y * 0.7); float tip = smoothstep(1.0, 0.55, y);
          gl_FragColor = vec4(c * g * tip * smoothstep(0.02, 0.12, y) * 1.25, 1.0); }`,
      });
      const o = new THREE.Mesh(g, m);
      o.matrixAutoUpdate = false;
      o.frustumCulled = false;
      this.wings.push(o);
      this.group.add(o);
    }
    this.halo = new THREE.Mesh(new THREE.PlaneGeometry(34, 34), new THREE.ShaderMaterial({
      ...add, side: THREE.DoubleSide, uniforms: { uTime: U.uTime, uHalo: U.uHalo }, vertexShader: VERT.replace("uniform float uSeed;", ""),
      fragmentShader: `uniform float uTime, uHalo; varying vec2 vUv; void main(){ vec2 q = (vUv - 0.5) * 34.0; float r = length(q), a = atan(q.y, q.x);
        float ry = pow(0.5 + 0.5 * sin(a * 36.0 + uTime * 0.5), 5.0) * 0.6 + pow(0.5 + 0.5 * sin(a * 12.0 - uTime * 0.32), 9.0) * 1.1; float f = smoothstep(4.4, 5.6, r) * exp(-(r - 5.2) * 0.42);
        float ring = exp(-pow((r - 5.25) / 0.5, 2.0)) * 0.7; vec3 c = vec3(1.0, 0.42, 0.11) * (f * ry * 0.55 + ring + exp(-r * 0.30) * 0.09) * smoothstep(17.0, 11.0, r); gl_FragColor = vec4(c * uHalo * uHalo, 1.0); }`,
    }));
    this.halo.matrixAutoUpdate = false;
    this.halo.frustumCulled = false;
    this.group.add(this.halo);
    for (let i = 0; i < 2; i++) {
      const o = new THREE.Mesh(new THREE.PlaneGeometry(4.2, 18.5).translate(0, -8.4, 0), new THREE.ShaderMaterial({
        ...add, side: THREE.DoubleSide, uniforms: { uTime: U.uTime, uDetail: U.uDetail, uP: this.u.uAura, uRune: U.uRune, uSeed: { value: i } }, vertexShader: VERT,
        fragmentShader: `uniform float uTime, uP, uRune, uSeed; uniform sampler2D uDetail; varying vec2 vUv; void main(){ float x = (vUv.x - 0.5) * 4.2, y = (1.0 - vUv.y) * 18.5; float on = smoothstep(0.0, 1.5, uRune * 19.5 - y);
          float n = texture2D(uDetail, vec2(x * 0.16 + uSeed * 0.4, y * 0.05 + uTime * 0.42)).a; float e = max(0.0, abs(x) - 0.75 * smoothstep(18.0, 14.0, y)) + (0.5 - n) * 0.9; float tip = smoothstep(18.4, 15.5, y) * smoothstep(0.2, 2.0, y);
          vec3 c = vec3(1.0, 0.30, 0.06) * exp(-max(e, 0.0) * 3.2) * 0.9 + vec3(1.0, 0.62, 0.28) * exp(-max(e, 0.0) * 13.0) * 1.1; gl_FragColor = vec4(c * on * tip * uP * (0.7 + 0.6 * n), 1.0); }`,
      }));
      o.matrixAutoUpdate = false;
      o.frustumCulled = false;
      this.aura.push(o);
      this.group.add(o);
    }
    const jg = new THREE.PlaneGeometry(2.6, 15, 1, 1).translate(0, -7.5, 0);
    for (let i = 0; i < 4; i++) {
      const o = new THREE.Mesh(jg, new THREE.ShaderMaterial({
        ...add, side: THREE.DoubleSide, uniforms: { uTime: U.uTime, uDetail: U.uDetail, uP: this.u.uJet, uSeed: { value: i } }, vertexShader: VERT,
        fragmentShader: `uniform float uTime, uP, uSeed; uniform sampler2D uDetail; varying vec2 vUv; void main(){ float x = vUv.x * 2.0 - 1.0, y = 1.0 - vUv.y; float n = texture2D(uDetail, vec2(x * 0.3 + uSeed, y * 0.8 - uTime * 2.6)).a; float L = clamp(uP, 0.05, 1.0);
          float w = mix(0.55, 0.12, y / L); float e = abs(x) / w + (n - 0.5) * 0.6 * y; float b = smoothstep(1.0, 0.0, e) * smoothstep(L, L * 0.2, y); vec3 c = mix(vec3(1.0, 0.28, 0.06), vec3(1.0, 0.85, 0.65), smoothstep(0.55, 0.0, e) * smoothstep(0.6, 0.0, y / L)); gl_FragColor = vec4(c * b * 7.0 * uP, 1.0); }`,
      }));
      o.matrixAutoUpdate = false;
      o.frustumCulled = false;
      this.jets.push(o);
      this.group.add(o);
    }
    this.shell = new THREE.Mesh(new THREE.SphereGeometry(1, 48, 32), new THREE.ShaderMaterial({
      ...add, side: THREE.DoubleSide, uniforms: { uP: this.u.uShell, uTime: U.uTime, uDetail: U.uDetail },
      vertexShader: `varying vec3 vN, vV, vP; void main(){ vP = position; vec4 mv = modelViewMatrix * vec4(position, 1.0); vN = normalize(normalMatrix * normal); vV = normalize(-mv.xyz); gl_Position = projectionMatrix * mv; }`,
      fragmentShader: `uniform float uP; uniform sampler2D uDetail; varying vec3 vN, vV, vP; void main(){ float f = pow(1.0 - abs(dot(normalize(vN), normalize(vV))), 5.0); float n = texture2D(uDetail, vP.xy * 0.4 + vP.z * 0.3).a; gl_FragColor = vec4(vec3(1.0, 0.42, 0.12) * f * uP * (0.35 + 1.5 * n), 1.0); }`,
    }));
    this.shell.frustumCulled = false;
    this.group.add(this.shell);
  }
  update(m: Mech, wave: number) {
    const w = m.group.matrixWorld, M = new THREE.Matrix4();
    const on = this.u.uWing.value > 0.001;
    this.wings.forEach((o, i) => {
      o.visible = on;
      if (!on) return;
      const k = i % 5, L = [27, 25.5, 22.5, 19, 15][k] * (0.55 + 0.45 * this.u.uWing.value), W = [5.6, 5.2, 4.6, 4.0, 3.4][k];
      o.matrix.copy(w).multiply(m.wingM[i]).multiply(M.makeTranslation(0, -0.6, 0)).multiply(new THREE.Matrix4().makeScale(W, L, L * 0.55));
      o.matrixWorldNeedsUpdate = true;
    });
    this.halo.visible = U.uHalo.value > 0.002;
    this.halo.matrix.copy(w).multiply(m.haloM).multiply(M.makeTranslation(0, 0, -0.5));
    this.halo.matrixWorldNeedsUpdate = true;
    this.aura.forEach((o, i) => {
      o.visible = this.u.uAura.value > 0.002;
      o.matrix.copy(w).multiply(m.swordM).multiply(M.makeRotationY(i * Math.PI * 0.5));
      o.matrixWorldNeedsUpdate = true;
    });
    this.jets.forEach((o, i) => {
      o.visible = this.u.uJet.value > 0.002;
      const s = i < 2 ? 1 : -1;
      o.matrix.copy(w).multiply(m.chestM).multiply(M.makeRotationFromEuler(new THREE.Euler(24 * 0.01745, 0, s * 10 * 0.01745)).setPosition(1.75 * s, 1.05, -3.0)).multiply(new THREE.Matrix4().makeTranslation(0, -1.2, 0)).multiply(new THREE.Matrix4().makeRotationY(i % 2 ? Math.PI / 2 : 0));
      o.matrixWorldNeedsUpdate = true;
    });
    this.shell.visible = this.u.uShell.value > 0.002;
    this.shell.position.copy(m.corePos);
    this.shell.scale.setScalar(Math.max(0.01, wave));
  }
}

/** 手持镜头抖动 */
export function shake(t: number, amp: number, f = 1): P3 {
  return [noise2(t * f, 1.7) * amp, noise2(t * f, 9.2) * amp, noise2(t * f, 17.3) * amp];
}
export { smooth };
