import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { analyze, gap, median } from '../src/analysis.js';
import { CsvError, parseCsv, parseNumber } from '../src/csv.js';
import { buildInfoResponse } from '../src/inforequest.js';
import { checkJobAd } from '../src/jobad.js';
import { autoMap, importWorkers, MappingError, parseSex, type Worker } from '../src/mapping.js';
import { reportingSchedule } from '../src/deadlines.js';
import { sampleCsv } from '../src/sample.js';

const w = (sex: 'F' | 'M' | 'X', category: string, base: number, variable = 0): Worker => ({ id: '', sex, category, base, variable, fte: 1 });

describe('parseNumber', () => {
  const cases: [string, number][] = [
    ['45000', 45000],
    ['45,000', 45000],
    ['45,000.50', 45000.5],
    ['45.000,50', 45000.5],
    ['45.000', 45000],
    ['€ 45 000', 45000],
    ['3 750,25', 3750.25],
    ['0.8', 0.8],
    ['0,8', 0.8],
    ['1.5', 1.5],
    ["45'000", 45000],
  ];
  for (const [input, expected] of cases) it(`${input} → ${expected}`, () => assert.equal(parseNumber(input), expected));
  it('rejects text', () => {
    assert.ok(Number.isNaN(parseNumber('n/a')));
    assert.ok(Number.isNaN(parseNumber('')));
  });
});

describe('parseCsv', () => {
  it('handles semicolons, quotes, BOM and CRLF', () => {
    const csv = parseCsv('﻿Name;Gehalt;Notiz\r\n"Meyer; Anna";"52.000,00";"sagt ""hallo"""\r\nBob;48.000;x\r\n');
    assert.equal(csv.delimiter, ';');
    assert.deepEqual(csv.headers, ['Name', 'Gehalt', 'Notiz']);
    assert.deepEqual(csv.rows[0], ['Meyer; Anna', '52.000,00', 'sagt "hallo"']);
    assert.equal(csv.rows.length, 2);
  });
  it('rejects a file without data', () => {
    assert.throws(() => parseCsv('a,b\n'), CsvError);
  });
});

describe('mapping', () => {
  it('maps German headers', () => {
    const m = autoMap(['Personalnummer', 'Geschlecht', 'Entgeltgruppe', 'Bruttogehalt', 'Prämie', 'Beschäftigungsgrad']);
    assert.deepEqual(m, { id: 0, gender: 1, category: 2, base: 3, variable: 4, fte: 5 });
  });
  it('parses sex values in several languages', () => {
    assert.equal(parseSex('weiblich'), 'F');
    assert.equal(parseSex('Male'), 'M');
    assert.equal(parseSex('Мужской'), 'M');
    assert.equal(parseSex('divers'), 'X');
  });
  it('scales part-timers to full-time equivalent', () => {
    const csv = parseCsv('gender,salary,fte\nF,20000,0.5\nM,40000,1\n');
    const { workers } = importWorkers(csv, autoMap(csv.headers));
    assert.equal(workers[0]!.base, 40000);
    assert.equal(workers[1]!.base, 40000);
  });
  it('reads working time given as percent and as weekly hours', () => {
    const pct = parseCsv('gender,salary,FTE %\nF,30000,60\nM,50000,100\n');
    assert.equal(importWorkers(pct, autoMap(pct.headers)).workers[0]!.base, 50000);
    const hrs = parseCsv('gender,salary,weekly hours\nF,20000,20\nM,40000,40\n');
    assert.equal(importWorkers(hrs, autoMap(hrs.headers)).workers[0]!.base, 40000);
  });
  it('converts monthly and hourly pay', () => {
    const csv = parseCsv('gender,salary\nF,3000\n');
    assert.equal(importWorkers(csv, autoMap(csv.headers), { payBasis: 'monthly', fteMode: 'auto', payIsActual: true, fullTimeHours: 40, variableMonthly: false }).workers[0]!.base, 36000);
    assert.equal(importWorkers(csv, autoMap(csv.headers), { payBasis: 'hourly', fteMode: 'auto', payIsActual: true, fullTimeHours: 40, variableMonthly: false }).workers[0]!.base, 3000 * 2080);
  });
  it('explains what is missing', () => {
    const csv = parseCsv('name,salary\nA,1\n');
    assert.throws(() => importWorkers(csv, autoMap(csv.headers)), MappingError);
  });
  it('skips bad rows and says so', () => {
    const csv = parseCsv('gender,salary\nF,40000\nM,oops\nM,50000\n');
    const result = importWorkers(csv, autoMap(csv.headers));
    assert.equal(result.workers.length, 2);
    assert.equal(result.skipped[0]!.row, 3);
  });
});

