/** 导演系统：时间轴、分镜、镜头语言、角色调度、平面反射与逐帧渲染 */
import * as THREE from "three";
import { P3, add, clamp, lerp, mix3, mul, norm, rng, smooth, sub } from "./kit";
import { MAX_RIP, U, initFloor, initNoise, initStone, initTextures, makeEnv, stoneMaterial } from "./materials";
import { AWAKE, SWORD_TIP, DRAW, HERO, KNEEL, Mech, Pose, RISE, STAND, TOWER, blend } from "./mech";
import { Sanctum } from "./sanctum";
import { SUN_DIR, SkyWorld } from "./skyworld";
import { Wanderer, WandererState } from "./wanderer";
import { Dawn, Splashes } from "./dawn";
import { travel, footfalls } from "./travel";
import { Debris, Dust, Embers, Energy, Puff, Puffs, Seed, shake } from "./fx";
import { LOOK, Look, Post } from "./post";
import { DURATION, SHOTS, T, shotAt } from "./timeline";

export { DURATION, SHOTS, T };

const ease = (a: number, b: number, t: number) => smooth(a, b, t);
const eo = (a: number, b: number, t: number) => { const x = clamp((t - a) / (b - a)); return 1 - Math.pow(1 - x, 3); };
const ei = (a: number, b: number, t: number) => { const x = clamp((t - a) / (b - a)); return x * x * x; };
const pulse = (t: number, c: number, up: number, dn: number) => (t < c ? Math.exp(-(((t - c) / up) ** 2)) : Math.exp(-(t - c) / dn));
const curve = (pts: P3[]) => { const c = new THREE.CatmullRomCurve3(pts.map((p) => new THREE.Vector3(...p)), false, "centripetal"); return (u: number): P3 => { const v = c.getPoint(clamp(u)); return [v.x, v.y, v.z]; }; };

interface Cam { p: P3; t: P3; fov: number; roll?: number; focus?: number; ap?: number; sh?: number; shf?: number }

export interface Quality { scale: number; samples: number; steps: number; cloudSteps: number; reflect: number; dust: number; embers: number }
export const QUALITY: Record<string, Quality> = {
  high: { scale: 1, samples: 4, steps: 34, cloudSteps: 84, reflect: 0.6, dust: 5200, embers: 9000 },
  medium: { scale: 0.8, samples: 2, steps: 22, cloudSteps: 64, reflect: 0.5, dust: 3200, embers: 6000 },
  low: { scale: 0.6, samples: 2, steps: 16, cloudSteps: 44, reflect: 0.35, dust: 1600, embers: 3000 },
};

export interface ViewerState { on: boolean; clay: boolean; wire: boolean; pose: "kneel" | "tower" | "hero" | "stand"; yaw: number; pitch: number; dist: number; ty: number }

export class Director {
  r: THREE.WebGLRenderer;
  scene = new THREE.Scene();
  cam = new THREE.PerspectiveCamera(35, 2.39, 0.12, 2600);
  mech!: Mech;
  sanctum!: Sanctum;
  sky!: SkyWorld;
  wan!: Wanderer;
  post!: Post;
  dust!: Dust;
  embers!: Embers;
  seed!: Seed;
  debris!: Debris;
  puffs!: Puffs;
  energy!: Energy;
  look: Look = { ...LOOK };
  viewer: ViewerState = { on: false, clay: false, wire: false, pose: "tower", yaw: 0.5, pitch: 0.12, dist: 46, ty: 15.5 };
  scale = 1;
  private lights = new THREE.Group();
  private pl: THREE.PointLight[] = [];
  private envA!: THREE.Texture;
  private envB!: THREE.Texture;
  private envC!: THREE.Texture;
  private refl!: THREE.WebGLRenderTarget;
  private vcam = new THREE.PerspectiveCamera();
  private W = 1280;
  private H = 536;
  private ember!: (u: number) => P3;
  private mode: "sanctum" | "sky" = "sanctum";
  private studio = new THREE.Group();
  private dawn!: Dawn;
  private splashes!: Splashes;
  private steps: { t: number; p: P3 }[] = [];

  constructor(public canvas: HTMLCanvasElement, public q: Quality) {
    this.r = new THREE.WebGLRenderer({ canvas, antialias: false, powerPreference: "high-performance", stencil: false, depth: false });
    this.r.toneMapping = THREE.NoToneMapping;
    this.r.outputColorSpace = THREE.LinearSRGBColorSpace;
    this.r.shadowMap.enabled = true;
    this.r.shadowMap.autoUpdate = false;
    this.r.info.autoReset = false;
    this.cam.layers.enable(1);
    this.scale = q.scale;
  }

  /** 分步构建，供加载进度条使用 */
  async build(progress: (p: number, label: string) => void) {
    const jobs: [string, () => void][] = [
      ["蚀刻装甲分缝", initTextures],
      ["开采石材", initStone],
      ["铺设圣堂地砖", initFloor],
      ["凝结雾气与云层", initNoise],
      ["锻造机神骨架与装甲", () => { this.mech = new Mech(); this.scene.add(this.mech.group); }],
    ];
    const S = new Sanctum();
    this.sanctum = S;
    if(this.q.scale<1) {
      const shadowSize=this.q.scale>=.8?1536:1024;
      S.sun.shadow.mapSize.set(shadowSize,shadowSize*2);
      S.sky.shadow.mapSize.set(1024,1024);
    }
    const names = ["立起束柱", "砌筑尖拱廊", "雕琢玫瑰花窗", "搭设拱肋", "覆盖穹顶", "安放祭坛与殉葬巨剑", "生长藤蔓与白花", "摆放熄灭的烛火", "悬挂残破旌旗", "注入积水与天光"];
    S.steps.forEach((f, i) => jobs.push([names[i] ?? "布景", f]));
    jobs.push(["为旅人缝制斗篷", () => { this.wan = new Wanderer(); this.scene.add(this.wan.group); }]);
    jobs.push(["升起黑日", () => { this.sky = new SkyWorld(); this.scene.add(this.sky.group); this.sky.group.visible = false; }]);
    jobs.push(["采集余烬", () => this.setupFx()]);
    jobs.push(["校准光线", () => this.setupLight()]);
    jobs.push(["编译着色器", () => this.warm()]);
    for (let i = 0; i < jobs.length; i++) {
      progress(i / jobs.length, jobs[i][0]);
      await new Promise((r) => setTimeout(r, 16));
      jobs[i][1]();
    }
    progress(1, "就绪");
  }

