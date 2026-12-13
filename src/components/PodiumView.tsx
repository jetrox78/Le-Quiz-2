import { Crown, RotateCcw, Trophy } from 'lucide-react';
import { motion } from 'motion/react';
import { useEffect, useRef } from 'react';
import type { RoomStatePayload } from '../shared/types.ts';
import { soundFx } from '../utils/soundFx.ts';

interface PodiumViewProps {
  room: RoomStatePayload;
  currentPlayerId: string;
  isHost: boolean;
  onPlayAgain: () => void;
}

export function PodiumView({ room, currentPlayerId, isHost, onPlayAgain }: PodiumViewProps) {
  const confettiRef = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    soundFx.playVictory();
  }, []);

  useEffect(() => {
    const canvas = confettiRef.current;
    if (!canvas) return;
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    canvas.width = window.innerWidth;
    canvas.height = window.innerHeight;

    const colors = ['#FBBF24', '#38BDF8', '#34D399', '#F43F5E', '#F8FAFC'];
    const pieces = Array.from({ length: 90 }, () => ({
      x: Math.random() * canvas.width,
      y: -20 - Math.random() * 280,
      vx: (Math.random() - 0.5) * 3.5,
      vy: 2.2 + Math.random() * 3.5,
      size: 5 + Math.random() * 6,
      rot: Math.random() * Math.PI * 2,
      vrot: (Math.random() - 0.5) * 0.14,
      color: colors[Math.floor(Math.random() * colors.length)],
      alpha: 0.95,
    }));

    let frame = 0;
    let animId = 0;
    const draw = () => {
      frame++;
      ctx.clearRect(0, 0, canvas.width, canvas.height);
      for (const p of pieces) {
        p.x += p.vx;
        p.y += p.vy;
        p.rot += p.vrot;
        if (frame > 130) p.alpha = Math.max(0, p.alpha - 0.015);
        ctx.save();
        ctx.globalAlpha = p.alpha;
        ctx.translate(p.x, p.y);
        ctx.rotate(p.rot);
        ctx.fillStyle = p.color;
        ctx.fillRect(-p.size / 2, -p.size / 4, p.size, p.size / 2);
        ctx.restore();
      }
      if (frame < 220) {
        animId = requestAnimationFrame(draw);
      } else {
        ctx.clearRect(0, 0, canvas.width, canvas.height);
      }
    };

    animId = requestAnimationFrame(draw);
    return () => cancelAnimationFrame(animId);
  }, []);

  const ranked = [...room.players].sort((a, b) => {
    const rankA = a.rank ?? 999999;
    const rankB = b.rank ?? 999999;
    if (rankA !== rankB) return rankA - rankB;
    if (b.score !== a.score) return b.score - a.score;
    return a.nickname.localeCompare(b.nickname);
  });
  const totalCount = room.totalPlayersCount ?? ranked.length;

  const isStreamerMode = room.mode === 'streamer';
  const first = ranked[0];
  const second = ranked[1];
  const third = ranked[2];
  const hostPlayer = room.players.find((p) => p.isHost);

  return (
    <main className="relative z-10 mx-auto w-full min-w-0 max-w-4xl flex-1 px-3.5 py-6 sm:px-6 sm:py-10">
      <canvas
        ref={confettiRef}
        className="pointer-events-none fixed inset-0 z-30 h-full w-full"
        aria-hidden="true"
      />

      <motion.div
        initial={{ opacity: 0, y: 12 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 0.28, ease: [0.16, 1, 0.3, 1] }}
        className="text-center"
      >
        <p
          className={`text-xs font-semibold uppercase tracking-widest ${
            isStreamerMode ? 'text-purple-300' : 'text-amber-400'
          }`}
        >
          {isStreamerMode
            ? `Mode Streamer · #${room.streamerChannel} · ${room.totalQuestions} questions`
            : `Fin de la partie · ${room.totalQuestions} questions`}
        </p>
        <h1 className="mt-2 font-display text-3xl font-extrabold text-white sm:text-5xl">
          {isStreamerMode ? 'Podium du Chat Twitch' : 'Podium final'}
        </h1>
      </motion.div>

      {/* Top 3 Pedestals */}
      <section className="mt-6 grid grid-cols-1 items-end gap-3 sm:mt-10 sm:grid-cols-3 sm:gap-4">
        <div className="order-2 min-w-0 sm:order-1">
          {second && (
            <motion.div
              initial={{ opacity: 0, y: 24 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ delay: 0.14, duration: 0.32, ease: [0.16, 1, 0.3, 1] }}
              className="arcade-surface rounded-2xl p-4 text-center sm:p-5"
            >
              <span className="font-mono text-xs font-bold text-slate-300">2E PLACE</span>
              <p className="mt-1.5 truncate font-display text-lg font-bold text-white sm:mt-2 sm:text-xl">
                {second.nickname}
              </p>
              <p className="mt-1 font-mono text-xl font-extrabold tabular-nums text-slate-200 sm:text-2xl">
                {second.score.toLocaleString('fr-FR')} pts
              </p>
            </motion.div>
          )}
        </div>

        <div className="order-1 min-w-0 sm:order-2">
          {first && (
            <motion.div
              initial={{ opacity: 0, y: 28, scale: 0.96 }}
              animate={{ opacity: 1, y: 0, scale: 1 }}
              transition={{ delay: 0.05, duration: 0.36, ease: [0.16, 1, 0.3, 1] }}
              className="arcade-surface rounded-2xl border-amber-400/60 bg-amber-400/10 p-5 text-center shadow-[0_0_50px_-14px_rgba(251,191,36,0.45)] sm:p-6 sm:pb-9"
            >
              <Crown className="mx-auto h-8 w-8 text-amber-400 sm:h-9 sm:w-9" />
              <span className="mt-1.5 block font-mono text-xs font-bold text-amber-400 sm:mt-2">
                VAINQUEUR
              </span>
              <p className="mt-1.5 truncate font-display text-xl font-extrabold text-white sm:mt-2 sm:text-2xl">
                {first.nickname}
              </p>
              <p className="mt-1 font-mono text-2xl font-extrabold tabular-nums text-amber-400 sm:text-3xl">
                {first.score.toLocaleString('fr-FR')} pts
              </p>
            </motion.div>
          )}
        </div>

        <div className="order-3 min-w-0">
          {third && (
            <motion.div
              initial={{ opacity: 0, y: 24 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ delay: 0.22, duration: 0.32, ease: [0.16, 1, 0.3, 1] }}
              className="arcade-surface rounded-2xl p-4 text-center sm:p-5"
            >
              <span className="font-mono text-xs font-bold text-amber-600">3E PLACE</span>
              <p className="mt-1.5 truncate font-display text-lg font-bold text-white sm:mt-2 sm:text-xl">
                {third.nickname}
              </p>
              <p className="mt-1 font-mono text-xl font-extrabold tabular-nums text-slate-200 sm:text-2xl">
                {third.score.toLocaleString('fr-FR')} pts
              </p>
            </motion.div>
          )}
        </div>
      </section>

      {/* Complete Standings */}
      <section className={`${isStreamerMode ? 'streamer-surface' : 'arcade-surface'} mt-6 rounded-2xl p-4 sm:mt-8 sm:p-6`}>
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-white/10 pb-3 sm:pb-3.5">
          <div className="flex items-center gap-2">
            <Trophy className={`h-4 w-4 ${isStreamerMode ? 'text-purple-300' : 'text-amber-400'}`} />
            <h2 className="font-display text-base font-bold text-white">
              {isStreamerMode ? 'Top du Chat Twitch' : 'Classement complet'}
            </h2>
          </div>
          {(() => {
            const me = ranked.find((p) => p.id === currentPlayerId);
            const myRank = me?.rank ?? (ranked.findIndex((p) => p.id === currentPlayerId) + 1 || null);
            if (!myRank) return null;
            return (
              <span className={`font-mono text-xs font-bold tabular-nums ${isStreamerMode ? 'text-purple-300' : 'text-sky-400'}`}>
                Votre rang : #{myRank} / {totalCount}
              </span>
            );
          })()}
        </div>

        <ol className="mt-3.5 max-h-[340px] space-y-2 overflow-y-auto pr-1 sm:mt-4 sm:max-h-[420px]">
          {ranked.map((player, idx) => {
            const isMe = player.id === currentPlayerId;
            const displayRank = player.rank ?? idx + 1;
            return (
              <li
                key={player.id}
                className={`flex items-center justify-between gap-2 rounded-xl border px-3.5 py-2.5 sm:px-4 sm:py-3 ${
                  isMe
                    ? isStreamerMode
                      ? 'border-purple-400/55 bg-purple-500/15'
                      : 'border-sky-400/50 bg-sky-400/12'
                    : 'border-white/10 bg-[#070A10]/75'
                }`}
              >
                <div className="flex min-w-0 items-center gap-2.5 sm:gap-3">
                  <span className="w-7 shrink-0 font-mono text-xs font-bold tabular-nums text-slate-400 sm:w-8 sm:text-sm">
                    #{displayRank}
                  </span>
                  <span className="truncate text-sm font-semibold text-white">
                    {player.nickname}
                    {isMe ? ' (Vous)' : ''}
                  </span>
                </div>
                <span className={`shrink-0 font-mono text-sm font-extrabold tabular-nums ${isStreamerMode ? 'text-purple-300' : 'text-amber-400'}`}>
                  {player.score.toLocaleString('fr-FR')} pts
                </span>
              </li>
            );
          })}
        </ol>

        <div className="mt-5 border-t border-white/10 pt-4 text-center sm:mt-6 sm:pt-5">
          {isHost ? (
            <button
              type="button"
              onClick={onPlayAgain}
              className={`${
                isStreamerMode ? 'arcade-btn-twitch' : 'arcade-btn-amber'
              } inline-flex min-h-[48px] w-full items-center justify-center gap-2 rounded-xl px-6 py-3 text-sm font-extrabold cursor-pointer sm:w-auto`}
            >
              <RotateCcw className="h-4 w-4" />
              <span>{isStreamerMode ? 'Rejouer (retour au studio)' : 'Rejouer (retour au salon)'}</span>
            </button>
          ) : (
            <p className="text-sm text-slate-300">
              En attente que <strong className="text-amber-400">{hostPlayer?.nickname || 'l’hôte'}</strong> relance une partie...
            </p>
          )}
        </div>
      </section>
    </main>
  );
}
