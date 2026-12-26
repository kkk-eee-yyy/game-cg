/** PBR 材质：在 three 标准材质上注入三平面细节 / 边缘磨损 / 苔藓 / 重燃波 */
import * as THREE from "three";
import { armorDetail, floorDetail, stoneDetail, volumeNoise } from "./textures";

export const MAX_RIP = 8;

/** 全局共享 uniform —— 所有材质引用同一组对象 */
export const U = {
  uTime: { value: 0 },
  uWave: { value: 0 },
  uCore: { value: new THREE.Vector3(0, 12, 3) },
  uEmber: { value: new THREE.Color(1.0, 0.36, 0.08) },
  uDetail: { value: null as THREE.Texture | null },
  uStone: { value: null as THREE.Texture | null },
  uFloor: { value: null as THREE.Texture | null },
  uNoise3: { value: null as THREE.Texture | null },
  uGlow: { value: 1 },
  uEye: { value: 0 },
  uRune: { value: 0 },
  uCorePow: { value: 0 },
  uHalo: { value: 0 },
  uClay: { value: 0 },
  uSwordM: { value: new THREE.Matrix4() },
  uRefl: { value: null as THREE.Texture | null },
  uReflD: { value: null as THREE.Texture | null },
  uReflMat: { value: new THREE.Matrix4() },
  uReflOn: { value: 1 },
  uReflNF: { value: new THREE.Vector2(0.1, 400) },
  uFogCol: { value: new THREE.Color(0.3, 0.38, 0.46) },
  uRip: { value: Array.from({ length: MAX_RIP }, () => new THREE.Vector4(0, 0, -99, 0)) },
  uSurge: { value: 0 },
};

export function initTextures() {
  U.uDetail.value ??= armorDetail(1024);
}
export function initStone() {
  U.uStone.value ??= stoneDetail(1024);
}
export function initFloor() {
  U.uFloor.value ??= floorDetail(1024);
}
export function initNoise() {
  U.uNoise3.value ??= volumeNoise(48);
}

interface Inject {
  key: string;
  uniforms?: Record<string, THREE.IUniform>;
  vPars?: string;
  vMain?: string;
  vEnd?: string;
  pars?: string;
  color?: string;
  rough?: string;
  normal?: string;
  emissive?: string;
  end?: string;
}

const V_PARS = /* glsl */ `
attribute float edge;
varying vec3 vOP; varying vec3 vON; varying vec3 vWP; varying float vEd; varying mat3 vBas;
`;

export function inject<T extends THREE.Material>(m: T, o: Inject): T {
  m.onBeforeCompile = (s) => {
    Object.assign(s.uniforms, o.uniforms);
    s.vertexShader = s.vertexShader
      .replace("#include <common>", `#include <common>\n${V_PARS}\n${o.vPars ?? ""}`)
      .replace(
        "#include <defaultnormal_vertex>",
        `#include <defaultnormal_vertex>
        mat3 bs = normalMatrix;
        #ifdef USE_INSTANCING
          bs = bs * mat3(normalize(instanceMatrix[0].xyz), normalize(instanceMatrix[1].xyz), normalize(instanceMatrix[2].xyz));
        #endif
        #ifdef USE_SKINNING
          bs = bs * mat3(skinMatrix);
        #endif
        vBas = bs; vON = normal; vOP = position; vEd = edge;`,
      )
      .replace("#include <begin_vertex>", `#include <begin_vertex>\n${o.vMain ?? ""}`)
      .replace(
        "#include <project_vertex>",
        `#include <project_vertex>
        vec4 wpv = vec4(transformed, 1.0);
        #ifdef USE_INSTANCING
          wpv = instanceMatrix * wpv;
        #endif
        vWP = (modelMatrix * wpv).xyz;
        ${o.vEnd ?? ""}`,
      );
    s.fragmentShader = s.fragmentShader
      .replace(
        "#include <common>",
        `#include <common>
        varying vec3 vOP; varying vec3 vON; varying vec3 vWP; varying float vEd; varying mat3 vBas;
        ${o.pars ?? ""}`,
      )
      .replace("#include <color_fragment>", `#include <color_fragment>\n${o.color ?? ""}`)
      .replace("#include <metalnessmap_fragment>", `#include <metalnessmap_fragment>\n${o.rough ?? ""}`)
      .replace("#include <normal_fragment_maps>", `#include <normal_fragment_maps>\n${o.normal ?? ""}`)
      .replace("#include <emissivemap_fragment>", `#include <emissivemap_fragment>\n${o.emissive ?? ""}`)
      .replace("#include <opaque_fragment>", `${o.end ?? ""}\n#include <opaque_fragment>`);
  };
  m.customProgramCacheKey = () => o.key;
  return m;
}

