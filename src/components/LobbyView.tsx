import {
  Bot,
  Check,
  Copy,
  Eye,
  EyeOff,
  Link2,
  MessageSquare,
  Minus,
  Play,
  Plus,
  Radio,
  SlidersHorizontal,
  Tv,
  UserMinus,
  Users,
} from 'lucide-react';
import { AnimatePresence, motion } from 'motion/react';
import { useEffect, useRef, useState } from 'react';
import { ALL_CATEGORIES, ALL_DIFFICULTIES, THEME_GROUPS } from '../shared/types.ts';
import type { QuestionDifficulty, RoomSettings, RoomStatePayload } from '../shared/types.ts';
import { LobbyChat } from './LobbyChat.tsx';
import { LobbySettingsView } from './LobbySettingsView.tsx';

interface LobbyViewProps {
  room: RoomStatePayload;
  currentPlayerId: string;
  isHost: boolean;
  onUpdateSettings: (partial: Partial<RoomSettings>) => void;
  onKickPlayer: (targetPlayerId: string) => void;
  onSendChat: (text: string) => void;
  onToggleTwitchSim: () => void;
  onStartGame: () => Promise<void>;
  startError: string | null;
}

const AVATAR_GRADIENTS = [
  'from-amber-400 to-orange-500 text-slate-950',
  'from-sky-400 to-indigo-500 text-slate-950',
  'from-emerald-400 to-teal-500 text-slate-950',
  'from-rose-400 to-pink-500 text-white',
  'from-violet-400 to-fuchsia-500 text-white',
  'from-cyan-400 to-blue-500 text-slate-950',
];

function getAvatarGradient(name: string): string {
  let hash = 0;
  for (let i = 0; i < name.length; i++) {
    hash = (hash * 31 + name.charCodeAt(i)) >>> 0;
  }
  return AVATAR_GRADIENTS[hash % AVATAR_GRADIENTS.length];
}

