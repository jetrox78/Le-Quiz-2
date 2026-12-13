import { ArrowLeft, ArrowRight, CheckCircle2, Hash, LogOut, Play, Radio, Users } from 'lucide-react';
import { AnimatePresence, motion } from 'motion/react';
import React, { useEffect, useRef, useState } from 'react';
import { isTrustedOAuthOrigin } from '../lib/oauthOrigin.ts';
import type { TwitchAuthStatus } from '../shared/types.ts';

interface RoomPreviewInfo {
  ok: boolean;
  code?: string;
  hostName?: string;
  playerCount?: number;
  error?: string;
}

interface LandingViewProps {
  initialInviteCode: string | null;
  twitchAuth: TwitchAuthStatus;
  onRefreshTwitchAuth: () => Promise<void>;
  onTwitchLogout: () => Promise<void>;
  onCreateRoom: (nickname: string) => Promise<void>;
  onCreateStreamerRoom: () => Promise<void>;
  onJoinRoom: (code: string, nickname: string) => Promise<void>;
  onPreviewRoom: (code: string) => Promise<RoomPreviewInfo>;
  onClearInvite: () => void;
  error: string | null;
  loading: boolean;
}

type LandingStep = 'choose' | 'create' | 'join' | 'streamer';

function TwitchGlyph({ className = 'h-4 w-4' }: { className?: string }) {
  return (
    <svg viewBox="0 0 24 24" aria-hidden="true" className={`fill-current ${className}`}>
      <path d="M11.571 4.714h1.715v5.143H11.57zm4.715 0H18v5.143h-1.714zM6 0L1.714 4.286v15.428h5.143V24l4.286-4.286h3.428L22.286 12V0zm14.571 11.143l-3.428 3.428h-3.429l-3 3v-3H6.857V1.714h13.714Z" />
    </svg>
  );
}

