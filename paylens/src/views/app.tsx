import type { FC } from 'hono/jsx';
import type { InfoResponse } from '../inforequest.js';
import { parseAnalysis, parseMeta } from '../reports.js';
import type { ReportRow, UserRow } from '../db.js';
import { getPlan, type PlanId } from '../plans.js';
import { ReportBody } from './report.js';
import { Alert, Layout, type PageContext } from './ui.js';

export interface DashboardForm {
  title?: string;
  organisation?: string;
  client?: string;
  currency?: string;
  year?: string;
  payBasis?: string;
  fteMode?: string;
  payIsActual?: boolean;
  minCohort?: string;
}

const CURRENCIES = ['EUR', 'GBP', 'PLN', 'SEK', 'DKK', 'NOK', 'CZK', 'HUF', 'RON', 'CHF', 'USD'];

export const DashboardPage: FC<{ ctx: PageContext; reports: ReportRow[]; error?: string; notice?: string; form?: DashboardForm }> = ({ ctx, reports, error, notice, form = {} }) => {
  const user = ctx.user!;
  const plan = getPlan(user.plan);
  const atLimit = reports.length >= plan.maxReports;
  return (
    <Layout ctx={ctx} title="Reports" noindex>
      <section class="page">
        <div class="container">
          <div class="page-head">
            <div>
              <h1>Pay gap reports</h1>
              <p class="muted" style="margin:0">{plan.name} plan · {reports.length} of {plan.maxReports.toLocaleString('en-US')} reports · up to {plan.maxEmployees.toLocaleString('en-US')} employees each</p>
            </div>
            {plan.id === 'free' && <a class="btn btn--primary" href="/pricing">Upgrade</a>}
          </div>
          {error && <Alert kind="error">{error}</Alert>}
          {notice && <Alert kind="success">{notice}</Alert>}

          <div class="grid-2" style="align-items:start">
            <form class="card" method="post" action="/app/reports" enctype="multipart/form-data">
              <h3>New analysis</h3>
              <p class="muted small">Upload a CSV with at least gender and pay. Add a grade/job-family column to get category gaps. The file is processed in memory — individual rows are never stored.</p>
              <div class="field">
                <label for="file">Payroll CSV</label>
                <input id="file" type="file" name="file" accept=".csv,.txt,text/csv" data-filename="#fname" />
                <small id="fname">No file chosen · <a href="/sample.csv">download a sample file</a></small>
              </div>
              <div class="grid-2">
                <div class="field"><label for="title">Report title</label><input id="title" type="text" name="title" maxlength={120} placeholder="FY2026 gender pay gap" value={form.title ?? ''} /></div>
                <div class="field"><label for="organisation">Company</label><input id="organisation" type="text" name="organisation" maxlength={120} placeholder="Acme GmbH" value={form.organisation ?? ''} /></div>
              </div>
              {plan.partner && (
                <div class="field"><label for="client">Client label</label><input id="client" type="text" name="client" maxlength={80} placeholder="Client name (portfolio view)" value={form.client ?? ''} /></div>
              )}
              <div class="grid-2">
                <div class="field"><label for="year">Reference year</label><input id="year" type="number" name="year" min="2020" max="2040" value={form.year ?? '2026'} /></div>
                <div class="field"><label for="currency">Currency</label><select id="currency" name="currency">{CURRENCIES.map((c) => <option value={c} selected={(form.currency ?? 'EUR') === c}>{c}</option>)}</select></div>
              </div>
              <details class="more">
                <summary>Data format options</summary>
                <div class="grid-2" style="margin-top:12px">
                  <div class="field">
                    <label for="payBasis">Pay column is</label>
                    <select id="payBasis" name="payBasis">
                      {[['annual', 'Annual gross'], ['monthly', 'Monthly gross'], ['hourly', 'Hourly rate']].map(([v, l]) => <option value={v} selected={(form.payBasis ?? 'annual') === v}>{l}</option>)}
                    </select>
                  </div>
                  <div class="field">
                    <label for="fteMode">Working time column</label>
                    <select id="fteMode" name="fteMode">
                      {[['auto', 'Detect automatically'], ['fraction', 'Fraction (0.8 = 80%)'], ['percent', 'Percent (80)'], ['hours', 'Weekly hours (32)'], ['none', 'No column — all full time']].map(([v, l]) => <option value={v} selected={(form.fteMode ?? 'auto') === v}>{l}</option>)}
                    </select>
                  </div>
                </div>
                <label class="check"><input type="checkbox" name="payIsActual" value="1" checked={form.payIsActual ?? true} /> Pay columns show what was actually paid (part-timers earn less) — scale them to full time</label>
                <div class="field" style="margin-top:12px"><label for="minCohort">Minimum women and men per category</label><input id="minCohort" type="number" name="minCohort" min="1" max="20" value={form.minCohort ?? '3'} /><small>Smaller categories are marked “too few workers” instead of showing an unreliable gap.</small></div>
              </details>
              <div class="actions">
                <button class="btn btn--primary" type="submit" disabled={atLimit}>Analyse</button>
                <button class="btn" type="submit" name="sample" value="1" formnovalidate disabled={atLimit}>Try with sample company</button>
              </div>
              {atLimit && <p class="small gap--pos" style="margin:12px 0 0">Report limit reached for your plan. Delete one or <a href="/pricing">upgrade</a>.</p>}
            </form>

            <div class="card">
              <h3>Saved reports</h3>
              {reports.length === 0 ? (
                <p class="muted">Nothing yet. Run the sample company to see what a report looks like.</p>
              ) : (
                <div class="table-wrap">
                  <table>
                    <thead><tr><th>Report</th><th class="num">Year</th><th class="num">People</th><th></th></tr></thead>
                    <tbody>
                      {reports.map((r) => {
                        const a = parseAnalysis(r);
                        return (
                          <tr>
                            <td>
                              <a href={`/app/r/${r.id}`}><strong>{r.title}</strong></a>
                              <div class="muted small">{[r.client, r.organisation].filter(Boolean).join(' · ') || new Date(r.created_at * 1000).toISOString().slice(0, 10)}</div>
                            </td>
                            <td class="num">{r.reference_year}</td>
                            <td class="num">{a.headcount.total}</td>
                            <td>{a.assessment.required ? <span class="badge badge--review">{a.assessment.categories.length} to assess</span> : <span class="badge badge--ok">clear</span>}</td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          </div>
        </div>
      </section>
    </Layout>
  );
};

export const ReportPage: FC<{ ctx: PageContext; row: ReportRow; shareUrl?: string }> = ({ ctx, row, shareUrl }) => {
  const plan = getPlan(ctx.user!.plan);
  const a = parseAnalysis(row);
  const meta = parseMeta(row);
  const lock = (label: string, enabled: boolean, href: string) =>
    enabled ? <a class="btn btn--sm" href={href}>{label}</a> : <a class="btn btn--sm" href="/pricing" title="Upgrade to unlock">🔒 {label}</a>;
  return (
    <Layout ctx={ctx} title={row.title} noindex>
      <section class="page">
        <div class="container">
          <div class="page-head">
            <div>
              <p class="muted small" style="margin:0"><a href="/app">← Reports</a></p>
              <h1>{row.title}</h1>
              <p class="muted" style="margin:0">{[row.client, row.organisation].filter(Boolean).join(' · ')}{row.organisation || row.client ? ' · ' : ''}Reference year {row.reference_year}</p>
            </div>
            <div class="actions no-print">
              {lock('Download report (.md)', plan.exports, `/app/r/${row.id}/report.md`)}
              {lock('Categories (.csv)', plan.exports, `/app/r/${row.id}/categories.csv`)}
              {plan.exports ? <button class="btn btn--sm" type="button" data-print>Print / PDF</button> : <a class="btn btn--sm" href="/pricing">🔒 Print / PDF</a>}
              {lock('Employee letter', plan.infoLetters, `/app/r/${row.id}/letter`)}
              <form method="post" action={`/app/r/${row.id}/delete`} class="inline-form" data-confirm="Delete this report permanently?">
                <button class="btn btn--sm btn--danger" type="submit">Delete</button>
              </form>
            </div>
          </div>

          {plan.shareLinks ? (
            <div class="card card--flat no-print" style="margin-bottom:24px">
              {shareUrl ? (
                <div style="display:flex;gap:12px;align-items:center;flex-wrap:wrap">
                  <div style="flex:1;min-width:240px"><strong>Share link</strong><div class="small" id="share-url" style="word-break:break-all"><a href={shareUrl}>{shareUrl}</a></div></div>
                  <button class="btn btn--sm" type="button" data-copy="#share-url">Copy</button>
                  <form method="post" action={`/app/r/${row.id}/share`} class="inline-form"><input type="hidden" name="enabled" value="0" /><button class="btn btn--sm" type="submit">Turn off</button></form>
                </div>
              ) : (
                <div style="display:flex;gap:12px;align-items:center;flex-wrap:wrap">
                  <div style="flex:1"><strong>Read-only link</strong><div class="muted small">For the works council, auditors or the client — shows the full report, nothing else.</div></div>
                  <form method="post" action={`/app/r/${row.id}/share`} class="inline-form"><input type="hidden" name="enabled" value="1" /><button class="btn btn--sm btn--primary" type="submit">Create link</button></form>
                </div>
              )}
            </div>
          ) : (
            <Alert kind="info">Free plan: export, print and share links are part of <a href="/pricing">Team</a> and above.</Alert>
          )}

          <ReportBody row={row} a={a} meta={meta} />
        </div>
      </section>
    </Layout>
  );
};

export const SharedPage: FC<{ ctx: PageContext; row: ReportRow; whiteLabel: boolean }> = ({ ctx, row, whiteLabel }) => {
  const a = parseAnalysis(row);
  const meta = parseMeta(row);
  return (
    <Layout ctx={ctx} title={row.title} noindex bare={whiteLabel} brand={whiteLabel ? row.organisation || 'Pay gap report' : undefined}>
      <section class="page">
        <div class="container">
          <div class="page-head">
            <div>
              <h1>{row.title}</h1>
              <p class="muted" style="margin:0">{row.organisation ? `${row.organisation} · ` : ''}Reference year {row.reference_year}{whiteLabel ? '' : ' · prepared with PayLens'}</p>
            </div>
            <div class="actions no-print"><button class="btn btn--sm" type="button" data-print>Print / PDF</button></div>
          </div>
          <ReportBody row={row} a={a} meta={meta} />
        </div>
      </section>
    </Layout>
  );
};

export const LetterPage: FC<{ ctx: PageContext; row: ReportRow; result?: InfoResponse; form?: Record<string, string>; error?: string }> = ({ ctx, row, result, form = {}, error }) => {
  const a = parseAnalysis(row);
  return (
    <Layout ctx={ctx} title="Employee pay-information letter" noindex>
      <section class="page">
        <div class="narrow" style="width:min(860px,100% - 40px)">
          <p class="muted small"><a href={`/app/r/${row.id}`}>← {row.title}</a></p>
          <h1 style="font-size:2rem">Answer an employee’s pay request</h1>
          <p class="muted">Article 7: any employee can ask for their individual pay level and the average pay of women and men doing the same work or work of equal value. You have two months. The letter below uses your report’s category averages — individual figures are typed here and not saved.</p>
          {error && <Alert kind="error">{error}</Alert>}
          <form method="post" action={`/app/r/${row.id}/letter`} class="card">
            <div class="grid-2">
              <div class="field"><label for="employeeName">Employee name</label><input id="employeeName" type="text" name="employeeName" required value={form.employeeName ?? ''} /></div>
              <div class="field">
                <label for="category">Their category</label>
                <select id="category" name="category">
                  {a.categories.map((c) => <option value={c.name} selected={form.category === c.name}>{c.name} ({c.total.f}F / {c.total.m}M){c.status === 'insufficient' ? ' — too few' : ''}</option>)}
                </select>
              </div>
            </div>
            <div class="grid-2">
              <div class="field"><label for="individualPay">Their annual gross pay, full-time equivalent ({row.currency})</label><input id="individualPay" type="text" name="individualPay" placeholder="optional" value={form.individualPay ?? ''} /></div>
              <div class="field"><label for="organisation">Company name in the letter</label><input id="organisation" type="text" name="organisation" value={form.organisation ?? row.organisation} /></div>
            </div>
            <button class="btn btn--primary" type="submit">Generate letter</button>
          </form>
          {result && result.suppressed && <div style="margin-top:20px"><Alert kind="warning">{result.reason}</Alert></div>}
          {result && !result.suppressed && (
            <div style="margin-top:20px">
              <div class="actions" style="margin-bottom:10px"><button class="btn btn--sm" type="button" data-copy="#letter">Copy letter</button><button class="btn btn--sm" type="button" data-print>Print</button></div>
              <pre class="letter" id="letter">{result.text}</pre>
              <p class="muted small">Review before sending. Member states may add rules on how information is provided and on the employee’s representatives’ role.</p>
            </div>
          )}
        </div>
      </section>
    </Layout>
  );
};

export const AccountPage: FC<{ ctx: PageContext; reportCount: number; billingEnabled: boolean; notice?: string; error?: string }> = ({ ctx, reportCount, billingEnabled, notice, error }) => {
  const user: UserRow = ctx.user!;
  const plan = getPlan(user.plan);
  return (
    <Layout ctx={ctx} title="Account" noindex>
      <section class="page">
        <div class="narrow">
          <h1 style="font-size:2rem">Account</h1>
          {notice && <Alert kind="success">{notice}</Alert>}
          {error && <Alert kind="error">{error}</Alert>}
          <div class="card" style="margin-bottom:20px">
            <h3>Plan</h3>
            <p><strong>{plan.name}</strong> — {reportCount} of {plan.maxReports.toLocaleString('en-US')} reports used.</p>
            {user.cancel_at_period_end && user.current_period_end ? <p class="muted small">Cancels on {new Date(user.current_period_end * 1000).toISOString().slice(0, 10)}.</p> : null}
            {user.plan === 'free' ? <a class="btn btn--primary" href="/pricing">Upgrade</a> : billingEnabled ? <form method="post" action="/billing/portal"><button class="btn" type="submit">Manage subscription</button></form> : null}
          </div>
          <div class="card" style="margin-bottom:20px">
            <h3>Password</h3>
            <form method="post" action="/app/account/password">
              <div class="field"><label for="current">Current password</label><input id="current" type="password" name="current" autocomplete="current-password" required /></div>
              <div class="field"><label for="password">New password</label><input id="password" type="password" name="password" autocomplete="new-password" minlength={8} required /></div>
              <button class="btn" type="submit">Change password</button>
            </form>
          </div>
          <div class="card">
            <h3>Delete account</h3>
            <p class="muted small">Removes your reports and cancels any subscription immediately.</p>
            <form method="post" action="/app/account/delete" data-confirm="Delete your account and all reports?">
              <div class="field"><label for="confirm">Type DELETE to confirm</label><input id="confirm" type="text" name="confirm" autocomplete="off" /></div>
              <button class="btn btn--danger" type="submit">Delete account</button>
            </form>
          </div>
        </div>
      </section>
    </Layout>
  );
};

export interface AdminStats {
  users: number;
  byPlan: Record<PlanId, number>;
  mrr: number;
  reports: number;
  signups7d: number;
}

export const AdminPage: FC<{ ctx: PageContext; stats: AdminStats }> = ({ ctx, stats }) => (
  <Layout ctx={ctx} title="Admin" noindex>
    <section class="page">
      <div class="container">
        <h1 style="font-size:2rem">Admin</h1>
        <div class="grid-4" style="margin-bottom:24px">
          <div class="card kpi"><div class="kpi__label">MRR</div><div class="kpi__value">€{stats.mrr.toLocaleString('en-US')}</div><div class="kpi__note">ARR €{(stats.mrr * 12).toLocaleString('en-US')} · {((stats.mrr / 1_000_000) * 100).toFixed(1)}% of €1M/month</div></div>
          <div class="card kpi"><div class="kpi__label">Users</div><div class="kpi__value">{stats.users}</div><div class="kpi__note">{stats.signups7d} in the last 7 days</div></div>
          <div class="card kpi"><div class="kpi__label">Paying</div><div class="kpi__value">{stats.byPlan.team + stats.byPlan.business + stats.byPlan.partner}</div><div class="kpi__note">Team {stats.byPlan.team} · Business {stats.byPlan.business} · Partner {stats.byPlan.partner}</div></div>
          <div class="card kpi"><div class="kpi__label">Reports</div><div class="kpi__value">{stats.reports}</div><div class="kpi__note">saved</div></div>
        </div>
      </div>
    </section>
  </Layout>
);
