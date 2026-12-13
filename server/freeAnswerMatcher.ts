import type { FreeTextTolerance, QuizQuestion } from '../src/shared/types.ts';

const GLUED_IGNORED_WORDS = new Set([
  'le', 'la', 'les', 'l', 'un', 'une', 'des', 'du', 'de', 'd', 'au', 'aux', 'et',
  'the', 'a', 'an', 'of', 'and', 'in', 'to',
]);

const CONVERSATIONAL_FILLERS = new Set([
  ...GLUED_IGNORED_WORDS,
  'ou', 'en', 'sur', 'sous', 'dans', 'par', 'pour', 'avec', 'sans',
  'qui', 'que', 'quoi', 'est', 'sont', 'cest', 'c', 'je', 'tu', 'il', 'elle',
  'on', 'nous', 'vous', 'ils', 'elles', 'mon', 'ma', 'mes', 'son', 'sa', 'ses',
  'ce', 'cet', 'cette', 'ces', 'pense', 'crois', 'dirais', 'reponse', 'voila',
  'peut', 'etre', 'sais', 'pas', 'oui', 'non',
  'by', 'for', 'with', 'from', 'or', 'is', 'are', 'my', 'it', 'its', 'this', 'that',
]);

const DESCRIPTOR_WORDS = new Set([
  'film', 'films', 'serie', 'series', 'livre', 'livres', 'roman', 'romans',
  'chanson', 'chansons', 'musique', 'album', 'groupe', 'club', 'team', 'equipe',
  'jeu', 'jeux', 'game', 'games', 'ville', 'pays', 'ile', 'iles',
  'roi', 'reine', 'prince', 'princesse', 'empereur', 'duc', 'pape',
  'president', 'ministre', 'docteur', 'professeur', 'capitaine', 'general', 'colonel',
  'saint', 'sainte', 'monsieur', 'madame', 'mister', 'sir', 'lord', 'master',
]);

const BANAL_WORDS = new Set([
  ...DESCRIPTOR_WORDS,
  'guerre', 'bataille', 'revolution', 'loi', 'lois', 'effet', 'effets',
  'theorie', 'principe', 'regle', 'systeme', 'syndrome', 'paradoxe',
  'code', 'plan', 'pacte', 'traite', 'coupe', 'championnat', 'ligue',
  'super', 'ultra', 'mega', 'grand', 'grande', 'grands', 'grandes',
  'petit', 'petite', 'petits', 'petites', 'nouveau', 'nouvelle', 'nouvel',
  'new', 'old', 'world', 'monde', 'mer', 'mont', 'montagne', 'lac', 'fleuve', 'riviere',
  'rue', 'place', 'tour', 'chateau', 'palais', 'musee',
  'fc', 'ac', 'sc', 'as', 'us', 'olympique', 'real', 'united', 'city',
  'star', 'stars', 'war', 'wars', 'man', 'men', 'woman', 'women', 'boy', 'girl',
  'king', 'queen', 'dr', 'mr', 'mrs', 'ms',
  'john', 'jean', 'pierre', 'paul', 'jacques', 'michel', 'louis', 'henri', 'charles',
  'george', 'georges', 'david', 'michael', 'james', 'robert', 'william', 'richard',
  'thomas', 'mark', 'marc', 'alex', 'alexandre', 'marie', 'anne', 'sophie', 'claire',
  'elizabeth', 'victor', 'albert', 'arthur', 'francois', 'nicolas', 'julien', 'lucas',
  'max', 'sam', 'tom', 'jack', 'joe', 'ben', 'bob', 'lee', 'kim',
  'black', 'white', 'red', 'blue', 'green', 'gold', 'silver',
  'noir', 'noire', 'blanc', 'blanche', 'rouge', 'bleu', 'bleue', 'vert', 'verte', 'jaune', 'argent',
  'soleil', 'lune', 'terre', 'feu', 'eau', 'air', 'vie', 'mort', 'amour', 'coeur',
  'temps', 'nuit', 'jour', 'an', 'ans', 'annee', 'siecle',
  'premier', 'premiere', 'deuxieme', 'troisieme', 'part', 'partie', 'volume', 'tome', 'saison', 'episode',
  'legend', 'legende', 'histoire', 'history', 'mystere', 'secret', 'secrets',
  'origine', 'origines', 'chronique', 'chroniques', 'aventure', 'aventures', 'odyssee', 'quete',
  'island', 'empire', 'royaume', 'kingdom', 'republic', 'republique', 'federation', 'union',
  'states', 'etats', 'nord', 'sud', 'est', 'ouest', 'north', 'south', 'east', 'west',
  'central', 'centrale',
]);

/**
 * 1. NETTOYAGE :
 * Minuscules, œ -> oe, æ -> ae, sans accents, tirets -> espaces,
 * apostrophes et ponctuation supprimées, espaces en trop retirés.
 */
