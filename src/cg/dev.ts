import { Director, QUALITY } from "./director";
import * as THREE from "three";
const q = new URLSearchParams(location.search);
const W = +(q.get("w") ?? 640), H = Math.round(W / 2.39), cols = +(q.get("cols") ?? 2);
const ts = (q.get("ts") ?? "8").split(",").map(Number);
const src = document.createElement("canvas");
const out = document.getElementById("c") as HTMLCanvasElement;
const rows = Math.ceil(ts.length / cols);
out.width = W * cols; out.height = H * rows;
const g = out.getContext("2d")!;
(async () => {
  const t0 = performance.now();
  const d = new Director(src, { ...QUALITY[q.get("q") ?? "medium"], scale: 1, samples: +(q.get("aa") ?? 4) });
  (window as any).d = d; (window as any).THREE = THREE;
  let last = performance.now(); const log: string[] = [];
  await d.build((_, l) => { const n = performance.now(); log.push(((n - last) | 0) + "ms→" + l); last = n; });
  console.log("build", (performance.now() - t0) | 0, log.join(" "), JSON.stringify(d.stats));
  d.resize(W, H);
  for (let i = 0; i < ts.length; i++) {
    const a = performance.now();
    if (q.get("view")) { d.viewer.on = true; const [p, yaw, dist, ty, clay] = q.get("view")!.split(","); Object.assign(d.viewer, { pose: p, yaw: +yaw + i * 1.2, dist: +dist, ty: +ty, clay: clay === "1" }); }
    const cs = q.get("cams")?.split(";")[i];
    if (cs) { const n = cs.split(":").map(Number); (d as any).shot = () => ({ p: n.slice(0, 3), t: n.slice(3, 6), fov: n[6], focus: n[7] ?? 20, ap: n[8] ?? 0 }); } else delete (d as any).shot;
    d.render(ts[i]);
    if (i === 0) console.log("calls", d.r.info.render.calls, "tris", d.r.info.render.triangles);
    g.drawImage(src, (i % cols) * W, Math.floor(i / cols) * H, W, H);
    g.fillStyle = "#fff"; g.font = "14px monospace"; g.fillText(String(ts[i]), (i % cols) * W + 6, Math.floor(i / cols) * H + 16);
    console.log("t", ts[i], (performance.now() - a) | 0, "ms");
    await new Promise((r) => setTimeout(r, 5));
  }
  (window as any).__ready = true;
})().catch((e) => { console.error(e?.stack ?? e); (window as any).__ready = true; });
