import * as THREE from "three";
import { rng, smooth, type P3 } from "./kit";
import { U } from "./materials";
import { T } from "./timeline";

/** Water kicked up by the sole. Positions depend on the shot clock, also on backward seeks. */
export class Splashes {
  mesh = new THREE.InstancedMesh(new THREE.SphereGeometry(1,5,4), new THREE.MeshStandardMaterial({
    roughness:.13, metalness:.24, color:0xa9c6c9, emissive:0x446376,
    transparent:true,opacity:.79,depthWrite:false
  }),72);
  readonly drops;
  constructor(private hits: {t:number;p:P3}[]) {
    const rand = rng(80);
    this.drops=Array.from({length:54},()=>({
      angle:6.283*rand(), speed:.24+rand()*.91, v:.37+rand()*1.22, r:.0016+.0039*rand(), delay:.036*rand()
    }));
    this.mesh.frustumCulled=false;
  }
  update(t:number, enabled:boolean) {
    this.mesh.visible=enabled;
    if(!enabled)return;
    let count=0;
    const obj=new THREE.Object3D();
    for(const hit of this.hits) {
      const dt=t-hit.t;
      if(dt<0||dt>.43)continue;
      for(const drop of this.drops){
        const u=dt-drop.delay;
        const y=drop.v*u-4.905*u*u;
        if(u<0||y<0||count>=72)continue;
        const x=Math.cos(drop.angle),z=Math.sin(drop.angle);
        obj.position.set(hit.p[0]+x*(.055+drop.speed*u),y,hit.p[2]+z*(.067+drop.speed*u)-u*.12);
        obj.scale.set(drop.r,drop.r*(1+.81*Math.abs(drop.v-9.81*u)),drop.r);
        obj.rotation.set(.26*z,0,-.26*x);
        obj.updateMatrix();
        this.mesh.setMatrixAt(count++,obj.matrix);
      }
    }
    this.mesh.count=count;
    this.mesh.instanceMatrix.needsUpdate=true;
  }
}

const vertexShader=`
  varying vec2 st; varying vec3 localPos; varying vec3 viewN; varying vec3 toEye;
  void main() {
    st=uv; localPos=position;
    viewN=normalMatrix*normal;
    vec4 pos=modelViewMatrix*vec4(position,1.);
    toEye=-pos.xyz;
    gl_Position=projectionMatrix*pos;
  }`;

const header=`
    varying vec2 st; varying vec3 localPos; varying vec3 viewN; varying vec3 toEye;
    uniform float t, power;
    const vec3 gold=vec3(1.,.56,.16);
    float gauss(float x){return exp(-x*x);}
`;

