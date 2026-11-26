import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { getUserByEmail } from '../src/auth.js';
import { sampleCsv } from '../src/sample.js';
import { Client, createTestApp } from './helpers.js';

const setPlan = (t: ReturnType<typeof createTestApp>, email: string, plan: string) =>
  t.db.prepare('UPDATE users SET plan = ? WHERE email = ?').run(plan, email);

async function reportIdFrom(res: Response): Promise<string> {
  assert.equal(res.status, 303, await res.clone().text());
  const location = res.headers.get('location')!;
  assert.match(location, /^\/app\/r\/[\w-]+$/);
  return location.split('/').pop()!;
}

describe('public pages and free tools', () => {
  const t = createTestApp();
  const client = new Client(t.app);

  it('serves the landing page with real numbers from the demo company', async () => {
    const res = await client.get('/');
    assert.equal(res.status, 200);
    const html = await res.text();
    assert.match(html, /Pay transparency compliance/);
    assert.match(html, /25\.8%/);
    assert.match(html, /G3 Senior Specialist/);
    assert.match(res.headers.get('content-security-policy') ?? '', /default-src 'self'/);
  });

  it('serves pricing, legal, healthz, sitemap and the sample file', async () => {
    for (const path of ['/pricing', '/terms', '/privacy', '/healthz', '/sitemap.xml', '/robots.txt', '/styles.css', '/app.js']) {
      assert.equal((await client.get(path)).status, 200, path);
    }
    const sample = await client.get('/sample.csv');
    assert.match(sample.headers.get('content-disposition') ?? '', /paylens-sample\.csv/);
    assert.match(await sample.text(), /^employee_id,gender,job_grade/);
  });

  it('checks a job ad without an account', async () => {
    const res = await client.post('/tools/job-ad-checker', { text: 'Salesman wanted for our busy team. You will sell with experience and skills. Apply today with your current salary.' });
    const html = await res.text();
    assert.equal(res.status, 200);
    assert.match(html, /No pay or pay range found/);
    assert.match(html, /Pay-history question/);
    assert.match(html, /Gendered job title/);
  });

  it('rejects a trivially short ad', async () => {
    assert.equal((await client.post('/tools/job-ad-checker', { text: 'hi' })).status, 400);
  });

  it('shows obligations by headcount', async () => {
    const small = await (await client.get('/tools/applicability?employees=60')).text();
    assert.match(small, /no gender pay gap reporting duty/);
    const big = await (await client.get('/tools/applicability?employees=300')).text();
    assert.match(big, /7 June 2027/);
    assert.match(big, /every year/);
  });

  it('protects /app and admin', async () => {
    assert.equal((await client.get('/app')).headers.get('location'), '/login?next=%2Fapp');
    assert.equal((await client.get('/admin')).status, 302);
  });
});

describe('auth', () => {
  it('signs up, logs out, logs in, rejects bad credentials and resets passwords', async () => {
    const t = createTestApp();
    const c = new Client(t.app);
    await c.signup('Anna@Example.com');
    assert.ok(c.hasCookie('pl_session'));
    assert.equal(getUserByEmail(t.db, 'anna@example.com')!.plan, 'free');
    assert.equal((await c.get('/app')).status, 200);

    await c.post('/logout');
    assert.equal((await c.get('/app')).status, 302);
    assert.equal((await c.post('/login', { email: 'anna@example.com', password: 'wrong wrong' })).status, 401);
    assert.equal((await c.post('/login', { email: 'anna@example.com', password: 'correct horse battery' })).status, 303);

    assert.equal((await new Client(t.app).post('/signup', { email: 'anna@example.com', password: 'another password' })).status, 409);
    assert.equal((await new Client(t.app).post('/signup', { email: 'nope', password: 'another password' })).status, 400);

    const other = new Client(t.app);
    await other.post('/forgot', { email: 'anna@example.com' });
    const link = t.emails[0]!.text.match(/\/reset\/([\w-]+)/)![1]!;
    assert.equal((await other.post(`/reset/${link}`, { password: 'brand new password' })).status, 303);
    assert.equal((await new Client(t.app).post('/login', { email: 'anna@example.com', password: 'brand new password' })).status, 303);
    assert.equal((await other.post(`/reset/${link}`, { password: 'again again again' })).status, 400);
  });

  it('rejects cross-origin form posts', async () => {
    const t = createTestApp();
    const res = await t.app.request(`http://localhost:3000/signup`, {
      method: 'POST',
      headers: { 'content-type': 'application/x-www-form-urlencoded', origin: 'https://evil.example' },
      body: 'email=a@b.co&password=password123',
    });
    assert.equal(res.status, 403);
  });
});