  /** 供配乐使用的事件时间 */
  get events() {
    return { steps: this.steps.map((s) => s.t), hits: this.debris.list.filter((d) => d.s > 0.9).map((d) => ({ t: d.hit, s: d.s, x: d.p[0] })) };
  }

  get stats() {
    return { tris: Math.round(this.mech.tris + this.sanctum.tris + this.sky.tris), mech: this.mech.tris, verts: this.mech.verts, parts: this.mech.partCount };
  }

  private setupFx() {
    const m = this.mech, S = this.scene;
    S.add(this.sanctum.group);
    m.group.position.y = 0.9;
    m.apply(KNEEL);
    this.dust = new Dust(this.q.dust);
    this.embers = new Embers(m, this.q.embers);
    this.seed = new Seed();
    this.debris = new Debris(stoneMaterial("debris", { color: 0x92938f, moss: 0.4 }), T.rise + 1.2);
    this.energy = new Energy();
    const L: Puff[] = [], R = rng(7);
    // 坠石扬尘
    for (const d of this.debris.list) if (d.s > 0.5) for (let i = 0; i < 4; i++) { const a = R() * 6.28; L.push({ p: [d.p[0] + d.v[0] * (d.hit - d.t), d.y1 + 0.4, d.p[2] + d.v[2] * (d.hit - d.t)], t: d.hit + R() * 0.1, v: [Math.cos(a) * 3.2, 1.6 + R() * 2, Math.sin(a) * 3.2], life: lerp(2.2, 4.2, R()), s0: 0.4, s1: lerp(2.5, 5.5, R()), a: 0.5, k: 0 }); }
    // 关节泄压蒸汽
    const vent = (p: P3, v: P3, t: number, n: number, s = 1, k = 0) => { for (let i = 0; i < n; i++) L.push({ p: add(p, [(R() - 0.5) * 0.3, (R() - 0.5) * 0.3, (R() - 0.5) * 0.3]), t: t + i * 0.07 + R() * 0.05, v: add(mul(v, lerp(0.7, 1.3, R())), [(R() - 0.5) * 1.4, (R() - 0.5) * 1.4, (R() - 0.5) * 1.4]), life: lerp(1.2, 2.6, R()), s0: 0.15 * s, s1: lerp(1.4, 2.8, R()) * s, a: 0.55, k }); };
    vent([3.1, 13.2, 3.2], [7, -2, 5], T.ignite + 1.0, 14);
    vent([-3.1, 13.2, 3.2], [-7, -2, 5], T.ignite + 1.15, 14);
    vent([1.6, 15.8, 3.0], [5, 1, 6], T.eye - 0.5, 10, 0.7);
    vent([-1.6, 15.8, 3.0], [-5, 1, 6], T.eye - 0.4, 10, 0.7);
    for (const s of [-1, 1]) { vent([s * 2.6, 8.4, 4.6], [s * 6, 0, 4], T.rise + 0.5, 12); vent([s * 2.6, 10.6, 3.6], [s * 6, 2, 3], T.rise + 3.0, 12); vent([s * 2.8, 3, 1], [s * 6, -1, 4], T.stomp + 0.15, 12, 1.3); }
    // 踏地冲击环
    for (const [tt, n, sp] of [[T.stomp, 46, 13], [T.launch + 0.35, 64, 22]] as P3[]) for (let i = 0; i < n; i++) { const a = (i / n) * 6.28 + R() * 0.1; L.push({ p: tt===T.stomp ? [-2.6+Math.cos(a)*1.28, 1.02, -.9+Math.sin(a)*1.84] : [Math.cos(a)*3.5, 1.2, 1+Math.sin(a)*3.5], t: tt + R() * 0.12, v: [Math.cos(a) * sp, 1.0 + R() * 2.4, Math.sin(a) * sp], life: lerp(2.0, 3.6, R()), s0: 0.9, s1: lerp(3.5, 7, R()), a: 0.55, k: tt > 80 ? 0.35 : 0 }); }
    // 拔剑碎尘
    for (let i = 0; i < 36; i++) { const a = R() * 6.28; L.push({ p: [Math.cos(a) * 0.9, 1.1, 7.6 + Math.sin(a) * 0.6], t: i < 25 ? T.draw - .07 + R() * .29 : T.sword + R() * 1.6, v: [Math.cos(a) * 4, 2.5 + R() * 3, Math.sin(a) * 4], life: lerp(1.6, 3, R()), s0: 0.3, s1: lerp(1.4, 3, R()), a: 0.5, k: 0.3 }); }
    this.puffs = new Puffs(L);
    S.add(this.dust.pts, this.embers.pts, this.seed.group, this.debris.mesh, this.puffs.mesh, this.energy.group);
    // 火种路径
    const w = this.wanderer(40.6);
    this.wan.update(w);
    const l = this.wan.lanternPos;
    this.ember = curve([[l.x, l.y, l.z], [l.x - 0.12, l.y + 0.35, l.z - 0.35], [0.9, 3.7, 13.6], [1.9, 5.6, 11.2], [0.9, 8.0, 9.5], [-1.5, 9.4, 8.6], [-1.7, 10.4, 6.6], [-0.5, 11.6, 5.0], [0, 12.6, 3.6], [0, 12.95, 2.55]]);
    // 脚步涟漪
    this.steps = footfalls();
    this.dawn = new Dawn(this.wan.lantern);
    this.splashes = new Splashes(this.steps);
    S.add(this.dawn.group, this.splashes.mesh);
  }

  private setupLight() {
    const s = this.sanctum;
    this.lights.add(s.sun, s.sun.target, s.sky, s.sky.target, s.hemi);
    for (let i = 0; i < 3; i++) { const p = new THREE.PointLight(0xff7a2a, 0, 0, 2); this.pl.push(p); this.lights.add(p); }
    this.scene.add(this.lights);
    this.envA = makeEnv(this.r, "sanctum");
    this.envB = makeEnv(this.r, "sky");
    this.envC = makeEnv(this.r, "studio");
    this.post = new Post(this.r, this.q);
    const fl = new THREE.Mesh(new THREE.CylinderGeometry(20, 21, 0.6, 96), new THREE.MeshStandardMaterial({ color: 0x15171a, roughness: 0.42, metalness: 0.4 }));
    fl.position.y = -0.3;
    fl.receiveShadow = true;
    this.studio.add(fl);
    this.studio.visible = false;
    this.scene.add(this.studio);
  }

  private warm() {
    this.resize(this.W, this.H);
    for (const t of [4, 21, 32, 60, 66, 71, 92, 106.5, 108]) this.render(t);
  }

