/** 云海之上：黑日、星空与刺破云层的旧世界尖塔 */
import * as THREE from "three";
import { Cage, Geo, P3, circle, lerp, mat, rng } from "./kit";
import { U } from "./materials";

export const SUN_DIR = new THREE.Vector3(0, 0.155, -1).normalize();

function towerGeo(seed: number) {
  const R = rng(seed), g = new Geo();
  const n = 8, H = 230;
  const ring = (y: number, r: number, k: number): P3[] => {
    const o: P3[] = [];
    for (let i = 0; i < n * 4; i++) {
      const a = (i / (n * 4)) * Math.PI * 2;
      const q = i % 4 < 2 ? 1 : 1 - k;
      o.push([Math.cos(a) * r * q, y, Math.sin(a) * r * q]);
    }
    return o;
  };
  const rows: P3[][] = [];
  let y = -H, r = 15;
  while (y < 20) {
    const h = lerp(18, 34, R());
    rows.push(ring(y, r, 0.16), ring(y + h - 3, r * 0.97, 0.16), ring(y + h - 2.6, r * 1.09, 0.05), ring(y + h - 0.6, r * 1.09, 0.05), ring(y + h, r * 0.92, 0.16));
    y += h + 0.2;
    r *= lerp(0.8, 0.93, R());
  }
  g.merge(Cage.loft(rows).finish(0.12, 40));
  const top = y, tr = r;
  const sp = lerp(38, 62, R());
  g.merge(Cage.loft([ring(top, tr * 0.86, 0.2), ring(top + sp * 0.3, tr * 0.5, 0.2), ring(top + sp, 0.15, 0.1)]).finish(0.06, 30));
  for (let i = 0; i < n; i++) {
    const a = (i / n) * Math.PI * 2 + 0.2;
    for (const [yy, rr, s] of [[top - 1, tr * 1.02, 1], [top - 26, tr * 1.2, 1.35]] as P3[]) {
      const h = lerp(11, 19, R()) * s;
      g.merge(Cage.loft([circle(5, 1.15 * s).map(([x, z]) => [x, 0, z] as P3), circle(5, 1.0 * s).map(([x, z]) => [x, h * 0.42, z] as P3), circle(5, 1.35 * s).map(([x, z]) => [x, h * 0.45, z] as P3), circle(5, 0.05).map(([x, z]) => [x, h, z] as P3)]).finish(0.05, 30), mat([Math.cos(a) * rr, yy, Math.sin(a) * rr]));
    }
  }
  return g;
}

