import crypto from 'node:crypto';
import express from 'express';
import cookieParser from 'cookie-parser';
import { createServer } from 'http';
import path from 'path';
import { fileURLToPath } from 'url';
import { Server } from 'socket.io';
import {
  SESSION_COOKIE_NAME,
  STATE_COOKIE_NAME,
  consumeOAuthState,
  consumeSocketAuthTicket,
  createOAuthState,
  createSocketAuthTicket,
  deleteTwitchSession,
  getRedirectUri,
  getTwitchSession,
  isAllowedRequestOrigin,
  parseCookieHeader,
  renderOAuthCallbackHtml,
  saveTwitchSession,
} from './server/oauthHelpers.ts';
import type { TwitchUserProfile } from './server/oauthHelpers.ts';
import {
  createTwitchIrcClient,
  parseTwitchFreeAnswer,
  parseTwitchQcmChoice,
} from './server/twitchIrc.ts';
import type { TwitchChatIncoming, TwitchIrcClient } from './server/twitchIrc.ts';
import { loadQuestionsFromPostgres } from './server/postgresQuestions.ts';
import type { PostgresLoadStatus } from './server/postgresQuestions.ts';
import {
  buildAmbiguousAnswerWords,
  isFreeAnswerMatch,
} from './server/freeAnswerMatcher.ts';
import {
  adminCreateQuestionInPostgres,
  adminDeleteQuestionInPostgres,
  adminUpdateQuestionInPostgres,
  buildQuizQuestionFromInput,
  checkLoginRateLimit,
  claimInitialAdminPassword,
  clearLoginFailures,
  createAdminSessionToken,
  deleteGameHistoryRecord,
  getAdminAuthStatus,
  initAdminSchema,
  isValidAdminToken,
  listGameHistoryRecords,
  recordLoginFailure,
  revokeAdminToken,
  saveGameHistoryRecord,
  validateAdminQuestionInput,
  verifyAdminPassword,
} from './server/adminStore.ts';
import { PROTOTYPE_QUESTIONS } from './src/shared/prototypeQuestions.ts';
import { ALL_CATEGORIES, ALL_DIFFICULTIES } from './src/shared/types.ts';
import type {
  ChatMessage,
  FastestResponderInfo,
  FreeTextTolerance,
  GameHistoryPlayerEntry,
  PlayerInfo,
  PlayerRoundResult,
  QuestionDifficulty,
  QuizQuestion,
  RevealPayload,
  RoomMode,
  RoomPhase,
  RoomSettings,
  RoomStatePayload,
  SanitizedQuestion,
} from './src/shared/types.ts';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = Number(process.env.PORT || 3000);
const CODE_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
const AUTO_REVEAL_MS = 5500;
const START_COUNTDOWN_MS = 3000;
const TEST_ROOM_CODE = 'TEST';
const TEST_AUTO_START_MS = 10000;

const TEST_BOT_NAMES: string[] = [
  'QuizMaster_Bot', 'Lucas_92', 'ChloéFX', 'NéoPixel', 'SoraK',
  'ZeldaFan', 'Kira_77', 'LéaStream', 'MaxTurbo', 'YanisGG',
  'Inès_TV', 'HugoBlitz', 'Camille_fr', 'EnzoV2', 'JadeNova',
  'ThéoCraft', 'Manon_06', 'RayanPro', 'SarahWave', 'LéoArcade',
  'Océane_X', 'Raphaël99', 'ClaraPlay', 'NathanXP', 'EmmaPixel',
  'TomSpeed', 'ZoéTwitch', 'Mehdi_DZ', 'LinaStar', 'Gabin_YT',
  'Julie_fr', 'AxelRush', 'Louna_K', 'SachaQuiz', 'EvaRetro',
  'Benoît44', 'Amélie_V', 'NoéStorm', 'AnaïsGG', 'Milo_33',
  'Nora_Live', 'JulienK', 'Maëva_S', 'AdamZero', 'Alice_B',
  'Romain75', 'Lola_M', 'Victor_X', 'Elise_91', 'Samir_Pro',
  'Célia_N', 'Valentin_R', 'Nina_B', 'Baptiste_T', 'Laura_69',
  'Kévin_FR', 'Margaux_L', 'Dylan_GG', 'Apolline', 'Quentin_Z',
  'Salomé_D', 'Clément_V', 'Agathe_P', 'Jordan_93', 'Pauline_C',
  'Mathis_K', 'Roxane_W', 'Florian_S', 'Elena_M', 'Tanguy_R',
  'Cassandre', 'Simon_78', 'Eva_G', 'Tristan_F', 'Océane_21',
  'Antoine_B', 'Mélissa_T', 'Guillaume_J', 'Jeanne_L', 'Corentin',
  'Bérénice', 'Bastien_59', 'Noémie_A', 'Alexandre_H', 'Victoire_S',
  'Benjamin_O', 'Cécile_M', 'Rémi_84', 'Charline', 'Etienne_P',
  'Fanny_34', 'Loïc_BZH', 'Morgane_K', 'Arnaud_67', 'Sabrina_Z',
  'Yohan_TV', 'Hélène_V', 'Dorian_FR', 'Élodie_13', 'Téo_Nexus',
];

const BOT_WRONG_FREE_ANSWERS = [
  'Je passe',
  'Aucune idée',
  'Peut-être',
  '42',
  'Paris ?',
  'Hésitation',
  'Trop dur !',
];

const STREAMER_TEST_LOGINS = new Set(['jayson7851']);

const TWITCH_SIM_VIEWERS = TEST_BOT_NAMES.map((displayName, idx) => {
  const login =
    displayName
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .toLowerCase()
      .replace(/[^a-z0-9_]/g, '') || `viewer_${idx + 1}`;
  return {
    twitchUserId: `sim-${String(idx + 1).padStart(3, '0')}`,
    login,
    displayName,
  };
});

const TWITCH_SIM_LOBBY_MESSAGES = [
  'Salut le stream !',
  'Chaud pour le quiz !',
  'Let’s gooo !',
  'On est là !',
  'Bonne chance tout le monde',
  'Prêt à tryhard !',
  'Team culture G ce soir',
  'Lance quand tu veux !',
  'Je vise le top 1 ce soir',
  'C’est parti pour la win',
  'Hype !!',
  'Le chat va tout casser',
];

const twitchAvatarCache = new Map<string, string>();
const twitchAvatarPending = new Set<string>();

function getFallbackAvatarUrl(seed: string): string {
  const safeSeed = encodeURIComponent(seed.trim().toLowerCase() || 'viewer');
  return `/api/media/avatar/${safeSeed}.svg`;
}

