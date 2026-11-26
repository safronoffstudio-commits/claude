export interface Config {
  env: 'development' | 'production' | 'test';
  port: number;
  appUrl: string;
  secureCookies: boolean;
  databasePath: string;
  trustProxy: boolean;
  adminEmails: string[];
  stripe: {
    secretKey: string | undefined;
    webhookSecret: string | undefined;
    prices: { team?: string; business?: string; partner?: string };
  };
  email: { resendApiKey: string | undefined; from: string };
}

function str(env: NodeJS.ProcessEnv, key: string): string | undefined {
  const value = env[key]?.trim();
  return value ? value : undefined;
}

export function loadConfig(env: NodeJS.ProcessEnv = process.env): Config {
  const nodeEnv = env.NODE_ENV === 'production' ? 'production' : env.NODE_ENV === 'test' ? 'test' : 'development';
  const port = Number(env.PORT ?? 3000);
  const appUrl = (str(env, 'APP_URL') ?? `http://localhost:${port}`).replace(/\/+$/, '');
  const config: Config = {
    env: nodeEnv,
    port,
    appUrl,
    secureCookies: appUrl.startsWith('https://'),
    databasePath: str(env, 'DATABASE_PATH') ?? './data/paylens.db',
    trustProxy: env.TRUST_PROXY === '1',
    adminEmails: (str(env, 'ADMIN_EMAILS') ?? '').split(',').map((e) => e.trim().toLowerCase()).filter(Boolean),
    stripe: {
      secretKey: str(env, 'STRIPE_SECRET_KEY'),
      webhookSecret: str(env, 'STRIPE_WEBHOOK_SECRET'),
      prices: { team: str(env, 'STRIPE_PRICE_TEAM'), business: str(env, 'STRIPE_PRICE_BUSINESS'), partner: str(env, 'STRIPE_PRICE_PARTNER') },
    },
    email: { resendApiKey: str(env, 'RESEND_API_KEY'), from: str(env, 'EMAIL_FROM') ?? 'PayLens <hello@paylens.app>' },
  };
  if (config.env === 'production' && !str(env, 'APP_URL')) throw new Error('APP_URL is required in production');
  return config;
}
