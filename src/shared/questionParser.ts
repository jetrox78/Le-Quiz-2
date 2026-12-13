import { ALL_CATEGORIES, THEME_GROUPS } from './types.ts';
import type { AnswerMode, MediaType, QuizQuestion } from './types.ts';

function normalizeKey(input: string): string {
  return input
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .trim();
}

const CATEGORY_LOOKUP = new Map<string, { theme: string; category: string }>();
for (const group of THEME_GROUPS) {
  for (const cat of group.categories) {
    CATEGORY_LOOKUP.set(normalizeKey(cat), { theme: group.label, category: cat });
  }
}

export function inferCategoryAndTheme(rawCategory?: unknown, rawTheme?: unknown): { theme: string; category: string } {
  if (typeof rawCategory === 'string' && rawCategory.trim()) {
    const found = CATEGORY_LOOKUP.get(normalizeKey(rawCategory));
    if (found) return found;
  }
  const fallbackCategory =
    typeof rawCategory === 'string' && rawCategory.trim() ? rawCategory.trim() : ALL_CATEGORIES[0];
  const fallbackTheme =
    typeof rawTheme === 'string' && rawTheme.trim() ? rawTheme.trim() : 'Autres';
  return { theme: fallbackTheme, category: fallbackCategory };
}

export interface ParsedImportResult {
  questions: QuizQuestion[];
  warnings: string[];
}

export function parseQuestionBankJson(raw: unknown): ParsedImportResult {
  const warnings: string[] = [];
  let list: unknown[] = [];

  if (Array.isArray(raw)) {
    list = raw;
  } else if (raw && typeof raw === 'object' && Array.isArray((raw as { questions?: unknown[] }).questions)) {
    list = (raw as { questions: unknown[] }).questions;
  } else {
    throw new Error('Le fichier JSON doit contenir un tableau de questions ou un objet { "questions": [...] }.');
  }

  const questions: QuizQuestion[] = [];

  list.forEach((item, idx) => {
    if (!item || typeof item !== 'object') {
      warnings.push(`Entrée #${idx + 1} ignorée (objet invalide).`);
      return;
    }

    const obj = item as Record<string, unknown>;
    const prompt = String(obj.prompt ?? obj.question ?? obj.title ?? obj.text ?? '').trim();
    if (!prompt) {
      warnings.push(`Question #${idx + 1} ignorée (intitulé manquant).`);
      return;
    }

    const { theme, category } = inferCategoryAndTheme(
      obj.category ?? obj.categorie,
      obj.theme ?? obj.thematique,
    );

    const rawOptions = Array.isArray(obj.options)
      ? obj.options
      : Array.isArray(obj.choices)
        ? obj.choices
        : Array.isArray(obj.reponses)
          ? obj.reponses
          : undefined;

    const options = rawOptions
      ? rawOptions.map((o) => String(o).trim()).filter(Boolean)
      : undefined;

    let answerMode: AnswerMode = 'qcm';
    const rawMode = String(obj.answerMode ?? obj.type ?? obj.mode ?? '').toLowerCase();
    if (rawMode === 'free' || rawMode === 'libre' || rawMode === 'text' || (!options || options.length < 2)) {
      answerMode = 'free';
    }

    let correctIndex: number | undefined;
    if (answerMode === 'qcm' && options && options.length >= 2) {
      if (typeof obj.correctIndex === 'number' && obj.correctIndex >= 0 && obj.correctIndex < options.length) {
        correctIndex = obj.correctIndex;
      } else if (typeof obj.answerIndex === 'number' && obj.answerIndex >= 0 && obj.answerIndex < options.length) {
        correctIndex = obj.answerIndex;
      } else if (typeof obj.answer === 'string' || typeof obj.correctAnswer === 'string') {
        const target = String(obj.answer ?? obj.correctAnswer).trim();
        const foundIdx = options.findIndex((opt) => normalizeKey(opt) === normalizeKey(target));
        correctIndex = foundIdx >= 0 ? foundIdx : 0;
      } else {
        correctIndex = 0;
      }
    }

    let acceptedAnswers: string[] | undefined;
    if (Array.isArray(obj.acceptedAnswers)) {
      acceptedAnswers = obj.acceptedAnswers.map((a) => String(a).trim()).filter(Boolean);
    } else if (Array.isArray(obj.answers)) {
      acceptedAnswers = obj.answers.map((a) => String(a).trim()).filter(Boolean);
    } else if (typeof obj.correctAnswer === 'string' && obj.correctAnswer.trim()) {
      acceptedAnswers = [obj.correctAnswer.trim()];
    } else if (typeof obj.answer === 'string' && obj.answer.trim()) {
      acceptedAnswers = [obj.answer.trim()];
    }

    if (answerMode === 'free' && (!acceptedAnswers || acceptedAnswers.length === 0)) {
      warnings.push(`Question #${idx + 1} ignorée (réponse attendue manquante).`);
      return;
    }

    const mediaUrl = typeof (obj.mediaUrl ?? obj.media) === 'string'
      ? String(obj.mediaUrl ?? obj.media).trim()
      : undefined;

    let mediaType: MediaType = 'none';
    const rawMediaType = String(obj.mediaType ?? '').toLowerCase();
    if (rawMediaType === 'image' || rawMediaType === 'audio' || rawMediaType === 'video') {
      mediaType = rawMediaType;
    } else if (mediaUrl) {
      if (/\.(mp3|wav|ogg|m4a|flac)(\?.*)?$/i.test(mediaUrl)) mediaType = 'audio';
      else if (/\.(mp4|webm|mov|m4v)(\?.*)?$/i.test(mediaUrl) || /youtube\.com|youtu\.be/i.test(mediaUrl)) mediaType = 'video';
      else mediaType = 'image';
    }

    const correctAnswerDisplay =
      typeof obj.correctAnswerDisplay === 'string' && obj.correctAnswerDisplay.trim()
        ? obj.correctAnswerDisplay.trim()
        : answerMode === 'qcm' && options && correctIndex !== undefined
          ? options[correctIndex]
          : acceptedAnswers?.[0] ?? '';

    questions.push({
      id: typeof obj.id === 'string' && obj.id.trim() ? obj.id.trim() : `json-${Date.now()}-${idx}`,
      theme,
      category,
      prompt,
      answerMode,
      mediaType,
      mediaUrl: mediaUrl || undefined,
      options: answerMode === 'qcm' ? options : undefined,
      correctIndex: answerMode === 'qcm' ? correctIndex : undefined,
      acceptedAnswers: answerMode === 'free' ? acceptedAnswers : undefined,
      correctAnswerDisplay,
      explanation: typeof obj.explanation === 'string' ? obj.explanation.trim() : undefined,
    });
  });

  if (questions.length === 0) {
    throw new Error('Aucune question valide trouvée dans ce fichier JSON.');
  }

  return { questions, warnings };
}
