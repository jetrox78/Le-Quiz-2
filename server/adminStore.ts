import crypto from 'node:crypto';
import { Pool } from 'pg';
import { ALL_DIFFICULTIES, THEME_GROUPS } from '../src/shared/types.ts';
import type {
  AnswerMode,
  GameHistoryRecord,
  MediaType,
  QuestionDifficulty,
  QuizQuestion,
} from '../src/shared/types.ts';

const ADMIN_SESSION_TTL_MS = 12 * 60 * 60 * 1000;
const MAX_ADMIN_SESSIONS = 200;
const LOGIN_WINDOW_MS = 5 * 60 * 1000;
const MAX_LOGIN_ATTEMPTS = 10;

const CATEGORY_TO_SLUG: Record<string, string> = {
  'Culture générale': 'general',
  Sciences: 'science',
  Histoire: 'history',
  Géographie: 'geography',
  Cinéma: 'cinema',
  Séries: 'series',
  'Jeux-Vidéos': 'jeuxvideos',
  Musique: 'musique',
  Blindtest: 'blindtest',
  Sport: 'sport',
  Football: 'football',
  Cuisine: 'cuisine',
  Animaux: 'animaux',
  Drapeaux: 'drapeaux',
  RAVUS: 'ravus',
  Meme: 'meme',
  'Twitch / Youtube': 'twitchyoutube',
  Énigmes: 'enigmes',
};

const KNOWN_CATEGORY_SET = new Set(THEME_GROUPS.flatMap((g) => g.categories));
const VALID_DIFFICULTY_SET = new Set<QuestionDifficulty>(ALL_DIFFICULTIES);

interface AdminSessionEntry {
  expiresAt: number;
}

interface LoginAttemptEntry {
  failures: number;
  resetAt: number;
}

const globalAdminStore = globalThis as typeof globalThis & {
  __adminSessions?: Map<string, AdminSessionEntry>;
  __adminLoginAttempts?: Map<string, LoginAttemptEntry>;
  __adminFallbackPasswordHash?: string | null;
  __adminFallbackHistory?: GameHistoryRecord[];
};

const adminSessions = (globalAdminStore.__adminSessions ??= new Map());
const loginAttempts = (globalAdminStore.__adminLoginAttempts ??= new Map());
const fallbackHistory = (globalAdminStore.__adminFallbackHistory ??= []);

let sharedPool: Pool | null | undefined;
let schemaInitialized = false;

function getPool(): Pool | null {
  if (sharedPool !== undefined) return sharedPool;
  const connectionString =
    process.env['DATABASE_URL']?.trim() ||
    process.env['SOURCE_DATABASE_URL']?.trim();
  if (!connectionString) {
    sharedPool = null;
    return null;
  }
  const useSsl =
    !/localhost|127\.0\.0\.1/i.test(connectionString) &&
    !/sslmode=disable/i.test(connectionString);
  sharedPool = new Pool({
    connectionString,
    ssl: useSsl ? { rejectUnauthorized: false } : undefined,
    connectionTimeoutMillis: 10000,
  });
  return sharedPool;
}

export async function initAdminSchema(): Promise<void> {
  if (schemaInitialized) return;
  const pool = getPool();
  if (!pool) {
    schemaInitialized = true;
    return;
  }
  try {
    await pool.query(`
      CREATE TABLE IF NOT EXISTS public.quiz_admin_history (
        id TEXT PRIMARY KEY,
        room_code TEXT NOT NULL,
        mode TEXT NOT NULL,
        streamer_channel TEXT,
        is_test_game BOOLEAN NOT NULL DEFAULT FALSE,
        question_count INTEGER NOT NULL,
        played_questions_count INTEGER NOT NULL,
        categories JSONB NOT NULL DEFAULT '[]'::jsonb,
        difficulties JSONB NOT NULL DEFAULT '[]'::jsonb,
        started_at BIGINT NOT NULL,
        ended_at BIGINT NOT NULL,
        players JSONB NOT NULL DEFAULT '[]'::jsonb,
        total_participants INTEGER NOT NULL DEFAULT 0
      )
    `);
    await pool.query(`
      CREATE INDEX IF NOT EXISTS idx_quiz_admin_history_ended_at
      ON public.quiz_admin_history (ended_at DESC)
    `);
    await pool.query(`
      CREATE TABLE IF NOT EXISTS public.quiz_admin_config (
        key TEXT PRIMARY KEY,
        value TEXT NOT NULL,
        updated_at BIGINT NOT NULL
      )
    `);
    schemaInitialized = true;
  } catch (err) {
    console.error('[admin] Failed to initialize admin tables:', err);
  }
}

