import type { Worker } from './mapping.js';

/**
 * Pay-gap indicators from Article 9(1) of Directive (EU) 2023/970, plus the Article 10 trigger
 * (a gap of 5% or more in any category of workers that is not justified).
 *
 * Gap convention: (men − women) / men × 100. Positive = women are paid less. All amounts are
 * annual full-time-equivalent, which gives the same ratios as gross hourly pay for equal hours.
 */

export const GAP_THRESHOLD = 5;

export interface AnalysisOptions {
  /** Minimum workers of each sex in a category before its gap is calculated. */
  minCohort: number;
  /** Gap (in percent, absolute) that requires a joint pay assessment. */
  threshold: number;
}

export const DEFAULT_ANALYSIS: AnalysisOptions = { minCohort: 3, threshold: GAP_THRESHOLD };

export interface Stat {
  f: number;
  m: number;
  fMean: number | null;
  mMean: number | null;
  fMedian: number | null;
  mMedian: number | null;
  meanGap: number | null;
  medianGap: number | null;
}

export interface QuartileRow {
  quartile: 1 | 2 | 3 | 4;
  f: number;
  m: number;
  fPct: number;
  mPct: number;
}

export type CategoryStatus = 'ok' | 'review' | 'insufficient';

export interface CategoryRow {
  name: string;
  total: Stat;
  base: Stat;
  /** Gap in variable pay among those who receive it. */
  variable: Stat;
  fVariableShare: number | null;
  mVariableShare: number | null;
  /** The larger of the absolute total-pay gap and base-pay gap. */
  worstGap: number | null;
  status: CategoryStatus;
}

export interface Analysis {
  options: AnalysisOptions;
  headcount: { total: number; f: number; m: number; x: number };
  total: Stat;
  base: Stat;
  variable: Stat;
  /** Share of each sex that receives any variable pay. */
  variableShare: { f: number | null; m: number | null };
  quartiles: QuartileRow[];
  categories: CategoryRow[];
  /** Splits the company-wide mean gap into pay differences inside categories and who sits in which category. */
  decomposition: { unadjusted: number | null; withinCategory: number | null; composition: number | null } | null;
  assessment: { required: boolean; categories: string[]; insufficient: string[] };
}

const round = (n: number, digits = 1): number => {
  const k = 10 ** digits;
  return Math.round(n * k) / k;
};

export function mean(values: number[]): number | null {
  return values.length ? values.reduce((a, b) => a + b, 0) / values.length : null;
}

export function median(values: number[]): number | null {
  if (!values.length) return null;
  const sorted = [...values].sort((a, b) => a - b);
  const mid = sorted.length >> 1;
  return sorted.length % 2 ? sorted[mid]! : (sorted[mid - 1]! + sorted[mid]!) / 2;
}

export function gap(men: number | null, women: number | null): number | null {
  if (men === null || women === null || men === 0) return null;
  return round(((men - women) / men) * 100, 1);
}

function stat(women: number[], men: number[]): Stat {
  const fMean = mean(women);
  const mMean = mean(men);
  const fMedian = median(women);
  const mMedian = median(men);
  return {
    f: women.length,
    m: men.length,
    fMean: fMean === null ? null : round(fMean, 0),
    mMean: mMean === null ? null : round(mMean, 0),
    fMedian: fMedian === null ? null : round(fMedian, 0),
    mMedian: mMedian === null ? null : round(mMedian, 0),
    meanGap: gap(mMean, fMean),
    medianGap: gap(mMedian, fMedian),
  };
}

const totalPay = (w: Worker) => w.base + w.variable;
const percent = (part: number, whole: number): number | null => (whole ? round((part / whole) * 100, 1) : null);

function categoryRow(name: string, workers: Worker[], options: AnalysisOptions): CategoryRow {
  const women = workers.filter((w) => w.sex === 'F');
  const men = workers.filter((w) => w.sex === 'M');
  const row: CategoryRow = {
    name,
    total: stat(women.map(totalPay), men.map(totalPay)),
    base: stat(women.map((w) => w.base), men.map((w) => w.base)),
    variable: stat(women.filter((w) => w.variable > 0).map((w) => w.variable), men.filter((w) => w.variable > 0).map((w) => w.variable)),
    fVariableShare: percent(women.filter((w) => w.variable > 0).length, women.length),
    mVariableShare: percent(men.filter((w) => w.variable > 0).length, men.length),
    worstGap: null,
    status: 'ok',
  };
  if (women.length < options.minCohort || men.length < options.minCohort) {
    row.status = 'insufficient';
    return row;
  }
  const gaps = [row.total.meanGap, row.base.meanGap].filter((g): g is number => g !== null).map(Math.abs);
  row.worstGap = gaps.length ? Math.max(...gaps) : null;
  row.status = row.worstGap !== null && row.worstGap >= options.threshold ? 'review' : 'ok';
  return row;
}