const TRI = /* glsl */ `
vec4 triS(sampler2D t, vec3 p, vec3 w, float s, out vec3 g) {
  vec4 a = texture2D(t, p.zy * s);
  vec4 b = texture2D(t, p.xz * s + 0.37);
  vec4 c = texture2D(t, p.xy * s + 0.71);
  g = w.x * vec3(0.0, a.g - 0.5, a.r - 0.5) + w.y * vec3(b.r - 0.5, 0.0, b.g - 0.5) + w.z * vec3(c.r - 0.5, c.g - 0.5, 0.0);
  return a * w.x + b * w.y + c * w.z;
}
vec3 triW(vec3 n) { vec3 w = pow(abs(n), vec3(6.0)); return w / (w.x + w.y + w.z); }
`;

/* ------------------------------ 机甲装甲 ------------------------------ */
export interface ArmorOpts {
  color: THREE.ColorRepresentation;
  metal: number;
  rough: number;
  wear: THREE.ColorRepresentation;
  wearAmt: number;
  scale?: number;
  bump?: number;
  moss?: number;
  env?: number;
  cav?: number;
  key: string;
}
export function armorMaterial(o: ArmorOpts) {
  const m = new THREE.MeshStandardMaterial({
    color: o.color,
    metalness: o.metal,
    roughness: o.rough,
    envMapIntensity: o.env ?? 1,
  });
  return inject(m, {
    key: "armor-" + o.key,
    uniforms: {
      uDetail: U.uDetail, uWave: U.uWave, uCore: U.uCore, uTime: U.uTime, uEmber: U.uEmber, uClay: U.uClay,
      uDS: { value: new THREE.Vector4(o.scale ?? 0.17, o.bump ?? 1.5, o.wearAmt, o.moss ?? 1) },
      uWearC: { value: new THREE.Color(o.wear) },
      uCavK: { value: o.cav ?? 1 },
    },
    pars: /* glsl */ `
      uniform sampler2D uDetail; uniform float uWave, uTime, uClay; uniform vec3 uCore, uEmber, uWearC; uniform vec4 uDS; uniform float uCavK;
      ${TRI}
      vec3 gG; float gClean, gBurn, gMoss, gWear, gGr, gCav, gMac;
    `,
    color: /* glsl */ `
      {
        vec3 w = triW(normalize(vON));
        vec4 d = triS(uDetail, vOP, w, uDS.x, gG);
        gMac = texture2D(uDetail, (vOP.xy + vOP.zx * 0.61) * uDS.x * 0.27 + 0.13).a;
        gGr = d.a; gCav = d.b;
        float dc = distance(vWP, uCore) + (gMac - 0.5) * 6.0 + (gGr - 0.5) * 2.4;
        gClean = smoothstep(uWave, uWave - 1.8, dc) * step(0.01, uWave);
        gBurn = exp(-pow((dc - uWave + 0.5) / 0.55, 2.0)) * step(0.01, uWave);
        vec3 wn = inverseTransformDirection(normalize(vNormal), viewMatrix);
        float up = wn.y;
        gMoss = smoothstep(0.62, 0.86, up * 0.42 + gMac * 0.62 + gGr * 0.24 + gCav * 0.10) * uDS.w * (1.0 - gClean);
        gWear = smoothstep(0.40, 0.66, vEd * (0.10 + gMac * 0.62 + gGr * 0.42)) * uDS.z;
        gWear = max(gWear, smoothstep(0.70, 0.78, gGr * 0.6 + gMac * 0.5) * 0.55 * uDS.z);
        vec3 c = diffuseColor.rgb * (0.80 + 0.36 * gGr);
        float dorm = 1.0 - gClean;
        float streak = texture2D(uDetail, vec2(vOP.x * 0.31 + vOP.z * 0.27, vOP.y * 0.028)).a;
        c = mix(c, c * vec3(0.44, 0.40, 0.345), dorm * (0.42 + 0.58 * smoothstep(0.30, 0.70, gMac * 0.6 + streak * 0.5)));
        c = mix(c, vec3(0.115, 0.052, 0.024), dorm * smoothstep(0.54, 0.72, streak * 0.55 + gMac * 0.55) * 0.55 * uDS.z);
        c = mix(c, uWearC, gWear * (0.55 + 0.35 * dorm));
        c *= 1.0 - gCav * mix(0.62, 0.86, dorm) * uCavK;
        c = mix(c, mix(vec3(0.022, 0.027, 0.012), vec3(0.070, 0.076, 0.032), gGr), gMoss);
        diffuseColor.rgb = mix(c, vec3(0.42), uClay);
      }`,
    rough: /* glsl */ `
      {
        float dorm = 1.0 - gClean;
        roughnessFactor = clamp(roughnessFactor + (gGr - 0.5) * 0.42 + dorm * 0.24 + gCav * 0.3, 0.14, 1.0);
        roughnessFactor = mix(roughnessFactor, 0.36 + dorm * 0.18, gWear);
        roughnessFactor = mix(roughnessFactor, 0.96, gMoss);
        metalnessFactor = mix(metalnessFactor * (1.0 - dorm * 0.25), 0.95, gWear * 0.9);
        metalnessFactor *= (1.0 - gMoss) * (1.0 - gCav * 0.55);
        roughnessFactor = mix(roughnessFactor, 0.62, uClay);
        metalnessFactor = mix(metalnessFactor, 0.0, uClay);
      }`,
    normal: /* glsl */ `
      {
        vec3 gv = vBas * gG * faceDirection;
        gv -= normal * dot(gv, normal);
        normal = normalize(normal - gv * uDS.y * (1.0 + gMoss * 1.2) * (1.0 - uClay * 0.8) * smoothstep(150.0, 26.0, length(vViewPosition)));
      }`,
    emissive: /* glsl */ `
      {
        float heat = gClean * exp(-max(0.0, uWave - distance(vWP, uCore)) * 0.22) * step(uWave, 60.0);
        totalEmissiveRadiance += uEmber * (gBurn * 9.0 + heat * (gCav * 5.0 + gWear * 0.7)) * (1.0 - uClay);
      }`,
  });
}