export function cleanAnswerText(input: string): string {
  return input
    .toLowerCase()
    .replace(/œ/g, 'oe')
    .replace(/æ/g, 'ae')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[-–—−]/g, ' ')
    .replace(/['’‘`´]/g, '')
    .replace(/[^a-z0-9\s]/g, '')
    .replace(/\s+/g, ' ')
    .trim();
}

/**
 * Optimal String Alignment (Damerau-Levenshtein) distance:
 * insertion, deletion, substitution, or adjacent transposition = 1 edit.
 */
export function damerauLevenshtein(a: string, b: string): number {
  const m = a.length;
  const n = b.length;
  if (m === 0) return n;
  if (n === 0) return m;

  const dp: number[][] = Array.from({ length: m + 1 }, () => new Array<number>(n + 1).fill(0));
  for (let i = 0; i <= m; i++) dp[i][0] = i;
  for (let j = 0; j <= n; j++) dp[0][j] = j;

  for (let i = 1; i <= m; i++) {
    for (let j = 1; j <= n; j++) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      let val = Math.min(
        dp[i - 1][j] + 1,
        dp[i][j - 1] + 1,
        dp[i - 1][j - 1] + cost,
      );
      if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) {
        val = Math.min(val, dp[i - 2][j - 2] + 1);
      }
      dp[i][j] = val;
    }
  }
  return dp[m][n];
}

function maxAllowedTypos(expectedLength: number, typoDisabled?: boolean): number {
  if (typoDisabled) return 0;
  if (expectedLength <= 3) return 0;
  if (expectedLength <= 6) return 1;
  return 2;
}

function glueWords(cleaned: string): string {
  return cleaned
    .split(' ')
    .filter((w) => w.length > 0 && !GLUED_IGNORED_WORDS.has(w))
    .join('');
}

function extractNumbers(cleaned: string): string[] {
  return cleaned.match(/\d+/g) ?? [];
}

function numbersMatchExactly(cleanUser: string, cleanExpected: string): boolean {
  const userNums = extractNumbers(cleanUser);
  const expectedNums = extractNumbers(cleanExpected);
  if (userNums.length === 0 && expectedNums.length === 0) return true;
  if (userNums.length !== expectedNums.length) return false;
  return userNums.every((n, i) => n === expectedNums[i]);
}

function isDigitsOnly(cleaned: string): boolean {
  return /^\d+$/.test(cleaned);
}

/**
 * Builds the set of words that appear across the accepted answers of at least 2 distinct questions
 * (grouped by canonical primary answer so duplicate prompts for the same entity don't penalize it).
 */
export function buildAmbiguousAnswerWords(questions: QuizQuestion[]): Set<string> {
  const wordToEntities = new Map<string, Set<string>>();

  for (const q of questions) {
    if (q.answerMode !== 'free') continue;
    const answers = [...(q.acceptedAnswers ?? [])];
    if (q.correctAnswerDisplay) answers.push(q.correctAnswerDisplay);
    if (answers.length === 0) continue;

    const entityKey = cleanAnswerText(q.correctAnswerDisplay || answers[0] || q.id) || q.id;
    for (const ans of answers) {
      const cleaned = cleanAnswerText(ans);
      if (!cleaned) continue;
      for (const word of cleaned.split(' ')) {
        if (word.length < 3 || /^\d+$/.test(word)) continue;
        let entities = wordToEntities.get(word);
        if (!entities) {
          entities = new Set<string>();
          wordToEntities.set(word, entities);
        }
        entities.add(entityKey);
      }
    }
  }

  const ambiguous = new Set<string>();
  for (const [word, entities] of wordToEntities.entries()) {
    if (entities.size >= 2) {
      ambiguous.add(word);
    }
  }
  return ambiguous;
}

function isImportantExpectedWord(word: string, ambiguousWords?: Set<string>): boolean {
  if (word.length < 3) return false;
  if (/^\d+$/.test(word)) return false;
  if (CONVERSATIONAL_FILLERS.has(word)) return false;
  if (BANAL_WORDS.has(word)) return false;
  if (ambiguousWords?.has(word)) return false;
  return true;
}

