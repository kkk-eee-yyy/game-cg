/** 实时放映控制器：把 Director 的单帧渲染器、时间轴与离线合成的配乐接成可播放的 CG。 */
import { Director, QUALITY } from "./director";
import { DURATION } from "./timeline";
// 由原版 score.ts 合成的 110 秒完整配乐（构建时生成，随单文件页面内联，运行时只需解码）。
import scoreUrl from "../assets/cineris-score.mp3?inline";

export type QualityName = "low" | "medium" | "high";
export type CinemaPhase = "loading" | "ready" | "playing" | "paused" | "ended" | "error";

export const QUALITY_NAMES: QualityName[] = ["low", "medium", "high"];
export const QUALITY_META: Record<QualityName, { label: string; hint: string; cap: number }> = {
  low: { label: "流畅", hint: "性能优先", cap: 1280 },
  medium: { label: "标准", hint: "推荐", cap: 1600 },
  high: { label: "电影", hint: "画质优先", cap: 2560 },
};
export const isQualityName = (x: unknown): x is QualityName => x === "low" || x === "medium" || x === "high";

/** 封面展示的静帧（重燃之后，机神背后光环展开）。播放始终从 0 秒开始。 */
export const POSTER_T = 65.85;

export interface CinemaProgress {
  ratio: number;
  label: string;
  step: "scene" | "score" | "done";
}

export interface CinemaHooks {
  onPhase: (phase: CinemaPhase, error?: string) => void;
  onTime: (time: number) => void;
  onProgress: (progress: CinemaProgress) => void;
}

const clamp = (x: number, a: number, b: number) => Math.min(b, Math.max(a, x));
const messageOf = (e: unknown) => (e instanceof Error ? e.message : String(e));

export class Cinema {
  readonly director: Director;
  state: CinemaPhase = "loading";
  errorMessage = "";
  audioError = "";
  muted = false;
  volume = 1;
  /** 首帧之后置为 true；build 完成前不可播放 */
  built = false;

  private hooks: CinemaHooks;
  private disposed = false;
  private cssW = 0;
  private cssH = 0;
  private audioBuffer: AudioBuffer | null = null;
  private audioCtx: AudioContext | null = null;
  private gainNode: GainNode | null = null;
  private source: AudioBufferSourceNode | null = null;
  private clockMode: "audio" | "perf" = "perf";
  private origin = 0;
  private offset = 0;
  private time = 0;
  private playing = false;
  private starting = false;
  private token = 0;
  private frame = 0;

  constructor(private canvas: HTMLCanvasElement, private quality: QualityName, hooks: CinemaHooks) {
    this.hooks = hooks;
    this.director = new Director(canvas, { ...QUALITY[quality] });
  }

  /** 构建场景 → 预渲染封面 → 离线合成原创配乐。 */
  async init() {
    try {
      const sceneShare = 0.84;
      await this.director.build((p, label) => {
        if (this.disposed) return;
        this.hooks.onProgress({ ratio: p * sceneShare, label, step: "scene" });
      });
      if (this.disposed) return;

      this.built = true;
      this.resizeInternal();
      this.renderAt(POSTER_T);

      // 原版做法是在这里现场离线合成 110 秒配乐，耗时数分钟。现在直接取用由原版
      // score.ts 提前渲染好的整轨（含真实脚步/落石事件），浏览器只做毫秒级 MP3 解码。
      this.hooks.onProgress({ ratio: 0.88, label: "唤醒配乐 · 解调 CINERIS 总谱", step: "score" });
      try {
        const bytes = await (await fetch(scoreUrl)).arrayBuffer();
        const decoder = new OfflineAudioContext(2, 1, 44100);
        this.audioBuffer = await decoder.decodeAudioData(bytes);
      } catch (e) {
        // 解码失败也不阻塞画面：播放时钟会自动退回 performance.now()，变成静音放映。
        this.audioError = messageOf(e);
        this.audioBuffer = null;
        console.warn("[Cinema] 配乐解码失败，将静音播放：", e);
      }
      if (this.disposed) return;

      this.hooks.onProgress({ ratio: 1, label: "就绪", step: "done" });
      this.setState("ready");
      this.hooks.onTime(0);
    } catch (e) {
      if (this.disposed) return;
      console.error("[Cinema] 初始化失败：", e);
      this.fail(e);
    }
  }

