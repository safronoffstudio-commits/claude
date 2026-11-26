import type { FC } from 'hono/jsx';
import { reportingSchedule, obligations } from '../deadlines.js';
import type { AdCheck } from '../jobad.js';
import { PAID_PLANS, PLANS, type PlanId, type PaidPlanId } from '../plans.js';
import { sampleAnalysis } from '../sample.js';
import { Alert, GapValue, Layout, type PageContext } from './ui.js';

const PLAN_FEATURES: Record<PlanId, string[]> = {
  free: ['1 saved report, up to 100 employees', 'Full Article 9 indicators on screen', '5% category check', 'Free job-ad checker'],
  team: ['Up to 300 employees per report', '12 saved reports (years, entities)', 'Markdown + CSV export, print-ready report', 'Share link for works council & auditors', 'Decomposition: structure vs. like-for-like gap'],
  business: ['Up to 1,500 employees per report', 'Everything in Team', 'Article 7 employee answer letters', 'Cohort-size privacy suppression built in', 'Priority email support'],
  partner: ['Unlimited clients, up to 10,000 employees each', 'White-label share pages with your name', 'Client labels & portfolio view', 'Everything in Business', 'Onboarding call and data-mapping help'],
};

export const PlanCards: FC<{ available: PaidPlanId[]; current?: PlanId; billingEnabled: boolean; signedIn: boolean }> = ({ available, current, billingEnabled, signedIn }) => (
  <div class="plans">
    {(['free', ...PAID_PLANS] as PlanId[]).map((id) => {
      const plan = PLANS[id];
      const isCurrent = current === id;
      return (
        <div class={`card plan${id === 'business' ? ' plan--featured' : ''}`}>
          {id === 'business' && <span class="badge badge--info" style="align-self:flex-start">Most popular</span>}
          <h3>{plan.name}</h3>
          <p class="muted small">{plan.tagline}</p>
          <div class="plan__price">
            {plan.price === 0 ? '€0' : `€${plan.price.toLocaleString('en-US')}`}
            {plan.price > 0 && <small> /month</small>}
          </div>
          <ul class="checklist">
            {PLAN_FEATURES[id].map((f) => (
              <li>{f}</li>
            ))}
          </ul>
          {isCurrent ? (
            <span class="btn btn--disabled">Current plan</span>
          ) : id === 'free' ? (
            signedIn ? <span class="btn btn--disabled">Included</span> : <a class="btn" href="/signup">Start free</a>
          ) : available.includes(id as PaidPlanId) ? (
            <a class="btn btn--primary" href={`/billing/checkout?plan=${id}`}>Choose {plan.name}</a>
          ) : (
            <a class="btn" href={billingEnabled ? '/pricing' : `mailto:sales@paylens.app?subject=PayLens ${plan.name}`}>{billingEnabled ? 'Unavailable' : 'Contact us'}</a>
          )}
        </div>
      );
    })}
  </div>
);

const HeroExample: FC = () => {
  const a = sampleAnalysis();
  const d = a.decomposition!;
  return (
    <div class="card" aria-label="Example result">
      <div class="kpi__label">Example · {a.headcount.total} employees</div>
      <div class="kpi__value gap--pos">{a.total.meanGap}% <span style="font-size:1rem;font-weight:600" class="muted">mean gap</span></div>
      <p class="muted small">{d.composition} points come from women sitting in lower grades; {d.withinCategory} points are pay differences inside the same grade.</p>
      <hr style="border:0;border-top:1px solid var(--line);margin:14px 0" />
      <table>
        <tbody>
          {a.categories.map((c) => (
            <tr>
              <td>{c.name}</td>
              <td class="num">{c.status === 'insufficient' ? <span class="muted">n/a</span> : <GapValue value={c.total.meanGap} />}</td>
              <td>{c.status === 'review' ? <span class="badge badge--review">Joint assessment</span> : c.status === 'insufficient' ? <span class="badge badge--insufficient">Too few</span> : <span class="badge badge--ok">OK</span>}</td>
            </tr>
          ))}
        </tbody>
      </table>
      <p class="muted small" style="margin:10px 0 0">Sample company that ships with the app — try it with one click after signing up.</p>
    </div>
  );
};

