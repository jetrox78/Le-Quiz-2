import {
  Film,
  Headphones,
  ImageOff,
  Pause,
  Play,
  RotateCcw,
  Volume1,
  Volume2,
  VolumeX,
} from 'lucide-react';
import React, { useCallback, useEffect, useRef, useState } from 'react';
import type { MediaType } from '../shared/types.ts';

interface QuestionMediaProps {
  questionId: string;
  mediaType: MediaType;
  mediaUrl?: string;
  streamerMode?: boolean;
}

const VOLUME_STORAGE_KEY = 'lequiz-audio-volume';
const MUTED_STORAGE_KEY = 'lequiz-audio-muted';

function getInitialVolume(): number {
  try {
    const raw = localStorage.getItem(VOLUME_STORAGE_KEY);
    if (raw !== null) {
      const parsed = Number(raw);
      if (Number.isFinite(parsed) && parsed >= 0 && parsed <= 1) return parsed;
    }
  } catch {
    // ignore storage failures
  }
  return 0.85;
}

function getInitialMuted(): boolean {
  try {
    return localStorage.getItem(MUTED_STORAGE_KEY) === 'true';
  } catch {
    return false;
  }
}

function isSameOriginUrl(url: string): boolean {
  if (url.startsWith('/')) return true;
  try {
    return new URL(url, window.location.href).origin === window.location.origin;
  } catch {
    return false;
  }
}

function getYouTubeEmbedUrl(url: string): string | null {
  try {
    const u = new URL(url);
    if (u.hostname.includes('youtu.be')) {
      const id = u.pathname.replace('/', '');
      return id ? `https://www.youtube.com/embed/${id}?autoplay=1` : null;
    }
    if (u.hostname.includes('youtube.com')) {
      const id = u.searchParams.get('v');
      return id ? `https://www.youtube.com/embed/${id}?autoplay=1` : null;
    }
  } catch {
    // not a valid URL
  }
  return null;
}

function formatTime(sec: number): string {
  if (!Number.isFinite(sec) || sec < 0) return '0:00';
  const m = Math.floor(sec / 60);
  const s = Math.floor(sec % 60);
  return `${m}:${s.toString().padStart(2, '0')}`;
}

