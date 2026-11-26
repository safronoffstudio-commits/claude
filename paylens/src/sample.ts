/**
 * Deterministic demo data: a 164-person company with a realistic pattern — a modest like-for-like gap
 * in two grades, and women concentrated in lower grades. Used by "Try sample data" and the tests.
 */

function rng(seed: number): () => number {
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = s;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

interface Grade {
  name: string;
  base: number;
  women: number;
  men: number;
  /** Fractional pay penalty for women within the grade. */
  penalty: number;
  bonusRate: number;
}

const GRADES: Grade[] = [
  { name: 'G1 Operations', base: 34000, women: 34, men: 14, penalty: 0.01, bonusRate: 0 },
  { name: 'G2 Specialist', base: 46000, women: 28, men: 22, penalty: 0.02, bonusRate: 0.04 },
  { name: 'G3 Senior Specialist', base: 62000, women: 17, men: 20, penalty: 0.07, bonusRate: 0.08 },
  { name: 'G4 Team Lead', base: 78000, women: 7, men: 12, penalty: 0.06, bonusRate: 0.12 },
  { name: 'G5 Director', base: 112000, women: 2, men: 8, penalty: 0.04, bonusRate: 0.2 },
];

export function sampleCsv(): string {
  const rand = rng(2026);
  const rows: string[] = ['employee_id,gender,job_grade,annual_salary,bonus,fte'];
  let n = 1;
  for (const g of GRADES) {
    for (const sex of ['F', 'M'] as const) {
      const count = sex === 'F' ? g.women : g.men;
      for (let i = 0; i < count; i++) {
        const spread = 0.9 + rand() * 0.2;
        const base = Math.round((g.base * spread * (sex === 'F' ? 1 - g.penalty : 1)) / 100) * 100;
        const partTime = rand() < (sex === 'F' ? 0.22 : 0.05);
        const fte = partTime ? 0.6 : 1;
        const gets = g.bonusRate > 0 && rand() < (sex === 'F' ? 0.55 : 0.8);
        const bonus = gets ? Math.round((base * g.bonusRate * (0.7 + rand() * 0.6)) / 50) * 50 : 0;
        rows.push(`E${String(n++).padStart(4, '0')},${sex === 'F' ? 'Female' : 'Male'},${g.name},${Math.round(base * fte)},${Math.round(bonus * fte)},${fte}`);
      }
    }
  }
  return rows.join('\n') + '\n';
}

import { analyze, type Analysis } from './analysis.js';
import { parseCsv } from './csv.js';
import { autoMap, importWorkers } from './mapping.js';

let cached: Analysis | undefined;
/** Analysis of the demo company; used on the landing page so the marketing numbers are always the product's real output. */
export function sampleAnalysis(): Analysis {
  if (!cached) {
    const csv = parseCsv(sampleCsv());
    cached = analyze(importWorkers(csv, autoMap(csv.headers)).workers);
  }
  return cached;
}
