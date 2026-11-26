/**
 * Job-ad checker for Article 5 of Directive (EU) 2023/970:
 * pay range or initial pay must be disclosed, pay history must not be asked, and titles/ads must be gender-neutral.
 * Pure heuristics — no AI, so the same ad always gets the same verdict and every finding can be explained.
 */

export type Severity = 'fail' | 'warn' | 'info';

export interface Finding {
  id: string;
  severity: Severity;
  title: string;
  detail: string;
  /** The matched text, when there is one. */
  match?: string;
  fix?: string;
}

export interface AdCheck {
  score: number;
  verdict: 'compliant' | 'needs-work' | 'non-compliant';
  language: 'en' | 'de' | 'fr' | 'nl' | 'es' | 'pl' | 'it' | 'other';
  payRange: { found: boolean; text: string | null; hasRange: boolean };
  findings: Finding[];
}

const CURRENCY = String.raw`(?:€|eur(?:o|os)?|\$|usd|£|gbp|chf|pln|zł|zl|sek|nok|dkk|czk|kč|ron|lei|huf|ft)`;
const NUM = String.raw`\d{1,3}(?:[.,  ' ]\d{3})*(?:[.,]\d+)?\s?[kK]?`;
const SEP = String.raw`\s*(?:-|–|—|to|bis|à|a|tot|do|–|\/)\s*`;
const PAY_PATTERNS: RegExp[] = [
  // €45,000 – €55,000 | EUR 45k-55k | 45.000 - 55.000 €
  new RegExp(String.raw`(?:${CURRENCY}\s?)?(${NUM})${SEP}(?:${CURRENCY}\s?)?(${NUM})\s?(?:${CURRENCY})?`, 'i'),
];
const SINGLE_PAY = new RegExp(String.raw`(?:${CURRENCY}\s?${NUM}|${NUM}\s?${CURRENCY})`, 'i');
const PAY_CONTEXT = /(salary|pay|compensation|remuneration|wage|gehalt|verg[üu]tung|bezahlung|lohn|salaire|r[ée]mun[ée]ration|salaris|loon|salario|wynagrodzenie|stipendio|retribuzione|brutto|gross|per (?:year|hour|month)|p\.a\.|annual|j[äa]hrlich|\/\s?(?:h|hr|hour|year|yr|month|mo))/i;

const PAY_HISTORY: { pattern: RegExp; label: string }[] = [
  { pattern: /(current|present|previous|prior|last|former)\s+(salary|pay|compensation|earnings|remuneration)/i, label: 'asks about current/previous pay' },
  { pattern: /salary\s+history|pay\s+history|compensation\s+history/i, label: 'asks for salary history' },
  { pattern: /what\s+(?:are|were|is)\s+you(?:r)?\s+(?:currently\s+)?(?:earn|making|paid)/i, label: 'asks what the candidate earns' },
  { pattern: /(aktuelle[sn]?|bisherige[sn]?|letzte[sn]?)\s+(gehalt|verg[üu]tung|lohn)/i, label: 'asks about current/previous pay (DE)' },
  { pattern: /(salaire|r[ée]mun[ée]ration)\s+(actuel|pr[ée]c[ée]dent|ant[ée]rieur)/i, label: 'asks about current/previous pay (FR)' },
  { pattern: /(huidig|vorig)\s+(salaris|loon)/i, label: 'asks about current/previous pay (NL)' },
  { pattern: /(salario|sueldo)\s+(actual|anterior)/i, label: 'asks about current/previous pay (ES)' },
  { pattern: /(obecne|poprzednie|dotychczasowe)\s+wynagrodzenie/i, label: 'asks about current/previous pay (PL)' },
  { pattern: /(stipendio|retribuzione)\s+(attuale|precedente)/i, label: 'asks about current/previous pay (IT)' },
];

const GENDERED_TITLES: { pattern: RegExp; suggestion: string }[] = [
  { pattern: /\b(salesman|salesmen)\b/i, suggestion: 'sales representative' },
  { pattern: /\bchairman\b/i, suggestion: 'chair / chairperson' },
  { pattern: /\b(fireman|policeman|postman|mailman)\b/i, suggestion: 'firefighter / police officer / postal worker' },
  { pattern: /\b(waitress|stewardess|hostess|actress)\b/i, suggestion: 'server / flight attendant / host / actor' },
  { pattern: /\b(foreman|craftsman|workman|repairman)\b/i, suggestion: 'supervisor / craftsperson / worker / repairer' },
  { pattern: /\bmanpower\b/i, suggestion: 'workforce / staffing' },
  { pattern: /\bbusinessman\b/i, suggestion: 'businessperson' },
  { pattern: /\bcleaning lady\b/i, suggestion: 'cleaner' },
  { pattern: /\bgirl friday\b|\bgal friday\b/i, suggestion: 'assistant' },
];