  /** 按容器尺寸适配画质：逻辑分辨率封顶，其余交给画质预设的 scale。 */
  setViewport(width: number, height: number) {
    if (!(width > 0) || !(height > 0)) return;
    const w = Math.round(width);
    const h = Math.round(height);
    if (w === this.cssW && h === this.cssH) return;
    this.cssW = w;
    this.cssH = h;
    if (!this.built || this.disposed) return;
    this.resizeInternal();
    if (this.playing) return;
    this.renderAt(this.state === "ready" ? POSTER_T : this.time);
  }

  private resizeInternal() {
    const cap = QUALITY_META[this.quality].cap;
    const w = Math.max(64, Math.round(Math.min(this.cssW || cap, cap)));
    const h = Math.max(32, Math.round((w * (this.cssH || w / 2.39)) / (this.cssW || w)));
    this.director.resize(w, h);
  }

  private setState(state: CinemaPhase, error?: string) {
    this.state = state;
    this.hooks.onPhase(state, error);
  }

  private fail(e: unknown) {
    this.errorMessage = e instanceof Error ? e.message : String(e);
    this.setState("error", this.errorMessage);
  }

  private renderAt(t: number) {
    try {
      this.director.render(clamp(t, 0, DURATION));
    } catch (e) {
      this.fail(e);
    }
  }

  /* ----------------------------- 时钟 ----------------------------- */

  get currentTime() {
    return this.time;
  }

  get isPlaying() {
    return this.playing;
  }

  get isMuted() {
    return this.muted;
  }

  private clockTime() {
    if (!this.playing) return this.time;
    if (this.clockMode === "audio" && this.audioCtx) {
      return this.offset + Math.max(0, this.audioCtx.currentTime - this.origin);
    }
    return this.offset + Math.max(0, performance.now() / 1000 - this.origin);
  }

  private stopSource() {
    const src = this.source;
    this.source = null;
    if (!src) return;
    try {
      src.onended = null;
      src.stop();
    } catch {
      /* 已结束的源 */
    }
    try {
      src.disconnect();
    } catch {
      /* 已断开 */
    }
  }

  private createAudio() {
    if (this.audioCtx) return true;
    try {
      const Ctor = window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
      if (!Ctor) return false;
      const ctx = new Ctor({ latencyHint: "playback" });
      const gain = ctx.createGain();
      gain.gain.value = this.muted ? 0 : this.volume;
      gain.connect(ctx.destination);
      this.audioCtx = ctx;
      this.gainNode = gain;
      return true;
    } catch (e) {
      this.audioError = messageOf(e);
      console.warn("[Cinema] 无法创建 AudioContext：", e);
      return false;
    }
  }

  /**
   * 开始/继续。浏览器要求用户手势后才能出声：首次 play 必须由点击或按键触发。
   * 若配乐不可用，自动退化为无声的画面时钟。
   */
  async play(from?: number) {
    if (!this.built || this.disposed || this.starting || this.playing) return;
    if (this.state === "loading" || this.state === "error") return;
    let offset = from ?? this.time;
    if (this.state === "ended" && from === undefined) offset = 0;
    offset = clamp(offset, 0, DURATION - 0.02);
    this.starting = true;
    try {
      await this.begin(offset);
    } finally {
      this.starting = false;
    }
  }

  private async begin(offset: number) {
    const token = ++this.token;
    this.stopSource();
    if (this.frame) cancelAnimationFrame(this.frame);
    this.frame = 0;

    let source: AudioBufferSourceNode | null = null;
    let ctx: AudioContext | null = null;
    let when = 0;
    if (this.audioBuffer && !this.audioError) {
      try {
        if (this.createAudio() && this.audioCtx) {
          ctx = this.audioCtx;
          if (ctx.state !== "running") await ctx.resume();
          if (token !== this.token || this.disposed) return;
          if (ctx.state === "running") {
            const src = ctx.createBufferSource();
            src.buffer = this.audioBuffer;
            src.connect(this.gainNode!);
            when = ctx.currentTime + 0.03;
            src.start(when, offset);
            source = src;
          }
        }
      } catch (e) {
        this.audioError = messageOf(e);
        console.warn("[Cinema] 配乐无法启动，改为静音播放：", e);
        source = null;
        ctx = null;
      }
    }
    if (token !== this.token || this.disposed) return;

    this.playing = true;
    this.time = offset;
    this.offset = offset;
    this.source = source;
    if (source && ctx) {
      this.clockMode = "audio";
      this.origin = when;
    } else {
      this.clockMode = "perf";
      this.origin = performance.now() / 1000;
    }
    this.setState("playing");
    this.hooks.onTime(offset);
    this.renderAt(offset);
    if (this.state === "error") return;
    this.frame = requestAnimationFrame(this.tick);
  }

