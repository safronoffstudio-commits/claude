import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import Stripe from 'stripe';
import { getUserByEmail } from '../src/auth.js';
import { Client, createTestApp, WEBHOOK_SECRET } from './helpers.js';

const STRIPE_ENV = {
  STRIPE_SECRET_KEY: 'sk_test_dummy',
  STRIPE_WEBHOOK_SECRET: WEBHOOK_SECRET,
  STRIPE_PRICE_TEAM: 'price_team',
  STRIPE_PRICE_BUSINESS: 'price_business',
  STRIPE_PRICE_PARTNER: 'price_partner',
};

function subscription(overrides: Record<string, unknown> = {}, price = 'price_business'): Stripe.Subscription {
  return {
    id: 'sub_1', object: 'subscription', customer: 'cus_1', status: 'active', cancel_at_period_end: false, cancel_at: null, metadata: {},
    items: { object: 'list', data: [{ id: 'si_1', price: { id: price }, current_period_start: 1_700_000_000, current_period_end: 1_702_592_000 }] },
    ...overrides,
  } as unknown as Stripe.Subscription;
}

function setup() {
  const state = { subscriptions: new Map<string, Stripe.Subscription>(), calls: [] as string[] };
  const stripe = new Stripe('sk_test_dummy');
  Object.assign(stripe.customers, { create: async () => { state.calls.push('customers.create'); return { id: 'cus_1' }; } });
  Object.assign(stripe.checkout.sessions, {
    create: async (params: Stripe.Checkout.SessionCreateParams) => { state.calls.push(`checkout:${params.line_items?.[0]?.price}`); return { url: 'https://checkout.stripe.com/c/pay/cs_test_1' }; },
    retrieve: async () => ({ id: 'cs_test_1', customer: 'cus_1', subscription: 'sub_1', status: 'complete' }),
  });
  Object.assign(stripe.billingPortal.sessions, { create: async () => ({ url: 'https://billing.stripe.com/p/session/test_1' }) });
  Object.assign(stripe.subscriptions, {
    retrieve: async (id: string) => { const s = state.subscriptions.get(id); if (!s) throw new Error('no sub'); return s; },
    cancel: async (id: string) => { state.calls.push(`cancel:${id}`); return { id }; },
  });
  return { ...createTestApp({ env: STRIPE_ENV, stripe }), state };
}

async function webhook(t: ReturnType<typeof setup>, id: string, type: string, object: unknown, secret = WEBHOOK_SECRET) {
  const payload = JSON.stringify({ id, object: 'event', type, data: { object } });
  const signature = t.stripe.webhooks.generateTestHeaderString({ payload, secret });
  return t.app.request('http://localhost:3000/stripe/webhook', { method: 'POST', headers: { 'content-type': 'application/json', 'stripe-signature': signature }, body: payload });
}

describe('billing', () => {
  it('offers only plans that have a price configured', async () => {
    const t = setup();
    const html = await (await new Client(t.app).get('/pricing')).text();
    assert.match(html, /Choose Business/);
    assert.match(html, /Choose Partner/);
    const bare = createTestApp();
    assert.match(await (await new Client(bare.app).get('/pricing')).text(), /Checkout is not enabled/);
  });

  it('sends a free user to Checkout, applies the subscription on return, and unlocks the plan', async () => {
    const t = setup();
    const c = new Client(t.app);
    await c.signup('buyer@example.com');
    const res = await c.get('/billing/checkout?plan=business');
    assert.equal(res.headers.get('location'), 'https://checkout.stripe.com/c/pay/cs_test_1');
    assert.deepEqual(t.state.calls, ['customers.create', 'checkout:price_business']);

    t.state.subscriptions.set('sub_1', subscription());
    assert.equal((await c.get('/billing/success?session_id=cs_test_1')).headers.get('location'), '/app/account?checkout=success');
    assert.equal(getUserByEmail(t.db, 'buyer@example.com')!.plan, 'business');
  });

  it('asks anonymous visitors to sign up and keeps the chosen plan', async () => {
    const res = await new Client(setup().app).get('/billing/checkout?plan=partner');
    assert.equal(res.headers.get('location'), '/signup?next=%2Fbilling%2Fcheckout%3Fplan%3Dpartner');
  });

  it('follows upgrades, cancellations and deletions from webhooks, and ignores replays and bad signatures', async () => {
    const t = setup();
    const c = new Client(t.app);
    await c.signup('buyer@example.com');
    await c.get('/billing/checkout?plan=team');
    t.state.subscriptions.set('sub_1', subscription({}, 'price_team'));
    assert.equal(await (await webhook(t, 'evt_1', 'customer.subscription.created', { id: 'sub_1' })).json().then((j) => (j as { result: string }).result), 'processed');
    assert.equal(getUserByEmail(t.db, 'buyer@example.com')!.plan, 'team');

    t.state.subscriptions.set('sub_1', subscription({}, 'price_partner'));
    await webhook(t, 'evt_2', 'customer.subscription.updated', { id: 'sub_1' });
    assert.equal(getUserByEmail(t.db, 'buyer@example.com')!.plan, 'partner');
    assert.equal(await (await webhook(t, 'evt_2', 'customer.subscription.updated', { id: 'sub_1' })).json().then((j) => (j as { result: string }).result), 'duplicate');

    t.state.subscriptions.set('sub_1', subscription({ cancel_at_period_end: true }, 'price_partner'));
    await webhook(t, 'evt_3', 'customer.subscription.updated', { id: 'sub_1' });
    assert.equal(getUserByEmail(t.db, 'buyer@example.com')!.cancel_at_period_end, 1);

    assert.equal((await webhook(t, 'evt_bad', 'customer.subscription.updated', { id: 'sub_1' }, 'whsec_wrong')).status, 400);

    t.state.subscriptions.set('sub_1', subscription({ status: 'canceled' }, 'price_partner'));
    await webhook(t, 'evt_4', 'customer.subscription.deleted', { id: 'sub_1' });
    assert.equal(getUserByEmail(t.db, 'buyer@example.com')!.plan, 'free');
  });

  it('cancels the subscription when the account is deleted', async () => {
    const t = setup();
    const c = new Client(t.app);
    await c.signup('buyer@example.com');
    await c.get('/billing/checkout?plan=business');
    t.state.subscriptions.set('sub_1', subscription());
    await c.get('/billing/success?session_id=cs_test_1');
    assert.equal((await c.post('/app/account/delete', { confirm: 'DELETE' })).status, 303);
    assert.ok(t.state.calls.includes('cancel:sub_1'));
    assert.equal(getUserByEmail(t.db, 'buyer@example.com'), undefined);
  });
});