/** Gender-coded wording (Gaucher, Friesen & Kay 2011): masculine-coded words measurably reduce applications from women. */
const MASCULINE_CODED = ['ninja', 'rockstar', 'rock star', 'dominant', 'aggressive', 'competitive', 'fearless', 'ruthless', 'killer instinct', 'hustle', 'manpower', 'work hard play hard', 'alpha', 'dominate', 'battle-tested'];

function detectLanguage(text: string): AdCheck['language'] {
  const t = ` ${text.toLowerCase()} `;
  const score = (words: string[]) => words.reduce((n, w) => n + (t.includes(` ${w} `) ? 1 : 0), 0);
  const scores: [AdCheck['language'], number][] = [
    ['en', score(['the', 'and', 'you', 'we', 'with', 'for', 'will', 'our'])],
    ['de', score(['und', 'der', 'die', 'das', 'wir', 'sie', 'mit', 'für', 'ihre', 'deine', 'unser'])],
    ['fr', score(['et', 'le', 'la', 'les', 'nous', 'vous', 'avec', 'pour', 'une', 'des'])],
    ['nl', score(['en', 'de', 'het', 'wij', 'je', 'met', 'voor', 'een', 'onze'])],
    ['es', score(['y', 'el', 'la', 'los', 'nosotros', 'con', 'para', 'una', 'tu'])],
    ['pl', score(['i', 'w', 'na', 'oraz', 'dla', 'nasz', 'się', 'do'])],
    ['it', score(['e', 'il', 'la', 'noi', 'con', 'per', 'una', 'gli', 'della'])],
  ];
  scores.sort((a, b) => b[1] - a[1]);
  return scores[0]![1] >= 2 ? scores[0]![0] : 'other';
}