  private tick = () => {
    this.frame = 0;
    if (!this.playing || this.disposed) return;
    const now = this.clockTime();
    if (now >= DURATION) {
      this.finish();
      return;
    }
    this.time = now;
    this.renderAt(now);
    if (this.state === "error") return;
    this.hooks.onTime(now);
    this.frame = requestAnimationFrame(this.tick);
  };

  pause() {
    if (!this.playing) {
      this.token++;
      return;
    }
    const now = clamp(this.clockTime(), 0, DURATION);
    this.token++;
    this.playing = false;
    if (this.frame) cancelAnimationFrame(this.frame);
    this.frame = 0;
    this.stopSource();
    this.time = now;
    this.renderAt(now);
    if (this.state === "error") return;
    this.hooks.onTime(now);
    this.setState("paused");
  }

  private finish() {
    this.playing = false;
    this.token++;
    if (this.frame) cancelAnimationFrame(this.frame);
    this.frame = 0;
    this.stopSource();
    this.time = DURATION;
    this.renderAt(DURATION);
    if (this.state === "error") return;
    this.hooks.onTime(DURATION);
    this.setState("ended");
  }

  async toggle() {
    if (this.playing) this.pause();
    else await this.play();
  }

  /** 跳到某时刻。播放中会从新位置继续出声；暂停时只刷新画面。 */
  async seek(t: number) {
    if (!this.built || this.disposed) return;
    const target = clamp(t, 0, DURATION);
    const wasPlaying = this.playing;
    this.token++;
    this.playing = false;
    if (this.frame) cancelAnimationFrame(this.frame);
    this.frame = 0;
    this.stopSource();

    if (target >= DURATION) {
      this.time = DURATION;
      this.renderAt(DURATION);
      if (this.state === "error") return;
      this.hooks.onTime(DURATION);
      this.setState("ended");
      return;
    }

    this.time = target;
    this.renderAt(target);
    if (this.state === "error") return;
    this.hooks.onTime(target);
    if (wasPlaying) {
      this.starting = true;
      try {
        await this.begin(target);
      } finally {
        this.starting = false;
      }
    } else if (this.state === "ended" || this.state === "ready") {
      this.setState("paused");
    }
  }

  setMuted(muted: boolean) {
    this.muted = muted;
    if (this.gainNode) this.gainNode.gain.value = muted ? 0 : this.volume;
  }

  setVolume(volume: number) {
    this.volume = clamp(volume, 0, 1);
    if (this.gainNode) this.gainNode.gain.value = this.muted ? 0 : this.volume;
  }

  /** 从结尾或暂停处回到封面静帧。 */
  showCover() {
    if (!this.built || this.disposed) return;
    this.token++;
    this.playing = false;
    if (this.frame) cancelAnimationFrame(this.frame);
    this.frame = 0;
    this.stopSource();
    this.time = 0;
    this.renderAt(POSTER_T);
    if (this.state === "error") return;
    this.hooks.onTime(0);
    this.setState("ready");
  }

  dispose() {
    if (this.disposed) return;
    this.disposed = true;
    this.token++;
    this.playing = false;
    if (this.frame) cancelAnimationFrame(this.frame);
    this.frame = 0;
    this.stopSource();
    try {
      this.gainNode?.disconnect();
      this.audioCtx?.close();
    } catch {
      /* 音频已关闭 */
    }
    this.audioCtx = null;
    this.gainNode = null;
    this.audioBuffer = null;
    try {
      this.director.r.dispose();
      this.director.r.forceContextLoss();
    } catch {
      /* 上下文已失效 */
    }
    // 清掉画布上的残影，避免卸载/热更新时闪回上一帧。
    try {
      this.canvas.width = 1;
      this.canvas.height = 1;
    } catch {
      /* 画布已脱离文档 */
    }
  }
}
