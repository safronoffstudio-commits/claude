import { now, randomId, type Db, type ReportRow } from './db.js';
import { describeGap, type Analysis } from './analysis.js';
import { reportingSchedule } from './deadlines.js';

export interface ReportMeta {
  warnings: string[];
  fteInterpretation: string;
  skippedRows: number;
  payBasis: string;
}

export interface NewReport {
  title: string;
  client: string;
  organisation: string;
  currency: string;
  referenceYear: number;
  analysis: Analysis;
  meta: ReportMeta;
}

export function createReport(db: Db, userId: number, input: NewReport): ReportRow {
  return db
    .prepare(
      `INSERT INTO reports (id, user_id, title, client, organisation, currency, reference_year, result_json, meta_json, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?) RETURNING *`,
    )
    .get(randomId(), userId, input.title, input.client, input.organisation, input.currency, input.referenceYear, JSON.stringify(input.analysis), JSON.stringify(input.meta), now()) as unknown as ReportRow;
}

export function listReports(db: Db, userId: number): ReportRow[] {
  return db.prepare('SELECT * FROM reports WHERE user_id = ? ORDER BY created_at DESC').all(userId) as unknown as ReportRow[];
}

export function countReports(db: Db, userId: number): number {
  return (db.prepare('SELECT COUNT(*) AS n FROM reports WHERE user_id = ?').get(userId) as { n: number }).n;
}

export function getUserReport(db: Db, userId: number, id: string): ReportRow | undefined {
  return db.prepare('SELECT * FROM reports WHERE id = ? AND user_id = ?').get(id, userId) as ReportRow | undefined;
}

export function getSharedReport(db: Db, shareId: string): ReportRow | undefined {
  return db.prepare('SELECT * FROM reports WHERE share_id = ?').get(shareId) as ReportRow | undefined;
}

export function deleteReport(db: Db, userId: number, id: string): void {
  db.prepare('DELETE FROM reports WHERE id = ? AND user_id = ?').run(id, userId);
}

export function setSharing(db: Db, userId: number, id: string, enabled: boolean): void {
  db.prepare('UPDATE reports SET share_id = ? WHERE id = ? AND user_id = ?').run(enabled ? randomId(12) : null, id, userId);
}

export const parseAnalysis = (row: ReportRow): Analysis => JSON.parse(row.result_json) as Analysis;
export const parseMeta = (row: ReportRow): ReportMeta => JSON.parse(row.meta_json) as ReportMeta;

const pct = (n: number | null) => (n === null ? 'n/a' : `${n}%`);
const money = (n: number | null, currency: string) => (n === null ? 'n/a' : `${currency} ${Math.round(n).toLocaleString('en-US')}`);

