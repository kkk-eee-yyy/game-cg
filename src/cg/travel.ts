import { clamp, smooth, type P3 } from "./kit";
import { T } from "./timeline";
import type { WandererState } from "./wanderer";

export const STRIDE = 1.36;
const tracks = [[2,66,19.4,50.2],[19.4,40,23.4,36.3],[31.8,22.4,37,17]];
const impulse = (t: number, at: number, width: number) =>
  t < at ? 0 : (1-Math.exp(-(t-at)*9))*Math.exp(-(t-at)/width);

export function travel(t: number): WandererState {
  let z=66, walk=0, dist=0;
  for(const [a,start,b,end] of tracks) {
    if(t<a) break;
    const stop=b===37?1.4:0, at=Math.min(t,b), decel=b-stop;
    const speed=(start-end)/(b-a-stop*.5);
    const q=Math.max(0,at-decel);
    z=start-speed*(at-a-(stop?q*q/(stop*2):0));
    dist=start-z+start*.7;
    walk=t<decel?1:stop?1-clamp((t-decel)/stop):0;
  }
  const wind=clamp(.055+.84*impulse(t,T.ignite+.32,1.65)+.34*impulse(t,66,4.1)+
    .65*impulse(t,T.stomp+.13,1.25)+.52*impulse(t,T.draw+.19,1.15)+.99*impulse(t,T.launch+.04,2.4));
  const raise=smooth(37.95,40.4,t)*(1-.14*smooth(41.4,42.7,t)-.86*smooth(45,47.9,t));
  const look=.25+.75*smooth(37.2,39.7,t)-.21*smooth(41.2,41.95,t)+.21*smooth(42,43.4,t)
    -.13*smooth(53.2,53.5,t)+.13*smooth(53.6,54.6,t)-.57*smooth(105.5,108,t);
  return {pos:[-.8-1.2*smooth(24,58,z),0,z],yaw:Math.PI,dist,walk,wind,raise,look,t};
}

// Solve for each heel strike in world time. Never interpolate across a camera cut.
export function footfalls() {
  const hits:{t:number;p:P3}[]=[];
  const span=STRIDE/2;
  for(const [a,,stop] of tracks) {
    const start=travel(a).dist, end=travel(stop-.0001).dist;
    for(let n=Math.floor(start/span)+1;n*span<=end;n++){
      let l=a,h=stop;
      for(let k=0;k<22;k++){const mid=(l+h)/2;if(travel(mid).dist<n*span)l=mid;else h=mid}
      const t=(l+h)/2, {pos,walk}=travel(t);
      if(t<10||walk<.35)continue;
      hits.push({t,p:[pos[0]-(n%2?-1:1)*.1,0,pos[2]-.334*walk]});
    }
  }
  return hits;
}
