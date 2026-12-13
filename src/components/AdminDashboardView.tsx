import {
  ArrowLeft,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  ChevronUp,
  Eye,
  EyeOff,
  History,
  Layers,
  Lock,
  LogOut,
  Pencil,
  Plus,
  RefreshCw,
  Search,
  Trash2,
  X,
} from 'lucide-react';
import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { ALL_CATEGORIES, ALL_DIFFICULTIES } from '../shared/types.ts';
import type {
  AnswerMode,
  GameHistoryRecord,
  MediaType,
  QuestionDifficulty,
  QuizQuestion,
} from '../shared/types.ts';

type AdminTab = 'overview' | 'questions' | 'history';

interface AdminOverviewData {
  totalQuestions: number;
  qcmCount: number;
  freeCount: number;
  byCategory: Record<string, number>;
  byDifficulty: Record<QuestionDifficulty, number>;
  activeRoomsCount: number;
  historyCount: number;
  latestGame: GameHistoryRecord | null;
  postgres: {
    configured: boolean;
    connected: boolean;
  };
}

interface QuestionsListResponse {
  items: QuizQuestion[];
  total: number;
  page: number;
  limit: number;
  totalPages: number;
  categories: string[];
}

interface QuestionFormState {
  prompt: string;
  category: string;
  difficulty: QuestionDifficulty;
  answerMode: AnswerMode;
  mediaType: MediaType;
  mediaUrl: string;
  options: string[];
  correctIndex: number;
  correctAnswerDisplay: string;
  acceptedAnswersText: string;
  disableTypoTolerance: boolean;
  explanation: string;
}

const DIFFICULTY_LABELS: Record<QuestionDifficulty, string> = {
  facile: 'Facile',
  moyen: 'Moyen',
  difficile: 'Difficile',
};

function createEmptyForm(defaultCategory = ALL_CATEGORIES[0] || 'Culture générale'): QuestionFormState {
  return {
    prompt: '',
    category: defaultCategory,
    difficulty: 'moyen',
    answerMode: 'qcm',
    mediaType: 'none',
    mediaUrl: '',
    options: ['', '', '', ''],
    correctIndex: 0,
    correctAnswerDisplay: '',
    acceptedAnswersText: '',
    disableTypoTolerance: false,
    explanation: '',
  };
}

function formFromQuestion(q: QuizQuestion): QuestionFormState {
  const opts = q.options && q.options.length > 0 ? [...q.options] : ['', '', '', ''];
  while (opts.length < 4) opts.push('');
  const primaryDisplay = q.correctAnswerDisplay || q.acceptedAnswers?.[0] || '';
  const extraVariants = (q.acceptedAnswers ?? []).filter((a) => a !== primaryDisplay);
  return {
    prompt: q.prompt,
    category: q.category,
    difficulty: q.difficulty ?? 'moyen',
    answerMode: q.answerMode,
    mediaType: q.mediaType ?? 'none',
    mediaUrl: q.mediaUrl ?? '',
    options: opts.slice(0, 4),
    correctIndex: q.correctIndex ?? 0,
    correctAnswerDisplay: primaryDisplay,
    acceptedAnswersText: extraVariants.join('\n'),
    disableTypoTolerance: Boolean(q.disableTypoTolerance),
    explanation: q.explanation ?? '',
  };
}

function formatDateTime(ts: number): string {
  try {
    return new Intl.DateTimeFormat('fr-FR', {
      day: '2-digit',
      month: '2-digit',
      year: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
    }).format(new Date(ts));
  } catch {
    return '—';
  }
}

function formatDuration(startedAt: number, endedAt: number): string {
  const sec = Math.max(0, Math.round((endedAt - startedAt) / 1000));
  const min = Math.floor(sec / 60);
  const rem = sec % 60;
  if (min === 0) return `${rem} s`;
  return `${min} min ${String(rem).padStart(2, '0')} s`;
}