function matchesSingleCandidate(
  cleanUser: string,
  expectedRaw: string,
  tolerance: FreeTextTolerance,
  ambiguousWords?: Set<string>,
  typoDisabled?: boolean,
): boolean {
  const cleanExpected = cleanAnswerText(expectedRaw);
  if (!cleanExpected) return false;

  // 2. EXACT (tous les modes)
  if (cleanUser === cleanExpected) return true;

  // Strict mode stops after exact cleaned comparison
  if (tolerance === 'strict') return false;

  // Numbers guard: digits-only answers must be exact, and all numbers in an answer must match exactly
  if (isDigitsOnly(cleanExpected) || isDigitsOnly(cleanUser)) return false;
  if (!numbersMatchExactly(cleanUser, cleanExpected)) return false;

  // 3. MOTS COLLÉS (Normal et Permissif)
  const gluedUser = glueWords(cleanUser);
  const gluedExpected = glueWords(cleanExpected);
  if (gluedUser.length > 0 && gluedExpected.length > 0) {
    if (gluedUser === gluedExpected) return true;
  }

  // 4. FAUTES DE FRAPPE (Normal et Permissif) — skipped if typoDisabled on question
  if (!typoDisabled) {
    const allowedFull = maxAllowedTypos(cleanExpected.length, typoDisabled);
    if (allowedFull > 0 && damerauLevenshtein(cleanUser, cleanExpected) <= allowedFull) {
      return true;
    }

    if (gluedUser.length > 0 && gluedExpected.length > 0) {
      const allowedGlued = Math.min(
        allowedFull,
        maxAllowedTypos(gluedExpected.length, typoDisabled),
      );
      if (allowedGlued > 0 && damerauLevenshtein(gluedUser, gluedExpected) <= allowedGlued) {
        return true;
      }
    }
  }

  // 5. UN SEUL MOT (Permissif only, skipped when typo tolerance is disabled on the question)
  if (typoDisabled || tolerance !== 'permissive') return false;

  const userWords = cleanUser.split(' ').filter(Boolean);
  const expectedWords = cleanExpected.split(' ').filter(Boolean);
  if (userWords.length <= 1 && expectedWords.length <= 1) {
    return false;
  }

  const expectedImportantWords = expectedWords.filter((w) =>
    isImportantExpectedWord(w, ambiguousWords),
  );
  if (expectedImportantWords.length === 0) return false;

  // Significant user words (excluding articles, fillers, generic descriptors, <=2 char initials, and numbers)
  const userSignificantWords = userWords.filter(
    (w) =>
      w.length >= 3 &&
      !/^\d+$/.test(w) &&
      !CONVERSATIONAL_FILLERS.has(w) &&
      !DESCRIPTOR_WORDS.has(w),
  );
  if (userSignificantWords.length === 0) return false;

  let matchedImportantCount = 0;
  let matchedAnyExpectedCount = 0;
  const unrelatedWords: string[] = [];

  for (const uw of userSignificantWords) {
    const matchesImportant = expectedImportantWords.some(
      (ew) => damerauLevenshtein(uw, ew) <= maxAllowedTypos(ew.length, typoDisabled),
    );
    const matchesAnyExpected =
      matchesImportant ||
      expectedWords.some(
        (ew) =>
          ew.length >= 3 &&
          damerauLevenshtein(uw, ew) <= maxAllowedTypos(ew.length, typoDisabled),
      );

    if (matchesImportant) matchedImportantCount += 1;
    if (matchesAnyExpected) {
      matchedAnyExpectedCount += 1;
    } else {
      unrelatedWords.push(uw);
    }
  }

  if (matchedImportantCount < 1) return false;

  // Guard against adding multiple unrelated names/words (e.g. "Picasso Monet Vinci", "France Espagne Italie")
  if (unrelatedWords.length >= 2) return false;

  // Also reject 1 unrelated non-descriptor word when:
  // - user tried to hedge with 2 answers for a 1-word answer (e.g. "France Espagne" for "France")
  // - OR user wrote a conflicting word while leaving expected words unmatched (e.g. "Frank Einstein" for "Albert Einstein")
  if (unrelatedWords.length === 1) {
    const expectedNonFillerCount = expectedWords.filter(
      (w) => w.length >= 3 && !CONVERSATIONAL_FILLERS.has(w),
    ).length;
    if (expectedWords.length <= 1 || matchedAnyExpectedCount < expectedNonFillerCount) {
      return false;
    }
  }

  return true;
}

export interface FreeAnswerMatchOptions {
  tolerance?: FreeTextTolerance;
  ambiguousWords?: Set<string>;
  disableTypoTolerance?: boolean;
}

export function isFreeAnswerMatch(
  userInput: string,
  accepted: string[],
  options: FreeAnswerMatchOptions | FreeTextTolerance = 'permissive',
): boolean {
  const opts: FreeAnswerMatchOptions =
    typeof options === 'string' ? { tolerance: options } : options;
  const tolerance = opts.tolerance ?? 'permissive';
  const cleanUser = cleanAnswerText(userInput);
  if (!cleanUser) return false;

  for (const candidate of accepted) {
    if (
      matchesSingleCandidate(
        cleanUser,
        candidate,
        tolerance,
        opts.ambiguousWords,
        opts.disableTypoTolerance,
      )
    ) {
      return true;
    }
  }
  return false;
}