describe('analysis flow', () => {
  it('analyses the sample company on the free plan and shows the verdict', async () => {
    const t = createTestApp();
    const c = new Client(t.app);
    await c.signup('hr@example.com');
    const id = await reportIdFrom(await c.upload('/app/reports', { sample: '1' }));
    const html = await (await c.get(`/app/r/${id}`)).text();
    assert.match(html, /2 categories have a pay gap of 5% or more/);
    assert.match(html, /G3 Senior Specialist/);
    assert.match(html, /Where the gap comes from/);
    assert.match(html, /Pay quartiles/);
    assert.match(html, /too few workers/); // G5 Director has two women
  });

  it('analyses an uploaded German semicolon file with decimal commas', async () => {
    const t = createTestApp();
    const c = new Client(t.app);
    await c.signup('hr@example.com');
    const rows = ['Personalnummer;Geschlecht;Entgeltgruppe;Bruttogehalt;Prämie;Beschäftigungsgrad'];
    for (let i = 0; i < 4; i++) rows.push(`${i};weiblich;E9;"${(48000 + i * 100).toLocaleString('de-DE')},00";"1.000,50";100`, `${i + 10};männlich;E9;"${(52000 + i * 100).toLocaleString('de-DE')},00";"1.500,00";100`);
    const id = await reportIdFrom(await c.upload('/app/reports', { title: 'DE test', currency: 'EUR' }, rows.join('\n')));
    const html = await (await c.get(`/app/r/${id}`)).text();
    assert.match(html, /E9/);
    assert.match(html, /8 workers analysed|8 workers/);
  });

  it('never stores individual rows, names or extreme salaries', async () => {
    const t = createTestApp();
    const c = new Client(t.app);
    await c.signup('hr@example.com');
    const salaries = [31337, 40211, 52977, 35003, 47419, 61231, 38873, 55509];
    const csv = ['id,gender,grade,salary', ...salaries.map((s, i) => `SECRET-ID-${i},${i % 2 ? 'F' : 'M'},A,${s}`)].join('\n');
    await reportIdFrom(await c.upload('/app/reports', { title: 'privacy' }, csv));
    const dump = JSON.stringify(t.db.prepare('SELECT * FROM reports').all());
    assert.ok(!dump.includes('SECRET-ID'));
    for (const s of salaries) assert.ok(!dump.includes(String(s)), `raw salary ${s} leaked into the database`);
  });

  it('explains data problems instead of crashing', async () => {
    const t = createTestApp();
    const c = new Client(t.app);
    await c.signup('hr@example.com');
    let res = await c.upload('/app/reports', {}, 'name,age\nA,30\n');
    assert.equal(res.status, 400);
    assert.match(await res.text(), /gender\/sex column/);
    res = await c.upload('/app/reports', {}, 'just one line');
    assert.equal(res.status, 400);
    res = await c.upload('/app/reports', {});
    assert.equal(res.status, 400);
  });

  it('enforces the free plan limits', async () => {
    const t = createTestApp();
    const c = new Client(t.app);
    await c.signup('hr@example.com');
    const big = ['gender,salary', ...Array.from({ length: 150 }, (_, i) => `${i % 2 ? 'F' : 'M'},${40000 + i}`)].join('\n');
    const tooBig = await c.upload('/app/reports', {}, big);
    assert.equal(tooBig.status, 402);
    assert.match(await tooBig.text(), /up to 100/);

    await reportIdFrom(await c.upload('/app/reports', { sample: '1' }));
    const second = await c.upload('/app/reports', { sample: '1' });
    assert.equal(second.status, 402);
    assert.match(await second.text(), /holds 1 report/);
  });

  it('keeps reports private to their owner', async () => {
    const t = createTestApp();
    const a = new Client(t.app);
    const b = new Client(t.app);
    await a.signup('a@example.com');
    await b.signup('b@example.com');
    const id = await reportIdFrom(await a.upload('/app/reports', { sample: '1' }));
    assert.equal((await b.get(`/app/r/${id}`)).status, 404);
    assert.equal((await b.post(`/app/r/${id}/delete`)).status, 303);
    assert.equal((await a.get(`/app/r/${id}`)).status, 200);
  });
});

