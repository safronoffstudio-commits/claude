import type { FC } from 'hono/jsx';
import { Alert, Layout, type PageContext } from './ui.js';

const Shell: FC<{ ctx: PageContext; title: string; subtitle?: string; children?: any }> = ({ ctx, title, subtitle, children }) => (
  <Layout ctx={ctx} title={title} noindex>
    <section class="page">
      <div class="narrow" style="width:min(440px,100% - 40px)">
        <h1 style="font-size:1.9rem">{title}</h1>
        {subtitle && <p class="muted">{subtitle}</p>}
        <div class="card">{children}</div>
      </div>
    </section>
  </Layout>
);

export const SignupPage: FC<{ ctx: PageContext; error?: string; email?: string; next?: string }> = ({ ctx, error, email, next }) => (
  <Shell ctx={ctx} title="Create your account" subtitle="Free plan, no credit card.">
    {error && <Alert kind="error">{error}</Alert>}
    <form method="post" action="/signup">
      <input type="hidden" name="next" value={next ?? ''} />
      <div class="field"><label for="email">Work email</label><input id="email" type="email" name="email" autocomplete="email" required value={email ?? ''} /></div>
      <div class="field"><label for="password">Password</label><input id="password" type="password" name="password" autocomplete="new-password" minlength={8} required /><small>At least 8 characters.</small></div>
      <button class="btn btn--primary" style="width:100%" type="submit">Create account</button>
    </form>
    <p class="muted small" style="margin:14px 0 0">Already registered? <a href="/login">Log in</a></p>
  </Shell>
);

export const LoginPage: FC<{ ctx: PageContext; error?: string; email?: string; next?: string; notice?: string }> = ({ ctx, error, email, next, notice }) => (
  <Shell ctx={ctx} title="Log in">
    {notice && <Alert kind="success">{notice}</Alert>}
    {error && <Alert kind="error">{error}</Alert>}
    <form method="post" action="/login">
      <input type="hidden" name="next" value={next ?? ''} />
      <div class="field"><label for="email">Email</label><input id="email" type="email" name="email" autocomplete="email" required value={email ?? ''} /></div>
      <div class="field"><label for="password">Password</label><input id="password" type="password" name="password" autocomplete="current-password" required /></div>
      <button class="btn btn--primary" style="width:100%" type="submit">Log in</button>
    </form>
    <p class="muted small" style="margin:14px 0 0"><a href="/forgot">Forgot password?</a> · <a href="/signup">Create account</a></p>
  </Shell>
);

export const ForgotPage: FC<{ ctx: PageContext; sent?: boolean; error?: string }> = ({ ctx, sent, error }) => (
  <Shell ctx={ctx} title="Reset password">
    {sent && <Alert kind="success">If that address has an account, a reset link is on its way.</Alert>}
    {error && <Alert kind="error">{error}</Alert>}
    <form method="post" action="/forgot">
      <div class="field"><label for="email">Email</label><input id="email" type="email" name="email" required /></div>
      <button class="btn btn--primary" style="width:100%" type="submit">Send reset link</button>
    </form>
  </Shell>
);

export const ResetPage: FC<{ ctx: PageContext; token: string; valid: boolean; error?: string }> = ({ ctx, token, valid, error }) => (
  <Shell ctx={ctx} title="Choose a new password">
    {!valid ? (
      <Alert kind="error">This reset link is invalid or has expired. <a href="/forgot">Request a new one</a>.</Alert>
    ) : (
      <>
        {error && <Alert kind="error">{error}</Alert>}
        <form method="post" action={`/reset/${token}`}>
          <div class="field"><label for="password">New password</label><input id="password" type="password" name="password" autocomplete="new-password" minlength={8} required /></div>
          <button class="btn btn--primary" style="width:100%" type="submit">Save password</button>
        </form>
      </>
    )}
  </Shell>
);