export const LandingPage: FC<{ ctx: PageContext; available: PaidPlanId[]; billingEnabled: boolean }> = ({ ctx, available, billingEnabled }) => (
  <Layout ctx={ctx}>
    <section class="hero">
      <div class="container hero__grid">
        <div>
          <span class="hero__eyebrow">EU Directive 2023/970 · transposition date 7 June 2026 has passed</span>
          <h1>Pay transparency compliance, <em>done in minutes.</em></h1>
          <p class="hero__lead">Upload a payroll export. Get the Article 9 gender pay gap report, the 5% joint-assessment check by job category, job-ad compliance, and ready-to-send answers to employee pay questions — without handing your payroll data to a platform that stores it.</p>
          <div class="hero__cta">
            <a class="btn btn--primary btn--lg" href="/signup">Analyse my payroll — free</a>
            <a class="btn btn--lg" href="/tools/job-ad-checker">Check a job ad</a>
          </div>
          <p class="muted small" style="margin-top:14px">No credit card. Your sample CSV is analysed in memory; only the aggregates are saved.</p>
        </div>
        <HeroExample />
      </div>
    </section>

    <section class="block block--tint">
      <div class="container">
        <h2>Why now</h2>
        <div class="facts">
          <div class="fact"><strong>100+</strong><span class="muted">employees: gender pay gap reporting is mandatory — annually from 250, every three years from 100.</span></div>
          <div class="fact"><strong>5%</strong><span class="muted">unexplained gap in any job category triggers a joint pay assessment with employee representatives.</span></div>
          <div class="fact"><strong>Employer</strong><span class="muted">carries the burden of proof in pay discrimination claims. Documentation is your defence.</span></div>
        </div>
        <p class="muted" style="margin-top:28px;max-width:70ch">Most member states missed the 7 June 2026 transposition deadline, so rules are landing country by country. Workday and Rippling cover enterprises on their own HR suites. Everyone else — the 100–1,500-person employer on a patchwork of payroll tools, and the consultancies who serve them — is still doing this in spreadsheets.</p>
      </div>
    </section>

    <section class="block" id="how">
      <div class="container">
        <h2>From payroll export to filed report</h2>
        <div class="steps">
          <div class="card"><h3>Upload your CSV</h3><p class="muted">Any export with gender, pay and a grade or job family. Column names in English, German, French, Dutch, Spanish, Polish, Italian or Russian are recognised; part-time pay is scaled to full-time equivalent.</p></div>
          <div class="card"><h3>See where you stand</h3><p class="muted">Mean and median gaps, bonus gap and share receiving bonus, pay quartiles, and a gap per category — with the 5% trigger flagged and the structure-vs-like-for-like split.</p></div>
          <div class="card"><h3>Act on it</h3><p class="muted">Download the report, share a read-only link with the works council, and answer employee requests under Article 7 with a letter built from your own numbers.</p></div>
        </div>
      </div>
    </section>

    <section class="block block--tint">
      <div class="container grid-2">
        <div>
          <h2>Built for the people who actually file this</h2>
          <ul class="checklist">
            <li><strong>Rows are never stored.</strong> Individual salaries live in memory for the duration of the upload. We keep category-level aggregates only.</li>
            <li><strong>Deterministic and auditable.</strong> No black-box AI in the numbers. The method is written into every report, and the same file always gives the same result.</li>
            <li><strong>Privacy by design.</strong> Categories with fewer than 3 women or men are suppressed in employee letters so nobody’s pay can be reverse-engineered.</li>
            <li><strong>Partner mode.</strong> Consultancies and payroll bureaus run every client from one login, with white-label share pages.</li>
          </ul>
        </div>
        <div class="card">
          <h3>Free tools — no signup</h3>
          <p class="muted">Article 5 applies to every employer from the first hire.</p>
          <p><a class="btn btn--primary" href="/tools/job-ad-checker">Job-ad compliance checker</a></p>
          <p><a class="btn" href="/tools/applicability">Which obligations apply to my company?</a></p>
        </div>
      </div>
    </section>

    <section class="block" id="pricing">
      <div class="container">
        <h2 class="center">Pricing that is a rounding error next to one discrimination claim</h2>
        <p class="muted center" style="margin-bottom:32px">Monthly, cancel any time. Prices in EUR, excl. VAT.</p>
        <PlanCards available={available} billingEnabled={billingEnabled} signedIn={false} />
      </div>
    </section>

    <section class="block block--tint">
      <div class="narrow faq">
        <h2>Questions</h2>
        <details><summary>Is this legal advice?</summary><p>No. PayLens calculates the indicators the directive names and flags the 5% trigger. Deadlines, thresholds and filing formats differ by country; check your national transposition and ask counsel about what counts as an objective, gender-neutral justification.</p></details>
        <details><summary>Do you store our employees’ salaries?</summary><p>No. The uploaded file is parsed in memory and discarded. We save the aggregated report (means, medians, counts by category). Employee names and IDs are never read into the report.</p></details>
        <details><summary>How is the gap calculated?</summary><p>Gap = (men − women) ÷ men × 100 on annual full-time-equivalent gross pay (base plus variable). Variable-pay gaps use recipients only. Quartiles split all workers by total pay. The method is printed in each report.</p></details>
        <details><summary>What about non-binary employees?</summary><p>The directive compares women and men. Other or undisclosed values are counted in headcount but excluded from gap calculations, and the report says so.</p></details>
        <details><summary>We are a consultancy with 40 clients.</summary><p>That is the Partner plan: unlimited clients and white-label pages for €1,199 a month, versus a typical consultant hour rate for what takes minutes here.</p></details>
      </div>
    </section>
  </Layout>
);

