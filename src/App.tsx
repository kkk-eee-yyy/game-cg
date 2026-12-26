import { useCallback, useEffect, useRef, useState } from "react";
import type { PointerEvent as ReactPointerEvent, ReactNode, RefObject } from "react";
import {
  Cinema,
  QUALITY_META,
  QUALITY_NAMES,
  isQualityName,
  type CinemaPhase,
  type CinemaProgress,
  type QualityName,
} from "./cg/playback";
import { DURATION, SHOTS, SUBS, T, shotAt } from "./cg/timeline";

const clamp = (x: number, a: number, b: number) => Math.min(b, Math.max(a, x));
const smooth = (a: number, b: number, x: number) => {
  const t = clamp((x - a) / (b - a), 0, 1);
  return t * t * (3 - 2 * t);
};

const pad = (n: number) => String(n).padStart(2, "0");
const fmt = (seconds: number) => {
  const s = Math.max(0, Math.floor(seconds));
  return `${pad(Math.floor(s / 60))}:${pad(s % 60)}`;
};

function initialQuality(): QualityName {
  const q = new URLSearchParams(window.location.search).get("q");
  return isQualityName(q) ? q : "low";
}

/* ------------------------------ icons ------------------------------ */

function Icon({ children, size = 22 }: { children: ReactNode; size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      {children}
    </svg>
  );
}
const PlayIcon = ({ size = 26 }: { size?: number }) => (
  <svg width={size} height={size} viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M7.4 4.8a1 1 0 0 1 1.53-.85l10.1 6.36a1 1 0 0 1 0 1.7l-10.1 6.36a1 1 0 0 1-1.53-.85V4.8Z" /></svg>
);
const PauseIcon = ({ size = 26 }: { size?: number }) => (
  <svg width={size} height={size} viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><rect x="6" y="4.5" width="4" height="15" rx="1" /><rect x="14" y="4.5" width="4" height="15" rx="1" /></svg>
);
const ReplayIcon = ({ size = 22 }: { size?: number }) => (
  <Icon size={size}><path d="M4.5 12a7.5 7.5 0 1 0 2.3-5.4" /><path d="M4.5 4.8v4.4h4.4" /></Icon>
);
const VolumeIcon = () => (
  <Icon><path d="M4 9.5v5h3l4 3.5v-12L7 9.5H4Z" /><path d="M14.5 9a4.4 4.4 0 0 1 0 6" /><path d="M17.2 6.5a8 8 0 0 1 0 11" /></Icon>
);
const MutedIcon = () => (
  <Icon><path d="M4 9.5v5h3l4 3.5v-12L7 9.5H4Z" /><path d="m15.5 9.5 4.5 5" /><path d="m20 9.5-4.5 5" /></Icon>
);
const FullscreenIcon = () => (
  <Icon><path d="M4.5 9V4.5H9" /><path d="M15 4.5h4.5V9" /><path d="M19.5 15v4.5H15" /><path d="M9 19.5H4.5V15" /></Icon>
);
const ExitFullscreenIcon = () => (
  <Icon><path d="M9 4.5V9H4.5" /><path d="M15 4.5V9h4.5" /><path d="M19.5 15H15v4.5" /><path d="M4.5 15H9v4.5" /></Icon>
);

/* ------------------------------ loading / error ------------------------------ */

function LoadingScreen({ progress }: { progress: CinemaProgress }) {
  const pct = Math.round(clamp(progress.ratio, 0, 1) * 100);
  return (
    <div className="boot" role="status" aria-live="polite">
      <div className="boot-glow" aria-hidden="true" />
      <div className="boot-inner">
        <p className="boot-kicker">PROCEDURAL CINEMATIC</p>
        <h1 className="boot-title">机神<span>·</span>烬</h1>
        <p className="boot-en">CINERIS</p>
        <div className="boot-bar" aria-hidden="true"><i style={{ width: `${Math.max(2, pct)}%` }} /></div>
        <div className="boot-row">
          <span className="boot-label">{progress.label}</span>
          <span className="boot-pct">{pad(pct)}<small>%</small></span>
        </div>
        <p className="boot-note">首次放映会实时搭建整座圣堂并载入完整原创配乐，请稍候片刻。</p>
      </div>
    </div>
  );
}

