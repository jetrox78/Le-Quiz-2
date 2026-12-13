import { Pool } from 'pg';
import { THEME_GROUPS } from '../src/shared/types.ts';
import type { AnswerMode, MediaType, QuestionDifficulty, QuizQuestion } from '../src/shared/types.ts';

export interface PostgresLoadStatus {
  configured: boolean;
  connected: boolean;
  tableName: string | null;
  loadedCount: number;
  error: string | null;
}

const SLUG_CATEGORY_MAP: Record<string, { category: string; theme: string }> = {
  general: { category: 'Culture générale', theme: 'Culture' },
  culturegenerale: { category: 'Culture générale', theme: 'Culture' },
  science: { category: 'Sciences', theme: 'Culture' },
  sciences: { category: 'Sciences', theme: 'Culture' },
  history: { category: 'Histoire', theme: 'Culture' },
  histoire: { category: 'Histoire', theme: 'Culture' },
  geography: { category: 'Géographie', theme: 'Culture' },
  geographie: { category: 'Géographie', theme: 'Culture' },
  cinema: { category: 'Cinéma', theme: 'Divertissement' },
  series: { category: 'Séries', theme: 'Divertissement' },
  jeuxvideos: { category: 'Jeux-Vidéos', theme: 'Divertissement' },
  musique: { category: 'Musique', theme: 'Divertissement' },
  blindtest: { category: 'Blindtest', theme: 'Divertissement' },
  sport: { category: 'Sport', theme: 'Sport' },
  football: { category: 'Football', theme: 'Sport' },
  cuisine: { category: 'Cuisine', theme: 'Thématiques' },
  animaux: { category: 'Animaux', theme: 'Thématiques' },
  drapeaux: { category: 'Drapeaux', theme: 'Thématiques' },
  ravus: { category: 'RAVUS', theme: 'Internet' },
  meme: { category: 'Meme', theme: 'Internet' },
  twitchyoutube: { category: 'Twitch / Youtube', theme: 'Internet' },
  enigmes: { category: 'Énigmes', theme: 'Autres' },
};

const EXCLUDED_CATEGORY_KEYS = new Set([
  'lejusteprix',
  'justeprix',
  'testdebug',
  'codedelaroute',
]);

function normKey(val: string): string {
  return val
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]/g, '');
}

for (const group of THEME_GROUPS) {
  for (const cat of group.categories) {
    SLUG_CATEGORY_MAP[normKey(cat)] = { category: cat, theme: group.label };
  }
}

function resolveCategoryAndTheme(
  rawCat: unknown,
  categoryLabelsById: Map<string, string>,
): { category: string; theme: string } {
  const rawStr = typeof rawCat === 'string' && rawCat.trim() ? rawCat.trim() : 'general';
  const direct = SLUG_CATEGORY_MAP[normKey(rawStr)];
  if (direct) return direct;

  const metaLabel = categoryLabelsById.get(rawStr);
  if (metaLabel) {
    const byLabel = SLUG_CATEGORY_MAP[normKey(metaLabel)];
    if (byLabel) return byLabel;
    return { category: metaLabel, theme: 'Autres' };
  }

  return { category: rawStr, theme: 'Autres' };
}

function inferMediaFromItem(rawType: string, rawUrl: unknown): { mediaType: MediaType; mediaUrl?: string } {
  const url = typeof rawUrl === 'string' && rawUrl.trim() ? rawUrl.trim() : undefined;
  if (!url) return { mediaType: 'none' };

  const typeLower = rawType.toLowerCase();
  if (typeLower.startsWith('image')) return { mediaType: 'image', mediaUrl: url };
  if (typeLower.startsWith('audio')) return { mediaType: 'audio', mediaUrl: url };
  if (typeLower.startsWith('video')) return { mediaType: 'video', mediaUrl: url };

  if (/\.(mp3|wav|ogg|m4a|aac)(\?|$)/i.test(url)) return { mediaType: 'audio', mediaUrl: url };
  if (/\.(mp4|webm|mov)(\?|$)/i.test(url)) return { mediaType: 'video', mediaUrl: url };
  return { mediaType: 'image', mediaUrl: url };
}