/** 发光嵌线：重燃波经过后点亮并有能量脉冲 */
export function glowMaterial(kind: "line" | "eye" | "halo" | "rune") {
  const m = new THREE.MeshStandardMaterial({ color: 0x120a06, metalness: 0.4, roughness: 0.35 });
  const on = {
    line: `smoothstep(uWave, uWave - 1.0, distance(vWP, uCore)) * step(0.01, uWave) * (0.66 + 0.34 * sin(vOP.y * 1.7 + vOP.x * 0.9 - uTime * 3.2)) * uGlow`,
    eye: `uEye`,
    halo: `uHalo * (0.75 + 0.25 * sin(atan(vOP.y, vOP.x) * 6.0 - uTime * 4.0))`,
    rune: `smoothstep(0.0, 1.0, uRune * 18.0 + vOP.y) * step(0.001, uRune) * (0.8 + 0.2 * sin(vOP.y * 2.5 + uTime * 5.0))`,
  }[kind];
  const hot = { line: 5.5, eye: 16, halo: 6.5, rune: 8 }[kind];
  return inject(m, {
    key: "glow-" + kind,
    uniforms: { uWave: U.uWave, uCore: U.uCore, uTime: U.uTime, uEmber: U.uEmber, uEye: U.uEye, uHalo: U.uHalo, uRune: U.uRune, uGlow: U.uGlow, uClay: U.uClay },
    pars: `uniform float uWave, uTime, uEye, uHalo, uRune, uGlow, uClay; uniform vec3 uCore, uEmber;`,
    emissive: `{ float on = ${on}; totalEmissiveRadiance += (uEmber * vec3(1.0, 1.15, 1.3) + vec3(0.16, 0.10, 0.05) * on) * on * float(${hot.toFixed(1)}) * (1.0 - uClay); diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.42), uClay); }`,
  });
}