export function LandingView({
  initialInviteCode,
  twitchAuth,
  onRefreshTwitchAuth,
  onTwitchLogout,
  onCreateRoom,
  onCreateStreamerRoom,
  onJoinRoom,
  onPreviewRoom,
  onClearInvite,
  error,
  loading,
}: LandingViewProps) {
  const [step, setStep] = useState<LandingStep>('choose');
  const [hostNick, setHostNick] = useState('');
  const [codeChars, setCodeChars] = useState<string[]>(['', '', '', '']);
  const [joinNick, setJoinNick] = useState('');
  const [preview, setPreview] = useState<RoomPreviewInfo | null>(null);
  const [oauthConnecting, setOauthConnecting] = useState(false);
  const [oauthError, setOauthError] = useState<string | null>(null);

  const popupRef = useRef<Window | null>(null);
  const pollTimerRef = useRef<number | null>(null);

  const codeRefs = [
    useRef<HTMLInputElement>(null),
    useRef<HTMLInputElement>(null),
    useRef<HTMLInputElement>(null),
    useRef<HTMLInputElement>(null),
  ];
  const joinNickRef = useRef<HTMLInputElement>(null);

  const stopPolling = () => {
    if (pollTimerRef.current !== null) {
      window.clearInterval(pollTimerRef.current);
      pollTimerRef.current = null;
    }
  };

  useEffect(() => {
    const handleMessage = (event: MessageEvent) => {
      if (!isTrustedOAuthOrigin(event.origin)) return;
      if (!popupRef.current || event.source !== popupRef.current) return;
      if (event.data?.type === 'OAUTH_AUTH_SUCCESS') {
        stopPolling();
        popupRef.current = null;
        setOauthConnecting(false);
        setOauthError(null);
        void onRefreshTwitchAuth();
      } else if (event.data?.type === 'OAUTH_AUTH_ERROR') {
        stopPolling();
        popupRef.current = null;
        setOauthConnecting(false);
        setOauthError(event.data.error || 'Connexion Twitch annulée ou échouée.');
      }
    };
    window.addEventListener('message', handleMessage);
    return () => {
      window.removeEventListener('message', handleMessage);
      stopPolling();
    };
  }, [onRefreshTwitchAuth]);

  const handleConnectTwitch = async () => {
    setOauthError(null);
    setOauthConnecting(true);
    try {
      const response = await fetch('/api/auth/url', { credentials: 'include' });
      const data = (await response.json()) as { url?: string; error?: string };
      if (!response.ok || !data.url) {
        throw new Error(data.error || 'Impossible de lancer la connexion Twitch.');
      }

      const popup = window.open(data.url, 'oauth_popup', 'width=600,height=720');
      if (!popup) {
        setOauthConnecting(false);
        setOauthError('Autorisez les popups pour connecter votre compte Twitch.');
        return;
      }

      popupRef.current = popup;
      stopPolling();
      pollTimerRef.current = window.setInterval(() => {
        if (!popup.closed) return;
        stopPolling();
        popupRef.current = null;
        setOauthConnecting(false);
        void onRefreshTwitchAuth();
      }, 500);
    } catch (err) {
      setOauthConnecting(false);
      setOauthError(err instanceof Error ? err.message : 'Erreur Twitch OAuth');
    }
  };

  const fullCode = codeChars.join('');

  useEffect(() => {
    if (!initialInviteCode) {
      setPreview(null);
      return;
    }
    onPreviewRoom(initialInviteCode).then((res) => setPreview(res));
  }, [initialInviteCode, onPreviewRoom]);

  useEffect(() => {
    if (step !== 'join') return;
    if (fullCode.length === 4) {
      onPreviewRoom(fullCode).then((res) => setPreview(res));
    } else {
      setPreview(null);
    }
  }, [step, fullCode, onPreviewRoom]);

  const handleSelectStep = (next: LandingStep) => {
    setStep(next);
    setPreview(null);
  };

  const handleCodeChange = (index: number, rawVal: string) => {
    const cleaned = rawVal.toUpperCase().replace(/[^A-Z0-9]/g, '');
    if (!cleaned) {
      const next = [...codeChars];
      next[index] = '';
      setCodeChars(next);
      return;
    }

    if (cleaned.length > 1) {
      const next = [...codeChars];
      for (let i = 0; i < 4 - index && i < cleaned.length; i++) {
        next[index + i] = cleaned[i];
      }
      setCodeChars(next);
      const nextEmpty = next.findIndex((c) => !c);
      if (nextEmpty >= 0) {
        codeRefs[nextEmpty].current?.focus();
      } else {
        joinNickRef.current?.focus();
      }
      return;
    }

    const next = [...codeChars];
    next[index] = cleaned[0];
    setCodeChars(next);
    if (index < 3) {
      codeRefs[index + 1].current?.focus();
    } else {
      joinNickRef.current?.focus();
    }
  };

  const handleCodeKeyDown = (index: number, e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'Backspace' && !codeChars[index] && index > 0) {
      codeRefs[index - 1].current?.focus();
    }
  };

  const handleHostSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!hostNick.trim() || loading) return;
    onCreateRoom(hostNick.trim());
  };

  const handleJoinSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const code = initialInviteCode || fullCode;
    if (code.length < 4 || !joinNick.trim() || loading) return;
    onJoinRoom(code, joinNick.trim());
  };

  // Direct Invite Link (?code=XXXX)
  if (initialInviteCode) {
    return (
      <main className="relative z-10 mx-auto flex w-full max-w-md flex-1 flex-col justify-center px-3.5 py-6 sm:px-4 sm:py-10">
        <motion.div
          initial={{ opacity: 0, scale: 0.96, y: 12 }}
          animate={{ opacity: 1, scale: 1, y: 0 }}
          transition={{ duration: 0.24, ease: [0.16, 1, 0.3, 1] }}
          className="arcade-surface rounded-2xl p-5 sm:rounded-3xl sm:p-8"
        >
          <div className="text-center">
            <p className="text-xs font-semibold uppercase tracking-widest text-sky-400">
              Invitation directe
            </p>
            <div className="mt-3 flex justify-center gap-2 sm:gap-2.5">
              {initialInviteCode.split('').map((ch, idx) => (
                <span
                  key={idx}
                  className="flex h-12 w-11 items-center justify-center rounded-xl border border-amber-400/50 bg-[#070A10]/90 font-mono text-2xl font-extrabold text-amber-400 sm:h-13 sm:w-12"
                >
                  {ch}
                </span>
              ))}
            </div>

            {preview?.ok && (
              <p className="mt-4 inline-flex items-center gap-2 text-sm text-slate-300">
                <Users className="h-4 w-4 text-sky-400" />
                <span>
                  Salon de <strong className="text-white">{preview.hostName}</strong> ·{' '}
                  <span className="tabular-nums">{preview.playerCount}</span> connecté
                  {(preview.playerCount ?? 0) > 1 ? 's' : ''}
                </span>
              </p>
            )}
          </div>

          {preview && !preview.ok && (
            <div className="mt-5 rounded-xl border border-rose-500/35 bg-rose-500/10 px-4 py-3 text-center text-sm text-rose-300">
              {preview.error || 'Salon introuvable.'}
            </div>
          )}

          {error && (
            <div className="mt-5 rounded-xl border border-rose-500/35 bg-rose-500/10 px-4 py-3 text-center text-sm text-rose-300">
              {error}
            </div>
          )}

          <form onSubmit={handleJoinSubmit} className="mt-6 space-y-4">
            <input
              type="text"
              autoFocus
              maxLength={20}
              value={joinNick}
              onChange={(e) => setJoinNick(e.target.value)}
              placeholder="Entrez votre pseudo..."
              className="w-full rounded-xl border border-white/15 bg-[#070A10]/85 px-4 py-3.5 text-center text-base font-medium text-white placeholder:text-slate-500 focus:border-sky-400 focus:outline-none"
              required
            />

            <button
              type="submit"
              disabled={loading || joinNick.trim().length < 2}
              className="arcade-btn-sky flex w-full items-center justify-center gap-2 rounded-xl px-6 py-3.5 text-base font-extrabold disabled:cursor-not-allowed disabled:opacity-45 cursor-pointer"
            >
              <span>{loading ? 'Connexion...' : 'Entrer dans le salon'}</span>
              <ArrowRight className="h-4 w-4" />
            </button>
          </form>

          <button
            type="button"
            onClick={onClearInvite}
            className="mt-5 block w-full text-center text-xs text-slate-400 hover:text-white transition-colors cursor-pointer"
          >
            Retour à l’accueil
          </button>
        </motion.div>
      </main>
    );
  }

  return (
    <main className="relative z-10 mx-auto flex w-full min-w-0 max-w-2xl flex-1 flex-col items-center justify-center px-3.5 py-6 sm:px-6 sm:py-12">
      {/* Compact Brand & Graphic Quiz Emblem */}
      <motion.div
        initial={{ opacity: 0, y: -10 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 0.28, ease: [0.16, 1, 0.3, 1] }}
        className="mb-6 text-center sm:mb-8"
      >
        {/* 4-color arcade quiz geometric mark */}
        <div className="mx-auto mb-4 flex items-center justify-center gap-2 sm:mb-5" aria-hidden="true">
          <span className="flex h-8 w-8 items-center justify-center rounded-xl bg-amber-400 font-display text-base font-extrabold text-slate-950 shadow-[0_3px_0_#B45309] sm:h-9 sm:w-9 sm:text-lg">
            ?
          </span>
          <span className="flex h-8 w-8 items-center justify-center rounded-xl bg-sky-400 font-mono text-xs font-extrabold text-slate-950 shadow-[0_3px_0_#0369A1] sm:h-9 sm:w-9 sm:text-sm">
            A
          </span>
          <span className="flex h-8 w-8 items-center justify-center rounded-xl bg-emerald-400 font-mono text-xs font-extrabold text-slate-950 shadow-[0_3px_0_#047857] sm:h-9 sm:w-9 sm:text-sm">
            B
          </span>
          <span className="flex h-8 w-8 items-center justify-center rounded-xl bg-rose-400 font-mono text-xs font-extrabold text-slate-950 shadow-[0_3px_0_#BE123C] sm:h-9 sm:w-9 sm:text-sm">
            C
          </span>
        </div>

        <h1 className="font-display text-4xl font-extrabold tracking-tight text-white sm:text-6xl [text-wrap:balance]">
          Le Quiz
        </h1>
        <p className="mt-2 text-sm text-slate-400 sm:mt-2.5 sm:text-base">
          Affrontez vos amis ou votre communauté en direct.
        </p>
      </motion.div>

      {error && (
        <motion.div
          initial={{ opacity: 0, y: -4 }}
          animate={{ opacity: 1, y: 0 }}
          className="mb-5 w-full max-w-md rounded-xl border border-rose-500/40 bg-rose-500/15 px-4 py-3 text-center text-sm text-rose-200 backdrop-blur-md"
        >
          {error}
        </motion.div>
      )}

      {/* Stage */}
      <div className="w-full min-w-0">
        <AnimatePresence mode="wait">
          {step === 'choose' && (
            <motion.div
              key="step-choose"
              initial={{ opacity: 0, y: 10 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -8 }}
              transition={{ duration: 0.18, ease: [0.16, 1, 0.3, 1] }}
              className="flex flex-col items-center gap-6"
            >
              <div className="flex w-full flex-col items-center justify-center gap-3.5 sm:flex-row sm:gap-4">
                <button
                  type="button"
                  onClick={() => handleSelectStep('create')}
                  className="arcade-btn-amber inline-flex min-h-[50px] w-full sm:w-auto items-center justify-center gap-2.5 rounded-xl px-7 py-3.5 text-base font-extrabold whitespace-nowrap cursor-pointer"
                >
                  <Play className="h-4 w-4 fill-current" />
                  <span>Créer une partie</span>
                </button>

                <button
                  type="button"
                  onClick={() => handleSelectStep('join')}
                  className="arcade-btn-secondary inline-flex min-h-[50px] w-full sm:w-auto items-center justify-center gap-2.5 rounded-xl px-7 py-3.5 text-base font-bold whitespace-nowrap cursor-pointer"
                >
                  <Hash className="h-4 w-4 text-sky-400" />
                  <span>Rejoindre un salon</span>
                </button>
              </div>

              <button
                type="button"
                onClick={() => handleSelectStep('streamer')}
                className="arcade-btn-twitch inline-flex min-h-[48px] w-full max-w-md items-center justify-center gap-2.5 rounded-xl px-6 py-3 text-sm font-extrabold cursor-pointer sm:w-auto"
              >
                <TwitchGlyph className="h-4 w-4 shrink-0" />
                <span>Mode Streamer · Chat Twitch</span>
              </button>

              <p className="text-xs text-slate-500">
                QCM · Blindtest · Vidéo · Réponse libre
              </p>
            </motion.div>
          )}

          {step === 'create' && (
            <motion.div
              key="step-create"
              initial={{ opacity: 0, y: 12, scale: 0.98 }}
              animate={{ opacity: 1, y: 0, scale: 1 }}
              exit={{ opacity: 0, y: -10, scale: 0.98 }}
              transition={{ duration: 0.2, ease: [0.16, 1, 0.3, 1] }}
              className="arcade-surface mx-auto w-full max-w-md rounded-2xl p-5 sm:p-7"
            >
              <button
                type="button"
                onClick={() => handleSelectStep('choose')}
                className="inline-flex min-h-[36px] items-center gap-1.5 text-xs font-semibold text-slate-400 hover:text-white transition-colors cursor-pointer"
              >
                <ArrowLeft className="h-4 w-4" />
                <span>Retour</span>
              </button>

              <div className="mt-3 flex items-center gap-3.5 sm:mt-4">
                <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl border border-amber-400/40 bg-amber-400/15 font-display text-lg font-extrabold text-amber-300 sm:h-12 sm:w-12">
                  {hostNick.trim() ? hostNick.trim().slice(0, 2).toUpperCase() : '?'}
                </div>
                <div className="min-w-0">
                  <h2 className="font-display text-lg font-bold text-white sm:text-xl">
                    Créer une partie
                  </h2>
                  <p className="text-xs text-slate-400">Entrez votre pseudo d’hôte</p>
                </div>
              </div>

              <form onSubmit={handleHostSubmit} className="mt-5 space-y-4">
                <input
                  type="text"
                  autoFocus
                  maxLength={20}
                  value={hostNick}
                  onChange={(e) => setHostNick(e.target.value)}
                  placeholder="Pseudo d’hôte..."
                  className="w-full rounded-xl border border-white/15 bg-[#070A10]/85 px-4 py-3 text-base font-medium text-white placeholder:text-slate-500 focus:border-amber-400 focus:outline-none"
                  required
                />

                <button
                  type="submit"
                  disabled={loading || hostNick.trim().length < 2}
                  className="arcade-btn-amber flex min-h-[48px] w-full items-center justify-center gap-2 rounded-xl px-6 py-3.5 text-base font-extrabold disabled:cursor-not-allowed disabled:opacity-45 cursor-pointer"
                >
                  <span>{loading ? 'Création...' : 'Lancer le salon'}</span>
                  <ArrowRight className="h-4 w-4" />
                </button>
              </form>
            </motion.div>
          )}

          {step === 'join' && (
            <motion.div
              key="step-join"
              initial={{ opacity: 0, y: 12, scale: 0.98 }}
              animate={{ opacity: 1, y: 0, scale: 1 }}
              exit={{ opacity: 0, y: -10, scale: 0.98 }}
              transition={{ duration: 0.2, ease: [0.16, 1, 0.3, 1] }}
              className="arcade-surface mx-auto w-full max-w-md rounded-2xl p-5 sm:p-7"
            >
              <button
                type="button"
                onClick={() => handleSelectStep('choose')}
                className="inline-flex min-h-[36px] items-center gap-1.5 text-xs font-semibold text-slate-400 hover:text-white transition-colors cursor-pointer"
              >
                <ArrowLeft className="h-4 w-4" />
                <span>Retour</span>
              </button>

              <div className="mt-3 sm:mt-4">
                <h2 className="font-display text-lg font-bold text-white sm:text-xl">
                  Rejoindre un salon
                </h2>
                <p className="mt-1 text-xs text-slate-400">
                  Saisissez le code à 4 caractères puis votre pseudo
                </p>
              </div>

              <form onSubmit={handleJoinSubmit} className="mt-5 space-y-4">
                <div className="flex justify-center gap-2.5 sm:gap-3">
                  {codeChars.map((ch, idx) => (
                    <input
                      key={idx}
                      ref={codeRefs[idx]}
                      type="text"
                      inputMode="text"
                      autoFocus={idx === 0}
                      maxLength={4}
                      value={ch}
                      onChange={(e) => handleCodeChange(idx, e.target.value)}
                      onKeyDown={(e) => handleCodeKeyDown(idx, e)}
                      aria-label={`Caractère ${idx + 1} du code`}
                      className={`h-13 w-12 rounded-xl border bg-[#070A10]/90 text-center font-mono text-2xl font-extrabold uppercase transition-all focus:outline-none sm:h-14 sm:w-13 ${
                        ch
                          ? 'border-amber-400 text-amber-400'
                          : 'border-white/15 text-white focus:border-sky-400'
                      }`}
                    />
                  ))}
                </div>

                {preview && preview.ok && (
                  <p className="text-center text-xs font-medium text-emerald-300">
                    Salon de <strong>{preview.hostName}</strong> · {preview.playerCount} joueur
                    {(preview.playerCount ?? 0) > 1 ? 's' : ''}
                  </p>
                )}
                {preview && !preview.ok && (
                  <p className="text-center text-xs font-medium text-rose-400">
                    Aucune partie active avec ce code
                  </p>
                )}

                <input
                  ref={joinNickRef}
                  type="text"
                  maxLength={20}
                  value={joinNick}
                  onChange={(e) => setJoinNick(e.target.value)}
                  placeholder="Votre pseudo..."
                  className="w-full rounded-xl border border-white/15 bg-[#070A10]/85 px-4 py-3 text-center text-base font-medium text-white placeholder:text-slate-500 focus:border-sky-400 focus:outline-none"
                  required
                />

                <button
                  type="submit"
                  disabled={loading || fullCode.length < 4 || joinNick.trim().length < 2}
                  className="arcade-btn-sky flex min-h-[48px] w-full items-center justify-center gap-2 rounded-xl px-6 py-3.5 text-base font-extrabold disabled:cursor-not-allowed disabled:opacity-45 cursor-pointer"
                >
                  <span>{loading ? 'Connexion...' : 'Entrer dans le salon'}</span>
                  <ArrowRight className="h-4 w-4" />
                </button>
              </form>
            </motion.div>
          )}

          {step === 'streamer' && (
            <motion.div
              key="step-streamer"
              initial={{ opacity: 0, y: 12, scale: 0.98 }}
              animate={{ opacity: 1, y: 0, scale: 1 }}
              exit={{ opacity: 0, y: -10, scale: 0.98 }}
              transition={{ duration: 0.2, ease: [0.16, 1, 0.3, 1] }}
              className="streamer-surface mx-auto w-full max-w-md rounded-2xl p-5 sm:p-7"
            >
              <button
                type="button"
                onClick={() => {
                  setOauthError(null);
                  handleSelectStep('choose');
                }}
                className="inline-flex min-h-[36px] items-center gap-1.5 text-xs font-semibold text-violet-300/80 hover:text-white transition-colors cursor-pointer"
              >
                <ArrowLeft className="h-4 w-4" />
                <span>Retour</span>
              </button>

              <div className="mt-3 flex items-center gap-3.5 sm:mt-4">
                <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl border border-violet-400/45 bg-violet-500/20 text-violet-300 sm:h-12 sm:w-12">
                  <Radio className="h-5 w-5" />
                </div>
                <div className="min-w-0">
                  <h2 className="font-display text-lg font-bold text-white sm:text-xl">
                    Mode Streamer Twitch
                  </h2>
                  <p className="text-xs text-violet-200/80">
                    Vous jouez ici, vos viewers répondent dans votre chat Twitch.
                  </p>
                </div>
              </div>

              {oauthError && (
                <div className="mt-4 rounded-xl border border-rose-500/40 bg-rose-500/15 px-3.5 py-2.5 text-xs text-rose-200">
                  {oauthError}
                </div>
              )}

              {twitchAuth.connected && twitchAuth.user ? (
                <div className="mt-5 space-y-4">
                  <div className="flex items-center justify-between gap-3 rounded-xl border border-violet-400/35 bg-[#090B16]/80 p-3.5">
                    <div className="flex min-w-0 items-center gap-3">
                      {twitchAuth.user.profileImageUrl ? (
                        <img
                          src={twitchAuth.user.profileImageUrl}
                          alt={twitchAuth.user.displayName}
                          className="h-10 w-10 shrink-0 rounded-full border border-violet-400/50 object-cover"
                        />
                      ) : (
                        <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-violet-500/30 text-violet-200">
                          <TwitchGlyph className="h-5 w-5" />
                        </div>
                      )}
                      <div className="min-w-0">
                        <p className="truncate text-sm font-bold text-white">
                          {twitchAuth.user.displayName}
                        </p>
                        <p className="inline-flex items-center gap-1 text-[11px] font-semibold text-emerald-400">
                          <CheckCircle2 className="h-3.5 w-3.5 shrink-0" />
                          <span className="truncate">@{twitchAuth.user.login} connecté</span>
                        </p>
                      </div>
                    </div>

                    <button
                      type="button"
                      onClick={() => void onTwitchLogout()}
                      title="Déconnecter Twitch"
                      className="inline-flex min-h-[36px] shrink-0 items-center gap-1.5 rounded-lg border border-white/15 bg-white/5 px-2.5 py-1.5 text-xs font-medium text-slate-300 hover:border-rose-500/50 hover:text-rose-300 transition-colors cursor-pointer"
                    >
                      <LogOut className="h-3.5 w-3.5" />
                      <span className="hidden sm:inline">Déconnexion</span>
                    </button>
                  </div>

                  <button
                    type="button"
                    disabled={loading}
                    onClick={() => void onCreateStreamerRoom()}
                    className="arcade-btn-twitch flex min-h-[48px] w-full items-center justify-center gap-2 rounded-xl px-6 py-3.5 text-base font-extrabold disabled:cursor-not-allowed disabled:opacity-50 cursor-pointer"
                  >
                    <TwitchGlyph className="h-4 w-4" />
                    <span>{loading ? 'Ouverture du studio...' : 'Ouvrir le Studio Streamer'}</span>
                  </button>
                </div>
              ) : (
                <div className="mt-5 space-y-4">
                  <div className="rounded-xl border border-violet-400/25 bg-[#090B16]/75 p-3.5 text-xs leading-relaxed text-slate-300">
                    <p>
                      Connectez votre chaîne Twitch via OAuth pour relier automatiquement votre chat en direct au classement et aux questions.
                    </p>
                    {!twitchAuth.configured && (
                      <p className="mt-2 font-mono text-[11px] text-amber-300 break-all">
                        URL de callback : {`${window.location.origin}/auth/callback`}
                      </p>
                    )}
                  </div>

                  <button
                    type="button"
                    disabled={oauthConnecting}
                    onClick={() => void handleConnectTwitch()}
                    className="arcade-btn-twitch flex min-h-[48px] w-full items-center justify-center gap-2.5 rounded-xl px-6 py-3.5 text-base font-extrabold disabled:cursor-not-allowed disabled:opacity-55 cursor-pointer"
                  >
                    <TwitchGlyph className="h-4 w-4" />
                    <span>{oauthConnecting ? 'Connexion en cours...' : 'Se connecter avec Twitch'}</span>
                  </button>
                </div>
              )}
            </motion.div>
          )}
        </AnimatePresence>
      </div>
    </main>
  );
}