export const PricingPage: FC<{ ctx: PageContext; available: PaidPlanId[]; billingEnabled: boolean }> = ({ ctx, available, billingEnabled }) => (
  <Layout ctx={ctx} title="Pricing" description="PayLens pricing: free to start, Team €149, Business €399, Partner €1,199 per month.">
    <section class="page">
      <div class="container">
        <h1 class="center" style="font-size:2.4rem">Pricing</h1>
        <p class="muted center" style="margin-bottom:32px">Monthly, cancel any time. Prices in EUR, excl. VAT.</p>
        <PlanCards available={available} current={ctx.user?.plan} billingEnabled={billingEnabled} signedIn={Boolean(ctx.user)} />
        {!billingEnabled && <p class="muted small center" style="margin-top:20px">Checkout is not enabled on this deployment yet.</p>}
      </div>
    </section>
  </Layout>
);

export const JobAdPage: FC<{ ctx: PageContext; text?: string; result?: AdCheck; error?: string }> = ({ ctx, text = '', result, error }) => {
  const mark = { fail: '✕', warn: '!', info: 'i' } as const;
  const verdict = result && {
    compliant: ['badge--ok', 'Looks compliant'],
    'needs-work': ['badge--insufficient', 'Needs work'],
    'non-compliant': ['badge--review', 'Not compliant'],
  }[result.verdict];
  return (
    <Layout ctx={ctx} title="Job-ad pay transparency checker" description="Free checker for EU pay transparency in job ads: pay range, pay-history questions and gender-neutral wording (Article 5 of Directive 2023/970).">
      <section class="page">
        <div class="narrow" style="width:min(860px,100% - 40px)">
          <h1 style="font-size:2.2rem">Job-ad pay transparency checker</h1>
          <p class="muted">Article 5 of Directive (EU) 2023/970 applies to every employer: disclose the pay or range, never ask about pay history, keep titles and wording gender-neutral. Paste your ad — nothing is saved.</p>
          {error && <Alert kind="error">{error}</Alert>}
          <form method="post" action="/tools/job-ad-checker" class="card">
            <div class="field">
              <label for="ad">Job ad text</label>
              <textarea id="ad" name="text" required placeholder="Senior Backend Engineer (m/w/d)&#10;…&#10;Salary: €65,000–€80,000 gross per year&#10;…">{text}</textarea>
            </div>
            <button class="btn btn--primary" type="submit">Check this ad</button>
          </form>
          {result && (
            <div class="card" style="margin-top:24px">
              <div style="display:flex;gap:24px;align-items:center;flex-wrap:wrap;margin-bottom:12px">
                <div class="score">{result.score}<span class="muted" style="font-size:1.2rem">/100</span></div>
                <div>
                  <span class={`badge ${verdict![0]}`}>{verdict![1]}</span>
                  <p class="muted small" style="margin:6px 0 0">
                    Detected language: {result.language.toUpperCase()}.{' '}
                    {result.payRange.found ? `Pay found: “${result.payRange.text}”.` : 'No pay figure found.'}
                  </p>
                </div>
              </div>
              {result.findings.length === 0 && <Alert kind="success">No issues found. Remember the ad is only one part of Article 5 — the range itself must rest on objective, gender-neutral criteria.</Alert>}
              {result.findings.map((f) => (
                <div class={`finding finding--${f.severity}`}>
                  <div class="finding__mark">{mark[f.severity]}</div>
                  <div>
                    <strong>{f.title}</strong>
                    <div class="muted">{f.detail}</div>
                    {f.match && <div class="small">Found: <code>{f.match}</code></div>}
                    {f.fix && <div class="small"><strong>Fix:</strong> {f.fix}</div>}
                  </div>
                </div>
              ))}
              <p class="muted small" style="margin-top:14px">Automated heuristics for English, German, French, Dutch, Spanish, Polish and Italian ads. A clean result is not legal clearance.</p>
            </div>
          )}
          <div class="card card--flat" style="margin-top:24px">
            <h3>Checking one ad is the easy part</h3>
            <p class="muted">The 5% rule is about your whole pay structure. Upload a payroll CSV and see which job categories trigger a joint pay assessment.</p>
            <a class="btn btn--primary" href="/signup">Analyse my payroll — free</a>
          </div>
        </div>
      </section>
    </Layout>
  );
};