export function QuestionMedia({
  questionId,
  mediaType,
  mediaUrl,
  streamerMode = false,
}: QuestionMediaProps) {
  const audioRef = useRef<HTMLAudioElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const audioCtxRef = useRef<AudioContext | null>(null);
  const analyserRef = useRef<AnalyserNode | null>(null);
  const sourceElRef = useRef<HTMLAudioElement | null>(null);
  const smoothedBarsRef = useRef<Float32Array>(new Float32Array(48));

  const [imgError, setImgError] = useState(false);
  const [videoError, setVideoError] = useState(false);
  const [playing, setPlaying] = useState(false);
  const [audioBlocked, setAudioBlocked] = useState(false);
  const [currentTime, setCurrentTime] = useState(0);
  const [duration, setDuration] = useState(0);
  const [seekingTime, setSeekingTime] = useState<number | null>(null);
  const [volume, setVolume] = useState<number>(getInitialVolume);
  const [muted, setMuted] = useState<boolean>(getInitialMuted);

  const canUseAnalyser = Boolean(mediaUrl && isSameOriginUrl(mediaUrl));

  const ensureAudioGraph = useCallback(() => {
    const el = audioRef.current;
    if (!el || !canUseAnalyser) return;
    if (typeof window === 'undefined') return;

    const AudioCtx =
      window.AudioContext ||
      (window as typeof window & { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) return;

    try {
      if (!audioCtxRef.current) {
        audioCtxRef.current = new AudioCtx();
      }
      const ctx = audioCtxRef.current;
      if (ctx.state === 'suspended') {
        void ctx.resume();
      }
      if (sourceElRef.current !== el) {
        const source = ctx.createMediaElementSource(el);
        const analyser = ctx.createAnalyser();
        analyser.fftSize = 128;
        analyser.smoothingTimeConstant = 0.76;
        source.connect(analyser);
        analyser.connect(ctx.destination);
        sourceElRef.current = el;
        analyserRef.current = analyser;
      }
    } catch {
      // Fallback to procedural spectrum if Web Audio connection is unavailable
    }
  }, [canUseAnalyser]);

  useEffect(() => {
    const el = audioRef.current;
    if (!el) return;
    el.volume = muted ? 0 : volume;
    el.muted = muted;
  }, [volume, muted, mediaType]);

  useEffect(() => {
    setImgError(false);
    setVideoError(false);
    setPlaying(false);
    setAudioBlocked(false);
    setCurrentTime(0);
    setDuration(0);
    setSeekingTime(null);
    smoothedBarsRef.current.fill(0.06);

    if (mediaType === 'audio' && audioRef.current) {
      const el = audioRef.current;
      el.currentTime = 0;
      el.volume = muted ? 0 : volume;
      el.muted = muted;
      ensureAudioGraph();
      const playPromise = el.play();
      if (playPromise && typeof playPromise.then === 'function') {
        playPromise
          .then(() => {
            setPlaying(true);
            setAudioBlocked(false);
          })
          .catch(() => {
            setPlaying(false);
            setAudioBlocked(true);
          });
      }
    }
  }, [questionId, mediaType, mediaUrl, ensureAudioGraph]);

  useEffect(() => {
    return () => {
      if (audioCtxRef.current && audioCtxRef.current.state !== 'closed') {
        void audioCtxRef.current.close().catch(() => {});
      }
    };
  }, []);

  // Real-time high-DPI canvas visualizer
  useEffect(() => {
    if (mediaType !== 'audio') return;
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx2d = canvas.getContext('2d');
    if (!ctx2d) return;

    let rafId = 0;
    const barCount = 48;
    const freqData = new Uint8Array(64);

    const drawFrame = (ts: number) => {
      const rect = canvas.getBoundingClientRect();
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      const targetW = Math.max(200, Math.round(rect.width * dpr));
      const targetH = Math.max(60, Math.round(rect.height * dpr));
      if (canvas.width !== targetW || canvas.height !== targetH) {
        canvas.width = targetW;
        canvas.height = targetH;
      }

      const w = canvas.width;
      const h = canvas.height;
      ctx2d.clearRect(0, 0, w, h);

      const analyser = analyserRef.current;
      let hasRealData = false;
      if (analyser && canUseAnalyser && playing) {
        analyser.getByteFrequencyData(freqData);
        for (let i = 0; i < 32; i++) {
          if (freqData[i] > 2) {
            hasRealData = true;
            break;
          }
        }
      }

      const effectiveDuration = duration > 0 ? duration : 1;
      const shownTime = seekingTime !== null ? seekingTime : currentTime;
      const progress = Math.max(0, Math.min(1, shownTime / effectiveDuration));

      const bars = smoothedBarsRef.current;
      const tSec = ts / 1000;
      const volScale = muted ? 0.25 : 0.35 + volume * 0.65;

      for (let i = 0; i < barCount; i++) {
        let targetVal = 0.08;
        if (playing) {
          if (hasRealData) {
            // Focus on audible bins 0..38 for rich musical response
            const binIdx = Math.min(40, Math.floor((i / barCount) * 34));
            const raw = freqData[binIdx] / 255;
            const neighbor = freqData[Math.min(40, binIdx + 1)] / 255;
            targetVal = Math.max(0.08, ((raw * 0.7 + neighbor * 0.3) * 1.08));
          } else {
            // Smooth fallback spectral motion when AudioContext is suspended or cross-origin
            const waveA = Math.sin(tSec * 5.2 + i * 0.42) * 0.5 + 0.5;
            const waveB = Math.cos(tSec * 3.1 - i * 0.27) * 0.5 + 0.5;
            const centerEnv = 1 - Math.abs(i / (barCount - 1) - 0.5) * 0.6;
            targetVal = (0.16 + 0.72 * (waveA * 0.6 + waveB * 0.4) * centerEnv) * volScale;
          }
        } else {
          // Subtle resting silhouette
          const idleShape = 0.1 + 0.12 * Math.sin(i * 0.45 + 0.6) ** 2;
          targetVal = idleShape;
        }

        const prev = bars[i] ?? 0.08;
        const speed = targetVal > prev ? 0.36 : 0.16;
        bars[i] = prev + (targetVal - prev) * speed;
      }

      const gap = Math.max(2 * dpr, w / (barCount * 3.2));
      const barWidth = Math.max(2 * dpr, (w - gap * (barCount - 1)) / barCount);
      const centerY = h * 0.54;
      const maxAmp = h * 0.42;

      // Subtle centerline
      ctx2d.fillStyle = 'rgba(255, 255, 255, 0.08)';
      ctx2d.fillRect(0, centerY - 0.5 * dpr, w, 1 * dpr);

      const playedPrimary = streamerMode ? '#C084FC' : '#FBBF24';
      const playedSecondary = streamerMode ? '#9146FF' : '#38BDF8';
      const unplayedColor = streamerMode ? 'rgba(168, 85, 247, 0.26)' : 'rgba(148, 163, 184, 0.24)';

      for (let i = 0; i < barCount; i++) {
        const x = i * (barWidth + gap);
        const normX = (i + 0.5) / barCount;
        const isPlayed = normX <= progress;
        const amp = Math.max(3 * dpr, bars[i] * maxAmp);
        const barTop = centerY - amp;
        const barHeight = amp * 1.72;
        const radius = Math.min(barWidth / 2, 4 * dpr);

        if (isPlayed) {
          const grad = ctx2d.createLinearGradient(0, barTop, 0, barTop + barHeight);
          grad.addColorStop(0, playedPrimary);
          grad.addColorStop(1, playedSecondary);
          ctx2d.fillStyle = grad;
        } else {
          ctx2d.fillStyle = unplayedColor;
        }

        ctx2d.beginPath();
        if (typeof ctx2d.roundRect === 'function') {
          ctx2d.roundRect(x, barTop, barWidth, barHeight, radius);
        } else {
          ctx2d.rect(x, barTop, barWidth, barHeight);
        }
        ctx2d.fill();
      }

      // Playhead marker line when duration known
      if (duration > 0) {
        const headX = Math.max(1 * dpr, Math.min(w - 1 * dpr, progress * w));
        ctx2d.fillStyle = '#FFFFFF';
        ctx2d.fillRect(headX - 1 * dpr, 4 * dpr, 2 * dpr, h - 8 * dpr);
      }

      rafId = requestAnimationFrame(drawFrame);
    };

    rafId = requestAnimationFrame(drawFrame);
    return () => cancelAnimationFrame(rafId);
  }, [mediaType, canUseAnalyser, playing, currentTime, seekingTime, duration, volume, muted, streamerMode]);

  if (mediaType === 'none' || !mediaUrl) return null;

  if (mediaType === 'image') {
    return (
      <div className="overflow-hidden rounded-xl border border-slate-800 bg-[#0B0E14]">
        {imgError ? (
          <div className="flex h-52 flex-col items-center justify-center gap-2 text-slate-500">
            <ImageOff className="h-7 w-7" />
            <span className="text-xs">Image indisponible</span>
          </div>
        ) : (
          <img
            src={mediaUrl}
            alt="Illustration de la question"
            referrerPolicy="no-referrer"
            onError={() => setImgError(true)}
            className="mx-auto max-h-[300px] w-full object-contain"
          />
        )}
      </div>
    );
  }

  if (mediaType === 'audio') {
    const activeTime = seekingTime !== null ? seekingTime : currentTime;
    const progressPct = duration > 0 ? Math.min(100, Math.max(0, (activeTime / duration) * 100)) : 0;
    const effectiveVolume = muted ? 0 : volume;
    const volumePct = Math.round(effectiveVolume * 100);

    const togglePlay = () => {
      const el = audioRef.current;
      if (!el) return;
      ensureAudioGraph();
      if (el.paused) {
        el.play()
          .then(() => {
            setPlaying(true);
            setAudioBlocked(false);
          })
          .catch(() => {});
      } else {
        el.pause();
        setPlaying(false);
      }
    };

    const replay = () => {
      const el = audioRef.current;
      if (!el) return;
      ensureAudioGraph();
      el.currentTime = 0;
      setCurrentTime(0);
      el.play()
        .then(() => {
          setPlaying(true);
          setAudioBlocked(false);
        })
        .catch(() => {});
    };

    const seekTo = (nextTime: number) => {
      const el = audioRef.current;
      if (!el || duration <= 0) return;
      const clamped = Math.max(0, Math.min(duration, nextTime));
      el.currentTime = clamped;
      setCurrentTime(clamped);
    };

    const handleCanvasClick = (e: React.MouseEvent<HTMLCanvasElement>) => {
      if (duration <= 0) return;
      const rect = e.currentTarget.getBoundingClientRect();
      if (rect.width <= 0) return;
      const ratio = Math.max(0, Math.min(1, (e.clientX - rect.left) / rect.width));
      seekTo(ratio * duration);
    };

    const handleVolumeChange = (nextVol: number) => {
      const clamped = Math.max(0, Math.min(1, nextVol));
      setVolume(clamped);
      const nextMuted = clamped === 0;
      setMuted(nextMuted);
      try {
        localStorage.setItem(VOLUME_STORAGE_KEY, String(clamped));
        localStorage.setItem(MUTED_STORAGE_KEY, String(nextMuted));
      } catch {
        // ignore
      }
    };

    const toggleMute = () => {
      const nextMuted = !muted;
      setMuted(nextMuted);
      if (!nextMuted && volume === 0) {
        setVolume(0.6);
        try {
          localStorage.setItem(VOLUME_STORAGE_KEY, '0.6');
        } catch {
          // ignore
        }
      }
      try {
        localStorage.setItem(MUTED_STORAGE_KEY, String(nextMuted));
      } catch {
        // ignore
      }
    };

    return (
      <div
        className={`relative overflow-hidden rounded-2xl border p-4 sm:p-5 ${
          streamerMode
            ? 'border-purple-400/35 bg-gradient-to-br from-[#16102C]/95 via-[#090B15] to-[#110C22]'
            : 'border-amber-400/25 bg-gradient-to-br from-[#121826]/95 via-[#090C14] to-[#0E1320]'
        }`}
      >
        <audio
          ref={audioRef}
          src={mediaUrl}
          onTimeUpdate={(e) => {
            if (seekingTime === null) {
              setCurrentTime(e.currentTarget.currentTime);
            }
          }}
          onLoadedMetadata={(e) => setDuration(e.currentTarget.duration)}
          onDurationChange={(e) => {
            if (Number.isFinite(e.currentTarget.duration)) {
              setDuration(e.currentTarget.duration);
            }
          }}
          onPlay={() => {
            setPlaying(true);
            setAudioBlocked(false);
          }}
          onPause={() => setPlaying(false)}
          onEnded={() => setPlaying(false)}
        />

        {/* Top Control Header */}
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex min-w-0 items-center gap-3">
            <button
              type="button"
              onClick={togglePlay}
              aria-label={playing ? 'Mettre en pause' : 'Lire l’extrait audio'}
              className={`flex h-11 w-11 shrink-0 items-center justify-center rounded-xl transition-transform active:scale-95 cursor-pointer sm:h-12 sm:w-12 ${
                streamerMode
                  ? 'bg-[#9146FF] text-white shadow-[0_0_20px_rgba(145,70,255,0.45)] hover:bg-[#A855F7]'
                  : 'bg-amber-400 text-slate-950 shadow-[0_0_20px_rgba(251,191,36,0.3)] hover:bg-amber-300'
              }`}
            >
              {playing ? (
                <Pause className="h-5 w-5 fill-current" />
              ) : (
                <Play className="ml-0.5 h-5 w-5 fill-current" />
              )}
            </button>

            <div className="min-w-0">
              <div className="flex items-center gap-2 text-xs font-semibold text-white sm:text-sm">
                <Headphones
                  className={`h-4 w-4 shrink-0 ${
                    streamerMode ? 'text-purple-300' : 'text-amber-400'
                  }`}
                />
                <span className="truncate">
                  {audioBlocked
                    ? 'Appuyez sur Lecture pour écouter'
                    : playing
                      ? 'Lecture en cours'
                      : 'Extrait audio'}
                </span>
              </div>
              <p className="mt-0.5 font-mono text-xs tabular-nums text-slate-400">
                {formatTime(activeTime)} / {formatTime(duration)}
              </p>
            </div>
          </div>

          {/* Right Controls: Volume + Replay */}
          <div className="flex flex-wrap items-center gap-2 sm:gap-3">
            <div className="flex items-center gap-2 rounded-xl border border-white/10 bg-[#070A10]/75 px-2.5 py-1.5">
              <button
                type="button"
                onClick={toggleMute}
                aria-label={muted || effectiveVolume === 0 ? 'Réactiver le son' : 'Couper le son'}
                className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg text-slate-300 hover:bg-white/10 hover:text-white cursor-pointer"
              >
                {muted || effectiveVolume === 0 ? (
                  <VolumeX className="h-4 w-4 text-rose-400" />
                ) : effectiveVolume < 0.5 ? (
                  <Volume1 className="h-4 w-4" />
                ) : (
                  <Volume2 className="h-4 w-4" />
                )}
              </button>

              <input
                type="range"
                min={0}
                max={1}
                step={0.02}
                value={effectiveVolume}
                onChange={(e) => handleVolumeChange(Number(e.target.value))}
                aria-label="Volume audio"
                className={`h-1.5 w-20 cursor-pointer appearance-none rounded-full bg-white/15 sm:w-24 ${
                  streamerMode ? 'accent-purple-400' : 'accent-amber-400'
                }`}
              />

              <span className="w-8 text-right font-mono text-[11px] font-bold tabular-nums text-slate-300">
                {volumePct}%
              </span>
            </div>

            <button
              type="button"
              onClick={replay}
              title="Rejouer depuis le début"
              className="inline-flex min-h-[38px] items-center gap-1.5 rounded-xl border border-white/12 bg-[#070A10]/75 px-3 py-1.5 text-xs font-semibold text-slate-200 hover:border-white/25 hover:text-white transition-colors cursor-pointer"
            >
              <RotateCcw className="h-3.5 w-3.5" />
              <span>Rejouer</span>
            </button>
          </div>
        </div>

        {/* Live Frequency Spectrum Canvas (click to seek) */}
        <div className="mt-4 rounded-xl border border-white/8 bg-[#06080F]/85 px-2.5 py-2">
          <canvas
            ref={canvasRef}
            onClick={handleCanvasClick}
            title="Cliquez sur le spectre pour avancer ou reculer dans l’extrait"
            className="block h-20 w-full cursor-pointer sm:h-24"
          />
        </div>

        {/* Interactive Scrub / Seek Bar */}
        <div className="mt-3 flex items-center gap-3">
          <span className="w-9 shrink-0 font-mono text-[11px] font-semibold tabular-nums text-slate-300">
            {formatTime(activeTime)}
          </span>

          <div className="relative flex flex-1 items-center py-1">
            <div className="h-2 w-full overflow-hidden rounded-full bg-white/10">
              <div
                className={`h-full rounded-full transition-[width] duration-75 ${
                  streamerMode
                    ? 'bg-gradient-to-r from-[#9146FF] to-fuchsia-400'
                    : 'bg-gradient-to-r from-amber-400 to-sky-400'
                }`}
                style={{ width: `${progressPct}%` }}
              />
            </div>
            <input
              type="range"
              min={0}
              max={duration > 0 ? duration : 1}
              step={0.05}
              disabled={duration <= 0}
              value={duration > 0 ? activeTime : 0}
              onChange={(e) => {
                const val = Number(e.target.value);
                setSeekingTime(val);
                seekTo(val);
              }}
              onMouseUp={() => setSeekingTime(null)}
              onTouchEnd={() => setSeekingTime(null)}
              onBlur={() => setSeekingTime(null)}
              aria-label="Position dans l’extrait audio"
              className={`absolute inset-0 h-full w-full cursor-pointer opacity-0 disabled:cursor-default`}
            />
            {duration > 0 && (
              <span
                aria-hidden="true"
                className={`pointer-events-none absolute top-1/2 h-3.5 w-3.5 -translate-x-1/2 -translate-y-1/2 rounded-full border-2 border-[#070A10] shadow ${
                  streamerMode ? 'bg-purple-300' : 'bg-amber-300'
                }`}
                style={{ left: `${progressPct}%` }}
              />
            )}
          </div>

          <span className="w-9 shrink-0 text-right font-mono text-[11px] font-semibold tabular-nums text-slate-400">
            {formatTime(duration)}
          </span>
        </div>
      </div>
    );
  }

  // Video
  const ytEmbed = getYouTubeEmbedUrl(mediaUrl);
  if (ytEmbed) {
    return (
      <div className="aspect-video w-full overflow-hidden rounded-xl border border-slate-800 bg-black">
        <iframe
          src={ytEmbed}
          title="Vidéo de la question"
          className="h-full w-full"
          allow="autoplay; encrypted-media"
          allowFullScreen
        />
      </div>
    );
  }

  return (
    <div className="overflow-hidden rounded-xl border border-slate-800 bg-black">
      {videoError ? (
        <div className="flex h-52 flex-col items-center justify-center gap-2 text-slate-500">
          <Film className="h-7 w-7" />
          <span className="text-xs">Vidéo indisponible</span>
        </div>
      ) : (
        <video
          key={questionId}
          src={mediaUrl}
          controls
          autoPlay
          playsInline
          muted={false}
          onError={() => setVideoError(true)}
          className="mx-auto max-h-[310px] w-full object-contain"
        />
      )}
    </div>
  );
}