function sha256Buffer(value: string): Buffer {
  return crypto.createHash('sha256').update(value, 'utf8').digest();
}

function hashPasswordScrypt(password: string): Promise<string> {
  return new Promise((resolve, reject) => {
    const salt = crypto.randomBytes(16).toString('hex');
    crypto.scrypt(password, salt, 64, (err, derived) => {
      if (err) reject(err);
      else resolve(`${salt}:${derived.toString('hex')}`);
    });
  });
}

function verifyPasswordScrypt(password: string, storedHash: string): Promise<boolean> {
  return new Promise((resolve) => {
    const [salt, keyHex] = storedHash.split(':');
    if (!salt || !keyHex) {
      resolve(false);
      return;
    }
    crypto.scrypt(password, salt, 64, (err, derived) => {
      if (err) {
        resolve(false);
        return;
      }
      const expectedBuf = Buffer.from(keyHex, 'hex');
      resolve(
        expectedBuf.length === derived.length &&
          crypto.timingSafeEqual(expectedBuf, derived),
      );
    });
  });
}

async function getStoredClaimedHash(): Promise<string | null> {
  const pool = getPool();
  if (pool) {
    await initAdminSchema();
    const res = await pool.query<{ value: string }>(
      `SELECT value FROM public.quiz_admin_config WHERE key = $1 LIMIT 1`,
      ['admin_password_hash'],
    );
    if (res.rows[0]?.value) {
      return res.rows[0].value;
    }
  }
  return globalAdminStore.__adminFallbackPasswordHash ?? null;
}

export async function getAdminAuthStatus(): Promise<{
  secretConfigured: boolean;
  needsSetup: boolean;
}> {
  const envPass = process.env['ADMIN_PASSWORD']?.trim();
  if (envPass) {
    return { secretConfigured: true, needsSetup: false };
  }
  const claimedHash = await getStoredClaimedHash();
  return {
    secretConfigured: false,
    needsSetup: !claimedHash,
  };
}

export async function claimInitialAdminPassword(password: string): Promise<{
  ok: boolean;
  error?: string;
}> {
  const envPass = process.env['ADMIN_PASSWORD']?.trim();
  if (envPass) {
    return {
      ok: false,
      error: 'Le secret ADMIN_PASSWORD est déjà configuré côté serveur.',
    };
  }
  if (password.length < 8) {
    return {
      ok: false,
      error: 'Le mot de passe doit contenir au moins 8 caractères.',
    };
  }

  const hash = await hashPasswordScrypt(password);
  const pool = getPool();
  if (pool) {
    await initAdminSchema();
    const res = await pool.query(
      `INSERT INTO public.quiz_admin_config (key, value, updated_at)
       VALUES ($1, $2, $3)
       ON CONFLICT (key) DO NOTHING`,
      ['admin_password_hash', hash, Date.now()],
    );
    if (res.rowCount === 0) {
      return {
        ok: false,
        error: 'Un mot de passe administrateur a déjà été défini.',
      };
    }
    return { ok: true };
  }

  if (globalAdminStore.__adminFallbackPasswordHash) {
    return {
      ok: false,
      error: 'Un mot de passe administrateur a déjà été défini.',
    };
  }
  globalAdminStore.__adminFallbackPasswordHash = hash;
  return { ok: true };
}

export async function verifyAdminPassword(password: string): Promise<boolean> {
  if (!password) return false;
  const envPass = process.env['ADMIN_PASSWORD']?.trim();
  if (envPass) {
    const a = sha256Buffer(password);
    const b = sha256Buffer(envPass);
    return a.length === b.length && crypto.timingSafeEqual(a, b);
  }
  const claimedHash = await getStoredClaimedHash();
  if (!claimedHash) return false;
  return verifyPasswordScrypt(password, claimedHash);
}

export function checkLoginRateLimit(ipKey: string): { allowed: boolean; retryAfterSec: number } {
  const now = Date.now();
  const entry = loginAttempts.get(ipKey);
  if (!entry || entry.resetAt <= now) {
    return { allowed: true, retryAfterSec: 0 };
  }
  if (entry.failures >= MAX_LOGIN_ATTEMPTS) {
    return {
      allowed: false,
      retryAfterSec: Math.max(1, Math.ceil((entry.resetAt - now) / 1000)),
    };
  }
  return { allowed: true, retryAfterSec: 0 };
}

