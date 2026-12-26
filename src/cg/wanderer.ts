/** 旅人：兜帽斗篷 + 挂灯长杖。布料为逐帧解析求值的参数曲面（可任意跳转时间轴） */
import { travel, STRIDE } from "./travel";
import * as THREE from "three";
import { Cage, P2, P3, Part, arcFrames, circle, clamp, lerp, pathFrames, rect, smooth } from "./kit";
import { U, inject } from "./materials";
import { noise2 } from "./textures";

class Cloth {
  mesh: THREE.Mesh;
  private pos: Float32Array;
  private W: number;
  constructor(private nu: number, private nv: number, mat: THREE.Material) {
    this.W = nu + 1;
    const n = this.W * (nv + 1);
    const g = new THREE.BufferGeometry();
    this.pos = new Float32Array(n * 3);
    g.setAttribute("position", new THREE.BufferAttribute(this.pos, 3).setUsage(THREE.DynamicDrawUsage));
    g.setAttribute("normal", new THREE.BufferAttribute(new Float32Array(n * 3), 3).setUsage(THREE.DynamicDrawUsage));
    const uv = new Float32Array(n * 2);
    for (let j = 0; j <= nv; j++) for (let i = 0; i <= nu; i++) { uv[(j * this.W + i) * 2] = i / nu; uv[(j * this.W + i) * 2 + 1] = j / nv; }
    g.setAttribute("uv", new THREE.BufferAttribute(uv, 2));
    const id: number[] = [];
    for (let j = 0; j < nv; j++) for (let i = 0; i < nu; i++) { const a = j * this.W + i; id.push(a, a + this.W, a + 1, a + 1, a + this.W, a + this.W + 1); }
    g.setIndex(id);
    this.mesh = new THREE.Mesh(g, mat);
    this.mesh.castShadow = this.mesh.receiveShadow = true;
    this.mesh.frustumCulled = false;
  }
  update(f: (u: number, v: number) => P3) {
    let k = 0;
    for (let j = 0; j <= this.nv; j++) for (let i = 0; i <= this.nu; i++) { const p = f(i / this.nu, j / this.nv); this.pos[k++] = p[0]; this.pos[k++] = p[1]; this.pos[k++] = p[2]; }
    this.mesh.geometry.getAttribute("position").needsUpdate = true;
    this.mesh.geometry.computeVertexNormals();
  }
}

const clothMat = (key: string, color: number, hem: number, side: THREE.Side = THREE.DoubleSide) =>
  inject(new THREE.MeshStandardMaterial({ color, roughness: 0.95, side, envMapIntensity: 0.5 }), {
    key: "cloth-" + key,
    uniforms: { uDetail: U.uDetail },
    vPars: "varying vec2 vCuv;",
    vMain: "vCuv = uv;",
    pars: "uniform sampler2D uDetail; varying vec2 vCuv; float cN;",
    color: /* glsl */ `{
      vec4 n = texture2D(uDetail, vCuv * vec2(3.1, 1.7)); vec4 m = texture2D(uDetail, vCuv * vec2(11.0, 5.0)); cN = n.a;
      float weave = 0.86 + 0.14 * sin(vCuv.x * 900.0) * sin(vCuv.y * 700.0);
      diffuseColor.rgb *= (0.45 + 0.95 * n.a) * weave * (0.8 + 0.4 * m.a);
      diffuseColor.rgb *= mix(1.0, 0.42, smoothstep(0.55, 1.0, vCuv.y));
      if (vCuv.y > 1.0 - ${hem.toFixed(3)} * (n.a * 1.5 + m.a * 0.7 - 0.62)) discard;
    }`,
    emissive: `{ float rm = pow(1.0 - clamp(dot(normal, normalize(vViewPosition)), 0.0, 1.0), 3.2); totalEmissiveRadiance += diffuseColor.rgb * vec3(0.75, 0.92, 1.1) * rm * 1.5; }`,
    normal: `{ vec3 r = vec3(sin(vCuv.x * 620.0), sin(vCuv.y * 480.0), 0.0) * 0.05; normal = normalize(normal + r + (cN - 0.5) * 0.25 * vec3(0.7, 0.4, 0.0)); }`,
  });

