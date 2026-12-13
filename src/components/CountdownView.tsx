import { AnimatePresence, motion } from 'motion/react';
import { useEffect, useMemo, useRef, useState } from 'react';
import type { RoomStatePayload } from '../shared/types.ts';
import { soundFx } from '../utils/soundFx.ts';

interface CountdownViewProps {
  room: RoomStatePayload;
}

const STEP_STYLES: Record<
  number,
  {
    colorHex: string;
    textClass: string;
    glowClass: string;
    ringClass: string;
    label: string;
  }
> = {
  3: {
    colorHex: '#38BDF8',
    textClass: 'text-sky-400',
    glowClass: 'bg-sky-400/20',
    ringClass: 'border-sky-400/45',
    label: 'À vos marques...',
  },
  2: {
    colorHex: '#FBBF24',
    textClass: 'text-amber-400',
    glowClass: 'bg-amber-400/20',
    ringClass: 'border-amber-400/50',
    label: 'Prêts...',
  },
  1: {
    colorHex: '#34D399',
    textClass: 'text-emerald-400',
    glowClass: 'bg-emerald-400/25',
    ringClass: 'border-emerald-400/55',
    label: 'C’est parti !',
  },
};

const DEFAULT_TITLE = 'Le Quiz — Quiz multijoueur en direct';

export function CountdownView({ room }: CountdownViewProps) {
  const clockOffsetRef = useRef(0);
  const lastStepPlayedRef = useRef<number | null>(null);
  const [nowMs, setNowMs] = useState(() => Date.now());

  useEffect(() => {
    clockOffsetRef.current = room.serverTime - Date.now();
  }, [room.serverTime]);

  useEffect(() => {
    const id = setInterval(() => {
      setNowMs(Date.now() + clockOffsetRef.current);
    }, 30);
    return () => clearInterval(id);
  }, []);

  const remainingMs = useMemo(() => {
    if (!room.countdownEndsAt) return 3000;
    return Math.max(0, room.countdownEndsAt - nowMs);
  }, [room.countdownEndsAt, nowMs]);

  const currentStep = Math.max(1, Math.min(3, Math.ceil(remainingMs / 1000)));
  const progressRatio = Math.max(0, Math.min(1, remainingMs / 3000));

  useEffect(() => {
    if (lastStepPlayedRef.current !== currentStep) {
      lastStepPlayedRef.current = currentStep;
      soundFx.playCountdownTick(currentStep);
      document.title = `(${currentStep}) La partie commence ! — Le Quiz`;
      if (typeof navigator !== 'undefined' && typeof navigator.vibrate === 'function') {
        navigator.vibrate(45);
      }
    }
  }, [currentStep]);

  useEffect(() => {
    return () => {
      document.title = DEFAULT_TITLE;
    };
  }, []);

  const style = STEP_STYLES[currentStep] ?? STEP_STYLES[1];
  const radius = 104;
  const circumference = 2 * Math.PI * radius;
  const dashOffset = circumference * (1 - progressRatio);
  const connectedCount =
    room.connectedPlayersCount ?? room.players.filter((p) => p.connected).length;

  const isStreamerMode = room.mode === 'streamer';

  return (
    <main className="relative z-10 mx-auto flex w-full max-w-3xl flex-1 flex-col items-center justify-center px-3.5 py-6 text-center sm:px-4 sm:py-10">
      <motion.div
        initial={{ opacity: 0, y: 12 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 0.25, ease: [0.16, 1, 0.3, 1] }}
        className="flex flex-col items-center"
      >
        <span
          className={`font-mono text-xs font-bold uppercase tracking-[0.24em] ${
            isStreamerMode ? 'text-purple-300' : 'text-slate-400'
          }`}
        >
          {isStreamerMode
            ? `Mode Streamer · #${room.streamerChannel}`
            : 'Lancement de la partie'}
        </span>

        {/* Big Animated Countdown Stage */}
        <div className="relative my-6 flex h-52 w-52 items-center justify-center sm:my-8 sm:h-72 sm:w-72">
          {/* Dynamic ambient glow behind ring */}
          <motion.div
            key={`glow-${currentStep}`}
            initial={{ scale: 0.85, opacity: 0.45 }}
            animate={{ scale: 1.08, opacity: 1 }}
            transition={{ duration: 0.45, ease: 'easeOut' }}
            className={`absolute inset-6 rounded-full blur-3xl transition-colors duration-300 ${style.glowClass}`}
          />

          {/* Expanding shockwave pulse per second */}
          <AnimatePresence>
            <motion.span
              key={`pulse-${currentStep}`}
              initial={{ scale: 0.82, opacity: 0.75 }}
              animate={{ scale: 1.28, opacity: 0 }}
              exit={{ opacity: 0 }}
              transition={{ duration: 0.75, ease: [0.16, 1, 0.3, 1] }}
              className={`pointer-events-none absolute inset-3 rounded-full border-2 ${style.ringClass}`}
            />
          </AnimatePresence>

          {/* Outer SVG Countdown Ring */}
          <svg
            className="absolute inset-0 h-full w-full -rotate-90"
            viewBox="0 0 240 240"
            aria-hidden="true"
          >
            <circle
              cx="120"
              cy="120"
              r={radius}
              fill="rgba(9, 12, 21, 0.72)"
              stroke="rgba(255, 255, 255, 0.08)"
              strokeWidth="8"
            />
            <circle
              cx="120"
              cy="120"
              r={radius}
              fill="none"
              stroke={style.colorHex}
              strokeWidth="8"
              strokeLinecap="round"
              strokeDasharray={circumference}
              strokeDashoffset={dashOffset}
              style={{ transition: 'stroke 220ms ease' }}
            />
          </svg>

          {/* Animated Giant Digit */}
          <div className="relative flex h-32 w-32 items-center justify-center overflow-hidden sm:h-40 sm:w-40">
            <AnimatePresence mode="popLayout" initial={false}>
              <motion.span
                key={currentStep}
                initial={{ scale: 1.65, opacity: 0, y: -22, filter: 'blur(8px)' }}
                animate={{ scale: 1, opacity: 1, y: 0, filter: 'blur(0px)' }}
                exit={{ scale: 0.55, opacity: 0, y: 22, filter: 'blur(8px)' }}
                transition={{
                  duration: 0.32,
                  ease: [0.16, 1, 0.3, 1],
                }}
                className={`select-none font-display text-[5.5rem] font-extrabold leading-none tabular-nums sm:text-[8.5rem] ${style.textClass}`}
              >
                {currentStep}
              </motion.span>
            </AnimatePresence>
          </div>
        </div>

        {/* Dynamic Sub-Caption */}
        <AnimatePresence mode="wait">
          <motion.p
            key={`label-${currentStep}`}
            initial={{ opacity: 0, y: 6 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -6 }}
            transition={{ duration: 0.18 }}
            className="font-display text-xl font-extrabold text-white sm:text-3xl"
          >
            {style.label}
          </motion.p>
        </AnimatePresence>

        <p className="mt-2.5 text-xs text-slate-400 tabular-nums sm:mt-3 sm:text-sm">
          {room.totalQuestions} question{room.totalQuestions > 1 ? 's' : ''}
          <span aria-hidden="true" className="mx-2 text-slate-600">·</span>
          {connectedCount}{' '}
          {isStreamerMode
            ? `participant${connectedCount > 1 ? 's' : ''} prêt${connectedCount > 1 ? 's' : ''}`
            : `joueur${connectedCount > 1 ? 's' : ''} prêt${connectedCount > 1 ? 's' : ''}`}
        </p>
      </motion.div>
    </main>
  );
}
