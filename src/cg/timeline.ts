/** 全片时间锚点、分镜表与字幕 —— 画面、配乐、界面共用 */
export const T = {
  core: 49.6, beat1: 50.6, beat2: 51.9, ignite: 53.2, eye: 58.7, halo: 61.4, rise: 65.2, stomp: 70.6,
  sword: 75.4, draw: 79.0, launch: 84.4, white: 85.7, burst: 87.3, raise: 97.2, title: 100.2, return: 105.55, water: 107.65, end: 110,
};
export const DURATION = T.end;

export const SHOTS: { t: number; name: string }[] = [
  { t: 0, name: "黑场" }, { t: 3.0, name: "圣堂" }, { t: 11.8, name: "旅人" }, { t: 19.4, name: "涉水" }, { t: 23.4, name: "誓剑" },
  { t: 27.6, name: "垂首" }, { t: 31.8, name: "俯瞰" }, { t: 37.4, name: "提灯" }, { t: 43.4, name: "火种" }, { t: 49.6, name: "寂静" },
  { t: 53.9, name: "重燃" }, { t: 57.6, name: "睁眼" }, { t: 61.2, name: "光环" }, { t: 65.2, name: "起身" }, { t: 70.1, name: "踏地" },
  { t: 75.2, name: "拔剑" }, { t: 80.2, name: "神临" }, { t: 83.2, name: "腾空" }, { t: 86.2, name: "破云" }, { t: 90.4, name: "巡天" }, { t: 95.6, name: "黑日" },
  { t: T.return, name: "空灯" }, { t: T.water, name: "晨光" },
];
export const shotAt = (t: number) => {
  let i = 0;
  while (i < SHOTS.length - 1 && t >= SHOTS[i + 1].t) i++;
  return i;
};

export interface Sub { a: number; b: number; zh: string; en: string; hot?: boolean }
export const SUBS: Sub[] = [
  { a: 0.7, b: 4.2, zh: "群星熄灭后的第三百年。", en: "Three hundred years after the stars went out." },
  { a: 6.0, b: 10.8, zh: "最后一位机神，仍跪在旧世界的圣堂里。", en: "The last machine god still kneels in the sanctum of the old world." },
  { a: 13.4, b: 17.8, zh: "没有人记得，它在等谁。", en: "No one remembers whom it waits for." },
  { a: 24.4, b: 27.2, zh: "只有一句誓言，还刻在剑上。", en: "Only an oath remains, carved into the blade." },
  { a: 32.6, b: 36.8, zh: "「以一粒火种，赎回长夜。」", en: "“With a single ember, ransom the long night.”" },
  { a: 39.0, b: 42.2, zh: "……醒来。", en: "…Wake." },
  { a: 58.9, b: 61.0, zh: "「誓约，确认。」", en: "OATH — CONFIRMED.", hot: true },
  { a: 62.4, b: 64.9, zh: "「机神 · 烬，重燃。」", en: "CINERIS — REIGNITED.", hot: true },
  { a: 91.2, b: 95.0, zh: "长夜，到此为止。", en: "The long night ends here." },
];
