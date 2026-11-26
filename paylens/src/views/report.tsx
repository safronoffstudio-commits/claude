import type { FC } from 'hono/jsx';
import type { Analysis } from '../analysis.js';
import { reportingSchedule } from '../deadlines.js';
import type { ReportRow } from '../db.js';
import type { ReportMeta } from '../reports.js';
import { GapBar, GapValue, money, SexBar } from './ui.js';

const Kpi: FC<{ label: string; value: number | null; note: string }> = ({ label, value, note }) => (
  <div class="card kpi">
    <div class="kpi__label">{label}</div>
    <div class="kpi__value"><GapValue value={value} /></div>
    <div class="kpi__note">{note}</div>
  </div>
);

export const ReportBody: FC<{ row: ReportRow; a: Analysis; meta: ReportMeta; shared?: boolean }> = ({ row, a, meta }) => {
  const cur = row.currency;
  const schedule = reportingSchedule(a.headcount.total);
  const flagged = a.categories.filter((c) => c.status === 'review');
  const d = a.decomposition;
  return (
    <div>
      {a.assessment.required ? (
        <div class="verdict verdict--bad">
          <div class="verdict__icon" aria-hidden="true">⚠</div>
          <div>
            <h2>{flagged.length} categor{flagged.length === 1 ? 'y has' : 'ies have'} a pay gap of {a.options.threshold}% or more</h2>
            <p>{flagged.map((c) => c.name).join(', ')}. Under Article 10, unless each gap is justified by objective gender-neutral criteria or corrected within six months of the report, a joint pay assessment with employee representatives is required.</p>
          </div>
        </div>
      ) : (
        <div class="verdict verdict--good">
          <div class="verdict__icon" aria-hidden="true">✓</div>
          <div>
            <h2>No category reaches the {a.options.threshold}% trigger</h2>
            <p>{a.assessment.insufficient.length ? `${a.assessment.insufficient.length} categor${a.assessment.insufficient.length === 1 ? 'y has' : 'ies have'} too few workers to assess — see below.` : 'Every category with enough workers is below the threshold.'}</p>
          </div>
        </div>
      )}

      <div class="grid-4" style="margin-bottom:24px">
        <Kpi label="Mean pay gap" value={a.total.meanGap} note={`Women ${money(a.total.fMean, cur)} · Men ${money(a.total.mMean, cur)}`} />
        <Kpi label="Median pay gap" value={a.total.medianGap} note={`Women ${money(a.total.fMedian, cur)} · Men ${money(a.total.mMedian, cur)}`} />
        <Kpi label="Variable-pay gap (mean)" value={a.variable.meanGap} note="Among those who receive variable pay" />
        <div class="card kpi">
          <div class="kpi__label">Receive variable pay</div>
          <div class="kpi__value">{a.variableShare.f ?? 'n/a'}% <span class="muted" style="font-size:1rem">women</span></div>
          <div class="kpi__note">{a.variableShare.m ?? 'n/a'}% of men</div>
        </div>
      </div>

      {d && d.withinCategory !== null && d.composition !== null && (
        <div class="card" style="margin-bottom:24px">
          <h3>Where the gap comes from</h3>
          <p class="muted small">Splits the company-wide mean gap into pay differences between women and men <em>in the same category</em> and the effect of women and men being spread unevenly across categories.</p>
          <div class="decomp">
            <div class="decomp__row"><span>Company-wide mean gap</span><div class="gapbar"><i style={`left:0;width:${Math.min(100, Math.abs(d.unadjusted ?? 0) * 2)}%`} /></div><strong class="num">{d.unadjusted}%</strong></div>
            <div class="decomp__row"><span>Like-for-like gap (same category)</span><div class="gapbar"><i style={`left:0;width:${Math.min(100, Math.abs(d.withinCategory) * 2)}%`} /></div><strong class="num">{d.withinCategory}%</strong></div>
            <div class="decomp__row"><span>Structure effect (who sits where)</span><div class="gapbar"><i class="neg" style={`left:0;width:${Math.min(100, Math.abs(d.composition) * 2)}%`} /></div><strong class="num">{d.composition}%</strong></div>
          </div>
          <p class="muted small" style="margin:12px 0 0">The like-for-like gap is what the 5% rule is about; the structure effect points to promotion, hiring and part-time patterns.</p>
        </div>
      )}

      <div class="card" style="margin-bottom:24px">
        <h3>Gap by category of workers</h3>
        <p class="muted small">Gap = (men − women) ÷ men on total annual FTE pay. Tick marks show 0; the bar is scaled to ±{a.options.threshold * 4}%. Categories need at least {a.options.minCohort} women and {a.options.minCohort} men.</p>
        <div class="table-wrap">
          <table>
            <thead>
              <tr><th>Category</th><th class="num">Women</th><th class="num">Men</th><th class="num">Mean gap</th><th class="num">Median gap</th><th class="num">Base gap</th><th>Gap</th><th>Status</th></tr>
            </thead>
            <tbody>
              {a.categories.map((c) => (
                <tr class={c.status === 'review' ? 'row--review' : ''}>
                  <td><strong>{c.name}</strong></td>
                  <td class="num">{c.total.f}</td>
                  <td class="num">{c.total.m}</td>
                  <td class="num">{c.status === 'insufficient' ? <span class="muted">—</span> : <GapValue value={c.total.meanGap} />}</td>
                  <td class="num">{c.status === 'insufficient' ? <span class="muted">—</span> : <GapValue value={c.total.medianGap} />}</td>
                  <td class="num">{c.status === 'insufficient' ? <span class="muted">—</span> : <GapValue value={c.base.meanGap} />}</td>
                  <td style="min-width:140px">{c.status === 'insufficient' ? null : <GapBar value={c.total.meanGap} threshold={a.options.threshold} />}</td>
                  <td>
                    {c.status === 'review' ? <span class="badge badge--review">≥ {a.options.threshold}% — assess</span> : c.status === 'insufficient' ? <span class="badge badge--insufficient">too few workers</span> : <span class="badge badge--ok">ok</span>}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        {a.assessment.insufficient.length > 0 && (
          <p class="muted small" style="margin:12px 0 0">Not assessed: {a.assessment.insufficient.join(', ')}. Where roles are of equal value, merge them into one category and re-run; otherwise document why a one-sex category has no comparator.</p>
        )}
      </div>

      <div class="card" style="margin-bottom:24px">
        <h3>Pay quartiles</h3>
        <div class="legend"><span><i style="background:var(--women)" />Women</span><span><i style="background:var(--men)" />Men</span></div>
        <div class="table-wrap">
          <table>
            <thead><tr><th>Quartile</th><th style="width:50%">Share of women / men</th><th class="num">Women</th><th class="num">Men</th></tr></thead>
            <tbody>
              {a.quartiles.map((q) => (
                <tr>
                  <td>{q.quartile === 1 ? '1 · lowest' : q.quartile === 4 ? '4 · highest' : q.quartile}</td>
                  <td><SexBar f={q.fPct} m={q.mPct} /></td>
                  <td class="num">{q.fPct}%</td>
                  <td class="num">{q.mPct}%</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      <div class="grid-2" style="margin-bottom:24px">
        <div class="card">
          <h3>Reporting schedule</h3>
          {schedule.applies ? (
            <p>With {a.headcount.total} workers the directive requires a report <strong>{schedule.frequency}</strong>, the first by <strong>{schedule.firstReport}</strong> covering {schedule.firstReferenceYear}. National law may bring this forward.</p>
          ) : (
            <p>Below 100 workers there is no EU-level gender pay gap reporting duty. The pay-range and right-to-information rules still apply.</p>
          )}
        </div>
        <div class="card">
          <h3>Method and data notes</h3>
          <ul class="muted small" style="margin:0;padding-left:18px">
            <li>{a.headcount.total} workers analysed: {a.headcount.f} women, {a.headcount.m} men{a.headcount.x ? `, ${a.headcount.x} other/undisclosed (counted, excluded from gaps)` : ''}.</li>
            <li>Annual gross, full-time equivalent. Working time: {meta.fteInterpretation}. Pay basis: {meta.payBasis}.</li>
            <li>Total pay = base + variable. Variable-pay gaps use recipients only.</li>
            {meta.warnings.map((w) => <li>{w}</li>)}
          </ul>
        </div>
      </div>
    </div>
  );
};