/** 反应炉核心：旋转等离子 */
export function coreMaterial() {
  const m = new THREE.MeshStandardMaterial({ color: 0x080606, metalness: 0.2, roughness: 0.12 });
  return inject(m, {
    key: "core",
    uniforms: { uTime: U.uTime, uCorePow: U.uCorePow, uEmber: U.uEmber, uDetail: U.uDetail, uClay: U.uClay },
    pars: `uniform float uTime, uCorePow, uClay; uniform vec3 uEmber; uniform sampler2D uDetail;`,
    emissive: /* glsl */ `
      {
        vec2 q = vOP.xy - vec2(0.0, 2.3);
        float r = length(q), a = atan(q.y, q.x);
        float n = texture2D(uDetail, vec2(a * 0.32 + uTime * 0.05 + r * 0.3, r * 0.35 - uTime * 0.16)).a;
        float n2 = texture2D(uDetail, vec2(a * 0.64 - uTime * 0.09, r * 0.6 - uTime * 0.28)).a;
        float f = smoothstep(0.75, 0.0, r);
        float e = pow(f, 1.4) * 1.5 + pow(max(0.0, n * n2 * 2.6 - 0.35), 1.6) * 1.6;
        totalEmissiveRadiance += mix(uEmber, vec3(1.0, 0.72, 0.4), f * f) * e * uCorePow * 11.0 * (1.0 - uClay);
      }`,
  });
}

/* ------------------------------ 石材 ------------------------------ */
export function stoneMaterial(key: string, o: { color?: THREE.ColorRepresentation; scale?: number; moss?: number; bump?: number; rough?: number } = {}) {
  const m = new THREE.MeshStandardMaterial({ color: o.color ?? 0x8b8d8c, roughness: o.rough ?? 0.86, metalness: 0, envMapIntensity: 0.55 });
  return inject(m, {
    key: "stone-" + key,
    uniforms: {
      uStone: U.uStone, uWave: U.uWave, uCore: U.uCore, uEmber: U.uEmber, uTime: U.uTime,
      uSS: { value: new THREE.Vector4(o.scale ?? 0.19, o.bump ?? 1.35, o.moss ?? 1, 0) },
    },
    pars: /* glsl */ `
      uniform sampler2D uStone; uniform float uWave, uTime; uniform vec3 uCore, uEmber; uniform vec4 uSS;
      ${TRI}
      vec3 sG; float sCav, sMoss, sWet, sGr;
    `,
    color: /* glsl */ `
      {
        vec3 wn = inverseTransformDirection(normalize(vNormal), viewMatrix);
        vec3 w = triW(wn);
        vec4 d = triS(uStone, vWP, w, uSS.x, sG);
        float mac = texture2D(uStone, (vWP.xz + vWP.yy * vec2(0.7, 0.31)) * uSS.x * 0.17).a;
        sCav = d.b; sGr = d.a;
        float mac2 = texture2D(uStone, (vWP.zx + vWP.yy * vec2(0.31, 0.83)) * uSS.x * 0.055 + 0.4).a;
        vec3 c = diffuseColor.rgb * (0.60 + 0.70 * d.a) * (0.34 + 0.72 * mac + 0.62 * mac2);
        c = mix(c, c * vec3(0.50, 0.47, 0.42), smoothstep(0.45, 0.7, texture2D(uStone, vec2(vWP.x * 0.09 + vWP.z * 0.083, vWP.y * 0.012)).a));
        sWet = smoothstep(2.6 + (mac - 0.5) * 4.0, 0.1, vWP.y);
        c *= mix(1.0, 0.42, sWet);
        c *= 1.0 - sCav * 0.50;
        sMoss = smoothstep(0.60, 0.80, wn.y * 0.36 + mac * 0.52 + d.a * 0.20 + sCav * 0.22) * uSS.z;
        c = mix(c, mix(vec3(0.020, 0.030, 0.010), vec3(0.075, 0.095, 0.026), d.a), sMoss * 0.85);
        diffuseColor.rgb = c;
      }`,
    rough: `roughnessFactor = clamp(roughnessFactor - sWet * 0.42 + sMoss * 0.3 + (sGr - 0.5) * 0.2, 0.22, 1.0);`,
    normal: /* glsl */ `
      {
        vec3 gv = mat3(viewMatrix) * sG * faceDirection;
        gv -= normal * dot(gv, normal);
        normal = normalize(normal - gv * uSS.y * (1.0 - sWet * 0.35));
      }`,
    emissive: /* glsl */ `
      {
        float dc = distance(vWP, uCore) + (sGr - 0.5) * 3.0;
        float b = exp(-pow((dc - uWave) / 1.1, 2.0)) * step(0.01, uWave) * exp(-uWave * 0.035);
        totalEmissiveRadiance += uEmber * b * (sCav * sGr * 2.6 + 0.04);
      }`,
  });
}