export interface WandererState {
  pos: P3;
  yaw: number;
  /** 累计行走距离，决定步态相位 */
  dist: number;
  walk: number;
  wind: number;
  /** 抬灯 0..1 */
  raise: number;
  /** 仰头 */
  look: number;
  t: number;
}

export class Wanderer {
  group = new THREE.Group();
  private cloak: Cloth;
  private mantle: Cloth;
  private hood: Cloth;
  private scarf: Cloth[] = [];
  private limbs: Record<string, THREE.Mesh | THREE.Group> = {};
  staff = new THREE.Group();
  lantern = new THREE.Group();
  lanternPos = new THREE.Vector3();
  private door: THREE.Mesh;
  foot = { L: new THREE.Vector3(), R: new THREE.Vector3() };

  constructor() {
    const g = this.group;
    this.cloak = new Cloth(96, 36, clothMat("cloak", 0x3a3630, 0.12));
    this.mantle = new Cloth(80, 14, clothMat("mantle", 0x4a4136, 0.2));
    this.hood = new Cloth(44, 22, clothMat("hood", 0x453d33, 0));
    g.add(this.cloak.mesh, this.mantle.mesh, this.hood.mesh);
    const red = clothMat("scarf", 0x8c1d14, 0.14);
    for (let i = 0; i < 2; i++) { const s = new Cloth(7, 34, red); this.scarf.push(s); g.add(s.mesh); }

    const std = (c: number, r = 0.85, m = 0) => new THREE.MeshStandardMaterial({ color: c, roughness: r, metalness: m, envMapIntensity: 0.6 });
    const leather = std(0x2a1f17, 0.7), wool = std(0x4b443a), iron = std(0x4a4643, 0.42, 0.9), brass = std(0x8a6a38, 0.38, 1), wood = std(0x3b2a1c, 0.8), skin = std(0x120e0c, 0.9);
    const mesh = (p: Part, k: string, m: THREE.Material) => { const o = new THREE.Mesh(p.slot(k).toBuffer(), m); o.castShadow = o.receiveShadow = true; return o; };
    const grp = (p: Part, m: Record<string, THREE.Material>) => { const o = new THREE.Group(); p.slots.forEach((_, k) => o.add(mesh(p, k, m[k]))); return o; };
    const M = { a: leather, b: wool, c: iron, d: brass, e: wood, f: skin };

    const el = (y: number, rx: number, rz: number, z = 0, n = 14): P3[] => Array.from({ length: n }, (_, i) => { const a = (i / n) * 6.2832; return [Math.sin(a) * rx, y, Math.cos(a) * rz + z] as P3; });
    // 躯干
    const T = new Part("torso");
    T.add("b", Cage.loft([el(0.86, 0.15, 0.115), el(0.98, 0.155, 0.12), el(1.15, 0.165, 0.125), el(1.34, 0.185, 0.12), el(1.44, 0.13, 0.09), el(1.5, 0.06, 0.06)]), { bevel: 0.01, ang: 50 });
    T.add("a", Cage.loft([el(0.955, 0.165, 0.13), el(0.965, 0.172, 0.137), el(1.0, 0.172, 0.137), el(1.01, 0.165, 0.13)]), { bevel: 0.004 });
    T.add("d", Cage.box(0.055, 0.05, 0.02), { p: [0, 0.982, 0.14], bevel: 0.006 });
    T.add("a", Cage.box(0.09, 0.11, 0.055, { tx: 0.9 }).panel(0, 0.012, 0.006), { p: [0.14, 0.93, 0.09], r: [0, 48, 0], bevel: 0.01 });
    T.add("a", Cage.box(0.07, 0.09, 0.05, { tx: 0.9 }), { p: [-0.15, 0.93, 0.07], r: [0, -55, 0], bevel: 0.01 });
    T.add("f", Cage.lathe(Array.from({ length: 11 }, (_, i) => [Math.sin((i / 10) * Math.PI) * 0.092, 1.635 - Math.cos((i / 10) * Math.PI) * 0.125] as P2), 16), { bevel: 0 });
    // 行囊卷
    T.add("b", Cage.lathe([[0, -0.24], [0.06, -0.24], [0.078, -0.22], [0.075, -0.1], [0.07, -0.09], [0.075, -0.08], [0.075, 0.08], [0.07, 0.09], [0.075, 0.1], [0.078, 0.22], [0.06, 0.24], [0, 0.24]], 16), { p: [0, 1.12, -0.29], r: [0, 0, 90], bevel: 0.004 });
    for (const x of [-0.09, 0.09]) T.add("a", Cage.lathe([[0.077, -0.012], [0.083, -0.012], [0.083, 0.012], [0.077, 0.012]], 16), { p: [x, 1.12, -0.29], r: [0, 0, 90], bevel: 0.002 });
    g.add((this.limbs.torso = grp(T, M)));

    // 腿
    for (const s of ["L", "R"]) {
      const A = new Part("th");
      A.add("b", Cage.loft([el(0.02, 0.08, 0.085, 0, 12), el(-0.2, 0.075, 0.08, 0, 12), el(-0.44, 0.055, 0.06, 0, 12)]), { bevel: 0.004, ang: 50 });
      const B = new Part("sh");
      B.add("b", Cage.loft([el(0.02, 0.056, 0.06, 0, 12), el(-0.12, 0.062, 0.068, -0.012, 12), el(-0.2, 0.056, 0.06, -0.01, 12)]), { bevel: 0.004, ang: 50 });
      B.add("a", Cage.loft([el(-0.14, 0.074, 0.08, -0.008, 14), el(-0.16, 0.076, 0.082, -0.008, 14), el(-0.32, 0.058, 0.062, 0, 14), el(-0.42, 0.056, 0.064, 0.004, 14)]), { bevel: 0.006, ang: 50 });
      for (let i = 0; i < 4; i++) B.add("a", Cage.loft([el(-0.19 - i * 0.05, 0.077 - i * 0.005, 0.083 - i * 0.005, -0.004, 14), el(-0.202 - i * 0.05, 0.079 - i * 0.005, 0.085 - i * 0.005, -0.004, 14), el(-0.214 - i * 0.05, 0.076 - i * 0.005, 0.082 - i * 0.005, -0.004, 14)]), { bevel: 0.002 });
      B.add("d", Cage.box(0.025, 0.028, 0.012), { p: [0.066, -0.2, 0.03], r: [0, 60, 0], bevel: 0.003 });
      const C = new Part("ft");
      const fs = (z: number, w: number, y: number): P3[] => [[-w, -0.075, z], [w, -0.075, z], [w * 1.02, -0.045, z], [w * 0.8, y - 0.012, z], [w * 0.3, y, z], [-w * 0.3, y, z], [-w * 0.8, y - 0.012, z], [-w * 1.02, -0.045, z]];
      C.add("a", Cage.loft([fs(-0.075, 0.034, 0.03), fs(-0.045, 0.044, 0.06), fs(0.04, 0.046, 0.055), fs(0.11, 0.05, 0.005), fs(0.17, 0.044, -0.02), fs(0.2, 0.024, -0.04)]), { bevel: 0.008, ang: 45 });
      C.add("c", Cage.box(0.1, 0.014, 0.27, { tx: 1 }), { p: [0, -0.077, 0.06], bevel: 0.004 });
      for (const [k, p] of [["th", A], ["sh", B], ["ft", C]] as [string, Part][]) { const o = grp(p, M); g.add((this.limbs[k + s] = o)); }
    }
    // 右臂（持杖）
    const UA = new Part("ua");
    UA.add("b", Cage.loft([el(0.03, 0.058, 0.06, 0, 12), el(-0.15, 0.052, 0.054, 0, 12), el(-0.29, 0.044, 0.046, 0, 12)]), { bevel: 0.004, ang: 50 });
    const FA = new Part("fa");
    FA.add("b", Cage.loft([el(0.02, 0.05, 0.052, 0, 12), el(-0.1, 0.058, 0.06, 0, 12), el(-0.17, 0.062, 0.064, 0, 12)]), { bevel: 0.004, ang: 50 });
    FA.add("a", Cage.loft([el(-0.1, 0.044, 0.046, 0, 12), el(-0.22, 0.037, 0.038, 0, 12), el(-0.27, 0.036, 0.037, 0, 12)]), { bevel: 0.004, ang: 50 });
    FA.add("a", Cage.box(0.07, 0.085, 0.075, { tx: 0.9 }), { p: [0, -0.31, 0.005], bevel: 0.018 });
    for (let i = 0; i < 4; i++) FA.add("a", Cage.tube([[0.034, -0.35, 0.03 - i * 0.021], [0.05, -0.375, 0.03 - i * 0.021], [0.03, -0.4, 0.03 - i * 0.021], [-0.005, -0.392, 0.03 - i * 0.021], [-0.02, -0.365, 0.03 - i * 0.021]], 0.0105, 7, 8).at([-0.012, 0.012, 0]), { bevel: 0, ang: 60 });
    g.add((this.limbs.ua = grp(UA, M)), (this.limbs.fa = grp(FA, M)));

    // 长杖
    const S = new Part("staff");
    const sp: P3[] = Array.from({ length: 12 }, (_, i) => { const t = i / 11; return [noise2(t * 5, 1) * 0.012, t * 2.05, noise2(t * 5, 7) * 0.012] as P3; });
    S.add("e", Cage.sweep(circle(9, 0.017), pathFrames([...sp, [0, 2.2, 0.05], [0, 2.3, 0.17], [0, 2.27, 0.31], [0, 2.17, 0.35]], 60, [1, 0, 0], false, (t) => 1 - Math.max(0, t - 0.75) * 1.5)), { bevel: 0, ang: 60 });
    S.add("c", Cage.lathe([[0.021, 0], [0.026, 0.02], [0.024, 0.09], [0.019, 0.1]], 10), { bevel: 0.002 });
    for (const y of [1.0, 1.06, 1.12, 1.18, 1.24]) S.add("a", Cage.lathe([[0.018, 0], [0.0225, 0.006], [0.0225, 0.045], [0.018, 0.052]], 10), { p: [0, y, 0], bevel: 0.002 });
    S.add("d", Cage.lathe([[0.02, 0], [0.03, 0.01], [0.03, 0.03], [0.02, 0.04]], 12), { p: [0, 1.98, 0], bevel: 0.003 });
    this.staff.add(grp(S, M));
    g.add(this.staff);

    // 提灯
    const L = new Part("lantern");
    L.add("c", Cage.sweep(circle(6, 0.006), arcFrames(0.032, 0, 360, 16, true), true), { p: [0, -0.02, 0], bevel: 0, ang: 60 });
    for (let i = 0; i < 4; i++) L.add("c", Cage.sweep(circle(5, 0.0032), arcFrames(0.013, 0, 360, 10, true), true), { p: [0, -0.058 - i * 0.021, 0], r: [0, i % 2 ? 90 : 0, 0], bevel: 0, ang: 60 });
    const Y = -0.15;
    L.add("d", Cage.lathe([[0, 0.0], [0.014, -0.004], [0.02, -0.024], [0.05, -0.044], [0.078, -0.062], [0.084, -0.072], [0.076, -0.08], [0, -0.08]], 6), { p: [0, Y, 0], bevel: 0.003 });
    L.add("d", Cage.lathe([[0, 0], [0.074, 0], [0.084, 0.008], [0.084, 0.02], [0.066, 0.03], [0, 0.03]], 6), { p: [0, Y - 0.29, 0], bevel: 0.003 });
    for (let i = 0; i < 6; i++) { const a = (i / 6) * 6.2832; L.add("c", Cage.box(0.008, 0.19, 0.008), { p: [Math.cos(a) * 0.07, Y - 0.17, Math.sin(a) * 0.07], bevel: 0.002 }); L.add("c", Cage.box(0.07, 0.006, 0.006), { p: [Math.cos(a + 0.5236) * 0.0606, Y - 0.17, Math.sin(a + 0.5236) * 0.0606], r: [0, 90 - ((a + 0.5236) * 180) / Math.PI, 0], bevel: 0.0015 }); }
    L.add("d", Cage.lathe([[0, 0], [0.03, 0], [0.036, 0.014], [0.02, 0.026], [0, 0.026]], 12), { p: [0, Y - 0.262, 0], bevel: 0.002 });
    this.lantern.add(grp(L, M));
    const door = new Part("door");
    door.add("c", Cage.frame(rect(0.064, 0.17), 0.006, -0.003, 0.003), { bevel: 0.0015 });
    this.door = new THREE.Mesh(door.slot("c").toBuffer(), iron);
    this.door.position.set(-0.032, Y - 0.17, 0.0606);
    this.lantern.add(this.door);
    g.add(this.lantern);
  }