  resize(w: number, h: number) {
    this.W = w;
    this.H = h;
    this.r.setPixelRatio(1);
    const pw = Math.round(w * this.scale), ph = Math.round(h * this.scale);
    this.r.setSize(pw, ph, false);
    this.post?.setSize(pw, ph);
    const rw = Math.max(32, Math.round(pw * this.q.reflect)), rh = Math.max(16, Math.round(ph * this.q.reflect));
    if (!this.refl || this.refl.width !== rw) {
      this.refl?.depthTexture?.dispose();
      this.refl?.dispose();
      this.refl = new THREE.WebGLRenderTarget(rw, rh, { type: THREE.HalfFloatType, depthTexture: new THREE.DepthTexture(rw, rh, THREE.UnsignedIntType), minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter });
      U.uRefl.value = this.refl.texture;
      U.uReflD.value = this.refl.depthTexture;
    }
    this.cam.aspect = w / h;
    this.cam.updateProjectionMatrix();
  }

  /* ---------------- 旅人调度 ---------------- */
  wanderer(t: number): WandererState { return travel(t); }

  /* ---------------- 机神姿态 ---------------- */
  private pose(t: number): Pose {
    let p = KNEEL;
    if (t > 56.8) p = blend(KNEEL, AWAKE, ease(57.3, 60.8, t));
    if (t>57.6 && t<61.2) {
      const meet = ease(58.1,59.27,t)*(1-ease(59.91,61.18,t));
      p = {...p, hed: add(p.hed,[12*meet,-3.4*meet,-1.3*meet]), nek:add(p.nek,[3*meet,0,0])};
    }
    if (t > T.halo) p = { ...p, halo: [ease(T.halo, T.halo + 1.7, t), (t - T.halo) * 26, 1 - ease(T.halo - 0.6, T.halo + 1.2, t)], wing: lerp(0, 0.3, ease(T.halo + 1.4, 65.2, t)) };
    else if (t > 56) p = { ...p, halo: [0, 0, 1], wing: 0 };
    if (t > T.rise) {
      const a = ease(T.rise, T.rise + 4.6, t), b = ease(T.rise + 3.6, T.rise + 8.6, t);
      p = blend(p, RISE, a);
      p = blend(p, TOWER, b);
      // 后腿收步踏地
      const st = ease(T.stomp - 1.1, T.stomp, t);
      const lift = Math.sin(clamp((t - T.stomp + 1.1) / 1.1) * Math.PI) * 1.6;
      p = { ...p, fR: [lerp(RISE.fR[0], TOWER.fR[0], st), lift, lerp(RISE.fR[2], TOWER.fR[2], st)] };
      if (t < T.rise + 3) p = { ...p, fR: mix3(KNEEL.fR, RISE.fR, ease(T.rise + 0.6, T.rise + 2.8, t)) };
      const imp = ease(T.stomp,T.stomp+.17,t)*(1-ease(T.stomp+.17,T.stomp+.83,t));
      const trail = ease(T.stomp+.06,T.stomp+.30,t)*(1-ease(T.stomp+.32,T.stomp+1.07,t));
      p = { ...p, pel:add(p.pel,[-.32*imp,-.6*imp,.09*imp]), che:add(p.che,[3.3*trail,0,-1.4*trail]),
        fRR:mix3(p.fRR,TOWER.fRR,st), sw:[0,lerp(KNEEL.sw[1],11.2,ease(T.rise+2,T.rise+8,t)),KNEEL.sw[2]] };
      p = { ...p, halo: [1, (t - T.halo) * 26, 0], wing: lerp(0.3, 0.78, ease(T.rise, T.rise + 8, t)) };
    }
    if (t > T.sword) {
      // The point stays embedded below the altar until the pull clears it at 79.00.
      const k = clamp((t-T.sword)/(T.draw-T.sword));
      const effort = k*k*(1.88-.88*k);
      const up = 11.2+(-SWORD_TIP-11.2)*effort + .8*(1-Math.exp(-Math.max(0,t-T.draw)*2.18));
      const hy = clamp((up-13.2)/4.4);
      const brace = Math.sin(k*Math.PI);
      p = { ...p, sw:[0,up,7.6], pelR:[4*brace,0,0], hL:[1,lerp(3.95,3.1,hy),-28], hR:[1,lerp(2.35,1.5,hy),208],
        che:[lerp(-3,-8,effort)+2*brace,0,0], hed:[lerp(4,-4,k),0,0], pel:[0,15.35-.45*brace,.6], wing:.78 };
      const d = ease(T.draw, T.draw + 1.6, t);
      p = blend(p, { ...DRAW, halo: p.halo, wing: 1 }, d);
    }
    if (t > T.draw + 1.6) {
      // 屈膝蓄力 → 腾空
      const c = ease(82.6, 84.1, t) * (1 - ease(T.launch, T.launch + 0.25, t));
      const lk = ease(81.8, 83.4, t);
      p = { ...p, pel: [0, 15.35 - 2.6 * c, 0.6], pelR: [10 * c, -14, 0], nek: [-8 * lk, 4 * lk, 0], hed: [-2 - 20 * lk, 14 - 4 * lk, 0] };
      const f = ease(T.launch, T.launch + 0.9, t);
      if (f > 0) p = blend(p, { ...HERO, sw: p.sw, swR: p.swR, hR: p.hR, halo: p.halo }, f);
    }
    if (t > T.white + 0.4) {
      const r = ease(T.raise, T.raise + 2.4, t);
      const side: Pose = { ...HERO, sw: [-8.8, 13.2, 3.0], swR: [38, -24, -14], pelR: [10, 0, 0], che: [2, 6, 0], hed: [-10, 0, 0], hLp: [8.2, 12.8, -0.6], hLr: [8, 0, 22] };
      p = blend(side, HERO, r);
      const hold = 1-ease(97.25,99.65,t);
      const breeze = Math.sin(t*1.77);
      const delay = (r-ease(T.raise+.25,T.raise+2.56,t));
      p = { ...p, halo:[1,t*16,0],
        wing:p.wing-.048*hold*(1+breeze)-.12*delay,
        swR:add(p.swR,[1.35*breeze*hold-30*delay, -12*delay, .75*hold*Math.sin(t)]),
        hLp:add(p.hLp,[.28*hold*breeze,.3*hold*Math.cos(t*1.7),0]),
        fR:add(p.fR,[0,.29*hold*breeze,.25*hold*Math.sin(t*1.3)]),
        hed:add(p.hed,[-4*ease(96.35,97.5,t),2.5*hold,0]) };
    }
    return p;
  }

  private wave(t: number) {
    const q = t - T.ignite;
    return q < 0 ? 0 : 7.5 * q + 2.4 * Math.max(0, q - 2.8) ** 2;
  }