function ErrorScreen({ message, onRetry }: { message: string; onRetry: () => void }) {
  return (
    <div className="boot" role="alert">
      <div className="boot-glow is-error" aria-hidden="true" />
      <div className="boot-inner">
        <p className="boot-kicker">PROJECTION INTERRUPTED</p>
        <h1 className="boot-error-title">放映未能开始</h1>
        <p className="boot-error-msg">{message || "渲染器没有成功启动。"}</p>
        <p className="boot-note">请使用支持 WebGL 2 的桌面浏览器（Chrome / Edge），并关闭省电或禁止硬件加速的模式。</p>
        <button className="ghost-btn" type="button" onClick={onRetry}><ReplayIcon size={18} /> 重新载入</button>
      </div>
    </div>
  );
}

/* ------------------------------ cover ------------------------------ */

const COVER_TAGLINE = SUBS[1].zh;

function Cover({ quality, onQuality, onStart }: { quality: QualityName; onQuality: (q: QualityName) => void; onStart: () => void }) {
  return (
    <section className="cover" aria-label="影片封面">
      <div className="cover-shade" aria-hidden="true" />
      <div className="cover-content">
        <p className="cover-kicker"><i />实时演算电影短片 · 优化版<i /></p>
        <h1 className="cover-title">机神<span>·</span>烬</h1>
        <p className="cover-en">CINERIS</p>
        <div className="cover-rule" aria-hidden="true"><i /></div>
        <p className="cover-tagline">{COVER_TAGLINE}</p>
        <button className="start-btn" type="button" onClick={onStart} autoFocus>
          <span className="start-disc"><PlayIcon size={24} /></span>
          <span className="start-text"><strong>开始放映</strong><small>建议开启声音 · 全长 {fmt(DURATION)}</small></span>
        </button>
        <div className="quality-picker" role="group" aria-label="画质选择">
          <span className="quality-caption">画质</span>
          {QUALITY_NAMES.map((q) => (
            <button key={q} type="button" className={`quality-opt ${q === quality ? "is-on" : ""}`} aria-pressed={q === quality} onClick={() => onQuality(q)} title={QUALITY_META[q].hint}>
              {QUALITY_META[q].label}
            </button>
          ))}
        </div>
      </div>
      <p className="cover-foot">全片 {DURATION} 秒<span>·</span>实时 3D 渲染<span>·</span>原创合成配乐</p>
    </section>
  );
}

/* ------------------------------ film overlays ------------------------------ */

function Subtitles({ time, active }: { time: number; active: boolean }) {
  if (!active) return null;
  const sub = SUBS.find((s) => time >= s.a && time <= s.b);
  if (!sub) return null;
  const opacity = Math.min(1, (time - sub.a) / 0.38, (sub.b - time) / 0.38);
  return (
    <div className={`subtitle ${sub.hot ? "is-hot" : ""}`} style={{ opacity }} aria-live="off">
      <div className="subtitle-zh">{sub.zh}</div>
      <div className="subtitle-en">{sub.en}</div>
    </div>
  );
}

function EndTitle({ time }: { time: number }) {
  const opacity = smooth(T.title + 0.1, T.title + 1.4, time) * (1 - smooth(104.4, 105.45, time));
  if (opacity <= 0) return null;
  return (
    <div className="end-title" style={{ opacity }} aria-hidden="true">
      <div className="end-title-main">机神<span>·</span>烬</div>
      <div className="end-title-line"><i /></div>
      <div className="end-title-en">CINERIS</div>
    </div>
  );
}

/* ------------------------------ transport ------------------------------ */