function toNumber(raw: string): number {
  const k = /k$/i.test(raw.trim());
  const cleaned = raw.replace(/[kK\s  ']/g, '');
  let n: number;
  if (/^\d{1,3}([.,]\d{3})+$/.test(cleaned)) n = Number(cleaned.replace(/[.,]/g, ''));
  else n = Number(cleaned.replace(',', '.'));
  return k ? n * 1000 : n;
}

export function findPay(text: string): AdCheck['payRange'] {
  for (const line of text.split(/\n+/)) {
    if (!PAY_CONTEXT.test(line) && !new RegExp(CURRENCY, 'i').test(line)) continue;
    const m = PAY_PATTERNS[0]!.exec(line);
    if (m) {
      const lo = toNumber(m[1]!);
      const hi = toNumber(m[2]!);
      const hasCurrency = new RegExp(CURRENCY, 'i').test(m[0]) || PAY_CONTEXT.test(line);
      // Reject things like "2-3 years" or phone numbers: both ends must look like pay and be ordered.
      if (hasCurrency && Number.isFinite(lo) && Number.isFinite(hi) && hi > lo && lo >= 6 && (hi >= 100 || /k/i.test(m[0]) || hi / lo <= 3)) {
        return { found: true, text: m[0].trim(), hasRange: true };
      }
    }
    const single = SINGLE_PAY.exec(line);
    if (single && PAY_CONTEXT.test(line)) return { found: true, text: single[0].trim(), hasRange: false };
  }
  return { found: false, text: null, hasRange: false };
}

export function checkJobAd(text: string): AdCheck {
  const findings: Finding[] = [];
  const language = detectLanguage(text);
  const payRange = findPay(text);

  if (!payRange.found) {
    findings.push({
      id: 'pay-missing',
      severity: 'fail',
      title: 'No pay or pay range found',
      detail: 'Article 5(1) requires the initial pay or its range to be given to applicants before the interview — most employers put it in the ad.',
      fix: 'Add a line such as "Salary: €52,000–€62,000 gross per year, depending on experience."',
    });
  } else if (!payRange.hasRange) {
    findings.push({
      id: 'pay-single',
      severity: 'warn',
      title: 'Only a single pay figure found',
      detail: 'The directive speaks of the initial pay "or its range". A single number is acceptable only if it really is the fixed starting pay; otherwise give a range based on objective criteria.',
      match: payRange.text ?? undefined,
      fix: 'State the range (min–max) and what moves a hire within it.',
    });
  }

  for (const { pattern, label } of PAY_HISTORY) {
    const m = pattern.exec(text);
    if (m) {
      findings.push({
        id: 'pay-history',
        severity: 'fail',
        title: 'Pay-history question',
        detail: `Article 5(2) bans asking applicants about their pay history — this text ${label}.`,
        match: m[0],
        fix: 'Delete the question. Asking for salary *expectations* is fine; asking what they earn now or earned before is not.',
      });
      break;
    }
  }

  for (const { pattern, suggestion } of GENDERED_TITLES) {
    const m = pattern.exec(text);
    if (m) {
      findings.push({
        id: 'gendered-title',
        severity: 'fail',
        title: 'Gendered job title or term',
        detail: 'Job ads and titles must be gender-neutral (Art. 5(1)).',
        match: m[0],
        fix: `Use "${suggestion}".`,
      });
    }
  }

  const firstLines = text.split('\n').slice(0, 4).join(' ');
  if (language === 'de' && !/\((?:m\s?\/\s?w\s?\/\s?d|w\s?\/\s?m\s?\/\s?d|d\s?\/\s?m\s?\/\s?w|m\s?\/\s?w\s?\/\s?x|gn|all genders)\)|\*in\b|:in\b|_in\b|\*innen|:innen/i.test(firstLines)) {
    findings.push({
      id: 'de-gender-marker',
      severity: 'warn',
      title: 'German job title without gender marker',
      detail: 'German ads are expected to signal all genders in the title.',
      fix: 'Add "(m/w/d)" to the job title.',
    });
  }
  if (language === 'fr' && !/\(?\b(h\s?\/\s?f|f\s?\/\s?h|f\s?\/\s?h\s?\/\s?x)\b\)?/i.test(firstLines)) {
    findings.push({ id: 'fr-gender-marker', severity: 'warn', title: 'French job title without H/F', detail: 'French ads normally carry "H/F" in the title.', fix: 'Add "(H/F)" to the title.' });
  }
  if (language === 'nl' && !/\(?\bm\s?\/\s?v(\s?\/\s?x)?\b\)?/i.test(firstLines)) {
    findings.push({ id: 'nl-gender-marker', severity: 'info', title: 'Dutch job title without m/v', detail: 'Dutch ads often carry "(m/v/x)" in the title.', fix: 'Add "(m/v/x)".' });
  }

  if (language === 'en' && /\b(he|his|him)\b/i.test(text) && !/\b(she|her)\b/i.test(text)) {
    findings.push({
      id: 'pronoun',
      severity: 'warn',
      title: 'Masculine pronoun for the candidate',
      detail: 'Referring to the successful candidate as "he" signals a male default.',
      fix: 'Use "you" or "they".',
    });
  }

  const lower = text.toLowerCase();
  const coded = MASCULINE_CODED.filter((w) => lower.includes(w));
  if (coded.length) {
    findings.push({
      id: 'coded-words',
      severity: 'info',
      title: 'Masculine-coded wording',
      detail: 'Research on gendered wording links words like these to fewer applications from women. Not a legal requirement, but it undermines a gender-neutral recruitment process.',
      match: coded.slice(0, 5).join(', '),
      fix: 'Swap for neutral terms: "ambitious", "collaborative", "results-driven".',
    });
  }

  if (!/(criteria|experience|qualification|skills|requirements|erfahrung|qualifikation|anforderungen|exp[ée]rience|profil|ervaring|requisitos|wymagania|requisiti)/i.test(text)) {
    findings.push({
      id: 'criteria',
      severity: 'info',
      title: 'No visible selection criteria',
      detail: 'Pay ranges must rest on objective, gender-neutral criteria — skills, responsibility, effort, working conditions. Listing them in the ad documents the basis.',
    });
  }

  let score = 100;
  for (const f of findings) score -= f.severity === 'fail' ? (f.id === 'pay-missing' ? 45 : 25) : f.severity === 'warn' ? 10 : 4;
  score = Math.max(0, score);
  const hasFail = findings.some((f) => f.severity === 'fail');
  return {
    score,
    verdict: hasFail ? 'non-compliant' : findings.some((f) => f.severity === 'warn') ? 'needs-work' : 'compliant',
    language,
    payRange,
    findings,
  };
}
