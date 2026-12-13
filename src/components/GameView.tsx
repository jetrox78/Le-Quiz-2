import { ArrowRight, Check, CheckCircle2, Crown, EyeOff, Flame, Lock, Radio, Send, SkipForward, Timer, X, XCircle, Zap } from 'lucide-react';
import { motion } from 'motion/react';
import React, { useEffect, useMemo, useRef, useState } from 'react';
import type { RoomStatePayload } from '../shared/types.ts';
import { soundFx } from '../utils/soundFx.ts';
import { LeaderboardPanel } from './LeaderboardPanel.tsx';
import { QuestionMedia } from './QuestionMedia.tsx';

interface GameViewProps {
  room: RoomStatePayload;
  currentPlayerId: string;
  isHost: boolean;
  onSubmitAnswer: (payload: { optionIndex?: number; freeText?: string }) => void;
  onNextQuestion: () => void;
  onCloseQuestion: () => void;
  onSkipQuestion: () => void;
  onOverrideAnswer: (targetPlayerId: string, isCorrect: boolean) => void;
}

const OPTION_LABELS = ['A', 'B', 'C', 'D'];
const OPTION_ACCENTS = [
  'border-sky-500/35 hover:border-sky-400 hover:bg-sky-500/12',
  'border-emerald-500/35 hover:border-emerald-400 hover:bg-emerald-500/12',
  'border-amber-500/35 hover:border-amber-400 hover:bg-amber-500/12',
  'border-rose-500/35 hover:border-rose-400 hover:bg-rose-500/12',
];

function formatChrono(ms?: number): string {
  if (typeof ms !== 'number' || !Number.isFinite(ms)) return '—';
  return `${(ms / 1000).toFixed(2)}s`;
}

function getFallbackAvatarSrc(seed: string): string {
  return `/api/media/avatar/${encodeURIComponent(seed.trim().toLowerCase() || 'viewer')}.svg`;
}