interface TransportProps {
  visible: boolean;
  phase: CinemaPhase;
  quality: QualityName;
  time: number;
  muted: boolean;
  fullscreen: boolean;
  dragging: boolean;
  hover: { ratio: number; time: number } | null;
  timelineRef: RefObject<HTMLDivElement | null>;
  onPlayPause: () => void;
  onToggleMute: () => void;
  onToggleFullscreen: () => void;
  onDown: (e: ReactPointerEvent<HTMLDivElement>) => void;
  onMove: (e: ReactPointerEvent<HTMLDivElement>) => void;
  onUp: (e: ReactPointerEvent<HTMLDivElement>) => void;
  onLeave: () => void;
}

function Transport(props: TransportProps) {
  const { visible, phase, time, quality, muted, fullscreen, dragging, hover, timelineRef } = props;
  const ratio = clamp(time / DURATION, 0, 1);
  const pct = ratio * 100;
  const shot = SHOTS[shotAt(time)];
  const shotNumber = pad(shotAt(time) + 1);
  const ended = phase === "ended";
  return (
    <div className={`chrome ${visible ? "" : "is-hidden"}`}>
      <div className="topbar">
        <div className="brand"><span className="brand-mark">烬</span><span className="brand-zh">机神 · 烬</span><span className="brand-en">CINERIS</span></div>
        <div className="chapter"><span>{shotNumber}</span><i />{shot.name}</div>
      </div>
      <div className="bottombar">
        <div className="timeline-wrap">
          {hover && (
            <div className="timeline-tip" style={{ left: `${clamp(hover.ratio, 0.07, 0.93) * 100}%` }}>
              <b>{fmt(hover.time)}</b><em>{SHOTS[shotAt(hover.time)].name}</em>
            </div>
          )}
          <div
            ref={timelineRef}
            className={`timeline ${dragging ? "is-dragging" : ""}`}
            role="slider"
            aria-label="影片进度"
            aria-valuemin={0}
            aria-valuemax={Math.round(DURATION)}
            aria-valuenow={Math.round(time)}
            aria-valuetext={`${fmt(time)} / ${fmt(DURATION)}`}
            tabIndex={-1}
            onPointerDown={props.onDown}
            onPointerMove={props.onMove}
            onPointerUp={props.onUp}
            onPointerCancel={props.onUp}
            onPointerLeave={props.onLeave}
          >
            <div className="timeline-track">
              <div className="timeline-fill" style={{ width: `${pct}%` }} />
              {SHOTS.slice(1).map((s) => <i key={s.t} className="timeline-notch" style={{ left: `${(s.t / DURATION) * 100}%` }} />)}
            </div>
            <div className="timeline-knob" style={{ left: `${pct}%` }}><i /></div>
          </div>
        </div>
        <div className="transport">
          <div className="transport-side">
            <button className="icon-btn play-btn" type="button" onClick={props.onPlayPause} aria-label={ended ? "重播" : phase === "playing" ? "暂停" : "播放"} title={ended ? "重播 (空格)" : phase === "playing" ? "暂停 (空格)" : "播放 (空格)"}>
              {ended ? <ReplayIcon size={23} /> : phase === "playing" ? <PauseIcon size={24} /> : <PlayIcon size={24} />}
            </button>
            <button className="icon-btn" type="button" onClick={props.onToggleMute} aria-label={muted ? "取消静音" : "静音"} aria-pressed={muted} title={muted ? "取消静音 (M)" : "静音 (M)"}>
              {muted ? <MutedIcon /> : <VolumeIcon />}
            </button>
            <div className="timecode"><span className="now">{fmt(time)}</span><span className="slash">/</span><span>{fmt(DURATION)}</span></div>
          </div>
          <div className="transport-side right">
            <span className="format-tag">2.39 : 1</span>
            <span className="format-tag">{QUALITY_META[quality].label}</span>
            <button className="icon-btn" type="button" onClick={props.onToggleFullscreen} aria-label={fullscreen ? "退出全屏" : "全屏"} title={fullscreen ? "退出全屏 (F)" : "全屏 (F)"}>
              {fullscreen ? <ExitFullscreenIcon /> : <FullscreenIcon />}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}

function Finale({ onReplay, onCover }: { onReplay: () => void; onCover: () => void }) {
  return (
    <div className="finale">
      <div className="finale-glow" aria-hidden="true" />
      <p className="finale-kicker">THE END</p>
      <div className="finale-actions">
        <button className="finale-btn primary" type="button" onClick={onReplay}><ReplayIcon size={18} />再看一遍</button>
        <button className="finale-btn" type="button" onClick={onCover}>返回封面</button>
      </div>
      <p className="finale-hint">空格 重播<span>·</span>← → 回看<span>·</span>F 全屏</p>
    </div>
  );
}

/* ------------------------------ app ------------------------------ */

export default function App() {
  const [quality, setQuality] = useState<QualityName>(initialQuality);
  const [runId, setRunId] = useState(0);
  const [phase, setPhase] = useState<CinemaPhase>("loading");
  const [progress, setProgress] = useState<CinemaProgress>({ ratio: 0, label: "点亮圣堂", step: "scene" });
  const [error, setError] = useState("");
  const [time, setTime] = useState(0);
  const [muted, setMuted] = useState(false);
  const [controlsVisible, setControlsVisible] = useState(true);
  const [fullscreen, setFullscreen] = useState(false);
  const [hover, setHover] = useState<{ ratio: number; time: number } | null>(null);
  const [dragging, setDragging] = useState(false);

  const rootRef = useRef<HTMLElement>(null);
  const filmRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const timelineRef = useRef<HTMLDivElement>(null);
  const controllerRef = useRef<Cinema | null>(null);
  const mutedRef = useRef(false);
  const hideTimerRef = useRef<number | null>(null);
  const dragRef = useRef<{ pointerId: number; wasPlaying: boolean } | null>(null);

  const revealControls = useCallback(() => {
    setControlsVisible(true);
    if (hideTimerRef.current !== null) {
      window.clearTimeout(hideTimerRef.current);
      hideTimerRef.current = null;
    }
    if (controllerRef.current?.state === "playing") {
      hideTimerRef.current = window.setTimeout(() => {
        hideTimerRef.current = null;
        if (controllerRef.current?.state === "playing") setControlsVisible(false);
      }, 2800);
    }
  }, []);

  /* 构建 → 配乐 → 封面。画质切换或重试时整条管线重来，canvas 用 key 换成全新元素。 */
  useEffect(() => {
    const canvas = canvasRef.current;
    const film = filmRef.current;
    if (!canvas || !film) return;
    setPhase("loading");
    setError("");
    setProgress({ ratio: 0, label: "点亮圣堂", step: "scene" });
    setTime(0);
    setHover(null);
    setDragging(false);
    dragRef.current = null;

    let controller: Cinema | null = null;
    try {
      controller = new Cinema(canvas, quality, {
        onPhase: (next, err) => {
          if (controllerRef.current !== controller) return;
          setPhase(next);
          if (err) setError(err);
        },
        onTime: (t) => {
          if (controllerRef.current === controller) setTime(t);
        },
        onProgress: (p) => {
          if (controllerRef.current === controller) setProgress(p);
        },
      });
    } catch (e) {
      setPhase("error");
      setError(e instanceof Error ? e.message : String(e));
      return;
    }
    controller.setMuted(mutedRef.current);
    controllerRef.current = controller;
    (window as unknown as { __cinema?: Cinema }).__cinema = controller;

    const rect = film.getBoundingClientRect();
    controller.setViewport(rect.width, rect.height);
    const observer = new ResizeObserver((entries) => {
      const box = entries[0]?.contentRect;
      if (box) controller?.setViewport(box.width, box.height);
    });
    observer.observe(film);
    void controller.init();

    return () => {
      observer.disconnect();
      if (controllerRef.current === controller) controllerRef.current = null;
      if ((window as unknown as { __cinema?: Cinema }).__cinema === controller) delete (window as unknown as { __cinema?: Cinema }).__cinema;
      controller?.dispose();
    };
  }, [quality, runId]);

  /* 播放中 2.8 秒无操作后淡出控件和鼠标；暂停/结尾时始终显示。 */
  useEffect(() => {
    if (hideTimerRef.current !== null) {
      window.clearTimeout(hideTimerRef.current);
      hideTimerRef.current = null;
    }
    if (phase === "playing") {
      setControlsVisible(true);
      hideTimerRef.current = window.setTimeout(() => {
        hideTimerRef.current = null;
        if (controllerRef.current?.state === "playing") setControlsVisible(false);
      }, 2800);
    } else {
      setControlsVisible(true);
    }
    return () => {
      if (hideTimerRef.current !== null) {
        window.clearTimeout(hideTimerRef.current);
        hideTimerRef.current = null;
      }
    };
  }, [phase]);

  useEffect(() => {
    const onFs = () => setFullscreen(Boolean(document.fullscreenElement));
    document.addEventListener("fullscreenchange", onFs);
    return () => document.removeEventListener("fullscreenchange", onFs);
  }, []);

  const toggleMuted = useCallback(() => {
    const ctrl = controllerRef.current;
    const next = !mutedRef.current;
    mutedRef.current = next;
    setMuted(next);
    ctrl?.setMuted(next);
    revealControls();
  }, [revealControls]);

  const toggleFullscreen = useCallback(async () => {
    try {
      if (document.fullscreenElement) await document.exitFullscreen();
      else await rootRef.current?.requestFullscreen();
    } catch (e) {
      console.warn("[Cinema] 全屏不可用：", e);
    }
  }, []);

  const onPlayPause = useCallback(() => {
    const ctrl = controllerRef.current;
    if (!ctrl) return;
    if (ctrl.state === "ended") void ctrl.play(0);
    else void ctrl.toggle();
    revealControls();
  }, [revealControls]);

  const onStart = useCallback(() => {
    const ctrl = controllerRef.current;
    if (!ctrl) return;
    void ctrl.play(0);
    revealControls();
  }, [revealControls]);

  const onReplay = useCallback(() => {
    const ctrl = controllerRef.current;
    if (!ctrl) return;
    void ctrl.play(0);
    revealControls();
  }, [revealControls]);

  const onCover = useCallback(() => {
    controllerRef.current?.showCover();
    revealControls();
  }, [revealControls]);

  const onQuality = useCallback((q: QualityName) => {
    if (q === quality) return;
    try {
      const url = new URL(window.location.href);
      if (q === "medium") url.searchParams.delete("q");
      else url.searchParams.set("q", q);
      window.history.replaceState(null, "", url);
    } catch {
      /* 地址栏只是方便刷新后保留画质 */
    }
    setQuality(q);
  }, [quality]);

  /* 键盘：空格/K 播放暂停，← → 快退快进，M 静音，F 全屏，R 重播，Esc 暂停。 */
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.defaultPrevented || e.ctrlKey || e.metaKey || e.altKey) return;
      const ctrl = controllerRef.current;
      if (!ctrl) return;
      const st = ctrl.state;
      if (st === "loading" || st === "error") return;
      const tag = (e.target as HTMLElement | null)?.tagName;
      if (tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT") return;
      switch (e.code) {
        case "Space":
        case "KeyK":
          e.preventDefault();
          if (st === "ready") void ctrl.play(0);
          else void ctrl.toggle();
          revealControls();
          break;
        case "ArrowLeft":
        case "ArrowRight":
          if (st === "ready") break;
          e.preventDefault();
          void ctrl.seek(ctrl.currentTime + (e.code === "ArrowRight" ? 1 : -1) * (e.shiftKey ? 1 : 5));
          revealControls();
          break;
        case "KeyM":
          e.preventDefault();
          toggleMuted();
          break;
        case "KeyF":
          e.preventDefault();
          void toggleFullscreen();
          break;
        case "KeyR":
          if (st === "ended") {
            e.preventDefault();
            void ctrl.play(0);
            revealControls();
          }
          break;
        case "Escape":
          if (!document.fullscreenElement && ctrl.state === "playing") ctrl.pause();
          break;
        default:
          break;
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [revealControls, toggleFullscreen, toggleMuted]);

  /* 进度条拖动：拖动时先暂停声音，到点后只切画面；松手若原来在播则从新位置继续。 */
  const timeAt = (clientX: number) => {
    const el = timelineRef.current;
    if (!el) return 0;
    const r = el.getBoundingClientRect();
    if (!(r.width > 0)) return 0;
    return clamp((clientX - r.left) / r.width, 0, 1) * DURATION;
  };

  const onTimelineDown = (e: ReactPointerEvent<HTMLDivElement>) => {
    const ctrl = controllerRef.current;
    if (!ctrl || ctrl.state === "loading" || ctrl.state === "error" || ctrl.state === "ready") return;
    if (e.pointerType === "mouse" && e.button !== 0) return;
    e.preventDefault();
    try {
      e.currentTarget.setPointerCapture(e.pointerId);
    } catch {
      /* 某些浏览器不支持捕获 */
    }
    const wasPlaying = ctrl.state === "playing";
    dragRef.current = { pointerId: e.pointerId, wasPlaying };
    setDragging(true);
    if (wasPlaying) ctrl.pause();
    const t = timeAt(e.clientX);
    setHover({ ratio: t / DURATION, time: t });
    void ctrl.seek(t);
    revealControls();
  };

  const onTimelineMove = (e: ReactPointerEvent<HTMLDivElement>) => {
    const t = timeAt(e.clientX);
    setHover({ ratio: t / DURATION, time: t });
    const drag = dragRef.current;
    if (drag && drag.pointerId === e.pointerId) void controllerRef.current?.seek(t);
  };

  const onTimelineUp = (e: ReactPointerEvent<HTMLDivElement>) => {
    const drag = dragRef.current;
    if (!drag || drag.pointerId !== e.pointerId) return;
    dragRef.current = null;
    setDragging(false);
    try {
      e.currentTarget.releasePointerCapture(e.pointerId);
    } catch {
      /* 已释放 */
    }
    const ctrl = controllerRef.current;
    if (!ctrl) return;
    const t = timeAt(e.clientX);
    void ctrl.seek(t).then(() => {
      if (drag.wasPlaying && ctrl.state === "paused") {
        void ctrl.play();
        revealControls();
      }
    });
  };

  const onTimelineLeave = () => {
    if (!dragRef.current) setHover(null);
  };

  const started = phase === "playing" || phase === "paused" || phase === "ended";
  const idle = phase === "playing" && !controlsVisible;

  return (
    <main ref={rootRef} className={`cinema ${idle ? "is-idle" : ""} ${dragging ? "is-scrubbing" : ""}`} data-phase={phase} onPointerMove={revealControls} onPointerDown={revealControls}>
      <div className="film" ref={filmRef} style={{ aspectRatio: "2.39 / 1" }}>
        <canvas key={`${quality}-${runId}`} ref={canvasRef} className="film-canvas" aria-label="《机神 · 烬》实时渲染画面" />
        {started && <Subtitles time={time} active={started} />}
        {started && <EndTitle time={time} />}
      </div>

      {phase === "loading" && <LoadingScreen progress={progress} />}
      {phase === "error" && <ErrorScreen message={error} onRetry={() => setRunId((n) => n + 1)} />}
      {phase === "ready" && <Cover quality={quality} onQuality={onQuality} onStart={onStart} />}
      {started && (
        <Transport
          visible={controlsVisible || phase !== "playing"}
          phase={phase}
          quality={quality}
          time={time}
          muted={muted}
          fullscreen={fullscreen}
          dragging={dragging}
          hover={hover}
          timelineRef={timelineRef}
          onPlayPause={onPlayPause}
          onToggleMute={toggleMuted}
          onToggleFullscreen={() => void toggleFullscreen()}
          onDown={onTimelineDown}
          onMove={onTimelineMove}
          onUp={onTimelineUp}
          onLeave={onTimelineLeave}
        />
      )}
      {phase === "ended" && <Finale onReplay={onReplay} onCover={onCover} />}
      <span className="sr-only" aria-live="polite">{phase === "paused" ? "已暂停" : phase === "ended" ? "放映结束" : ""}</span>
    </main>
  );
}