export function recordLoginFailure(ipKey: string): void {
  const now = Date.now();
  const entry = loginAttempts.get(ipKey);
  if (!entry || entry.resetAt <= now) {
    loginAttempts.set(ipKey, { failures: 1, resetAt: now + LOGIN_WINDOW_MS });
  } else {
    entry.failures += 1;
  }
}

export function clearLoginFailures(ipKey: string): void {
  loginAttempts.delete(ipKey);
}

export function createAdminSessionToken(): string {
  const now = Date.now();
  for (const [token, entry] of adminSessions.entries()) {
    if (entry.expiresAt <= now) adminSessions.delete(token);
  }
  while (adminSessions.size >= MAX_ADMIN_SESSIONS) {
    const oldest = adminSessions.keys().next().value;
    if (!oldest) break;
    adminSessions.delete(oldest);
  }
  const token = crypto.randomBytes(32).toString('hex');
  adminSessions.set(token, { expiresAt: now + ADMIN_SESSION_TTL_MS });
  return token;
}

export function isValidAdminToken(token: string | undefined): boolean {
  if (!token) return false;
  const entry = adminSessions.get(token);
  if (!entry) return false;
  if (entry.expiresAt <= Date.now()) {
    adminSessions.delete(token);
    return false;
  }
  return true;
}

export function revokeAdminToken(token: string | undefined): void {
  if (token) adminSessions.delete(token);
}

export interface AdminQuestionInput {
  prompt: string;
  category: string;
  difficulty: QuestionDifficulty;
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

export function sanitizeMediaUrl(rawUrl: unknown): { ok: true; value?: string } | { ok: false; error: string } {
  if (typeof rawUrl !== 'string' || !rawUrl.trim()) {
    return { ok: true, value: undefined };
  }
  const trimmed = rawUrl.trim();
  if (trimmed.startsWith('/')) {
    if (trimmed.startsWith('//')) {
      return { ok: false, error: 'URL média invalide.' };
    }
    return { ok: true, value: trimmed };
  }
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
      return { ok: false, error: 'Seules les URLs http(s) ou locales sont autorisées.' };
    }
    return { ok: true, value: trimmed };
  } catch {
    return { ok: false, error: 'URL média invalide.' };
  }
}