function escapeXml(str: string): string {
  return str
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function buildTwitchAvatarSvg(rawSeed: string): string {
  const seed = rawSeed.trim() || 'viewer';
  let hash = 2166136261;
  for (let i = 0; i < seed.length; i++) {
    hash ^= seed.charCodeAt(i);
    hash = Math.imul(hash, 16777619) >>> 0;
  }
  const palettes: Array<[string, string, string]> = [
    ['#9146FF', '#5B21B6', '#FDE68A'],
    ['#7C3AED', '#0EA5E9', '#FFFFFF'],
    ['#EC4899', '#7C3AED', '#FFF1F2'],
    ['#10B981', '#0284C7', '#FFFFFF'],
    ['#F59E0B', '#EA580C', '#0F172A'],
    ['#6366F1', '#A855F7', '#F8FAFC'],
    ['#06B6D4', '#3B82F6', '#FFFFFF'],
    ['#F43F5E', '#9333EA', '#FFFFFF'],
  ];
  const [c1, c2, fg] = palettes[hash % palettes.length];
  const cleanLabel = seed.replace(/[^a-zA-Z0-9]/g, '').toUpperCase();
  const initials = escapeXml((cleanLabel.slice(0, 2) || 'TW'));
  const accentX = 18 + (hash % 44);
  const accentY = 16 + ((hash >>> 6) % 24);

  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 96 96" role="img" aria-label="${escapeXml(seed)}">
  <defs>
    <linearGradient id="bg" x1="0%" y1="0%" x2="100%" y2="100%">
      <stop offset="0%" stop-color="${c1}"/>
      <stop offset="100%" stop-color="${c2}"/>
    </linearGradient>
  </defs>
  <rect width="96" height="96" rx="22" fill="url(#bg)"/>
  <circle cx="${accentX}" cy="${accentY}" r="28" fill="#FFFFFF" fill-opacity="0.14"/>
  <circle cx="48" cy="48" r="38" fill="none" stroke="#FFFFFF" stroke-opacity="0.18" stroke-width="2"/>
  <text x="48" y="57" text-anchor="middle" font-family="system-ui, -apple-system, sans-serif" font-size="30" font-weight="800" letter-spacing="1" fill="${fg}">${initials}</text>
</svg>`;
}

interface PlayerSubmission {
  optionIndex?: number;
  freeText?: string;
  submittedAt: number;
  isCorrect: boolean;
  pointsEarned: number;
  answerText: string;
}

interface InternalPlayer extends PlayerInfo {
  socketId: string | null;
  isBot?: boolean;
  isTwitchViewer?: boolean;
  disconnectTimer?: ReturnType<typeof setTimeout>;
}

interface InternalRoom {
  code: string;
  mode: RoomMode;
  streamerChannel?: string;
  streamerAvatarUrl?: string;
  twitchConnected?: boolean;
  twitchStatusText?: string;
  twitchAccessToken?: string;
  twitchClient?: TwitchIrcClient;
  phase: RoomPhase;
  settings: RoomSettings;
  players: Map<string, InternalPlayer>;
  chat: ChatMessage[];
  customQuestions: QuizQuestion[];
  useCustomBankOnly: boolean;
  deck: QuizQuestion[];
  usedQuestionIds: Set<string>;
  currentQuestionIndex: number;
  countdownEndsAt: number | null;
  questionStartedAt: number | null;
  questionEndsAt: number | null;
  submissions: Map<string, PlayerSubmission>;
  reveal: RevealPayload | null;
  isTestRoom?: boolean;
  isTwitchTestSim?: boolean;
  gameRunId?: string;
  gameStartedAt?: number;
  playedQuestionsCount?: number;
  historySaved?: boolean;
  twitchSimLobbyTimer?: ReturnType<typeof setInterval>;
  testAutoStartTimer?: ReturnType<typeof setTimeout>;
  testAutoNoticeTimer?: ReturnType<typeof setTimeout>;
  botTimers: ReturnType<typeof setTimeout>[];
  broadcastThrottleTimer?: ReturnType<typeof setTimeout>;
  lastBroadcastAt?: number;
  countdownTimer?: ReturnType<typeof setTimeout>;
  questionTimer?: ReturnType<typeof setTimeout>;
  autoAdvanceTimer?: ReturnType<typeof setTimeout>;
  cleanupTimer?: ReturnType<typeof setTimeout>;
  createdAt: number;
}

const rooms = new Map<string, InternalRoom>();

function generateRoomCode(): string {
  for (let attempt = 0; attempt < 100; attempt++) {
    let code = '';
    for (let i = 0; i < 4; i++) {
      code += CODE_ALPHABET[Math.floor(Math.random() * CODE_ALPHABET.length)];
    }
    if (!rooms.has(code)) return code;
  }
  return Math.random().toString(36).substring(2, 6).toUpperCase();
}

function generateId(prefix = 'id'): string {
  return `${prefix}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
}

let postgresQuestions: QuizQuestion[] = [];
let runtimeFallbackQuestions: QuizQuestion[] = [...PROTOTYPE_QUESTIONS];
let globalAmbiguousAnswerWords = buildAmbiguousAnswerWords(PROTOTYPE_QUESTIONS);
let postgresStatus: PostgresLoadStatus = {
  configured: false,
  connected: false,
  tableName: null,
  loadedCount: 0,
  error: null,
};

function getGlobalQuestionBank(): QuizQuestion[] {
  return postgresQuestions.length > 0 ? postgresQuestions : runtimeFallbackQuestions;
}

function getRoomQuestionPool(room: InternalRoom): QuizQuestion[] {
  if (room.useCustomBankOnly && room.customQuestions.length > 0) {
    return room.customQuestions;
  }
  const baseBank = getGlobalQuestionBank();
  return [...room.customQuestions, ...baseBank];
}

function getRoomAmbiguousWords(room: InternalRoom): Set<string> {
  if (room.customQuestions.length === 0 && !room.useCustomBankOnly) {
    return globalAmbiguousAnswerWords;
  }
  return buildAmbiguousAnswerWords(getRoomQuestionPool(room));
}

function getCategoryCounts(pool: QuizQuestion[]): Record<string, number> {
  const counts: Record<string, number> = {};
  for (const q of pool) {
    counts[q.category] = (counts[q.category] || 0) + 1;
  }
  return counts;
}

function normalizeQuestionDifficulty(d?: QuestionDifficulty): QuestionDifficulty {
  return d === 'facile' || d === 'moyen' || d === 'difficile' ? d : 'moyen';
}

function getDifficultyCounts(
  pool: QuizQuestion[],
  selectedCategories: Set<string>,
): Record<QuestionDifficulty, number> {
  const counts: Record<QuestionDifficulty, number> = {
    facile: 0,
    moyen: 0,
    difficile: 0,
  };
  for (const q of pool) {
    if (selectedCategories.has(q.category)) {
      counts[normalizeQuestionDifficulty(q.difficulty)] += 1;
    }
  }
  return counts;
}

function filterQuestionsBySettings(
  pool: QuizQuestion[],
  settings: RoomSettings,
): QuizQuestion[] {
  const catSet = new Set(settings.selectedCategories);
  const diffSet = new Set(
    settings.selectedDifficulties !== undefined
      ? settings.selectedDifficulties
      : ALL_DIFFICULTIES,
  );
  return pool.filter(
    (q) => catSet.has(q.category) && diffSet.has(normalizeQuestionDifficulty(q.difficulty)),
  );
}

function sanitizeQuestion(q: QuizQuestion): SanitizedQuestion {
  return {
    id: q.id,
    theme: q.theme,
    category: q.category,
    difficulty: normalizeQuestionDifficulty(q.difficulty),
    prompt: q.prompt,
    answerMode: q.answerMode,
    mediaType: q.mediaType ?? 'none',
    mediaUrl: q.mediaUrl,
    options: q.answerMode === 'qcm' ? q.options : undefined,
  };
}

function shuffle<T>(arr: T[]): T[] {
  const copy = [...arr];
  for (let i = copy.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [copy[i], copy[j]] = [copy[j], copy[i]];
  }
  return copy;
}

function buildBalancedDeck(pool: QuizQuestion[], count: number): QuizQuestion[] {
  if (pool.length === 0 || count <= 0) return [];
  const targetCount = Math.min(count, pool.length);

  // 1. Group questions by category and shuffle each bucket
  const buckets = new Map<string, QuizQuestion[]>();
  const categoryTheme = new Map<string, string>();
  for (const q of pool) {
    const cat = q.category || 'Autres';
    if (!buckets.has(cat)) {
      buckets.set(cat, []);
      categoryTheme.set(cat, q.theme || 'Autres');
    }
    buckets.get(cat)!.push(q);
  }
  for (const [cat, list] of buckets.entries()) {
    buckets.set(cat, shuffle(list));
  }

  // 2. Group categories by theme so smaller games sample evenly across themes & categories
  const byTheme = new Map<string, string[]>();
  for (const cat of buckets.keys()) {
    const theme = categoryTheme.get(cat) || 'Autres';
    if (!byTheme.has(theme)) byTheme.set(theme, []);
    byTheme.get(theme)!.push(cat);
  }
  const themeOrder = shuffle(Array.from(byTheme.keys()));
  for (const theme of themeOrder) {
    byTheme.set(theme, shuffle(byTheme.get(theme)!));
  }

  const interleavedCategories: string[] = [];
  let added = true;
  while (added) {
    added = false;
    for (const theme of themeOrder) {
      const catList = byTheme.get(theme);
      if (catList && catList.length > 0) {
        interleavedCategories.push(catList.shift()!);
        added = true;
      }
    }
  }

  // 3. Round-robin across categories until targetCount questions are selected
  const selectedByCategory = new Map<string, QuizQuestion[]>();
  let pickedCount = 0;
  let roundOrder = [...interleavedCategories];

  while (pickedCount < targetCount && roundOrder.length > 0) {
    const nextRound: string[] = [];
    for (const cat of roundOrder) {
      if (pickedCount >= targetCount) break;
      const bucket = buckets.get(cat);
      if (!bucket || bucket.length === 0) continue;
      const q = bucket.pop()!;
      if (!selectedByCategory.has(cat)) selectedByCategory.set(cat, []);
      selectedByCategory.get(cat)!.push(q);
      pickedCount += 1;
      if (bucket.length > 0) nextRound.push(cat);
    }
    roundOrder = shuffle(nextRound);
  }

  // 4. Order selected questions randomly while avoiding consecutive questions from the same category
  const ordered: QuizQuestion[] = [];
  let lastCategory: string | null = null;

  while (ordered.length < pickedCount) {
    const activeCats = Array.from(selectedByCategory.entries()).filter(
      ([, list]) => list.length > 0,
    );
    if (activeCats.length === 0) break;

    const nonRepeating = activeCats.filter(([cat]) => cat !== lastCategory);
    const candidates = nonRepeating.length > 0 ? nonRepeating : activeCats;
    const totalRemaining = candidates.reduce((sum, [, list]) => sum + list.length, 0);

    let r = Math.random() * totalRemaining;
    let chosenCat = candidates[0][0];
    for (const [cat, list] of candidates) {
      r -= list.length;
      if (r <= 0) {
        chosenCat = cat;
        break;
      }
    }

    const chosenQuestion = selectedByCategory.get(chosenCat)!.pop()!;
    ordered.push(chosenQuestion);
    lastCategory = chosenCat;
  }

  return ordered;
}

function pickReplacementQuestion(
  room: InternalRoom,
  skippedQuestion: QuizQuestion,
): QuizQuestion | null {
  const pool = getRoomQuestionPool(room);
  const filtered = filterQuestionsBySettings(pool, room.settings);
  const unused = filtered.filter((q) => !room.usedQuestionIds.has(q.id));
  if (unused.length === 0) return null;

  const deckCategoryCounts = new Map<string, number>();
  room.deck.forEach((q, idx) => {
    if (idx === room.currentQuestionIndex) return;
    deckCategoryCounts.set(q.category, (deckCategoryCounts.get(q.category) ?? 0) + 1);
  });

  const prevCat =
    room.currentQuestionIndex > 0 ? room.deck[room.currentQuestionIndex - 1]?.category : undefined;
  const nextCat =
    room.currentQuestionIndex + 1 < room.deck.length
      ? room.deck[room.currentQuestionIndex + 1]?.category
      : undefined;

  let bestScore = Infinity;
  let bestCandidates: QuizQuestion[] = [];

  for (const q of unused) {
    const countInDeck = deckCategoryCounts.get(q.category) ?? 0;
    const sameAsSkippedPenalty = q.category === skippedQuestion.category ? 0.45 : 0;
    const adjacentPenalty =
      q.category === prevCat || q.category === nextCat ? 0.25 : 0;
    const score = countInDeck + sameAsSkippedPenalty + adjacentPenalty;

    if (score < bestScore - 1e-6) {
      bestScore = score;
      bestCandidates = [q];
    } else if (Math.abs(score - bestScore) <= 1e-6) {
      bestCandidates.push(q);
    }
  }

  return bestCandidates[Math.floor(Math.random() * bestCandidates.length)] ?? unused[0];
}

function buildRoomState(room: InternalRoom): RoomStatePayload {
  const pool = getRoomQuestionPool(room);
  const selectedSet = new Set(room.settings.selectedCategories);
  const matchingQuestions = filterQuestionsBySettings(pool, room.settings);
  const matchingCount = matchingQuestions.length;
  const canSkipQuestion =
    room.phase === 'QUESTION' &&
    matchingQuestions.some((q) => !room.usedQuestionIds.has(q.id));
  const activeQuestion =
    room.phase === 'QUESTION' && room.deck[room.currentQuestionIndex]
      ? sanitizeQuestion(room.deck[room.currentQuestionIndex])
      : room.phase === 'REVEAL' && room.deck[room.currentQuestionIndex]
        ? sanitizeQuestion(room.deck[room.currentQuestionIndex])
        : null;

  const allPlayers = Array.from(room.players.values());
  const sortedAll = [...allPlayers].sort((a, b) => {
    if (b.score !== a.score) return b.score - a.score;
    return a.nickname.localeCompare(b.nickname);
  });

  const totalPlayersCount = sortedAll.length;
  const connectedPlayersCount = sortedAll.filter((p) => p.connected).length;
  const answeredPlayersCount = sortedAll.filter(
    (p) => p.connected && room.submissions.has(p.id),
  ).length;

  const limit =
    room.phase === 'QUESTION' || room.phase === 'REVEAL'
      ? 10
      : room.phase === 'FINISHED'
        ? 15
        : 24;

  const players: PlayerInfo[] = [];
  sortedAll.forEach((p, idx) => {
    if (idx < limit || (!p.isBot && !p.isTwitchViewer) || p.isHost) {
      players.push({
        id: p.id,
        nickname: p.nickname,
        twitchLogin: p.twitchLogin,
        avatarUrl: p.avatarUrl,
        isHost: p.isHost,
        isBot: p.isBot,
        isTwitchViewer: p.isTwitchViewer,
        connected: p.connected,
        score: p.score,
        streak: p.streak,
        lastDelta: p.lastDelta,
        hasAnsweredCurrent: room.submissions.has(p.id),
        lastAnswerCorrect: p.lastAnswerCorrect,
        rank: idx + 1,
      });
    }
  });

  return {
    code: room.code,
    mode: room.mode,
    streamerChannel: room.streamerChannel,
    streamerAvatarUrl: room.streamerAvatarUrl,
    twitchConnected: room.twitchConnected,
    twitchStatusText: room.twitchStatusText,
    isTwitchTestSim: room.isTwitchTestSim,
    phase: room.phase,
    settings: room.settings,
    players,
    totalPlayersCount,
    connectedPlayersCount,
    answeredPlayersCount,
    chat: room.chat.slice(-80),
    customBankCount: room.customQuestions.length,
    useCustomBankOnly: room.useCustomBankOnly,
    availableQuestionsCount: matchingCount,
    categoryCounts: getCategoryCounts(pool),
    difficultyCounts: getDifficultyCounts(pool, selectedSet),
    currentQuestionIndex: room.currentQuestionIndex,
    totalQuestions: room.deck.length,
    countdownEndsAt: room.countdownEndsAt,
    questionStartedAt: room.questionStartedAt,
    questionEndsAt: room.questionEndsAt,
    currentQuestion: activeQuestion,
    canSkipQuestion,
    reveal: room.reveal,
    serverTime: Date.now(),
  };
}

// Procedural 16-bit PCM WAV synthesis for prototype Blindtest & Musique audio
function synthesizeWav(notes: Array<{ freq: number; dur: number; gap?: number }>, wave: 'square' | 'triangle' = 'square'): Buffer {
  const sampleRate = 22050;
  let totalSamples = 0;
  for (const n of notes) {
    totalSamples += Math.floor((n.dur + (n.gap ?? 0.03)) * sampleRate);
  }
  const dataSize = totalSamples * 2;
  const buffer = Buffer.alloc(44 + dataSize);

  // RIFF header
  buffer.write('RIFF', 0);
  buffer.writeUInt32LE(36 + dataSize, 4);
  buffer.write('WAVE', 8);
  buffer.write('fmt ', 12);
  buffer.writeUInt32LE(16, 16); // PCM chunk size
  buffer.writeUInt16LE(1, 20);  // PCM format
  buffer.writeUInt16LE(1, 22);  // Mono
  buffer.writeUInt32LE(sampleRate, 24);
  buffer.writeUInt32LE(sampleRate * 2, 28);
  buffer.writeUInt16LE(2, 32);
  buffer.writeUInt16LE(16, 34);
  buffer.write('data', 36);
  buffer.writeUInt32LE(dataSize, 40);

  let offset = 44;
  for (const note of notes) {
    const noteSamples = Math.floor(note.dur * sampleRate);
    const gapSamples = Math.floor((note.gap ?? 0.03) * sampleRate);
    for (let i = 0; i < noteSamples; i++) {
      const t = i / sampleRate;
      const env = Math.min(1, i / 200) * Math.min(1, (noteSamples - i) / 400);
      let sample = 0;
      if (note.freq > 0) {
        const phase = (t * note.freq) % 1;
        if (wave === 'square') {
          sample = phase < 0.5 ? 0.28 : -0.28;
        } else {
          sample = 0.45 * (1 - 4 * Math.abs(Math.round(phase - 0.25) - (phase - 0.25)));
        }
      }
      const val = Math.max(-32767, Math.min(32767, Math.round(sample * env * 32767)));
      buffer.writeInt16LE(val, offset);
      offset += 2;
    }
    for (let i = 0; i < gapSamples; i++) {
      buffer.writeInt16LE(0, offset);
      offset += 2;
    }
  }
  return buffer;
}

const AUDIO_TRACKS: Record<string, () => Buffer> = {
  tetris: () =>
    synthesizeWav(
      [
        { freq: 659.25, dur: 0.32 }, // E5
        { freq: 493.88, dur: 0.16 }, // B4
        { freq: 523.25, dur: 0.16 }, // C5
        { freq: 587.33, dur: 0.32 }, // D5
        { freq: 523.25, dur: 0.16 }, // C5
        { freq: 493.88, dur: 0.16 }, // B4
        { freq: 440.0, dur: 0.32 },  // A4
        { freq: 440.0, dur: 0.16 },  // A4
        { freq: 523.25, dur: 0.16 }, // C5
        { freq: 659.25, dur: 0.32 }, // E5
        { freq: 587.33, dur: 0.16 }, // D5
        { freq: 523.25, dur: 0.16 }, // C5
        { freq: 493.88, dur: 0.48 }, // B4
        { freq: 523.25, dur: 0.16 }, // C5
        { freq: 587.33, dur: 0.32 }, // D5
        { freq: 659.25, dur: 0.32 }, // E5
        { freq: 523.25, dur: 0.32 }, // C5
        { freq: 440.0, dur: 0.32 },  // A4
        { freq: 440.0, dur: 0.45 },  // A4
      ],
      'square',
    ),
  beethoven: () =>
    synthesizeWav(
      [
        { freq: 392.0, dur: 0.16, gap: 0.04 }, // G4
        { freq: 392.0, dur: 0.16, gap: 0.04 }, // G4
        { freq: 392.0, dur: 0.16, gap: 0.04 }, // G4
        { freq: 311.13, dur: 0.85, gap: 0.25 }, // Eb4
        { freq: 349.23, dur: 0.16, gap: 0.04 }, // F4
        { freq: 349.23, dur: 0.16, gap: 0.04 }, // F4
        { freq: 349.23, dur: 0.16, gap: 0.04 }, // F4
        { freq: 293.66, dur: 0.95, gap: 0.1 }, // D4
      ],
      'triangle',
    ),
  zelda: () =>
    synthesizeWav(
      [
        { freq: 440.0, dur: 0.15 },  // A4
        { freq: 466.16, dur: 0.15 }, // Bb4
        { freq: 493.88, dur: 0.15 }, // B4
        { freq: 523.25, dur: 0.65 }, // C5
        { freq: 0, dur: 0.15 },
        { freq: 523.25, dur: 0.25 }, // C5
        { freq: 440.0, dur: 0.25 },  // A4
        { freq: 659.25, dur: 0.55 }, // E5
        { freq: 587.33, dur: 0.25 }, // D5
        { freq: 523.25, dur: 0.25 }, // C5
        { freq: 493.88, dur: 0.65 }, // B4
      ],
      'triangle',
    ),
};

const SVG_FLAGS: Record<string, string> = {
  norway: `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 220 160">
    <rect width="220" height="160" fill="#BA0C2F"/>
    <rect x="60" width="40" height="160" fill="#FFFFFF"/>
    <rect y="60" width="220" height="40" fill="#FFFFFF"/>
    <rect x="70" width="20" height="160" fill="#00205B"/>
    <rect y="70" width="220" height="20" fill="#00205B"/>
  </svg>`,
  brazil: `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 220 154">
    <rect width="220" height="154" fill="#009C3B"/>
    <polygon points="110,18 202,77 110,136 18,77" fill="#FFDF00"/>
    <circle cx="110" cy="77" r="34" fill="#002776"/>
    <path d="M 76 74 Q 112 58 144 82" stroke="#FFFFFF" stroke-width="5" fill="none"/>
  </svg>`,
  japan: `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 220 150">
    <rect width="220" height="150" fill="#FFFFFF"/>
    <circle cx="110" cy="75" r="42" fill="#BC002D"/>
  </svg>`,
};

const BASE_COOKIE_OPTIONS = {
  httpOnly: true,
  secure: true,
  sameSite: 'none' as const,
  path: '/',
};

const STATE_COOKIE_BASE = {
  httpOnly: true,
  secure: true,
  sameSite: 'none' as const,
  path: '/auth/callback',
};

async function startServer() {
  const pgLoaded = await loadQuestionsFromPostgres();
  postgresQuestions = pgLoaded.questions;
  postgresStatus = pgLoaded.status;
  if (postgresQuestions.length > 0) {
    globalAmbiguousAnswerWords = buildAmbiguousAnswerWords(postgresQuestions);
  }
  await initAdminSchema();
  if (postgresStatus.configured) {
    console.log(
      `[postgres] connected=${postgresStatus.connected} table=${postgresStatus.tableName ?? 'none'} loaded=${postgresStatus.loadedCount}${postgresStatus.error ? ` error=${postgresStatus.error}` : ''}`,
    );
  }

  const app = express();
  app.set('trust proxy', 1);

  const httpServer = createServer(app);
  const io = new Server(httpServer, {
    cors: { origin: true, credentials: true },
    maxHttpBufferSize: 5e6,
  });

  app.use(express.json({ limit: '5mb' }));
  app.use(cookieParser());

  app.get('/api/health', (_req, res) => {
    res.json({
      ok: true,
      rooms: rooms.size,
      postgres: postgresStatus,
    });
  });

  async function reloadQuestionBankAndBroadcastLobbies() {
    if (postgresStatus.configured) {
      const fresh = await loadQuestionsFromPostgres();
      postgresQuestions = fresh.questions;
      postgresStatus = fresh.status;
    }
    globalAmbiguousAnswerWords = buildAmbiguousAnswerWords(getGlobalQuestionBank());
    for (const room of rooms.values()) {
      if (room.phase === 'LOBBY') {
        io.to(room.code).emit('room:state', buildRoomState(room));
      }
    }
  }

  function extractBearerToken(authHeader: string | undefined): string | undefined {
    if (!authHeader) return undefined;
    const match = authHeader.match(/^Bearer\s+(.+)$/i);
    return match?.[1]?.trim();
  }

  function checkAdminOrigin(req: express.Request, res: express.Response): boolean {
    const origin = req.headers.origin;
    if (!origin) return true;
    if (isAllowedRequestOrigin(origin)) return true;
    try {
      const originHost = new URL(origin).host;
      const reqHost = (req.headers['x-forwarded-host'] as string | undefined) || req.headers.host;
      if (reqHost && originHost === reqHost) return true;
    } catch {
      // invalid origin URL
    }
    res.status(403).json({ error: 'Origine non autorisée.' });
    return false;
  }

  function requireAdminAuth(
    req: express.Request,
    res: express.Response,
    next: express.NextFunction,
  ): void {
    const token = extractBearerToken(req.headers.authorization);
    if (!isValidAdminToken(token)) {
      res.status(401).json({ error: 'Session administrateur invalide ou expirée.' });
      return;
    }
    next();
  }

  // Admin Auth & Management Routes (/atelier-jetrox-gestion-quiz)
  app.get('/api/admin/status', async (req, res) => {
    try {
      const authStatus = await getAdminAuthStatus();
      const token = extractBearerToken(req.headers.authorization);
      res.json({
        ...authStatus,
        authenticated: isValidAdminToken(token),
      });
    } catch {
      res.status(500).json({ error: 'Erreur lors de la vérification du statut admin.' });
    }
  });

  app.post('/api/admin/setup', async (req, res) => {
    if (!checkAdminOrigin(req, res)) return;
    const password = typeof req.body?.password === 'string' ? req.body.password : '';
    const claimed = await claimInitialAdminPassword(password);
    if (!claimed.ok) {
      res.status(400).json({ error: claimed.error || 'Configuration impossible.' });
      return;
    }
    const token = createAdminSessionToken();
    res.json({ ok: true, token });
  });

  app.post('/api/admin/login', async (req, res) => {
    if (!checkAdminOrigin(req, res)) return;
    const ipKey = req.ip || 'unknown';
    const rate = checkLoginRateLimit(ipKey);
    if (!rate.allowed) {
      res.status(429).json({
        error: `Trop de tentatives. Réessayez dans ${rate.retryAfterSec} secondes.`,
      });
      return;
    }

    const password = typeof req.body?.password === 'string' ? req.body.password : '';
    const valid = await verifyAdminPassword(password);
    if (!valid) {
      recordLoginFailure(ipKey);
      res.status(401).json({ error: 'Mot de passe incorrect.' });
      return;
    }
    clearLoginFailures(ipKey);
    const token = createAdminSessionToken();
    res.json({ ok: true, token });
  });

  app.post('/api/admin/logout', (req, res) => {
    if (!checkAdminOrigin(req, res)) return;
    const token = extractBearerToken(req.headers.authorization);
    revokeAdminToken(token);
    res.json({ ok: true });
  });

  app.get('/api/admin/overview', requireAdminAuth, async (_req, res) => {
    const bank = getGlobalQuestionBank();
    const byCategory: Record<string, number> = {};
    const byDifficulty: Record<QuestionDifficulty, number> = {
      facile: 0,
      moyen: 0,
      difficile: 0,
    };
    let qcmCount = 0;
    let freeCount = 0;

    for (const q of bank) {
      byCategory[q.category] = (byCategory[q.category] ?? 0) + 1;
      byDifficulty[normalizeQuestionDifficulty(q.difficulty)] += 1;
      if (q.answerMode === 'qcm') qcmCount += 1;
      else freeCount += 1;
    }

    const history = await listGameHistoryRecords(200);
    res.json({
      totalQuestions: bank.length,
      qcmCount,
      freeCount,
      byCategory,
      byDifficulty,
      activeRoomsCount: rooms.size,
      historyCount: history.length,
      latestGame: history[0] ?? null,
      postgres: {
        configured: postgresStatus.configured,
        connected: postgresStatus.connected,
      },
    });
  });

  app.get('/api/admin/questions', requireAdminAuth, (req, res) => {
    const bank = getGlobalQuestionBank();
    const search = typeof req.query['q'] === 'string' ? req.query['q'].trim().toLowerCase() : '';
    const categoryFilter =
      typeof req.query['category'] === 'string' ? req.query['category'].trim() : '';
    const difficultyFilter =
      typeof req.query['difficulty'] === 'string' ? req.query['difficulty'].trim() : '';
    const modeFilter =
      typeof req.query['answerMode'] === 'string' ? req.query['answerMode'].trim() : '';
    const page = Math.max(1, Number(req.query['page']) || 1);
    const limit = Math.max(10, Math.min(100, Number(req.query['limit']) || 25));

    const filtered = bank.filter((q) => {
      if (categoryFilter && q.category !== categoryFilter) return false;
      if (difficultyFilter && normalizeQuestionDifficulty(q.difficulty) !== difficultyFilter) {
        return false;
      }
      if (modeFilter && q.answerMode !== modeFilter) return false;
      if (search) {
        const haystack = [
          q.id,
          q.prompt,
          q.category,
          q.correctAnswerDisplay ?? '',
          ...(q.options ?? []),
          ...(q.acceptedAnswers ?? []),
        ]
          .join(' ')
          .toLowerCase();
        if (!haystack.includes(search)) return false;
      }
      return true;
    });

    const total = filtered.length;
    const totalPages = Math.max(1, Math.ceil(total / limit));
    const safePage = Math.min(page, totalPages);
    const start = (safePage - 1) * limit;
    const items = filtered.slice(start, start + limit);
    const categories = Array.from(new Set(bank.map((q) => q.category))).sort((a, b) =>
      a.localeCompare(b, 'fr'),
    );

    res.json({
      items,
      total,
      page: safePage,
      limit,
      totalPages,
      categories,
    });
  });

  app.post('/api/admin/questions', requireAdminAuth, async (req, res) => {
    if (!checkAdminOrigin(req, res)) return;
    const validated = validateAdminQuestionInput(req.body);
    if (!validated.ok) {
      res.status(400).json({ error: validated.error });
      return;
    }

    if (postgresStatus.configured) {
      const created = await adminCreateQuestionInPostgres(validated.data);
      if (!created.ok) {
        res.status(500).json({ error: created.error });
        return;
      }
      await reloadQuestionBankAndBroadcastLobbies();
      const createdItem = getGlobalQuestionBank().find((q) => q.id === created.id);
      res.status(201).json({ ok: true, question: createdItem });
      return;
    }

    const newId = `adm-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`;
    const question = buildQuizQuestionFromInput(newId, validated.data);
    runtimeFallbackQuestions.unshift(question);
    await reloadQuestionBankAndBroadcastLobbies();
    res.status(201).json({ ok: true, question });
  });

  app.put('/api/admin/questions/:id', requireAdminAuth, async (req, res) => {
    if (!checkAdminOrigin(req, res)) return;
    const questionId = decodeURIComponent(req.params.id || '').trim();
    if (!questionId) {
      res.status(400).json({ error: 'Identifiant manquant.' });
      return;
    }
    const validated = validateAdminQuestionInput(req.body);
    if (!validated.ok) {
      res.status(400).json({ error: validated.error });
      return;
    }

    if (postgresStatus.configured) {
      const updated = await adminUpdateQuestionInPostgres(questionId, validated.data);
      if (!updated.ok) {
        res.status(404).json({ error: updated.error });
        return;
      }
      await reloadQuestionBankAndBroadcastLobbies();
      const updatedItem = getGlobalQuestionBank().find((q) => q.id === questionId);
      res.json({ ok: true, question: updatedItem });
      return;
    }

    const idx = runtimeFallbackQuestions.findIndex((q) => q.id === questionId);
    if (idx === -1) {
      res.status(404).json({ error: 'Question introuvable.' });
      return;
    }
    const updatedQ = buildQuizQuestionFromInput(questionId, validated.data);
    runtimeFallbackQuestions[idx] = updatedQ;
    await reloadQuestionBankAndBroadcastLobbies();
    res.json({ ok: true, question: updatedQ });
  });

  app.delete('/api/admin/questions/:id', requireAdminAuth, async (req, res) => {
    if (!checkAdminOrigin(req, res)) return;
    const questionId = decodeURIComponent(req.params.id || '').trim();
    if (!questionId) {
      res.status(400).json({ error: 'Identifiant manquant.' });
      return;
    }

    if (postgresStatus.configured) {
      const deleted = await adminDeleteQuestionInPostgres(questionId);
      if (!deleted.ok) {
        res.status(404).json({ error: deleted.error });
        return;
      }
      await reloadQuestionBankAndBroadcastLobbies();
      res.json({ ok: true });
      return;
    }

    const prevLen = runtimeFallbackQuestions.length;
    runtimeFallbackQuestions = runtimeFallbackQuestions.filter((q) => q.id !== questionId);
    if (runtimeFallbackQuestions.length === prevLen) {
      res.status(404).json({ error: 'Question introuvable.' });
      return;
    }
    await reloadQuestionBankAndBroadcastLobbies();
    res.json({ ok: true });
  });

  app.get('/api/admin/history', requireAdminAuth, async (_req, res) => {
    const items = await listGameHistoryRecords(200);
    res.json({ items });
  });

  app.delete('/api/admin/history/:id', requireAdminAuth, async (req, res) => {
    if (!checkAdminOrigin(req, res)) return;
    const historyId = decodeURIComponent(req.params.id || '').trim();
    if (!historyId) {
      res.status(400).json({ error: 'Identifiant manquant.' });
      return;
    }
    const deleted = await deleteGameHistoryRecord(historyId);
    if (!deleted) {
      res.status(404).json({ error: 'Entrée introuvable.' });
      return;
    }
    res.json({ ok: true });
  });

  // Twitch OAuth 2.0 Routes
  app.get('/api/auth/url', (_req, res) => {
    const clientId = process.env['TWITCH_CLIENT_ID']?.trim();
    const clientSecret = process.env['TWITCH_CLIENT_SECRET']?.trim();
    if (!clientId || !clientSecret) {
      res.status(500).json({
        error:
          'TWITCH_CLIENT_ID et TWITCH_CLIENT_SECRET doivent être configurés dans Settings > Secrets.',
      });
      return;
    }

    const { state, nonce } = createOAuthState();
    res.cookie(STATE_COOKIE_NAME, nonce, {
      ...STATE_COOKIE_BASE,
      maxAge: 10 * 60 * 1000,
    });

    const params = new URLSearchParams({
      client_id: clientId,
      redirect_uri: getRedirectUri('/auth/callback'),
      response_type: 'code',
      scope: 'chat:read',
      state,
    });
    res.json({ url: `https://id.twitch.tv/oauth2/authorize?${params.toString()}` });
  });

  app.get(['/auth/callback', '/auth/callback/'], async (req, res) => {
    const error = typeof req.query['error'] === 'string' ? req.query['error'] : undefined;
    const code = typeof req.query['code'] === 'string' ? req.query['code'] : undefined;
    const state = typeof req.query['state'] === 'string' ? req.query['state'] : undefined;
    const stateNonce = req.cookies?.[STATE_COOKIE_NAME] as string | undefined;

    res.clearCookie(STATE_COOKIE_NAME, STATE_COOKIE_BASE);

    if (error || !code || !consumeOAuthState(state, stateNonce)) {
      res
        .status(400)
        .type('html')
        .send(renderOAuthCallbackHtml(false, error || 'État OAuth invalide ou expiré.'));
      return;
    }

    const clientId = process.env['TWITCH_CLIENT_ID']?.trim() || '';
    const clientSecret = process.env['TWITCH_CLIENT_SECRET']?.trim() || '';
    if (!clientId || !clientSecret) {
      res
        .status(500)
        .type('html')
        .send(renderOAuthCallbackHtml(false, 'Identifiants Twitch manquants côté serveur.'));
      return;
    }

    try {
      const tokenResp = await fetch('https://id.twitch.tv/oauth2/token', {
        method: 'POST',
        headers: {
          Accept: 'application/json',
          'Content-Type': 'application/x-www-form-urlencoded',
        },
        body: new URLSearchParams({
          client_id: clientId,
          client_secret: clientSecret,
          code,
          grant_type: 'authorization_code',
          redirect_uri: getRedirectUri('/auth/callback'),
        }),
      });

      const tokenData = (await tokenResp.json()) as {
        access_token?: string;
        message?: string;
        error?: string;
      };
      if (!tokenResp.ok || !tokenData.access_token) {
        throw new Error(tokenData.message || tokenData.error || 'Échec échange de token Twitch');
      }

      const userResp = await fetch('https://api.twitch.tv/helix/users', {
        headers: {
          Authorization: `Bearer ${tokenData.access_token}`,
          'Client-Id': clientId,
        },
      });
      const userJson = (await userResp.json()) as {
        data?: Array<{
          id: string;
          login: string;
          display_name: string;
          profile_image_url: string;
        }>;
      };
      const rawUser = userJson.data?.[0];
      if (!userResp.ok || !rawUser) {
        throw new Error('Impossible de récupérer le profil Twitch.');
      }

      const twitchUser: TwitchUserProfile = {
        id: rawUser.id,
        login: rawUser.login,
        displayName: rawUser.display_name || rawUser.login,
        profileImageUrl: rawUser.profile_image_url || '',
      };

      const sessionId = crypto.randomBytes(32).toString('hex');
      saveTwitchSession(sessionId, tokenData.access_token, twitchUser);
      res.cookie(SESSION_COOKIE_NAME, sessionId, {
        ...BASE_COOKIE_OPTIONS,
        maxAge: 7 * 24 * 60 * 60 * 1000,
      });
      res.type('html').send(renderOAuthCallbackHtml(true));
    } catch (err) {
      console.error('Twitch OAuth callback error:', err);
      res
        .status(500)
        .type('html')
        .send(renderOAuthCallbackHtml(false, 'Erreur lors de la connexion à Twitch.'));
    }
  });

  app.get('/api/auth/status', (req, res) => {
    const configured = Boolean(
      process.env['TWITCH_CLIENT_ID']?.trim() && process.env['TWITCH_CLIENT_SECRET']?.trim(),
    );
    const sid = req.cookies?.[SESSION_COOKIE_NAME] as string | undefined;
    const session = getTwitchSession(sid);
    res.json({
      configured,
      connected: Boolean(session),
      user: session ? session.user : null,
    });
  });

  app.post('/api/auth/logout', (req, res) => {
    if (!isAllowedRequestOrigin(req.headers.origin)) {
      res.status(403).json({ error: 'Forbidden origin' });
      return;
    }
    const sid = req.cookies?.[SESSION_COOKIE_NAME] as string | undefined;
    deleteTwitchSession(sid);
    res.clearCookie(SESSION_COOKIE_NAME, BASE_COOKIE_OPTIONS);
    res.json({ ok: true });
  });

  app.post('/api/auth/socket-ticket', (req, res) => {
    if (!isAllowedRequestOrigin(req.headers.origin)) {
      res.status(403).json({ error: 'Forbidden origin' });
      return;
    }
    const sid = req.cookies?.[SESSION_COOKIE_NAME] as string | undefined;
    const session = getTwitchSession(sid);
    if (!sid || !session) {
      res.status(401).json({ error: 'Session Twitch expirée ou absente.' });
      return;
    }
    res.json({ ticket: createSocketAuthTicket(sid) });
  });

  app.get('/api/media/audio/:track', (req, res) => {
    const key = req.params.track.replace(/\.wav$/i, '').toLowerCase();
    const synth = AUDIO_TRACKS[key];
    if (!synth) {
      res.status(404).send('Audio not found');
      return;
    }
    const wav = synth();
    res.setHeader('Content-Type', 'audio/wav');
    res.setHeader('Content-Length', wav.length);
    res.setHeader('Cache-Control', 'public, max-age=86400');
    res.send(wav);
  });

  app.get('/api/media/flag/:country', (req, res) => {
    const key = req.params.country.replace(/\.svg$/i, '').toLowerCase();
    const svg = SVG_FLAGS[key];
    if (!svg) {
      res.status(404).send('Flag not found');
      return;
    }
    res.setHeader('Content-Type', 'image/svg+xml');
    res.setHeader('Cache-Control', 'public, max-age=86400');
    res.send(svg);
  });

  app.get('/api/media/avatar/:seed', (req, res) => {
    const key = req.params.seed.replace(/\.svg$/i, '').slice(0, 48);
    const svg = buildTwitchAvatarSvg(key);
    res.setHeader('Content-Type', 'image/svg+xml');
    res.setHeader('Cache-Control', 'public, max-age=86400');
    res.send(svg);
  });

  function broadcastState(room: InternalRoom) {
    if (room.broadcastThrottleTimer) {
      clearTimeout(room.broadcastThrottleTimer);
      room.broadcastThrottleTimer = undefined;
    }
    room.lastBroadcastAt = Date.now();
    io.to(room.code).emit('room:state', buildRoomState(room));
  }

  function scheduleThrottledBroadcast(room: InternalRoom) {
    const now = Date.now();
    const elapsed = now - (room.lastBroadcastAt ?? 0);
    if (elapsed >= 240) {
      broadcastState(room);
      return;
    }
    if (!room.broadcastThrottleTimer) {
      room.broadcastThrottleTimer = setTimeout(() => {
        room.broadcastThrottleTimer = undefined;
        broadcastState(room);
      }, 240 - elapsed);
    }
  }

  function stopSimulatedTwitchLobbyChat(room: InternalRoom) {
    if (room.twitchSimLobbyTimer) {
      clearInterval(room.twitchSimLobbyTimer);
      room.twitchSimLobbyTimer = undefined;
    }
  }

  function clearBotTimers(room: InternalRoom) {
    for (const t of room.botTimers) {
      clearTimeout(t);
    }
    room.botTimers = [];
  }

  function clearRoomTimers(room: InternalRoom) {
    clearBotTimers(room);
    stopSimulatedTwitchLobbyChat(room);
    if (room.broadcastThrottleTimer) {
      clearTimeout(room.broadcastThrottleTimer);
      room.broadcastThrottleTimer = undefined;
    }
    if (room.testAutoStartTimer) {
      clearTimeout(room.testAutoStartTimer);
      room.testAutoStartTimer = undefined;
    }
    if (room.testAutoNoticeTimer) {
      clearTimeout(room.testAutoNoticeTimer);
      room.testAutoNoticeTimer = undefined;
    }
    if (room.countdownTimer) {
      clearTimeout(room.countdownTimer);
      room.countdownTimer = undefined;
    }
    if (room.questionTimer) {
      clearTimeout(room.questionTimer);
      room.questionTimer = undefined;
    }
    if (room.autoAdvanceTimer) {
      clearTimeout(room.autoAdvanceTimer);
      room.autoAdvanceTimer = undefined;
    }
  }

  function appendSystemChat(room: InternalRoom, text: string) {
    const msg: ChatMessage = {
      id: generateId('sys'),
      playerId: 'system',
      nickname: 'Système',
      isHost: false,
      text,
      timestamp: Date.now(),
      system: true,
    };
    room.chat.push(msg);
    if (room.chat.length > 100) room.chat.shift();
    io.to(room.code).emit('chat:message', msg);
  }

  const MAX_SPEED_BONUS_POINTS = 3;

  function getDifficultyBasePoints(difficulty?: QuestionDifficulty): number {
    const d = normalizeQuestionDifficulty(difficulty);
    if (d === 'facile') return 7;
    if (d === 'difficile') return 10;
    return 8;
  }

  function getDifficultyAccuracyDelta(difficulty?: QuestionDifficulty): number {
    const d = normalizeQuestionDifficulty(difficulty);
    if (d === 'facile') return 0.12;
    if (d === 'difficile') return -0.14;
    return 0;
  }

  function computeAnswerPoints(
    isCorrect: boolean,
    speedBonusEnabled: boolean,
    speedRatio: number,
    difficulty?: QuestionDifficulty,
  ): number {
    if (!isCorrect) return 0;
    const clamped = Math.max(0, Math.min(1, speedRatio));
    const speedPts = speedBonusEnabled ? Math.round(MAX_SPEED_BONUS_POINTS * clamped) : 0;
    return getDifficultyBasePoints(difficulty) + speedPts;
  }

  function computeStreakBonus(streak: number): number {
    if (streak < 2) return 0;
    return Math.min(3, Math.floor(streak / 2));
  }

  function submitBotAnswersBatch(
    room: InternalRoom,
    bots: InternalPlayer[],
    question: QuizQuestion,
    durationMs: number,
  ) {
    if (room.phase !== 'QUESTION') return;
    const now = Date.now();
    const remainingMs = Math.max(0, (room.questionEndsAt ?? now) - now);
    const speedRatio = Math.max(0, Math.min(1, remainingMs / Math.max(1000, durationMs)));
    const diffDelta = getDifficultyAccuracyDelta(question.difficulty);

    for (const bot of bots) {
      if (room.submissions.has(bot.id)) continue;
      const idxMatch = bot.id.match(/(\d+)$/);
      const botIndex = idxMatch ? Number(idxMatch[1]) : 1;
      const accuracy = Math.max(0.22, Math.min(0.92, 0.44 + (botIndex % 7) * 0.055 + diffDelta));
      const isCorrect = Math.random() < accuracy;

      let answerText = '';
      let optionIndex: number | undefined;
      let freeText: string | undefined;

      if (question.answerMode === 'qcm' && question.options && question.options.length > 0) {
        const correctIdx = question.correctIndex ?? 0;
        if (isCorrect) {
          optionIndex = correctIdx;
        } else {
          const wrongChoices = question.options
            .map((_, i) => i)
            .filter((i) => i !== correctIdx);
          optionIndex =
            wrongChoices.length > 0
              ? wrongChoices[Math.floor(Math.random() * wrongChoices.length)]
              : correctIdx;
        }
        answerText = question.options[optionIndex] ?? `Option ${optionIndex + 1}`;
      } else {
        if (isCorrect) {
          freeText =
            question.correctAnswerDisplay || question.acceptedAnswers?.[0] || 'Réponse';
          answerText = freeText;
        } else {
          freeText =
            BOT_WRONG_FREE_ANSWERS[Math.floor(Math.random() * BOT_WRONG_FREE_ANSWERS.length)];
          answerText = freeText;
        }
      }

      const pointsEarned = computeAnswerPoints(
        isCorrect,
        room.settings.speedBonus,
        speedRatio,
        question.difficulty,
      );

      room.submissions.set(bot.id, {
        optionIndex,
        freeText,
        submittedAt: now,
        isCorrect,
        pointsEarned,
        answerText,
      });
    }

    broadcastState(room);

    const allConnectedAnswered = Array.from(room.players.values())
      .filter((p) => p.connected)
      .every((p) => room.submissions.has(p.id));

    if (allConnectedAnswered) {
      clearRoomTimers(room);
      room.questionTimer = setTimeout(() => {
        finishQuestion(room);
      }, 450);
    }
  }

  function scheduleBotWaves(room: InternalRoom, question: QuizQuestion, durationMs: number) {
    clearBotTimers(room);
    const bots = shuffle(
      Array.from(room.players.values()).filter((p) => p.isBot && p.connected),
    );
    if (bots.length === 0) return;

    const waveCount = 6;
    const minDelay = 1100;
    const maxDelay = Math.max(minDelay + 1200, durationMs - 1800);
    const chunkSize = Math.ceil(bots.length / waveCount);

    for (let w = 0; w < waveCount; w++) {
      const waveBots = bots.slice(w * chunkSize, (w + 1) * chunkSize);
      if (waveBots.length === 0) continue;
      const delay = Math.round(
        minDelay + ((maxDelay - minDelay) * w) / Math.max(1, waveCount - 1),
      );
      const timer = setTimeout(() => {
        submitBotAnswersBatch(room, waveBots, question, durationMs);
      }, delay);
      room.botTimers.push(timer);
    }
  }

  function fetchTwitchViewerAvatar(
    room: InternalRoom,
    twitchUserId: string,
    playerId: string,
  ) {
    if (!twitchUserId || twitchUserId.startsWith('sim-')) return;
    if (twitchAvatarCache.has(twitchUserId) || twitchAvatarPending.has(twitchUserId)) return;
    const clientId = process.env['TWITCH_CLIENT_ID']?.trim();
    const token = room.twitchAccessToken;
    if (!clientId || !token) return;

    twitchAvatarPending.add(twitchUserId);
    fetch(`https://api.twitch.tv/helix/users?id=${encodeURIComponent(twitchUserId)}`, {
      headers: {
        Authorization: `Bearer ${token}`,
        'Client-Id': clientId,
      },
    })
      .then((resp) => (resp.ok ? resp.json() : null))
      .then((json: { data?: Array<{ profile_image_url?: string }> } | null) => {
        const imageUrl = json?.data?.[0]?.profile_image_url;
        if (!imageUrl) return;
        twitchAvatarCache.set(twitchUserId, imageUrl);

        if (!rooms.has(room.code)) return;
        let updated = false;
        const player = room.players.get(playerId);
        if (player && player.avatarUrl !== imageUrl) {
          player.avatarUrl = imageUrl;
          updated = true;
        }
        if (room.reveal) {
          if (room.reveal.fastestResponder?.playerId === playerId) {
            room.reveal.fastestResponder.avatarUrl = imageUrl;
            updated = true;
          }
          const resultRow = room.reveal.playerResults.find((r) => r.playerId === playerId);
          if (resultRow) {
            resultRow.avatarUrl = imageUrl;
            updated = true;
          }
        }
        if (updated) {
          scheduleThrottledBroadcast(room);
        }
      })
      .catch(() => {
        // Keep deterministic fallback avatar on network failure
      })
      .finally(() => {
        twitchAvatarPending.delete(twitchUserId);
      });
  }

  function compareRoundResults(a: PlayerRoundResult, b: PlayerRoundResult): number {
    const aAnswered = typeof a.responseTimeMs === 'number';
    const bAnswered = typeof b.responseTimeMs === 'number';
    if (aAnswered !== bAnswered) return aAnswered ? -1 : 1;
    if (a.isCorrect !== b.isCorrect) return a.isCorrect ? -1 : 1;
    if (aAnswered && bAnswered && a.responseTimeMs! !== b.responseTimeMs!) {
      return a.responseTimeMs! - b.responseTimeMs!;
    }
    if (b.totalScore !== a.totalScore) return b.totalScore - a.totalScore;
    return a.nickname.localeCompare(b.nickname);
  }

  function computeFastestResponder(results: PlayerRoundResult[]): FastestResponderInfo | null {
    const correctWithTime = results.filter(
      (r) => r.isCorrect && typeof r.responseTimeMs === 'number',
    );
    if (correctWithTime.length === 0) return null;
    const sorted = [...correctWithTime].sort(
      (a, b) => (a.responseTimeMs ?? Infinity) - (b.responseTimeMs ?? Infinity),
    );
    const best = sorted[0];
    return {
      playerId: best.playerId,
      nickname: best.nickname,
      twitchLogin: best.twitchLogin,
      avatarUrl: best.avatarUrl,
      isTwitchViewer: best.isTwitchViewer,
      responseTimeMs: best.responseTimeMs!,
      pointsEarned: best.pointsEarned,
      answerText: best.answerText,
      streak: best.streak,
    };
  }

  function handleIncomingTwitchMessage(room: InternalRoom, twMsg: TwitchChatIncoming) {
    if (!rooms.has(room.code)) return;
    const channelLogin = (room.streamerChannel || '').toLowerCase();
    const viewerId = `tw-${twMsg.twitchUserId}`;
    const viewerNick = twMsg.displayName.slice(0, 20) || twMsg.login;
    const isChannelHost = Boolean(channelLogin && twMsg.login.toLowerCase() === channelLogin);
    const resolvedAvatar =
      twitchAvatarCache.get(twMsg.twitchUserId) || getFallbackAvatarUrl(twMsg.login || viewerNick);

    if (room.phase === 'LOBBY') {
      const chatEntry: ChatMessage = {
        id: generateId('twm'),
        playerId: viewerId,
        nickname: viewerNick,
        isHost: isChannelHost,
        text: twMsg.text.slice(0, 200),
        timestamp: Date.now(),
        fromTwitch: true,
      };
      room.chat.push(chatEntry);
      if (room.chat.length > 100) room.chat.shift();
      io.to(room.code).emit('chat:message', chatEntry);

      if (!isChannelHost && /^!join\b/i.test(twMsg.text.trim()) && !room.players.has(viewerId)) {
        room.players.set(viewerId, {
          id: viewerId,
          nickname: viewerNick,
          twitchLogin: twMsg.login,
          avatarUrl: resolvedAvatar,
          isHost: false,
          isTwitchViewer: true,
          connected: true,
          score: 0,
          streak: 0,
          lastDelta: 0,
          hasAnsweredCurrent: false,
          lastAnswerCorrect: null,
          socketId: null,
        });
        fetchTwitchViewerAvatar(room, twMsg.twitchUserId, viewerId);
        scheduleThrottledBroadcast(room);
      }
      return;
    }

    if (room.phase !== 'QUESTION' || isChannelHost) return;
    const question = room.deck[room.currentQuestionIndex];
    if (!question) return;
    if (room.submissions.has(viewerId)) return;

    const now = Date.now();
    const totalMs = Math.max(
      1000,
      (room.questionEndsAt ?? now) - (room.questionStartedAt ?? now),
    );
    const remainingMs = Math.max(0, (room.questionEndsAt ?? now) - now);
    const speedRatio = remainingMs / totalMs;

    let isCorrect = false;
    let answerText = '';
    let optionIndex: number | undefined;
    let freeText: string | undefined;

    if (question.answerMode === 'qcm' && question.options && question.options.length > 0) {
      const parsedIdx = parseTwitchQcmChoice(twMsg.text, question.options.length);
      if (parsedIdx === null) return;
      optionIndex = parsedIdx;
      answerText = question.options[parsedIdx] ?? `Option ${parsedIdx + 1}`;
      isCorrect = parsedIdx === question.correctIndex;
    } else if (question.answerMode === 'free') {
      const parsedFree = parseTwitchFreeAnswer(twMsg.text);
      if (!parsedFree) return;
      freeText = parsedFree;
      answerText = parsedFree;
      isCorrect = isFreeAnswerMatch(
        parsedFree,
        question.acceptedAnswers ?? [],
        {
          tolerance: room.settings.freeTextTolerance,
          ambiguousWords: getRoomAmbiguousWords(room),
          disableTypoTolerance: question.disableTypoTolerance,
        },
      );
    } else {
      return;
    }

    if (!room.players.has(viewerId)) {
      room.players.set(viewerId, {
        id: viewerId,
        nickname: viewerNick,
        twitchLogin: twMsg.login,
        avatarUrl: resolvedAvatar,
        isHost: false,
        isTwitchViewer: true,
        connected: true,
        score: 0,
        streak: 0,
        lastDelta: 0,
        hasAnsweredCurrent: false,
        lastAnswerCorrect: null,
        socketId: null,
      });
      fetchTwitchViewerAvatar(room, twMsg.twitchUserId, viewerId);
    } else {
      const existingViewer = room.players.get(viewerId)!;
      existingViewer.nickname = viewerNick;
      existingViewer.twitchLogin = twMsg.login;
      if (!existingViewer.avatarUrl) {
        existingViewer.avatarUrl = resolvedAvatar;
      }
      existingViewer.connected = true;
    }

    const pointsEarned = computeAnswerPoints(
      isCorrect,
      room.settings.speedBonus,
      speedRatio,
      question.difficulty,
    );

    room.submissions.set(viewerId, {
      optionIndex,
      freeText,
      submittedAt: now,
      isCorrect,
      pointsEarned,
      answerText,
    });

    scheduleThrottledBroadcast(room);
  }

  function startSimulatedTwitchLobbyChat(room: InternalRoom) {
    stopSimulatedTwitchLobbyChat(room);
    if (!room.isTwitchTestSim || room.phase !== 'LOBBY') return;

    const sendRandomChat = () => {
      if (!rooms.has(room.code) || !room.isTwitchTestSim || room.phase !== 'LOBBY') {
        stopSimulatedTwitchLobbyChat(room);
        return;
      }
      const viewer = TWITCH_SIM_VIEWERS[Math.floor(Math.random() * TWITCH_SIM_VIEWERS.length)];
      const text =
        TWITCH_SIM_LOBBY_MESSAGES[Math.floor(Math.random() * TWITCH_SIM_LOBBY_MESSAGES.length)];
      handleIncomingTwitchMessage(room, { ...viewer, text });
    };

    const t1 = setTimeout(sendRandomChat, 450);
    const t2 = setTimeout(sendRandomChat, 1100);
    const t3 = setTimeout(sendRandomChat, 1850);
    room.botTimers.push(t1, t2, t3);

    room.twitchSimLobbyTimer = setInterval(sendRandomChat, 2200);
  }

  function scheduleSimulatedTwitchQuestionWaves(
    room: InternalRoom,
    question: QuizQuestion,
    durationMs: number,
  ) {
    if (room.mode !== 'streamer' || !room.isTwitchTestSim) return;

    const participatingCount = Math.min(
      TWITCH_SIM_VIEWERS.length,
      78 + Math.floor(Math.random() * 19),
    );
    const bots = shuffle(TWITCH_SIM_VIEWERS).slice(0, participatingCount);
    const letters = ['A', 'B', 'C', 'D'];
    const fastCap = Math.min(1800, Math.max(900, Math.round(durationMs * 0.18)));
    const midCap = Math.max(fastCap + 1000, Math.round(durationMs * 0.72));
    const maxCap = Math.max(midCap + 400, durationMs - 850);

    bots.forEach((bot, idx) => {
      let delay: number;
      if (idx < Math.max(4, Math.floor(bots.length * 0.1))) {
        delay = Math.round(580 + Math.random() * (fastCap - 580));
      } else if (idx < Math.floor(bots.length * 0.74)) {
        delay = Math.round(fastCap + Math.random() * (midCap - fastCap));
      } else {
        delay = Math.round(midCap + Math.random() * (maxCap - midCap));
      }

      const timer = setTimeout(() => {
        if (room.phase !== 'QUESTION' || !room.isTwitchTestSim) return;
        const idxNum = Number(bot.twitchUserId.replace(/\D+/g, '')) || 1;
        const accuracy = Math.max(
          0.22,
          Math.min(0.92, 0.44 + (idxNum % 7) * 0.055 + getDifficultyAccuracyDelta(question.difficulty)),
        );
        const willAnswerCorrectly = Math.random() < accuracy;

        let chatText = '';
        if (question.answerMode === 'qcm' && question.options && question.options.length > 0) {
          const correctIdx = question.correctIndex ?? 0;
          let chosenIdx = correctIdx;
          if (!willAnswerCorrectly) {
            const wrongIndices = question.options
              .map((_, i) => i)
              .filter((i) => i !== correctIdx);
            if (wrongIndices.length > 0) {
              chosenIdx = wrongIndices[Math.floor(Math.random() * wrongIndices.length)];
            }
          }
          const letter = letters[chosenIdx] ?? 'A';
          chatText = Math.random() < 0.25 ? letter.toLowerCase() : letter;
        } else {
          if (willAnswerCorrectly) {
            chatText =
              question.acceptedAnswers?.[0] || question.correctAnswerDisplay || 'Réponse';
          } else {
            chatText =
              BOT_WRONG_FREE_ANSWERS[
                Math.floor(Math.random() * BOT_WRONG_FREE_ANSWERS.length)
              ];
          }
        }

        handleIncomingTwitchMessage(room, {
          ...bot,
          text: chatText,
        });
      }, delay);

      room.botTimers.push(timer);
    });
  }

  function persistGameHistory(room: InternalRoom) {
    if (room.historySaved || !room.gameRunId) return;
    if ((room.playedQuestionsCount ?? 0) === 0 && room.phase !== 'FINISHED') return;
    room.historySaved = true;

    const sortedPlayers = Array.from(room.players.values()).sort((a, b) => {
      if (b.score !== a.score) return b.score - a.score;
      return a.nickname.localeCompare(b.nickname, 'fr');
    });

    const players: GameHistoryPlayerEntry[] = sortedPlayers.map((p, idx) => ({
      nickname: p.nickname,
      twitchLogin: p.twitchLogin,
      score: p.score,
      rank: idx + 1,
      isHost: p.isHost,
      isBot: p.isBot,
      isTwitchViewer: p.isTwitchViewer,
    }));

    const playedCategories = Array.from(
      new Set(room.deck.map((q) => q.category).filter(Boolean)),
    );

    void saveGameHistoryRecord({
      id: room.gameRunId,
      roomCode: room.code,
      mode: room.mode,
      streamerChannel: room.streamerChannel,
      isTestGame: Boolean(room.isTestRoom || room.isTwitchTestSim),
      questionCount: room.deck.length,
      playedQuestionsCount: room.playedQuestionsCount ?? 0,
      categories: playedCategories,
      difficulties: room.settings.selectedDifficulties ?? [...ALL_DIFFICULTIES],
      startedAt: room.gameStartedAt ?? Date.now(),
      endedAt: Date.now(),
      players,
      totalParticipants: players.length,
    });
  }

  function startCountdown(room: InternalRoom) {
    clearRoomTimers(room);
    room.phase = 'COUNTDOWN';
    room.gameRunId = generateId('run');
    room.gameStartedAt = Date.now();
    room.playedQuestionsCount = 0;
    room.historySaved = false;
    room.currentQuestionIndex = 0;
    room.questionStartedAt = null;
    room.questionEndsAt = null;
    room.reveal = null;
    room.submissions.clear();
    room.countdownEndsAt = Date.now() + START_COUNTDOWN_MS;
    broadcastState(room);

    room.countdownTimer = setTimeout(() => {
      startQuestion(room, 0);
    }, START_COUNTDOWN_MS + 80);
  }

  function startQuestion(room: InternalRoom, index: number) {
    clearRoomTimers(room);
    room.countdownEndsAt = null;
    if (index >= room.deck.length) {
      room.phase = 'FINISHED';
      room.questionStartedAt = null;
      room.questionEndsAt = null;
      room.reveal = null;
      persistGameHistory(room);
      broadcastState(room);
      return;
    }

    room.phase = 'QUESTION';
    room.currentQuestionIndex = index;
    room.submissions.clear();
    room.reveal = null;

    for (const player of room.players.values()) {
      player.lastDelta = 0;
      player.lastAnswerCorrect = null;
    }

    const activeQ = room.deck[index];
    const isMediaQ = activeQ.mediaType === 'audio' || activeQ.mediaType === 'video';
    const effectiveSec = isMediaQ ? room.settings.mediaTimeSec : room.settings.timePerQuestion;

    const now = Date.now();
    const durationMs = effectiveSec * 1000;
    room.questionStartedAt = now;
    room.questionEndsAt = now + durationMs;

    broadcastState(room);

    scheduleBotWaves(room, activeQ, durationMs);
    scheduleSimulatedTwitchQuestionWaves(room, activeQ, durationMs);

    room.questionTimer = setTimeout(() => {
      finishQuestion(room);
    }, durationMs + 150);
  }

  function finishQuestion(room: InternalRoom) {
    if (room.phase !== 'QUESTION') return;
    clearRoomTimers(room);

    const question = room.deck[room.currentQuestionIndex];
    if (!question) return;

    room.phase = 'REVEAL';
    room.playedQuestionsCount = (room.playedQuestionsCount ?? 0) + 1;

    const rawResults: Array<{ result: PlayerRoundResult; isVirtual: boolean }> = [];
    const optionCounts =
      question.answerMode === 'qcm' && question.options
        ? new Array<number>(question.options.length).fill(0)
        : undefined;

    const startedAt = room.questionStartedAt ?? Date.now();
    for (const player of room.players.values()) {
      const sub = room.submissions.get(player.id);
      if (sub) {
        if (optionCounts && typeof sub.optionIndex === 'number' && sub.optionIndex < optionCounts.length) {
          optionCounts[sub.optionIndex] += 1;
        }
        if (sub.isCorrect) {
          player.streak += 1;
          const streakBonus = computeStreakBonus(player.streak);
          const totalEarned = sub.pointsEarned + streakBonus;
          sub.pointsEarned = totalEarned;
          player.score += totalEarned;
          player.lastDelta = totalEarned;
          player.lastAnswerCorrect = true;
        } else {
          player.streak = 0;
          player.lastDelta = 0;
          player.lastAnswerCorrect = false;
        }
        const responseTimeMs = Math.max(10, sub.submittedAt - startedAt);
        rawResults.push({
          isVirtual: Boolean(player.isBot || player.isTwitchViewer),
          result: {
            playerId: player.id,
            nickname: player.nickname,
            twitchLogin: player.twitchLogin,
            avatarUrl: player.avatarUrl,
            isTwitchViewer: player.isTwitchViewer,
            answerText: sub.answerText,
            isCorrect: sub.isCorrect,
            pointsEarned: sub.pointsEarned,
            totalScore: player.score,
            streak: player.streak,
            responseTimeMs,
          },
        });
      } else {
        player.streak = 0;
        player.lastDelta = 0;
        player.lastAnswerCorrect = false;
        rawResults.push({
          isVirtual: Boolean(player.isBot || player.isTwitchViewer),
          result: {
            playerId: player.id,
            nickname: player.nickname,
            twitchLogin: player.twitchLogin,
            avatarUrl: player.avatarUrl,
            isTwitchViewer: player.isTwitchViewer,
            answerText: 'Pas de réponse',
            isCorrect: false,
            pointsEarned: 0,
            totalScore: player.score,
            streak: 0,
          },
        });
      }
    }

    rawResults.sort((a, b) => compareRoundResults(a.result, b.result));
    const playerResults = rawResults
      .filter((entry, idx) => idx < 105 || !entry.isVirtual)
      .map((entry) => entry.result);
    const fastestResponder = computeFastestResponder(playerResults);

    const autoAdvanceAt =
      room.settings.advanceMode === 'auto' ? Date.now() + AUTO_REVEAL_MS : null;

    const correctAnswerDisplay =
      question.correctAnswerDisplay ||
      (question.answerMode === 'qcm' && question.options && question.correctIndex !== undefined
        ? question.options[question.correctIndex]
        : question.acceptedAnswers?.[0] ?? '');

    room.reveal = {
      questionId: question.id,
      correctIndex: question.correctIndex,
      correctAnswerDisplay,
      acceptedAnswers: question.acceptedAnswers,
      explanation: question.explanation,
      optionCounts,
      playerResults,
      fastestResponder,
      autoAdvanceAt,
    };

    broadcastState(room);

    if (room.settings.advanceMode === 'auto') {
      room.autoAdvanceTimer = setTimeout(() => {
        startQuestion(room, room.currentQuestionIndex + 1);
      }, AUTO_REVEAL_MS);
    }
  }

  function createOrResetTestRoom(preserveConnectedHumans = false): InternalRoom {
    const existing = rooms.get(TEST_ROOM_CODE);
    const preservedHumans: InternalPlayer[] = [];

    if (existing) {
      clearRoomTimers(existing);
      if (preserveConnectedHumans) {
        for (const p of existing.players.values()) {
          if (!p.isBot && p.connected) {
            p.score = 0;
            p.streak = 0;
            p.lastDelta = 0;
            p.lastAnswerCorrect = null;
            preservedHumans.push(p);
          }
        }
      }
    }

    const players = new Map<string, InternalPlayer>();
    TEST_BOT_NAMES.forEach((name, idx) => {
      const id = `bot-${String(idx + 1).padStart(3, '0')}`;
      players.set(id, {
        id,
        nickname: name,
        isHost: idx === 0,
        isBot: true,
        connected: true,
        score: 0,
        streak: 0,
        lastDelta: 0,
        hasAnsweredCurrent: false,
        lastAnswerCorrect: null,
        socketId: null,
      });
    });

    for (const human of preservedHumans) {
      players.set(human.id, human);
    }

    const testRoom: InternalRoom = {
      code: TEST_ROOM_CODE,
      mode: 'normal',
      phase: 'LOBBY',
      settings: {
        questionCount: 10,
        timePerQuestion: 15,
        mediaTimeSec: 20,
        speedBonus: true,
        advanceMode: 'auto',
        freeTextTolerance: 'permissive',
        selectedCategories: [...ALL_CATEGORIES],
        selectedDifficulties: [...ALL_DIFFICULTIES],
      },
      players,
      chat: [
        {
          id: generateId('sys'),
          playerId: 'system',
          nickname: 'Système',
          isHost: false,
          text: 'Salon de test avec 100 faux joueurs prêt. La partie démarre 10 secondes après votre arrivée.',
          timestamp: Date.now(),
          system: true,
        },
      ],
      customQuestions: [],
      useCustomBankOnly: false,
      deck: [],
      usedQuestionIds: new Set(),
      currentQuestionIndex: 0,
      countdownEndsAt: null,
      questionStartedAt: null,
      questionEndsAt: null,
      submissions: new Map(),
      reveal: null,
      isTestRoom: true,
      botTimers: [],
      createdAt: Date.now(),
    };

    rooms.set(TEST_ROOM_CODE, testRoom);
    return testRoom;
  }

  function launchTestRoomGame(room: InternalRoom) {
    if (!room.isTestRoom || room.phase !== 'LOBBY') return;
    clearRoomTimers(room);

    const pool = getRoomQuestionPool(room);
    const filtered = filterQuestionsBySettings(pool, room.settings);
    if (filtered.length === 0) return;

    room.deck = buildBalancedDeck(filtered, room.settings.questionCount);
    room.usedQuestionIds = new Set(room.deck.map((q) => q.id));

    for (const p of room.players.values()) {
      p.score = 0;
      p.streak = 0;
      p.lastDelta = 0;
      p.lastAnswerCorrect = null;
    }

    startCountdown(room);
  }

  function scheduleTestAutoStart(room: InternalRoom) {
    if (!room.isTestRoom || room.phase !== 'LOBBY' || room.testAutoStartTimer) return;
    appendSystemChat(
      room,
      'Partie test détectée : lancement automatique dans 10 secondes !',
    );
    room.testAutoNoticeTimer = setTimeout(() => {
      if (room.phase === 'LOBBY') {
        appendSystemChat(room, 'Démarrage dans 5 secondes...');
      }
    }, 5000);
    room.testAutoStartTimer = setTimeout(() => {
      room.testAutoStartTimer = undefined;
      room.testAutoNoticeTimer = undefined;
      launchTestRoomGame(room);
    }, TEST_AUTO_START_MS);
  }

  ensureTestRoom();

  function ensureTestRoom() {
    if (!rooms.has(TEST_ROOM_CODE)) {
      createOrResetTestRoom(false);
    }
  }

  function promoteNextHostIfNeeded(room: InternalRoom) {
    if (room.isTestRoom) return;
    const hasConnectedHost = Array.from(room.players.values()).some(
      (p) => p.isHost && p.connected,
    );
    if (hasConnectedHost) return;
    const nextCandidate = Array.from(room.players.values()).find((p) => p.connected);
    if (nextCandidate) {
      for (const p of room.players.values()) p.isHost = false;
      nextCandidate.isHost = true;
      appendSystemChat(room, `${nextCandidate.nickname} est maintenant l’hôte de la partie.`);
      broadcastState(room);
    }
  }

  function scheduleCleanupIfEmpty(room: InternalRoom) {
    if (room.isTestRoom) {
      const anyHumanConnected = Array.from(room.players.values()).some(
        (p) => !p.isBot && p.connected,
      );
      if (!anyHumanConnected) {
        if (room.cleanupTimer) clearTimeout(room.cleanupTimer);
        room.cleanupTimer = setTimeout(() => {
          const stillNoHuman = Array.from(room.players.values()).every(
            (p) => p.isBot || !p.connected,
          );
          if (stillNoHuman) {
            createOrResetTestRoom(false);
          }
        }, 4000);
      } else if (room.cleanupTimer) {
        clearTimeout(room.cleanupTimer);
        room.cleanupTimer = undefined;
      }
      return;
    }

    const anyConnected = Array.from(room.players.values()).some(
      (p) => !p.isTwitchViewer && p.connected,
    );
    if (!anyConnected) {
      if (room.cleanupTimer) clearTimeout(room.cleanupTimer);
      room.cleanupTimer = setTimeout(() => {
        const stillEmpty = Array.from(room.players.values()).every(
          (p) => p.isTwitchViewer || !p.connected,
        );
        if (stillEmpty) {
          clearRoomTimers(room);
          room.twitchClient?.close();
          rooms.delete(room.code);
        }
      }, room.mode === 'streamer' ? 60 * 1000 : 15 * 60 * 1000);
    } else if (room.cleanupTimer) {
      clearTimeout(room.cleanupTimer);
      room.cleanupTimer = undefined;
    }
  }

  io.on('connection', (socket) => {
    let currentRoomCode: string | null = null;
    let currentPlayerId: string | null = null;

    socket.on(
      'room:preview',
      ({ code }: { code: string }, cb?: (res: { ok: boolean; error?: string; code?: string; hostName?: string; playerCount?: number; phase?: RoomPhase }) => void) => {
        const cleanCode = String(code || '').trim().toUpperCase();
        const room = rooms.get(cleanCode);
        if (!room) {
          cb?.({ ok: false, error: 'Aucune partie trouvée avec ce code.' });
          return;
        }
        const host = Array.from(room.players.values()).find((p) => p.isHost);
        const connectedCount = Array.from(room.players.values()).filter((p) => p.connected).length;
        cb?.({
          ok: true,
          code: room.code,
          hostName: host?.nickname || 'Hôte',
          playerCount: connectedCount,
          phase: room.phase,
        });
      },
    );

    socket.on(
      'room:create',
      (
        { nickname }: { nickname: string },
        cb?: (res: { ok: boolean; error?: string; code?: string; playerId?: string }) => void,
      ) => {
        const cleanNick = String(nickname || '').trim().slice(0, 20);
        if (cleanNick.length < 2) {
          cb?.({ ok: false, error: 'Le pseudo doit contenir au moins 2 caractères.' });
          return;
        }

        const code = generateRoomCode();
        const playerId = generateId('plr');

        const room: InternalRoom = {
          code,
          mode: 'normal',
          phase: 'LOBBY',
          settings: {
            questionCount: 10,
            timePerQuestion: 15,
            mediaTimeSec: 25,
            speedBonus: true,
            advanceMode: 'auto',
            freeTextTolerance: 'permissive',
            selectedCategories: [...ALL_CATEGORIES],
            selectedDifficulties: [...ALL_DIFFICULTIES],
          },
          players: new Map(),
          chat: [],
          customQuestions: [],
          useCustomBankOnly: false,
          deck: [],
          usedQuestionIds: new Set(),
          currentQuestionIndex: 0,
          countdownEndsAt: null,
          questionStartedAt: null,
          questionEndsAt: null,
          submissions: new Map(),
          reveal: null,
          botTimers: [],
          createdAt: Date.now(),
        };

        room.players.set(playerId, {
          id: playerId,
          nickname: cleanNick,
          isHost: true,
          connected: true,
          score: 0,
          streak: 0,
          lastDelta: 0,
          hasAnsweredCurrent: false,
          lastAnswerCorrect: null,
          socketId: socket.id,
        });

        rooms.set(code, room);
        currentRoomCode = code;
        currentPlayerId = playerId;
        socket.join(code);

        appendSystemChat(room, `${cleanNick} a créé le salon ${code}.`);
        cb?.({ ok: true, code, playerId });
        broadcastState(room);
      },
    );

    socket.on(
      'room:createStreamer',
      (
        payloadOrCb?:
          | { ticket?: string }
          | ((res: { ok: boolean; error?: string; code?: string; playerId?: string }) => void),
        maybeCb?: (res: { ok: boolean; error?: string; code?: string; playerId?: string }) => void,
      ) => {
        const cb = typeof payloadOrCb === 'function' ? payloadOrCb : maybeCb;
        const ticket =
          typeof payloadOrCb === 'object' && payloadOrCb !== null
            ? payloadOrCb.ticket
            : undefined;
        const ticketSessionId = consumeSocketAuthTicket(ticket);
        const cookies = parseCookieHeader(socket.handshake.headers.cookie);
        const session = getTwitchSession(ticketSessionId ?? cookies[SESSION_COOKIE_NAME]);
        if (!session) {
          cb?.({
            ok: false,
            error: 'Connexion Twitch OAuth requise pour lancer un salon en mode Streamer.',
          });
          return;
        }

        const code = generateRoomCode();
        const playerId = generateId('host');
        const channelLogin = session.user.login.toLowerCase();
        const hostDisplay = (session.user.displayName || session.user.login).slice(0, 20);
        const isTestSim = STREAMER_TEST_LOGINS.has(channelLogin);

        const room: InternalRoom = {
          code,
          mode: 'streamer',
          streamerChannel: channelLogin,
          streamerAvatarUrl: session.user.profileImageUrl,
          twitchConnected: false,
          twitchStatusText: `Connexion au chat #${channelLogin}...`,
          twitchAccessToken: session.accessToken,
          isTwitchTestSim: isTestSim,
          phase: 'LOBBY',
          settings: {
            questionCount: 10,
            timePerQuestion: 25,
            mediaTimeSec: 30,
            speedBonus: true,
            advanceMode: 'manual',
            freeTextTolerance: 'permissive',
            selectedCategories: [...ALL_CATEGORIES],
            selectedDifficulties: [...ALL_DIFFICULTIES],
            hideStreamerChoice: true,
          },
          players: new Map(),
          chat: [],
          customQuestions: [],
          useCustomBankOnly: false,
          deck: [],
          usedQuestionIds: new Set(),
          currentQuestionIndex: 0,
          countdownEndsAt: null,
          questionStartedAt: null,
          questionEndsAt: null,
          submissions: new Map(),
          reveal: null,
          botTimers: [],
          createdAt: Date.now(),
        };

        room.players.set(playerId, {
          id: playerId,
          nickname: hostDisplay,
          twitchLogin: channelLogin,
          avatarUrl: session.user.profileImageUrl || getFallbackAvatarUrl(channelLogin),
          isHost: true,
          connected: true,
          score: 0,
          streak: 0,
          lastDelta: 0,
          hasAnsweredCurrent: false,
          lastAnswerCorrect: null,
          socketId: socket.id,
        });

        room.twitchClient = createTwitchIrcClient({
          channelLogin,
          botLogin: channelLogin,
          accessToken: session.accessToken,
          onStatus: (connected, statusText) => {
            if (!rooms.has(room.code)) return;
            room.twitchConnected = connected;
            room.twitchStatusText = statusText;
            broadcastState(room);
          },
          onMessage: (twMsg) => {
            handleIncomingTwitchMessage(room, twMsg);
          },
        });

        rooms.set(code, room);
        currentRoomCode = code;
        currentPlayerId = playerId;
        socket.join(code);

        appendSystemChat(
          room,
          isTestSim
            ? `Mode test activé pour #${channelLogin} : 100 bots simulent un vrai chat Twitch (messages et réponses A/B/C/D ou libres).`
            : `Studio Streamer ouvert sur #${channelLogin}. Les viewers jouent depuis le chat Twitch !`,
        );
        if (isTestSim) {
          startSimulatedTwitchLobbyChat(room);
        }
        cb?.({ ok: true, code, playerId });
        broadcastState(room);
      },
    );

    socket.on('room:toggleTwitchSim', () => {
      if (!currentRoomCode || !currentPlayerId) return;
      const room = rooms.get(currentRoomCode);
      if (!room || room.mode !== 'streamer' || room.phase !== 'LOBBY') return;
      const player = room.players.get(currentPlayerId);
      if (!player?.isHost) return;

      const next = !room.isTwitchTestSim;
      room.isTwitchTestSim = next;
      if (next) {
        appendSystemChat(
          room,
          'Simulation de chat Twitch activée : des bots vont envoyer des messages et répondre aux questions comme de vrais viewers.',
        );
        startSimulatedTwitchLobbyChat(room);
      } else {
        stopSimulatedTwitchLobbyChat(room);
        for (const [pid] of room.players) {
          if (pid.startsWith('tw-sim-')) {
            room.players.delete(pid);
          }
        }
        appendSystemChat(room, 'Simulation de chat Twitch désactivée.');
      }
      broadcastState(room);
    });

    socket.on(
      'room:join',
      (
        { code, nickname, playerId: existingPlayerId }: { code: string; nickname: string; playerId?: string },
        cb?: (res: { ok: boolean; error?: string; code?: string; playerId?: string }) => void,
      ) => {
        const cleanCode = String(code || '').trim().toUpperCase();
        if (cleanCode === TEST_ROOM_CODE) {
          ensureTestRoom();
          const currentTest = rooms.get(TEST_ROOM_CODE)!;
          const anyHumanActive = Array.from(currentTest.players.values()).some(
            (p) => !p.isBot && p.connected,
          );
          if (currentTest.phase === 'FINISHED' || (currentTest.phase !== 'LOBBY' && !anyHumanActive)) {
            createOrResetTestRoom(false);
          }
        }

        const room = rooms.get(cleanCode);
        if (!room) {
          cb?.({ ok: false, error: `La partie "${cleanCode}" est introuvable.` });
          return;
        }

        if (room.mode === 'streamer' && (!existingPlayerId || !room.players.has(existingPlayerId))) {
          cb?.({
            ok: false,
            error: 'Ce salon est en mode Streamer : les joueurs participent directement depuis le chat Twitch !',
          });
          return;
        }

        // Attempt reconnection by existingPlayerId
        if (existingPlayerId && room.players.has(existingPlayerId)) {
          const existing = room.players.get(existingPlayerId)!;
          if (existing.disconnectTimer) {
            clearTimeout(existing.disconnectTimer);
            existing.disconnectTimer = undefined;
          }
          existing.connected = true;
          existing.socketId = socket.id;
          currentRoomCode = room.code;
          currentPlayerId = existing.id;
          socket.join(room.code);
          scheduleCleanupIfEmpty(room);
          cb?.({ ok: true, code: room.code, playerId: existing.id });
          broadcastState(room);
          if (room.isTestRoom && room.phase === 'LOBBY') {
            scheduleTestAutoStart(room);
          }
          return;
        }

        const cleanNick = String(nickname || '').trim().slice(0, 20);
        if (cleanNick.length < 2) {
          cb?.({ ok: false, error: 'Le pseudo doit contenir au moins 2 caractères.' });
          return;
        }

        const nickTaken = Array.from(room.players.values()).some(
          (p) => p.connected && p.nickname.toLowerCase() === cleanNick.toLowerCase(),
        );
        if (nickTaken) {
          cb?.({ ok: false, error: 'Ce pseudo est déjà pris dans cette partie.' });
          return;
        }

        const playerId = generateId('plr');
        room.players.set(playerId, {
          id: playerId,
          nickname: cleanNick,
          isHost: false,
          connected: true,
          score: 0,
          streak: 0,
          lastDelta: 0,
          hasAnsweredCurrent: false,
          lastAnswerCorrect: null,
          socketId: socket.id,
        });

        currentRoomCode = room.code;
        currentPlayerId = playerId;
        socket.join(room.code);
        scheduleCleanupIfEmpty(room);

        appendSystemChat(room, `${cleanNick} a rejoint la partie.`);
        cb?.({ ok: true, code: room.code, playerId });
        broadcastState(room);
        if (room.isTestRoom && room.phase === 'LOBBY') {
          scheduleTestAutoStart(room);
        }
      },
    );

    socket.on('room:updateSettings', (partial: Partial<RoomSettings>) => {
      if (!currentRoomCode || !currentPlayerId) return;
      const room = rooms.get(currentRoomCode);
      if (!room || room.phase !== 'LOBBY') return;
      const player = room.players.get(currentPlayerId);
      if (!player?.isHost) return;

      if (typeof partial.questionCount === 'number') {
        room.settings.questionCount = Math.max(1, Math.min(100, Math.round(partial.questionCount)));
      }
      if (typeof partial.timePerQuestion === 'number') {
        room.settings.timePerQuestion = Math.max(5, Math.min(120, Math.round(partial.timePerQuestion)));
      }
      if (typeof partial.mediaTimeSec === 'number') {
        room.settings.mediaTimeSec = Math.max(5, Math.min(120, Math.round(partial.mediaTimeSec)));
      }
      if (typeof partial.speedBonus === 'boolean') {
        room.settings.speedBonus = partial.speedBonus;
      }
      if (partial.advanceMode === 'auto' || partial.advanceMode === 'manual') {
        room.settings.advanceMode = partial.advanceMode;
      }
      if (
        partial.freeTextTolerance === 'strict' ||
        partial.freeTextTolerance === 'normal' ||
        partial.freeTextTolerance === 'permissive'
      ) {
        room.settings.freeTextTolerance = partial.freeTextTolerance;
      }
      if (Array.isArray(partial.selectedCategories)) {
        room.settings.selectedCategories = partial.selectedCategories.filter(
          (c) => typeof c === 'string' && c.trim().length > 0,
        );
      }
      if (Array.isArray(partial.selectedDifficulties)) {
        const validSet = new Set<QuestionDifficulty>(ALL_DIFFICULTIES);
        room.settings.selectedDifficulties = Array.from(
          new Set(
            partial.selectedDifficulties.filter((d): d is QuestionDifficulty =>
              validSet.has(d as QuestionDifficulty),
            ),
          ),
        );
      }
      if (typeof partial.hideStreamerChoice === 'boolean') {
        room.settings.hideStreamerChoice = partial.hideStreamerChoice;
      }

      broadcastState(room);
    });

    socket.on('room:kick', ({ targetPlayerId }: { targetPlayerId: string }) => {
      if (!currentRoomCode || !currentPlayerId) return;
      const room = rooms.get(currentRoomCode);
      if (!room || room.phase !== 'LOBBY') return;
      const host = room.players.get(currentPlayerId);
      if (!host?.isHost) return;
      if (targetPlayerId === currentPlayerId) return;

      const target = room.players.get(targetPlayerId);
      if (!target) return;

      if (target.disconnectTimer) clearTimeout(target.disconnectTimer);
      if (target.socketId) {
        const targetSocket = io.sockets.sockets.get(target.socketId);
        if (targetSocket) {
          targetSocket.emit('room:kicked', { reason: 'Vous avez été exclu du salon par l’hôte.' });
          targetSocket.leave(room.code);
        }
      }
      room.players.delete(targetPlayerId);
      appendSystemChat(room, `${target.nickname} a été exclu du salon.`);
      broadcastState(room);
    });

    socket.on(
      'room:importQuestions',
      (
        { questions, mode }: { questions: QuizQuestion[]; mode: 'merge' | 'replace' },
        cb?: (res: { ok: boolean; count?: number; error?: string }) => void,
      ) => {
        if (!currentRoomCode || !currentPlayerId) return;
        const room = rooms.get(currentRoomCode);
        if (!room || room.phase !== 'LOBBY') {
          cb?.({ ok: false, error: 'Import disponible uniquement dans le salon d’attente.' });
          return;
        }
        const player = room.players.get(currentPlayerId);
        if (!player?.isHost) {
          cb?.({ ok: false, error: 'Seul l’hôte peut importer des questions.' });
          return;
        }
        if (!Array.isArray(questions) || questions.length === 0) {
          cb?.({ ok: false, error: 'Aucune question valide à importer.' });
          return;
        }

        if (mode === 'replace') {
          room.customQuestions = questions;
          room.useCustomBankOnly = true;
        } else {
          room.customQuestions = [...questions, ...room.customQuestions];
          room.useCustomBankOnly = false;
        }

        // Auto-select any new custom categories if not already in selectedCategories
        const catSet = new Set(room.settings.selectedCategories);
        for (const q of questions) {
          catSet.add(q.category);
        }
        room.settings.selectedCategories = Array.from(catSet);

        appendSystemChat(
          room,
          `${player.nickname} a importé ${questions.length} question${questions.length > 1 ? 's' : ''} (.json).`,
        );
        cb?.({ ok: true, count: questions.length });
        broadcastState(room);
      },
    );

    socket.on('room:resetQuestions', () => {
      if (!currentRoomCode || !currentPlayerId) return;
      const room = rooms.get(currentRoomCode);
      if (!room || room.phase !== 'LOBBY') return;
      const player = room.players.get(currentPlayerId);
      if (!player?.isHost) return;

      room.customQuestions = [];
      room.useCustomBankOnly = false;
      appendSystemChat(room, 'Banque de questions réinitialisée sur les questions prototypes.');
      broadcastState(room);
    });

    socket.on('chat:send', ({ text }: { text: string }) => {
      if (!currentRoomCode || !currentPlayerId) return;
      const room = rooms.get(currentRoomCode);
      if (!room) return;
      const player = room.players.get(currentPlayerId);
      if (!player) return;

      const clean = String(text || '').trim().slice(0, 280);
      if (!clean) return;

      const msg: ChatMessage = {
        id: generateId('msg'),
        playerId: player.id,
        nickname: player.nickname,
        isHost: player.isHost,
        text: clean,
        timestamp: Date.now(),
      };
      room.chat.push(msg);
      if (room.chat.length > 100) room.chat.shift();
      io.to(room.code).emit('chat:message', msg);
    });

    socket.on('game:start', (cb?: (res: { ok: boolean; error?: string }) => void) => {
      if (!currentRoomCode || !currentPlayerId) return;
      const room = rooms.get(currentRoomCode);
      if (!room || room.phase !== 'LOBBY') return;
      const player = room.players.get(currentPlayerId);
      if (!player?.isHost) return;

      const pool = getRoomQuestionPool(room);
      const filtered = filterQuestionsBySettings(pool, room.settings);

      if (filtered.length === 0) {
        cb?.({ ok: false, error: 'Sélectionnez au moins une catégorie et une difficulté contenant des questions.' });
        return;
      }

      const deck = buildBalancedDeck(filtered, room.settings.questionCount);
      room.deck = deck;
      room.usedQuestionIds = new Set(deck.map((q) => q.id));

      for (const p of room.players.values()) {
        p.score = 0;
        p.streak = 0;
        p.lastDelta = 0;
        p.lastAnswerCorrect = null;
      }

      cb?.({ ok: true });
      startCountdown(room);
    });

    socket.on(
      'game:submitAnswer',
      ({ optionIndex, freeText }: { optionIndex?: number; freeText?: string }) => {
        if (!currentRoomCode || !currentPlayerId) return;
        const room = rooms.get(currentRoomCode);
        if (!room || room.phase !== 'QUESTION') return;
        const player = room.players.get(currentPlayerId);
        if (!player || room.submissions.has(player.id)) return;

        const question = room.deck[room.currentQuestionIndex];
        if (!question) return;

        const now = Date.now();
        const totalMs = Math.max(1000, (room.questionEndsAt ?? now) - (room.questionStartedAt ?? now));
        const remainingMs = Math.max(0, (room.questionEndsAt ?? now) - now);
        const speedRatio = remainingMs / totalMs;

        let isCorrect = false;
        let answerText = '';

        if (question.answerMode === 'qcm' && typeof optionIndex === 'number') {
          answerText = question.options?.[optionIndex] ?? `Option ${optionIndex + 1}`;
          isCorrect = optionIndex === question.correctIndex;
        } else if (question.answerMode === 'free' && typeof freeText === 'string') {
          answerText = freeText.trim().slice(0, 140) || '—';
          isCorrect = isFreeAnswerMatch(
            answerText,
            question.acceptedAnswers ?? [],
            {
              tolerance: room.settings.freeTextTolerance,
              ambiguousWords: getRoomAmbiguousWords(room),
              disableTypoTolerance: question.disableTypoTolerance,
            },
          );
        } else {
          return;
        }

        const pointsEarned = computeAnswerPoints(
          isCorrect,
          room.settings.speedBonus,
          speedRatio,
          question.difficulty,
        );

        room.submissions.set(player.id, {
          optionIndex,
          freeText,
          submittedAt: now,
          isCorrect,
          pointsEarned,
          answerText,
        });

        broadcastState(room);

        // In Streamer mode, Twitch chat viewers keep answering until timer ends or host closes round
        if (room.mode === 'streamer') {
          return;
        }

        // If all connected humans have answered and there are pending bots,
        // let remaining bots answer promptly so the player doesn't wait idly.
        const connectedPlayers = Array.from(room.players.values()).filter((p) => p.connected);
        const allHumansAnswered = connectedPlayers
          .filter((p) => !p.isBot)
          .every((p) => room.submissions.has(p.id));
        const pendingBots = connectedPlayers.filter(
          (p) => p.isBot && !room.submissions.has(p.id),
        );

        if (allHumansAnswered && pendingBots.length > 0) {
          clearBotTimers(room);
          const wrapTimer = setTimeout(() => {
            submitBotAnswersBatch(room, pendingBots, question, totalMs);
          }, 550);
          room.botTimers.push(wrapTimer);
          return;
        }

        // If all connected players have answered, wrap up the round cleanly
        const allAnswered = connectedPlayers.every((p) => room.submissions.has(p.id));

        if (allAnswered) {
          clearRoomTimers(room);
          room.questionTimer = setTimeout(() => {
            finishQuestion(room);
          }, 450);
        }
      },
    );

    socket.on('game:closeQuestion', () => {
      if (!currentRoomCode || !currentPlayerId) return;
      const room = rooms.get(currentRoomCode);
      if (!room || room.phase !== 'QUESTION') return;
      const player = room.players.get(currentPlayerId);
      if (!player?.isHost) return;
      finishQuestion(room);
    });

    socket.on('game:skipQuestion', (cb?: (res: { ok: boolean; error?: string }) => void) => {
      if (!currentRoomCode || !currentPlayerId) return;
      const room = rooms.get(currentRoomCode);
      if (!room || room.phase !== 'QUESTION') {
        cb?.({ ok: false, error: 'Impossible de passer cette question actuellement.' });
        return;
      }
      const player = room.players.get(currentPlayerId);
      if (!player?.isHost) {
        cb?.({ ok: false, error: 'Seul l’hôte peut passer une question.' });
        return;
      }

      const skipped = room.deck[room.currentQuestionIndex];
      if (!skipped) {
        cb?.({ ok: false, error: 'Aucune question active.' });
        return;
      }

      room.usedQuestionIds.add(skipped.id);
      const replacement = pickReplacementQuestion(room, skipped);
      if (!replacement) {
        appendSystemChat(
          room,
          'Impossible de passer : aucune autre question disponible dans les filtres actuels.',
        );
        cb?.({ ok: false, error: 'Aucune autre question disponible.' });
        return;
      }

      room.deck[room.currentQuestionIndex] = replacement;
      room.usedQuestionIds.add(replacement.id);
      appendSystemChat(room, 'L’hôte a remplacé cette question par une nouvelle.');
      cb?.({ ok: true });
      startQuestion(room, room.currentQuestionIndex);
    });

    socket.on(
      'game:overrideAnswer',
      ({ targetPlayerId, isCorrect }: { targetPlayerId: string; isCorrect: boolean }) => {
        if (!currentRoomCode || !currentPlayerId) return;
        const room = rooms.get(currentRoomCode);
        if (!room || room.phase !== 'REVEAL' || !room.reveal) return;
        const host = room.players.get(currentPlayerId);
        if (!host?.isHost) return;

        const target = room.players.get(targetPlayerId);
        const resultItem = room.reveal.playerResults.find((r) => r.playerId === targetPlayerId);
        if (!target || !resultItem) return;
        if (resultItem.isCorrect === isCorrect) return;

        if (isCorrect) {
          target.streak += 1;
          const sub = room.submissions.get(targetPlayerId);
          const startedAt = room.questionStartedAt ?? Date.now();
          const totalMs = Math.max(1000, (room.questionEndsAt ?? startedAt) - startedAt);
          const speedRatio = sub
            ? Math.max(
                0,
                Math.min(1, ((room.questionEndsAt ?? sub.submittedAt) - sub.submittedAt) / totalMs),
              )
            : 0;
          const currentQ = room.deck[room.currentQuestionIndex];
          const awarded =
            computeAnswerPoints(true, room.settings.speedBonus, speedRatio, currentQ?.difficulty) +
            computeStreakBonus(target.streak);
          target.score += awarded;
          target.lastDelta = awarded;
          target.lastAnswerCorrect = true;
          resultItem.isCorrect = true;
          resultItem.pointsEarned = awarded;
          resultItem.totalScore = target.score;
          resultItem.streak = target.streak;
        } else {
          target.score = Math.max(0, target.score - resultItem.pointsEarned);
          target.streak = 0;
          target.lastDelta = 0;
          target.lastAnswerCorrect = false;
          resultItem.isCorrect = false;
          resultItem.pointsEarned = 0;
          resultItem.totalScore = target.score;
          resultItem.streak = 0;
        }

        room.reveal.playerResults.sort(compareRoundResults);
        room.reveal.fastestResponder = computeFastestResponder(room.reveal.playerResults);
        broadcastState(room);
      },
    );

    socket.on('game:next', () => {
      if (!currentRoomCode || !currentPlayerId) return;
      const room = rooms.get(currentRoomCode);
      if (!room || room.phase !== 'REVEAL') return;
      const player = room.players.get(currentPlayerId);
      if (!player?.isHost) return;

      startQuestion(room, room.currentQuestionIndex + 1);
    });

    socket.on('game:playAgain', () => {
      if (!currentRoomCode || !currentPlayerId) return;
      const room = rooms.get(currentRoomCode);
      if (!room) return;
      const player = room.players.get(currentPlayerId);
      if (!player?.isHost) return;

      persistGameHistory(room);
      clearRoomTimers(room);
      room.phase = 'LOBBY';
      room.deck = [];
      room.usedQuestionIds.clear();
      room.currentQuestionIndex = 0;
      room.countdownEndsAt = null;
      room.questionStartedAt = null;
      room.questionEndsAt = null;
      room.submissions.clear();
      room.reveal = null;

      for (const p of room.players.values()) {
        p.score = 0;
        p.streak = 0;
        p.lastDelta = 0;
        p.lastAnswerCorrect = null;
      }

      appendSystemChat(room, 'Nouvelle partie prête dans le salon.');
      if (room.mode === 'streamer' && room.isTwitchTestSim) {
        startSimulatedTwitchLobbyChat(room);
      }
      broadcastState(room);
    });

    socket.on('room:leave', () => {
      if (!currentRoomCode || !currentPlayerId) return;
      const room = rooms.get(currentRoomCode);
      if (!room) return;
      const player = room.players.get(currentPlayerId);
      if (player) {
        if (player.disconnectTimer) clearTimeout(player.disconnectTimer);
        if (room.mode === 'streamer' && player.isHost) {
          persistGameHistory(room);
          room.players.delete(currentPlayerId);
          clearRoomTimers(room);
          room.twitchClient?.close();
          rooms.delete(room.code);
        } else {
          room.players.delete(currentPlayerId);
          appendSystemChat(room, `${player.nickname} a quitté la partie.`);
          promoteNextHostIfNeeded(room);
          scheduleCleanupIfEmpty(room);
          broadcastState(room);
        }
      }
      socket.leave(currentRoomCode);
      currentRoomCode = null;
      currentPlayerId = null;
    });

    socket.on('disconnect', () => {
      if (!currentRoomCode || !currentPlayerId) return;
      const room = rooms.get(currentRoomCode);
      if (!room) return;
      const player = room.players.get(currentPlayerId);
      if (!player) return;

      player.connected = false;
      player.socketId = null;

      // Give 20s grace period for page reloads / momentary drops before promoting host
      player.disconnectTimer = setTimeout(() => {
        if (!player.connected) {
          promoteNextHostIfNeeded(room);
        }
      }, 20000);

      scheduleCleanupIfEmpty(room);
      broadcastState(room);
    });
  });

  if (process.env.NODE_ENV === 'production') {
    const distPath = path.resolve(__dirname, 'dist');
    app.use(express.static(distPath));
    app.get('/{*splat}', (_req, res) => {
      res.sendFile(path.join(distPath, 'index.html'));
    });
  } else {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  }

  httpServer.listen(PORT, '0.0.0.0', () => {
    console.log(`Le Quiz server listening on http://localhost:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start server:', err);
  process.exit(1);
});
