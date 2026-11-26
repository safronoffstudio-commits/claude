import { parseNumber, type ParsedCsv } from './csv.js';

export type Field = 'gender' | 'base' | 'variable' | 'fte' | 'category' | 'id';
export const FIELDS: Field[] = ['gender', 'base', 'variable', 'fte', 'category', 'id'];

export type Mapping = Partial<Record<Field, number>>;

/** Header aliases in the languages the directive's biggest markets use. Compared after normalize(). */
const ALIASES: Record<Field, string[]> = {
  gender: ['gender', 'sex', 'geschlecht', 'sexe', 'genre', 'geslacht', 'plec', 'płeć', 'sesso', 'genero', 'género', 'пол', 'gender_mf'],
  base: [
    'basepay', 'basesalary', 'base', 'basicpay', 'basicsalary', 'annualsalary', 'grosssalary', 'salary', 'pay', 'wage', 'gehalt',
    'bruttogehalt', 'grundgehalt', 'jahresgehalt', 'salaire', 'salairebrut', 'wynagrodzenie', 'salario', 'stipendio', 'salaris',
    'loon', 'зарплата', 'оклад', 'grundlohn', 'monthlysalary', 'hourlyrate', 'hourlywage', 'stundenlohn',
  ],
  variable: [
    'variablepay', 'variable', 'bonus', 'bonuses', 'variablecomp', 'variablecompensation', 'complementarypay', 'commission',
    'allowances', 'supplements', 'extras', 'praemie', 'prämie', 'bonuszahlung', 'variabel', 'prime', 'premia', 'premie', 'премия', 'sonderzahlung',
  ],
  fte: [
    'fte', 'ftepercent', 'fteratio', 'workload', 'employmentpercentage', 'weeklyhours', 'hoursperweek', 'workinghours', 'hours',
    'beschaeftigungsgrad', 'beschäftigungsgrad', 'arbeitszeit', 'wochenstunden', 'tempsdetravail', 'etat', 'etp', 'wymiarczasupracy',
    'etatu', 'ставка', 'занятость', 'jornada', 'urenperweek',
  ],
  category: [
    'jobcategory', 'category', 'jobgrade', 'grade', 'level', 'band', 'paygrade', 'payband', 'jobfamily', 'jobtitle', 'role', 'position',
    'title', 'function', 'jobfunction', 'entgeltgruppe', 'tarifgruppe', 'kategoria', 'stanowisko', 'должность', 'грейд', 'категория',
    'funktion', 'stelle', 'poste', 'puesto', 'functie',
  ],
  id: ['id', 'employeeid', 'empid', 'staffid', 'personalnummer', 'personnelnumber', 'matricule', 'numer', 'nummer', 'employee', 'workerid'],
};