export function validateAdminQuestionInput(
  raw: unknown,
): { ok: true; data: AdminQuestionInput } | { ok: false; error: string } {
  if (!raw || typeof raw !== 'object') {
    return { ok: false, error: 'Données de question invalides.' };
  }
  const obj = raw as Record<string, unknown>;
  const prompt = typeof obj['prompt'] === 'string' ? obj['prompt'].trim() : '';
  if (prompt.length < 3 || prompt.length > 500) {
    return { ok: false, error: 'L’intitulé doit contenir entre 3 et 500 caractères.' };
  }

  const category = typeof obj['category'] === 'string' ? obj['category'].trim() : '';
  if (!category || category.length > 60) {
    return { ok: false, error: 'Catégorie invalide.' };
  }

  const rawDiff = obj['difficulty'];
  const difficulty: QuestionDifficulty =
    typeof rawDiff === 'string' && VALID_DIFFICULTY_SET.has(rawDiff as QuestionDifficulty)
      ? (rawDiff as QuestionDifficulty)
      : 'moyen';

  const answerMode: AnswerMode = obj['answerMode'] === 'qcm' ? 'qcm' : 'free';
  const mediaTypeRaw = obj['mediaType'];
  const mediaType: MediaType =
    mediaTypeRaw === 'image' || mediaTypeRaw === 'audio' || mediaTypeRaw === 'video'
      ? mediaTypeRaw
      : 'none';

  const mediaCheck = sanitizeMediaUrl(obj['mediaUrl']);
  if (!mediaCheck.ok) return mediaCheck;
  if (mediaType !== 'none' && !mediaCheck.value) {
    return { ok: false, error: 'Veuillez renseigner une URL pour le média sélectionné.' };
  }

  const explanation =
    typeof obj['explanation'] === 'string' && obj['explanation'].trim()
      ? obj['explanation'].trim().slice(0, 600)
      : undefined;

  if (answerMode === 'qcm') {
    const options = Array.isArray(obj['options'])
      ? obj['options']
          .map((o) => (typeof o === 'string' ? o.trim() : ''))
          .filter(Boolean)
          .slice(0, 4)
      : [];
    if (options.length < 2) {
      return { ok: false, error: 'Un QCM doit contenir au moins 2 choix.' };
    }
    const rawIdx = typeof obj['correctIndex'] === 'number' ? Math.trunc(obj['correctIndex']) : 0;
    const correctIndex = Math.max(0, Math.min(options.length - 1, rawIdx));
    return {
      ok: true,
      data: {
        prompt,
        category,
        difficulty,
        answerMode: 'qcm',
        mediaType,
        mediaUrl: mediaType === 'none' ? undefined : mediaCheck.value,
        options,
        correctIndex,
        correctAnswerDisplay: options[correctIndex],
        explanation,
      },
    };
  }

  const acceptedRaw = Array.isArray(obj['acceptedAnswers'])
    ? obj['acceptedAnswers']
        .map((a) => (typeof a === 'string' ? a.trim() : ''))
        .filter(Boolean)
    : [];
  const displayRaw =
    typeof obj['correctAnswerDisplay'] === 'string' ? obj['correctAnswerDisplay'].trim() : '';

  const acceptedAnswers = [...acceptedRaw];
  if (displayRaw && !acceptedAnswers.includes(displayRaw)) {
    acceptedAnswers.unshift(displayRaw);
  }
  if (acceptedAnswers.length === 0) {
    return { ok: false, error: 'Veuillez fournir au moins une réponse acceptée.' };
  }

  const disableTypoTolerance = obj['disableTypoTolerance'] === true;

  return {
    ok: true,
    data: {
      prompt,
      category,
      difficulty,
      answerMode: 'free',
      mediaType,
      mediaUrl: mediaType === 'none' ? undefined : mediaCheck.value,
      acceptedAnswers,
      correctAnswerDisplay: displayRaw || acceptedAnswers[0],
      disableTypoTolerance,
      explanation,
    },
  };
}

function resolveCategorySlugForStorage(categoryLabel: string, existingRawCategory?: unknown): string {
  const mappedSlug = CATEGORY_TO_SLUG[categoryLabel];
  if (mappedSlug) {
    if (typeof existingRawCategory === 'string' && existingRawCategory.trim()) {
      return existingRawCategory.trim().toLowerCase() === mappedSlug ||
        existingRawCategory.trim() === categoryLabel
        ? existingRawCategory.trim()
        : mappedSlug;
    }
    return mappedSlug;
  }
  return categoryLabel;
}

function buildRawQuizContentItem(
  id: string,
  data: AdminQuestionInput,
  existingRaw?: Record<string, unknown>,
): Record<string, unknown> {
  const mediaPrefix = data.mediaType && data.mediaType !== 'none' ? `${data.mediaType}_` : '';
  const type = `${mediaPrefix}${data.answerMode === 'qcm' ? 'qcm' : 'free'}`;
  const storedCategory = resolveCategorySlugForStorage(data.category, existingRaw?.['category']);

  const next: Record<string, unknown> = {
    ...(existingRaw ?? {}),
    id,
    text: data.prompt,
    type,
    category: storedCategory,
    difficulty: data.difficulty,
  };

  if (data.mediaType && data.mediaType !== 'none' && data.mediaUrl) {
    next['mediaUrl'] = data.mediaUrl;
  } else {
    delete next['mediaUrl'];
  }

  if (data.explanation) {
    next['explanation'] = data.explanation;
  } else {
    delete next['explanation'];
  }

  if (data.answerMode === 'qcm') {
    next['choices'] = data.options ?? [];
    next['correctIndex'] = data.correctIndex ?? 0;
    next['correctAnswerDisplay'] = data.correctAnswerDisplay ?? data.options?.[0] ?? '';
    delete next['acceptedAnswers'];
    delete next['disableTypoTolerance'];
  } else {
    next['acceptedAnswers'] = data.acceptedAnswers ?? [];
    next['correctAnswerDisplay'] = data.correctAnswerDisplay ?? data.acceptedAnswers?.[0] ?? '';
    if (data.disableTypoTolerance) {
      next['disableTypoTolerance'] = true;
    } else {
      delete next['disableTypoTolerance'];
    }
    delete next['choices'];
    delete next['correctIndex'];
  }

  return next;
}

