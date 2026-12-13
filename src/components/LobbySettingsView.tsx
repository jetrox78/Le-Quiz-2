import { ArrowLeft, Minus, Play, Plus } from 'lucide-react';
import { motion } from 'motion/react';
import {
  ALL_CATEGORIES,
  ALL_DIFFICULTIES,
  CATEGORY_EMOJIS,
  THEME_GROUPS,
} from '../shared/types.ts';
import type {
  FreeTextTolerance,
  QuestionDifficulty,
  RoomSettings,
  RoomStatePayload,
  ThemeGroup,
} from '../shared/types.ts';

interface LobbySettingsViewProps {
  room: RoomStatePayload;
  localSettings: RoomSettings;
  isHost: boolean;
  hostNickname: string;
  connectedPlayersCount: number;
  saveStatus: 'idle' | 'saving' | 'saved';
  starting: boolean;
  startError: string | null;
  onBackToSalon: () => void;
  onQueueUpdate: (patch: Partial<RoomSettings>) => void;
  onStartGame: () => void;
}

const TOLERANCE_INFO: Record<
  FreeTextTolerance,
  { label: string; description: string }
> = {
  strict: {
    label: 'Strict',
    description: 'Réponse exacte requise (casse, accents et ponctuation nettoyés).',
  },
  normal: {
    label: 'Normal',
    description: 'Mots collés et fautes de frappe tolérées (nombres exacts).',
  },
  permissive: {
    label: 'Permissif',
    description: 'Un mot important toléré + fautes, avec garde anti-spam (défaut).',
  },
};

const DIFFICULTY_META: Record<
  QuestionDifficulty,
  {
    label: string;
    pointsLabel: string;
    activeCard: string;
    badge: string;
    dot: string;
  }
> = {
  facile: {
    label: 'Facile',
    pointsLabel: '7 pts de base',
    activeCard: 'border-emerald-400/45 bg-emerald-500/12',
    badge: 'border-emerald-400/35 bg-emerald-500/20 text-emerald-300',
    dot: 'bg-emerald-400',
  },
  moyen: {
    label: 'Moyen',
    pointsLabel: '8 pts de base',
    activeCard: 'border-amber-400/45 bg-amber-400/12',
    badge: 'border-amber-400/35 bg-amber-400/20 text-amber-300',
    dot: 'bg-amber-400',
  },
  difficile: {
    label: 'Difficile',
    pointsLabel: '10 pts de base',
    activeCard: 'border-rose-400/45 bg-rose-500/12',
    badge: 'border-rose-400/35 bg-rose-500/20 text-rose-300',
    dot: 'bg-rose-400',
  },
};

function StepperControl({
  value,
  unit,
  min,
  max,
  step,
  disabled,
  accent = 'amber',
  onChange,
}: {
  value: number;
  unit?: string;
  min: number;
  max: number;
  step: number;
  disabled: boolean;
  accent?: 'amber' | 'sky' | 'purple';
  onChange: (next: number) => void;
}) {
  const plusClass =
    accent === 'purple'
      ? 'bg-purple-500 text-white hover:bg-purple-400'
      : accent === 'sky'
        ? 'bg-sky-400 text-slate-950 hover:bg-sky-300'
        : 'bg-amber-400 text-slate-950 hover:bg-amber-300';

  return (
    <div className="flex shrink-0 items-center gap-1.5 sm:gap-2">
      <button
        type="button"
        disabled={disabled || value <= min}
        onClick={() => onChange(Math.max(min, value - step))}
        aria-label="Diminuer"
        className="flex h-9 w-9 items-center justify-center rounded-lg border border-white/15 bg-white/[0.04] text-slate-300 transition-colors hover:border-white/30 hover:text-white disabled:cursor-not-allowed disabled:opacity-35 cursor-pointer sm:h-8 sm:w-8"
      >
        <Minus className="h-3.5 w-3.5" />
      </button>

      <div className="flex items-center overflow-hidden rounded-lg border border-white/12 bg-[#070A12]">
        <span className="min-w-[38px] px-2 py-1.5 text-center font-mono text-sm font-extrabold tabular-nums text-white sm:min-w-[42px] sm:px-2.5">
          {value}
        </span>
        {unit && (
          <span className="border-l border-white/10 bg-white/[0.03] px-1.5 py-1.5 text-xs font-medium text-slate-400 sm:px-2">
            {unit}
          </span>
        )}
      </div>

      <button
        type="button"
        disabled={disabled || value >= max}
        onClick={() => onChange(Math.min(max, value + step))}
        aria-label="Augmenter"
        className={`flex h-9 w-9 items-center justify-center rounded-lg transition-colors disabled:cursor-not-allowed disabled:opacity-35 cursor-pointer sm:h-8 sm:w-8 ${plusClass}`}
      >
        <Plus className="h-3.5 w-3.5 stroke-[2.75]" />
      </button>
    </div>
  );
}

