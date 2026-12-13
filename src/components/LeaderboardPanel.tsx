import { Check, Flame, Trophy, X } from 'lucide-react';
import { motion } from 'motion/react';
import type { PlayerInfo, RoomPhase } from '../shared/types.ts';

interface LeaderboardPanelProps {
  players: PlayerInfo[];
  totalPlayersCount: number;
  currentPlayerId: string;
  phase: RoomPhase;
  streamerMode?: boolean;
}

export function LeaderboardPanel({
  players,
  totalPlayersCount,
  currentPlayerId,
  phase,
  streamerMode = false,
}: LeaderboardPanelProps) {
  const sorted = [...players].sort((a, b) => {
    const rankA = a.rank ?? 999999;
    const rankB = b.rank ?? 999999;
    if (rankA !== rankB) return rankA - rankB;
    if (b.score !== a.score) return b.score - a.score;
    return a.nickname.localeCompare(b.nickname);
  });

  const top10 = sorted.slice(0, 10);
  const myPlayer = sorted.find((p) => p.id === currentPlayerId) ?? null;
  const myRank = myPlayer?.rank ?? (sorted.findIndex((p) => p.id === currentPlayerId) + 1 || null);
  const isMeInTop10 = top10.some((p) => p.id === currentPlayerId);
  const useMotionLayout = top10.length <= 10;

  const renderPlayerRow = (player: PlayerInfo, rank: number, animateLayout: boolean) => {
    const isMe = player.id === currentPlayerId;
    const rowClass = `flex items-center justify-between gap-2.5 rounded-xl border px-3 py-2 sm:gap-3 sm:px-3.5 sm:py-2.5 ${
      isMe
        ? streamerMode
          ? 'border-purple-400/55 bg-purple-500/15'
          : 'border-sky-400/50 bg-sky-400/12'
        : 'border-white/10 bg-[#070A10]/75'
    } ${player.connected ? '' : 'opacity-45'}`;

    const content = (
      <>
        <div className="flex min-w-0 items-center gap-2.5 sm:gap-3">
          <span
            className={`w-6 text-center font-mono text-xs font-extrabold tabular-nums sm:w-7 sm:text-sm ${
              rank === 1
                ? 'text-amber-400'
                : rank === 2
                  ? 'text-slate-200'
                  : rank === 3
                    ? 'text-amber-600'
                    : 'text-slate-500'
            }`}
          >
            #{rank}
          </span>

          <div className="min-w-0">
            <div className="flex items-center gap-1.5">
              <span className="truncate text-sm font-semibold text-white">
                {player.nickname}
              </span>
              {player.streak >= 2 && (
                <span
                  title={`Série de ${player.streak} bonnes réponses`}
                  className="inline-flex items-center gap-0.5 font-mono text-[11px] font-bold text-amber-400"
                >
                  <Flame className="h-3 w-3" />
                  {player.streak}
                </span>
              )}
            </div>

            <div className="mt-0.5 flex items-center gap-2 text-[11px] text-slate-400">
              {phase === 'QUESTION' && (
                <span>
                  {player.hasAnsweredCurrent ? (
                    <span className="inline-flex items-center gap-1 text-emerald-400">
                      <Check className="h-3 w-3" /> A répondu
                    </span>
                  ) : (
                    'Réfléchit...'
                  )}
                </span>
              )}

              {phase === 'REVEAL' && player.lastAnswerCorrect !== null && (
                <span
                  className={`inline-flex items-center gap-1 ${
                    player.lastAnswerCorrect ? 'text-emerald-400' : 'text-rose-400'
                  }`}
                >
                  {player.lastAnswerCorrect ? (
                    <>
                      <Check className="h-3 w-3" /> +{player.lastDelta} pts
                    </>
                  ) : (
                    <>
                      <X className="h-3 w-3" /> 0 pt
                    </>
                  )}
                </span>
              )}
            </div>
          </div>
        </div>

        <span className="font-mono text-sm font-extrabold tabular-nums text-white shrink-0">
          {player.score.toLocaleString('fr-FR')}
        </span>
      </>
    );

    if (animateLayout) {
      return (
        <motion.li
          key={player.id}
          layout
          transition={{ duration: 0.25, ease: [0.16, 1, 0.3, 1] }}
          className={rowClass}
        >
          {content}
        </motion.li>
      );
    }

    return (
      <li key={player.id} className={rowClass}>
        {content}
      </li>
    );
  };

  return (
    <aside className={`${streamerMode ? 'streamer-surface' : 'arcade-surface'} rounded-2xl p-4 sm:p-5`}>
      <div className="flex items-center justify-between gap-2 border-b border-white/10 pb-3 sm:pb-3.5">
        <div className="flex min-w-0 items-center gap-2">
          <Trophy className={`h-4 w-4 shrink-0 ${streamerMode ? 'text-purple-300' : 'text-amber-400'}`} />
          <h2 className="truncate font-display text-sm font-bold text-white sm:text-base">
            {streamerMode ? 'Top 10 du Chat Twitch' : 'Top 10 en direct'}
          </h2>
        </div>
        <span className="shrink-0 font-mono text-xs tabular-nums text-slate-400">
          {totalPlayersCount}{' '}
          {streamerMode
            ? `participant${totalPlayersCount > 1 ? 's' : ''}`
            : `joueur${totalPlayersCount > 1 ? 's' : ''}`}
        </span>
      </div>

      <ol className="mt-3 space-y-1.5 sm:mt-3.5 sm:space-y-2">
        {top10.map((player, idx) =>
          renderPlayerRow(player, player.rank ?? idx + 1, useMotionLayout),
        )}
      </ol>

      {myPlayer && !isMeInTop10 && myRank && (
        <div className="mt-3 border-t border-dashed border-white/15 pt-3">
          <p className={`mb-1.5 text-[11px] font-semibold uppercase tracking-wider ${streamerMode ? 'text-purple-300' : 'text-sky-400'}`}>
            Votre position
          </p>
          <ul className="list-none">
            {renderPlayerRow(myPlayer, myRank, false)}
          </ul>
        </div>
      )}
    </aside>
  );
}