function resolveThemeFromCategory(category: string): string {
  for (const g of THEME_GROUPS) {
    if (g.categories.includes(category)) return g.label;
  }
  return 'Autres';
}

export function buildQuizQuestionFromInput(id: string, data: AdminQuestionInput): QuizQuestion {
  return {
    id,
    theme: KNOWN_CATEGORY_SET.has(data.category)
      ? resolveThemeFromCategory(data.category)
      : 'Autres',
    category: data.category,
    difficulty: data.difficulty,
    prompt: data.prompt,
    answerMode: data.answerMode,
    mediaType: data.mediaType ?? 'none',
    mediaUrl: data.mediaUrl,
    options: data.answerMode === 'qcm' ? data.options : undefined,
    correctIndex: data.answerMode === 'qcm' ? data.correctIndex : undefined,
    acceptedAnswers: data.answerMode === 'free' ? data.acceptedAnswers : undefined,
    correctAnswerDisplay: data.correctAnswerDisplay,
    disableTypoTolerance: data.disableTypoTolerance || undefined,
    explanation: data.explanation,
  };
}

function parseJsonObjectColumn(raw: unknown): Record<string, unknown> | null {
  if (raw && typeof raw === 'object' && !Array.isArray(raw)) {
    return raw as Record<string, unknown>;
  }
  if (typeof raw === 'string') {
    try {
      const parsed = JSON.parse(raw);
      if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
        return parsed as Record<string, unknown>;
      }
    } catch {
      return null;
    }
  }
  return null;
}

function sqlCastExprForType(colType: string | undefined): string {
  const normalized = (colType || '').toLowerCase();
  if (normalized === 'json') return '$1::json';
  if (normalized === 'jsonb') return '$1::jsonb';
  return '$1';
}

export async function adminCreateQuestionInPostgres(
  data: AdminQuestionInput,
): Promise<{ ok: true; id: string } | { ok: false; error: string }> {
  const pool = getPool();
  if (!pool) {
    return { ok: false, error: 'Base PostgreSQL non configurée.' };
  }
  const newId = `adm-${Date.now().toString(36)}-${crypto.randomBytes(3).toString('hex')}`;
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const res = await client.query<{ id: number; content: unknown; col_type: string }>(
      `SELECT id, content, pg_typeof(content)::text AS col_type FROM public.quiz_content ORDER BY id ASC LIMIT 1 FOR UPDATE`,
    );
    const row = res.rows[0];
    const parsedContent = parseJsonObjectColumn(row?.content);
    if (!row || !parsedContent) {
      await client.query('ROLLBACK');
      return { ok: false, error: 'Table public.quiz_content introuvable ou vide.' };
    }
    const questionsArr = Array.isArray(parsedContent['questions'])
      ? [...parsedContent['questions']]
      : [];
    const rawItem = buildRawQuizContentItem(newId, data);
    questionsArr.unshift(rawItem);
    const nextContent = { ...parsedContent, questions: questionsArr };
    const valueExpr = sqlCastExprForType(row.col_type);
    await client.query(
      `UPDATE public.quiz_content SET content = ${valueExpr} WHERE id = $2`,
      [JSON.stringify(nextContent), row.id],
    );
    await client.query('COMMIT');
    return { ok: true, id: newId };
  } catch (err) {
    await client.query('ROLLBACK').catch(() => undefined);
    console.error('[admin] Create question error:', err);
    return { ok: false, error: 'Erreur lors de la création dans PostgreSQL.' };
  } finally {
    client.release();
  }
}