  /* ---------------- 分镜 ---------------- */
  private shot(i: number, t: number): Cam {
    const a = SHOTS[i].t, b = SHOTS[i + 1]?.t ?? DURATION, u = clamp((t - a) / (b - a)), s = u * u * (3 - 2 * u);
    const w = this.wanderer(t).pos;
    const L = (p: P3, q: P3, k = s) => mix3(p, q, k);
    switch (i) {
      case 0:
      case 1: { const k = clamp((t - 2) / 9.8); return { p: L([-3.4, 1.05, 103], [-0.9, 2.3, 80], k), t: L([0.6, 11.0, 0], [0.2, 13.0, 0], k), fov: 26, focus: 60, ap: 0.12, sh: 0.05 }; }
      case 2: return { p: L([0.3, 0.75, w[2] + 6.4], [-0.1, 1.05, w[2] + 5.4]), t: L([-0.9, 8.6, 0], [-0.6, 9.2, 0]), fov: 33, focus: 9, ap: 0.32, sh: 0.05 };
      case 3: return { p: [w[0] - 0.95 + 0.4 * s, 0.17, w[2] + 1.55], t: [w[0] + 0.3, 0.42, w[2] - 0.9], fov: 42, focus: 1.75, ap: 0.9, sh: 0.012 };
      case 4: {
        if(t<24.52) return { p:L([6.6,10.4,15.2],[5.3,11.1,14.7]),t:L([.2,11.6,7.4],[0,11.2,7.3]),fov:31,focus:8.3,ap:.68,sh:.03 };
        const k=t-25.8;
        return {p:[2.45-.15*k,4.2-.69*k,10.8-.06*k],t:[-.18,5.72-.76*k,7.8],fov:33,focus:4.04-.17*k,ap:.53,roll:-10+.65*k,sh:.012};
      }
      case 5: return { p: L([-4.6, 12.6, 10.4], [-3.0, 13.5, 10.8]), t: L([0.3, 15.8, 2.8], [0.2, 16.1, 3.2]), fov: 30, focus: 8.4, ap: 0.62, sh: 0.04 };
      case 6: return { p: L([-9.6, 23.4, 3.2], [-8.4, 22.4, 4.0]), t: L([1.2, 0.5, 17.5], [0.6, 0.5, 17.5]), fov: 40, focus: 28, ap: 0.14, sh: 0.05 };
      case 7: {
        const l=this.wan.lanternPos, e=this.emberPos(t), k=ease(40.6,43.4,t);
        const follow=ease(42.58,43.46,t);
        return {p:[l.x+lerp(1.39,1.74,s),lerp(1.58,1.79,s),l.z+lerp(1.41,1.63,s)],
          t:[l.x-.12+follow*.55,lerp(l.y+.08,e[1]+.05,k*.85)-.105,l.z-.06-follow*.52],
          fov:lerp(34,40,s),focus:lerp(2,2.51,s)+follow*.69,ap:.29,sh:.006};
      }
      case 8: {
        const e = this.emberPos(t), e2 = this.emberPos(t + 0.35);
        const c = this.camE(ease(43.2, 49.8, t));
        return { p: c, t: mix3(e, e2, 0.5), fov: lerp(40, 34, s), focus: Math.hypot(c[0] - e[0], c[1] - e[1], c[2] - e[2]), ap: 0.55, sh: 0.05 };
      }
      case 9: { const k = pulse(t, T.ignite, 0.02, 0.7); return { p: L([1.25, 11.6, 7.4], [0.75, 11.95, 6.7], clamp((t - a) / 3.6)), t: [0, 12.75, 2.2], fov: 40 + k * 7, focus: 4.6, ap: 0.6, sh: 0.02 + k * 0.35, shf: 9 }; }
      case 10: return { p: L([8.6, 5.4, 24], [10.6, 7.6, 36], eo(a, b + 1.5, t)), t: [0.4, 11.0, 2], fov: 41, focus: 30, ap: 0.15, sh: 0.1 + 0.32 * pulse(t, a, 0.1, 1.1), shf: 5 };
      case 11: return { p: L([-3.9, 13.4, 11.4], [-3.0, 15.0, 11.6]), t: L([0.2, 15.9, 3.0], [0.2, 17.2, 2.4]), fov: 30, focus: 8.8, ap: 0.55, sh: 0.05 + 0.14 * pulse(t, T.eye, 0.05, 0.5), shf: 4 };
      case 12: return { p: L([14.5, 16.5, -16.5], [9.0, 21.5, -20.5]), t: L([0, 16, -1], [0.0, 18.2, -1.5]), fov: 46, focus: 21, ap: 0.2, sh: 0.06 };
      case 13: return { p: L([1.3, 1.0, 22.4], [0.7, 1.25, 23.6]), t: L([-0.3, 10.4, 0], [-0.3, 14.6, 0], ease(a + 0.6, b, t)), fov: 56, focus: 9, ap: 0.18, sh: 0.05 + 0.1 * ease(a, a + 2, t), shf: 5 };
      case 14: {
        if(t<71.38) return {p:[-10+.42*(t-70.55),2.9-.19*(t-70.55),12],t:[-2.9,2.5-.30*ease(70.45,70.8,t),0],fov:27,focus:14,ap:.15,sh:.026+.3*pulse(t,T.stomp,.016,.37),shf:9};
        const k=ease(71.26,75.4,t);
        return {p:L([-9.8,1.3,18.5],[-8.6,3,21],k),t:L([.6,10.6,0],[.6,15.5,0],k),fov:53,focus:19,ap:.15,sh:.055};
      }
      case 15: {
        if (t<77.88) {
          const k=ease(74.9,78.25,t);
          return {p:L([2.29,3.6,10.71],[2.94,2.21,11.76],k),t:L([-.15,5.34,7.8],[-.1,2.42,7.65],k),fov:34+k*4,focus:4+1.15*k,ap:.36,roll:-9*(1-k),sh:.035,shf:5};
        }
        const q=ease(77.9,79.64,t), pan=ease(79.32,80.36,t);
        return {p:L([-9,1.94,15],[-12.28,2.68,19.35],q),t:[-1,3.38+2.55*q+4.3*pan,4.2],fov:40+7*q,focus:13.4+4*q,ap:.12,sh:.045+.13*pulse(t,T.draw,.03,.32),shf:6};
      }
      case 16: return {p:L([-10.4,6,28],[-7.8,8.48,25.8]),t:L([-.7,13.4,0],[-.5,16.25,0]),fov:52,focus:26,ap:.14,sh:.042};
      case 17: { const f = Math.min(70, this.mechY(t)) * 0.86; return { p: L([-0.6, 1.0, 30], [-0.4, 0.8, 26]), t: [-0.4, lerp(15.4, 17.0, s) + f, 0], fov: 54, focus: 28, ap: 0.08, sh: 0.04 + 0.6 * pulse(t, T.launch + 0.1, 0.12, 0.8), shf: 9 }; }
      case 18: { const y = this.mechY(t); const f = ease(T.burst - 0.64, T.burst + 1.64, t); return { p: L([20, 13, 74], [31, 20, 62]), t: [0, lerp(9, y + 17, f), lerp(-40, 0, f)], fov: 40, focus: 74, ap: 0, sh: 0.06 + 0.5 * pulse(t, T.burst, 0.1, 0.7), shf: 6 }; }
      case 19: { const an = lerp(2.62, 0.56, s), r = lerp(36, 46, s); return { p: [Math.sin(an) * r, lerp(9, 24, s) + this.mechY(t), Math.cos(an) * r], t: [0, this.mechY(t) + lerp(18, 17, s), 0], fov: 44, focus: r, ap: 0.06, sh: 0.06 }; }
      case 20: {
        const y=this.mechY(t), a=ease(94.8,98.28,t), b=ease(97.05,100.35,t), end=ease(99.7,T.return,t);
        return {p:[19.68-4.7*a-14.65*b,9.72+y+2.46*a-1.16*b,38+18*a+34*b+10*end],
          t:[-3+2.72*b,17.83+y+1.23*a+3.12*b,-4.35*a-11.45*b-4*end],
          fov:46.7-6.65*a-4.16*b-.6*end,focus:90,ap:0,sh:.024*(1-b)};
      }
      case 21: {
        const l=this.wan.lanternPos;
        return {p:[l.x+1.11-.23*s,l.y+.12-.145*s,l.z+.77-.035*s],t:[l.x-.082,l.y-.016-.044*s,l.z-.021],
          fov:25.3,focus:1.36-.21*s,ap:.31,sh:.0027};
      }
      default: {
        const p=this.dawn.pool;
        return {p:[p.x+1.85-.23*s,.48-.19*s,p.z+1.5],t:[p.x+.14,.092-.065*s,p.z-.08],fov:23.8,focus:2.31-.2*s,ap:.28,sh:.001};
      }
    }
  }
  private camE = curve([[1.6, 2.3, 19.2], [3.4, 4.4, 16.4], [4.2, 7.6, 14.4], [2.6, 10.2, 12.2], [1.3, 11.4, 9.4], [0.95, 11.7, 7.6]]);