export function GameView({
  room,
  currentPlayerId,
  isHost,
  onSubmitAnswer,
  onNextQuestion,
  onCloseQuestion,
  onSkipQuestion,
  onOverrideAnswer,
}: GameViewProps) {
  const question = room.currentQuestion;
  const reveal = room.reveal;
  const me = room.players.find((p) => p.id === currentPlayerId);

  const [selectedOption, setSelectedOption] = useState<number | null>(null);
  const [freeDraft, setFreeDraft] = useState('');
  const [submittedFreeText, setSubmittedFreeText] = useState<string | null>(null);
  const [skipping, setSkipping] = useState(false);
  const [nowMs, setNowMs] = useState(() => Date.now());
  const clockOffsetRef = useRef(0);
  const lastSecondTickRef = useRef<number | null>(null);
  const revealedQuestionIdRef = useRef<string | null>(null);

  useEffect(() => {
    clockOffsetRef.current = room.serverTime - Date.now();
  }, [room.serverTime]);

  useEffect(() => {
    if (!question) return;
    setSelectedOption(null);
    setFreeDraft('');
    setSubmittedFreeText(null);
    setSkipping(false);
    lastSecondTickRef.current = null;
    if (room.phase === 'QUESTION') {
      soundFx.playQuestionStart();
    }
  }, [question?.id]);

  useEffect(() => {
    if (room.phase === 'REVEAL' && reveal && revealedQuestionIdRef.current !== reveal.questionId) {
      revealedQuestionIdRef.current = reveal.questionId;
      const myRes = reveal.playerResults.find((r) => r.playerId === currentPlayerId);
      if (myRes?.isCorrect) {
        soundFx.playCorrect();
      } else {
        soundFx.playWrong();
      }
    }
  }, [room.phase, reveal, currentPlayerId]);

  useEffect(() => {
    const interval = setInterval(() => {
      setNowMs(Date.now() + clockOffsetRef.current);
    }, 80);
    return () => clearInterval(interval);
  }, []);

  const remainingMs = useMemo(() => {
    if (room.phase === 'QUESTION' && room.questionEndsAt) {
      return Math.max(0, room.questionEndsAt - nowMs);
    }
    if (room.phase === 'REVEAL' && reveal?.autoAdvanceAt) {
      return Math.max(0, reveal.autoAdvanceAt - nowMs);
    }
    return 0;
  }, [room.phase, room.questionEndsAt, reveal?.autoAdvanceAt, nowMs]);

  const remainingSec = Math.ceil(remainingMs / 1000);
  const totalQuestionMs =
    room.questionEndsAt && room.questionStartedAt
      ? Math.max(1000, room.questionEndsAt - room.questionStartedAt)
      : room.settings.timePerQuestion * 1000;
  const timerRatio =
    room.phase === 'QUESTION' && totalQuestionMs > 0
      ? Math.max(0, Math.min(1, remainingMs / totalQuestionMs))
      : 0;

  useEffect(() => {
    if (room.phase !== 'QUESTION' || me?.hasAnsweredCurrent) return;
    if (remainingSec > 0 && remainingSec <= 3 && lastSecondTickRef.current !== remainingSec) {
      lastSecondTickRef.current = remainingSec;
      soundFx.playTick(true);
    }
  }, [room.phase, remainingSec, me?.hasAnsweredCurrent]);

  useEffect(() => {
    if (
      room.phase !== 'QUESTION' ||
      question?.answerMode !== 'qcm' ||
      me?.hasAnsweredCurrent ||
      selectedOption !== null
    ) {
      return;
    }

    const onKeyDown = (e: KeyboardEvent) => {
      if (e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement) return;
      const key = e.key.toUpperCase();
      const map: Record<string, number> = { '1': 0, A: 0, '2': 1, B: 1, '3': 2, C: 2, '4': 3, D: 3 };
      const idx = map[key];
      if (idx !== undefined && question.options && idx < question.options.length) {
        setSelectedOption(idx);
        onSubmitAnswer({ optionIndex: idx });
      }
    };

    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [room.phase, question, me?.hasAnsweredCurrent, selectedOption, onSubmitAnswer]);

  if (!question) return null;

  const isStreamerMode = room.mode === 'streamer';
  const hideChoiceLive = isStreamerMode && room.settings.hideStreamerChoice !== false;
  const hasAnswered = Boolean(me?.hasAnsweredCurrent) || selectedOption !== null || submittedFreeText !== null;
  const connectedCount = room.connectedPlayersCount ?? room.players.filter((p) => p.connected).length;
  const answeredCount = room.answeredPlayersCount ?? room.players.filter((p) => p.hasAnsweredCurrent).length;
  const totalQcmVotes =
    reveal?.optionCounts?.reduce((sum, count) => sum + count, 0) ?? 0;

  const handleChooseOption = (idx: number) => {
    if (room.phase !== 'QUESTION' || hasAnswered) return;
    setSelectedOption(idx);
    onSubmitAnswer({ optionIndex: idx });
  };

  const handleSubmitFree = (e: React.FormEvent) => {
    e.preventDefault();
    if (room.phase !== 'QUESTION' || hasAnswered) return;
    const trimmed = freeDraft.trim();
    if (!trimmed) return;
    setSubmittedFreeText(trimmed);
    onSubmitAnswer({ freeText: trimmed });
  };

  const handleSkip = () => {
    if (!isHost || room.phase !== 'QUESTION' || skipping || room.canSkipQuestion === false) {
      return;
    }
    setSkipping(true);
    onSkipQuestion();
  };

  const myRevealResult = reveal?.playerResults.find((r) => r.playerId === currentPlayerId);

  const { sortedRevealResults, speedRankMap } = useMemo(() => {
    if (!reveal) {
      return { sortedRevealResults: [], speedRankMap: new Map<string, number>() };
    }
    const compareBySpeed = (
      a: (typeof reveal.playerResults)[number],
      b: (typeof reveal.playerResults)[number],
    ) => {
      const aAnswered = typeof a.responseTimeMs === 'number';
      const bAnswered = typeof b.responseTimeMs === 'number';
      if (aAnswered !== bAnswered) return aAnswered ? -1 : 1;
      if (a.isCorrect !== b.isCorrect) return a.isCorrect ? -1 : 1;
      if (aAnswered && bAnswered && a.responseTimeMs! !== b.responseTimeMs!) {
        return a.responseTimeMs! - b.responseTimeMs!;
      }
      return b.totalScore - a.totalScore;
    };

    const globallyRanked = [...reveal.playerResults].sort(compareBySpeed);
    const rankMap = new Map<string, number>();
    let speedCounter = 0;
    for (const item of globallyRanked) {
      if (typeof item.responseTimeMs === 'number') {
        speedCounter += 1;
        rankMap.set(item.playerId, speedCounter);
      }
    }

    const mine = globallyRanked.filter((r) => r.playerId === currentPlayerId);
    const others = globallyRanked.filter((r) => r.playerId !== currentPlayerId);
    return {
      sortedRevealResults: [...mine, ...others],
      speedRankMap: rankMap,
    };
  }, [reveal, currentPlayerId]);

  const fastest = reveal?.fastestResponder ?? null;
  const ringCircumference = 2 * Math.PI * 18;
  const ringOffset = ringCircumference * (1 - timerRatio);

  return (
    <main className="relative z-10 mx-auto w-full min-w-0 max-w-6xl flex-1 px-3.5 py-4 sm:px-6 sm:py-6 lg:py-8">
      {/* Streamer Studio Live Banner */}
      {isStreamerMode && (
        <div className="streamer-surface mb-3.5 flex flex-col gap-2.5 rounded-2xl px-4 py-3 sm:mb-4 sm:flex-row sm:items-center sm:justify-between sm:px-5">
          <div className="min-w-0 space-y-1">
            <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs">
              <span className="inline-flex items-center gap-1.5 font-mono font-bold tracking-wider text-purple-300">
                <Radio className="h-3.5 w-3.5 animate-pulse text-purple-300" />
                <span>#{room.streamerChannel}</span>
              </span>
              {room.isTwitchTestSim && (
                <>
                  <span aria-hidden="true" className="text-purple-300/35">·</span>
                  <span className="font-mono font-semibold text-emerald-300">
                    Chat test (100 bots)
                  </span>
                </>
              )}
              <span aria-hidden="true" className="text-purple-300/35">·</span>
              <span className="inline-flex items-center gap-1 text-purple-200/85">
                {hideChoiceLive ? (
                  <>
                    <EyeOff className="h-3 w-3 shrink-0" />
                    <span>Votre réponse est masquée à l’écran</span>
                  </>
                ) : (
                  <span>Votre réponse est visible à l’écran</span>
                )}
              </span>
            </div>

            <p className="text-xs font-medium text-white sm:text-sm">
              {question.answerMode === 'qcm' ? (
                <>
                  Viewers : répondez dans le chat avec{' '}
                  <strong className="font-mono text-purple-300">A, B, C ou D</strong>
                </>
              ) : (
                <>Viewers : écrivez votre réponse directement dans le chat</>
              )}
            </p>
          </div>

          <div className="flex shrink-0 items-center justify-between gap-3 sm:justify-end">
            <span className="font-mono text-xs font-bold tabular-nums text-purple-200 whitespace-nowrap">
              {answeredCount} réponse{answeredCount > 1 ? 's' : ''}
            </span>
            {isHost && room.phase === 'QUESTION' && (
              <button
                type="button"
                onClick={onCloseQuestion}
                className="inline-flex min-h-[38px] items-center gap-1.5 rounded-xl border border-purple-400/45 bg-purple-500/20 px-3.5 py-1.5 text-xs font-bold text-purple-100 hover:bg-purple-500/35 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
              >
                <Lock className="h-3.5 w-3.5" />
                <span>Clôturer la manche</span>
              </button>
            )}
          </div>
        </div>
      )}

      {/* Top Question HUD */}
      <div className="mb-3.5 flex items-center justify-between gap-2.5 sm:mb-5 sm:gap-4">
        <div
          className={`${
            isStreamerMode ? 'streamer-surface' : 'arcade-surface'
          } flex min-w-0 items-center gap-1.5 rounded-xl px-3 py-2 text-xs sm:gap-2.5 sm:px-4 sm:text-sm`}
        >
          <span
            className={`shrink-0 font-mono font-bold tabular-nums ${
              isStreamerMode ? 'text-purple-300' : 'text-amber-400'
            }`}
          >
            <span className="sm:hidden">Q{room.currentQuestionIndex + 1}/{room.totalQuestions}</span>
            <span className="hidden sm:inline">Question {room.currentQuestionIndex + 1}/{room.totalQuestions}</span>
          </span>
          <span aria-hidden="true" className="hidden text-slate-600 sm:inline">·</span>
          <span className="hidden font-medium text-slate-200 sm:inline">{question.theme}</span>
          <span aria-hidden="true" className="text-slate-600">·</span>
          <span className="truncate text-slate-300">{question.category}</span>
          {question.difficulty && (
            <>
              <span aria-hidden="true" className="text-slate-600">·</span>
              <span
                className={`shrink-0 rounded-md border px-1.5 py-0.5 font-mono text-[10px] font-bold uppercase tracking-wider sm:px-2 sm:text-[11px] ${
                  question.difficulty === 'facile'
                    ? 'border-emerald-400/35 bg-emerald-500/15 text-emerald-300'
                    : question.difficulty === 'difficile'
                      ? 'border-rose-400/35 bg-rose-500/15 text-rose-300'
                      : 'border-amber-400/35 bg-amber-400/15 text-amber-300'
                }`}
              >
                {question.difficulty === 'facile'
                  ? 'Facile'
                  : question.difficulty === 'difficile'
                    ? 'Difficile'
                    : 'Moyen'}
              </span>
            </>
          )}
          <span aria-hidden="true" className="hidden text-slate-600 sm:inline">·</span>
          <span className="hidden shrink-0 text-xs text-slate-400 sm:inline">
            {question.answerMode === 'qcm' ? 'QCM' : 'Réponse libre'}
          </span>
        </div>

        <div className="flex shrink-0 items-center gap-2 sm:gap-3">
          {!isStreamerMode && (
            <span className="font-mono text-[11px] tabular-nums text-slate-300 sm:text-xs">
              {answeredCount}/{connectedCount}
              <span className="hidden sm:inline"> réponses</span>
            </span>
          )}

          {isHost && room.phase === 'QUESTION' && (
            <button
              type="button"
              disabled={skipping || room.canSkipQuestion === false}
              onClick={handleSkip}
              aria-label="Passer cette question"
              title={
                room.canSkipQuestion === false
                  ? 'Aucune autre question disponible pour remplacer celle-ci'
                  : 'Passer cette question et en piocher une autre'
              }
              className="group inline-flex h-9 shrink-0 items-center gap-1.5 rounded-xl border border-white/10 bg-white/[0.04] px-2.5 text-xs font-medium text-slate-400 backdrop-blur-sm transition-all hover:border-white/25 hover:bg-white/[0.09] hover:text-white disabled:cursor-not-allowed disabled:opacity-35 cursor-pointer sm:h-10 sm:px-3"
            >
              <SkipForward className="h-3.5 w-3.5 shrink-0 transition-transform group-hover:translate-x-0.5" />
              <span className="hidden sm:inline">Passer</span>
            </button>
          )}

          {room.phase === 'QUESTION' && (
            <div
              className={`${
                isStreamerMode ? 'streamer-surface' : 'arcade-surface'
              } flex items-center gap-2 rounded-xl px-2.5 py-1.5 sm:gap-2.5 sm:px-3.5`}
            >
              <svg className="h-8 w-8 -rotate-90 sm:h-10 sm:w-10" viewBox="0 0 44 44" aria-hidden="true">
                <circle
                  cx="22"
                  cy="22"
                  r="18"
                  fill="none"
                  stroke="rgba(255,255,255,0.1)"
                  strokeWidth="3.5"
                />
                <circle
                  cx="22"
                  cy="22"
                  r="18"
                  fill="none"
                  stroke={
                    remainingSec <= 5
                      ? '#F43F5E'
                      : isStreamerMode
                        ? '#A855F7'
                        : '#FBBF24'
                  }
                  strokeWidth="3.5"
                  strokeLinecap="round"
                  strokeDasharray={ringCircumference}
                  strokeDashoffset={ringOffset}
                  className="transition-[stroke-dashoffset] duration-100"
                />
              </svg>
              <span
                className={`font-mono text-base font-extrabold tabular-nums sm:text-xl ${
                  remainingSec <= 5 ? 'text-rose-400' : 'text-white'
                }`}
              >
                {remainingSec}s
              </span>
            </div>
          )}
        </div>
      </div>

      {/* Timer Bar */}
      {room.phase === 'QUESTION' && (
        <div className="mb-4 h-1.5 w-full overflow-hidden rounded-full bg-white/10 sm:mb-6">
          <div
            className={`h-full w-full origin-left transition-transform duration-100 ${
              remainingSec <= 5
                ? 'bg-rose-500'
                : isStreamerMode
                  ? 'bg-purple-500'
                  : 'bg-amber-400'
            }`}
            style={{ transform: `scaleX(${timerRatio})` }}
          />
        </div>
      )}

      <div className="grid grid-cols-1 gap-4 sm:gap-6 lg:grid-cols-12">
        {/* Left: Question Stage (8 cols) */}
        <section className="min-w-0 space-y-4 sm:space-y-5 lg:col-span-8">
          <motion.div
            key={question.id}
            initial={{ opacity: 0, y: 10, scale: 0.99 }}
            animate={
              room.phase === 'REVEAL' && myRevealResult
                ? myRevealResult.isCorrect
                  ? { opacity: 1, y: 0, scale: [1, 1.015, 1], x: 0 }
                  : { opacity: 1, y: 0, scale: 1, x: [0, -7, 7, -5, 5, 0] }
                : { opacity: 1, y: 0, scale: 1, x: 0 }
            }
            transition={{ duration: room.phase === 'REVEAL' ? 0.34 : 0.24, ease: [0.16, 1, 0.3, 1] }}
            className={`${
              isStreamerMode ? 'streamer-surface' : 'arcade-surface'
            } min-w-0 rounded-2xl p-4 sm:p-7 transition-colors duration-300 ${
              room.phase === 'REVEAL' && myRevealResult
                ? myRevealResult.isCorrect
                  ? 'border-emerald-400/45'
                  : 'border-rose-500/45'
                : ''
            }`}
          >
            <h1 className="font-display text-lg font-bold leading-snug text-white break-words sm:text-2xl [text-wrap:balance]">
              {question.prompt}
            </h1>

            {question.mediaType !== 'none' && question.mediaUrl && (
              <div className="mt-4 sm:mt-5">
                <QuestionMedia
                  questionId={question.id}
                  mediaType={question.mediaType}
                  mediaUrl={question.mediaUrl}
                  streamerMode={isStreamerMode}
                />
              </div>
            )}

            {/* QCM Options */}
            {question.answerMode === 'qcm' && question.options && (
              <div className="mt-4 grid grid-cols-1 gap-2.5 sm:mt-6 sm:grid-cols-2 sm:gap-3.5">
                {question.options.map((opt, idx) => {
                  const isSelected = selectedOption === idx;
                  const showSelectedLive = isSelected && !hideChoiceLive;
                  const isCorrect = room.phase === 'REVEAL' && reveal?.correctIndex === idx;
                  const isWrongSelected =
                    room.phase === 'REVEAL' && isSelected && reveal?.correctIndex !== idx;
                  const optionVotes =
                    room.phase === 'REVEAL' && reveal?.optionCounts
                      ? reveal.optionCounts[idx] ?? 0
                      : 0;
                  const optionPct =
                    room.phase === 'REVEAL' && totalQcmVotes > 0
                      ? Math.round((optionVotes / totalQcmVotes) * 100)
                      : 0;

                  let stateStyle = `border-white/10 bg-[#070A10]/80 text-slate-100 shadow-[0_4px_0_rgba(255,255,255,0.06)] ${
                    !hasAnswered && room.phase === 'QUESTION' ? OPTION_ACCENTS[idx % 4] : ''
                  }`;

                  if (room.phase === 'QUESTION' && showSelectedLive) {
                    stateStyle = 'border-amber-400 bg-amber-400/20 text-amber-100 shadow-[0_4px_0_rgba(251,191,36,0.3)]';
                  } else if (isCorrect) {
                    stateStyle = 'border-emerald-400 bg-emerald-500/20 text-emerald-100 shadow-[0_4px_0_rgba(16,185,129,0.3)]';
                  } else if (isWrongSelected) {
                    stateStyle = 'border-rose-500 bg-rose-500/20 text-rose-200';
                  } else if (room.phase === 'REVEAL') {
                    stateStyle = 'border-white/5 bg-[#070A10]/45 text-slate-400';
                  }

                  return (
                    <motion.button
                      key={idx}
                      type="button"
                      disabled={room.phase !== 'QUESTION' || hasAnswered}
                      onClick={() => handleChooseOption(idx)}
                      whileHover={room.phase === 'QUESTION' && !hasAnswered ? { y: -2 } : undefined}
                      whileTap={room.phase === 'QUESTION' && !hasAnswered ? { y: 2, scale: 0.99 } : undefined}
                      className={`relative flex min-h-[52px] flex-col justify-center overflow-hidden rounded-xl border px-3.5 py-3.5 text-left transition-colors sm:px-4 sm:py-4 ${stateStyle} ${
                        room.phase === 'QUESTION' && !hasAnswered ? 'cursor-pointer' : 'cursor-default'
                      }`}
                    >
                      {room.phase === 'REVEAL' && isStreamerMode && totalQcmVotes > 0 && (
                        <div
                          aria-hidden="true"
                          className={`pointer-events-none absolute inset-y-0 left-0 transition-all duration-500 ${
                            isCorrect ? 'bg-emerald-400/15' : 'bg-purple-500/12'
                          }`}
                          style={{ width: `${optionPct}%` }}
                        />
                      )}

                      <div className="relative z-10 flex w-full items-center justify-between gap-3">
                        <div className="flex min-w-0 items-center gap-3 sm:gap-3.5">
                          <span
                            className={`flex h-8 w-8 shrink-0 items-center justify-center rounded-lg font-mono text-xs font-extrabold ${
                              isCorrect
                                ? 'bg-emerald-400 text-slate-950'
                                : isWrongSelected
                                  ? 'bg-rose-500 text-white'
                                  : showSelectedLive
                                    ? 'bg-amber-400 text-slate-950'
                                    : 'bg-white/10 text-slate-200'
                            }`}
                          >
                            {OPTION_LABELS[idx] ?? idx + 1}
                          </span>
                          <span className="text-sm font-semibold sm:text-base break-words">
                            {opt}
                          </span>
                        </div>

                        <div className="flex shrink-0 items-center gap-2">
                          {room.phase === 'REVEAL' && isStreamerMode && totalQcmVotes > 0 && (
                            <span className="font-mono text-xs font-bold tabular-nums text-slate-300">
                              {optionPct}% ({optionVotes})
                            </span>
                          )}
                          {isCorrect && <CheckCircle2 className="h-5 w-5 shrink-0 text-emerald-400" />}
                          {isWrongSelected && <XCircle className="h-5 w-5 shrink-0 text-rose-400" />}
                        </div>
                      </div>
                    </motion.button>
                  );
                })}
              </div>
            )}

            {/* Free Text Input */}
            {question.answerMode === 'free' && (
              <div className="mt-4 sm:mt-6">
                {room.phase === 'QUESTION' && !hasAnswered && (
                  <form onSubmit={handleSubmitFree} className="flex flex-col gap-2.5 sm:flex-row sm:gap-3">
                    <input
                      type="text"
                      autoFocus
                      maxLength={140}
                      value={freeDraft}
                      onChange={(e) => setFreeDraft(e.target.value)}
                      placeholder="Tapez votre réponse ici..."
                      className="min-h-[48px] min-w-0 flex-1 rounded-xl border border-white/15 bg-[#070A10]/85 px-4 py-3 text-base text-white placeholder:text-slate-500 focus:border-amber-400 focus:outline-none"
                    />
                    <button
                      type="submit"
                      disabled={!freeDraft.trim()}
                      className={`${
                        isStreamerMode ? 'arcade-btn-twitch' : 'arcade-btn-amber'
                      } inline-flex min-h-[48px] w-full items-center justify-center gap-2 rounded-xl px-6 py-3 text-sm font-extrabold disabled:cursor-not-allowed disabled:opacity-45 whitespace-nowrap shrink-0 cursor-pointer sm:w-auto`}
                    >
                      <Send className="h-4 w-4" />
                      <span>Valider</span>
                    </button>
                  </form>
                )}

                {room.phase === 'QUESTION' && hasAnswered && (
                  hideChoiceLive ? (
                    <div className="flex items-center gap-2.5 rounded-xl border border-purple-400/35 bg-purple-500/12 px-4 py-3.5 text-sm text-purple-200">
                      <EyeOff className="h-4 w-4 shrink-0 text-purple-300" />
                      <span>
                        Réponse enregistrée et masquée pour le chat jusqu’à la révélation...
                      </span>
                    </div>
                  ) : (
                    <div className="rounded-xl border border-amber-400/35 bg-amber-400/12 px-4 py-3.5 text-sm text-amber-200">
                      Réponse envoyée : <strong className="text-white">{submittedFreeText ?? 'Enregistrée'}</strong> — en attente des autres joueurs...
                    </div>
                  )
                )}

                {room.phase === 'REVEAL' && reveal && (
                  <div className="rounded-xl border border-emerald-400/40 bg-emerald-500/12 px-4 py-3.5 sm:py-4">
                    <span className="block text-xs font-medium text-emerald-300/80">
                      Bonne réponse
                    </span>
                    <p className="mt-1 font-display text-lg font-bold text-emerald-300 sm:text-xl">
                      {reveal.correctAnswerDisplay}
                    </p>
                  </div>
                )}
              </div>
            )}

            {room.phase === 'QUESTION' && question.answerMode === 'qcm' && hasAnswered && (
              <p className={`mt-4 flex items-center justify-center gap-1.5 text-center text-xs ${hideChoiceLive ? 'text-purple-300' : 'text-slate-400'}`}>
                {hideChoiceLive && <EyeOff className="h-3.5 w-3.5 shrink-0" />}
                <span>
                  {hideChoiceLive
                    ? 'Réponse verrouillée et masquée à l’écran · Le chat continue de répondre'
                    : 'Réponse verrouillée · En attente des autres joueurs'}
                </span>
              </p>
            )}
          </motion.div>

          {/* Reveal Panel */}
          {room.phase === 'REVEAL' && reveal && (
            <motion.div
              initial={{ opacity: 0, y: 12 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ duration: 0.22 }}
              className={`${
                isStreamerMode ? 'streamer-surface' : 'arcade-surface'
              } space-y-4 rounded-2xl p-4 sm:space-y-5 sm:p-6`}
            >
              <div className="flex flex-col gap-3 border-b border-white/10 pb-4 sm:flex-row sm:flex-wrap sm:items-center sm:justify-between sm:gap-4">
                <div>
                  <div className="flex flex-wrap items-center gap-2">
                    {myRevealResult?.isCorrect ? (
                      <>
                        <span className="inline-flex items-center gap-1.5 font-display text-base font-bold text-emerald-400 sm:text-lg">
                          <CheckCircle2 className="h-5 w-5 shrink-0" />
                          Bonne réponse ! (+{myRevealResult.pointsEarned} pts)
                        </span>
                        {myRevealResult.streak >= 2 && (
                          <span className="inline-flex items-center gap-1 rounded-lg border border-amber-400/35 bg-amber-400/15 px-2 py-0.5 font-mono text-xs font-bold text-amber-300">
                            <Flame className="h-3.5 w-3.5" />
                            Série ×{myRevealResult.streak}
                          </span>
                        )}
                      </>
                    ) : (
                      <span className="inline-flex items-center gap-1.5 font-display text-base font-bold text-rose-400 sm:text-lg">
                        <XCircle className="h-5 w-5 shrink-0" />
                        Raté pour cette manche
                      </span>
                    )}
                  </div>
                  {reveal.explanation && (
                    <p className="mt-1.5 text-sm leading-relaxed text-slate-300">
                      {reveal.explanation}
                    </p>
                  )}
                </div>

                {room.settings.advanceMode === 'manual' ? (
                  isHost ? (
                    <button
                      type="button"
                      onClick={onNextQuestion}
                      className={`${
                        isStreamerMode ? 'arcade-btn-twitch' : 'arcade-btn-amber'
                      } inline-flex min-h-[46px] w-full items-center justify-center gap-2 rounded-xl px-5 py-3 text-sm font-extrabold whitespace-nowrap shrink-0 cursor-pointer sm:w-auto`}
                    >
                      <span>
                        {room.currentQuestionIndex + 1 >= room.totalQuestions
                          ? 'Voir le podium final'
                          : 'Question suivante'}
                      </span>
                      <ArrowRight className="h-4 w-4" />
                    </button>
                  ) : (
                    <span className="text-xs font-medium text-slate-400">
                      L’hôte va passer à la suite...
                    </span>
                  )
                ) : (
                  <span className="font-mono text-xs font-semibold tabular-nums text-amber-400">
                    Suite automatique dans {remainingSec}s
                  </span>
                )}
              </div>

              {/* Fastest Responder Glory Spotlight */}
              {fastest && (
                <motion.div
                  key={`fastest-${reveal.questionId}-${fastest.playerId}`}
                  initial={{ opacity: 0, scale: 0.96, y: 8 }}
                  animate={{ opacity: 1, scale: 1, y: 0 }}
                  transition={{ duration: 0.3, ease: [0.16, 1, 0.3, 1] }}
                  className="relative overflow-hidden rounded-2xl border border-purple-400/50 bg-gradient-to-r from-[#9146FF]/22 via-[#151029]/95 to-amber-500/15 p-4 shadow-[0_0_28px_rgba(145,70,255,0.18)] sm:p-5"
                >
                  <div className="flex flex-wrap items-center gap-2 text-xs font-bold tracking-wide text-amber-300">
                    <Zap className="h-3.5 w-3.5 shrink-0 fill-amber-300 text-amber-300" />
                    <span>
                      <strong className="text-white">{fastest.nickname}</strong> a répondu le plus vite cette manche
                    </span>
                  </div>

                  <div className="mt-3 flex flex-col gap-3.5 sm:flex-row sm:items-center sm:justify-between">
                    <div className="flex min-w-0 items-center gap-3.5 sm:gap-4">
                      <div className="relative shrink-0">
                        <img
                          src={fastest.avatarUrl || getFallbackAvatarSrc(fastest.twitchLogin || fastest.nickname)}
                          alt={fastest.nickname}
                          referrerPolicy="no-referrer"
                          onError={(e) => {
                            if (e.currentTarget.dataset.fallback) return;
                            e.currentTarget.dataset.fallback = '1';
                            e.currentTarget.src = getFallbackAvatarSrc(fastest.twitchLogin || fastest.nickname);
                          }}
                          className="h-14 w-14 rounded-2xl border-2 border-purple-400/75 object-cover shadow-lg sm:h-16 sm:w-16"
                        />
                        <span
                          aria-hidden="true"
                          className="absolute -bottom-1.5 -right-1.5 flex h-6 w-6 items-center justify-center rounded-lg border border-[#070A10] bg-amber-400 text-slate-950 shadow"
                        >
                          <Crown className="h-3.5 w-3.5 fill-current" />
                        </span>
                      </div>

                      <div className="min-w-0">
                        <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5">
                          <span className="truncate font-display text-lg font-extrabold text-white sm:text-xl">
                            {fastest.nickname}
                          </span>
                          {fastest.twitchLogin && (
                            <span className="font-mono text-xs font-semibold text-purple-300">
                              @{fastest.twitchLogin}
                            </span>
                          )}
                          {fastest.streak >= 2 && (
                            <span className="inline-flex items-center gap-0.5 rounded-md bg-amber-400/15 px-1.5 py-0.5 font-mono text-[11px] font-bold text-amber-300">
                              <Flame className="h-3 w-3" />
                              {fastest.streak}
                            </span>
                          )}
                        </div>

                        <p className="mt-1 truncate text-xs text-slate-200 sm:text-sm">
                          Réponse :{' '}
                          <strong className="font-semibold text-emerald-300">
                            {fastest.answerText}
                          </strong>
                        </p>
                      </div>
                    </div>

                    <div className="flex shrink-0 items-center justify-between gap-4 rounded-xl border border-white/10 bg-[#070A10]/70 px-4 py-2.5 sm:flex-col sm:items-end sm:justify-center sm:gap-0.5">
                      <div className="flex items-center gap-1.5 font-mono text-xl font-black tabular-nums text-amber-300 sm:text-2xl">
                        <Timer className="h-4 w-4 text-amber-400 sm:h-5 sm:w-5" />
                        <span>{formatChrono(fastest.responseTimeMs)}</span>
                      </div>
                      <span className="font-mono text-xs font-bold tabular-nums text-emerald-400">
                        +{fastest.pointsEarned} pts
                      </span>
                    </div>
                  </div>
                </motion.div>
              )}

              <div>
                <div className="flex items-center justify-between gap-2">
                  <h3 className="text-xs font-semibold uppercase tracking-wider text-slate-400">
                    {isStreamerMode ? 'Top du chat Twitch & vos réponses' : 'Réponses des joueurs'}
                  </h3>
                  <span className="font-mono text-[11px] text-slate-400 tabular-nums">
                    Trié par rapidité · {reveal.playerResults.filter((r) => typeof r.responseTimeMs === 'number').length} chrono{reveal.playerResults.filter((r) => typeof r.responseTimeMs === 'number').length > 1 ? 's' : ''}
                  </span>
                </div>

                <ul className="mt-3 max-h-[280px] space-y-2 overflow-y-auto pr-1 sm:max-h-[360px]">
                  {sortedRevealResults.map((res) => {
                    const isMe = res.playerId === currentPlayerId;
                    const speedRank = speedRankMap.get(res.playerId);
                    const hasTime = typeof res.responseTimeMs === 'number';
                    const avatarSrc = res.avatarUrl || (res.twitchLogin ? getFallbackAvatarSrc(res.twitchLogin) : null);

                    return (
                      <li
                        key={res.playerId}
                        className={`flex items-center justify-between gap-2.5 rounded-xl border bg-[#070A10]/75 px-3 py-2.5 text-xs sm:px-3.5 sm:text-sm ${
                          isMe
                            ? isStreamerMode
                              ? 'border-purple-400/60 bg-purple-500/10'
                              : 'border-sky-400/50 bg-sky-400/10'
                            : 'border-white/10'
                        }`}
                      >
                        <div className="flex min-w-0 items-center gap-2 sm:gap-2.5">
                          <span
                            className={`w-7 shrink-0 text-center font-mono text-[11px] font-extrabold tabular-nums ${
                              speedRank === 1 && res.isCorrect
                                ? 'text-amber-300'
                                : speedRank === 2 && res.isCorrect
                                  ? 'text-slate-200'
                                  : speedRank === 3 && res.isCorrect
                                    ? 'text-amber-500'
                                    : 'text-slate-500'
                            }`}
                          >
                            {speedRank ? `#${speedRank}` : '—'}
                          </span>

                          {avatarSrc && (
                            <img
                              src={avatarSrc}
                              alt=""
                              referrerPolicy="no-referrer"
                              onError={(e) => {
                                if (e.currentTarget.dataset.fallback) return;
                                e.currentTarget.dataset.fallback = '1';
                                e.currentTarget.src = getFallbackAvatarSrc(res.twitchLogin || res.nickname);
                              }}
                              className="h-6 w-6 shrink-0 rounded-lg border border-white/10 object-cover"
                            />
                          )}

                          {res.isCorrect ? (
                            <Check className="h-4 w-4 shrink-0 text-emerald-400" />
                          ) : (
                            <X className="h-4 w-4 shrink-0 text-rose-400" />
                          )}

                          <span className="max-w-[100px] shrink-0 truncate font-semibold text-white sm:max-w-none">
                            {res.nickname}
                          </span>
                          {isMe && (
                            <span
                              className={`shrink-0 rounded px-1.5 py-0.5 text-[10px] font-bold uppercase tracking-wide ${
                                isStreamerMode
                                  ? 'bg-purple-500/25 text-purple-200'
                                  : 'bg-sky-400/20 text-sky-300'
                              }`}
                            >
                              Vous
                            </span>
                          )}
                          <span className="text-slate-600">·</span>
                          <span className="min-w-0 truncate text-slate-300">{res.answerText}</span>
                        </div>

                        <div className="flex shrink-0 items-center gap-2 sm:gap-3">
                          {isHost && question.answerMode === 'free' && (
                            <button
                              type="button"
                              onClick={() => onOverrideAnswer(res.playerId, !res.isCorrect)}
                              className={`min-h-[32px] rounded-lg border px-2.5 py-1 text-xs font-semibold transition-colors cursor-pointer ${
                                res.isCorrect
                                  ? 'border-white/15 text-slate-400 hover:border-rose-500/50 hover:text-rose-300'
                                  : 'border-emerald-500/40 bg-emerald-500/15 text-emerald-300 hover:bg-emerald-500/25'
                              }`}
                            >
                              {res.isCorrect ? 'Annuler' : 'Accepter'}
                            </button>
                          )}

                          <span
                            className={`inline-flex items-center gap-1 font-mono text-xs tabular-nums ${
                              hasTime
                                ? res.isCorrect
                                  ? 'font-bold text-amber-300'
                                  : 'text-slate-400'
                                : 'text-slate-600'
                            }`}
                          >
                            {hasTime && <Timer className="h-3 w-3 opacity-75" />}
                            <span>{formatChrono(res.responseTimeMs)}</span>
                          </span>

                          <span
                            className={`w-12 text-right font-mono text-xs font-bold tabular-nums ${
                              res.isCorrect ? 'text-emerald-400' : 'text-slate-500'
                            }`}
                          >
                            +{res.pointsEarned}
                          </span>
                        </div>
                      </li>
                    );
                  })}
                </ul>
              </div>
            </motion.div>
          )}
        </section>

        {/* Right: Live Leaderboard (4 cols) */}
        <div className="min-w-0 lg:col-span-4">
          <LeaderboardPanel
            players={room.players}
            totalPlayersCount={room.totalPlayersCount ?? room.players.length}
            currentPlayerId={currentPlayerId}
            phase={room.phase}
            streamerMode={isStreamerMode}
          />
        </div>
      </div>
    </main>
  );
}