describe('analysis', () => {
  const workers: Worker[] = [
    ...[1, 2, 3].flatMap(() => [w('F', 'A', 40_000), w('M', 'A', 50_000)]),
    ...[1, 2, 3].flatMap(() => [w('F', 'B', 100_000), w('M', 'B', 100_000)]),
  ];
  const a = analyze(workers);

  it('computes mean and median gaps by hand-checked numbers', () => {
    assert.equal(a.total.fMean, 70_000);
    assert.equal(a.total.mMean, 75_000);
    assert.equal(a.total.meanGap, 6.7);
    assert.equal(a.total.medianGap, 6.7);
    assert.deepEqual(a.headcount, { total: 12, f: 6, m: 6, x: 0 });
  });
  it('flags only the category at or above 5%', () => {
    assert.deepEqual(a.assessment.categories, ['A']);
    assert.equal(a.assessment.required, true);
    const cat = a.categories.find((c) => c.name === 'A')!;
    assert.equal(cat.total.meanGap, 20);
    assert.equal(a.categories.find((c) => c.name === 'B')!.status, 'ok');
  });
  it('splits the gap into like-for-like and composition effects', () => {
    assert.equal(a.decomposition!.unadjusted, 6.7);
    assert.equal(a.decomposition!.withinCategory, 6.7);
    assert.equal(a.decomposition!.composition, 0);
  });
  it('shows composition when women sit in lower grades', () => {
    const lop = analyze([
      ...Array.from({ length: 5 }, () => w('F', 'Low', 40_000)),
      ...Array.from({ length: 5 }, () => w('M', 'Low', 40_000)),
      ...Array.from({ length: 1 }, () => w('F', 'High', 100_000)),
      ...Array.from({ length: 9 }, () => w('M', 'High', 100_000)),
    ]);
    assert.ok(lop.total.meanGap! > 20);
    assert.equal(lop.decomposition!.withinCategory, 0);
    assert.equal(lop.decomposition!.composition, lop.total.meanGap);
    assert.equal(lop.categories.find((c) => c.name === 'High')!.status, 'insufficient');
  });
  it('builds quartiles from total pay', () => {
    assert.equal(a.quartiles[0]!.fPct, 100);
    assert.equal(a.quartiles[1]!.mPct, 100);
    assert.equal(a.quartiles.reduce((n, q) => n + q.f + q.m, 0), 12);
  });
  it('reports variable pay among recipients and the share receiving it', () => {
    const v = analyze([
      w('F', 'A', 50_000, 5_000), w('F', 'A', 50_000, 0), w('F', 'A', 50_000, 0),
      w('M', 'A', 50_000, 10_000), w('M', 'A', 50_000, 10_000), w('M', 'A', 50_000, 0),
    ]);
    assert.equal(v.variable.meanGap, 50);
    assert.equal(v.variableShare.f, 33.3);
    assert.equal(v.variableShare.m, 66.7);
  });
  it('treats a gap in women’s favour as a negative gap, and still flags it', () => {
    const r = analyze([...[1, 2, 3].flatMap(() => [w('F', 'A', 60_000), w('M', 'A', 50_000)])]);
    assert.equal(r.total.meanGap, -20);
    assert.equal(r.categories[0]!.status, 'review');
  });
  it('excludes other/unknown gender from the comparison', () => {
    const r = analyze([w('F', 'A', 40_000), w('M', 'A', 40_000), w('X', 'A', 1_000_000)]);
    assert.equal(r.headcount.x, 1);
    assert.equal(r.total.meanGap, 0);
  });
  it('median of even and odd sets', () => {
    assert.equal(median([3, 1, 2]), 2);
    assert.equal(median([1, 2, 3, 4]), 2.5);
    assert.equal(gap(100, 80), 20);
    assert.equal(gap(0, 1), null);
  });
  it('analyses the sample company end to end', () => {
    const csv = parseCsv(sampleCsv());
    const { workers: sample } = importWorkers(csv, autoMap(csv.headers));
    const r = analyze(sample);
    assert.equal(r.headcount.total, 164);
    assert.ok(r.total.meanGap! > 10, `expected a visible company-wide gap, got ${r.total.meanGap}`);
    assert.ok(r.assessment.categories.includes('G3 Senior Specialist'));
    assert.ok(!r.assessment.categories.includes('G1 Operations'));
    assert.ok(r.decomposition!.composition! > 3);
  });
});

