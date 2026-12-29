// Real-browser end-to-end test of the lottery screens (Phase 3).
//
//   npm run test:browser
//
// Starts Vite pointed at a FAKE Supabase URL, opens installed Chrome/Edge via
// playwright-core with a fake admin session, and answers every Supabase request
// from an in-memory, fictional dataset. Nothing reaches a real project: any
// request to another *.supabase.co host fails the test.
// Covers: dashboard status + quick action, overview, confirmation, conducting,
// results search/filter/pagination, Excel export (file read back), history,
// read-only results page, and phone-width layout.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { createServer } from 'vite';
import { chromium } from 'playwright-core';
import readExcelFile from 'read-excel-file/node';

const ROOT = join(import.meta.dirname, '..', '..');
const FAKE_REF = 'lotterytestfake';
const FAKE_URL = `https://${FAKE_REF}.supabase.co`;
process.env.VITE_SUPABASE_URL = FAKE_URL; // process env overrides .env for Vite
process.env.VITE_SUPABASE_ANON_KEY = 'fake-anon-key-for-browser-tests';

const ADMIN = { id: '00000000-0000-4000-8000-0000000000aa', email: 'admin@example.org' };
const results = [];
const check = (name, ok, detail = '') => {
  results.push({ name, ok: Boolean(ok) });
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail ? `  — ${detail}` : ''}`);
};

// ------------------------------------------------------------------ fake data
const ist = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata' }).format(new Date());
const [YEAR, MONTH] = ist.split('-').map(Number);
const ELIGIBLE = { 1: 80, 2: 150, 3: 300 };
const state = { draw: null, selections: [], conductCalls: [] };

function makeDraw() {
  const now = new Date().toISOString();
  state.selections = Array.from({ length: 200 }, (_, i) => ({
    id: `s${i + 1}`,
    beneficiary_id: `b${i + 1}`,
    selection_order: i + 1,
    priority_category: i < 80 ? 1 : 2,
    beneficiary_code: `PRA-2026-${String(1000 + i).padStart(5, '0')}`,
    full_name_snapshot: i === 7 ? '=HYPERLINK("http://evil.example","x")' : `Fictional Woman ${i + 1}`,
    age_at_draw: i < 80 ? 30 + (i % 20) : 51 + (i % 15),
    selected_at: now,
    collection_status: i < 3 ? 'collected' : 'pending',
  }));
  state.draw = {
    id: 'draw-1', draw_year: YEAR, draw_month: MONTH, draw_status: 'completed', lottery_date: ist, conducted_at: now,
    conducted_by_email: ADMIN.email, target_count: 200, total_selected: 200, total_registered: 540,
    eligible_total: 530, eligible_priority_1: 80, eligible_priority_2: 150, eligible_priority_3: 300,
    selected_priority_1: 80, selected_priority_2: 120, selected_priority_3: 0,
    policy_version: '2026-12-provisional', results_sha256: 'ab'.repeat(32), shortfall: 0,
    pending_collections: 197, completed_collections: 3,
  };
}

function overview() {
  return {
    year: YEAR, month: MONTH, preview_date: ist, policy: { version: '2026-12-provisional' }, target: 200,
    total_registered: 540, eligible: { ...ELIGIBLE, total: 530 },
    expected: { 1: 80, 2: 120, 3: 0, total: 200, shortfall: 0 },
    draw: state.draw, month_allowed: true, can_conduct: !state.draw,
  };
}

function dashboard() {
  return {
    generated_for: ist,
    stats: { total_registered: 540, eligible: 530, selected_this_month: state.draw ? 200 : 0, pending_collection: state.draw ? 197 : 0, collected_this_month: state.draw ? 3 : 0, completed_distributions: 0 },
    current_lottery: { year: YEAR, month: MONTH, target: 200, draw: state.draw },
    monthly_registrations: [],
    monthly_distributions: [],
  };
}

const CORS = {
  'access-control-allow-origin': '*',
  'access-control-allow-headers': '*',
  'access-control-allow-methods': 'GET,POST,PATCH,DELETE,OPTIONS',
  'access-control-expose-headers': 'Content-Range',
};

function listResponse(route, rows, total = rows.length, offset = 0) {
  const accept = route.request().headers().accept ?? '';
  if (accept.includes('vnd.pgrst.object')) {
    return route.fulfill({ status: 200, headers: { ...CORS, 'content-type': 'application/json' }, body: JSON.stringify(rows[0] ?? null) });
  }
  const end = rows.length ? offset + rows.length - 1 : 0;
  return route.fulfill({
    status: 200,
    headers: { ...CORS, 'content-type': 'application/json', 'content-range': rows.length ? `${offset}-${end}/${total}` : `*/${total}` },
    body: JSON.stringify(rows),
  });
}

function selectionQuery(url) {
  const p = url.searchParams;
  let rows = state.selections.filter((s) => p.get('lottery_draw_id') === `eq.${state.draw?.id}`);
  const or = p.get('or');
  if (or) {
    const term = /ilike\.\*([^*]*)\*/.exec(or)?.[1]?.toLowerCase() ?? '';
    rows = rows.filter((s) => s.beneficiary_code.toLowerCase().includes(term) || s.full_name_snapshot.toLowerCase().includes(term));
  }
  const pr = p.get('priority_category');
  if (pr) rows = rows.filter((s) => `eq.${s.priority_category}` === pr);
  const offset = Number(p.get('offset') ?? 0);
  const limit = Number(p.get('limit') ?? rows.length);
  return { page: rows.slice(offset, offset + limit), total: rows.length, offset };
}

async function handleSupabase(route) {
  const request = route.request();
  const url = new URL(request.url());
  if (request.method() === 'OPTIONS') return route.fulfill({ status: 204, headers: CORS });
  const json = (body) => route.fulfill({ status: 200, headers: { ...CORS, 'content-type': 'application/json' }, body: JSON.stringify(body) });

  if (url.pathname === '/auth/v1/user') return json({ ...ADMIN, aud: 'authenticated', role: 'authenticated' });
  if (url.pathname.startsWith('/rest/v1/rpc/')) {
    const fn = url.pathname.split('/').pop();
    const body = request.postDataJSON() ?? {};
    if (fn === 'get_dashboard_summary') return json(dashboard());
    if (fn === 'get_lottery_overview') return json(overview());
    if (fn === 'conduct_monthly_lottery') {
      state.conductCalls.push(body);
      const replayed = Boolean(state.draw);
      if (!state.draw) makeDraw();
      return json({ draw_id: state.draw.id, replayed, total_selected: 200, selected: { 1: 80, 2: 120, 3: 0 }, shortfall: 0 });
    }
    return route.fulfill({ status: 404, headers: CORS, body: '{}' });
  }
  const table = url.pathname.replace('/rest/v1/', '');
  if (table === 'admin_users') return listResponse(route, [{ user_id: ADMIN.id }]);
  if (table === 'lottery_draw_summary') {
    const id = url.searchParams.get('id');
    const rows = state.draw && (!id || id === `eq.${state.draw.id}`) ? [state.draw] : [];
    return listResponse(route, rows);
  }
  if (table === 'lottery_draws') return listResponse(route, state.draw ? [state.draw] : []);
  if (table === 'lottery_selections') {
    const { page, total, offset } = selectionQuery(url);
    return listResponse(route, page, total, offset);
  }
  if (table === 'beneficiaries' || table === 'audit_logs') return listResponse(route, []);
  return route.fulfill({ status: 404, headers: CORS, body: '{}' });
}

function fakeJwt() {
  const b64 = (o) => Buffer.from(JSON.stringify(o)).toString('base64url');
  const exp = Math.floor(Date.now() / 1000) + 3600;
  return `${b64({ alg: 'HS256', typ: 'JWT' })}.${b64({ sub: ADMIN.id, email: ADMIN.email, role: 'authenticated', aud: 'authenticated', exp })}.sig`;
}

async function launch() {
  for (const channel of ['chrome', 'msedge']) {
    try {
      return await chromium.launch({ channel, headless: true });
    } catch {
      // try the next installed browser
    }
  }
  throw new Error('Google Chrome or Microsoft Edge must be installed to run browser tests.');
}

// ------------------------------------------------------------------ run
const server = await createServer({ root: ROOT, logLevel: 'error', server: { port: 5198, strictPort: false } });
await server.listen();
const base = server.resolvedUrls.local[0].replace(/\/$/, '');
const browser = await launch();
const context = await browser.newContext({ acceptDownloads: true, viewport: { width: 1280, height: 900 } });
const leaks = [];
await context.route('**/*', (route) => {
  const url = route.request().url();
  if (url.startsWith(FAKE_URL)) return handleSupabase(route);
  if (/supabase\.(co|in)/.test(url)) {
    leaks.push(url);
    return route.abort();
  }
  return route.continue();
});
const session = { access_token: fakeJwt(), refresh_token: 'fake-refresh', token_type: 'bearer', expires_in: 3600, expires_at: Math.floor(Date.now() / 1000) + 3600, user: { ...ADMIN, aud: 'authenticated', role: 'authenticated' } };
await context.addInitScript(([key, value]) => localStorage.setItem(key, value), [`sb-${FAKE_REF}-auth-token`, JSON.stringify(session)]);

const page = await context.newPage();
// Optional: LOTTERY_SCREENSHOTS=<folder> saves screenshots for visual review.
const shot = async (name) => process.env.LOTTERY_SCREENSHOTS && page.screenshot({ path: join(process.env.LOTTERY_SCREENSHOTS, `${name}.png`), fullPage: true });
page.setDefaultTimeout(20000);
const pageErrors = [];
page.on('pageerror', (e) => pageErrors.push(e.message));

try {
  // 1. Dashboard
  await page.goto(`${base}/dashboard`);
  const card = page.locator('section', { has: page.getByRole('heading', { name: "This month's lottery" }) });
  await card.getByText('Not conducted').waitFor();
  check('Dashboard shows this month as not conducted', true);
  await card.getByRole('link', { name: 'Conduct lottery' }).click();
  await page.waitForURL(`**/lottery?year=${YEAR}&month=${MONTH}`);
  check('Dashboard quick action opens the lottery for this month', true, new URL(page.url()).search);

  // 2. Overview
  await page.getByText('Expected breakdown', { exact: false }).waitFor();
  await shot('1-overview');
  const main = page.locator('main');
  const text = await main.innerText();
  check('Overview shows registered, eligible, target and expected totals', /540/.test(text) && /530/.test(text) && /200/.test(text));
  check('No shortfall warning when 530 are eligible', !/fewer than the target/.test(text));
  const cells = await page.locator('table').first().locator('tbody tr').evaluateAll((trs) =>
    trs.map((tr) => [...tr.querySelectorAll('td')].slice(1).map((td) => td.textContent.trim())),
  );
  check('Expected breakdown (eligible → selected): P1 80→80, P2 150→120, P3 300→0', JSON.stringify(cells) === JSON.stringify([['80', '80'], ['150', '120'], ['300', '0']]), JSON.stringify(cells));

  // 3. Conduct with confirmation
  await page.getByRole('button', { name: 'Conduct lottery' }).click();
  const dialog = page.getByRole('dialog');
  const confirm = dialog.getByRole('button', { name: 'Conduct lottery' });
  check('Confirmation modal requires acknowledgement', await confirm.isDisabled());
  await shot('2-confirm');
  await dialog.getByRole('checkbox').check();
  await confirm.click();
  await page.getByText('results are final').waitFor();
  check('Lottery conducted once with a request id', state.conductCalls.length === 1 && /^[0-9a-f-]{36}$/.test(state.conductCalls[0].p_request_id ?? ''), JSON.stringify(state.conductCalls[0]));
  check('Results summary shows 200 / 200 selected', (await main.innerText()).includes('200 / 200'));
  check('Conduct button is gone after the lottery', (await page.getByRole('button', { name: 'Conduct lottery' }).count()) === 0);

  // 4. Results: pagination, search, filter
  const rows = page.getByTestId('lottery-result-row');
  await rows.first().waitFor();
  check('First page shows 25 results', (await rows.count()) === 25, await page.getByText(/^Showing/).innerText());
  await page.getByRole('button', { name: 'Next', exact: true }).click();
  await page.getByText('Page 2 of 8').waitFor();
  check('Pagination moves to page 2 of 8', (await rows.first().innerText()).startsWith('26'));
  const search = page.getByRole('searchbox', { name: /Search selected women/ });
  await search.fill('PRA-2026-01004');
  await page.getByText('Showing 1–1 of 1').waitFor();
  check('Search by beneficiary ID finds one woman', (await rows.count()) === 1 && (await rows.first().innerText()).includes('Fictional Woman 5'));
  await search.fill('');
  await page.getByLabel('Filter by priority category').selectOption('2');
  await page.getByText('Showing 1–25 of 120').waitFor();
  check('Priority filter shows the 120 Priority 2 women', true);
  await page.getByLabel('Filter by priority category').selectOption('');

  // 5. Excel export
  const [download] = await Promise.all([page.waitForEvent('download'), page.getByRole('button', { name: 'Export Excel' }).click()]);
  const file = join(tmpdir(), `lottery-export-${Date.now()}.xlsx`);
  await download.saveAs(file);
  const book = await readExcelFile(readFileSync(file));
  const [header, ...data] = book[0].data;
  check('Export file name', download.suggestedFilename() === `prajoshanti-lottery-${YEAR}-${String(MONTH).padStart(2, '0')}.xlsx`, download.suggestedFilename());
  check('Export contains all 200 women in order', data.length === 200 && data.every((r, i) => r[0] === i + 1), `${data.length} rows`);
  check('Export columns are the lottery fields only', header.join('|') === 'Selection no.|Beneficiary ID|Beneficiary name|Age on lottery date|Priority category|Selection date|Ration collection status', header.join('|'));
  check('Export values match the results', data[4][1] === 'PRA-2026-01004' && data[4][2] === 'Fictional Woman 5' && data[0][6] === 'Collected' && data[100][4].startsWith('Priority 2'));
  check('A formula-like name is exported as plain text', data[7][2] === '=HYPERLINK("http://evil.example","x")');
  check('Export has no Aadhaar data', !/XXXX|aadhaar/i.test(JSON.stringify(book)));
  check('Export summary sheet', book[1]?.sheet === 'Summary' && JSON.stringify(book[1].data).includes('admin@example.org'));

  // 6. History and read-only results page
  await page.goto(`${base}/lottery/history`);
  const historyRow = page.getByTestId('lottery-history-row');
  await historyRow.first().waitFor();
  await shot('4-history');
  const historyText = await historyRow.first().innerText();
  check('History lists the lottery with breakdown and collections', historyText.includes('P1 80 · P2 120 · P3 0') && historyText.includes(ADMIN.email) && /197/.test(historyText), historyText.replace(/\s+/g, ' '));
  const [historyDownload] = await Promise.all([page.waitForEvent('download'), historyRow.first().getByRole('button', { name: /Export/ }).click()]);
  check('History can export previous results', historyDownload.suggestedFilename().endsWith('.xlsx'));
  await historyRow.first().getByRole('link').first().click();
  await page.waitForURL('**/lottery/draws/draw-1');
  await page.getByTestId('lottery-result-row').first().waitFor();
  check('Previous results page is read-only', (await page.getByRole('button', { name: 'Conduct lottery' }).count()) === 0 && (await page.locator('main').innerText()).includes('cannot be edited or rerun'));

  // 7. Dashboard after the lottery
  await page.goto(`${base}/dashboard`);
  await card.getByText('Completed').waitFor();
  await shot('5-dashboard');
  const cardText = await card.innerText();
  check('Dashboard shows selected, breakdown and collections', cardText.includes('200 / 200') && /Priority 2[^\n]*\n?120/.test(cardText) && cardText.includes('197'), cardText.replace(/\s+/g, ' ').slice(0, 200));

  // 8. Phone width
  await page.setViewportSize({ width: 375, height: 800 });
  for (const path of [`/lottery?year=${YEAR}&month=${MONTH}`, '/lottery/history', '/lottery/draws/draw-1', '/dashboard']) {
    await page.goto(base + path);
    await page.waitForLoadState('networkidle');
    await shot(`6-mobile${path.split('?')[0].replaceAll('/', '-')}`);
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
    check(`No horizontal scroll at 375px on ${path.split('?')[0]}`, overflow <= 1, `${overflow}px`);
  }

  check('No requests left the fake Supabase host', leaks.length === 0, leaks.join(', '));
  check('No page errors', pageErrors.length === 0, pageErrors.join(' | '));
} catch (error) {
  check('lottery browser flow completed', false, error.message.split('\n')[0]);
  await page.screenshot({ path: join(tmpdir(), 'lottery-browser-failure.png'), fullPage: true }).catch(() => {});
  console.log(`  screenshot: ${join(tmpdir(), 'lottery-browser-failure.png')}`);
} finally {
  await browser.close();
  await server.close();
}

const failed = results.filter((r) => !r.ok);
console.log(`\n${results.length - failed.length}/${results.length} lottery browser checks passed`);
process.exit(failed.length ? 1 : 0);
