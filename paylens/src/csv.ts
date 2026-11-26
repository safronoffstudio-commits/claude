export interface ParsedCsv {
  headers: string[];
  rows: string[][];
  delimiter: string;
}

const DELIMITERS = [',', ';', '\t', '|'];

function detectDelimiter(text: string): string {
  const firstLine = text.split(/\r\n|\n|\r/, 1)[0] ?? '';
  let best = ',';
  let bestCount = 0;
  for (const d of DELIMITERS) {
    let count = 0;
    let quoted = false;
    for (const ch of firstLine) {
      if (ch === '"') quoted = !quoted;
      else if (ch === d && !quoted) count++;
    }
    if (count > bestCount) {
      best = d;
      bestCount = count;
    }
  }
  return best;
}

/** RFC-4180-ish CSV parser: quotes, escaped quotes, CRLF, BOM, and `, ; | tab` delimiters. */
export function parseCsv(input: string): ParsedCsv {
  const text = input.replace(/^﻿/, '');
  const delimiter = detectDelimiter(text);
  const records: string[][] = [];
  let row: string[] = [];
  let field = '';
  let quoted = false;

  const endField = () => {
    row.push(field);
    field = '';
  };
  const endRow = () => {
    endField();
    if (row.some((cell) => cell.trim() !== '')) records.push(row);
    row = [];
  };

  for (let i = 0; i < text.length; i++) {
    const ch = text[i]!;
    if (quoted) {
      if (ch === '"') {
        if (text[i + 1] === '"') {
          field += '"';
          i++;
        } else quoted = false;
      } else field += ch;
    } else if (ch === '"' && field === '') quoted = true;
    else if (ch === delimiter) endField();
    else if (ch === '\n') endRow();
    else if (ch === '\r') {
      if (text[i + 1] === '\n') i++;
      endRow();
    } else field += ch;
  }
  if (field !== '' || row.length) endRow();

  if (records.length < 2) throw new CsvError('The file needs a header row and at least one data row.');
  const [headers, ...rows] = records as [string[], ...string[][]];
  return { headers: headers.map((h) => h.trim()), rows, delimiter };
}

export class CsvError extends Error {}

/**
 * Parses money/number cells from many locales: `45000`, `45,000.50`, `45.000,50`, `45 000`,
 * `€45.000`, `3 750,25`. Returns NaN when the cell is not a number.
 */
export function parseNumber(raw: string): number {
  let s = raw.trim().replace(/[\s  '’]/g, '').replace(/[^\d.,\-+]/g, '');
  if (!s || !/\d/.test(s)) return Number.NaN;
  let sign = 1;
  if (s.startsWith('-')) sign = -1;
  s = s.replace(/^[+-]/, '');
  if (/[+-]/.test(s)) return Number.NaN;

  const lastDot = s.lastIndexOf('.');
  const lastComma = s.lastIndexOf(',');
  if (lastDot >= 0 && lastComma >= 0) {
    // Whichever separator comes last is the decimal mark.
    const decimal = lastDot > lastComma ? '.' : ',';
    const thousands = decimal === '.' ? ',' : '.';
    s = s.split(thousands).join('').replace(decimal, '.');
  } else if (lastComma >= 0) {
    s = /^[1-9]\d{0,2}(,\d{3})+$/.test(s) ? s.replace(/,/g, '') : s.replace(',', '.');
  } else if (lastDot >= 0) {
    // "45.000" is a salary with a thousands dot; "0.8" and "1.5" are decimals.
    if (/^[1-9]\d{0,2}(\.\d{3})+$/.test(s)) s = s.replace(/\./g, '');
  }
  if (!/^\d+(\.\d+)?$/.test(s)) return Number.NaN;
  return sign * Number(s);
}