export class SkyWorld {
  group = new THREE.Group();
  tris = 0;
  u = { uTime: U.uTime, uSun: { value: SUN_DIR }, uFlare: { value: 1 } };
  constructor() {
    const sky = new THREE.Mesh(new THREE.SphereGeometry(50, 48, 32), new THREE.ShaderMaterial({
      side: THREE.BackSide, depthWrite: false, uniforms: { ...this.u, uDetail: U.uDetail },
      vertexShader: `varying vec3 vD; void main(){ vD = position; vec4 p = projectionMatrix * mat4(mat3(viewMatrix)) * vec4(position, 1.0); gl_Position = p.xyww; }`,
      fragmentShader: /* glsl */ `
        uniform vec3 uSun; uniform float uTime, uFlare; uniform sampler2D uDetail; varying vec3 vD;
        float h31(vec3 p) { p = fract(p * 0.1031); p += dot(p, p.zyx + 31.32); return fract((p.x + p.y) * p.z); }
        void main() {
          vec3 d = normalize(vD); float c = dot(d, uSun), a = acos(clamp(c, -1.0, 1.0));
          vec3 col = mix(vec3(0.27, 0.125, 0.105), vec3(0.036, 0.036, 0.088), smoothstep(-0.03, 0.40, d.y));
          col = mix(col, vec3(0.006, 0.009, 0.030), smoothstep(0.22, 0.95, d.y));
          float g = max(c, 0.0);
          col += vec3(1.35, 0.46, 0.15) * pow(g, 9.0) * 0.26 + vec3(1.7, 0.72, 0.28) * pow(g, 40.0) * 0.34;
          // 高空卷云
          vec2 q = d.xz / (abs(d.y) + 0.14); float n = texture2D(uDetail, q * vec2(0.030, 0.10) + vec2(uTime * 0.0006, 0.0)).a, n2 = texture2D(uDetail, q * vec2(0.075, 0.23) - uTime * 0.0004).a;
          float ci = smoothstep(0.50, 0.86, n * 0.72 + n2 * 0.38) * smoothstep(0.03, 0.22, d.y) * (1.0 - smoothstep(0.55, 0.9, d.y));
          col += ci * (vec3(0.20, 0.115, 0.13) + vec3(1.35, 0.50, 0.20) * pow(g, 5.0)) * 0.55;
          // 星
          vec3 sp = floor(d * 210.0); float s = h31(sp); vec3 f = fract(d * 210.0) - 0.5; float st = smoothstep(0.9965, 1.0, s) * smoothstep(0.26, 0.0, length(f)) * smoothstep(0.10, 0.55, d.y) * (0.6 + 0.4 * sin(uTime * 2.0 + s * 900.0));
          col += vec3(0.8, 0.9, 1.1) * st * 2.6 * (1.0 - ci);
          // 黑日
          float R = 0.158; vec3 t = normalize(cross(uSun, vec3(0.0, 1.0, 0.0))), b = cross(t, uSun); float an = atan(dot(d, b), dot(d, t));
          float e = max(a - R, 0.0); float sn = texture2D(uDetail, vec2(an * 0.955, e * 0.22 - uTime * 0.0022)).a, sn2 = texture2D(uDetail, vec2(an * 2.228, e * 0.4 - uTime * 0.004)).a;
          float cor = exp(-e * 15.0) * (0.35 + 1.5 * sn * sn2 * 2.0) + exp(-e * 5.2) * 0.20 * (0.4 + sn);
          float ray = pow(max(0.0, sn2 * 0.6 + sn * 0.55 - 0.42) * 2.1, 2.0) * exp(-e * 7.0);
          float rim = exp(-pow((a - R) / 0.0042, 2.0)) * (3.2 + 3.0 * smoothstep(0.35, 0.8, sn));
          float dia = exp(-length(vec2((a - R) * 26.0, (an - 0.95) * 6.5)) * 2.6) * 20.0;
          float out_ = smoothstep(R - 0.0015, R + 0.0015, a);
          col = mix(vec3(0.004, 0.003, 0.006) + vec3(0.12, 0.035, 0.012) * smoothstep(R * 0.72, R, a) * 0.35, col + vec3(1.0, 0.46, 0.18) * (cor * 1.7 + ray * 1.5), out_);
          col += (vec3(1.0, 0.62, 0.32) * rim + vec3(1.0, 0.86, 0.68) * dia * step(R * 0.965, a)) * uFlare;
          // A fracture propagates from the point where the blade meets the sun.
          if (uTime > 99.56 && a<R*1.45) {
            vec2 disk=vec2(dot(d,t),dot(d,b))/sin(R);
            float openAt=smoothstep(99.56,100.30,uTime);
            vec2 p=disk-vec2(.14,.986);
            float s=dot(p,vec2(-.835,-.55));
            float w=dot(p,vec2(.55,-.835));
            float fault=.023*sin(s*23.)+.013*sin(48.*s)+.006*sin(99.*s);
            float edge=abs(w-fault);
            float start=smoothstep(-.06,.015,s)*(1.-smoothstep(openAt*.90,openAt*.90+.065,s));
            float line=exp(-edge*119.)*start;
            float branch=abs(w-fault*.43-(s-.28)*.75-.01*sin(s*42.));
            line+=.57*exp(-branch*170.)*smoothstep(.25,.32,s)*(1.-smoothstep(openAt*.62,openAt*.62+.05,s));
            float flash=exp(-length(p)*12.)*12.+exp(-abs(p.y)*140.-abs(p.x)*3.)*3.5;
            col+=vec3(1.,.60,.19)*(line*12.+start*exp(-edge*19.)*.92+flash)*smoothstep(99.56,99.91,uTime);
          }
          gl_FragColor = vec4(col, 1.0);
        }`,
    }));
    sky.frustumCulled = false;
    sky.renderOrder = -10;
    this.group.add(sky);
    const m = new THREE.MeshStandardMaterial({ color: 0x4a4550, roughness: 0.92, metalness: 0, envMapIntensity: 0.4 });
    const gs = [towerGeo(3).toBuffer(), towerGeo(17).toBuffer(), towerGeo(29).toBuffer()];
    const spots: [number, number, number, number, number, number][] = [
      [-118, 18, -190, 0, 1.0, 3], [-168, 30, -300, 1, 1.35, -4], [142, 12, -240, 2, 1.1, 5], [205, 36, -390, 0, 1.5, -3], [92, -8, -470, 1, 1.4, 8], [-88, -4, -520, 2, 1.55, -7],
      [-300, 40, -470, 1, 1.9, 4], [330, 46, -520, 2, 2.0, -5], [-210, 4, -90, 2, 1.0, -9], [240, 10, -120, 1, 1.1, 7], [-420, 60, -760, 0, 2.6, 2], [430, 70, -820, 1, 2.7, -3], [-150, 14, 150, 0, 1.1, 6], [170, 16, 180, 2, 1.2, -5], [36, -30, -820, 0, 2.0, 11],
    ];
    for (const [x, y, z, k, s, r] of spots) {
      const o = new THREE.Mesh(gs[k], m);
      o.position.set(x, y - 34, z);
      o.scale.setScalar(s);
      o.rotation.set((r * Math.PI) / 180 / 2, x, (r * Math.PI) / 180);
      this.group.add(o);
      this.tris += gs[k].index!.count / 3;
    }
  }
}