function ToggleSwitch({
  checked,
  disabled,
  onToggle,
  compact = false,
  accent = 'amber',
}: {
  checked: boolean;
  disabled: boolean;
  onToggle: () => void;
  compact?: boolean;
  accent?: 'amber' | 'purple';
}) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      disabled={disabled}
      onClick={onToggle}
      className={`relative inline-flex shrink-0 items-center rounded-full transition-colors ${
        compact ? 'h-5 w-9' : 'h-6 w-11'
      } ${
        checked
          ? accent === 'purple'
            ? 'bg-purple-500'
            : 'bg-amber-400'
          : 'bg-slate-700/80'
      } ${disabled ? 'cursor-default opacity-75' : 'cursor-pointer'}`}
    >
      <span
        className={`inline-block rounded-full shadow-sm transition-transform ${
          accent === 'purple' && checked ? 'bg-white' : 'bg-slate-950'
        } ${
          compact
            ? `h-3.5 w-3.5 ${checked ? 'translate-x-4.5' : 'translate-x-1'}`
            : `h-4.5 w-4.5 ${checked ? 'translate-x-5.5' : 'translate-x-1'}`
        }`}
      />
    </button>
  );
}

export function LobbySettingsView({
  room,
  localSettings,
  isHost,
  hostNickname,
  connectedPlayersCount,
  saveStatus,
  starting,
  startError,
  onBackToSalon,
  onQueueUpdate,
  onStartGame,
}: LobbySettingsViewProps) {
  const isStreamerMode = room.mode === 'streamer';
  const selectedSet = new Set(localSettings.selectedCategories);
  const selectedDiffs = new Set<QuestionDifficulty>(
    localSettings.selectedDifficulties ?? ALL_DIFFICULTIES,
  );
  const knownCatSet = new Set(ALL_CATEGORIES);
  const extraCustomCats = Object.keys(room.categoryCounts).filter((c) => !knownCatSet.has(c));

  const leftGroups: ThemeGroup[] = THEME_GROUPS.filter((g) =>
    ['Culture', 'Divertissement', 'Sport'].includes(g.id),
  );
  const rightGroups: ThemeGroup[] = [
    ...THEME_GROUPS.filter((g) => ['Thématiques', 'Internet', 'Autres'].includes(g.id)),
    ...(extraCustomCats.length > 0
      ? [{ id: 'Importées', label: 'Importées', categories: extraCustomCats }]
      : []),
  ];

  const allGroups = [...leftGroups, ...rightGroups];
  const totalKnownCategories = allGroups.reduce((acc, g) => acc + g.categories.length, 0);

  const serverCats = [...room.settings.selectedCategories].sort().join('|');
  const localCats = [...localSettings.selectedCategories].sort().join('|');
  const categoriesMatchServer = serverCats === localCats;

  const diffCounts = room.difficultyCounts;
  const totalServerCatCount = diffCounts
    ? ALL_DIFFICULTIES.reduce((sum, d) => sum + (diffCounts[d] ?? 0), 0)
    : 0;
  const selectedDiffCountFromServer = diffCounts
    ? ALL_DIFFICULTIES.reduce(
        (sum, d) => sum + (selectedDiffs.has(d) ? (diffCounts[d] ?? 0) : 0),
        0,
      )
    : 0;

  const rawCategorySum = Array.from(selectedSet).reduce(
    (sum, cat) => sum + (room.categoryCounts[cat] ?? 0),
    0,
  );

  const liveAvailableCount = categoriesMatchServer && diffCounts
    ? selectedDiffCountFromServer
    : selectedDiffs.size === 0
      ? 0
      : totalServerCatCount > 0 && selectedDiffs.size < ALL_DIFFICULTIES.length
        ? Math.round((rawCategorySum * selectedDiffCountFromServer) / totalServerCatCount)
        : rawCategorySum;
  const loadedQuestionCount = Math.min(localSettings.questionCount, liveAvailableCount);

  const toggleDifficulty = (diff: QuestionDifficulty) => {
    if (!isHost) return;
    const next = new Set(selectedDiffs);
    if (next.has(diff)) next.delete(diff);
    else next.add(diff);
    onQueueUpdate({
      selectedDifficulties: ALL_DIFFICULTIES.filter((d) => next.has(d)),
    });
  };

  const toggleCategory = (category: string) => {
    if (!isHost) return;
    const next = new Set(selectedSet);
    if (next.has(category)) next.delete(category);
    else next.add(category);
    onQueueUpdate({ selectedCategories: Array.from(next) });
  };

  const toggleThemeGroup = (categories: string[]) => {
    if (!isHost) return;
    const allSelected = categories.every((c) => selectedSet.has(c));
    const next = new Set(selectedSet);
    for (const c of categories) {
      if (allSelected) next.delete(c);
      else next.add(c);
    }
    onQueueUpdate({ selectedCategories: Array.from(next) });
  };

  const activateAllCategories = () => {
    if (!isHost) return;
    const combined = Array.from(
      new Set([...ALL_CATEGORIES, ...Object.keys(room.categoryCounts)]),
    );
    onQueueUpdate({ selectedCategories: combined });
  };

  const deactivateAllCategories = () => {
    if (!isHost) return;
    onQueueUpdate({ selectedCategories: [] });
  };

  const renderThemeBlock = (group: ThemeGroup) => {
    const selectedInGroup = group.categories.filter((c) => selectedSet.has(c)).length;
    const allInGroup = selectedInGroup === group.categories.length;

    return (
      <div key={group.id} className="space-y-2.5">
        <div className="flex items-center gap-3">
          <span className="font-display text-xs font-bold uppercase tracking-[0.14em] text-slate-400">
            {group.label}
          </span>
          <div className="h-px flex-1 bg-white/10" />
          <button
            type="button"
            disabled={!isHost}
            onClick={() => toggleThemeGroup(group.categories)}
            title={isHost ? 'Tout cocher ou décocher ce thème' : undefined}
            className={`rounded-full border px-2.5 py-0.5 font-mono text-[11px] font-bold tabular-nums transition-colors ${
              allInGroup
                ? isStreamerMode
                  ? 'border-purple-400/45 bg-purple-500/20 text-purple-200'
                  : 'border-amber-400/35 bg-amber-400/12 text-amber-300'
                : 'border-white/15 bg-white/[0.04] text-slate-400'
            } ${
              isHost
                ? isStreamerMode
                  ? 'cursor-pointer hover:border-purple-400/75'
                  : 'cursor-pointer hover:border-amber-400/65'
                : 'cursor-default'
            }`}
          >
            {selectedInGroup}/{group.categories.length}
          </button>
        </div>

        <div className="space-y-2">
          {group.categories.map((cat) => {
            const enabled = selectedSet.has(cat);
            const count = room.categoryCounts[cat] ?? 0;
            const emoji = CATEGORY_EMOJIS[cat] ?? '✨';

            return (
              <div
                key={cat}
                onClick={() => isHost && toggleCategory(cat)}
                className={`flex items-center justify-between gap-3 rounded-2xl border px-3.5 py-2.5 transition-all ${
                  enabled
                    ? isStreamerMode
                      ? 'border-purple-400/40 bg-purple-500/10'
                      : 'border-amber-400/35 bg-amber-400/[0.06]'
                    : 'border-white/10 bg-[#080B14]/70 opacity-60'
                } ${
                  isHost
                    ? isStreamerMode
                      ? 'cursor-pointer hover:border-purple-400/70'
                      : 'cursor-pointer hover:border-amber-400/60'
                    : 'cursor-default'
                }`}
              >
                <div className="flex min-w-0 items-center gap-3">
                  <span
                    className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border text-base transition-colors ${
                      enabled
                        ? isStreamerMode
                          ? 'border-purple-400/30 bg-purple-500/15'
                          : 'border-amber-400/20 bg-amber-400/12'
                        : 'border-white/10 bg-white/[0.04]'
                    }`}
                    aria-hidden="true"
                  >
                    {emoji}
                  </span>
                  <div className="min-w-0">
                    <p className="truncate text-sm font-bold leading-tight text-white">
                      {cat}
                    </p>
                    <p className="mt-0.5 text-xs leading-tight tabular-nums text-slate-400">
                      {count} question{count > 1 ? 's' : ''}
                    </p>
                  </div>
                </div>

                <div onClick={(e) => e.stopPropagation()} className="shrink-0">
                  <ToggleSwitch
                    checked={enabled}
                    disabled={!isHost}
                    accent={isStreamerMode ? 'purple' : 'amber'}
                    onToggle={() => toggleCategory(cat)}
                  />
                </div>
              </div>
            );
          })}
        </div>
      </div>
    );
  };

  return (
    <motion.div
      key="lobby-settings"
      initial={{ opacity: 0, y: 12 }}
      animate={{ opacity: 1, y: 0 }}
      exit={{ opacity: 0, y: -10 }}
      transition={{ duration: 0.2, ease: [0.16, 1, 0.3, 1] }}
      className="mx-auto w-full min-w-0 max-w-4xl space-y-4 sm:space-y-5"
    >
      {/* Top Bar */}
      <div className="flex flex-col gap-3 sm:flex-row sm:flex-wrap sm:items-center sm:justify-between sm:gap-4">
        <div className="flex items-center gap-3 min-w-0">
          <button
            type="button"
            onClick={onBackToSalon}
            className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl border border-white/15 bg-white/5 text-slate-200 hover:border-amber-400/50 hover:text-white transition-colors cursor-pointer sm:h-10 sm:w-10"
            aria-label="Retour au salon"
            title="Retour au salon"
          >
            <ArrowLeft className="h-4 w-4" />
          </button>

          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <h1 className="font-display text-lg font-extrabold tracking-tight text-white sm:text-2xl">
                {isStreamerMode
                  ? 'Réglages Studio Streamer'
                  : isHost
                    ? 'Réglages de la partie'
                    : 'Réglages en direct'}
              </h1>
              {isStreamerMode && (
                <span className="rounded-md border border-purple-400/40 bg-purple-500/20 px-2 py-0.5 font-mono text-[10px] font-bold uppercase tracking-wider text-purple-200">
                  #{room.streamerChannel}
                </span>
              )}
            </div>
            <p className="truncate text-xs text-slate-400">
              {isHost
                ? saveStatus === 'saving'
                  ? 'Enregistrement...'
                  : saveStatus === 'saved'
                    ? 'Enregistré automatiquement'
                    : 'Sauvegarde automatique'
                : `Configuré par ${hostNickname}`}
              <span aria-hidden="true" className="mx-1.5 text-slate-600 sm:mx-2">·</span>
              <span className={`tabular-nums ${isStreamerMode ? 'text-purple-300' : 'text-sky-400'}`}>
                {connectedPlayersCount} {isStreamerMode ? 'participant' : 'joueur'}
                {connectedPlayersCount > 1 ? 's' : ''}
              </span>
            </p>
          </div>
        </div>

        {isHost && (
          <button
            type="button"
            disabled={starting || loadedQuestionCount === 0}
            onClick={onStartGame}
            className={`${
              isStreamerMode ? 'arcade-btn-twitch' : 'arcade-btn-amber'
            } inline-flex min-h-[44px] w-full items-center justify-center gap-2 rounded-xl px-5 py-2.5 text-xs font-extrabold disabled:cursor-not-allowed disabled:opacity-45 whitespace-nowrap shrink-0 cursor-pointer sm:w-auto sm:py-2`}
          >
            <Play className="h-3.5 w-3.5 fill-current" />
            <span>Lancer ({loadedQuestionCount})</span>
          </button>
        )}
      </div>

      {/* SECTION 1: Clean List Settings Card */}
      <section className={`${isStreamerMode ? 'streamer-surface' : 'arcade-surface'} rounded-2xl p-3 sm:p-5`}>
        <div className="divide-y divide-white/8 rounded-xl border border-white/10 bg-[#080B14]/55">
          {/* Nombre de questions */}
          <div className="flex items-center justify-between gap-2.5 px-3 py-3 sm:px-4">
            <p className="min-w-0 flex-1 text-sm font-bold text-white">Nombre de questions</p>
            <StepperControl
              value={localSettings.questionCount}
              min={1}
              max={100}
              step={1}
              accent={isStreamerMode ? 'purple' : 'amber'}
              disabled={!isHost}
              onChange={(v) => onQueueUpdate({ questionCount: v })}
            />
          </div>

          {/* Temps par question */}
          <div className="flex items-center justify-between gap-2.5 px-3 py-3 sm:px-4">
            <p className="min-w-0 flex-1 text-sm font-bold text-white">Temps par question</p>
            <StepperControl
              value={localSettings.timePerQuestion}
              unit="sec"
              min={5}
              max={120}
              step={5}
              accent={isStreamerMode ? 'purple' : 'amber'}
              disabled={!isHost}
              onChange={(v) => onQueueUpdate({ timePerQuestion: v })}
            />
          </div>

          {/* Temps question audio / vidéo */}
          <div className="flex flex-col gap-2.5 px-3 py-3 sm:flex-row sm:items-center sm:justify-between sm:gap-3 sm:px-4">
            <div className="min-w-0 flex-1">
              <p className="text-sm font-bold text-white">Temps question audio / vidéo</p>
              <p className="text-xs text-slate-400">
                Temps pour regarder ou écouter
              </p>
            </div>
            <div className="self-end sm:self-auto">
              <StepperControl
                value={localSettings.mediaTimeSec}
                unit="sec"
                min={5}
                max={120}
                step={5}
                accent={isStreamerMode ? 'purple' : 'sky'}
                disabled={!isHost}
                onChange={(v) => onQueueUpdate({ mediaTimeSec: v })}
              />
            </div>
          </div>

          {/* Option vitesse */}
          <div className="flex items-center justify-between gap-3 px-3.5 py-3 sm:px-4">
            <div className="min-w-0 flex-1">
              <p className="text-sm font-bold text-white">Option vitesse</p>
              <p className="text-xs text-slate-400">
                7 à 10 pts selon la difficulté + jusqu’à +3 pts de rapidité (et bonus de série)
              </p>
            </div>
            <ToggleSwitch
              checked={localSettings.speedBonus}
              disabled={!isHost}
              accent={isStreamerMode ? 'purple' : 'amber'}
              onToggle={() => onQueueUpdate({ speedBonus: !localSettings.speedBonus })}
            />
          </div>

          {/* Passage à la question suivante */}
          <div className="flex flex-col gap-2.5 px-3.5 py-3 sm:flex-row sm:items-center sm:justify-between sm:gap-3 sm:px-4">
            <div>
              <p className="text-sm font-bold text-white">Passage à la question suivante</p>
              <p className="text-xs text-slate-400">
                Auto : 5 sec après la révélation
              </p>
            </div>
            <div className="grid w-full grid-cols-2 gap-1 rounded-xl border border-white/10 bg-[#070A12] p-1 sm:w-auto sm:min-w-[220px]">
              <button
                type="button"
                disabled={!isHost}
                onClick={() => onQueueUpdate({ advanceMode: 'auto' })}
                className={`min-h-[38px] rounded-lg px-3 py-1.5 text-xs font-bold transition-colors sm:min-h-0 ${
                  localSettings.advanceMode === 'auto'
                    ? isStreamerMode
                      ? 'bg-purple-500 text-white'
                      : 'bg-amber-400 text-slate-950'
                    : 'text-slate-300'
                } ${isHost ? 'cursor-pointer hover:text-white' : 'cursor-default'}`}
              >
                Automatique
              </button>
              <button
                type="button"
                disabled={!isHost}
                onClick={() => onQueueUpdate({ advanceMode: 'manual' })}
                className={`min-h-[38px] rounded-lg px-3 py-1.5 text-xs font-bold transition-colors sm:min-h-0 ${
                  localSettings.advanceMode === 'manual'
                    ? isStreamerMode
                      ? 'bg-purple-500 text-white'
                      : 'bg-amber-400 text-slate-950'
                    : 'text-slate-300'
                } ${isHost ? 'cursor-pointer hover:text-white' : 'cursor-default'}`}
              >
                Manuel
              </button>
            </div>
          </div>

          {/* Option streamer : masquer choix */}
          {isStreamerMode && (
            <div className="flex items-center justify-between gap-3 px-3.5 py-3 sm:px-4">
              <div className="min-w-0 flex-1">
                <p className="text-sm font-bold text-purple-200">
                  Masquer mon choix pendant le chrono
                </p>
                <p className="text-xs text-slate-400">
                  Empêche le chat de voir votre réponse à l’écran avant la révélation
                </p>
              </div>
              <ToggleSwitch
                checked={localSettings.hideStreamerChoice !== false}
                disabled={!isHost}
                accent="purple"
                onToggle={() =>
                  onQueueUpdate({
                    hideStreamerChoice: !(localSettings.hideStreamerChoice !== false),
                  })
                }
              />
            </div>
          )}

          {/* Sévérité de correction */}
          <div className="flex flex-col gap-2.5 px-3.5 py-3 sm:flex-row sm:items-center sm:justify-between sm:gap-3 sm:px-4">
            <div>
              <p className="text-sm font-bold text-white">Correction des réponses libres</p>
              <p className="text-xs text-slate-400">
                {TOLERANCE_INFO[localSettings.freeTextTolerance].description}
              </p>
            </div>
            <div className="grid w-full grid-cols-3 gap-1 rounded-xl border border-white/10 bg-[#070A12] p-1 sm:w-auto sm:min-w-[260px]">
              {(['strict', 'normal', 'permissive'] as FreeTextTolerance[]).map((mode) => {
                const active = localSettings.freeTextTolerance === mode;
                return (
                  <button
                    key={mode}
                    type="button"
                    disabled={!isHost}
                    onClick={() => onQueueUpdate({ freeTextTolerance: mode })}
                    className={`min-h-[38px] rounded-lg px-2.5 py-1.5 text-xs font-bold transition-colors sm:min-h-0 ${
                      active
                        ? isStreamerMode
                          ? 'bg-purple-500 text-white'
                          : 'bg-amber-400 text-slate-950'
                        : 'text-slate-300'
                    } ${isHost ? 'cursor-pointer hover:text-white' : 'cursor-default'}`}
                  >
                    {TOLERANCE_INFO[mode].label}
                  </button>
                );
              })}
            </div>
          </div>
        </div>
      </section>

      {/* SECTION 2: Question Difficulty Filter */}
      <section className={`${isStreamerMode ? 'streamer-surface' : 'arcade-surface'} rounded-2xl p-3.5 sm:p-5`}>
        <div className="flex flex-col gap-1 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <h2 className="font-display text-base font-bold text-white">Difficulté des questions</h2>
            <p className="mt-0.5 text-xs text-slate-400">
              Filtre les questions selon leur niveau · rapporte plus de points en difficile
            </p>
          </div>
          <span className="font-mono text-xs font-semibold tabular-nums text-slate-300">
            {selectedDiffs.size}/{ALL_DIFFICULTIES.length} active{selectedDiffs.size > 1 ? 's' : ''}
          </span>
        </div>

        <div className="mt-3.5 grid grid-cols-1 gap-2.5 sm:grid-cols-3 sm:gap-3">
          {ALL_DIFFICULTIES.map((diff) => {
            const meta = DIFFICULTY_META[diff];
            const active = selectedDiffs.has(diff);
            const count = room.difficultyCounts?.[diff] ?? 0;

            return (
              <button
                key={diff}
                type="button"
                disabled={!isHost}
                onClick={() => toggleDifficulty(diff)}
                aria-pressed={active}
                className={`flex items-center justify-between gap-3 rounded-xl border px-3.5 py-3 text-left transition-all ${
                  active
                    ? meta.activeCard
                    : 'border-white/10 bg-[#080B14]/70 opacity-60'
                } ${isHost ? 'cursor-pointer hover:opacity-100' : 'cursor-default'}`}
              >
                <div className="min-w-0">
                  <div className="flex items-center gap-2">
                    <span className={`h-2.5 w-2.5 shrink-0 rounded-full ${meta.dot}`} aria-hidden="true" />
                    <span className="font-display text-sm font-bold text-white">{meta.label}</span>
                  </div>
                  <p className="mt-1 text-xs tabular-nums text-slate-300">
                    {count} q. · <span className="text-slate-400">{meta.pointsLabel}</span>
                  </p>
                </div>

                <span
                  className={`shrink-0 rounded-md border px-2 py-0.5 font-mono text-[10px] font-bold uppercase tracking-wider ${
                    active ? meta.badge : 'border-white/10 bg-white/[0.04] text-slate-400'
                  }`}
                >
                  {active ? 'Actif' : 'Off'}
                </span>
              </button>
            );
          })}
        </div>
      </section>

      {/* SECTION 3: Compact 2-Column Categories Card */}
      <section className={`${isStreamerMode ? 'streamer-surface' : 'arcade-surface'} rounded-2xl p-3.5 sm:p-5`}>
        <div className="flex flex-col gap-3 sm:flex-row sm:flex-wrap sm:items-center sm:justify-between">
          <div>
            <h2 className="font-display text-base font-bold text-white">Catégories</h2>
            <p className="mt-0.5 text-xs text-slate-300 tabular-nums">
              <strong className="text-white">{selectedSet.size}</strong>/{totalKnownCategories} sélectionnées
              <span aria-hidden="true" className="mx-1.5 text-slate-600">·</span>
              {liveAvailableCount} q. dispo
              <span aria-hidden="true" className="mx-1.5 text-slate-600">·</span>
              <strong className={isStreamerMode ? 'text-purple-300' : 'text-amber-400'}>
                {loadedQuestionCount}
              </strong>{' '}
              chargée(s)
            </p>
          </div>

          {isHost && (
            <div className="grid grid-cols-2 gap-2 sm:flex sm:items-center">
              <button
                type="button"
                onClick={activateAllCategories}
                className={`min-h-[38px] rounded-lg px-3 py-1.5 text-xs font-extrabold transition-colors cursor-pointer ${
                  isStreamerMode
                    ? 'bg-purple-500 text-white hover:bg-purple-400'
                    : 'bg-sky-400 text-slate-950 hover:bg-sky-300'
                }`}
              >
                Tout activer
              </button>
              <button
                type="button"
                onClick={deactivateAllCategories}
                className="min-h-[38px] rounded-lg border border-white/15 bg-white/[0.04] px-3 py-1.5 text-xs font-semibold text-slate-200 transition-colors hover:bg-white/10 cursor-pointer"
              >
                Tout désactiver
              </button>
            </div>
          )}
        </div>

        {/* Balanced 2-Column Theme Stacks */}
        <div className="mt-5 grid grid-cols-1 gap-5 md:grid-cols-2 md:gap-6">
          <div className="min-w-0 space-y-5 sm:space-y-6">{leftGroups.map(renderThemeBlock)}</div>
          <div className="min-w-0 space-y-5 sm:space-y-6">{rightGroups.map(renderThemeBlock)}</div>
        </div>

        {startError && (
          <div className="mt-4 rounded-xl border border-rose-500/35 bg-rose-500/10 px-4 py-3 text-sm text-rose-300">
            {startError}
          </div>
        )}

        <div className="mt-5 flex flex-col-reverse gap-2.5 border-t border-white/10 pt-4 sm:flex-row sm:flex-wrap sm:items-center sm:justify-between sm:gap-4">
          <button
            type="button"
            onClick={onBackToSalon}
            className="inline-flex min-h-[44px] w-full items-center justify-center gap-2 rounded-xl border border-white/15 bg-white/5 px-4 py-2.5 text-xs font-bold text-slate-200 hover:bg-white/10 transition-colors cursor-pointer sm:w-auto"
          >
            <ArrowLeft className="h-4 w-4" />
            <span>Retour au salon</span>
          </button>

          {isHost && (
            <button
              type="button"
              disabled={starting || loadedQuestionCount === 0}
              onClick={onStartGame}
              className={`${
                isStreamerMode ? 'arcade-btn-twitch' : 'arcade-btn-amber'
              } inline-flex min-h-[48px] w-full items-center justify-center gap-2 rounded-xl px-6 py-3 text-sm font-extrabold disabled:cursor-not-allowed disabled:opacity-45 cursor-pointer sm:w-auto`}
            >
              <Play className="h-4 w-4 fill-current" />
              <span>
                {starting
                  ? 'Lancement...'
                  : `Lancer la partie (${loadedQuestionCount} questions)`}
              </span>
            </button>
          )}
        </div>
      </section>
    </motion.div>
  );
}