export const ApplicabilityPage: FC<{ ctx: PageContext; headcount?: number }> = ({ ctx, headcount }) => {
  const list = headcount === undefined ? [] : obligations(headcount);
  const schedule = headcount === undefined ? null : reportingSchedule(headcount);
  return (
    <Layout ctx={ctx} title="Which pay transparency obligations apply to us?" description="Enter your headcount and see which obligations of the EU Pay Transparency Directive 2023/970 apply and when: pay ranges, employee requests, gender pay gap reporting, joint pay assessment.">
      <section class="page">
        <div class="narrow" style="width:min(820px,100% - 40px)">
          <h1 style="font-size:2.2rem">Which pay transparency obligations apply to us?</h1>
          <p class="muted">Directive (EU) 2023/970 scales its duties by headcount. Enter the number of employees in your company.</p>
          <form method="get" action="/tools/applicability" class="card" style="display:flex;gap:12px;align-items:flex-end;flex-wrap:wrap">
            <div style="flex:1;min-width:200px">
              <label for="n">Number of employees</label>
              <input id="n" type="number" name="employees" min="1" max="1000000" value={headcount ?? ''} required />
            </div>
            <button class="btn btn--primary" type="submit">Show obligations</button>
          </form>
          {headcount !== undefined && schedule && (
            <div style="margin-top:24px">
              <Alert kind={schedule.applies ? 'warning' : 'info'}>
                {schedule.applies
                  ? `At ${headcount} employees you must publish a gender pay gap report — first by ${schedule.firstReport} (data for ${schedule.firstReferenceYear}), then ${schedule.frequency}.`
                  : `At ${headcount} employees there is no gender pay gap reporting duty at EU level — but the pay-range, pay-history and right-to-information rules still apply to you.`}
              </Alert>
              <div class="card">
                <ul class="timeline">
                  {list.map((o) => (
                    <li class={o.applies ? 'on' : ''}>
                      <strong>{o.title} <span class="muted small">· {o.article}</span> {!o.applies && <span class="badge badge--insufficient">not required at this size</span>}</strong>
                      <span class="muted">{o.when}</span>
                      <div class="small">{o.detail}</div>
                    </li>
                  ))}
                </ul>
              </div>
              <p class="muted small">Dates are the directive’s own. National laws can set earlier dates or stricter thresholds — confirm for each country you employ in.</p>
              {schedule.applies && (
                <div class="card card--flat">
                  <h3>See how your numbers look</h3>
                  <p class="muted">Upload a payroll CSV and get the report in five minutes.</p>
                  <a class="btn btn--primary" href="/signup">Analyse my payroll — free</a>
                </div>
              )}
            </div>
          )}
        </div>
      </section>
    </Layout>
  );
};