/* ------------------------------ 积水地面 ------------------------------ */
export function floorMaterial() {
  const m = new THREE.MeshStandardMaterial({ color: 0x6f7374, roughness: 0.8, metalness: 0, envMapIntensity: 0.12 });
  return inject(m, {
    key: "floor",
    uniforms: {
      uFloor: U.uFloor, uStone: U.uStone, uDetail: U.uDetail, uTime: U.uTime, uWave: U.uWave, uCore: U.uCore, uEmber: U.uEmber,
      uRefl: U.uRefl, uReflD: U.uReflD, uReflMat: U.uReflMat, uReflOn: U.uReflOn, uReflNF: U.uReflNF, uFogCol: U.uFogCol, uRip: U.uRip, uSurge: U.uSurge,
    },
    pars: /* glsl */ `
      uniform sampler2D uFloor, uStone, uDetail, uRefl, uReflD; uniform float uTime, uWave, uReflOn, uSurge; uniform vec3 uCore, uEmber, uFogCol;
      uniform mat4 uReflMat; uniform vec2 uReflNF; uniform vec4 uRip[${MAX_RIP}];
      float fWet, fPud, fCav; vec2 fSlope; vec2 fRip;
      float ringL(float d, float w) { return smoothstep(w, w * 0.35, abs(d)); }
      vec2 ripple(vec2 p) {
        vec2 s = vec2(0.0);
        for (int i = 0; i < ${MAX_RIP}; i++) {
          vec4 r = uRip[i]; float t = uTime - r.z;
          if (t < 0.0 || t > 7.0) continue;
          vec2 q = p - r.xy; float d = length(q) + 1e-4;
          float front = t * 1.5; float env = exp(-t * 0.75) * smoothstep(front + 0.12, front - 0.05, d) * exp(-max(front - d, 0.0) * 1.3);
          s += q / d * cos((d - front) * 17.0) * env * r.w;
        }
        return s;
      }
    `,
    color: /* glsl */ `
      {
        vec2 p = vWP.xz;
        vec4 f = texture2D(uFloor, p / 12.0);
        float mac = texture2D(uStone, p / 53.0).a, mac2 = texture2D(uStone, p / 19.0 + 0.3).a;
        fCav = f.b; fSlope = f.rg - 0.5;
        float h = f.a * 0.55 + (mac - 0.5) * 1.25 + (mac2 - 0.5) * 0.45;
        fPud = smoothstep(0.56, 0.36, h + 0.09);
        fWet = smoothstep(0.80, 0.42, h);
        float lane = length((p-vec2(-1.38,38.)) * vec2(1.,.27));
        float pool = length((p-vec2(-1.53,17.32)) * vec2(.90,1.1));
        float water = 1.-smoothstep(.82,1.74,min(lane,pool)+.36*(mac2-.5));
        fPud = max(fPud,water); fWet=max(fWet,water);
        vec3 c = diffuseColor.rgb * (0.35 + 0.95 * f.a) * (1.0 - fCav * 0.7);
        c = mix(c, c * 0.46, max(fWet * 0.8, fPud));
        c = mix(c, vec3(0.022, 0.034, 0.036), fPud * 0.66);
        diffuseColor.rgb = c;
        fRip = ripple(p);
        vec2 w1 = texture2D(uDetail, p * 0.21 + vec2(uTime * 0.013, uTime * 0.007)).rg - 0.5;
        vec2 w2 = texture2D(uDetail, p * 0.083 - vec2(uTime * 0.009, uTime * 0.011)).rg - 0.5;
        float rs = length(p - uCore.xz) - uSurge * 34.0;
        float srg = step(0.001, uSurge) * exp(-rs * rs * 0.06) * (1.0 - uSurge) * 2.4;
        fRip += (w1 + w2) * 0.055 + normalize(p - uCore.xz + 1e-4) * sin(rs * 2.6) * srg * 0.4;
      }`,
    rough: `roughnessFactor = mix(mix(roughnessFactor, 0.42, fWet), 0.07, fPud);`,
    normal: /* glsl */ `
      {
        vec2 s = mix(fSlope * 1.9, fRip * 0.34, fPud);
        vec3 nw = normalize(vec3(-s.x, 1.0, -s.y));
        normal = normalize((viewMatrix * vec4(nw, 0.0)).xyz);
      }`,
    emissive: /* glsl */ `
      {
        float d = length(vWP.xz - vec2(0.0, 0.0));
        float a = atan(vWP.x, vWP.z);
        float l = ringL(d - 17.4, 0.10) + ringL(d - 18.1, 0.05) + ringL(d - 23.0, 0.09) + ringL(d - 23.5, 0.04) + ringL(d - 31.0, 0.12);
        float sp = abs(fract(a / 6.28318 * 24.0) - 0.5) / 24.0 * 6.28318 * d;
        l += ringL(sp, 0.06) * step(18.1, d) * step(d, 23.0);
        l += (ringL(abs(vWP.x) - 2.6, 0.08) + ringL(abs(vWP.x) - 3.0, 0.035)) * step(31.0, d) * step(0.0, vWP.z);
        l = min(l, 1.0) * (1.0 - fCav);
        float dc = distance(vWP, uCore) - uWave;
        float on = smoothstep(0.0, -2.5, dc) * step(0.01, uWave);
        diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.16, 0.10, 0.045), l * 0.5 * (1.0 - fPud));
        totalEmissiveRadiance += uEmber * l * on * (2.6 + 1.2 * sin(d * 0.8 - uTime * 3.0));
        totalEmissiveRadiance += uEmber * exp(-dc * dc * 0.35) * step(0.01, uWave) * exp(-uWave * 0.028) * (0.25 + fCav * 2.4);
      }`,
    end: /* glsl */ `
      if (uReflOn > 0.5) {
        vec4 rc = uReflMat * vec4(vWP, 1.0);
        vec2 ruv = rc.xy / rc.w;
        vec3 vdir = normalize(cameraPosition - vWP);
        float dist = length(cameraPosition - vWP);
        vec2 pert = mix(fSlope * 0.22, fRip * 0.16, fPud);
        pert.y *= 1.6;
        vec2 uv0 = ruv + pert * (0.35 + 1.2 / (1.0 + dist * 0.12));
        float blur = mix(0.030, 0.0022, fPud);
        vec3 rf = vec3(0.0); float wt = 0.0;
        float jit = fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715))));
        for (int i = 0; i < 6; i++) {
          float k = (float(i) + jit) / 6.0 - 0.5;
          vec2 o = vec2(k * 0.28 * (mod(float(i), 2.0) * 2.0 - 1.0), k) * blur * 2.0;
          rf += min(texture2D(uRefl, uv0 + o).rgb, vec3(24.0)); wt += 1.0;
        }
        rf /= wt;
        float zd = texture2D(uReflD, uv0).r * 2.0 - 1.0;
        float lz = 2.0 * uReflNF.x * uReflNF.y / (uReflNF.y + uReflNF.x - zd * (uReflNF.y - uReflNF.x));
        float fa = 1.0 - exp(-max(0.0, lz - dist) * 0.0125);
        rf = mix(rf, uFogCol, fa * 0.75);
        float cs = clamp(vdir.y, 0.0, 1.0);
        float fr = 0.035 + 0.965 * pow(1.0 - cs, 4.2);
        float amt = fr * mix(0.16 + 0.34 * fWet, 1.0, fPud);
        outgoingLight = outgoingLight * (1.0 - amt * 0.85) + rf * amt;
      }`,
  });
}

