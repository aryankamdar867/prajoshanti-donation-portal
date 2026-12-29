// Concurrency test for conduct_monthly_lottery() on a REAL PostgreSQL server
// (PGlite has a single connection, so it cannot show races).
//
//   npm install --no-save embedded-postgres@18.7.0-beta.19 pg@8.13.1
//   npm run test:db-concurrency
//
// Starts a throwaway local PostgreSQL in a temp folder, applies the stubs and
// every real migration, seeds fictional beneficiaries, then fires many
// simultaneous lottery calls from separate connections. Nothing touches Supabase.
import { mkdtempSync, readFileSync, readdirSync, rmSync } from 'node:fs';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { randomUUID } from 'node:crypto';

const ROOT = join(import.meta.dirname, '..', '..');
const require = createRequire(join(process.env.PG_MODULES_DIR || ROOT, 'package.json'));
let EmbeddedPostgres, pg;
try {
  EmbeddedPostgres = require('embedded-postgres').default ?? require('embedded-postgres');
  pg = require('pg');
} catch {
  console.error('embedded-postgres and pg are not installed. See the header of this file.');
  process.exit(2);
}

const ADMIN = '00000000-0000-4000-8000-000000000001';
const PORT = 54329;
const dir = mkdtempSync(join(tmpdir(), 'prajo-pg-'));
const server = new EmbeddedPostgres({ databaseDir: dir, user: 'postgres', password: 'local-test-only', port: PORT, persistent: false, onLog: () => {}, onError: () => {} });

const results = [];
const check = (name, ok, detail = '') => {
  results.push(ok);
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail ? `  — ${detail}` : ''}`);
};
const connect = async () => {
  const c = new pg.Client({ host: 'localhost', port: PORT, user: 'postgres', password: 'local-test-only', database: 'lottery_test' });
  await c.connect();
  return c;
};
const ist = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata' }).format(new Date()).split('-').map(Number);

try {
  await server.initialise();
  await server.start();
  await server.createDatabase('lottery_test');
  const owner = await connect();
  await owner.query(readFileSync(join(ROOT, 'tests/db/supabase-stubs.sql'), 'utf8'));
  for (const file of readdirSync(join(ROOT, 'supabase/migrations')).sort()) {
    await owner.query(readFileSync(join(ROOT, 'supabase/migrations', file), 'utf8'));
  }
  await owner.query(`insert into auth.users (id, email) values ('${ADMIN}', 'admin@example.org');
                     insert into public.admin_users (user_id) values ('${ADMIN}');`);
  await owner.query(`
    insert into public.beneficiaries (full_name, date_of_birth, address, husband_status, has_disability, disability_details, registration_status)
    select 'Fictional ' || g, case when g % 3 = 0 then date '1960-01-01' else date '1995-01-01' end, 'Fictional address',
           (case when g % 3 = 1 then 'widowed' else 'married' end)::public.husband_status_type,
           g % 3 = 2, case when g % 3 = 2 then 'Fictional' end, 'active'
      from generate_series(1, 450) g;`);

  const [year, month] = ist();
  const next = month === 12 ? [year + 1, 1] : [year, month + 1];
  const N = 8;
  const clients = await Promise.all(Array.from({ length: N }, connect));
  for (const c of clients) await c.query(`set role authenticated; set request.jwt.claim.sub = '${ADMIN}';`);

  // 1. N different requests for the same month at the same moment.
  const settled = await Promise.allSettled(
    clients.map((c) => c.query('select public.conduct_monthly_lottery($1, $2, $3) as r', [year, month, randomUUID()])),
  );
  const ok = settled.filter((s) => s.status === 'fulfilled');
  const refused = settled.filter((s) => s.status === 'rejected');
  check(`${N} simultaneous lotteries for one month: exactly one succeeds`, ok.length === 1, `${ok.length} succeeded`);
  check('the others are refused as "already conducted" (PL001)', refused.length === N - 1 && refused.every((s) => s.reason.code === 'PL001'),
    [...new Set(refused.map((s) => s.reason.code))].join(','));
  const counts = (await owner.query(`
    select (select count(*) from public.lottery_draws where draw_year = $1 and draw_month = $2)::int as draws,
           (select count(*) from public.lottery_selections)::int as selections,
           (select count(distinct beneficiary_id) from public.lottery_selections)::int as distinct_women,
           (select count(*) from public.audit_logs where action = 'conduct_lottery')::int as audits`, [year, month])).rows[0];
  check('one draw, 200 unique selections, one audit entry', counts.draws === 1 && counts.selections === 200 && counts.distinct_women === 200 && counts.audits === 1, JSON.stringify(counts));

  // 2. The same request sent twice at once (double click / retry).
  const requestId = randomUUID();
  const pair = await Promise.allSettled(
    clients.slice(0, 2).map((c) => c.query('select public.conduct_monthly_lottery($1, $2, $3) as r', [next[0], next[1], requestId])),
  );
  const values = pair.filter((p) => p.status === 'fulfilled').map((p) => p.value.rows[0].r);
  check('duplicate submission of one request: both return the same lottery, one is a replay',
    values.length === 2 && values[0].draw_id === values[1].draw_id && values.filter((v) => v.replayed).length === 1,
    JSON.stringify(values.map((v) => ({ replayed: v.replayed, total: v.total_selected }))));
  const draws = (await owner.query('select count(*)::int as n from public.lottery_draws')).rows[0].n;
  check('no extra draws created', draws === 2, `${draws} draws in total`);

  // 3. No draft rows are ever left behind.
  const drafts = (await owner.query(`select count(*)::int as n from public.lottery_draws where draw_status = 'draft'`)).rows[0].n;
  check('no partial (draft) lotteries left after the races', drafts === 0);

  await Promise.all(clients.map((c) => c.end()));
  await owner.end();
} catch (error) {
  check('concurrency test ran', false, error.message);
} finally {
  await server.stop().catch(() => {});
  rmSync(dir, { recursive: true, force: true });
}

const failed = results.filter((r) => !r).length;
console.log(`\n${results.length - failed}/${results.length} concurrency checks passed`);
process.exit(failed ? 1 : 0);