describe('information request letter', () => {
  const sample = importWorkers(parseCsv(sampleCsv()), autoMap(parseCsv(sampleCsv()).headers)).workers;
  const a = analyze(sample);
  const base = { organisation: 'Acme GmbH', employeeName: 'Jana', currency: 'EUR', date: '2027-01-15' };
  it('answers with averages by sex', () => {
    const r = buildInfoResponse(a, { ...base, category: 'G2 Specialist', individualPay: 47000 });
    assert.equal(r.suppressed, false);
    assert.match(r.text, /Women \(28 workers\)/);
    assert.match(r.text, /two months/);
    assert.match(r.text, /EUR 47,000/);
  });
  it('suppresses small cohorts', () => {
    const r = buildInfoResponse(a, { ...base, category: 'G5 Director' });
    assert.equal(r.suppressed, true);
    assert.equal(r.text, '');
  });
});

describe('deadlines', () => {
  it('follows Article 9 thresholds', () => {
    assert.equal(reportingSchedule(80).applies, false);
    assert.deepEqual(reportingSchedule(120), { applies: true, firstReport: '7 June 2031', frequency: 'every 3 years', firstReferenceYear: 2030 });
    assert.equal(reportingSchedule(200).frequency, 'every 3 years');
    assert.equal(reportingSchedule(200).firstReport, '7 June 2027');
    assert.equal(reportingSchedule(250).frequency, 'every year');
  });
});

describe('job ad checker', () => {
  const good = `Senior Backend Engineer (m/w/d)\nWir suchen Verstärkung für unser Team und bieten Ihnen mit Erfahrung in Java.\nGehalt: 65.000 – 80.000 € brutto pro Jahr.\nAnforderungen: Erfahrung mit Kafka.`;
  it('passes a compliant German ad', () => {
    const r = checkJobAd(good);
    assert.equal(r.language, 'de');
    assert.equal(r.payRange.hasRange, true);
    assert.equal(r.verdict, 'compliant');
  });
  it('fails an ad without pay', () => {
    const r = checkJobAd('Salesman wanted. We offer a great team and the chance to grow. Experience required. You will join our team.');
    assert.equal(r.verdict, 'non-compliant');
    assert.ok(r.findings.some((f) => f.id === 'pay-missing'));
    assert.ok(r.findings.some((f) => f.id === 'gendered-title'));
  });
  it('catches pay-history questions', () => {
    const r = checkJobAd('Product Manager\nSalary: EUR 70,000-85,000.\nPlease include your current salary in your application. We require experience and skills with the team.');
    assert.ok(r.findings.some((f) => f.id === 'pay-history'));
    assert.equal(r.verdict, 'non-compliant');
  });
  it('recognises ranges in several notations', () => {
    for (const line of ['Salary: €45,000 - €55,000', 'Pay: 45k-55k EUR per year', 'Salary £38,000 to £42,000', 'Gehalt 3.500 bis 4.200 € monatlich', 'Pay: $55-65/hour']) {
      assert.equal(checkJobAd(`Role\n${line}\nWith skills and experience for the team.`).payRange.hasRange, true, line);
    }
  });
  it('does not mistake "2-3 years" for pay', () => {
    assert.equal(checkJobAd('We need 2-3 years of experience and strong skills with the team in our office').payRange.found, false);
  });
});