  private emberPos(t: number): P3 {
    const l = this.wan.lanternPos;
    if (t < 40.6) return [l.x, l.y, l.z];
    const k = clamp((t - 40.6) / (T.core - 40.6));
    const u = lerp(k * k * (3 - 2 * k), Math.pow(k, 1.35), 0.5);
    const p = this.ember(u), sw = Math.sin(k * Math.PI);
    return [p[0] + Math.sin(t * 2.3) * 0.16 * sw, p[1] + Math.sin(t * 1.7) * 0.10 * sw, p[2] + Math.cos(t * 2.1) * 0.14 * sw];
  }
  private mechY(t: number) {
    if (t < T.white + 0.4) return t < T.launch ? 0 : 120 * Math.pow(Math.max(0, t - T.launch - 0.05), 2.4);
    const q = clamp((t - T.burst + 1.01) / 3.2);
    return lerp(-95, 0, 1 - Math.pow(1 - q, 3)) + Math.sin(t * 0.7) * 0.5;
  }

  /* ---------------- 单帧 ---------------- */
  update(t: number) {
    const U_ = U, m = this.mech, i = shotAt(t);
    const v = this.viewer.on;
    const dawn = !v && t>=T.return;
    this.mode = !v && !dawn && t >= 86.2 ? "sky" : "sanctum";
    const sky = this.mode === "sky", S = this.sanctum;
    S.group.visible = !sky && !v;
    this.sky.group.visible = sky;
    this.studio.visible = v;
    m.group.visible = this.energy.group.visible = !dawn;
    this.dawn.group.visible = dawn;
    this.splashes.update(t, !v && i===3);
    this.wan.group.visible = !sky && !v;
    this.dust.pts.visible = !v;
    this.debris.mesh.visible = !dawn && !sky && !v && t > T.rise;
    this.puffs.mesh.visible = !dawn && !sky && !v && t > T.ignite;
    this.scene.environment = v ? this.envC : sky ? this.envB : this.envA;
    U_.uTime.value = t;
    U_.uClay.value = v && this.viewer.clay ? 1 : 0;

    // 能量状态
    const wv = v ? 300 : dawn ? 0 : this.wave(t);
    U_.uWave.value = wv;
    const beat = pulse(t, T.beat1, 0.05, 0.28) + pulse(t, T.beat2, 0.05, 0.3) * 1.3;
    U_.uCorePow.value = v ? 1 : t < T.ignite ? .19 * pulse(t, T.core, 0.036, 0.16) + beat * .34 : 1 + 4.5 * pulse(t, T.ignite, 0.02, 0.6) + 0.12 * Math.sin(t * 6);
    U_.uEye.value = v ? 1 : t < T.eye ? 0 : (0.85 + 2.4 * pulse(t, T.eye, 0.02, 0.45)) * (t < T.eye + 0.5 ? (Math.sin((t - T.eye) * 70) > -0.4 ? 1 : 0.25) : 1);
    U_.uHalo.value = v ? 1 : ease(T.halo + 0.9, T.halo + 2.0, t) * (1 + 0.8 * pulse(t, T.halo + 1.6, 0.1, 0.8));
    U_.uRune.value = v ? 1 : ease(T.sword + 0.025, T.sword + 1.96, t);
    U_.uGlow.value = 1 + 1.3 * pulse(t, T.launch, 0.4, 2);
    U_.uSurge.value = clamp((t - T.stomp) / 3.2) * (t < T.launch ? 1 : 0) + (t >= T.launch + 0.3 ? clamp((t - T.launch - 0.3) / 2.6) : 0);
    if (t < T.ignite + 3 && t > T.ignite) U_.uSurge.value = clamp((t - T.ignite) / 3);
    this.energy.u.uWing.value = v ? (this.viewer.pose === "hero" ? 0.8 : 0) : ease(80.8, 83.2, t) * (sky ? 0.85 : 0.75) + 0.4 * pulse(t, T.launch, 0.2, 0.8) + (sky ? 0.35 * pulse(t, T.raise + 1.4, 0.4, 1.5) : 0);
    this.energy.u.uJet.value = v ? 0 : ease(T.launch - 0.6, T.launch + 0.15, t) * (sky ? lerp(1, 0.42, ease(88, 91, t)) : 1);
    this.energy.u.uAura.value = v ? 0.6 : ease(T.sword + 0.8, T.draw, t) * (0.75 + 0.9 * pulse(t, T.raise + 1.9, 0.5, 2.2));
    this.energy.u.uShell.value = t > T.ignite && !v ? 0.32 * Math.exp(-wv * 0.10) : 0;
    m.jetMat.color.setRGB(3, 1.1, 0.3).multiplyScalar(this.energy.u.uJet.value * 3 + (t > T.ignite || v ? 0.4 : 0));
    S.windU.value = this.wanderer(t).wind;

    // 机体
    const my = this.mechY(t);
    m.group.position.set(0, v ? 0 : sky ? my : 0.9 + my, 0);
    m.group.rotation.set(0, sky ? Math.PI : 0, sky ? Math.sin(t * 0.4) * 0.02 : 0);
    m.apply(v ? { kneel: { ...AWAKE, halo: [1, t * 10, 0] as P3 }, tower: { ...TOWER, sw: [0, 16.9, 6.2] as P3, hL: [1, 3.95, -28] as P3, halo: [1, t * 10, 0] as P3, wing: 0.9 }, hero: { ...HERO, halo: [1, t * 10, 0] as P3 }, stand: { ...STAND, sw: [-15, 16.8, 0] as P3, halo: [1, t * 10, 0] as P3, wing: 1 } }[this.viewer.pose] : this.pose(t));
    U_.uCore.value.copy(m.corePos);

    // 旅人 & 火种
    this.wan.update(this.wanderer(t));
    const inL = t < 40.6;
    const em = inL ? 1 : 1 - ease(T.core - 0.25, T.core + 0.1, t);
    const flick = 0.92 + 0.08 * Math.sin(t * 13) * Math.sin(t * 5.3);
    const path = (tt: number) => { const p = this.emberPos(Math.min(tt, T.core)); return new THREE.Vector3(...p); };
    this.seed.group.visible = !sky && !v && em>0;
    if (this.seed.group.visible) this.seed.update(t, path, inL ? 0.35 : 1, inL ? 0.62 : lerp(0.8, 2.3, ease(41, 46, t)), em * flick);

    // 点光
    const e = this.emberPos(Math.min(t, T.core));
    const [p0, p1, p2] = this.pl;
    p0.position.set(...e);
    p0.color.setRGB(1, 0.42, 0.13);
    p0.intensity = !sky && !v ? em * flick * (inL ? 5.5 : lerp(5.5, 34, ease(41, 46, t))) : 0;
    p1.position.copy(m.corePos).add(new THREE.Vector3(0, 0, sky ? -1.6 : 1.6));
    p1.color.setRGB(1, 0.40, 0.12);
    p1.intensity = v ? 0 : U_.uCorePow.value * (t < T.ignite ? 90 : lerp(560, 260, ease(T.ignite, T.rise, t)));
    const hp = new THREE.Vector3(0, 0, 2.5).applyMatrix4(m.haloM).applyMatrix4(m.group.matrixWorld);
    p2.position.copy(hp);
    p2.color.setRGB(1, 0.46, 0.16);
    p2.intensity = v ? 0 : U_.uHalo.value * 420;
    if (i === 3) {
      const q = this.wanderer(t).pos;
      p2.position.set(q[0] + 2.6, 1.5, q[2] - 3.4);
      p2.color.setRGB(0.7, 0.85, 1);
      p2.intensity = 26;
    }
    if (i === 4 || i === 5) {
      // 特写补光（冷色柔光）
      p2.position.set(...((i === 4 ? [10, 19, 14] : [-9, 20, 13]) as P3));
      p2.color.setRGB(0.66, 0.82, 1);
      p2.intensity = 330;
    }
    if(i===15 && t<77.88 && !v) {
      p2.position.set(2.4,6.4-1.18*(t-75.35),9.3);
      p2.color.setRGB(.76,.85,1); p2.intensity=48;
      p1.position.set(-1.25,5.8-(t-75.35),8.9);
      p1.intensity=5.7;
    }
    const P = this.post.points;
    P.forEach((x) => (x.i = 0));
    if (!v) {
      P[0].p.set(...e); P[0].i = !sky ? em * flick * (inL ? 2.2 : lerp(2.2, 11, ease(41, 46, t))) : 0; P[0].c.setRGB(1, 0.36, 0.1);
      P[1].p.copy(m.corePos); P[1].i = (t < T.ignite ? U_.uCorePow.value * 10 : U_.uCorePow.value * 24) * (sky ? 5 : 1); P[1].c.setRGB(1, 0.38, 0.1);
      P[2].p.copy(hp); P[2].i = U_.uHalo.value * (sky ? 90 : 26); P[2].c.setRGB(1, 0.44, 0.14);
      if (this.energy.u.uAura.value > 0.01) { const q = new THREE.Vector3(0, -8, 0).applyMatrix4(m.swordM).applyMatrix4(m.group.matrixWorld); P[3].p.copy(q); P[3].i = this.energy.u.uAura.value * (sky ? 60 : 14); P[3].c.setRGB(1, 0.36, 0.1); }
    }

    // 主光
    const sun = S.sun, spot = S.sky, c = sun.shadow.camera;
    const setC = (l: number, r: number, bo: number, to: number, n: number, f: number) => { if (c.left !== l || c.far !== f || c.top !== to) { Object.assign(c, { left: l, right: r, bottom: bo, top: to, near: n, far: f }); c.updateProjectionMatrix(); } };
    if (sky) {
      sun.position.copy(SUN_DIR).multiplyScalar(90).add(new THREE.Vector3(0, my + 16, 0));
      sun.target.position.set(0, my + 16, 0);
      sun.color.setRGB(1.0, 0.56, 0.28);
      sun.intensity = 7.0;
      sun.shadow.normalBias = 0.16;
      setC(-34, 34, -34, 34, 20, 170);
      spot.position.set(26, my + 60, 58);
      spot.target.position.set(0, my + 15, 0);
      spot.color.setRGB(0.52, 0.62, 1.0);
      spot.intensity = 7600;
      S.hemi.color.setRGB(0.30, 0.34, 0.62);
      S.hemi.groundColor.setRGB(0.42, 0.20, 0.13);
      S.hemi.intensity = 0.85;
    } else if (v) {
      sun.position.set(26, 48, 40);
      sun.target.position.set(0, 14, 0);
      sun.color.setRGB(1, 0.93, 0.84);
      sun.intensity = 3.4;
      setC(-34, 34, -34, 34, 10, 150);
      spot.position.set(-34, 44, -40);
      spot.target.position.set(0, 15, 0);
      spot.color.setRGB(0.62, 0.78, 1.0);
      spot.intensity = 14000;
      S.hemi.color.setRGB(0.6, 0.65, 0.75);
      S.hemi.groundColor.setRGB(0.2, 0.18, 0.16);
      S.hemi.intensity = 0.5;
    } else {
      sun.position.set(-1.5, 60, -100);
      sun.target.position.set(0, 0, 0);
      sun.color.set(0xdfeaf6);
      sun.intensity = 6.2;
      sun.shadow.normalBias = 0.05;
      setC(-32, 32, -40, 66, 20, 240);
      spot.position.set(9, 88, -16);
      spot.target.position.set(0, 9, 1);
      spot.color.set(0xcfe2f5);
      spot.intensity = 5200;
      S.hemi.color.set(0x7f97ad);
      S.hemi.groundColor.set(0x1a1512);
      S.hemi.intensity = 0.5;
    }

    if (i===4 && t>=24.52 && !v) {
      const q = t-25.8;
      p1.color.setRGB(1,.45,.16);
      p1.position.set(-1.25+.31*q,5.8-1.18*q,8.9);
      p1.intensity = 3+4*pulse(t,25.8,.65,.68);
      p2.color.setRGB(.76,.85,1); p2.position.set(2.4,6.4-.78*q,9.3); p2.intensity=64;
    }
    if(dawn) {
      U_.uCorePow.value=U_.uHalo.value=U_.uRune.value=U_.uEye.value=U_.uSurge.value=0;
      P.forEach(x=>x.i=0);
      const l=this.wan.lanternPos;
      const power=this.dawn.update(t,l);
      sun.intensity=1.56; spot.intensity=920; S.hemi.intensity=.34;
      p0.position.copy(l).add(new THREE.Vector3(.22,.18,-.31));
      p0.color.setRGB(1,.59,.23);p0.intensity=.085+power*1.07;
      p1.position.copy(this.dawn.pool).add(new THREE.Vector3(-.25,.24,-.21));
      p1.color.setRGB(1,.56,.19);p1.intensity=.61*power;
      p2.position.set(-1.6,2.4,15.9);
      p2.color.setRGB(.44,.63,1);p2.intensity=4.2;
    }

    // 余烬
    const eu = this.embers.u;
    this.embers.pts.visible = !dawn && !v && t > T.ignite;
    eu.uT0.value = sky ? T.burst - 4 : T.ignite;
    eu.uLoop.value = t > T.rise ? 1 : 0;
    eu.uUp.value = sky ? -0.55 : 1;
    eu.uAmt.value = sky ? 0.5 : t > T.rise ? 0.55 : 1;
    eu.uOff.value.set(0, sky ? my + 4 : 0, 0);

    if (!sky && !v) {
      const bf = Math.max(0, t - T.rise - 0.9);
      S.binding.visible = bf < 3.2;
      S.binding.position.y = -4.9 * bf * bf;
      this.debris.update(t);
      // 涟漪：脚步 + 落石
      const src: { t: number; p: P3; a: number }[] = [];
      for (const s of this.steps) if (s.t <= t && t - s.t < 7) src.push({ t: s.t, p: s.p, a: 1 });
      for (const d of this.debris.list) if (d.s > 0.42 && d.y1 === 0 && d.hit <= t && t - d.hit < 7) src.push({ t: d.hit, p: [d.p[0] + d.v[0] * (d.hit - d.t), 0, d.p[2] + d.v[2] * (d.hit - d.t)], a: 2.4 });
      if(dawn) src.push({t:T.water+.06,p:[this.dawn.pool.x,0,this.dawn.pool.z],a:.58});
      src.sort((x, y) => y.t - x.t);
      for (let k = 0; k < MAX_RIP; k++) { const r = src[k]; U_.uRip.value[k].set(r?.p[0] ?? 0, r?.p[2] ?? 0, r?.t ?? -99, r?.a ?? 0); }
    }

    // 镜头
    const cam = this.cam;
    if (v) {
      const w = this.viewer, cp = Math.cos(w.pitch);
      cam.position.set(Math.sin(w.yaw) * cp * w.dist, w.ty + Math.sin(w.pitch) * w.dist, Math.cos(w.yaw) * cp * w.dist);
      cam.up.set(0, 1, 0);
      cam.lookAt(0, w.ty, 0);
      cam.fov = 36;
      Object.assign(this.look, LOOK, { exposure: 0.92, aperture: 0, density: 0.0, mist: 0, amb: [0.01, 0.01, 0.012], vig: 0.7, bloom: 0.05, streak: 0.03, sunScat: 0, spotScat: 0, lift: [-0.1, 0, 0.15] });
    } else {
      const s = this.shot(i, t);
      const n = shake(t, s.sh ?? 0, s.shf ?? 0.55), n2 = shake(t + 50, (s.sh ?? 0) * 1.3, s.shf ?? 0.55);
      cam.position.set(...add(s.p, n));
      cam.up.set(Math.sin((s.roll ?? 0) * 0.01745), Math.cos((s.roll ?? 0) * 0.01745), 0);
      cam.lookAt(...add(s.t, n2));
      cam.fov = s.fov;
      this.grade(i, t, s, sky);
    }
    cam.near = sky ? 0.5 : 0.12;
    cam.far = sky ? 2600 : 420;
    cam.updateProjectionMatrix();
    cam.updateMatrixWorld();
  }