/* ------------------------------ 环境光贴图 ------------------------------ */
export function makeEnv(renderer: THREE.WebGLRenderer, kind: "sanctum" | "sky" | "studio") {
  const sc = new THREE.Scene();
  const body = {
    sanctum: `
      vec3 c = mix(vec3(0.010,0.012,0.015), vec3(0.055,0.070,0.085), smoothstep(-0.2, 0.9, d.y));
      vec3 w = normalize(vec3(0.0, 0.52, -1.0));
      float a = acos(clamp(dot(d, w), -1.0, 1.0));
      c += vec3(3.4, 4.0, 4.6) * smoothstep(0.40, 0.33, a);
      c += vec3(0.30, 0.40, 0.50) * exp(-a * 1.6);
      float t = smoothstep(0.80, 0.94, d.y); c += vec3(1.7, 2.1, 2.5) * t;
      for (int i = 0; i < 4; i++) { float z = -0.9 + float(i) * 0.62; float s = length(vec2((d.z - z) * 2.6, (d.y - 0.42) * 1.0)); c += vec3(0.42, 0.55, 0.66) * smoothstep(0.22, 0.12, s) * step(0.35, abs(d.x)); }
      c += vec3(0.10, 0.055, 0.02) * smoothstep(0.1, -0.7, d.y);`,
    sky: `
      vec3 c = mix(vec3(0.20,0.115,0.115), vec3(0.035,0.045,0.095), smoothstep(-0.05, 0.75, d.y));
      vec3 w = normalize(vec3(0.0, 0.22, -1.0));
      float a = acos(clamp(dot(d, w), -1.0, 1.0));
      c += vec3(9.0, 4.4, 1.9) * smoothstep(0.30, 0.20, a) + vec3(1.35, 0.52, 0.20) * exp(-a * 1.7);
      c = mix(c, vec3(0.30, 0.20, 0.21) + vec3(0.7,0.28,0.12) * exp(-a * 1.3), smoothstep(0.02, -0.25, d.y));
      c += vec3(0.10, 0.16, 0.30) * smoothstep(0.2, 1.0, d.z) ;`,
    studio: `
      vec3 c = mix(vec3(0.045), vec3(0.16,0.17,0.19), smoothstep(-0.6, 0.9, d.y));
      c += vec3(5.0,5.2,5.6) * smoothstep(0.42, 0.34, length(vec2(d.x - 0.55, d.y - 0.62))) * step(0.0, d.z);
      c += vec3(2.4,2.0,1.6) * smoothstep(0.30, 0.2, abs(d.x + 0.86)) * smoothstep(0.8, 0.4, abs(d.y - 0.1));
      c += vec3(3.0,3.6,4.6) * smoothstep(0.35, 0.25, abs(d.x - 0.3)) * smoothstep(0.6, 0.4, abs(d.y - 0.35)) * step(d.z, -0.4);`,
  }[kind];
  const mat = new THREE.ShaderMaterial({
    side: THREE.BackSide,
    depthWrite: false,
    vertexShader: `varying vec3 vD; void main(){ vD = position; gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }`,
    fragmentShader: `varying vec3 vD; void main(){ vec3 d = normalize(vD); ${body} gl_FragColor = vec4(c, 1.0); }`,
  });
  const mesh = new THREE.Mesh(new THREE.SphereGeometry(10, 48, 32), mat);
  sc.add(mesh);
  const pm = new THREE.PMREMGenerator(renderer);
  const rt = pm.fromScene(sc, 0.015, 0.1, 50);
  pm.dispose();
  mesh.geometry.dispose();
  mat.dispose();
  return rt.texture;
}