function mapQuizContentItem(
  raw: Record<string, unknown>,
  fallbackId: string,
  categoryLabelsById: Map<string, string>,
): QuizQuestion | null {
  const promptRaw = raw['text'] ?? raw['prompt'] ?? raw['question'];
  const prompt = typeof promptRaw === 'string' ? promptRaw.trim() : '';
  if (!prompt) return null;

  const id =
    typeof raw['id'] === 'string' && raw['id'].trim()
      ? raw['id'].trim()
      : fallbackId;
  const rawType = typeof raw['type'] === 'string' ? raw['type'].trim() : 'qcm';
  const { category, theme } = resolveCategoryAndTheme(raw['category'], categoryLabelsById);
  if (
    rawType.toLowerCase().includes('prix_juste') ||
    EXCLUDED_CATEGORY_KEYS.has(normKey(category)) ||
    (typeof raw['category'] === 'string' && EXCLUDED_CATEGORY_KEYS.has(normKey(raw['category'])))
  ) {
    return null;
  }

  const { mediaType, mediaUrl } = inferMediaFromItem(rawType, raw['mediaUrl']);

  const rawDiff = raw['difficulty'] ?? raw['level'] ?? raw['niveau'] ?? raw['difficulte'];
  const normDiffKey = typeof rawDiff === 'string' ? normKey(rawDiff) : '';
  const difficulty: QuestionDifficulty =
    normDiffKey === 'facile' || normDiffKey === 'easy' || normDiffKey === '1' || rawDiff === 1
      ? 'facile'
      : normDiffKey === 'difficile' || normDiffKey === 'hard' || normDiffKey === '3' || rawDiff === 3
        ? 'difficile'
        : 'moyen';

  const explanation =
    typeof raw['explanation'] === 'string' && raw['explanation'].trim()
      ? raw['explanation'].trim()
      : undefined;

  const rawChoices = Array.isArray(raw['choices'])
    ? raw['choices']
        .map((c) => (typeof c === 'string' ? c.trim() : String(c ?? '').trim()))
        .filter(Boolean)
    : [];

  const isQcmType =
    rawType.includes('qcm') ||
    rawType.includes('vrai_faux') ||
    (rawChoices.length >= 2 && !rawType.includes('free'));

  const answerMode: AnswerMode = isQcmType && rawChoices.length >= 2 ? 'qcm' : 'free';

  if (answerMode === 'qcm') {
    const rawIdx = typeof raw['correctIndex'] === 'number' ? raw['correctIndex'] : 0;
    const correctIndex = Math.max(0, Math.min(rawChoices.length - 1, Math.trunc(rawIdx)));
    return {
      id,
      theme,
      category,
      difficulty,
      prompt,
      answerMode: 'qcm',
      mediaType,
      mediaUrl,
      options: rawChoices,
      correctIndex,
      correctAnswerDisplay: rawChoices[correctIndex] ?? '',
      explanation,
    };
  }

  const accepted = Array.isArray(raw['acceptedAnswers'])
    ? raw['acceptedAnswers']
        .map((a) => (typeof a === 'string' ? a.trim() : String(a ?? '').trim()))
        .filter(Boolean)
    : [];

  const fallbackDisplay =
    typeof raw['correctAnswerDisplay'] === 'string' && raw['correctAnswerDisplay'].trim()
      ? raw['correctAnswerDisplay'].trim()
      : accepted[0] ?? '';

  if (fallbackDisplay && !accepted.includes(fallbackDisplay)) {
    accepted.unshift(fallbackDisplay);
  }
  if (accepted.length === 0) return null;

  const disableTypoTolerance =
    raw['disableTypoTolerance'] === true ||
    raw['strict'] === true ||
    raw['strictMatch'] === true ||
    raw['exactOnly'] === true ||
    raw['exactMatch'] === true ||
    raw['noTypos'] === true ||
    raw['noTypo'] === true ||
    raw['typoTolerance'] === false ||
    raw['allowTypos'] === false ||
    raw['tolerance'] === 'strict';

  return {
    id,
    theme,
    category,
    difficulty,
    prompt,
    answerMode: 'free',
    mediaType,
    mediaUrl,
    acceptedAnswers: accepted,
    correctAnswerDisplay: fallbackDisplay || accepted[0],
    disableTypoTolerance: disableTypoTolerance || undefined,
    explanation,
  };
}