  update(s: WandererState) {
    const { t, wind } = s;
    this.group.position.set(...s.pos);
    this.group.rotation.set(0, s.yaw, 0);
    const ph = (s.dist / STRIDE) * Math.PI * 2, w = s.walk;
    const bob = w * (0.018 * Math.cos(ph * 2) - 0.02), sway = w * 0.014 * Math.sin(ph), lean = 0.05 + wind * 0.07;

    // 腿部：双骨 IK
    const hipY = 0.9 + bob;
    for (const k of ["L", "R"] as const) {
      const sx = k === "L" ? 1 : -1, a = ph + (k === "L" ? 0 : Math.PI);
      const c = ((a / (Math.PI * 2)) % 1 + 1) % 1;
      let fz: number, fy = 0, pitch = 0;
      if (c < 0.60) {
        // While loaded, move the ankle opposite the root at exactly walking speed.
        fz = STRIDE * (.30-c);
        pitch = -.22*(1-smooth(0,.105,c))+.48*smooth(.46,.60,c);
      } else {
        const q = (c-.60)/.40;
        fz = STRIDE*.30*(2*smooth(0,1,q)-1);
        fy = .102 * Math.sin(q*Math.PI);
        pitch = lerp(.48,-.22,smooth(.06,.85,q));
      }
      fz=lerp(k==="L"?.1:-.07,fz,w);
      pitch *= w;
      fy=fy*w+.084*(Math.cos(pitch)-1)+Math.max(-.075*Math.sin(pitch),.195*Math.sin(pitch));
      const H = new THREE.Vector3(sx * 0.085 + sway, hipY, 0), F = new THREE.Vector3(sx * 0.1, 0.085 + fy, fz);
      const d = Math.min(0.858, H.distanceTo(F)), l1 = 0.44, l2 = 0.42;
      const ca = clamp((l1 * l1 + d * d - l2 * l2) / (2 * l1 * d), -1, 1);
      const dir = F.clone().sub(H).normalize(), pole = new THREE.Vector3(sx * 0.12, 0, 1); pole.addScaledVector(dir, -pole.dot(dir)).normalize();
      const K = H.clone().addScaledVector(dir, ca * l1).addScaledVector(pole, Math.sqrt(1 - ca * ca) * l1);
      const orient = (o: THREE.Object3D, p: THREE.Vector3, q: THREE.Vector3) => { const y = p.clone().sub(q).normalize(), z = pole.clone().addScaledVector(y, -pole.dot(y)).normalize(); o.matrixAutoUpdate = true; o.position.copy(p); o.quaternion.setFromRotationMatrix(new THREE.Matrix4().makeBasis(y.clone().cross(z), y, z)); };
      orient(this.limbs["th" + k], H, K);
      orient(this.limbs["sh" + k], K, F);
      const ft = this.limbs["ft" + k];
      ft.position.copy(F);
      ft.rotation.set(pitch, sx * 0.12, 0);
      this.foot[k].copy(F);
    }
    const torso = this.limbs.torso;
    torso.position.set(sway, bob, 0);
    torso.rotation.set(lean, w * 0.05 * Math.sin(ph), -sway * 1.4);
    const bend = (p: P3): P3 => { const y = p[1] - 0.9; return [p[0] + sway, 0.9 + bob + y * Math.cos(lean) - p[2] * Math.sin(lean), p[2] * Math.cos(lean) + y * Math.sin(lean)]; };

    // 斗篷
    const wv = (a: number, b: number) => Math.sin(t * a + b);
    const lag = Array.from({length:17}, (_,j)=>travel(t-j*.018).wind);
    const atHem = (v:number) => {const n=clamp(v)*16, j=Math.min(15, Math.floor(n));return lerp(lag[j],lag[j+1],n-j);};
    this.cloak.update((u, v) => {
      const f = lerp(0.5, Math.PI * 2 - 0.5, u);
      const open = lerp(0.62, 0.05, v);
      const a = lerp(f, Math.PI + (f - Math.PI) * (1 + (0.42 - open) * 0.22), v);
      const y0 = 1.44 - 0.03 * Math.cos(a), y1 = 0.2 + 0.07 * Math.cos(a) + 0.035 * noise2(a * 2.3, 3.1);
      const y = lerp(y0, y1, Math.pow(v, 0.94));
      const sh = smooth(0, 0.17, v);
      let r = lerp(0.075, 0.215, sh) + 0.225 * Math.pow(v, 1.35);
      const fold = 0.62 * Math.sin(a * 9 + 1.3) + 0.4 * Math.sin(a * 15.0 + 0.4) + 0.5 * noise2(a * 2.4 + 5, v * 1.6);
      r += fold * (0.006 + 0.036 * Math.pow(v, 1.25));
      const leg = w * 0.085 * v * v * (Math.sin(ph) * Math.cos(a) * (Math.sin(a) > 0 ? 1 : -1) * 0.8 + 0.25);
      let x = Math.sin(a) * r * 1.06, z = Math.cos(a) * r * 0.88 - 0.012 - 0.05 * v + leg;
      if (Math.cos(a) < -0.2) { const pk = Math.exp(-((y - 1.12) ** 2) / 0.02) * smooth(-0.2, -0.8, Math.cos(a)) * smooth(0.36, 0.2, Math.abs(x)); z -= pk * 0.115; }
      const k = v * v;
      const g = atHem(v);
      z -= k * (0.10 * w + 0.72 * g) + k * g * 0.13 * wv(7.3, v * 7 + a * 1.7) + k * (0.012 + 0.02 * w) * wv(2.1, v * 4 + a * 2);
      x += k * g * 0.11 * wv(5.9, v * 6 + a * 3) + k * 0.012 * wv(1.4, a * 2 + v * 3);
      const yy = y + k * g * (0.34 * Math.max(0, -Math.cos(a)) + 0.07 * wv(8.1, v * 8 + a * 2)) * (1 - v * 0.2);
      return bend([x, yy, z]);
    });
    this.mantle.update((u, v) => {
      const a = lerp(0.12, Math.PI * 2 - 0.12, u);
      const y = lerp(1.52, 1.17 - 0.07 * Math.abs(Math.cos(a)) + 0.02 * noise2(a * 3, 9), v);
      let r = lerp(0.085, 0.245, Math.pow(smooth(-0.1, 1, v), 0.62)) + 0.03 * v;
      r += v * (0.016 * Math.sin(a * 8 + 2) + 0.018 * noise2(a * 2.8, 2.2 + v));
      const k = v * v * wind;
      return bend([Math.sin(a) * r * 1.12 + k * 0.03 * wv(8, a * 3), y + k * (0.05 * wv(9, a * 2) + 0.09 * Math.max(0, -Math.cos(a))), Math.cos(a) * r * 0.84 - 0.012 - k * 0.12]);
    });
    const lk = s.look;
    this.hood.update((u, v) => {
      const a = u * Math.PI * 2;
      const q = 1 - Math.pow(v, 2.3);
      let R = 0.132 * Math.sqrt(Math.max(0, q)) * (1 + 0.16 * Math.sin(v * Math.PI));
      if (v < 0.12) R *= 1 + 0.07 * Math.sin((v / 0.12) * Math.PI);
      const sy = Math.cos(a), sx = Math.sin(a);
      const f = 1 + 0.045 * Math.sin(a * 5 + v * 4) * v + 0.05 * noise2(a * 1.6, v * 3 + 4);
      let x = sx * R * 0.93 * f, y = 1.632 + sy * R * (sy > 0 ? 1.2 : 1.12) * f + 0.035 * v, z = lerp(0.125, -0.235, v) + (sy > 0 ? 0.035 * sy * (1 - v) : -0.055 * -sy * (1 - v));
      y -= smooth(0.55, 1, v) * 0.06;
      const dy = y - 1.52, th = -lk * 0.42 + 0.12;
      const y2 = 1.52 + dy * Math.cos(th) - z * Math.sin(th), z2 = z * Math.cos(th) + dy * Math.sin(th);
      y = y2; z = z2; x += 0;
      return bend([x, y, z]);
    });
    this.scarf.forEach((c, i) => c.update((u, v) => {
      const L = i ? 0.95 : 1.25, tt = v * L, g = 0.2 + atHem(v) * 0.9 + w * 0.1;
      const ang = lerp(1.42, 0.22, clamp(g * 1.05));
      const s0 = Math.sin(t * 2.6 + g * 2.8 - v * 5.5 + i * 1.8) * (0.03 + 0.10 * g) * v, s1 = Math.sin(t * 1.9 + g * 2.2 - v * 4 + i) * (0.03 + 0.09 * g) * v;
      const wd = lerp(0.05, 0.085, v) * (1 + 0.15 * Math.sin(v * 9 + t * 2));
      const tw = 0.6 * Math.sin(t * 1.7 + v * 5 + i * 2) * g;
      const cx = (i ? -0.055 : 0.05) + s1, cy = 1.47 - Math.sin(ang) * tt + s0, cz = -0.115 - Math.cos(ang) * tt - Math.sin(ang) * tt * 0.2;
      const q = (u - 0.5) * 2 * wd;
      return bend([cx + q * Math.cos(tw), cy + q * Math.sin(tw) + 0.012 * Math.sin(u * 9 + v * 11), cz]);
    }));

    // 持杖
    const rz = s.raise, tap = w * 0.055 * Math.max(0, Math.sin(ph + 0.9));
    const st = this.staff;
    st.position.set(-0.235 + sway + rz * 0.1, 0.02 + bob * 0.5 + tap + rz * 0.42, 0.3 + w * 0.07 * Math.sin(ph) + rz * 0.12);
    st.rotation.set(0.05 + w * 0.05 * Math.sin(ph + 0.5) + rz * 0.13, 0, -0.03);
    st.updateMatrix();
    const grip = new THREE.Vector3(0, 1.12 - rz * 0.08, 0).applyMatrix4(st.matrix);
    const sho = new THREE.Vector3(...bend([-0.185, 1.38, 0.0]));
    const d0 = grip.clone().sub(sho), d = Math.min(0.655, d0.length()), dir = d0.normalize(), l1 = 0.29, l2 = 0.37;
    const ca = clamp((l1 * l1 + d * d - l2 * l2) / (2 * l1 * d), -1, 1);
    const pole = new THREE.Vector3(-0.7, -1, -0.5); pole.addScaledVector(dir, -pole.dot(dir)).normalize();
    const elb = sho.clone().addScaledVector(dir, ca * l1).addScaledVector(pole, Math.sqrt(1 - ca * ca) * l1);
    const orient = (o: THREE.Object3D, p: THREE.Vector3, q: THREE.Vector3, zh: THREE.Vector3) => { const y = p.clone().sub(q).normalize(), z = zh.clone().addScaledVector(y, -zh.dot(y)).normalize(); o.position.copy(p); o.quaternion.setFromRotationMatrix(new THREE.Matrix4().makeBasis(y.clone().cross(z), y, z)); };
    orient(this.limbs.ua, sho, elb, pole.clone().negate());
    orient(this.limbs.fa, elb, grip, new THREE.Vector3(0, 1, 0));

    // 灯
    const hook = new THREE.Vector3(0, 2.165, 0.35).applyMatrix4(st.matrix);
    this.lantern.position.copy(hook);
    this.lantern.rotation.set(w * 0.13 * Math.sin(ph + 1.2) + 0.03 * wv(1.3, 0) + wind * 0.3, 0.4, w * 0.09 * Math.sin(ph * 0.5) + 0.025 * wv(1.1, 1));
    const sw = Math.max(0,t-106.24);
    this.lantern.rotation.z += .095*Math.sin(sw*7.8)*Math.exp(-sw*2.6);
    this.door.rotation.y = -smooth(0.35, 0.8, rz) * 1.9;
    this.group.updateMatrixWorld(true);
    this.lanternPos.set(0, -0.31, 0).applyMatrix4(this.lantern.matrixWorld);
  }
}
