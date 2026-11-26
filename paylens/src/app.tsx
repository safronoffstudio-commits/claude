import { Hono, type Context, type MiddlewareHandler } from 'hono';
import { deleteCookie, getCookie, setCookie } from 'hono/cookie';
import { bodyLimit } from 'hono/body-limit';
import { csrf } from 'hono/csrf';
import { HTTPException } from 'hono/http-exception';
import { secureHeaders } from 'hono/secure-headers';
import { serveStatic } from '@hono/node-server/serve-static';
import { getConnInfo } from '@hono/node-server/conninfo';
import { analyze } from './analysis.js';
import {
  createPasswordReset, createSession, createUser, deleteSession, deleteUserSessions, EmailTakenError, findPasswordReset, getSessionUser,
  getUserByEmail, isValidEmail, markPasswordResetUsed, MIN_PASSWORD, normalizeEmail, SESSION_COOKIE, SESSION_TTL_SEC, setPassword, verifyPassword,
} from './auth.js';
import { BillingDisabledError, WebhookSignatureError, type Billing } from './billing.js';
import type { Config } from './config.js';
import { CsvError, parseCsv, parseNumber } from './csv.js';
import type { Db, ReportRow, UserRow } from './db.js';
import type { Mailer } from './email.js';
import { buildInfoResponse } from './inforequest.js';
import { checkJobAd } from './jobad.js';
import { autoMap, importWorkers, MappingError, type FteMode, type ImportOptions, type PayBasis } from './mapping.js';
import { getPlan, isPaidPlan, PAID_PLANS, PLANS, type PaidPlanId, type PlanId } from './plans.js';
import { RateLimiter } from './ratelimit.js';
import { categoriesToCsv, countReports, createReport, deleteReport, getSharedReport, getUserReport, listReports, parseAnalysis, reportToMarkdown, setSharing } from './reports.js';
import { sampleCsv } from './sample.js';
import { AccountPage, AdminPage, DashboardPage, LetterPage, ReportPage, SharedPage, type DashboardForm } from './views/app.js';
import { ForgotPage, LoginPage, ResetPage, SignupPage } from './views/auth.js';
import { ApplicabilityPage, ErrorPage, JobAdPage, LandingPage, LegalPage, PricingPage } from './views/marketing.js';
import type { PageContext } from './views/ui.js';

export interface AppDeps {
  config: Config;
  db: Db;
  billing: Billing;
  mailer: Mailer;
  publicDir?: string;
  assetVersion?: string;
}

type Env = { Variables: { user: UserRow | null } };
type C = Context<Env>;

const MAX_UPLOAD_BYTES = 5 * 1024 * 1024;

export function safeNext(value: unknown): string | undefined {
  if (typeof value !== 'string' || !value.startsWith('/') || value.startsWith('//') || value.startsWith('/\\')) return undefined;
  return value;
}

const field = (body: Record<string, unknown>, key: string): string => {
  const value = body[key];
  return typeof value === 'string' ? value : '';
};
const pick = <T extends string>(values: readonly T[], value: string, fallback: T): T => ((values as readonly string[]).includes(value) ? (value as T) : fallback);
const clamp = (n: number, lo: number, hi: number, fallback: number) => (Number.isFinite(n) ? Math.min(hi, Math.max(lo, Math.round(n))) : fallback);