export async function adminUpdateQuestionInPostgres(
  questionId: string,
  data: AdminQuestionInput,
): Promise<{ ok: true } | { ok: false; error: string }> {
  const pool = getPool();
  if (!pool) {
    return { ok: false, error: 'Base PostgreSQL non configurée.' };
  }

  if (questionId.startsWith('pg-sub-')) {
    const subId = Number(questionId.slice(7));
    if (!Number.isInteger(subId) || subId <= 0) {
      return { ok: false, error: 'Identifiant de soumission invalide.' };
    }
    const typeRes = await pool.query<{ col_type: string }>(
      `SELECT pg_typeof(payload)::text AS col_type FROM public.question_submissions WHERE id = $1`,
      [subId],
    );
    if (!typeRes.rows[0]) {
      return { ok: false, error: 'Question introuvable dans question_submissions.' };
    }
    const rawPayload = buildRawQuizContentItem(questionId, data);
    const valueExpr = sqlCastExprForType(typeRes.rows[0].col_type);
    const upd = await pool.query(
      `UPDATE public.question_submissions
       SET payload = ${valueExpr}, category_label = $2
       WHERE id = $3`,
      [JSON.stringify(rawPayload), data.category, subId],
    );
    if ((upd.rowCount ?? 0) === 0) {
      return { ok: false, error: 'Question introuvable dans question_submissions.' };
    }
    return { ok: true };
  }

  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const res = await client.query<{ id: number; content: unknown; col_type: string }>(
      `SELECT id, content, pg_typeof(content)::text AS col_type FROM public.quiz_content ORDER BY id ASC LIMIT 1 FOR UPDATE`,
    );
    const row = res.rows[0];
    const parsedContent = parseJsonObjectColumn(row?.content);
    if (!row || !parsedContent || !Array.isArray(parsedContent['questions'])) {
      await client.query('ROLLBACK');
      return { ok: false, error: 'Contenu quiz_content introuvable.' };
    }
    const questionsArr = [...parsedContent['questions']];
    const targetIdx = questionsArr.findIndex((item, idx) => {
      if (!item || typeof item !== 'object') return false;
      const obj = item as Record<string, unknown>;
      const itemId =
        typeof obj['id'] === 'string' && obj['id'].trim()
          ? obj['id'].trim()
          : `pg-qc-${idx + 1}`;
      return itemId === questionId;
    });

    if (targetIdx === -1) {
      await client.query('ROLLBACK');
      return { ok: false, error: 'Question introuvable dans quiz_content.' };
    }

    const existing = questionsArr[targetIdx] as Record<string, unknown>;
    questionsArr[targetIdx] = buildRawQuizContentItem(questionId, data, existing);
    const nextContent = { ...parsedContent, questions: questionsArr };
    const valueExpr = sqlCastExprForType(row.col_type);
    await client.query(
      `UPDATE public.quiz_content SET content = ${valueExpr} WHERE id = $2`,
      [JSON.stringify(nextContent), row.id],
    );
    await client.query('COMMIT');
    return { ok: true };
  } catch (err) {
    await client.query('ROLLBACK').catch(() => undefined);
    console.error('[admin] Update question error:', err);
    return { ok: false, error: 'Erreur lors de la mise à jour dans PostgreSQL.' };
  } finally {
    client.release();
  }
}

export async function adminDeleteQuestionInPostgres(
  questionId: string,
): Promise<{ ok: true } | { ok: false; error: string }> {
  const pool = getPool();
  if (!pool) {
    return { ok: false, error: 'Base PostgreSQL non configurée.' };
  }

  if (questionId.startsWith('pg-sub-')) {
    const subId = Number(questionId.slice(7));
    if (!Number.isInteger(subId) || subId <= 0) {
      return { ok: false, error: 'Identifiant invalide.' };
    }
    const del = await pool.query(
      `DELETE FROM public.question_submissions WHERE id = $1`,
      [subId],
    );
    if ((del.rowCount ?? 0) === 0) {
      return { ok: false, error: 'Question introuvable.' };
    }
    return { ok: true };
  }

  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const res = await client.query<{ id: number; content: unknown; col_type: string }>(
      `SELECT id, content, pg_typeof(content)::text AS col_type FROM public.quiz_content ORDER BY id ASC LIMIT 1 FOR UPDATE`,
    );
    const row = res.rows[0];
    const parsedContent = parseJsonObjectColumn(row?.content);
    if (!row || !parsedContent || !Array.isArray(parsedContent['questions'])) {
      await client.query('ROLLBACK');
      return { ok: false, error: 'Contenu quiz_content introuvable.' };
    }
    const questionsArr = parsedContent['questions'] as unknown[];
    const nextArr = questionsArr.filter((item, idx) => {
      if (!item || typeof item !== 'object') return true;
      const obj = item as Record<string, unknown>;
      const itemId =
        typeof obj['id'] === 'string' && obj['id'].trim()
          ? obj['id'].trim()
          : `pg-qc-${idx + 1}`;
      return itemId !== questionId;
    });

    if (nextArr.length === questionsArr.length) {
      await client.query('ROLLBACK');
      return { ok: false, error: 'Question introuvable dans quiz_content.' };
    }

    const nextContent = { ...parsedContent, questions: nextArr };
    const valueExpr = sqlCastExprForType(row.col_type);
    await client.query(
      `UPDATE public.quiz_content SET content = ${valueExpr} WHERE id = $2`,
      [JSON.stringify(nextContent), row.id],
    );
    await client.query('COMMIT');
    return { ok: true };
  } catch (err) {
    await client.query('ROLLBACK').catch(() => undefined);
    console.error('[admin] Delete question error:', err);
    return { ok: false, error: 'Erreur lors de la suppression dans PostgreSQL.' };
  } finally {
    client.release();
  }
}

