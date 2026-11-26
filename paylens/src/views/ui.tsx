import type { Child, FC, PropsWithChildren } from 'hono/jsx';
import type { UserRow } from '../db.js';

export interface PageContext {
  user: UserRow | null;
  isAdmin: boolean;
  appUrl: string;
  path: string;
  assetVersion: string;
}

interface LayoutProps {
  ctx: PageContext;
  title?: string;
  description?: string;
  noindex?: boolean;
  head?: Child;
  /** No site header/footer (white-label share pages). */
  bare?: boolean;
  brand?: string;
}

export const Logo: FC<{ name?: string }> = ({ name = 'PayLens' }) => (
  <span class="logo">
    <svg viewBox="0 0 32 32" width="26" height="26" aria-hidden="true">
      <rect width="32" height="32" rx="8" fill="currentColor" />
      <rect x="7" y="17" width="4.5" height="8" rx="1.2" fill="#fff" />
      <rect x="13.75" y="11" width="4.5" height="14" rx="1.2" fill="#fff" opacity=".85" />
      <rect x="20.5" y="6" width="4.5" height="19" rx="1.2" fill="#fff" opacity=".6" />
    </svg>
    {name}
  </span>
);

const Header: FC<{ ctx: PageContext }> = ({ ctx }) => (
  <header class="site-header">
    <div class="container site-header__inner">
      <a href={ctx.user ? '/app' : '/'} aria-label="PayLens">
        <Logo />
      </a>
      <nav class="site-nav" aria-label="Main">
        <a href="/tools/job-ad-checker" class="hide-sm">Job-ad checker</a>
        <a href="/tools/applicability" class="hide-sm">Does it apply to me?</a>
        <a href="/pricing">Pricing</a>
        {ctx.user ? (
          <>
            <a href="/app">Reports</a>
            <a href="/app/account">Account</a>
            {ctx.isAdmin && <a href="/admin">Admin</a>}
            <form method="post" action="/logout" class="inline-form">
              <button type="submit" class="link-button">Log out</button>
            </form>
          </>
        ) : (
          <>
            <a href="/login">Log in</a>
            <a href="/signup" class="btn btn--primary btn--sm">Start free</a>
          </>
        )}
      </nav>
    </div>
  </header>
);

const Footer: FC = () => (
  <footer class="site-footer">
    <div class="container site-footer__inner">
      <div>
        <Logo />
        <p class="muted small" style="max-width: 36ch; margin-top: 10px;">Pay transparency compliance for EU employers. Your employee rows are processed in memory and never stored.</p>
      </div>
      <nav class="site-footer__links" aria-label="Footer">
        <a href="/pricing">Pricing</a>
        <a href="/tools/job-ad-checker">Job-ad checker</a>
        <a href="/tools/applicability">Does it apply to me?</a>
        <a href="/terms">Terms</a>
        <a href="/privacy">Privacy</a>
      </nav>
    </div>
    <div class="container muted small">© {new Date().getFullYear()} PayLens. Not legal advice — confirm deadlines and formats against your national transposition of Directive (EU) 2023/970.</div>
  </footer>
);

export const Layout: FC<PropsWithChildren<LayoutProps>> = ({ ctx, title, description, noindex, head, bare, brand, children }) => {
  const name = brand ?? 'PayLens';
  const fullTitle = title ? `${title} · ${name}` : 'PayLens — EU pay transparency compliance in minutes';
  const desc = description ?? 'Upload a payroll CSV and get the Article 9 gender pay gap report, the 5% joint-assessment check, job-ad compliance and employee pay-information letters. Rows are never stored.';
  const v = ctx.assetVersion;
  return (
    <html lang="en">
      <head>
        <meta charset="utf-8" />
        <meta name="viewport" content="width=device-width, initial-scale=1" />
        <title>{fullTitle}</title>
        <meta name="description" content={desc} />
        {noindex && <meta name="robots" content="noindex" />}
        <meta property="og:type" content="website" />
        <meta property="og:site_name" content={name} />
        <meta property="og:title" content={fullTitle} />
        <meta property="og:description" content={desc} />
        <meta property="og:url" content={`${ctx.appUrl}${ctx.path}`} />
        <meta name="twitter:card" content="summary" />
        <link rel="canonical" href={`${ctx.appUrl}${ctx.path.split('?')[0]}`} />
        <meta name="theme-color" content="#3b3bd9" />
        <link rel="icon" href="/favicon.svg" type="image/svg+xml" />
        <link rel="stylesheet" href={`/styles.css?v=${v}`} />
        <script src={`/app.js?v=${v}`} defer></script>
        {head}
      </head>
      <body>
        {!bare && <Header ctx={ctx} />}
        <main id="main">{children}</main>
        {!bare && <Footer />}
      </body>
    </html>
  );
};

export const Alert: FC<PropsWithChildren<{ kind?: 'error' | 'success' | 'info' | 'warning' }>> = ({ kind = 'info', children }) => (
  <div class={`alert alert--${kind}`} role={kind === 'error' ? 'alert' : 'status'}>
    {children}
  </div>
);

export const money = (n: number | null | undefined, currency: string): string =>
  n === null || n === undefined ? 'n/a' : `${currency} ${Math.round(n).toLocaleString('en-US')}`;

export const GapValue: FC<{ value: number | null }> = ({ value }) =>
  value === null ? (
    <span class="muted">n/a</span>
  ) : (
    <span class={value > 0.05 ? 'gap--pos' : value < -0.05 ? 'gap--neg' : 'gap--zero'}>{value > 0 ? '+' : ''}{value}%</span>
  );

export const SexBar: FC<{ f: number; m: number }> = ({ f, m }) => (
  <div class="bar" role="img" aria-label={`${f}% women, ${m}% men`}>
    <div class="bar__f" style={`width:${f}%`} />
    <div class="bar__m" style={`width:${m}%`} />
  </div>
);

/** Gap bar scaled so that the 5% line sits at 1/4 of the track (track = ±20%). */
export const GapBar: FC<{ value: number | null; threshold: number }> = ({ value, threshold }) => {
  const scale = 4 * threshold;
  const v = value === null ? 0 : Math.max(-scale, Math.min(scale, value));
  const width = (Math.abs(v) / scale) * 50;
  return (
    <div class="gapbar" role="img" aria-label={value === null ? 'no data' : `${value}% gap`}>
      <i class={v < 0 ? 'neg' : ''} style={`${v < 0 ? 'right' : 'left'}:50%;width:${width}%`} />
      <b style="left:50%" />
    </div>
  );
};