  private grade(i: number, t: number, s: Cam, sky: boolean) {
    const L = this.look;
    Object.assign(L, LOOK);
    L.focus = s.focus ?? 20;
    L.aperture = s.ap ?? 0;
    L.exposure = sky ? 0.95 : 1.0;
    L.fade = 1;
    L.white = 0;
    const [ ,core,halo ]=this.pl, points=this.post.points;
    const light=(x:number,y:number)=>{
      core.intensity=x; halo.intensity=y;
      points[1].i*=.27; points[2].i*=.33;
    };
    L.ca=.006;
    if(sky) {
      const a=ease(90.4,96,t), b=ease(97.46,99.85,t);
      Object.assign(L,{bloom:.046-.016*a-.006*b,streak:.054-.019*a-.009*b,streakC:[1,.62,.36],
        lift:[-.12,-.05,.42],gain:[1.05,.98,.94],sat:1.08,vig:.72});
      L.exposure=.87-.13*a-.10*b;
      L.white=1-ease(86.2,86.89,t);
      this.sky.u.uFlare.value=1-.30*a-.15*b;
      this.sanctum.sky.intensity=7600-5000*b;
      // Leave the disk visible behind the lettering, then dissolve into darkness.
      L.fade=(1-.66*ease(100.22,101.95,t))*(1-ease(104.52,T.return,t));
      return;
    }
    if(i>=21) {
      Object.assign(L,{bloom:.075,streak:.052,streakC:[1,.75,.39],exposure:.84,
        density:.0029,mist:.0045,spotScat:.082,sunScat:.087,amb:[.023,.038,.06],
        lift:[-.23,.01,.37],gain:[1.07,.995,.96],vig:.82,con:.48});
      L.fade=ease(T.return,T.return+.46,t)*(1-ease(108.94,109.97,t))**2;
      return;
    }
    const hot=ease(T.ignite,T.ignite+3,t);
    L.streakC=[lerp(.55,1,hot),lerp(.75,.68,hot),lerp(1,.45,hot)];
    L.streak=.042; L.bloom=.061; L.con=.44;
    if(i<=1){
      const k=ease(3.15,8.64,t);
      L.fade=ease(2.6,5.2,t); L.density=.00345-.00135*k; L.mist=.008-.003*k;
      L.con=.51+.18*k;L.spotScat=.54-.27*k;L.sunScat=.88-.36*k;L.amb=[.03,.042,.055];
    }
    if(i===2||i===6) Object.assign(L,{density:.0042,mist:.009,spotScat:.62,sunScat:.71,bloom:.052});
    if(i===3) Object.assign(L,{gain:[1.13,1.11,1.06],mist:.006,aperture:.56,streak:.032,exposure:.92,bloom:.042});
    if(i===4||i===5) Object.assign(L,{bloom:.048,streak:.039,exposure:.96});
    if(i===7) Object.assign(L,{sunScat:.053,spotScat:.038,exposure:.78,bloom:.036,streak:.032});
    if(i===8) Object.assign(L,{sunScat:.43,spotScat:.35,exposure:.84,bloom:.054,streak:.042});
    if(i===9){
      L.exposure=lerp(.95,.42,ease(49.8,50.3,t))+.87*pulse(t,T.ignite,.02,.5);
      L.white=.39*pulse(t,T.ignite+.02,.03,.14);
    }
    if(i===10) { L.exposure=.79+.28*pulse(t,53.9,.1,.6); core.intensity*=.65; points[1].i*=.55; }
    if(i===11){
      core.intensity=65;points[1].i*=.24;
      Object.assign(L,{exposure:.61,bloom:.038,streak:.025,gain:[.96,1,1.13]});
    }
    if(i===12){light(140,100*U.uHalo.value); Object.assign(L,{exposure:.64,bloom:.034,streak:.025});}
    if(i===13){light(150,195); Object.assign(L,{exposure:.84,bloom:.034,streak:.035});}
    if(i===14){light(150,175); Object.assign(L,{exposure:.84,mist:.004,bloom:.041,streak:.035});}
    if(i===15){if(t>=77.88) light(112,150); Object.assign(L,{exposure:.8,bloom:.041,streak:.036});}
    if(i===16){light(120,125); Object.assign(L,{exposure:.67,bloom:.045,streak:.038});}
    if(i===17){
      const launch=ease(83.5,84.68,t);
      light(126+178*launch,132+152*launch); L.exposure=.72+.15*launch;
      L.white=ei(T.launch+.49,T.white+.46,t);
    }
  }

