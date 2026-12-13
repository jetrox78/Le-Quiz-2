export type AnswerMode = 'qcm' | 'free';
export type MediaType = 'none' | 'image' | 'audio' | 'video';
export type AdvanceMode = 'auto' | 'manual';
export type FreeTextTolerance = 'strict' | 'normal' | 'permissive';
export type QuestionDifficulty = 'facile' | 'moyen' | 'difficile';
export type RoomPhase = 'LOBBY' | 'COUNTDOWN' | 'QUESTION' | 'REVEAL' | 'FINISHED';
export type RoomMode = 'normal' | 'streamer';

export const ALL_DIFFICULTIES: QuestionDifficulty[] = ['facile', 'moyen', 'difficile'];

export interface TwitchUser {
  id: string;
  login: string;
  displayName: string;
  profileImageUrl: string;
}

export interface TwitchAuthStatus {
  configured: boolean;
  connected: boolean;
  user: TwitchUser | null;
}

export interface ThemeGroup {
  id: string;
  label: string;
  categories: string[];
}

export const THEME_GROUPS: ThemeGroup[] = [
  {
    id: 'Culture',
    label: 'Culture',
    categories: ['Culture générale', 'Sciences', 'Histoire', 'Géographie'],
  },
  {
    id: 'Divertissement',
    label: 'Divertissement',
    categories: ['Cinéma', 'Séries', 'Jeux-Vidéos', 'Musique', 'Blindtest'],
  },
  {
    id: 'Sport',
    label: 'Sport',
    categories: ['Sport', 'Football'],
  },
  {
    id: 'Thématiques',
    label: 'Thématiques',
    categories: ['Cuisine', 'Animaux', 'Drapeaux'],
  },
  {
    id: 'Internet',
    label: 'Internet',
    categories: ['RAVUS', 'Meme', 'Twitch / Youtube'],
  },
  {
    id: 'Autres',
    label: 'Autres',
    categories: ['Énigmes'],
  },
];

export const CATEGORY_EMOJIS: Record<string, string> = {
  'Culture générale': '🧠',
  Sciences: '🔬',
  Histoire: '📜',
  Géographie: '🌍',
  Cinéma: '🎬',
  Séries: '📺',
  'Jeux-Vidéos': '🎮',
  Musique: '🎵',
  Blindtest: '🎧',
  Sport: '🏅',
  Football: '⚽',
  Cuisine: '🍽️',
  Animaux: '🐾',
  Drapeaux: '🚩',
  RAVUS: '⚡',
  Meme: '😂',
  'Twitch / Youtube': '📲',
  Énigmes: '🧩',
};

export const ALL_CATEGORIES: string[] = THEME_GROUPS.flatMap((g) => g.categories);

export interface QuizQuestion {
  id: string;
  theme: string;
  category: string;
  difficulty?: QuestionDifficulty;
  prompt: string;
  answerMode: AnswerMode;
  mediaType?: MediaType;
  mediaUrl?: string;
  options?: string[];
  correctIndex?: number;
  acceptedAnswers?: string[];
  correctAnswerDisplay?: string;
  disableTypoTolerance?: boolean;
  explanation?: string;
}

export interface RoomSettings {
  questionCount: number;
  timePerQuestion: number;
  mediaTimeSec: number;
  speedBonus: boolean;
  advanceMode: AdvanceMode;
  freeTextTolerance: FreeTextTolerance;
  selectedCategories: string[];
  selectedDifficulties?: QuestionDifficulty[];
  hideStreamerChoice?: boolean;
}

export interface PlayerInfo {
  id: string;
  nickname: string;
  twitchLogin?: string;
  avatarUrl?: string;
  isHost: boolean;
  isBot?: boolean;
  isTwitchViewer?: boolean;
  connected: boolean;
  score: number;
  streak: number;
  lastDelta: number;
  hasAnsweredCurrent: boolean;
  lastAnswerCorrect: boolean | null;
  rank?: number;
}

export interface ChatMessage {
  id: string;
  playerId: string;
  nickname: string;
  isHost: boolean;
  text: string;
  timestamp: number;
  system?: boolean;
  fromTwitch?: boolean;
}

export interface SanitizedQuestion {
  id: string;
  theme: string;
  category: string;
  difficulty?: QuestionDifficulty;
  prompt: string;
  answerMode: AnswerMode;
  mediaType: MediaType;
  mediaUrl?: string;
  options?: string[];
}

export interface PlayerRoundResult {
  playerId: string;
  nickname: string;
  twitchLogin?: string;
  avatarUrl?: string;
  isTwitchViewer?: boolean;
  answerText: string;
  isCorrect: boolean;
  pointsEarned: number;
  totalScore: number;
  streak: number;
  responseTimeMs?: number;
}

export interface FastestResponderInfo {
  playerId: string;
  nickname: string;
  twitchLogin?: string;
  avatarUrl?: string;
  isTwitchViewer?: boolean;
  responseTimeMs: number;
  pointsEarned: number;
  answerText: string;
  streak: number;
}

export interface RevealPayload {
  questionId: string;
  correctIndex?: number;
  correctAnswerDisplay: string;
  acceptedAnswers?: string[];
  explanation?: string;
  optionCounts?: number[];
  playerResults: PlayerRoundResult[];
  fastestResponder?: FastestResponderInfo | null;
  autoAdvanceAt?: number | null;
}

export interface RoomStatePayload {
  code: string;
  mode: RoomMode;
  streamerChannel?: string;
  streamerAvatarUrl?: string;
  twitchConnected?: boolean;
  twitchStatusText?: string;
  isTwitchTestSim?: boolean;
  phase: RoomPhase;
  settings: RoomSettings;
  players: PlayerInfo[];
  totalPlayersCount: number;
  connectedPlayersCount: number;
  answeredPlayersCount: number;
  chat: ChatMessage[];
  customBankCount: number;
  useCustomBankOnly: boolean;
  availableQuestionsCount: number;
  categoryCounts: Record<string, number>;
  difficultyCounts?: Record<QuestionDifficulty, number>;
  currentQuestionIndex: number;
  totalQuestions: number;
  countdownEndsAt: number | null;
  questionStartedAt: number | null;
  questionEndsAt: number | null;
  currentQuestion: SanitizedQuestion | null;
  canSkipQuestion?: boolean;
  reveal: RevealPayload | null;
  serverTime: number;
}

export interface GameHistoryPlayerEntry {
  nickname: string;
  twitchLogin?: string;
  score: number;
  rank: number;
  isHost: boolean;
  isBot?: boolean;
  isTwitchViewer?: boolean;
}

export interface GameHistoryRecord {
  id: string;
  roomCode: string;
  mode: RoomMode;
  streamerChannel?: string;
  isTestGame?: boolean;
  questionCount: number;
  playedQuestionsCount: number;
  categories: string[];
  difficulties: QuestionDifficulty[];
  startedAt: number;
  endedAt: number;
  players: GameHistoryPlayerEntry[];
  totalParticipants: number;
}