describe('paid features', () => {
  it('locks exports, sharing and letters on the free plan', async () => {
    const t = createTestApp();
    const c = new Client(t.app);
    await c.signup('hr@example.com');
    const id = await reportIdFrom(await c.upload('/app/reports', { sample: '1' }));
    for (const path of [`/app/r/${id}/report.md`, `/app/r/${id}/categories.csv`, `/app/r/${id}/letter`]) {
      assert.equal((await c.get(path)).headers.get('location'), '/pricing', path);
    }
    assert.equal((await c.post(`/app/r/${id}/share`, { enabled: '1' })).headers.get('location'), '/pricing');
  });

  it('exports, shares and writes letters on Business; Partner shares white-label', async () => {
    const t = createTestApp();
    const c = new Client(t.app);
    await c.signup('hr@example.com');
    setPlan(t, 'hr@example.com', 'business');
    const id = await reportIdFrom(await c.upload('/app/reports', { sample: '1', organisation: 'Acme GmbH', title: 'FY26' }));

    const md = await c.get(`/app/r/${id}/report.md`);
    assert.equal(md.status, 200);
    const mdText = await md.text();
    assert.match(mdText, /# Gender pay gap report — Acme GmbH/);
    assert.match(mdText, /Joint pay assessment \(Article 10\)/);
    assert.match(mdText, /\*\*G3 Senior Specialist, G4 Team Lead\*\*/);

    const csv = await (await c.get(`/app/r/${id}/categories.csv`)).text();
    assert.match(csv, /^category,women,men/);
    assert.match(csv, /G3 Senior Specialist,17,20/);

    await c.post(`/app/r/${id}/share`, { enabled: '1' });
    const shareId = (await (await c.get(`/app/r/${id}`)).text()).match(/\/s\/([\w-]+)/)![1]!;
    const shared = new Client(t.app);
    const shareHtml = await (await shared.get(`/s/${shareId}`)).text();
    assert.match(shareHtml, /prepared with PayLens/);
    assert.match(shareHtml, /Acme GmbH/);
    await c.post(`/app/r/${id}/share`, { enabled: '0' });
    assert.equal((await shared.get(`/s/${shareId}`)).status, 404);

    const letter = await c.post(`/app/r/${id}/letter`, { employeeName: 'Jana Novak', category: 'G2 Specialist', individualPay: '47.000', organisation: 'Acme GmbH' });
    const letterHtml = await letter.text();
    assert.match(letterHtml, /Dear Jana Novak/);
    assert.match(letterHtml, /EUR 47,000/);
    assert.match(letterHtml, /Women \(28 workers\)/);
    const suppressed = await (await c.post(`/app/r/${id}/letter`, { employeeName: 'X', category: 'G5 Director' })).text();
    assert.match(suppressed, /Fewer than 3 women or men/);

    setPlan(t, 'hr@example.com', 'partner');
    await c.post(`/app/r/${id}/share`, { enabled: '1' });
    const partnerShare = (await (await c.get(`/app/r/${id}`)).text()).match(/\/s\/([\w-]+)/)![1]!;
    const whiteLabel = await (await shared.get(`/s/${partnerShare}`)).text();
    assert.ok(!/PayLens/.test(whiteLabel.replace(/<script[\s\S]*?<\/script>/g, '')), 'white-label page must not mention PayLens');
  });

  it('counts MRR in the admin page', async () => {
    const t = createTestApp();
    const admin = new Client(t.app);
    await admin.signup('admin@example.com');
    const biz = new Client(t.app);
    await biz.signup('b@example.com');
    setPlan(t, 'b@example.com', 'business');
    setPlan(t, 'admin@example.com', 'partner');
    const html = await (await admin.get('/admin')).text();
    assert.match(html, /€1,598/);
    assert.equal((await biz.get('/admin')).status, 404);
  });
});