export async function saveGameHistoryRecord(record: GameHistoryRecord): Promise<void> {
  fallbackHistory.unshift(record);
  if (fallbackHistory.length > 300) {
    fallbackHistory.length = 300;
  }

  const pool = getPool();
  if (!pool) return;

  try {
    await initAdminSchema();
    await pool.query(
      `INSERT INTO public.quiz_admin_history (
        id, room_code, mode, streamer_channel, is_test_game,
        question_count, played_questions_count, categories, difficulties,
        started_at, ended_at, players, total_participants
      ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8::jsonb, $9::jsonb, $10, $11, $12::jsonb, $13)
      ON CONFLICT (id) DO NOTHING`,
      [
        record.id,
        record.roomCode,
        record.mode,
        record.streamerChannel ?? null,
        Boolean(record.isTestGame),
        record.questionCount,
        record.playedQuestionsCount,
        JSON.stringify(record.categories),
        JSON.stringify(record.difficulties),
        record.startedAt,
        record.endedAt,
        JSON.stringify(record.players),
        record.totalParticipants,
      ],
    );
  } catch (err) {
    console.error('[admin] Failed to save game history:', err);
  }
}

export async function listGameHistoryRecords(limit = 150): Promise<GameHistoryRecord[]> {
  const safeLimit = Math.max(1, Math.min(300, Math.trunc(limit)));
  const pool = getPool();
  if (!pool) {
    return fallbackHistory.slice(0, safeLimit);
  }

  try {
    await initAdminSchema();
    const res = await pool.query<{
      id: string;
      room_code: string;
      mode: string;
      streamer_channel: string | null;
      is_test_game: boolean;
      question_count: number;
      played_questions_count: number;
      categories: unknown;
      difficulties: unknown;
      started_at: string;
      ended_at: string;
      players: unknown;
      total_participants: number;
    }>(
      `SELECT id, room_code, mode, streamer_channel, is_test_game,
              question_count, played_questions_count, categories, difficulties,
              started_at, ended_at, players, total_participants
       FROM public.quiz_admin_history
       ORDER BY ended_at DESC
       LIMIT $1`,
      [safeLimit],
    );

    return res.rows.map((r) => ({
      id: r.id,
      roomCode: r.room_code,
      mode: r.mode === 'streamer' ? 'streamer' : 'normal',
      streamerChannel: r.streamer_channel ?? undefined,
      isTestGame: r.is_test_game,
      questionCount: Number(r.question_count),
      playedQuestionsCount: Number(r.played_questions_count),
      categories: Array.isArray(r.categories) ? (r.categories as string[]) : [],
      difficulties: Array.isArray(r.difficulties)
        ? (r.difficulties as QuestionDifficulty[])
        : [...ALL_DIFFICULTIES],
      startedAt: Number(r.started_at),
      endedAt: Number(r.ended_at),
      players: Array.isArray(r.players) ? (r.players as GameHistoryRecord['players']) : [],
      totalParticipants: Number(r.total_participants),
    }));
  } catch (err) {
    console.error('[admin] Failed to load game history:', err);
    return fallbackHistory.slice(0, safeLimit);
  }
}

export async function deleteGameHistoryRecord(id: string): Promise<boolean> {
  const idx = fallbackHistory.findIndex((h) => h.id === id);
  if (idx !== -1) fallbackHistory.splice(idx, 1);

  const pool = getPool();
  if (!pool) return idx !== -1;

  try {
    await initAdminSchema();
    const res = await pool.query(
      `DELETE FROM public.quiz_admin_history WHERE id = $1`,
      [id],
    );
    return (res.rowCount ?? 0) > 0 || idx !== -1;
  } catch (err) {
    console.error('[admin] Failed to delete game history entry:', err);
    return false;
  }
}