export function normalizeHeader(header: string): string {
  return header
    .toLowerCase()
    .normalize('NFKD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/[^\p{L}\p{N}]+/gu, '');
}

/** Maps CSV columns to PayLens fields, first by exact alias, then by substring. */
export function autoMap(headers: string[]): Mapping {
  const normalized = headers.map(normalizeHeader);
  const mapping: Mapping = {};
  const used = new Set<number>();
  const claim = (field: Field, index: number) => {
    mapping[field] = index;
    used.add(index);
  };

  for (const field of FIELDS) {
    const aliases = ALIASES[field].map(normalizeHeader);
    for (const alias of aliases) {
      const index = normalized.findIndex((h, i) => h === alias && !used.has(i));
      if (index >= 0) {
        claim(field, index);
        break;
      }
    }
  }
  for (const field of FIELDS) {
    if (mapping[field] !== undefined) continue;
    const aliases = ALIASES[field].map(normalizeHeader).filter((a) => a.length >= 4);
    const index = normalized.findIndex((h, i) => !used.has(i) && aliases.some((a) => h.includes(a)));
    if (index >= 0) claim(field, index);
  }
  return mapping;
}

export type Sex = 'F' | 'M' | 'X';

const FEMALE = new Set(['f', 'female', 'woman', 'women', 'w', 'weiblich', 'frau', 'femme', 'femminile', 'donna', 'kobieta', 'mujer', 'femenino', 'vrouw', 'vrouwelijk', 'ж', 'жен', 'женский', 'женщина']);
const MALE = new Set(['m', 'male', 'man', 'men', 'mann', 'maennlich', 'männlich', 'homme', 'maschio', 'uomo', 'mezczyzna', 'mężczyzna', 'hombre', 'masculino', 'mannelijk', 'м', 'муж', 'мужской', 'мужчина']);

export function parseSex(raw: string): Sex {
  const v = raw.trim().toLowerCase();
  if (FEMALE.has(v)) return 'F';
  if (MALE.has(v)) return 'M';
  return 'X';
}

export type PayBasis = 'annual' | 'monthly' | 'hourly';
export type FteMode = 'auto' | 'fraction' | 'percent' | 'hours' | 'none';

export interface ImportOptions {
  payBasis: PayBasis;
  fteMode: FteMode;
  /** Pay columns hold what was actually paid (part-timers earn less) and get scaled up to full time. */
  payIsActual: boolean;
  fullTimeHours: number;
  /** Variable pay is annual; set when the file lists it per month. */
  variableMonthly: boolean;
}

export const DEFAULT_IMPORT: ImportOptions = {
  payBasis: 'annual',
  fteMode: 'auto',
  payIsActual: true,
  fullTimeHours: 40,
  variableMonthly: false,
};

export interface Worker {
  id: string;
  sex: Sex;
  category: string;
  /** Annual full-time-equivalent base pay. */
  base: number;
  /** Annual full-time-equivalent variable pay. */
  variable: number;
  fte: number;
}

export interface ImportResult {
  workers: Worker[];
  skipped: { row: number; reason: string }[];
  warnings: string[];
  fteInterpretation: string;
}

const HOURS_PER_YEAR = 2080;
export const UNASSIGNED = 'Unassigned';

function resolveFte(csv: ParsedCsv, index: number | undefined, options: ImportOptions): { divisor: (raw: string) => number; note: string } {
  if (index === undefined || options.fteMode === 'none') return { divisor: () => 1, note: 'no working-time column (everyone treated as full time)' };
  const values = csv.rows.map((r) => parseNumber(r[index] ?? '')).filter((n) => Number.isFinite(n) && n > 0);
  const max = values.length ? Math.max(...values) : 1;
  let mode = options.fteMode;
  if (mode === 'auto') {
    const header = normalizeHeader(csv.headers[index] ?? '');
    if (max <= 1.0001) mode = 'fraction';
    else if (/hour|stund|heure|urenper|godzin|час|week/.test(header) && max <= 60) mode = 'hours';
    else mode = 'percent';
  }
  const note = mode === 'fraction' ? 'FTE as fraction (1.0 = full time)' : mode === 'percent' ? 'FTE as percentage (100 = full time)' : `weekly hours (${options.fullTimeHours} h = full time)`;
  return {
    note,
    divisor: (raw) => {
      const n = parseNumber(raw);
      if (!Number.isFinite(n) || n <= 0) return Number.NaN;
      return mode === 'fraction' ? n : mode === 'percent' ? n / 100 : n / options.fullTimeHours;
    },
  };
}

export function importWorkers(csv: ParsedCsv, mapping: Mapping, options: ImportOptions = DEFAULT_IMPORT): ImportResult {
  const { gender, base, variable, fte, category, id } = mapping;
  if (gender === undefined) throw new MappingError('Could not find a gender/sex column. Rename it or pick it manually.');
  if (base === undefined) throw new MappingError('Could not find a pay column (salary / base pay). Rename it or pick it manually.');

  const fteInfo = resolveFte(csv, fte, options);
  const workers: Worker[] = [];
  const skipped: { row: number; reason: string }[] = [];
  const warnings: string[] = [];
  let partTime = 0;

  csv.rows.forEach((cells, i) => {
    const rowNo = i + 2;
    const rawPay = parseNumber(cells[base] ?? '');
    if (!Number.isFinite(rawPay) || rawPay <= 0) return void skipped.push({ row: rowNo, reason: 'pay is missing or not a positive number' });
    const ratio = fte === undefined ? 1 : fteInfo.divisor(cells[fte] ?? '');
    if (!Number.isFinite(ratio) || ratio <= 0 || ratio > 1.5) return void skipped.push({ row: rowNo, reason: 'working time is missing or out of range' });
    if (ratio < 1) partTime++;

    const rawVar = variable === undefined ? 0 : parseNumber(cells[variable] ?? '');
    const varAnnual = (Number.isFinite(rawVar) && rawVar > 0 ? rawVar : 0) * (options.variableMonthly ? 12 : 1);
    const baseAnnual = options.payBasis === 'hourly' ? rawPay * HOURS_PER_YEAR : options.payBasis === 'monthly' ? rawPay * 12 : rawPay;
    // Hourly rates are already per hour worked, so only annual/monthly amounts are scaled by FTE.
    const scaleBase = options.payIsActual && options.payBasis !== 'hourly' ? 1 / ratio : 1;
    const scaleVar = options.payIsActual ? 1 / ratio : 1;

    workers.push({
      id: id === undefined ? String(rowNo) : (cells[id] ?? '').trim() || String(rowNo),
      sex: parseSex(cells[gender] ?? ''),
      category: (category === undefined ? '' : (cells[category] ?? '').trim()) || UNASSIGNED,
      base: baseAnnual * scaleBase,
      variable: varAnnual * scaleVar,
      fte: ratio,
    });
  });

  if (!workers.length) throw new MappingError('No usable rows. Check the pay and gender columns and the pay basis (annual / monthly / hourly).');
  if (category === undefined) warnings.push('No job category/grade column found — only company-wide figures can be calculated. Category gaps (the part that triggers a joint pay assessment) need a grade or job-family column.');
  if (variable === undefined) warnings.push('No bonus/variable pay column found — variable-pay indicators are reported as zero.');
  const unknownSex = workers.filter((w) => w.sex === 'X').length;
  if (unknownSex) warnings.push(`${unknownSex} row(s) have a gender value other than female/male; they are counted but excluded from gap calculations.`);
  if (skipped.length) warnings.push(`${skipped.length} row(s) were skipped (first: row ${skipped[0]!.row}, ${skipped[0]!.reason}).`);
  if (fte !== undefined && partTime === 0 && options.payIsActual && options.fteMode !== 'none') warnings.push('Everyone is full time — double-check the working-time column.');

  return { workers, skipped, warnings, fteInterpretation: fteInfo.note };
}

export class MappingError extends Error {}