export function createApp(deps: AppDeps) {
  const { config, db, billing, mailer } = deps;
  const app = new Hono<Env>();
  const assetVersion = deps.assetVersion ?? String(Date.now());
  const publicDir = deps.publicDir ?? './public';

  const limits = {
    signup: new RateLimiter(10, 60 * 60 * 1000),
    loginIp: new RateLimiter(30, 15 * 60 * 1000),
    loginEmail: new RateLimiter(10, 15 * 60 * 1000),
    forgot: new RateLimiter(5, 60 * 60 * 1000),
    analyse: new RateLimiter(20, 60 * 1000),
    tool: new RateLimiter(30, 60 * 1000),
  };

  const isAdmin = (user: UserRow | null) => Boolean(user && config.adminEmails.includes(user.email.toLowerCase()));

  function clientIp(c: C): string {
    if (config.trustProxy) {
      const forwarded = c.req.header('x-forwarded-for')?.split(',')[0]?.trim();
      if (forwarded) return forwarded;
    }
    try {
      return getConnInfo(c).remote.address ?? 'unknown';
    } catch {
      return 'unknown';
    }
  }

  function pageContext(c: C): PageContext {
    const user = c.get('user');
    const url = new URL(c.req.url);
    return { user, isAdmin: isAdmin(user), appUrl: config.appUrl, path: url.pathname + url.search, assetVersion };
  }

  function startSession(c: C, userId: number): void {
    setCookie(c, SESSION_COOKIE, createSession(db, userId), { httpOnly: true, secure: config.secureCookies, sameSite: 'Lax', path: '/', maxAge: SESSION_TTL_SEC });
  }

  const availablePlans = (): PaidPlanId[] => PAID_PLANS.filter((plan) => billing.isPlanAvailable(plan));

  // --- infrastructure -------------------------------------------------------

  app.use(
    '*',
    secureHeaders({
      contentSecurityPolicy: {
        defaultSrc: ["'self'"],
        scriptSrc: ["'self'"],
        styleSrc: ["'self'", "'unsafe-inline'"],
        imgSrc: ["'self'", 'data:'],
        connectSrc: ["'self'"],
        formAction: ["'self'", 'https://checkout.stripe.com', 'https://billing.stripe.com'],
        frameAncestors: ["'none'"],
        baseUri: ["'self'"],
        objectSrc: ["'none'"],
      },
      strictTransportSecurity: config.secureCookies ? 'max-age=31536000; includeSubDomains' : false,
    }),
  );
  app.use('*', bodyLimit({ maxSize: MAX_UPLOAD_BYTES + 512 * 1024, onError: (c) => c.text('Payload too large (the limit is 5 MB)', 413) }));

  for (const file of ['styles.css', 'app.js', 'favicon.svg']) {
    app.get(`/${file}`, async (c, next) => {
      await next();
      c.header('Cache-Control', c.req.query('v') ? 'public, max-age=31536000, immutable' : 'public, max-age=3600');
    }, serveStatic({ path: `${publicDir}/${file}` }));
  }

  app.get('/healthz', (c) => {
    db.prepare('SELECT 1').get();
    return c.text('ok');
  });

  app.post('/stripe/webhook', async (c) => {
    const signature = c.req.header('stripe-signature');
    if (!signature) return c.json({ error: 'missing signature' }, 400);
    try {
      const result = await billing.handleWebhook(await c.req.text(), signature);
      return c.json({ received: true, result });
    } catch (err) {
      if (err instanceof BillingDisabledError) return c.json({ error: 'billing disabled' }, 503);
      if (err instanceof WebhookSignatureError) return c.json({ error: 'bad signature' }, 400);
      throw err;
    }
  });

  app.use(
    '*',
    csrf({
      origin: (origin) => origin === config.appUrl || (config.env !== 'production' && /^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/.test(origin)),
    }),
  );

  app.use('*', async (c, next) => {
    let user: UserRow | null = null;
    const token = getCookie(c, SESSION_COOKIE);
    if (token) {
      const session = getSessionUser(db, token);
      if (session) {
        user = session.user;
        if (session.renewed) setCookie(c, SESSION_COOKIE, token, { httpOnly: true, secure: config.secureCookies, sameSite: 'Lax', path: '/', maxAge: SESSION_TTL_SEC });
      } else deleteCookie(c, SESSION_COOKIE, { path: '/' });
    }
    c.set('user', user);
    await next();
  });

  const requireUser: MiddlewareHandler<Env> = async (c, next) => {
    if (!c.get('user')) {
      const url = new URL(c.req.url);
      return c.redirect(`/login?next=${encodeURIComponent(url.pathname + url.search)}`);
    }
    await next();
  };

  // --- marketing & free tools ---------------------------------------------------

  app.get('/', (c) => c.html(<LandingPage ctx={pageContext(c)} available={availablePlans()} billingEnabled={billing.enabled} />));
  app.get('/pricing', (c) => c.html(<PricingPage ctx={pageContext(c)} available={availablePlans()} billingEnabled={billing.enabled} />));
  app.get('/terms', (c) => c.html(<LegalPage ctx={pageContext(c)} doc="terms" />));
  app.get('/privacy', (c) => c.html(<LegalPage ctx={pageContext(c)} doc="privacy" />));

  app.get('/tools/job-ad-checker', (c) => c.html(<JobAdPage ctx={pageContext(c)} />));
  app.post('/tools/job-ad-checker', async (c) => {
    const text = field(await c.req.parseBody(), 'text').slice(0, 20_000);
    if (!limits.tool.take(clientIp(c))) return c.html(<JobAdPage ctx={pageContext(c)} text={text} error="Too many checks — wait a minute." />, 429);
    if (text.trim().length < 40) return c.html(<JobAdPage ctx={pageContext(c)} text={text} error="Paste the full job ad (at least a few sentences)." />, 400);
    return c.html(<JobAdPage ctx={pageContext(c)} text={text} result={checkJobAd(text)} />);
  });

  app.get('/tools/applicability', (c) => {
    const n = Number.parseInt(c.req.query('employees') ?? '', 10);
    return c.html(<ApplicabilityPage ctx={pageContext(c)} headcount={Number.isFinite(n) && n > 0 ? Math.min(n, 1_000_000) : undefined} />);
  });

  app.get('/sample.csv', (c) => {
    c.header('Content-Type', 'text/csv; charset=utf-8');
    c.header('Content-Disposition', 'attachment; filename="paylens-sample.csv"');
    return c.body(sampleCsv());
  });

  app.get('/robots.txt', (c) =>
    c.text(`User-agent: *\nAllow: /\nDisallow: /app\nDisallow: /admin\nDisallow: /billing\nDisallow: /s/\n\nSitemap: ${config.appUrl}/sitemap.xml\n`),
  );
  app.get('/sitemap.xml', (c) => {
    const urls = ['/', '/pricing', '/tools/job-ad-checker', '/tools/applicability', '/terms', '/privacy'].map((p) => `<url><loc>${config.appUrl}${p}</loc></url>`).join('');
    c.header('Content-Type', 'application/xml; charset=utf-8');
    return c.body(`<?xml version="1.0" encoding="UTF-8"?><urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">${urls}</urlset>`);
  });

  // --- auth -----------------------------------------------------------------------

  app.get('/signup', (c) => (c.get('user') ? c.redirect('/app') : c.html(<SignupPage ctx={pageContext(c)} next={safeNext(c.req.query('next'))} />)));

  app.post('/signup', async (c) => {
    const body = await c.req.parseBody();
    const email = normalizeEmail(field(body, 'email'));
    const password = field(body, 'password');
    const next = safeNext(field(body, 'next'));
    const fail = (error: string, status: 400 | 409 | 429 = 400) => c.html(<SignupPage ctx={pageContext(c)} error={error} email={email} next={next} />, status);
    if (!limits.signup.take(clientIp(c))) return fail('Too many attempts. Try again later.', 429);
    if (!isValidEmail(email)) return fail('Enter a valid email address.');
    if (password.length < MIN_PASSWORD) return fail(`Use at least ${MIN_PASSWORD} characters.`);
    try {
      const user = await createUser(db, email, password);
      startSession(c, user.id);
      return c.redirect(next ?? '/app', 303);
    } catch (err) {
      if (err instanceof EmailTakenError) return fail('That email already has an account.', 409);
      throw err;
    }
  });

  app.get('/login', (c) => {
    if (c.get('user')) return c.redirect(safeNext(c.req.query('next')) ?? '/app');
    return c.html(<LoginPage ctx={pageContext(c)} next={safeNext(c.req.query('next'))} />);
  });

  app.post('/login', async (c) => {
    const body = await c.req.parseBody();
    const email = normalizeEmail(field(body, 'email'));
    const next = safeNext(field(body, 'next'));
    const fail = (error: string, status: 401 | 429) => c.html(<LoginPage ctx={pageContext(c)} error={error} email={email} next={next} />, status);
    if (!limits.loginIp.take(clientIp(c)) || !limits.loginEmail.take(email)) return fail('Too many attempts. Try again later.', 429);
    const user = getUserByEmail(db, email);
    if (!user || !(await verifyPassword(field(body, 'password'), user.password_hash))) return fail('Wrong email or password.', 401);
    limits.loginEmail.reset(email);
    startSession(c, user.id);
    return c.redirect(next ?? '/app', 303);
  });

  app.post('/logout', (c) => {
    const token = getCookie(c, SESSION_COOKIE);
    if (token) deleteSession(db, token);
    deleteCookie(c, SESSION_COOKIE, { path: '/' });
    return c.redirect('/', 303);
  });

  app.get('/forgot', (c) => c.html(<ForgotPage ctx={pageContext(c)} />));
  app.post('/forgot', async (c) => {
    if (!limits.forgot.take(clientIp(c))) return c.html(<ForgotPage ctx={pageContext(c)} error="Too many attempts. Try again later." />, 429);
    const email = normalizeEmail(field(await c.req.parseBody(), 'email'));
    const user = isValidEmail(email) ? getUserByEmail(db, email) : undefined;
    if (user) {
      const token = createPasswordReset(db, user.id);
      mailer
        .send({ to: user.email, subject: 'Reset your PayLens password', text: `Choose a new password: ${config.appUrl}/reset/${token}\n\nThe link works for one hour. If you did not ask for it, ignore this email.` })
        .catch((err) => console.error('[email] password reset failed:', err));
    }
    return c.html(<ForgotPage ctx={pageContext(c)} sent />);
  });

  app.get('/reset/:token', (c) => {
    const token = c.req.param('token');
    return c.html(<ResetPage ctx={pageContext(c)} token={token} valid={Boolean(findPasswordReset(db, token))} />);
  });
  app.post('/reset/:token', async (c) => {
    const token = c.req.param('token');
    const reset = findPasswordReset(db, token);
    if (!reset) return c.html(<ResetPage ctx={pageContext(c)} token={token} valid={false} />, 400);
    const password = field(await c.req.parseBody(), 'password');
    if (password.length < MIN_PASSWORD) return c.html(<ResetPage ctx={pageContext(c)} token={token} valid error={`Use at least ${MIN_PASSWORD} characters.`} />, 400);
    await setPassword(db, reset.userId, password);
    markPasswordResetUsed(db, token);
    deleteUserSessions(db, reset.userId);
    startSession(c, reset.userId);
    return c.redirect('/app', 303);
  });

  // --- the product ----------------------------------------------------------------

  app.use('/app/*', requireUser);
  app.use('/app', requireUser);

  function renderDashboard(c: C, error?: string, form?: DashboardForm, status: 200 | 400 | 402 | 413 | 429 = 200, notice?: string) {
    return c.html(<DashboardPage ctx={pageContext(c)} reports={listReports(db, c.get('user')!.id)} error={error} form={form} notice={notice} />, status);
  }

  app.get('/app', (c) => renderDashboard(c, undefined, undefined, 200, c.req.query('deleted') === '1' ? 'Report deleted.' : undefined));

  app.post('/app/reports', async (c) => {
    const user = c.get('user')!;
    const plan = getPlan(user.plan);
    const body = await c.req.parseBody();
    const form: DashboardForm = {
      title: field(body, 'title'), organisation: field(body, 'organisation'), client: field(body, 'client'),
      currency: field(body, 'currency') || 'EUR', year: field(body, 'year') || '2026',
      payBasis: field(body, 'payBasis') || 'annual', fteMode: field(body, 'fteMode') || 'auto',
      payIsActual: field(body, 'payIsActual') === '1' || !('payBasis' in body), minCohort: field(body, 'minCohort') || '3',
    };
    if (!limits.analyse.take(`user:${user.id}`)) return renderDashboard(c, 'Too many uploads in a minute. Wait a moment.', form, 429);
    if (countReports(db, user.id) >= plan.maxReports) return renderDashboard(c, `Your ${plan.name} plan holds ${plan.maxReports} report${plan.maxReports === 1 ? '' : 's'}. Delete one or upgrade.`, form, 402);

    const useSample = field(body, 'sample') === '1';
    let text: string;
    if (useSample) text = sampleCsv();
    else {
      const file = body.file;
      if (!(file instanceof File) || file.size === 0) return renderDashboard(c, 'Choose a CSV file to analyse.', form, 400);
      if (file.size > MAX_UPLOAD_BYTES) return renderDashboard(c, 'That file is larger than 5 MB.', form, 413);
      text = await file.text();
    }

    const options: ImportOptions = {
      payBasis: pick(['annual', 'monthly', 'hourly'] as const satisfies readonly PayBasis[], form.payBasis!, 'annual'),
      fteMode: pick(['auto', 'fraction', 'percent', 'hours', 'none'] as const satisfies readonly FteMode[], form.fteMode!, 'auto'),
      payIsActual: form.payIsActual ?? true,
      fullTimeHours: 40,
      variableMonthly: false,
    };
    try {
      const csv = parseCsv(text);
      const imported = importWorkers(csv, autoMap(csv.headers), options);
      if (!useSample && imported.workers.length > plan.maxEmployees) {
        return renderDashboard(c, `This file has ${imported.workers.length.toLocaleString('en-US')} employees; the ${plan.name} plan analyses up to ${plan.maxEmployees.toLocaleString('en-US')}. Upgrade to continue.`, form, 402);
      }
      const analysis = analyze(imported.workers, { minCohort: clamp(Number(form.minCohort), 1, 20, 3) });
      const year = clamp(Number(form.year), 2020, 2040, 2026);
      const row = createReport(db, user.id, {
        title: form.title!.trim().slice(0, 120) || (useSample ? 'Sample company — FY2026' : `Pay gap report ${year}`),
        client: plan.partner ? form.client!.trim().slice(0, 80) : '',
        organisation: form.organisation!.trim().slice(0, 120) || (useSample ? 'Sample Co.' : ''),
        currency: pick(['EUR', 'GBP', 'PLN', 'SEK', 'DKK', 'NOK', 'CZK', 'HUF', 'RON', 'CHF', 'USD'] as const, form.currency!, 'EUR'),
        referenceYear: year,
        analysis,
        meta: { warnings: imported.warnings, fteInterpretation: imported.fteInterpretation, skippedRows: imported.skipped.length, payBasis: options.payBasis },
      });
      return c.redirect(`/app/r/${row.id}`, 303);
    } catch (err) {
      if (err instanceof CsvError || err instanceof MappingError) return renderDashboard(c, err.message, form, 400);
      throw err;
    }
  });

  const notFound = (c: C) => c.html(<ErrorPage ctx={pageContext(c)} status={404} />, 404);

  app.get('/app/r/:id', (c) => {
    const row = getUserReport(db, c.get('user')!.id, c.req.param('id'));
    if (!row) return notFound(c);
    return c.html(<ReportPage ctx={pageContext(c)} row={row} shareUrl={row.share_id ? `${config.appUrl}/s/${row.share_id}` : undefined} />);
  });

  type Guard = { row: ReportRow; response?: undefined } | { response: Response | Promise<Response>; row?: undefined };

  function exportGuard(c: C): Guard {
    const user = c.get('user')!;
    const row = getUserReport(db, user.id, c.req.param('id') ?? '');
    if (!row) return { response: notFound(c) };
    if (!getPlan(user.plan).exports) return { response: c.redirect('/pricing') };
    return { row };
  }

  const safeName = (s: string) => s.replace(/[^\p{L}\p{N}]+/gu, '-').replace(/^-+|-+$/g, '').slice(0, 60) || 'report';

  app.get('/app/r/:id/report.md', (c) => {
    const g = exportGuard(c);
    if (g.response) return g.response;
    c.header('Content-Type', 'text/markdown; charset=utf-8');
    c.header('Content-Disposition', `attachment; filename="${safeName(g.row.title)}.md"`);
    return c.body(reportToMarkdown(g.row));
  });

  app.get('/app/r/:id/categories.csv', (c) => {
    const g = exportGuard(c);
    if (g.response) return g.response;
    c.header('Content-Type', 'text/csv; charset=utf-8');
    c.header('Content-Disposition', `attachment; filename="${safeName(g.row.title)}-categories.csv"`);
    return c.body(categoriesToCsv(g.row));
  });

  app.post('/app/r/:id/share', async (c) => {
    const user = c.get('user')!;
    const id = c.req.param('id');
    if (!getUserReport(db, user.id, id)) return notFound(c);
    if (!getPlan(user.plan).shareLinks) return c.redirect('/pricing');
    setSharing(db, user.id, id, field(await c.req.parseBody(), 'enabled') === '1');
    return c.redirect(`/app/r/${id}`, 303);
  });

  app.post('/app/r/:id/delete', (c) => {
    deleteReport(db, c.get('user')!.id, c.req.param('id'));
    return c.redirect('/app?deleted=1', 303);
  });

  function letterGuard(c: C): Guard {
    const user = c.get('user')!;
    const row = getUserReport(db, user.id, c.req.param('id') ?? '');
    if (!row) return { response: notFound(c) };
    if (!getPlan(user.plan).infoLetters) return { response: c.redirect('/pricing') };
    return { row };
  }

  app.get('/app/r/:id/letter', (c) => {
    const g = letterGuard(c);
    return g.response ?? c.html(<LetterPage ctx={pageContext(c)} row={g.row} />);
  });

  app.post('/app/r/:id/letter', async (c) => {
    const g = letterGuard(c);
    if (g.response) return g.response;
    const body = await c.req.parseBody();
    const form = Object.fromEntries(['employeeName', 'category', 'individualPay', 'organisation'].map((k) => [k, field(body, k).trim().slice(0, 200)]));
    const pay = form.individualPay ? parseNumber(form.individualPay) : undefined;
    if (!form.employeeName) return c.html(<LetterPage ctx={pageContext(c)} row={g.row} form={form} error="Enter the employee’s name." />, 400);
    if (form.individualPay && !Number.isFinite(pay)) return c.html(<LetterPage ctx={pageContext(c)} row={g.row} form={form} error="Pay must be a number." />, 400);
    const result = buildInfoResponse(parseAnalysis(g.row), {
      organisation: form.organisation || g.row.organisation || 'Your employer',
      employeeName: form.employeeName,
      category: form.category ?? '',
      individualPay: pay,
      currency: g.row.currency,
      date: new Date().toISOString().slice(0, 10),
    });
    return c.html(<LetterPage ctx={pageContext(c)} row={g.row} form={form} result={result} />);
  });

  app.get('/s/:shareId', (c) => {
    const row = getSharedReport(db, c.req.param('shareId'));
    if (!row) return notFound(c);
    const owner = db.prepare('SELECT plan FROM users WHERE id = ?').get(row.user_id) as { plan: PlanId } | undefined;
    return c.html(<SharedPage ctx={pageContext(c)} row={row} whiteLabel={getPlan(owner?.plan ?? 'free').partner} />);
  });

  // --- account & billing --------------------------------------------------------------

  function renderAccount(c: C, notice?: string, error?: string, status: 200 | 400 | 502 = 200) {
    return c.html(<AccountPage ctx={pageContext(c)} reportCount={countReports(db, c.get('user')!.id)} billingEnabled={billing.enabled} notice={notice} error={error} />, status);
  }

  app.get('/app/account', (c) => {
    const notices: Record<string, string> = { success: 'Subscription active — thank you.', pending: 'Payment received. Your plan will update in a moment.' };
    return renderAccount(c, notices[c.req.query('checkout') ?? ''] ?? (c.req.query('password') === 'changed' ? 'Password changed.' : undefined));
  });

  app.post('/app/account/password', async (c) => {
    const user = c.get('user')!;
    const body = await c.req.parseBody();
    const password = field(body, 'password');
    if (!(await verifyPassword(field(body, 'current'), user.password_hash))) return renderAccount(c, undefined, 'Current password is wrong.', 400);
    if (password.length < MIN_PASSWORD) return renderAccount(c, undefined, `Use at least ${MIN_PASSWORD} characters.`, 400);
    await setPassword(db, user.id, password);
    deleteUserSessions(db, user.id);
    startSession(c, user.id);
    return c.redirect('/app/account?password=changed', 303);
  });

  app.post('/app/account/delete', async (c) => {
    const user = c.get('user')!;
    if (field(await c.req.parseBody(), 'confirm') !== 'DELETE') return renderAccount(c, undefined, 'Type DELETE to confirm.', 400);
    try {
      await billing.cancelImmediately(user);
    } catch (err) {
      console.error('[billing] cancel on delete failed:', err);
      return renderAccount(c, undefined, 'Could not cancel the subscription. Try again or contact support.', 502);
    }
    db.prepare('DELETE FROM users WHERE id = ?').run(user.id);
    deleteCookie(c, SESSION_COOKIE, { path: '/' });
    return c.redirect('/', 303);
  });

  app.get('/billing/checkout', async (c) => {
    const user = c.get('user');
    const plan = c.req.query('plan') ?? '';
    if (!user) return c.redirect(`/signup?next=${encodeURIComponent(`/billing/checkout?plan=${plan}`)}`);
    if (!isPaidPlan(plan) || !billing.isPlanAvailable(plan)) return c.redirect('/pricing');
    return c.redirect(isPaidPlan(user.plan) ? await billing.portalUrl(user) : await billing.checkoutUrl(user, plan), 303);
  });

  app.post('/billing/portal', requireUser, async (c) => {
    if (!billing.enabled) return c.redirect('/app/account');
    return c.redirect(await billing.portalUrl(c.get('user')!), 303);
  });

  app.get('/billing/success', requireUser, async (c) => {
    const sessionId = c.req.query('session_id');
    let synced = false;
    if (sessionId) {
      try {
        synced = await billing.syncCheckoutSession(c.get('user')!, sessionId);
      } catch (err) {
        console.error('[billing] checkout sync failed (the webhook will catch up):', err);
      }
    }
    return c.redirect(`/app/account?checkout=${synced ? 'success' : 'pending'}`);
  });

  // --- admin ---------------------------------------------------------------------------

  app.get('/admin', requireUser, (c) => {
    if (!isAdmin(c.get('user'))) return notFound(c);
    const byPlan = { free: 0, team: 0, business: 0, partner: 0 } as Record<PlanId, number>;
    for (const r of db.prepare("SELECT plan, COUNT(*) AS n FROM users GROUP BY plan").all() as { plan: PlanId; n: number }[]) byPlan[r.plan] = r.n;
    const count = (sql: string, ...args: number[]) => (db.prepare(sql).get(...args) as { n: number }).n;
    const mrr = (Object.keys(byPlan) as PlanId[]).reduce((sum, id) => sum + byPlan[id] * PLANS[id].price, 0);
    return c.html(
      <AdminPage ctx={pageContext(c)} stats={{
        users: count('SELECT COUNT(*) AS n FROM users'), byPlan, mrr,
        reports: count('SELECT COUNT(*) AS n FROM reports'),
        signups7d: count('SELECT COUNT(*) AS n FROM users WHERE created_at > ?', Math.floor(Date.now() / 1000) - 7 * 86400),
      }} />,
    );
  });

  app.notFound((c) => notFound(c));
  app.onError((err, c) => {
    if (err instanceof HTTPException) return err.getResponse();
    console.error(`[http] ${c.req.method} ${c.req.path}:`, err instanceof Error ? err.message : 'unknown error');
    return c.html(<ErrorPage ctx={pageContext(c)} status={500} />, 500);
  });

  return app;
}