export class Dawn {
  group = new THREE.Group();
  pool = new THREE.Vector3();
  u={t:U.uTime,power:{value:0}};
  private beam: THREE.Mesh;
  private reflection: THREE.Mesh;
  private pollen: THREE.Points;
  constructor(lantern:THREE.Group) {
    const add=(geo:THREE.BufferGeometry,fs:string)=>{
      const obj=new THREE.Mesh(geo,new THREE.ShaderMaterial({
        uniforms:this.u,vertexShader,fragmentShader:header+fs,blending:THREE.AdditiveBlending,
        depthWrite:false,transparent:true,side:THREE.DoubleSide,forceSinglePass:true
      }));
      obj.renderOrder=4;
      return obj;
    };
    // Six panes just behind the brass frame. Narrow reflections travel across the facets.
    const glass=add(new THREE.CylinderGeometry(.065,.065,.18,6,1,true,Math.PI/6),`
      void main(){
        float ndv=abs(dot(normalize(viewN),normalize(toEye)));
        float x=fract(6.*st.x), y=st.y;
        float rim=pow(1.-ndv,2.);
        float cut=gauss(min(x,1.-x)*30.)+gauss(min(y,1.-y)*44.);
        float band=(localPos.x*.55-localPos.z*.83)+.5*localPos.y;
        float glint=gauss((band-.106+.218*smoothstep(105.92,106.84,t))*126.);
        float streak=gauss((band+.038)*25.)*.38;
        vec3 col=vec3(.36,.56,.72)*(.016+.18*rim+.04*cut);
        col+=gold*power*(.019+.105*rim+.61*cut+.38*streak+glint*4.2);
        gl_FragColor=vec4(col,1.);
      }`);
    glass.position.y=-.319;
    lantern.add(glass);
    // The axis joins the hook and the wet stone. The luminous core is always outside the lamp.
    this.beam=add(new THREE.PlaneGeometry(6.6,6.6),`
      void main(){
        float q=localPos.x-.82*localPos.y+.31*(1.-smoothstep(105.86,106.5,t));
        float w=q/(.225-.019*localPos.y);
        float stripe=gauss(1.15*w)*.19+gauss(3.4*w)*.12+gauss(17.*(w-.31))*.18;
        stripe+=gauss(8.*(w+.65))*.086+gauss(10.*(w-1.29))*.071+gauss(w*.45)*.035;
        float haze=.84+.08*sin(3.*q+localPos.y*2.+t*2.4)+.08*cos(q*19.+t);
        float endFade=1.-smoothstep(2.2,3.2,localPos.y);
        float spark=exp(-length(vec2(q-.078,localPos.y+.016))*48.)*3.9;
        gl_FragColor=vec4(gold*power*endFade*(haze*stripe+spark),1.);
      }`);
    this.beam.rotation.y=Math.PI*.25;
    this.reflection=add(new THREE.PlaneGeometry(4.85,4.85),`
      void main() {
        vec2 p=localPos.xy, d=vec2(.684,.729);
        vec2 q=vec2(dot(p,d),dot(p,vec2(-d.y,d.x)));
        float r=length(p), age=max(t-107.71,0.);
        float ripple=r-age*.82;
        float wave=gauss(ripple*6.4)+.61*gauss((ripple+.29)*7.2);
        float phase=ripple*52.+.3*sin(q.x*24.);
        float light=pow(max(0.,cos(phase)),8.)*wave*exp(-age*.94);
        float jitter=sin(q.x*48.+q.y*55.-t*3.)*.012+sin(q.x*19.-q.y*106.+t*6.)*.013;
        float line=q.x+.14*q.y+jitter+.059*sin(phase)*wave;
        float broken=pow(.53+.47*cos(58.*q.y+jitter*64.+.6*sin(t*3.)),2.);
        float pool=gauss(line*7.)*gauss(q.y*2.62)*(.13+broken*1.45);
        pool+=gauss(17.*line)*gauss(q.y*6.)*1.66+gauss(3.8*r)*.38;
        float lit=light*(.24+gauss(q.x*2.)*1.86)*smoothstep(0.,.12,age);
        gl_FragColor=vec4(gold*(pool+lit)*power*(1.-smoothstep(1.32,1.89,r)),1.);
      }`);
    this.reflection.rotation.x=-Math.PI*.5;
    const geo=new THREE.BufferGeometry();
    const R=rng(73), pts=[];
    for(let i=0;i<470;i++)pts.push((R()-.5)*1.55,(R()-.5)*3.9,(R()-.5)*1.33);
    geo.setAttribute("position",new THREE.Float32BufferAttribute(pts,3));
    this.pollen=new THREE.Points(geo,new THREE.ShaderMaterial({
      uniforms:this.u,transparent:true,blending:THREE.AdditiveBlending,depthWrite:false,
      vertexShader:`
        uniform float t,power;
        varying float amount;
        void main(){
          vec3 p=position;
          p.x+=.07*sin(1.3*t+position.y*23.);
          p.y+=.032*(106.-t);
          float dist=(p.x-p.z)*.707-.82*p.y;
          amount=exp(-dist*dist*17.)*power*(.71+.28*sin(5.*t+position.z*92.));
          vec4 v=modelViewMatrix*vec4(p,1.);
          gl_Position=projectionMatrix*v;
          gl_PointSize=clamp((3.1+1.3*sin(position.y*78.))/max(.01,-v.z),1.,6.);
        }`,
      fragmentShader:`varying float amount;void main(){vec2 q=gl_PointCoord-.5;gl_FragColor=vec4(vec3(2.,1.41,.51)*exp(-dot(q,q)*18.)*amount,1.);}`
    }));
    this.group.add(this.beam,this.reflection,this.pollen);
  }
  update(t:number,center:THREE.Vector3){
    this.u.power.value=smooth(T.return+.18,106.57,t)*(.92+.075*Math.cos(4.*(t-106.42)));
    this.beam.position.copy(center);
    this.pollen.position.copy(center);
    this.pool.set(center.x-.58*center.y,.006,center.z+.58*center.y);
    this.reflection.position.copy(this.pool);
    return this.u.power.value;
  }
}