export async function loadQuestionsFromPostgres(): Promise<{
  questions: QuizQuestion[];
  status: PostgresLoadStatus;
}> {
  const connectionString =
    process.env['DATABASE_URL']?.trim() ||
    process.env['SOURCE_DATABASE_URL']?.trim();

  if (!connectionString) {
    return {
      questions: [],
      status: {
        configured: false,
        connected: false,
        tableName: null,
        loadedCount: 0,
        error: null,
      },
    };
  }

  const useSsl =
    !/localhost|127\.0\.0\.1/i.test(connectionString) &&
    !/sslmode=disable/i.test(connectionString);

  const pool = new Pool({
    connectionString,
    ssl: useSsl ? { rejectUnauthorized: false } : undefined,
    connectionTimeoutMillis: 10000,
  });

  try {
    const categoryLabelsById = new Map<string, string>();
    const questions: QuizQuestion[] = [];
    const seenPrompts = new Set<string>();

    // 1. Primary source: public.quiz_content
    const qcRes = await pool.query<{ content: Record<string, unknown> }>(
      `SELECT content FROM public.quiz_content ORDER BY id ASC LIMIT 1`,
    );
    const content = qcRes.rows[0]?.content;
    if (content && typeof content === 'object') {
      if (Array.isArray(content['categories'])) {
        for (const catObj of content['categories']) {
          if (catObj && typeof catObj === 'object') {
            const c = catObj as Record<string, unknown>;
            if (typeof c['id'] === 'string' && typeof c['label'] === 'string') {
              categoryLabelsById.set(c['id'], c['label']);
            }
          }
        }
      }

      const rawQuestions = Array.isArray(content['questions']) ? content['questions'] : [];
      for (let i = 0; i < rawQuestions.length; i++) {
        const item = rawQuestions[i];
        if (!item || typeof item !== 'object') continue;
        const mapped = mapQuizContentItem(
          item as Record<string, unknown>,
          `pg-qc-${i + 1}`,
          categoryLabelsById,
        );
        if (!mapped) continue;
        seenPrompts.add(mapped.prompt.toLowerCase());
        questions.push(mapped);
      }
    }

    // 2. Also include any approved community submissions not already present in quiz_content
    try {
      const subRes = await pool.query<{
        id: number;
        payload: Record<string, unknown>;
        category_label: string | null;
      }>(
        `SELECT id, payload, category_label
         FROM public.question_submissions
         WHERE status = 'approved'
         ORDER BY id ASC`,
      );
      for (const row of subRes.rows) {
        if (!row.payload || typeof row.payload !== 'object') continue;
        const payloadObj: Record<string, unknown> = {
          ...row.payload,
          category: row.payload['category'] ?? row.category_label ?? 'general',
        };
        const mapped = mapQuizContentItem(
          payloadObj,
          `pg-sub-${row.id}`,
          categoryLabelsById,
        );
        if (!mapped) continue;
        const key = mapped.prompt.toLowerCase();
        if (seenPrompts.has(key)) continue;
        seenPrompts.add(key);
        questions.push(mapped);
      }
    } catch {
      // ignore if question_submissions doesn't exist
    }

    return {
      questions,
      status: {
        configured: true,
        connected: true,
        tableName: 'public.quiz_content',
        loadedCount: questions.length,
        error: questions.length === 0 ? 'Aucune question valide trouvée.' : null,
      },
    };
  } catch (err) {
    return {
      questions: [],
      status: {
        configured: true,
        connected: false,
        tableName: null,
        loadedCount: 0,
        error: err instanceof Error ? err.message : 'Erreur de connexion PostgreSQL',
      },
    };
  } finally {
    await pool.end().catch(() => undefined);
  }
}