export function reportToMarkdown(row: ReportRow): string {
  const a = parseAnalysis(row);
  const meta = parseMeta(row);
  const cur = row.currency;
  const schedule = reportingSchedule(a.headcount.total);
  const out: string[] = [
    `# Gender pay gap report — ${row.organisation || row.title}`,
    '',
    `Reference year: ${row.reference_year} · Prepared with PayLens · Basis: Article 9 of Directive (EU) 2023/970`,
    '',
    `Workers analysed: ${a.headcount.total} (women ${a.headcount.f}, men ${a.headcount.m}${a.headcount.x ? `, other/undisclosed ${a.headcount.x} — excluded from gaps` : ''})`,
    `Pay: annual gross, full-time equivalent, ${cur}. Gap = (men − women) / men; positive means women are paid less.`,
    '',
    '## 1. Headline indicators',
    '',
    '| Indicator | Women | Men | Gap |',
    '|---|---:|---:|---:|',
    `| Mean total pay | ${money(a.total.fMean, cur)} | ${money(a.total.mMean, cur)} | ${pct(a.total.meanGap)} |`,
    `| Median total pay | ${money(a.total.fMedian, cur)} | ${money(a.total.mMedian, cur)} | ${pct(a.total.medianGap)} |`,
    `| Mean base pay | ${money(a.base.fMean, cur)} | ${money(a.base.mMean, cur)} | ${pct(a.base.meanGap)} |`,
    `| Mean variable pay (recipients) | ${money(a.variable.fMean, cur)} | ${money(a.variable.mMean, cur)} | ${pct(a.variable.meanGap)} |`,
    `| Median variable pay (recipients) | ${money(a.variable.fMedian, cur)} | ${money(a.variable.mMedian, cur)} | ${pct(a.variable.medianGap)} |`,
    `| Share receiving variable pay | ${pct(a.variableShare.f)} | ${pct(a.variableShare.m)} | |`,
    '',
    '## 2. Pay quartiles',
    '',
    '| Quartile | Women | Men |',
    '|---|---:|---:|',
    ...a.quartiles.map((q) => `| ${q.quartile === 1 ? '1 (lowest)' : q.quartile === 4 ? '4 (highest)' : q.quartile} | ${q.fPct}% (${q.f}) | ${q.mPct}% (${q.m}) |`),
    '',
    '## 3. Gap by category of workers',
    '',
    '| Category | Women | Men | Mean gap (total pay) | Mean gap (base pay) | Status |',
    '|---|---:|---:|---:|---:|---|',
    ...a.categories.map((c) => `| ${c.name} | ${c.total.f} | ${c.total.m} | ${pct(c.total.meanGap)} | ${pct(c.base.meanGap)} | ${c.status === 'review' ? `≥ ${a.options.threshold}% — joint pay assessment` : c.status === 'insufficient' ? 'too few workers' : 'ok'} |`),
    '',
  ];
  if (a.decomposition?.withinCategory !== null && a.decomposition) {
    out.push(
      '## 4. Where the gap comes from',
      '',
      `- Company-wide mean gap: ${pct(a.decomposition.unadjusted)}`,
      `- Like-for-like gap (same category): ${pct(a.decomposition.withinCategory)}`,
      `- Structure effect (women and men sit in different categories): ${pct(a.decomposition.composition)}`,
      '',
    );
  }
  out.push('## 5. Joint pay assessment (Article 10)', '');
  if (a.assessment.required) {
    out.push(
      `A gap of ${a.options.threshold}% or more appears in: **${a.assessment.categories.join(', ')}**.`,
      'Unless the employer can justify the difference with objective, gender-neutral criteria — or fixes it within six months — a joint pay assessment with employee representatives is required.',
    );
  } else {
    out.push(`No category reaches a gap of ${a.options.threshold}%.`);
  }
  if (a.assessment.insufficient.length) out.push('', `Categories with fewer than ${a.options.minCohort} women or men (not assessed): ${a.assessment.insufficient.join(', ')}.`);
  if (schedule.applies) out.push('', `Reporting schedule for ${a.headcount.total} workers: first report ${schedule.firstReport}, then ${schedule.frequency}.`);
  if (meta.warnings.length) out.push('', '## Data notes', '', ...meta.warnings.map((w) => `- ${w}`));
  out.push('', '---', `${describeGap(a.total.meanGap)} on average overall. Check national transposition for deadlines, thresholds and format before filing.`, '');
  return out.join('\n');
}

const csvCell = (v: string | number | null): string => {
  const s = v === null ? '' : String(v);
  return /[",\n;]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
};

export function categoriesToCsv(row: ReportRow): string {
  const a = parseAnalysis(row);
  const head = ['category', 'women', 'men', 'women_mean_total', 'men_mean_total', 'mean_gap_total_pct', 'median_gap_total_pct', 'mean_gap_base_pct', 'mean_gap_variable_pct', 'women_variable_share_pct', 'men_variable_share_pct', 'status'];
  const lines = a.categories.map((c) =>
    [c.name, c.total.f, c.total.m, c.total.fMean, c.total.mMean, c.total.meanGap, c.total.medianGap, c.base.meanGap, c.variable.meanGap, c.fVariableShare, c.mVariableShare, c.status].map(csvCell).join(','),
  );
  return [head.join(','), ...lines].join('\n') + '\n';
}