  private reflect() {
    const c = this.cam, v = this.vcam;
    const p = c.position, d = new THREE.Vector3();
    c.getWorldDirection(d);
    v.position.set(p.x, -p.y, p.z);
    v.up.set(0, 1, 0).applyQuaternion(c.quaternion);
    v.up.y *= -1;
    v.lookAt(p.x + d.x, -(p.y + d.y), p.z + d.z);
    v.near = c.near;
    v.far = c.far;
    v.fov = c.fov;
    v.aspect = c.aspect;
    v.updateProjectionMatrix();
    v.updateMatrixWorld();
    v.matrixWorldInverse.copy(v.matrixWorld).invert();
    U.uReflMat.value.set(0.5, 0, 0, 0.5, 0, 0.5, 0, 0.5, 0, 0, 0.5, 0.5, 0, 0, 0, 1).multiply(v.projectionMatrix).multiply(v.matrixWorldInverse);
    U.uReflNF.value.set(c.near, c.far);
    const f = this.sanctum.floor;
    f.visible = false;
    this.r.setRenderTarget(this.refl);
    this.r.clear();
    this.r.render(this.scene, v);
    f.visible = true;
  }

  render(t: number) {
    this.r.info.reset();
    this.update(t);
    const h = this.post.h || this.H;
    const px = h / (2 * Math.tan((this.cam.fov * Math.PI) / 360));
    this.dust.u.uPx.value = this.embers.u.uPx.value = this.seed.u.uPx.value = px;
    const S = this.sanctum;
    this.dust.u.uCam.value.copy(this.cam.position);
    this.dust.u.uSunM.value.copy(S.sun.shadow.matrix);
    this.dust.u.tSun.value = S.sun.shadow.map?.depthTexture ?? null;
    const sky = this.mode === "sky";
    this.dust.u.uBox.value = sky ? 90 : 34;
    this.dust.u.uAmt.value = sky ? 0.5 : 1;
    this.energy.update(this.mech, U.uWave.value);
    const c = this.post.cloud;
    if (sky) { const k = clamp((t - T.burst + 0.5) / 4.5); c.hole.set(0, 0, 10 + 46 * (1 - Math.pow(1 - k, 2)), t > T.burst - 0.5 ? Math.sin(Math.min(1, k * 4) * Math.PI * 0.5) * (1 - k * 0.55) : 0); }
    this.r.shadowMap.needsUpdate = true;
    // Only render the mirrored hall when the cut has a sightline to the pool.
    const low = !sky && !this.viewer.on && [1,2,3,6,10,22].includes(shotAt(t));
    U.uReflOn.value = low ? 1 : 0;
    if (low) this.reflect();
    if (this.viewer.on) this.mech.meshes.forEach((m) => ((m.material as THREE.MeshStandardMaterial).wireframe = this.viewer.wire));
    this.post.render(this.scene, this.cam, this.look, this.mode, S.sun, S.sky);
  }

  leaveViewer() {
    this.viewer.on = false;
    this.mech.meshes.forEach((m) => ((m.material as THREE.MeshStandardMaterial).wireframe = false));
  }
}
export const _v = { norm, sub };