export function AdminDashboardView() {
  const [adminToken, setAdminToken] = useState<string | null>(null);
  const [authLoading, setAuthLoading] = useState(true);
  const [needsSetup, setNeedsSetup] = useState(false);
  const [secretConfigured, setSecretConfigured] = useState(true);

  const [passwordInput, setPasswordInput] = useState('');
  const [confirmPasswordInput, setConfirmPasswordInput] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [authError, setAuthError] = useState<string | null>(null);
  const [authSubmitting, setAuthSubmitting] = useState(false);

  const [activeTab, setActiveTab] = useState<AdminTab>('overview');

  // Overview state
  const [overview, setOverview] = useState<AdminOverviewData | null>(null);
  const [overviewLoading, setOverviewLoading] = useState(false);

  // Questions manager state
  const [questionsData, setQuestionsData] = useState<QuestionsListResponse | null>(null);
  const [questionsLoading, setQuestionsLoading] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [categoryFilter, setCategoryFilter] = useState('');
  const [difficultyFilter, setDifficultyFilter] = useState<'' | QuestionDifficulty>('');
  const [modeFilter, setModeFilter] = useState<'' | AnswerMode>('');
  const [page, setPage] = useState(1);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [actionBanner, setActionBanner] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);

  // Create / Edit modal state
  const [editorOpen, setEditorOpen] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [formState, setFormState] = useState<QuestionFormState>(() => createEmptyForm());
  const [formSaving, setFormSaving] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);

  // History state
  const [historyItems, setHistoryItems] = useState<GameHistoryRecord[]>([]);
  const [historyLoading, setHistoryLoading] = useState(false);
  const [historySearch, setHistorySearch] = useState('');
  const [historyModeFilter, setHistoryModeFilter] = useState<'all' | 'normal' | 'streamer'>('all');
  const [showTestGames, setShowTestGames] = useState(true);
  const [expandedHistoryId, setExpandedHistoryId] = useState<string | null>(null);
  const [confirmDeleteHistoryId, setConfirmDeleteHistoryId] = useState<string | null>(null);

  const adminFetch = useCallback(
    async (url: string, init: RequestInit = {}) => {
      const headers = new Headers(init.headers);
      if (adminToken) {
        headers.set('Authorization', `Bearer ${adminToken}`);
      }
      if (init.body && !headers.has('Content-Type')) {
        headers.set('Content-Type', 'application/json');
      }
      const res = await fetch(url, { ...init, headers });
      if (res.status === 401 && adminToken) {
        setAdminToken(null);
        setAuthError('Votre session a expiré. Veuillez vous reconnecter.');
      }
      return res;
    },
    [adminToken],
  );

  useEffect(() => {
    let active = true;
    (async () => {
      try {
        const res = await fetch('/api/admin/status');
        if (res.ok && active) {
          const data = (await res.json()) as {
            secretConfigured: boolean;
            needsSetup: boolean;
            authenticated: boolean;
          };
          setSecretConfigured(data.secretConfigured);
          setNeedsSetup(data.needsSetup);
        }
      } catch {
        // ignore
      } finally {
        if (active) setAuthLoading(false);
      }
    })();
    return () => {
      active = false;
    };
  }, []);

  const loadOverview = useCallback(async () => {
    if (!adminToken) return;
    setOverviewLoading(true);
    try {
      const res = await adminFetch('/api/admin/overview');
      if (res.ok) {
        const data = (await res.json()) as AdminOverviewData;
        setOverview(data);
      }
    } finally {
      setOverviewLoading(false);
    }
  }, [adminToken, adminFetch]);

  const loadQuestions = useCallback(async () => {
    if (!adminToken) return;
    setQuestionsLoading(true);
    try {
      const params = new URLSearchParams({
        page: String(page),
        limit: '25',
      });
      if (searchQuery.trim()) params.set('q', searchQuery.trim());
      if (categoryFilter) params.set('category', categoryFilter);
      if (difficultyFilter) params.set('difficulty', difficultyFilter);
      if (modeFilter) params.set('answerMode', modeFilter);

      const res = await adminFetch(`/api/admin/questions?${params.toString()}`);
      if (res.ok) {
        const data = (await res.json()) as QuestionsListResponse;
        setQuestionsData(data);
      }
    } finally {
      setQuestionsLoading(false);
    }
  }, [adminToken, adminFetch, page, searchQuery, categoryFilter, difficultyFilter, modeFilter]);

  const loadHistory = useCallback(async () => {
    if (!adminToken) return;
    setHistoryLoading(true);
    try {
      const res = await adminFetch('/api/admin/history');
      if (res.ok) {
        const data = (await res.json()) as { items: GameHistoryRecord[] };
        setHistoryItems(data.items ?? []);
      }
    } finally {
      setHistoryLoading(false);
    }
  }, [adminToken, adminFetch]);

  useEffect(() => {
    if (!adminToken) return;
    void loadOverview();
  }, [adminToken, loadOverview]);

  useEffect(() => {
    if (!adminToken || activeTab !== 'questions') return;
    const t = setTimeout(() => {
      void loadQuestions();
    }, 150);
    return () => clearTimeout(t);
  }, [adminToken, activeTab, loadQuestions]);

  useEffect(() => {
    if (!adminToken || activeTab !== 'history') return;
    void loadHistory();
  }, [adminToken, activeTab, loadHistory]);

  const handleAuthSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setAuthError(null);
    if (!passwordInput) {
      setAuthError('Veuillez saisir le mot de passe.');
      return;
    }
    if (needsSetup && passwordInput !== confirmPasswordInput) {
      setAuthError('Les deux mots de passe ne correspondent pas.');
      return;
    }

    setAuthSubmitting(true);
    try {
      const endpoint = needsSetup ? '/api/admin/setup' : '/api/admin/login';
      const res = await fetch(endpoint, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ password: passwordInput }),
      });
      const data = (await res.json()) as { ok?: boolean; token?: string; error?: string };
      if (!res.ok || !data.token) {
        setAuthError(data.error || 'Accès refusé.');
        return;
      }
      setAdminToken(data.token);
      setNeedsSetup(false);
      setPasswordInput('');
      setConfirmPasswordInput('');
    } catch {
      setAuthError('Impossible de contacter le serveur.');
    } finally {
      setAuthSubmitting(false);
    }
  };

  const handleLogout = async () => {
    try {
      await adminFetch('/api/admin/logout', { method: 'POST' });
    } catch {
      // ignore
    }
    setAdminToken(null);
    setOverview(null);
    setQuestionsData(null);
    setHistoryItems([]);
  };

  const openCreateModal = () => {
    setEditingId(null);
    setFormState(createEmptyForm(categoryFilter || ALL_CATEGORIES[0] || 'Culture générale'));
    setFormError(null);
    setEditorOpen(true);
  };

  const openEditModal = (q: QuizQuestion) => {
    setEditingId(q.id);
    setFormState(formFromQuestion(q));
    setFormError(null);
    setEditorOpen(true);
  };

  const handleSaveQuestion = async (e: React.FormEvent) => {
    e.preventDefault();
    setFormError(null);

    let qcmOptions: string[] | undefined;
    let qcmCorrectIndex: number | undefined;

    if (formState.answerMode === 'qcm') {
      const indexedOptions = formState.options
        .map((o, idx) => ({ text: o.trim(), originalIdx: idx }))
        .filter((entry) => entry.text.length > 0);
      if (indexedOptions.length < 2) {
        setFormError('Veuillez renseigner au moins 2 choix non vides.');
        return;
      }
      const mappedIdx = indexedOptions.findIndex(
        (entry) => entry.originalIdx === formState.correctIndex,
      );
      if (mappedIdx === -1) {
        setFormError('La bonne réponse sélectionnée ne peut pas être vide.');
        return;
      }
      qcmOptions = indexedOptions.map((entry) => entry.text);
      qcmCorrectIndex = mappedIdx;
    }

    setFormSaving(true);

    try {
      const acceptedList = formState.acceptedAnswersText
        .split(/\n|,/)
        .map((s) => s.trim())
        .filter(Boolean);

      const payload = {
        prompt: formState.prompt.trim(),
        category: formState.category.trim(),
        difficulty: formState.difficulty,
        answerMode: formState.answerMode,
        mediaType: formState.mediaType,
        mediaUrl: formState.mediaType === 'none' ? undefined : formState.mediaUrl.trim(),
        options: qcmOptions,
        correctIndex: qcmCorrectIndex,
        correctAnswerDisplay:
          formState.answerMode === 'free' ? formState.correctAnswerDisplay.trim() : undefined,
        acceptedAnswers: formState.answerMode === 'free' ? acceptedList : undefined,
        disableTypoTolerance:
          formState.answerMode === 'free' ? formState.disableTypoTolerance : undefined,
        explanation: formState.explanation.trim() || undefined,
      };

      const url = editingId
        ? `/api/admin/questions/${encodeURIComponent(editingId)}`
        : '/api/admin/questions';
      const method = editingId ? 'PUT' : 'POST';

      const res = await adminFetch(url, {
        method,
        body: JSON.stringify(payload),
      });
      const data = (await res.json()) as { ok?: boolean; error?: string };
      if (!res.ok || !data.ok) {
        setFormError(data.error || 'Enregistrement impossible.');
        return;
      }

      setEditorOpen(false);
      setActionBanner({
        type: 'ok',
        text: editingId ? 'Question mise à jour.' : 'Nouvelle question ajoutée.',
      });
      await Promise.all([loadQuestions(), loadOverview()]);
    } catch {
      setFormError('Erreur réseau lors de la sauvegarde.');
    } finally {
      setFormSaving(false);
    }
  };

  const handleDeleteQuestion = async (id: string) => {
    setConfirmDeleteId(null);
    try {
      const res = await adminFetch(`/api/admin/questions/${encodeURIComponent(id)}`, {
        method: 'DELETE',
      });
      const data = (await res.json()) as { ok?: boolean; error?: string };
      if (!res.ok || !data.ok) {
        setActionBanner({ type: 'err', text: data.error || 'Suppression impossible.' });
        return;
      }
      setActionBanner({ type: 'ok', text: 'Question supprimée.' });
      await Promise.all([loadQuestions(), loadOverview()]);
    } catch {
      setActionBanner({ type: 'err', text: 'Erreur réseau lors de la suppression.' });
    }
  };

  const handleDeleteHistory = async (id: string) => {
    setConfirmDeleteHistoryId(null);
    try {
      const res = await adminFetch(`/api/admin/history/${encodeURIComponent(id)}`, {
        method: 'DELETE',
      });
      if (res.ok) {
        setHistoryItems((prev) => prev.filter((item) => item.id !== id));
        void loadOverview();
      }
    } catch {
      // ignore
    }
  };

  const filteredHistory = useMemo(() => {
    const q = historySearch.trim().toLowerCase();
    return historyItems.filter((item) => {
      if (historyModeFilter !== 'all' && item.mode !== historyModeFilter) return false;
      if (!showTestGames && item.isTestGame) return false;
      if (!q) return true;
      const haystack = [
        item.roomCode,
        item.streamerChannel ?? '',
        ...item.players.map((p) => `${p.nickname} ${p.twitchLogin ?? ''}`),
      ]
        .join(' ')
        .toLowerCase();
      return haystack.includes(q);
    });
  }, [historyItems, historySearch, historyModeFilter, showTestGames]);

  const categoryOptions = useMemo(() => {
    const set = new Set<string>(ALL_CATEGORIES);
    if (overview) {
      for (const c of Object.keys(overview.byCategory)) set.add(c);
    }
    if (questionsData) {
      for (const c of questionsData.categories) set.add(c);
    }
    return Array.from(set).sort((a, b) => a.localeCompare(b, 'fr'));
  }, [overview, questionsData]);

  if (authLoading) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-[#090C15] px-4 text-sm text-slate-400">
        Chargement de l’espace de gestion...
      </div>
    );
  }

  if (!adminToken) {
    return (
      <div className="flex min-h-screen flex-col items-center justify-center bg-[#090C15] px-4 py-10 text-slate-100">
        <div className="w-full max-w-md rounded-2xl border border-white/10 bg-[#0E1320] p-6 sm:p-8">
          <div className="flex items-center gap-3">
            <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-amber-400/30 bg-amber-400/10 text-amber-300">
              <Lock className="h-5 w-5" />
            </div>
            <div>
              <h1 className="font-display text-xl font-bold tracking-tight text-white">
                {needsSetup ? 'Configurer l’accès admin' : 'Gestion du Quiz'}
              </h1>
              <p className="text-xs text-slate-400">
                Espace réservé à l’administration
              </p>
            </div>
          </div>

          {needsSetup && !secretConfigured && (
            <p className="mt-4 rounded-xl border border-amber-400/25 bg-amber-400/8 px-3.5 py-2.5 text-xs leading-relaxed text-amber-200">
              Le secret <code className="font-mono font-semibold">ADMIN_PASSWORD</code> n’est pas encore défini. Créez un mot de passe initial ci-dessous (remplacé automatiquement dès que le secret sera configuré).
            </p>
          )}

          <form onSubmit={handleAuthSubmit} className="mt-6 space-y-4">
            <div>
              <label htmlFor="admin-password" className="block text-xs font-semibold text-slate-300">
                {needsSetup ? 'Nouveau mot de passe (8 caractères min.)' : 'Mot de passe administrateur'}
              </label>
              <div className="relative mt-1.5">
                <input
                  id="admin-password"
                  type={showPassword ? 'text' : 'password'}
                  autoFocus
                  autoComplete={needsSetup ? 'new-password' : 'current-password'}
                  value={passwordInput}
                  onChange={(e) => setPasswordInput(e.target.value)}
                  placeholder="••••••••••••"
                  className="min-h-[44px] w-full rounded-xl border border-white/12 bg-[#070A12] px-3.5 py-2.5 pr-11 text-sm text-white placeholder:text-slate-600 focus:border-amber-400 focus:outline-none"
                />
                <button
                  type="button"
                  onClick={() => setShowPassword((v) => !v)}
                  aria-label={showPassword ? 'Masquer le mot de passe' : 'Afficher le mot de passe'}
                  className="absolute right-2.5 top-1/2 -translate-y-1/2 rounded-lg p-1.5 text-slate-400 hover:text-white cursor-pointer"
                >
                  {showPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                </button>
              </div>
            </div>

            {needsSetup && (
              <div>
                <label htmlFor="admin-password-confirm" className="block text-xs font-semibold text-slate-300">
                  Confirmer le mot de passe
                </label>
                <input
                  id="admin-password-confirm"
                  type={showPassword ? 'text' : 'password'}
                  autoComplete="new-password"
                  value={confirmPasswordInput}
                  onChange={(e) => setConfirmPasswordInput(e.target.value)}
                  placeholder="••••••••••••"
                  className="mt-1.5 min-h-[44px] w-full rounded-xl border border-white/12 bg-[#070A12] px-3.5 py-2.5 text-sm text-white placeholder:text-slate-600 focus:border-amber-400 focus:outline-none"
                />
              </div>
            )}

            {authError && (
              <p className="rounded-xl border border-rose-500/35 bg-rose-500/10 px-3.5 py-2.5 text-xs text-rose-300">
                {authError}
              </p>
            )}

            <button
              type="submit"
              disabled={authSubmitting}
              className="min-h-[44px] w-full rounded-xl bg-amber-400 px-4 py-2.5 text-sm font-bold text-slate-950 transition-colors hover:bg-amber-300 disabled:opacity-50 cursor-pointer"
            >
              {authSubmitting
                ? 'Vérification...'
                : needsSetup
                  ? 'Enregistrer et ouvrir l’atelier'
                  : 'Se connecter'}
            </button>
          </form>

          <div className="mt-5 border-t border-white/10 pt-4 text-center">
            <a
              href="/"
              className="inline-flex items-center gap-1.5 text-xs font-medium text-slate-400 hover:text-white transition-colors"
            >
              <ArrowLeft className="h-3.5 w-3.5" />
              <span>Retour à l’accueil</span>
            </a>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-[#090C15] text-slate-100">
      {/* Top Bar Contract: 3 zones */}
      <header className="border-b border-white/10 bg-[#0C101B]">
        <div className="mx-auto flex max-w-7xl items-center justify-between gap-8 px-4 py-3.5 sm:px-6 lg:px-8">
          <span className="font-display text-lg font-bold tracking-tight text-white whitespace-nowrap shrink-0">
            Atelier Jetrox
          </span>

          <nav className="hidden md:flex items-center gap-6 text-sm font-medium">
            <button
              type="button"
              onClick={() => setActiveTab('overview')}
              className={`whitespace-nowrap shrink-0 pb-0.5 transition-colors cursor-pointer ${
                activeTab === 'overview'
                  ? 'border-b-2 border-amber-400 text-white'
                  : 'text-slate-400 hover:text-white'
              }`}
            >
              Vue d’ensemble
            </button>
            <button
              type="button"
              onClick={() => setActiveTab('questions')}
              className={`whitespace-nowrap shrink-0 pb-0.5 transition-colors cursor-pointer ${
                activeTab === 'questions'
                  ? 'border-b-2 border-amber-400 text-white'
                  : 'text-slate-400 hover:text-white'
              }`}
            >
              Questions
            </button>
            <button
              type="button"
              onClick={() => setActiveTab('history')}
              className={`whitespace-nowrap shrink-0 pb-0.5 transition-colors cursor-pointer ${
                activeTab === 'history'
                  ? 'border-b-2 border-amber-400 text-white'
                  : 'text-slate-400 hover:text-white'
              }`}
            >
              Historique
            </button>
          </nav>

          <div className="flex items-center gap-3 shrink-0">
            <a
              href="/"
              className="hidden sm:inline-flex items-center gap-1.5 text-xs font-medium text-slate-400 hover:text-white transition-colors whitespace-nowrap shrink-0"
            >
              <ArrowLeft className="h-3.5 w-3.5" />
              <span>Retour au site</span>
            </a>
            <button
              type="button"
              onClick={handleLogout}
              className="inline-flex min-h-[38px] items-center gap-1.5 rounded-lg border border-white/12 bg-white/[0.04] px-3.5 py-2 text-xs font-semibold text-slate-200 hover:border-white/25 hover:bg-white/[0.08] transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              <LogOut className="h-3.5 w-3.5" />
              <span>Déconnexion</span>
            </button>
          </div>
        </div>

        {/* Mobile sub-navigation */}
        <div className="flex items-center gap-2 border-t border-white/8 px-4 py-2 md:hidden overflow-x-auto">
          {(
            [
              { id: 'overview', label: 'Vue d’ensemble' },
              { id: 'questions', label: 'Questions' },
              { id: 'history', label: 'Historique' },
            ] as const
          ).map((tab) => (
            <button
              key={tab.id}
              type="button"
              onClick={() => setActiveTab(tab.id)}
              className={`min-h-[36px] rounded-lg px-3 py-1.5 text-xs font-semibold whitespace-nowrap shrink-0 cursor-pointer ${
                activeTab === tab.id
                  ? 'bg-amber-400 text-slate-950'
                  : 'text-slate-300 hover:bg-white/5'
              }`}
            >
              {tab.label}
            </button>
          ))}
        </div>
      </header>

      <main className="mx-auto max-w-7xl space-y-6 px-4 py-6 sm:px-6 lg:px-8 lg:py-8">
        {actionBanner && (
          <div
            className={`flex items-center justify-between gap-3 rounded-xl border px-4 py-3 text-sm ${
              actionBanner.type === 'ok'
                ? 'border-emerald-400/35 bg-emerald-500/10 text-emerald-200'
                : 'border-rose-500/35 bg-rose-500/10 text-rose-300'
            }`}
          >
            <span>{actionBanner.text}</span>
            <button
              type="button"
              onClick={() => setActionBanner(null)}
              aria-label="Fermer le message"
              className="rounded p-1 hover:bg-white/10 cursor-pointer"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        )}

        {/* TAB 1: OVERVIEW ENCARTS */}
        {activeTab === 'overview' && (
          <div className="space-y-6">
            <div className="flex flex-col gap-2 sm:flex-row sm:items-end sm:justify-between">
              <div>
                <h1 className="font-display text-2xl font-bold tracking-tight text-white sm:text-3xl [text-wrap:balance]">
                  Gestion du Quiz
                </h1>
                <p className="mt-1 text-sm text-slate-400">
                  {overview?.postgres.configured
                    ? overview.postgres.connected
                      ? 'Base PostgreSQL connectée et synchronisée en direct.'
                      : 'Base PostgreSQL hors ligne, mode secours actif.'
                    : 'Mode local actif sans base PostgreSQL externe.'}
                </p>
              </div>
              <button
                type="button"
                onClick={openCreateModal}
                className="inline-flex min-h-[42px] items-center justify-center gap-2 rounded-xl bg-amber-400 px-4 py-2 text-sm font-bold text-slate-950 transition-colors hover:bg-amber-300 whitespace-nowrap shrink-0 cursor-pointer"
              >
                <Plus className="h-4 w-4" />
                <span>Ajouter une question</span>
              </button>
            </div>

            {/* Key Stats Strip */}
            <section className="grid grid-cols-2 divide-y divide-white/8 rounded-2xl border border-white/10 bg-[#0E1320] lg:grid-cols-4 lg:divide-x lg:divide-y-0">
              <div className="p-5">
                <p className="text-xs font-medium text-slate-400">Banque de questions</p>
                <p className="mt-1.5 font-mono text-3xl font-bold tabular-nums text-white">
                  {overviewLoading && !overview ? '—' : overview?.totalQuestions ?? 0}
                </p>
                <p className="mt-1 text-xs text-slate-400 tabular-nums">
                  {overview?.qcmCount ?? 0} QCM · {overview?.freeCount ?? 0} libres
                </p>
              </div>
              <div className="p-5">
                <p className="text-xs font-medium text-slate-400">Niveaux de difficulté</p>
                <p className="mt-1.5 font-mono text-3xl font-bold tabular-nums text-white">
                  {overview?.byDifficulty.difficile ?? 0}
                </p>
                <p className="mt-1 text-xs text-slate-400 tabular-nums">
                  Facile {overview?.byDifficulty.facile ?? 0} · Moyen {overview?.byDifficulty.moyen ?? 0}
                </p>
              </div>
              <div className="p-5">
                <p className="text-xs font-medium text-slate-400">Parties enregistrées</p>
                <p className="mt-1.5 font-mono text-3xl font-bold tabular-nums text-white">
                  {overview?.historyCount ?? 0}
                </p>
                <p className="mt-1 text-xs text-slate-400">
                  {overview?.latestGame
                    ? `Dernière : ${formatDateTime(overview.latestGame.endedAt)}`
                    : 'Aucune partie terminée'}
                </p>
              </div>
              <div className="p-5">
                <p className="text-xs font-medium text-slate-400">Salons en direct</p>
                <p className="mt-1.5 font-mono text-3xl font-bold tabular-nums text-white">
                  {overview?.activeRoomsCount ?? 0}
                </p>
                <p className="mt-1 text-xs text-slate-400">Actuellement ouverts sur le serveur</p>
              </div>
            </section>

            {/* Primary Modules (Encarts) */}
            <section className="grid grid-cols-1 gap-6 lg:grid-cols-2">
              {/* Encart 1: Questions */}
              <article className="flex flex-col justify-between rounded-2xl border border-white/10 bg-[#0E1320] p-6">
                <div>
                  <div className="flex items-center justify-between gap-3">
                    <h2 className="font-display text-lg font-bold text-white">
                      Gestion des questions
                    </h2>
                    <Layers className="h-5 w-5 text-amber-400 shrink-0" />
                  </div>
                  <p className="mt-2 text-sm leading-relaxed text-slate-300">
                    Consultez l’ensemble des questions, ajoutez de nouvelles questions QCM ou libres, corrigez des intitulés ou supprimez des entrées. Les changements s’appliquent immédiatement aux nouveaux salons.
                  </p>

                  <div className="mt-5 divide-y divide-white/8 border-y border-white/8 text-sm">
                    <div className="flex items-center justify-between py-2.5">
                      <span className="text-slate-400">Questions QCM</span>
                      <span className="font-mono font-semibold tabular-nums text-white">
                        {overview?.qcmCount ?? 0}
                      </span>
                    </div>
                    <div className="flex items-center justify-between py-2.5">
                      <span className="text-slate-400">Questions réponse libre</span>
                      <span className="font-mono font-semibold tabular-nums text-white">
                        {overview?.freeCount ?? 0}
                      </span>
                    </div>
                    <div className="flex items-center justify-between py-2.5">
                      <span className="text-slate-400">Catégories actives</span>
                      <span className="font-mono font-semibold tabular-nums text-white">
                        {overview ? Object.keys(overview.byCategory).length : 0}
                      </span>
                    </div>
                  </div>
                </div>

                <div className="mt-6 flex flex-wrap items-center gap-3">
                  <button
                    type="button"
                    onClick={() => setActiveTab('questions')}
                    className="inline-flex min-h-[42px] items-center justify-center rounded-xl bg-white/10 px-4 py-2 text-sm font-semibold text-white hover:bg-white/15 transition-colors cursor-pointer"
                  >
                    Ouvrir le catalogue
                  </button>
                  <button
                    type="button"
                    onClick={openCreateModal}
                    className="inline-flex min-h-[42px] items-center justify-center gap-1.5 rounded-xl border border-amber-400/35 bg-amber-400/10 px-4 py-2 text-sm font-semibold text-amber-300 hover:bg-amber-400/20 transition-colors cursor-pointer"
                  >
                    <Plus className="h-4 w-4" />
                    <span>Nouvelle question</span>
                  </button>
                </div>
              </article>

              {/* Encart 2: Historique */}
              <article className="flex flex-col justify-between rounded-2xl border border-white/10 bg-[#0E1320] p-6">
                <div>
                  <div className="flex items-center justify-between gap-3">
                    <h2 className="font-display text-lg font-bold text-white">
                      Historique des parties
                    </h2>
                    <History className="h-5 w-5 text-sky-400 shrink-0" />
                  </div>
                  <p className="mt-2 text-sm leading-relaxed text-slate-300">
                    Retrouvez chaque partie jouée sur le site avec le salon, le mode, la date, la durée et la liste complète des pseudos et scores de tous les participants.
                  </p>

                  {overview?.latestGame ? (
                    <div className="mt-5 border-y border-white/8 py-3.5 text-sm">
                      <p className="text-xs font-medium text-slate-400">Dernière partie enregistrée</p>
                      <div className="mt-1.5 flex flex-wrap items-center justify-between gap-2">
                        <span className="font-semibold text-white">
                          {overview.latestGame.mode === 'streamer'
                            ? `Stream #${overview.latestGame.streamerChannel ?? overview.latestGame.roomCode}`
                            : `Salon ${overview.latestGame.roomCode}`}
                        </span>
                        <span className="font-mono text-xs tabular-nums text-slate-400">
                          {formatDateTime(overview.latestGame.endedAt)}
                        </span>
                      </div>
                      <p className="mt-1 text-xs text-slate-300 tabular-nums">
                        {overview.latestGame.totalParticipants} participant{overview.latestGame.totalParticipants > 1 ? 's' : ''} · {overview.latestGame.playedQuestionsCount}/{overview.latestGame.questionCount} questions
                        {overview.latestGame.players[0] && (
                          <> · 1er : <strong className="text-amber-300">{overview.latestGame.players[0].nickname}</strong> ({overview.latestGame.players[0].score} pts)</>
                        )}
                      </p>
                    </div>
                  ) : (
                    <div className="mt-5 border-y border-white/8 py-4 text-xs text-slate-400">
                      Aucune partie terminée enregistrée pour le moment.
                    </div>
                  )}
                </div>

                <div className="mt-6">
                  <button
                    type="button"
                    onClick={() => setActiveTab('history')}
                    className="inline-flex min-h-[42px] items-center justify-center rounded-xl bg-white/10 px-4 py-2 text-sm font-semibold text-white hover:bg-white/15 transition-colors cursor-pointer"
                  >
                    Consulter l’historique complet
                  </button>
                </div>
              </article>
            </section>

            {/* Category Breakdown Directory */}
            {overview && (
              <section className="rounded-2xl border border-white/10 bg-[#0E1320] p-6">
                <div className="flex flex-col gap-1 sm:flex-row sm:items-center sm:justify-between">
                  <h2 className="font-display text-lg font-bold text-white">
                    Répartition par catégorie
                  </h2>
                  <span className="text-xs text-slate-400">
                    Cliquez sur une catégorie pour filtrer les questions
                  </span>
                </div>

                <div className="mt-4 grid grid-cols-1 gap-x-8 divide-y divide-white/8 sm:grid-cols-2 lg:grid-cols-3">
                  {Object.entries(overview.byCategory)
                    .sort((a, b) => b[1] - a[1])
                    .map(([cat, count]) => (
                      <button
                        key={cat}
                        type="button"
                        onClick={() => {
                          setCategoryFilter(cat);
                          setPage(1);
                          setActiveTab('questions');
                        }}
                        className="flex items-center justify-between py-2.5 text-left text-sm hover:text-amber-300 transition-colors cursor-pointer"
                      >
                        <span className="truncate text-slate-200">{cat}</span>
                        <span className="font-mono text-xs font-semibold tabular-nums text-slate-400">
                          {count}
                        </span>
                      </button>
                    ))}
                </div>
              </section>
            )}
          </div>
        )}

        {/* TAB 2: QUESTIONS MANAGER */}
        {activeTab === 'questions' && (
          <div className="space-y-5">
            <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
              <div>
                <h1 className="font-display text-2xl font-bold tracking-tight text-white">
                  Catalogue des questions
                </h1>
                <p className="mt-0.5 text-xs text-slate-400 tabular-nums">
                  {questionsData ? `${questionsData.total} question(s) correspondante(s)` : 'Chargement...'}
                </p>
              </div>
              <button
                type="button"
                onClick={openCreateModal}
                className="inline-flex min-h-[42px] items-center justify-center gap-2 rounded-xl bg-amber-400 px-4 py-2 text-sm font-bold text-slate-950 hover:bg-amber-300 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
              >
                <Plus className="h-4 w-4" />
                <span>Nouvelle question</span>
              </button>
            </div>

            {/* Filters */}
            <div className="grid grid-cols-1 gap-3 rounded-2xl border border-white/10 bg-[#0E1320] p-4 lg:grid-cols-12">
              <div className="relative lg:col-span-4">
                <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-500" />
                <input
                  type="text"
                  value={searchQuery}
                  onChange={(e) => {
                    setSearchQuery(e.target.value);
                    setPage(1);
                  }}
                  placeholder="Rechercher un intitulé, réponse, ID..."
                  className="min-h-[40px] w-full rounded-xl border border-white/12 bg-[#070A12] py-2 pl-9 pr-3 text-sm text-white placeholder:text-slate-500 focus:border-amber-400 focus:outline-none"
                />
              </div>

              <div className="lg:col-span-3">
                <select
                  value={categoryFilter}
                  onChange={(e) => {
                    setCategoryFilter(e.target.value);
                    setPage(1);
                  }}
                  aria-label="Filtrer par catégorie"
                  className="min-h-[40px] w-full rounded-xl border border-white/12 bg-[#070A12] px-3 py-2 text-sm text-white focus:border-amber-400 focus:outline-none"
                >
                  <option value="">Toutes les catégories</option>
                  {categoryOptions.map((cat) => (
                    <option key={cat} value={cat}>
                      {cat}
                    </option>
                  ))}
                </select>
              </div>

              <div className="flex items-center gap-1 rounded-xl border border-white/10 bg-[#070A12] p-1 lg:col-span-3">
                {(['', 'facile', 'moyen', 'difficile'] as const).map((diff) => (
                  <button
                    key={diff || 'all'}
                    type="button"
                    onClick={() => {
                      setDifficultyFilter(diff);
                      setPage(1);
                    }}
                    className={`flex-1 rounded-lg px-2 py-1.5 text-xs font-semibold transition-colors whitespace-nowrap cursor-pointer ${
                      difficultyFilter === diff
                        ? 'bg-amber-400 text-slate-950'
                        : 'text-slate-300 hover:text-white'
                    }`}
                  >
                    {diff ? DIFFICULTY_LABELS[diff] : 'Toutes'}
                  </button>
                ))}
              </div>

              <div className="flex items-center gap-1 rounded-xl border border-white/10 bg-[#070A12] p-1 lg:col-span-2">
                {(['', 'qcm', 'free'] as const).map((mode) => (
                  <button
                    key={mode || 'all'}
                    type="button"
                    onClick={() => {
                      setModeFilter(mode);
                      setPage(1);
                    }}
                    className={`flex-1 rounded-lg px-2 py-1.5 text-xs font-semibold transition-colors whitespace-nowrap cursor-pointer ${
                      modeFilter === mode
                        ? 'bg-sky-400 text-slate-950'
                        : 'text-slate-300 hover:text-white'
                    }`}
                  >
                    {mode === 'qcm' ? 'QCM' : mode === 'free' ? 'Libre' : 'Tous'}
                  </button>
                ))}
              </div>
            </div>

            {/* Questions Table */}
            <div className="overflow-hidden rounded-2xl border border-white/10 bg-[#0E1320]">
              <div className="overflow-x-auto">
                <table className="w-full min-w-[760px] border-collapse text-left text-sm">
                  <thead>
                    <tr className="border-b border-white/10 text-xs font-semibold text-slate-400">
                      <th className="px-4 py-3">Question</th>
                      <th className="px-4 py-3">Réponse attendue</th>
                      <th className="px-4 py-3 text-right">Actions</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-white/8">
                    {questionsLoading ? (
                      <tr>
                        <td colSpan={3} className="px-4 py-10 text-center text-sm text-slate-400">
                          Chargement des questions...
                        </td>
                      </tr>
                    ) : !questionsData || questionsData.items.length === 0 ? (
                      <tr>
                        <td colSpan={3} className="px-4 py-10 text-center text-sm text-slate-400">
                          Aucune question ne correspond à ces filtres.
                        </td>
                      </tr>
                    ) : (
                      questionsData.items.map((q) => {
                        const expectedPreview =
                          q.answerMode === 'qcm'
                            ? q.options?.[q.correctIndex ?? 0] ?? '—'
                            : q.correctAnswerDisplay || q.acceptedAnswers?.[0] || '—';

                        return (
                          <tr key={q.id} className="hover:bg-white/[0.025] transition-colors">
                            <td className="px-4 py-3.5 align-top">
                              <p className="font-medium text-white line-clamp-2">{q.prompt}</p>
                              <p className="mt-1 text-xs text-slate-400">
                                {q.category}
                                <span aria-hidden="true" className="mx-1.5 text-slate-600">·</span>
                                {DIFFICULTY_LABELS[q.difficulty ?? 'moyen']}
                                <span aria-hidden="true" className="mx-1.5 text-slate-600">·</span>
                                {q.answerMode === 'qcm' ? 'QCM' : 'Réponse libre'}
                                {q.mediaType && q.mediaType !== 'none' && (
                                  <>
                                    <span aria-hidden="true" className="mx-1.5 text-slate-600">·</span>
                                    Média : {q.mediaType}
                                  </>
                                )}
                                {q.disableTypoTolerance && (
                                  <>
                                    <span aria-hidden="true" className="mx-1.5 text-slate-600">·</span>
                                    Orthographe stricte
                                  </>
                                )}
                              </p>
                            </td>

                            <td className="max-w-[260px] px-4 py-3.5 align-top text-slate-300">
                              <p className="truncate font-medium text-emerald-300">
                                {expectedPreview}
                              </p>
                              {q.answerMode === 'free' &&
                                q.acceptedAnswers &&
                                q.acceptedAnswers.length > 1 && (
                                  <p className="mt-0.5 truncate text-xs text-slate-400">
                                    +{q.acceptedAnswers.length - 1} variante{q.acceptedAnswers.length > 2 ? 's' : ''}
                                  </p>
                                )}
                            </td>

                            <td className="px-4 py-3.5 align-top text-right whitespace-nowrap">
                              {confirmDeleteId === q.id ? (
                                <div className="inline-flex items-center gap-2">
                                  <button
                                    type="button"
                                    onClick={() => handleDeleteQuestion(q.id)}
                                    className="min-h-[34px] rounded-lg bg-rose-500 px-3 py-1.5 text-xs font-bold text-white hover:bg-rose-400 cursor-pointer"
                                  >
                                    Confirmer
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => setConfirmDeleteId(null)}
                                    className="min-h-[34px] rounded-lg border border-white/12 px-2.5 py-1.5 text-xs text-slate-300 hover:bg-white/5 cursor-pointer"
                                  >
                                    Annuler
                                  </button>
                                </div>
                              ) : (
                                <div className="inline-flex items-center gap-2">
                                  <button
                                    type="button"
                                    onClick={() => openEditModal(q)}
                                    className="inline-flex min-h-[34px] items-center gap-1.5 rounded-lg border border-white/12 px-3 py-1.5 text-xs font-semibold text-slate-200 hover:border-amber-400/50 hover:text-white transition-colors cursor-pointer"
                                  >
                                    <Pencil className="h-3.5 w-3.5" />
                                    <span>Éditer</span>
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => setConfirmDeleteId(q.id)}
                                    aria-label="Supprimer cette question"
                                    className="inline-flex min-h-[34px] items-center gap-1.5 rounded-lg border border-white/12 px-2.5 py-1.5 text-xs font-semibold text-slate-400 hover:border-rose-500/50 hover:text-rose-300 transition-colors cursor-pointer"
                                  >
                                    <Trash2 className="h-3.5 w-3.5" />
                                  </button>
                                </div>
                              )}
                            </td>
                          </tr>
                        );
                      })
                    )}
                  </tbody>
                </table>
              </div>

              {/* Pagination */}
              {questionsData && questionsData.totalPages > 1 && (
                <div className="flex flex-wrap items-center justify-between gap-3 border-t border-white/10 px-4 py-3 text-xs text-slate-400">
                  <span className="font-mono tabular-nums">
                    Page {questionsData.page} / {questionsData.totalPages} · {questionsData.total} questions
                  </span>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      disabled={questionsData.page <= 1}
                      onClick={() => setPage((p) => Math.max(1, p - 1))}
                      className="inline-flex min-h-[34px] items-center gap-1 rounded-lg border border-white/12 px-3 py-1.5 text-xs font-semibold text-slate-200 hover:bg-white/5 disabled:opacity-35 cursor-pointer"
                    >
                      <ChevronLeft className="h-3.5 w-3.5" />
                      <span>Précédent</span>
                    </button>
                    <button
                      type="button"
                      disabled={questionsData.page >= questionsData.totalPages}
                      onClick={() => setPage((p) => Math.min(questionsData.totalPages, p + 1))}
                      className="inline-flex min-h-[34px] items-center gap-1 rounded-lg border border-white/12 px-3 py-1.5 text-xs font-semibold text-slate-200 hover:bg-white/5 disabled:opacity-35 cursor-pointer"
                    >
                      <span>Suivant</span>
                      <ChevronRight className="h-3.5 w-3.5" />
                    </button>
                  </div>
                </div>
              )}
            </div>
          </div>
        )}

        {/* TAB 3: GAME HISTORY */}
        {activeTab === 'history' && (
          <div className="space-y-5">
            <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
              <div>
                <h1 className="font-display text-2xl font-bold tracking-tight text-white">
                  Historique des parties
                </h1>
                <p className="mt-0.5 text-xs text-slate-400 tabular-nums">
                  {filteredHistory.length} partie{filteredHistory.length > 1 ? 's' : ''} affichée{filteredHistory.length > 1 ? 's' : ''}
                </p>
              </div>
              <button
                type="button"
                onClick={() => void loadHistory()}
                disabled={historyLoading}
                className="inline-flex min-h-[40px] items-center justify-center gap-2 rounded-xl border border-white/12 bg-white/[0.04] px-4 py-2 text-xs font-semibold text-slate-200 hover:bg-white/[0.08] transition-colors whitespace-nowrap shrink-0 cursor-pointer"
              >
                <RefreshCw className={`h-3.5 w-3.5 ${historyLoading ? 'animate-spin' : ''}`} />
                <span>Actualiser</span>
              </button>
            </div>

            <div className="flex flex-col gap-3 rounded-2xl border border-white/10 bg-[#0E1320] p-4 sm:flex-row sm:items-center sm:justify-between">
              <div className="relative flex-1">
                <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-500" />
                <input
                  type="text"
                  value={historySearch}
                  onChange={(e) => setHistorySearch(e.target.value)}
                  placeholder="Filtrer par pseudo, chaîne Twitch ou code salon..."
                  className="min-h-[40px] w-full rounded-xl border border-white/12 bg-[#070A12] py-2 pl-9 pr-3 text-sm text-white placeholder:text-slate-500 focus:border-amber-400 focus:outline-none"
                />
              </div>

              <div className="flex flex-wrap items-center gap-3">
                <div className="flex items-center gap-1 rounded-xl border border-white/10 bg-[#070A12] p-1">
                  {(
                    [
                      { id: 'all', label: 'Toutes' },
                      { id: 'normal', label: 'Normales' },
                      { id: 'streamer', label: 'Streamer' },
                    ] as const
                  ).map((m) => (
                    <button
                      key={m.id}
                      type="button"
                      onClick={() => setHistoryModeFilter(m.id)}
                      className={`rounded-lg px-3 py-1.5 text-xs font-semibold transition-colors cursor-pointer ${
                        historyModeFilter === m.id
                          ? 'bg-amber-400 text-slate-950'
                          : 'text-slate-300 hover:text-white'
                      }`}
                    >
                      {m.label}
                    </button>
                  ))}
                </div>

                <label className="inline-flex items-center gap-2 text-xs font-medium text-slate-300 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={showTestGames}
                    onChange={(e) => setShowTestGames(e.target.checked)}
                    className="h-4 w-4 rounded border-white/20 bg-[#070A12] accent-amber-400"
                  />
                  <span>Inclure parties test</span>
                </label>
              </div>
            </div>

            {historyLoading && historyItems.length === 0 ? (
              <div className="rounded-2xl border border-white/10 bg-[#0E1320] p-10 text-center text-sm text-slate-400">
                Chargement de l’historique...
              </div>
            ) : filteredHistory.length === 0 ? (
              <div className="rounded-2xl border border-white/10 bg-[#0E1320] p-10 text-center text-sm text-slate-400">
                Aucune partie enregistrée pour ces critères. Dès qu’une partie se termine sur le site, elle apparaît ici avec tous les pseudos.
              </div>
            ) : (
              <div className="divide-y divide-white/8 overflow-hidden rounded-2xl border border-white/10 bg-[#0E1320]">
                {filteredHistory.map((item) => {
                  const isExpanded = expandedHistoryId === item.id;
                  const winner = item.players[0];

                  return (
                    <div key={item.id} className="p-4 sm:p-5">
                      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                        <div className="min-w-0">
                          <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-sm font-semibold text-white">
                            <span>
                              {item.mode === 'streamer'
                                ? `Mode Streamer (#${item.streamerChannel ?? item.roomCode})`
                                : `Salon ${item.roomCode}`}
                            </span>
                            {item.isTestGame && (
                              <span className="text-xs font-normal text-amber-300">
                                · Partie test
                              </span>
                            )}
                          </div>
                          <p className="mt-1 text-xs text-slate-400 tabular-nums">
                            {formatDateTime(item.endedAt)}
                            <span aria-hidden="true" className="mx-1.5 text-slate-600">·</span>
                            Durée {formatDuration(item.startedAt, item.endedAt)}
                            <span aria-hidden="true" className="mx-1.5 text-slate-600">·</span>
                            {item.playedQuestionsCount}/{item.questionCount} questions
                            <span aria-hidden="true" className="mx-1.5 text-slate-600">·</span>
                            {item.totalParticipants} participant{item.totalParticipants > 1 ? 's' : ''}
                          </p>
                          <p className="mt-1.5 truncate text-xs text-slate-300">
                            Pseudos :{' '}
                            {item.players.length > 0
                              ? item.players
                                  .slice(0, 8)
                                  .map((p) => p.nickname)
                                  .join(', ') +
                                (item.players.length > 8
                                  ? ` et ${item.players.length - 8} autres`
                                  : '')
                              : 'Aucun participant'}
                          </p>
                        </div>

                        <div className="flex flex-wrap items-center gap-2 shrink-0">
                          {winner && (
                            <span className="mr-2 font-mono text-xs tabular-nums text-amber-300">
                              1er : {winner.nickname} ({winner.score} pts)
                            </span>
                          )}

                          <button
                            type="button"
                            onClick={() =>
                              setExpandedHistoryId(isExpanded ? null : item.id)
                            }
                            className="inline-flex min-h-[36px] items-center gap-1.5 rounded-lg border border-white/12 px-3 py-1.5 text-xs font-semibold text-slate-200 hover:border-white/25 hover:bg-white/[0.04] cursor-pointer"
                          >
                            {isExpanded ? (
                              <ChevronUp className="h-3.5 w-3.5" />
                            ) : (
                              <ChevronDown className="h-3.5 w-3.5" />
                            )}
                            <span>{isExpanded ? 'Masquer' : 'Voir tous les pseudos'}</span>
                          </button>

                          {confirmDeleteHistoryId === item.id ? (
                            <div className="inline-flex items-center gap-1.5">
                              <button
                                type="button"
                                onClick={() => handleDeleteHistory(item.id)}
                                className="min-h-[36px] rounded-lg bg-rose-500 px-2.5 py-1.5 text-xs font-bold text-white hover:bg-rose-400 cursor-pointer"
                              >
                                Supprimer
                              </button>
                              <button
                                type="button"
                                onClick={() => setConfirmDeleteHistoryId(null)}
                                className="min-h-[36px] rounded-lg border border-white/12 px-2.5 py-1.5 text-xs text-slate-300 cursor-pointer"
                              >
                                Annuler
                              </button>
                            </div>
                          ) : (
                            <button
                              type="button"
                              onClick={() => setConfirmDeleteHistoryId(item.id)}
                              aria-label="Supprimer cette partie de l'historique"
                              className="inline-flex min-h-[36px] items-center rounded-lg border border-white/12 px-2.5 py-1.5 text-xs text-slate-400 hover:border-rose-500/50 hover:text-rose-300 cursor-pointer"
                            >
                              <Trash2 className="h-3.5 w-3.5" />
                            </button>
                          )}
                        </div>
                      </div>

                      {isExpanded && (
                        <div className="mt-4 border-t border-white/10 pt-4 space-y-3">
                          {item.categories.length > 0 && (
                            <p className="text-xs text-slate-400">
                              Catégories jouées :{' '}
                              <span className="text-slate-200">
                                {item.categories.join(', ')}
                              </span>
                            </p>
                          )}

                          <div className="overflow-x-auto">
                            <table className="w-full min-w-[480px] border-collapse text-left text-xs">
                              <thead>
                                <tr className="border-b border-white/10 text-slate-400">
                                  <th className="py-2 pr-3">Rang</th>
                                  <th className="py-2 pr-3">Pseudo</th>
                                  <th className="py-2 pr-3">Rôle</th>
                                  <th className="py-2 text-right">Score</th>
                                </tr>
                              </thead>
                              <tbody className="divide-y divide-white/6">
                                {item.players.map((p, idx) => (
                                  <tr key={`${p.nickname}-${idx}`}>
                                    <td className="py-2 pr-3 font-mono font-semibold tabular-nums text-slate-400">
                                      #{p.rank}
                                    </td>
                                    <td className="py-2 pr-3 font-medium text-white">
                                      {p.nickname}
                                      {p.twitchLogin && (
                                        <span className="ml-2 font-mono text-purple-300">
                                          @{p.twitchLogin}
                                        </span>
                                      )}
                                    </td>
                                    <td className="py-2 pr-3 text-slate-400">
                                      {p.isHost
                                        ? 'Hôte'
                                        : p.isBot
                                          ? 'Bot'
                                          : p.isTwitchViewer
                                            ? 'Viewer Twitch'
                                            : 'Joueur'}
                                    </td>
                                    <td className="py-2 text-right font-mono font-semibold tabular-nums text-emerald-300">
                                      {p.score} pts
                                    </td>
                                  </tr>
                                ))}
                              </tbody>
                            </table>
                          </div>
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        )}
      </main>

      {/* CREATE / EDIT QUESTION MODAL */}
      {editorOpen && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="question-editor-title"
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4 backdrop-blur-sm"
        >
          <div className="max-h-[92vh] w-full max-w-2xl overflow-y-auto rounded-2xl border border-white/12 bg-[#0E1320] p-5 sm:p-6">
            <div className="flex items-center justify-between gap-3 border-b border-white/10 pb-4">
              <h2 id="question-editor-title" className="font-display text-lg font-bold text-white">
                {editingId ? 'Modifier la question' : 'Nouvelle question'}
              </h2>
              <button
                type="button"
                onClick={() => setEditorOpen(false)}
                aria-label="Fermer"
                className="rounded-lg p-1.5 text-slate-400 hover:bg-white/10 hover:text-white cursor-pointer"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            <form onSubmit={handleSaveQuestion} className="mt-5 space-y-4">
              <div>
                <label className="block text-xs font-semibold text-slate-300">
                  Intitulé de la question
                </label>
                <textarea
                  rows={3}
                  required
                  maxLength={500}
                  value={formState.prompt}
                  onChange={(e) => setFormState((s) => ({ ...s, prompt: e.target.value }))}
                  placeholder="Ex : Quel pays a remporté la Coupe du monde 1998 ?"
                  className="mt-1.5 w-full rounded-xl border border-white/12 bg-[#070A12] px-3.5 py-2.5 text-sm text-white placeholder:text-slate-500 focus:border-amber-400 focus:outline-none"
                />
              </div>

              <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
                <div>
                  <label className="block text-xs font-semibold text-slate-300">Catégorie</label>
                  <select
                    value={formState.category}
                    onChange={(e) => setFormState((s) => ({ ...s, category: e.target.value }))}
                    className="mt-1.5 min-h-[42px] w-full rounded-xl border border-white/12 bg-[#070A12] px-3 py-2 text-sm text-white focus:border-amber-400 focus:outline-none"
                  >
                    {categoryOptions.map((cat) => (
                      <option key={cat} value={cat}>
                        {cat}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="block text-xs font-semibold text-slate-300">Difficulté</label>
                  <select
                    value={formState.difficulty}
                    onChange={(e) =>
                      setFormState((s) => ({
                        ...s,
                        difficulty: e.target.value as QuestionDifficulty,
                      }))
                    }
                    className="mt-1.5 min-h-[42px] w-full rounded-xl border border-white/12 bg-[#070A12] px-3 py-2 text-sm text-white focus:border-amber-400 focus:outline-none"
                  >
                    {ALL_DIFFICULTIES.map((d) => (
                      <option key={d} value={d}>
                        {DIFFICULTY_LABELS[d]}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="block text-xs font-semibold text-slate-300">Mode</label>
                  <div className="mt-1.5 grid grid-cols-2 gap-1 rounded-xl border border-white/12 bg-[#070A12] p-1">
                    {(['qcm', 'free'] as const).map((m) => (
                      <button
                        key={m}
                        type="button"
                        onClick={() => setFormState((s) => ({ ...s, answerMode: m }))}
                        className={`min-h-[32px] rounded-lg text-xs font-bold transition-colors cursor-pointer ${
                          formState.answerMode === m
                            ? 'bg-amber-400 text-slate-950'
                            : 'text-slate-300 hover:text-white'
                        }`}
                      >
                        {m === 'qcm' ? 'QCM' : 'Libre'}
                      </button>
                    ))}
                  </div>
                </div>
              </div>

              {formState.answerMode === 'qcm' ? (
                <div className="space-y-2.5">
                  <label className="block text-xs font-semibold text-slate-300">
                    Choix (cochez la bonne réponse)
                  </label>
                  {formState.options.map((opt, idx) => (
                    <div key={idx} className="flex items-center gap-2.5">
                      <input
                        type="radio"
                        name="qcm-correct-index"
                        checked={formState.correctIndex === idx}
                        onChange={() => setFormState((s) => ({ ...s, correctIndex: idx }))}
                        aria-label={`Bonne réponse ${idx + 1}`}
                        className="h-4 w-4 accent-amber-400 cursor-pointer"
                      />
                      <input
                        type="text"
                        value={opt}
                        onChange={(e) => {
                          const next = [...formState.options];
                          next[idx] = e.target.value;
                          setFormState((s) => ({ ...s, options: next }));
                        }}
                        placeholder={`Option ${String.fromCharCode(65 + idx)}${idx < 2 ? ' (requis)' : ' (optionnel)'}`}
                        className="min-h-[40px] flex-1 rounded-xl border border-white/12 bg-[#070A12] px-3 py-2 text-sm text-white placeholder:text-slate-500 focus:border-amber-400 focus:outline-none"
                      />
                    </div>
                  ))}
                </div>
              ) : (
                <div className="space-y-3">
                  <div>
                    <label className="block text-xs font-semibold text-slate-300">
                      Réponse principale affichée
                    </label>
                    <input
                      type="text"
                      value={formState.correctAnswerDisplay}
                      onChange={(e) =>
                        setFormState((s) => ({ ...s, correctAnswerDisplay: e.target.value }))
                      }
                      placeholder="Ex : Léonard de Vinci"
                      className="mt-1.5 min-h-[40px] w-full rounded-xl border border-white/12 bg-[#070A12] px-3.5 py-2 text-sm text-white placeholder:text-slate-500 focus:border-amber-400 focus:outline-none"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-semibold text-slate-300">
                      Autres variantes acceptées (une par ligne ou séparées par des virgules)
                    </label>
                    <textarea
                      rows={2}
                      value={formState.acceptedAnswersText}
                      onChange={(e) =>
                        setFormState((s) => ({ ...s, acceptedAnswersText: e.target.value }))
                      }
                      placeholder="Ex : Vinci, Leonardo da Vinci"
                      className="mt-1.5 w-full rounded-xl border border-white/12 bg-[#070A12] px-3.5 py-2 text-sm text-white placeholder:text-slate-500 focus:border-amber-400 focus:outline-none"
                    />
                  </div>
                  <label className="inline-flex items-center gap-2.5 text-xs text-slate-300 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={formState.disableTypoTolerance}
                      onChange={(e) =>
                        setFormState((s) => ({
                          ...s,
                          disableTypoTolerance: e.target.checked,
                        }))
                      }
                      className="h-4 w-4 rounded border-white/20 bg-[#070A12] accent-amber-400"
                    />
                    <span>Désactiver la tolérance aux fautes sur cette question (pays, noms proches)</span>
                  </label>
                </div>
              )}

              <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
                <div>
                  <label className="block text-xs font-semibold text-slate-300">Média</label>
                  <select
                    value={formState.mediaType}
                    onChange={(e) =>
                      setFormState((s) => ({ ...s, mediaType: e.target.value as MediaType }))
                    }
                    className="mt-1.5 min-h-[40px] w-full rounded-xl border border-white/12 bg-[#070A12] px-3 py-2 text-sm text-white focus:border-amber-400 focus:outline-none"
                  >
                    <option value="none">Aucun</option>
                    <option value="image">Image</option>
                    <option value="audio">Audio</option>
                    <option value="video">Vidéo</option>
                  </select>
                </div>

                {formState.mediaType !== 'none' && (
                  <div className="sm:col-span-2">
                    <label className="block text-xs font-semibold text-slate-300">
                      URL du média
                    </label>
                    <input
                      type="text"
                      value={formState.mediaUrl}
                      onChange={(e) => setFormState((s) => ({ ...s, mediaUrl: e.target.value }))}
                      placeholder="https://... ou /api/media/..."
                      className="mt-1.5 min-h-[40px] w-full rounded-xl border border-white/12 bg-[#070A12] px-3.5 py-2 text-sm text-white placeholder:text-slate-500 focus:border-amber-400 focus:outline-none"
                    />
                  </div>
                )}
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-300">
                  Explication (optionnelle, affichée à la révélation)
                </label>
                <textarea
                  rows={2}
                  maxLength={600}
                  value={formState.explanation}
                  onChange={(e) => setFormState((s) => ({ ...s, explanation: e.target.value }))}
                  placeholder="Anecdote ou précision affichée après la manche..."
                  className="mt-1.5 w-full rounded-xl border border-white/12 bg-[#070A12] px-3.5 py-2 text-sm text-white placeholder:text-slate-500 focus:border-amber-400 focus:outline-none"
                />
              </div>

              {formError && (
                <p className="rounded-xl border border-rose-500/35 bg-rose-500/10 px-3.5 py-2.5 text-xs text-rose-300">
                  {formError}
                </p>
              )}

              <div className="flex flex-wrap items-center justify-end gap-3 border-t border-white/10 pt-4">
                <button
                  type="button"
                  onClick={() => setEditorOpen(false)}
                  className="min-h-[42px] rounded-xl border border-white/12 px-4 py-2 text-sm font-semibold text-slate-300 hover:bg-white/5 cursor-pointer"
                >
                  Annuler
                </button>
                <button
                  type="submit"
                  disabled={formSaving}
                  className="min-h-[42px] rounded-xl bg-amber-400 px-5 py-2 text-sm font-bold text-slate-950 hover:bg-amber-300 disabled:opacity-50 cursor-pointer"
                >
                  {formSaving
                    ? 'Enregistrement...'
                    : editingId
                      ? 'Enregistrer les modifications'
                      : 'Créer la question'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