export function LobbyView({
  room,
  currentPlayerId,
  isHost,
  onUpdateSettings,
  onKickPlayer,
  onSendChat,
  onToggleTwitchSim,
  onStartGame,
  startError,
}: LobbyViewProps) {
  const [viewMode, setViewMode] = useState<'salon' | 'settings'>('salon');
  const [mobileTab, setMobileTab] = useState<'players' | 'chat'>('players');
  const [copiedCode, setCopiedCode] = useState(false);
  const [copiedLink, setCopiedLink] = useState(false);
  const [copiedViewerGuide, setCopiedViewerGuide] = useState(false);
  const [starting, setStarting] = useState(false);

  const [localSettings, setLocalSettings] = useState<RoomSettings>(room.settings);
  const [saveStatus, setSaveStatus] = useState<'idle' | 'saving' | 'saved'>('idle');
  const pendingPatchRef = useRef<Partial<RoomSettings>>({});
  const debounceTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const savedBadgeTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    if (!isHost || Object.keys(pendingPatchRef.current).length === 0) {
      setLocalSettings(room.settings);
    }
  }, [room.settings, isHost]);

  useEffect(() => {
    return () => {
      if (debounceTimerRef.current) clearTimeout(debounceTimerRef.current);
      if (savedBadgeTimerRef.current) clearTimeout(savedBadgeTimerRef.current);
    };
  }, []);

  const queueSettingsUpdate = (patch: Partial<RoomSettings>) => {
    if (!isHost || room.phase !== 'LOBBY') return;

    setLocalSettings((prev) => ({ ...prev, ...patch }));
    pendingPatchRef.current = { ...pendingPatchRef.current, ...patch };
    setSaveStatus('saving');

    if (debounceTimerRef.current) clearTimeout(debounceTimerRef.current);
    debounceTimerRef.current = setTimeout(() => {
      const toSend = pendingPatchRef.current;
      pendingPatchRef.current = {};
      onUpdateSettings(toSend);
      setSaveStatus('saved');
      if (savedBadgeTimerRef.current) clearTimeout(savedBadgeTimerRef.current);
      savedBadgeTimerRef.current = setTimeout(() => setSaveStatus('idle'), 1600);
    }, 180);
  };

  const shareUrl = `${window.location.origin}/?code=${room.code}`;
  const selectedSet = new Set(localSettings.selectedCategories);

  const handleCopyCode = async () => {
    try {
      await navigator.clipboard.writeText(room.code);
      setCopiedCode(true);
      setTimeout(() => setCopiedCode(false), 1800);
    } catch {
      // ignore
    }
  };

  const handleCopyLink = async () => {
    try {
      await navigator.clipboard.writeText(shareUrl);
      setCopiedLink(true);
      setTimeout(() => setCopiedLink(false), 1800);
    } catch {
      // ignore
    }
  };

  const viewerChatMessage =
    'Le Quiz va commencer ! Pour jouer, répondez directement dans le chat Twitch : envoyez A, B, C ou D pour les QCM, et votre réponse directement dans le chat pour les questions libres. Votre participation est enregistrée dès votre première réponse !';

  const handleCopyViewerGuide = async () => {
    try {
      await navigator.clipboard.writeText(viewerChatMessage);
      setCopiedViewerGuide(true);
      setTimeout(() => setCopiedViewerGuide(false), 2000);
    } catch {
      // ignore
    }
  };

  const handleStart = async () => {
    if (!isHost || starting) return;
    setStarting(true);
    try {
      await onStartGame();
    } finally {
      setStarting(false);
    }
  };

  const selectedDiffs = localSettings.selectedDifficulties ?? ALL_DIFFICULTIES;
  const difficultyLabels: Record<QuestionDifficulty, string> = {
    facile: 'Facile',
    moyen: 'Moyen',
    difficile: 'Difficile',
  };
  const difficultySummary =
    selectedDiffs.length === ALL_DIFFICULTIES.length
      ? 'Toutes difficultés'
      : selectedDiffs.length === 0
        ? 'Aucune difficulté'
        : selectedDiffs.map((d) => difficultyLabels[d]).join(' · ');

  const knownCatSet = new Set(ALL_CATEGORIES);
  const extraCustomCats = Object.keys(room.categoryCounts).filter((c) => !knownCatSet.has(c));
  const totalKnownCategories =
    THEME_GROUPS.reduce((acc, g) => acc + g.categories.length, 0) + extraCustomCats.length;

  const liveAvailableCount = room.availableQuestionsCount;
  const loadedQuestionCount = Math.min(localSettings.questionCount, liveAvailableCount);

  const isStreamerMode = room.mode === 'streamer';
  const hostPlayer = room.players.find((p) => p.isHost);
  const connectedCount =
    room.connectedPlayersCount ?? room.players.filter((p) => p.connected).length;
  const userMessagesCount = room.chat.filter((m) => !m.system).length;
  const twitchViewerCount = room.players.filter((p) => p.isTwitchViewer).length;
  const hideChoiceLive = localSettings.hideStreamerChoice !== false;

  return (
    <main className="relative z-10 mx-auto w-full min-w-0 max-w-6xl flex-1 px-3.5 py-4 sm:px-6 sm:py-6 lg:py-8">
      <AnimatePresence mode="wait">
        {viewMode === 'salon' ? (
          <motion.div
            key="lobby-salon"
            initial={{ opacity: 0, y: 10 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -8 }}
            transition={{ duration: 0.2, ease: [0.16, 1, 0.3, 1] }}
            className="w-full min-w-0 space-y-4 sm:space-y-5"
          >
            {/* FULL-WIDTH BANNER: STREAMER STUDIO OR NORMAL TICKET */}
            {isStreamerMode ? (
              <div className="space-y-4">
                {/* 1. STUDIO CONTROL HEADER + QUICK SETTINGS */}
                <section className="streamer-surface relative w-full overflow-hidden rounded-2xl p-4 sm:p-6">
                  <div className="flex flex-col gap-4 lg:flex-row lg:items-center lg:justify-between">
                    {/* Streamer Identity & Live IRC Status */}
                    <div className="flex min-w-0 items-center gap-3.5 sm:gap-4">
                      {room.streamerAvatarUrl ? (
                        <img
                          src={room.streamerAvatarUrl}
                          alt={room.streamerChannel || 'Streamer'}
                          referrerPolicy="no-referrer"
                          className="h-14 w-14 shrink-0 rounded-xl border border-purple-400/50 object-cover sm:h-16 sm:w-16"
                        />
                      ) : (
                        <div className="flex h-14 w-14 shrink-0 items-center justify-center rounded-xl bg-purple-600 font-display text-xl font-extrabold text-white sm:h-16 sm:w-16">
                          {(room.streamerChannel || 'TW').slice(0, 2).toUpperCase()}
                        </div>
                      )}

                      <div className="min-w-0">
                        <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1 text-xs">
                          <span className="inline-flex items-center gap-1.5 font-mono font-bold tracking-wider text-purple-300">
                            <Tv className="h-3.5 w-3.5 shrink-0" />
                            <span>Studio Streamer</span>
                          </span>
                          <span aria-hidden="true" className="text-purple-300/35">·</span>
                          <span
                            className={`inline-flex items-center gap-1.5 font-medium ${
                              room.twitchConnected ? 'text-emerald-300' : 'text-amber-300'
                            }`}
                          >
                            <Radio className="h-3.5 w-3.5 shrink-0 animate-pulse" />
                            <span>
                              {room.twitchConnected ? 'Chat IRC en direct' : 'Connexion IRC...'}
                            </span>
                          </span>
                        </div>

                        <h1 className="mt-1 truncate font-display text-2xl font-extrabold tracking-tight text-white sm:text-3xl">
                          #{room.streamerChannel}
                        </h1>

                        <p className="mt-0.5 truncate text-xs text-slate-300 tabular-nums">
                          {loadedQuestionCount} questions prêtes
                          <span aria-hidden="true" className="mx-1.5 text-slate-600">·</span>
                          {selectedSet.size}/{totalKnownCategories} catégories
                          <span aria-hidden="true" className="mx-1.5 text-slate-600">·</span>
                          {difficultySummary}
                          <span aria-hidden="true" className="mx-1.5 text-slate-600">·</span>
                          {saveStatus === 'saving'
                            ? 'Enregistrement...'
                            : saveStatus === 'saved'
                              ? 'Réglages enregistrés'
                              : room.twitchStatusText || 'Prêt pour le direct'}
                        </p>
                      </div>
                    </div>

                    {/* Primary Studio Actions */}
                    <div className="flex flex-col gap-2.5 sm:flex-row sm:flex-wrap sm:items-center shrink-0">
                      {isHost && (
                        <button
                          type="button"
                          onClick={onToggleTwitchSim}
                          aria-pressed={Boolean(room.isTwitchTestSim)}
                          title="Simuler des viewers Twitch dans le chat pour tester votre partie"
                          className={`inline-flex min-h-[46px] w-full items-center justify-center gap-2 rounded-xl border px-4 py-2.5 text-sm font-semibold transition-colors whitespace-nowrap shrink-0 cursor-pointer sm:w-auto ${
                            room.isTwitchTestSim
                              ? 'border-emerald-400/45 bg-emerald-500/15 text-emerald-200 hover:bg-emerald-500/25'
                              : 'border-white/15 bg-[#090B16]/75 text-slate-300 hover:border-purple-400/50 hover:text-white'
                          }`}
                        >
                          <Bot className="h-4 w-4 shrink-0" />
                          <span>
                            {room.isTwitchTestSim ? '100 Bots : Actifs' : 'Simuler 100 bots'}
                          </span>
                        </button>
                      )}

                      <button
                        type="button"
                        onClick={() => setViewMode('settings')}
                        className="inline-flex min-h-[46px] w-full items-center justify-center gap-2 rounded-xl border border-purple-400/30 bg-[#090B16]/75 px-4 py-2.5 text-sm font-semibold text-purple-100 hover:border-purple-400/65 hover:bg-purple-500/15 transition-colors whitespace-nowrap shrink-0 cursor-pointer sm:w-auto"
                      >
                        <SlidersHorizontal className="h-4 w-4 shrink-0 text-purple-300" />
                        <span>Catégories & réglages</span>
                      </button>

                      <button
                        type="button"
                        disabled={starting || loadedQuestionCount === 0}
                        onClick={handleStart}
                        className="arcade-btn-twitch inline-flex min-h-[48px] w-full items-center justify-center gap-2.5 rounded-xl px-6 py-3 text-sm font-extrabold disabled:cursor-not-allowed disabled:opacity-45 whitespace-nowrap shrink-0 cursor-pointer sm:w-auto"
                      >
                        <Play className="h-4 w-4 shrink-0 fill-current" />
                        <span>
                          {starting
                            ? 'Lancement...'
                            : `Lancer le Quiz (${loadedQuestionCount})`}
                        </span>
                      </button>
                    </div>
                  </div>

                  {/* Inline Quick Controls Strip */}
                  <div className="mt-5 grid grid-cols-1 gap-3 border-t border-white/10 pt-4 sm:grid-cols-2 lg:grid-cols-4">
                    {/* Question count */}
                    <div className="flex items-center justify-between gap-2 rounded-xl border border-white/10 bg-[#070A10]/70 px-3.5 py-2.5">
                      <div className="min-w-0">
                        <span className="block text-xs font-semibold text-slate-300">Questions</span>
                        <span className="font-mono text-xs tabular-nums text-purple-300">
                          {liveAvailableCount} dispo
                        </span>
                      </div>
                      <div className="flex shrink-0 items-center gap-1.5">
                        <button
                          type="button"
                          disabled={localSettings.questionCount <= 1}
                          onClick={() =>
                            queueSettingsUpdate({
                              questionCount: Math.max(1, localSettings.questionCount - 1),
                            })
                          }
                          aria-label="Diminuer le nombre de questions"
                          className="flex h-8 w-8 items-center justify-center rounded-lg border border-white/15 bg-white/5 text-slate-200 hover:border-purple-400/50 hover:text-white disabled:opacity-35 cursor-pointer"
                        >
                          <Minus className="h-3.5 w-3.5" />
                        </button>
                        <span className="min-w-[2.25rem] text-center font-mono text-sm font-extrabold tabular-nums text-white">
                          {localSettings.questionCount}
                        </span>
                        <button
                          type="button"
                          disabled={localSettings.questionCount >= 100}
                          onClick={() =>
                            queueSettingsUpdate({
                              questionCount: Math.min(100, localSettings.questionCount + 1),
                            })
                          }
                          aria-label="Augmenter le nombre de questions"
                          className="flex h-8 w-8 items-center justify-center rounded-lg bg-purple-500 text-white hover:bg-purple-400 disabled:opacity-35 cursor-pointer"
                        >
                          <Plus className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    </div>

                    {/* Time per question */}
                    <div className="flex items-center justify-between gap-2 rounded-xl border border-white/10 bg-[#070A10]/70 px-3.5 py-2.5">
                      <div className="min-w-0">
                        <span className="block text-xs font-semibold text-slate-300">Chrono</span>
                        <span className="font-mono text-xs tabular-nums text-slate-400">
                          Média {localSettings.mediaTimeSec}s
                        </span>
                      </div>
                      <div className="flex shrink-0 items-center gap-1.5">
                        <button
                          type="button"
                          disabled={localSettings.timePerQuestion <= 5}
                          onClick={() =>
                            queueSettingsUpdate({
                              timePerQuestion: Math.max(5, localSettings.timePerQuestion - 5),
                            })
                          }
                          aria-label="Réduire le temps par question"
                          className="flex h-8 w-8 items-center justify-center rounded-lg border border-white/15 bg-white/5 text-slate-200 hover:border-purple-400/50 hover:text-white disabled:opacity-35 cursor-pointer"
                        >
                          <Minus className="h-3.5 w-3.5" />
                        </button>
                        <span className="min-w-[2.5rem] text-center font-mono text-sm font-extrabold tabular-nums text-white">
                          {localSettings.timePerQuestion}s
                        </span>
                        <button
                          type="button"
                          disabled={localSettings.timePerQuestion >= 120}
                          onClick={() =>
                            queueSettingsUpdate({
                              timePerQuestion: Math.min(120, localSettings.timePerQuestion + 5),
                            })
                          }
                          aria-label="Augmenter le temps par question"
                          className="flex h-8 w-8 items-center justify-center rounded-lg bg-purple-500 text-white hover:bg-purple-400 disabled:opacity-35 cursor-pointer"
                        >
                          <Plus className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    </div>

                    {/* Advance mode */}
                    <div className="flex items-center justify-between gap-2 rounded-xl border border-white/10 bg-[#070A10]/70 px-3.5 py-2.5">
                      <span className="text-xs font-semibold text-slate-300 whitespace-nowrap">
                        Enchaînement
                      </span>
                      <div className="grid grid-cols-2 gap-1 rounded-lg border border-white/10 bg-[#0B0E17] p-0.5">
                        <button
                          type="button"
                          onClick={() => queueSettingsUpdate({ advanceMode: 'auto' })}
                          className={`rounded-md px-2.5 py-1 text-xs font-bold transition-colors whitespace-nowrap cursor-pointer ${
                            localSettings.advanceMode === 'auto'
                              ? 'bg-purple-500 text-white'
                              : 'text-slate-400 hover:text-white'
                          }`}
                        >
                          Auto
                        </button>
                        <button
                          type="button"
                          onClick={() => queueSettingsUpdate({ advanceMode: 'manual' })}
                          className={`rounded-md px-2.5 py-1 text-xs font-bold transition-colors whitespace-nowrap cursor-pointer ${
                            localSettings.advanceMode === 'manual'
                              ? 'bg-purple-500 text-white'
                              : 'text-slate-400 hover:text-white'
                          }`}
                        >
                          Manuel
                        </button>
                      </div>
                    </div>

                    {/* Hide streamer choice toggle */}
                    <button
                      type="button"
                      onClick={() =>
                        queueSettingsUpdate({
                          hideStreamerChoice: !hideChoiceLive,
                        })
                      }
                      aria-pressed={hideChoiceLive}
                      className={`flex items-center justify-between gap-2.5 rounded-xl border px-3.5 py-2.5 text-left transition-colors cursor-pointer ${
                        hideChoiceLive
                          ? 'border-purple-400/45 bg-purple-500/18 text-white'
                          : 'border-white/10 bg-[#070A10]/70 text-slate-300 hover:border-white/25'
                      }`}
                    >
                      <div className="min-w-0">
                        <span className="block truncate text-xs font-bold">
                          {hideChoiceLive ? 'Votre choix : Masqué' : 'Votre choix : Visible'}
                        </span>
                        <span className="block truncate text-[11px] text-purple-200/75">
                          {hideChoiceLive ? 'Anti-spoil OBS activé' : 'Visible sur le stream'}
                        </span>
                      </div>
                      {hideChoiceLive ? (
                        <EyeOff className="h-4 w-4 shrink-0 text-purple-300" />
                      ) : (
                        <Eye className="h-4 w-4 shrink-0 text-slate-400" />
                      )}
                    </button>
                  </div>
                </section>

                {/* 2. VIEWER ON-STREAM GUIDE & CHAT COPY MESSAGE */}
                <section className="streamer-surface rounded-2xl p-4 sm:p-6">
                  <div className="flex flex-col gap-3 border-b border-white/10 pb-4 sm:flex-row sm:items-center sm:justify-between">
                    <div className="min-w-0">
                      <h2 className="font-display text-base font-bold text-white sm:text-lg">
                        Comment vos viewers participent depuis le chat Twitch
                      </h2>
                      <p className="mt-0.5 text-xs text-slate-300">
                        Lisible directement à l’écran en stream — aucun lien ni inscription externe nécessaire.
                      </p>
                    </div>

                    <button
                      type="button"
                      onClick={handleCopyViewerGuide}
                      className={`inline-flex min-h-[40px] items-center justify-center gap-2 rounded-xl border px-4 py-2 text-xs font-bold whitespace-nowrap shrink-0 transition-colors cursor-pointer ${
                        copiedViewerGuide
                          ? 'border-emerald-400/50 bg-emerald-500/20 text-emerald-200'
                          : 'border-purple-400/40 bg-purple-500/20 text-purple-100 hover:bg-purple-500/35'
                      }`}
                    >
                      {copiedViewerGuide ? (
                        <Check className="h-3.5 w-3.5 shrink-0" />
                      ) : (
                        <Copy className="h-3.5 w-3.5 shrink-0" />
                      )}
                      <span>
                        {copiedViewerGuide
                          ? 'Message copié !'
                          : 'Copier le message pour le chat'}
                      </span>
                    </button>
                  </div>

                  <div className="mt-4 grid grid-cols-1 gap-3 md:grid-cols-3">
                    <div className="rounded-xl border border-white/10 bg-[#070A10]/75 p-4">
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-display text-sm font-bold text-white">
                          1. Rejoindre
                        </span>
                        <span className="rounded-md border border-purple-400/35 bg-purple-500/20 px-2 py-0.5 font-mono text-xs font-bold text-purple-200">
                          Automatique
                        </span>
                      </div>
                      <p className="mt-2 text-xs leading-relaxed text-slate-300">
                        Aucune commande nécessaire : vous rejoignez automatiquement la partie dès votre première réponse envoyée dans le chat.
                      </p>
                    </div>

                    <div className="rounded-xl border border-white/10 bg-[#070A10]/75 p-4">
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-display text-sm font-bold text-white">
                          2. Questions QCM
                        </span>
                        <code className="rounded-md border border-purple-400/35 bg-purple-500/20 px-2 py-0.5 font-mono text-xs font-bold text-purple-200">
                          A B C D
                        </code>
                      </div>
                      <p className="mt-2 text-xs leading-relaxed text-slate-300">
                        Envoyez simplement la lettre correspondante dans le chat :{' '}
                        <strong className="font-mono text-purple-200">A</strong>,{' '}
                        <strong className="font-mono text-purple-200">B</strong>,{' '}
                        <strong className="font-mono text-purple-200">C</strong> ou{' '}
                        <strong className="font-mono text-purple-200">D</strong>.
                      </p>
                    </div>

                    <div className="rounded-xl border border-white/10 bg-[#070A10]/75 p-4">
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-display text-sm font-bold text-white">
                          3. Réponse libre
                        </span>
                        <span className="rounded-md border border-purple-400/35 bg-purple-500/20 px-2 py-0.5 font-mono text-xs font-bold text-purple-200">
                          Chat direct
                        </span>
                      </div>
                      <p className="mt-2 text-xs leading-relaxed text-slate-300">
                        Écrivez directement votre réponse dans le chat Twitch pendant le chrono.
                      </p>
                    </div>
                  </div>
                </section>
              </div>
            ) : (
              <section className="arcade-surface relative w-full overflow-hidden rounded-2xl">
                <div className="grid grid-cols-1 lg:grid-cols-12">
                  {/* Ticket Left: Giant Code */}
                  <div className="flex min-w-0 flex-col justify-between p-4 sm:p-6 lg:col-span-5">
                    <div className="flex items-center justify-between">
                      <span className="font-mono text-[11px] font-bold uppercase tracking-[0.2em] text-amber-400">
                        Ticket du salon
                      </span>
                    </div>

                    <button
                      type="button"
                      onClick={handleCopyCode}
                      title="Cliquer pour copier le code"
                      className="my-2.5 flex w-full items-center justify-center rounded-xl border border-amber-400/35 bg-[#070A10]/85 px-3 py-3 transition-colors hover:border-amber-400/70 cursor-pointer sm:my-4 sm:py-4"
                    >
                      <span className="font-mono text-4xl font-extrabold tracking-[0.22em] pl-[0.22em] text-amber-400 sm:text-6xl sm:tracking-[0.28em] sm:pl-[0.28em]">
                        {room.code}
                      </span>
                    </button>

                    <p className="text-center text-xs text-slate-400">
                      {copiedCode ? 'Code copié !' : 'Touchez le code pour le copier'}
                    </p>
                  </div>

                  {/* Perforated Divider (mobile) */}
                  <div className="relative flex items-center lg:hidden">
                    <span
                      aria-hidden="true"
                      className="absolute -left-2.5 h-5 w-5 rounded-full border border-white/10 bg-[#090C15]"
                    />
                    <div className="mx-4 w-full border-t-2 border-dashed border-white/15" />
                    <span
                      aria-hidden="true"
                      className="absolute -right-2.5 h-5 w-5 rounded-full border border-white/10 bg-[#090C15]"
                    />
                  </div>

                  {/* Ticket Right: Invite Link + Summary Pills + Actions */}
                  <div className="relative flex min-w-0 flex-col justify-between gap-4 p-4 sm:gap-5 sm:p-6 lg:col-span-7 lg:border-l-2 lg:border-dashed lg:border-white/15">
                    <span
                      aria-hidden="true"
                      className="hidden lg:block absolute -left-3 -top-3 h-6 w-6 rounded-full border-b border-white/10 bg-[#090C15]"
                    />
                    <span
                      aria-hidden="true"
                      className="hidden lg:block absolute -left-3 -bottom-3 h-6 w-6 rounded-full border-t border-white/10 bg-[#090C15]"
                    />

                    <div className="min-w-0">
                      <span className="block text-xs font-medium text-slate-400">
                        Lien d’invitation directe
                      </span>
                      <div className="mt-2 flex min-w-0 items-center gap-2">
                        <div className="flex min-w-0 flex-1 items-center gap-2 overflow-hidden rounded-xl border border-white/10 bg-[#070A10]/85 px-3 py-2.5 text-xs">
                          <Link2 className="h-4 w-4 shrink-0 text-sky-400" />
                          <span className="min-w-0 flex-1 truncate font-mono text-slate-300">
                            {shareUrl}
                          </span>
                        </div>
                        <button
                          type="button"
                          onClick={handleCopyLink}
                          className={`inline-flex min-h-[42px] items-center justify-center gap-1.5 rounded-xl px-3.5 py-2.5 text-xs font-extrabold whitespace-nowrap shrink-0 transition-all cursor-pointer sm:px-4 ${
                            copiedLink ? 'bg-emerald-400 text-slate-950' : 'arcade-btn-sky'
                          }`}
                        >
                          {copiedLink ? <Check className="h-3.5 w-3.5" /> : <Copy className="h-3.5 w-3.5" />}
                          <span>{copiedLink ? 'Copié !' : 'Copier'}</span>
                        </button>
                      </div>
                    </div>

                    {/* Pastilles résumé */}
                    <div className="flex flex-wrap gap-1.5 sm:gap-2">
                      <span className="rounded-lg border border-white/10 bg-white/5 px-2.5 py-1 font-mono text-[11px] font-semibold tabular-nums text-slate-200 sm:px-3 sm:py-1.5 sm:text-xs">
                        {localSettings.questionCount} questions
                      </span>
                      <span className="rounded-lg border border-white/10 bg-white/5 px-2.5 py-1 font-mono text-[11px] font-semibold tabular-nums text-slate-200 sm:px-3 sm:py-1.5 sm:text-xs">
                        {localSettings.timePerQuestion} s / q.
                      </span>
                      <span className="rounded-lg border border-white/10 bg-white/5 px-2.5 py-1 font-mono text-[11px] font-semibold tabular-nums text-slate-200 sm:px-3 sm:py-1.5 sm:text-xs">
                        Média {localSettings.mediaTimeSec} s
                      </span>
                      <span className="rounded-lg border border-amber-400/25 bg-amber-400/10 px-2.5 py-1 font-mono text-[11px] font-semibold tabular-nums text-amber-300 sm:px-3 sm:py-1.5 sm:text-xs">
                        {selectedSet.size}/{totalKnownCategories} cat.
                      </span>
                      <span className="rounded-lg border border-white/10 bg-white/5 px-2.5 py-1 font-mono text-[11px] font-semibold text-slate-200 sm:px-3 sm:py-1.5 sm:text-xs">
                        {difficultySummary}
                      </span>
                    </div>

                    {/* Main Salon Actions */}
                    <div className="flex flex-col gap-2.5 border-t border-white/10 pt-3.5 sm:flex-row sm:flex-wrap sm:items-center sm:justify-between sm:gap-3 sm:pt-4">
                      <button
                        type="button"
                        onClick={() => setViewMode('settings')}
                        className="inline-flex min-h-[44px] w-full items-center justify-center gap-2 rounded-xl border border-white/15 bg-white/6 px-4 py-2.5 text-sm font-semibold text-white hover:border-amber-400/50 hover:bg-white/10 transition-colors cursor-pointer sm:w-auto"
                      >
                        <SlidersHorizontal className="h-4 w-4 shrink-0 text-sky-400" />
                        <span>{isHost ? 'Réglages de la partie' : 'Voir les réglages'}</span>
                      </button>

                      {isHost ? (
                        <button
                          type="button"
                          disabled={starting || loadedQuestionCount === 0}
                          onClick={handleStart}
                          className="arcade-btn-amber inline-flex min-h-[46px] w-full items-center justify-center gap-2.5 rounded-xl px-6 py-3 text-sm font-extrabold disabled:cursor-not-allowed disabled:opacity-45 cursor-pointer sm:w-auto"
                        >
                          <Play className="h-4 w-4 shrink-0 fill-current" />
                          <span>
                            {starting
                              ? 'Lancement...'
                              : `Lancer la partie (${loadedQuestionCount})`}
                          </span>
                        </button>
                      ) : (
                        <p className="text-center text-xs text-slate-300 sm:text-left">
                          En attente de <strong className="text-amber-400">{hostPlayer?.nickname || 'l’hôte'}</strong>...
                        </p>
                      )}
                    </div>
                  </div>
                </div>
              </section>
            )}

            {startError && (
              <div className="rounded-xl border border-rose-500/35 bg-rose-500/10 px-4 py-3 text-sm text-rose-300">
                {startError}
              </div>
            )}

            {/* Mobile Tab Switcher (Joueurs / Chat) so mobile never double-scrolls */}
            <div className="grid grid-cols-2 gap-1.5 rounded-xl border border-white/10 bg-[#070A10]/80 p-1 lg:hidden">
              <button
                type="button"
                onClick={() => setMobileTab('players')}
                className={`flex min-h-[42px] items-center justify-center gap-2 rounded-lg text-xs font-bold transition-colors cursor-pointer ${
                  mobileTab === 'players'
                    ? isStreamerMode
                      ? 'bg-purple-500 text-white'
                      : 'bg-amber-400 text-slate-950'
                    : 'text-slate-300 hover:text-white'
                }`}
              >
                <Users className="h-4 w-4" />
                <span>
                  {isStreamerMode ? `Viewers (${connectedCount})` : `Joueurs (${connectedCount})`}
                </span>
              </button>
              <button
                type="button"
                onClick={() => setMobileTab('chat')}
                className={`flex min-h-[42px] items-center justify-center gap-2 rounded-lg text-xs font-bold transition-colors cursor-pointer ${
                  mobileTab === 'chat'
                    ? isStreamerMode
                      ? 'bg-purple-500 text-white'
                      : 'bg-sky-400 text-slate-950'
                    : 'text-slate-300 hover:text-white'
                }`}
              >
                <MessageSquare className="h-4 w-4" />
                <span>
                  {isStreamerMode
                    ? `Chat Twitch (${userMessagesCount})`
                    : `Chat (${userMessagesCount})`}
                </span>
              </button>
            </div>

            {/* SPACIOUS 2-COLUMN SALON (DESKTOP) / TABBED (MOBILE) */}
            <div className="grid grid-cols-1 gap-4 sm:gap-6 lg:grid-cols-12">
              {/* Players Roster */}
              <section
                className={`${
                  isStreamerMode ? 'streamer-surface' : 'arcade-surface'
                } min-w-0 flex-col rounded-2xl p-4 sm:p-6 lg:col-span-7 ${
                  mobileTab === 'players' ? 'flex' : 'hidden lg:flex'
                }`}
              >
                <div className="flex flex-wrap items-center justify-between gap-3 border-b border-white/10 pb-3.5 sm:gap-4 sm:pb-4">
                  <div className="flex items-center gap-3 min-w-0">
                    <div
                      className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border sm:h-11 sm:w-11 ${
                        isStreamerMode
                          ? 'border-purple-400/35 bg-purple-500/15 text-purple-300'
                          : 'border-sky-400/35 bg-sky-400/15 text-sky-400'
                      }`}
                    >
                      <Users className="h-5 w-5" />
                    </div>
                    <div className="min-w-0">
                      <h1 className="font-display text-base font-bold text-white sm:text-lg">
                        {isStreamerMode ? 'Viewers inscrits' : 'Salon d’attente'}
                      </h1>
                      <p className="truncate text-xs text-slate-400">
                        {isStreamerMode
                          ? 'Inscrits automatiquement dès leur 1re réponse'
                          : 'Connectés en direct'}
                      </p>
                    </div>
                  </div>

                  <div
                    className={`flex shrink-0 items-center gap-2 rounded-xl border bg-[#070A10]/85 px-3 py-1.5 sm:gap-2.5 sm:px-4 sm:py-2 ${
                      isStreamerMode ? 'border-purple-400/30' : 'border-amber-400/30'
                    }`}
                  >
                    <AnimatePresence mode="popLayout" initial={false}>
                      <motion.span
                        key={connectedCount}
                        initial={{ y: -12, opacity: 0, scale: 0.8 }}
                        animate={{ y: 0, opacity: 1, scale: 1 }}
                        exit={{ y: 12, opacity: 0, scale: 0.8 }}
                        transition={{ type: 'spring', stiffness: 420, damping: 24 }}
                        className={`font-mono text-xl font-extrabold tabular-nums sm:text-2xl ${
                          isStreamerMode ? 'text-purple-300' : 'text-amber-400'
                        }`}
                      >
                        {connectedCount}
                      </motion.span>
                    </AnimatePresence>
                    <span className="text-xs font-semibold text-slate-300">
                      {isStreamerMode
                        ? `participant${connectedCount > 1 ? 's' : ''}`
                        : `joueur${connectedCount > 1 ? 's' : ''}`}
                    </span>
                  </div>
                </div>

                <ul className="mt-4 grid grid-cols-1 gap-2.5 sm:mt-5 sm:grid-cols-2 sm:gap-3 max-h-[340px] overflow-y-auto pr-1">
                  {room.players.map((p) => {
                    const isMe = p.id === currentPlayerId;
                    const initials = p.nickname.trim().slice(0, 2).toUpperCase();
                    const gradient = getAvatarGradient(p.nickname);

                    return (
                      <li
                        key={p.id}
                        className={`group flex min-w-0 items-center justify-between gap-2.5 rounded-xl border bg-[#070A10]/75 p-3 transition-colors hover:border-white/20 sm:gap-3 sm:p-3.5 ${
                          isMe
                            ? isStreamerMode
                              ? 'border-purple-400/55'
                              : 'border-sky-400/50'
                            : 'border-white/10'
                        } ${p.connected ? 'opacity-100' : 'opacity-45'}`}
                      >
                        <div className="flex min-w-0 items-center gap-2.5 sm:gap-3">
                          <span
                            className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-gradient-to-br font-display text-xs font-extrabold shadow-sm sm:h-10 sm:w-10 sm:text-sm ${gradient}`}
                          >
                            {initials}
                          </span>
                          <div className="min-w-0">
                            <p className="truncate text-sm font-bold text-white">
                              {p.nickname}
                            </p>
                            <div className="mt-0.5 flex items-center gap-1.5 text-[11px]">
                              {p.isHost && (
                                <span
                                  className={`rounded px-1.5 py-0.5 font-bold uppercase tracking-wide ${
                                    isStreamerMode
                                      ? 'bg-purple-500/25 text-purple-200'
                                      : 'bg-amber-400/20 text-amber-300'
                                  }`}
                                >
                                  {isStreamerMode ? 'Streamer' : 'Hôte'}
                                </span>
                              )}
                              {p.isTwitchViewer && (
                                <span className="rounded bg-purple-500/20 px-1.5 py-0.5 font-bold uppercase tracking-wide text-purple-300">
                                  Chat Twitch
                                </span>
                              )}
                              {isMe && !p.isHost && (
                                <span className="font-semibold text-sky-400">Vous</span>
                              )}
                              {!p.isHost && !p.isTwitchViewer && !isMe && p.connected && (
                                <span className="text-slate-400">Prêt</span>
                              )}
                              {!p.connected && (
                                <span className="text-slate-500">Hors ligne</span>
                              )}
                            </div>
                          </div>
                        </div>

                        {isHost && !p.isHost && (
                          <button
                            type="button"
                            onClick={() => onKickPlayer(p.id)}
                            title={`Exclure ${p.nickname}`}
                            className="inline-flex min-h-[36px] items-center gap-1 rounded-lg border border-white/10 bg-white/5 px-2.5 py-1.5 text-xs font-medium text-slate-300 hover:border-rose-500/50 hover:bg-rose-500/15 hover:text-rose-300 transition-colors shrink-0 cursor-pointer"
                          >
                            <UserMinus className="h-3.5 w-3.5" />
                            <span>Exclure</span>
                          </button>
                        )}
                      </li>
                    );
                  })}
                </ul>
                {isStreamerMode && twitchViewerCount === 0 && (
                  <div className="mt-4 rounded-xl border border-dashed border-purple-400/30 bg-[#070A10]/55 px-4 py-4 text-center text-xs leading-relaxed text-slate-300">
                    Aucun viewer classé pour le moment : vos viewers rejoindront automatiquement la partie dès leur première réponse envoyée dans le chat.
                  </div>
                )}
                {room.totalPlayersCount > room.players.length && (
                  <p className="mt-3 text-center text-xs text-slate-400 tabular-nums">
                    + {room.totalPlayersCount - room.players.length} autres{' '}
                    {isStreamerMode ? 'viewers prêts' : 'joueurs prêts dans le salon'}
                  </p>
                )}
              </section>

              {/* Live Chat */}
              <div
                className={`min-w-0 lg:col-span-5 ${
                  mobileTab === 'chat' ? 'block' : 'hidden lg:block'
                }`}
              >
                <LobbyChat
                  messages={room.chat}
                  currentPlayerId={currentPlayerId}
                  onSendMessage={onSendChat}
                  streamerMode={isStreamerMode}
                  streamerChannel={room.streamerChannel}
                />
              </div>
            </div>
          </motion.div>
        ) : (
          <LobbySettingsView
            room={room}
            localSettings={localSettings}
            isHost={isHost}
            hostNickname={hostPlayer?.nickname || 'l’hôte'}
            connectedPlayersCount={connectedCount}
            saveStatus={saveStatus}
            starting={starting}
            startError={startError}
            onBackToSalon={() => setViewMode('salon')}
            onQueueUpdate={queueSettingsUpdate}
            onStartGame={handleStart}
          />
        )}
      </AnimatePresence>
    </main>
  );
}