export function analyze(workers: Worker[], partial: Partial<AnalysisOptions> = {}): Analysis {
  const options = { ...DEFAULT_ANALYSIS, ...partial };
  const women = workers.filter((w) => w.sex === 'F');
  const men = workers.filter((w) => w.sex === 'M');
  // File order is kept for ties so that equal pay is never ordered by sex.
  const compared = workers.filter((w) => w.sex !== 'X');

  // Quartiles: all compared workers ordered by total pay, split into four equal-sized bands.
  const ordered = [...compared].sort((a, b) => totalPay(a) - totalPay(b));
  const quartiles: QuartileRow[] = [];
  for (let q = 0; q < 4; q++) {
    const slice = ordered.slice(Math.floor((ordered.length * q) / 4), Math.floor((ordered.length * (q + 1)) / 4));
    const f = slice.filter((w) => w.sex === 'F').length;
    const m = slice.length - f;
    quartiles.push({
      quartile: (q + 1) as 1 | 2 | 3 | 4,
      f,
      m,
      fPct: percent(f, slice.length) ?? 0,
      mPct: percent(m, slice.length) ?? 0,
    });
  }

  const byCategory = new Map<string, { name: string; workers: Worker[] }>();
  for (const w of workers) {
    const key = w.category.toLowerCase();
    const entry = byCategory.get(key) ?? { name: w.category, workers: [] };
    entry.workers.push(w);
    byCategory.set(key, entry);
  }
  const categories = [...byCategory.values()]
    .map((c) => categoryRow(c.name, c.workers, options))
    .sort((a, b) => (b.worstGap ?? -1) - (a.worstGap ?? -1) || a.name.localeCompare(b.name));

  const total = stat(women.map(totalPay), men.map(totalPay));

  // Like-for-like gap: weighted average of the within-category gaps, weights = category headcount.
  let decomposition: Analysis['decomposition'] = null;
  const comparable = [...byCategory.values()]
    .map((c) => ({
      n: c.workers.filter((w) => w.sex !== 'X').length,
      f: mean(c.workers.filter((w) => w.sex === 'F').map(totalPay)),
      m: mean(c.workers.filter((w) => w.sex === 'M').map(totalPay)),
    }))
    .filter((c): c is { n: number; f: number; m: number } => c.f !== null && c.m !== null);
  if (comparable.length && total.meanGap !== null) {
    const num = comparable.reduce((s, c) => s + c.n * (c.m - c.f), 0);
    const den = comparable.reduce((s, c) => s + c.n * c.m, 0);
    const within = den ? round((num / den) * 100, 1) : null;
    decomposition = {
      unadjusted: total.meanGap,
      withinCategory: within,
      composition: within === null ? null : round(total.meanGap - within, 1),
    };
  }

  const flagged = categories.filter((c) => c.status === 'review').map((c) => c.name);
  return {
    options,
    headcount: { total: workers.length, f: women.length, m: men.length, x: workers.length - compared.length },
    total,
    base: stat(women.map((w) => w.base), men.map((w) => w.base)),
    variable: stat(women.filter((w) => w.variable > 0).map((w) => w.variable), men.filter((w) => w.variable > 0).map((w) => w.variable)),
    variableShare: {
      f: percent(women.filter((w) => w.variable > 0).length, women.length),
      m: percent(men.filter((w) => w.variable > 0).length, men.length),
    },
    quartiles,
    categories,
    decomposition,
    assessment: {
      required: flagged.length > 0,
      categories: flagged,
      insufficient: categories.filter((c) => c.status === 'insufficient').map((c) => c.name),
    },
  };
}

/** Plain-language read-out of a gap, used in the report and the Markdown export. */
export function describeGap(g: number | null): string {
  if (g === null) return 'n/a';
  if (g === 0) return 'no gap';
  return g > 0 ? `women paid ${g}% less` : `women paid ${Math.abs(g)}% more`;
}