export const LegalPage: FC<{ ctx: PageContext; doc: 'terms' | 'privacy' }> = ({ ctx, doc }) => (
  <Layout ctx={ctx} title={doc === 'terms' ? 'Terms of service' : 'Privacy policy'}>
    <section class="page">
      <div class="narrow prose">
        {doc === 'terms' ? (
          <>
            <h1>Terms of service</h1>
            <p class="muted">Template — have counsel review before launch and replace the bracketed items.</p>
            <h3>Service</h3>
            <p>PayLens calculates pay-gap indicators from data you upload and generates documents from them. It is a software tool, not legal advice. You are responsible for the accuracy of your data, for the legal conclusions you draw, and for filings made with authorities.</p>
            <h3>Subscriptions</h3>
            <p>Paid plans renew monthly until cancelled. You can cancel at any time in the billing portal; access continues until the end of the paid period. Fees are charged in EUR excluding VAT.</p>
            <h3>Acceptable use</h3>
            <p>Upload only data you are entitled to process. You confirm that you have a lawful basis under the GDPR to analyse your employees’ pay data.</p>
            <h3>Liability</h3>
            <p>The service is provided as is. To the extent permitted by law, [Company name] is not liable for indirect losses and our total liability is limited to fees paid in the preceding 12 months.</p>
          </>
        ) : (
          <>
            <h1>Privacy policy</h1>
            <p class="muted">Template — have counsel review before launch and replace the bracketed items.</p>
            <h3>What we process</h3>
            <p><strong>Uploaded payroll files</strong> are parsed in memory to compute aggregates and are not written to disk, logged, or stored. We save only the aggregated report: counts, means, medians and gaps by category, plus the title, organisation name, currency and year you enter.</p>
            <p><strong>Account data:</strong> your email address and a salted password hash. Payments are handled by Stripe; we do not see card numbers.</p>
            <h3>Roles</h3>
            <p>For employee data you upload, you are the controller and [Company name] acts as processor; a data processing agreement is available on request at [privacy email].</p>
            <h3>Retention and deletion</h3>
            <p>Delete any report from its page. Deleting your account removes all reports and sessions immediately.</p>
          </>
        )}
      </div>
    </section>
  </Layout>
);

export const ErrorPage: FC<{ ctx: PageContext; status: 404 | 500 }> = ({ ctx, status }) => (
  <Layout ctx={ctx} title={status === 404 ? 'Not found' : 'Something went wrong'} noindex>
    <section class="page center">
      <div class="narrow">
        <h1>{status === 404 ? 'Page not found' : 'Something went wrong'}</h1>
        <p class="muted">{status === 404 ? 'That page does not exist or you do not have access to it.' : 'We have been notified. Please try again.'}</p>
        <a class="btn btn--primary" href="/">Back to start</a>
      </div>
    </section>
  </Layout>
);
