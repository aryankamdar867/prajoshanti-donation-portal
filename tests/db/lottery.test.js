// @vitest-environment node
//
// Monthly lottery (migration 007) against the REAL migration files in PGlite.
// All data is fictional and generated here. Concurrency against a real
// multi-connection PostgreSQL server is covered by tests/db/lottery.concurrency.mjs.
import { readFileSync, readdirSync } from 'node:fs';
import { createHash, randomUUID } from 'node:crypto';
import { join } from 'node:path';
import { beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { PGlite } from '@electric-sql/pglite';
import { pgcrypto } from '@electric-sql/pglite/contrib/pgcrypto';

const ROOT = join(import.meta.dirname, '..', '..');
const MIGRATIONS = readdirSync(join(ROOT, 'supabase/migrations')).sort();
const STUBS = readFileSync(join(ROOT, 'tests/db/supabase-stubs.sql'), 'utf8');
const ADMIN = '00000000-0000-4000-8000-000000000001';
const OTHER = '00000000-0000-4000-8000-000000000002';

let db;
let snapshot;

beforeAll(async () => {
  const instance = new PGlite({ extensions: { pgcrypto } });
  await instance.exec(STUBS);
  for (const file of MIGRATIONS) await instance.exec(readFileSync(join(ROOT, 'supabase/migrations', file), 'utf8'));
  await instance.exec(`
    insert into auth.users (id, email) values ('${ADMIN}', 'admin@example.org'), ('${OTHER}', 'other@example.org');
    insert into public.admin_users (user_id) values ('${ADMIN}');`);
  snapshot = await instance.dumpDataDir('none');
  await instance.close();
}, 120000);

beforeEach(async () => {
  db = new PGlite({ loadDataDir: snapshot, extensions: { pgcrypto } });
  await db.waitReady;
}, 60000);

async function as(userId, fn) {
  await db.exec(`set role authenticated; set request.jwt.claim.sub = '${userId}';`);
  try {
    return await fn();
  } finally {
    await db.exec('reset role; reset request.jwt.claim.sub;');
  }
}
async function asAnon(fn) {
  await db.exec('set role anon;');
  try {
    return await fn();
  } finally {
    await db.exec('reset role;');
  }
}

// ---------------------------------------------------------------- dates (IST)
const istToday = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata' }).format(new Date());
function thisMonth() {
  const [y, m] = istToday().split('-').map(Number);
  return { year: y, month: m };
}
function nextMonth() {
  const { year, month } = thisMonth();
  return month === 12 ? { year: year + 1, month: 1 } : { year, month: month + 1 };
}
function previousMonth() {
  const { year, month } = thisMonth();
  return month === 1 ? { year: year - 1, month: 12 } : { year, month: month - 1 };
}
/** ISO date `years` years before today (IST), shifted by `days`. */
function yearsAgo(years, days = 0) {
  const [y, m, d] = istToday().split('-').map(Number);
  const date = new Date(Date.UTC(y - years, m - 1, d));
  if (date.getUTCMonth() !== m - 1) date.setUTCDate(0); // 29 Feb in a non-leap year -> 28 Feb
  date.setUTCDate(date.getUTCDate() + days);
  return date.toISOString().slice(0, 10);
}

// ---------------------------------------------------------------- fictional data
const KINDS = {
  p1: { disability: true, dob: '1995-03-10', husband: 'married' },
  p2: { disability: false, dob: '1960-03-10', husband: 'married' },
  p3: { disability: false, dob: '1995-03-10', husband: 'widowed' },
  none: { disability: false, dob: '1995-03-10', husband: 'married' },
};

/** Inserts n fictional beneficiaries directly (as the database owner). Returns their ids. */
async function seed(n, kind, { status = 'active', name = `Test ${kind}`, dob, husband, disability } = {}) {
  if (!n) return [];
  const k = { ...KINDS[kind] };
  if (dob) k.dob = dob;
  if (husband) k.husband = husband;
  if (disability !== undefined) k.disability = disability;
  const { rows } = await db.query(
    `insert into public.beneficiaries
       (full_name, date_of_birth, address, husband_status, has_disability, disability_details, registration_status)
     select $1 || ' ' || g, $2::date, 'Fictional test address', $3::public.husband_status_type, $4,
            case when $4 then 'Fictional' end, $5::public.registration_status_type
       from generate_series(1, $6::int) g
     returning id`,
    [name, k.dob, k.husband, k.disability, status, n],
  );
  return rows.map((r) => r.id);
}

async function conduct({ year, month } = thisMonth(), requestId = randomUUID(), user = ADMIN) {
  const { rows } = await as(user, () =>
    db.query('select public.conduct_monthly_lottery($1, $2, $3) as r', [year, month, requestId]),
  );
  return rows[0].r;
}

async function selections(drawId) {
  const { rows } = await db.query(
    `select beneficiary_id, priority_category, selection_order, beneficiary_code, full_name_snapshot, age_at_draw
       from public.lottery_selections where lottery_draw_id = $1 order by selection_order`,
    [drawId],
  );
  return rows;
}

const count = async (sql, params) => (await db.query(sql, params)).rows[0].n;

// =============================================================================
describe('selection algorithm', () => {
  it('zero eligible: refuses and records nothing, so the month stays open', async () => {
    await seed(5, 'none');
    await seed(3, 'p1', { status: 'archived' });
    const error = await conduct().catch((e) => e);
    expect(error.code).toBe('PL003');
    for (const table of ['lottery_draws', 'lottery_selections', 'lottery_draw_eligibility']) {
      expect(await count(`select count(*)::int as n from public.${table}`), table).toBe(0);
    }
    expect(await count(`select count(*)::int as n from public.audit_logs where action = 'conduct_lottery'`)).toBe(0);
    // Once someone is eligible the same month can be conducted.
    await seed(1, 'p1');
    expect((await conduct()).total_selected).toBe(1);
  });

  it('fewer than 200 eligible: selects everyone eligible and reports the shortfall', async () => {
    await seed(10, 'p1');
    await seed(20, 'p2');
    await seed(30, 'p3');
    await seed(15, 'none');
    const r = await conduct();
    expect(r.total_selected).toBe(60);
    expect(r.selected).toEqual({ 1: 10, 2: 20, 3: 30 });
    expect(r.shortfall).toBe(140);
  });

  it('exactly 200 eligible: selects all 200, no shortfall', async () => {
    await seed(50, 'p1');
    await seed(50, 'p2');
    await seed(100, 'p3');
    const r = await conduct();
    expect(r.total_selected).toBe(200);
    expect(r.shortfall).toBe(0);
    expect(r.selected).toEqual({ 1: 50, 2: 50, 3: 100 });
  });

  it('more than 200 eligible: fills by priority (80 P1 + 120 of 150 P2, no P3)', async () => {
    const p1 = await seed(80, 'p1');
    const p2 = await seed(150, 'p2');
    await seed(300, 'p3');
    const r = await conduct();
    expect(r.selected).toEqual({ 1: 80, 2: 120, 3: 0 });
    expect(r.total_selected).toBe(200);
    const rows = await selections(r.draw_id);
    const ids = rows.map((s) => s.beneficiary_id);
    expect(new Set(ids).size).toBe(200); // no duplicates
    expect(ids.filter((id) => p1.includes(id))).toHaveLength(80); // every P1 woman
    expect(ids.filter((id) => p2.includes(id))).toHaveLength(120);
    // Orders are 1..200, Priority 1 first.
    expect(rows.map((s) => s.selection_order)).toEqual(Array.from({ length: 200 }, (_, i) => i + 1));
    expect(rows.slice(0, 80).every((s) => s.priority_category === 1)).toBe(true);
  });

  it('more than 200 in Priority 1: randomly selects 200 of them and no one else', async () => {
    await seed(250, 'p1');
    await seed(40, 'p2');
    const r = await conduct();
    expect(r.selected).toEqual({ 1: 200, 2: 0, 3: 0 });
    const snapshot = await db.query(
      `select count(*) filter (where selected)::int as sel, count(*) filter (where not selected)::int as not_sel
         from public.lottery_draw_eligibility where lottery_draw_id = $1 and priority_category = 1`,
      [r.draw_id],
    );
    expect(snapshot.rows[0]).toEqual({ sel: 200, not_sel: 50 });
  });

  it('selection is random: the same pool gives different winners in different months', async () => {
    await seed(150, 'p2');
    const a = await conduct(thisMonth());
    const b = await conduct(nextMonth());
    const setA = (await selections(a.draw_id)).filter((s) => s.priority_category === 2).map((s) => s.beneficiary_id).sort();
    const setB = (await selections(b.draw_id)).filter((s) => s.priority_category === 2).map((s) => s.beneficiary_id).sort();
    expect(setA).toHaveLength(150);
    // With all 150 selected both times the sets match; the ORDER must differ.
    const orderA = (await selections(a.draw_id)).map((s) => s.beneficiary_id).join();
    const orderB = (await selections(b.draw_id)).map((s) => s.beneficiary_id).join();
    expect(setA).toEqual(setB);
    expect(orderA).not.toBe(orderB);
  });

  it('a random subset differs between months when places are scarce', async () => {
    await seed(400, 'p3');
    const a = await conduct(thisMonth());
    const b = await conduct(nextMonth());
    const idsA = new Set((await selections(a.draw_id)).map((s) => s.beneficiary_id));
    const idsB = (await selections(b.draw_id)).map((s) => s.beneficiary_id);
    expect(idsA.size).toBe(200);
    expect(idsB.filter((id) => idsA.has(id)).length).toBeLessThan(200); // P(identical) ≈ 1 / C(400,200)
  });

  it('previous winners remain eligible the next month', async () => {
    const ids = await seed(10, 'p1');
    await conduct(thisMonth());
    const second = await conduct(nextMonth());
    const chosen = (await selections(second.draw_id)).map((s) => s.beneficiary_id).sort();
    expect(chosen).toEqual([...ids].sort());
  });
});

// =============================================================================
describe('eligibility policy', () => {
  it('places a woman meeting several conditions in her highest priority only', async () => {
    const [all3] = await seed(1, 'p1', { dob: '1955-01-01', husband: 'widowed' }); // disability + 51+ + widowed
    const [p2p3] = await seed(1, 'p2', { husband: 'divorced' }); // 51+ + divorced
    const [p3] = await seed(1, 'p3');
    const r = await conduct();
    const byId = Object.fromEntries((await selections(r.draw_id)).map((s) => [s.beneficiary_id, s.priority_category]));
    expect(byId).toEqual({ [all3]: 1, [p2p3]: 2, [p3]: 3 });
    expect(await count('select count(*)::int as n from public.lottery_selections where lottery_draw_id = $1', [r.draw_id])).toBe(3);
  });

  it('age boundary: 51 completed years on the lottery date is Priority 2; one day short is not', async () => {
    const [exactly51] = await seed(1, 'none', { dob: yearsAgo(51) });
    const [dayShort] = await seed(1, 'none', { dob: yearsAgo(51, 1) });
    const [exactly50] = await seed(1, 'none', { dob: yearsAgo(50) });
    const r = await conduct();
    const rows = await selections(r.draw_id);
    expect(rows.map((s) => s.beneficiary_id)).toEqual([exactly51]);
    expect(rows[0]).toMatchObject({ priority_category: 2, age_at_draw: 51 });
    const elig = await db.query('select id, age_years, priority_category from public.beneficiary_eligibility where id = any($1)', [[dayShort, exactly50]]);
    for (const row of elig.rows) {
      expect(row.age_years).toBe(50);
      expect(row.priority_category).toBeNull();
    }
  });

  it('Priority 3 covers widowed, divorced, separated and never married, but not married, other or deserted', async () => {
    const included = [];
    for (const husband of ['widowed', 'divorced', 'separated', 'never_married']) included.push(...(await seed(1, 'none', { husband })));
    for (const husband of ['married', 'other', 'deserted']) await seed(1, 'none', { husband });
    const r = await conduct();
    const rows = await selections(r.draw_id);
    expect(rows.map((s) => s.beneficiary_id).sort()).toEqual(included.sort());
    expect(rows.every((s) => s.priority_category === 3)).toBe(true);
  });

  it('excludes archived, inactive, pending-verification and rejected beneficiaries', async () => {
    for (const status of ['archived', 'inactive', 'pending_verification', 'rejected']) await seed(3, 'p1', { status });
    const active = await seed(2, 'p1');
    const r = await conduct();
    expect((await selections(r.draw_id)).map((s) => s.beneficiary_id).sort()).toEqual(active.sort());
    expect(r.eligible_total).toBe(2);
    const { rows } = await db.query('select total_registered from public.lottery_draws where id = $1', [r.draw_id]);
    expect(rows[0].total_registered).toBe(11); // 14 seeded minus 3 archived
  });

  it('the policy is defined once and exposed for display', async () => {
    const { rows } = await as(ADMIN, () => db.query('select public.lottery_policy() as p'));
    expect(rows[0].p).toMatchObject({
      monthly_target: 200,
      priority_2_min_age: 51,
      priority_3_husband_statuses: ['widowed', 'divorced', 'separated', 'never_married'],
      previous_winners_eligible: true,
    });
  });
});

// =============================================================================
describe('one lottery per month', () => {
  it('refuses a second lottery for the same month and keeps the first result', async () => {
    await seed(30, 'p3');
    const first = await conduct();
    const before = await selections(first.draw_id);
    const error = await conduct(thisMonth()).catch((e) => e);
    expect(error.code).toBe('PL001');
    expect(error.message).toMatch(/already been conducted/);
    expect(await count('select count(*)::int as n from public.lottery_draws')).toBe(1);
    expect(await selections(first.draw_id)).toEqual(before);
  });

  it('a retried request (same request id) returns the same lottery instead of rerunning', async () => {
    await seed(30, 'p3');
    const requestId = randomUUID();
    const first = await conduct(thisMonth(), requestId);
    const again = await conduct(thisMonth(), requestId);
    expect(again).toMatchObject({ draw_id: first.draw_id, replayed: true, total_selected: 30 });
    expect(await count('select count(*)::int as n from public.lottery_selections')).toBe(30);
    expect(await count(`select count(*)::int as n from public.audit_logs where action = 'conduct_lottery'`)).toBe(1);
  });

  it('only the current or next month can be conducted', async () => {
    await seed(2, 'p1');
    const past = await conduct(previousMonth()).catch((e) => e);
    expect(past.code).toBe('PL002');
    const { year, month } = nextMonth();
    const farAhead = month === 12 ? { year: year + 1, month: 1 } : { year, month: month + 1 };
    expect((await conduct(farAhead).catch((e) => e)).code).toBe('PL002');
    expect((await conduct({ year: 2026, month: 13 }).catch((e) => e)).code).toBe('PL002');
    expect((await conduct(nextMonth())).replayed).toBe(false);
  });

  it('a request id cannot be reused for another month', async () => {
    await seed(2, 'p1');
    const requestId = randomUUID();
    await conduct(thisMonth(), requestId);
    await expect(conduct(nextMonth(), requestId)).rejects.toThrow(/already used/);
  });
});

// =============================================================================
describe('security', () => {
  it('refuses authenticated non-admins and anonymous callers', async () => {
    await seed(5, 'p1');
    await expect(conduct(thisMonth(), randomUUID(), OTHER)).rejects.toThrow(/Not authorised/);
    await expect(
      asAnon(() => db.query('select public.conduct_monthly_lottery($1, $2, $3)', [thisMonth().year, thisMonth().month, randomUUID()])),
    ).rejects.toThrow(/permission denied/);
    await expect(as(OTHER, () => db.query('select public.get_lottery_overview(2026, 1)'))).rejects.toThrow(/Not authorised/);
    await expect(asAnon(() => db.query('select public.get_lottery_overview(2026, 1)'))).rejects.toThrow(/permission denied/);
    expect(await count('select count(*)::int as n from public.lottery_draws')).toBe(0);
  });

  it('non-admins see no draws, selections or eligibility snapshots', async () => {
    await seed(5, 'p1');
    await conduct();
    for (const table of ['lottery_draws', 'lottery_selections', 'lottery_draw_eligibility', 'lottery_draw_summary']) {
      const { rows } = await as(OTHER, () => db.query(`select * from public.${table}`));
      expect(rows, table).toHaveLength(0);
      await expect(asAnon(() => db.query(`select * from public.${table}`)), table).rejects.toThrow(/permission denied/);
    }
  });

  it('the admin cannot insert, edit or delete results through the API', async () => {
    const [id] = await seed(1, 'p1');
    const r = await conduct();
    const attempts = [
      `update public.lottery_selections set priority_category = 2`,
      `update public.lottery_selections set collection_status = 'collected'`,
      `update public.lottery_draws set total_selected = 0`,
      `delete from public.lottery_selections`,
      `delete from public.lottery_draws`,
      `insert into public.lottery_draws (draw_month, draw_year) values (1, 2027)`,
      `insert into public.lottery_selections (lottery_draw_id, beneficiary_id, priority_category, selection_order) values ('${r.draw_id}', '${id}', 1, 99)`,
      `update public.lottery_draw_eligibility set selected = false`,
      `insert into public.lottery_draw_eligibility (lottery_draw_id, beneficiary_id, priority_category, age_at_draw, selected) values ('${r.draw_id}', '${id}', 1, 30, false)`,
    ];
    for (const sql of attempts) await expect(as(ADMIN, () => db.query(sql)), sql).rejects.toThrow(/permission denied/);
  });

  it('even the database owner cannot alter a conducted lottery (only collection status may change)', async () => {
    const [id] = await seed(1, 'p1');
    const r = await conduct();
    const blocked = [
      `update public.lottery_draws set total_selected = 0 where id = '${r.draw_id}'`,
      `update public.lottery_draws set draw_status = 'cancelled' where id = '${r.draw_id}'`,
      `update public.lottery_selections set full_name_snapshot = 'Changed'`,
      `update public.lottery_selections set priority_category = 3`,
      `update public.lottery_draw_eligibility set selected = false`,
      `insert into public.lottery_selections (lottery_draw_id, beneficiary_id, priority_category, selection_order) values ('${r.draw_id}', '${id}', 1, 99)`,
      `insert into public.lottery_draws (draw_month, draw_year, draw_status) values (1, 2030, 'completed')`,
    ];
    for (const sql of blocked) await expect(db.query(sql), sql).rejects.toThrow(/final|conduct_monthly_lottery/);
    for (const table of ['lottery_draws', 'lottery_selections', 'lottery_draw_eligibility']) {
      await expect(db.query(`delete from public.${table}`), table).rejects.toThrow(/not permitted/);
    }
    await db.query(`update public.lottery_selections set collection_status = 'collected'`);
    const { rows } = await db.query('select collection_status from public.lottery_selections');
    expect(rows[0].collection_status).toBe('collected');
  });

  it('records the lottery in the audit log without names', async () => {
    await seed(3, 'p1', { name: 'Fictional Uniquename' });
    const r = await conduct();
    const { rows } = await db.query(`select admin_id, entity_id, details from public.audit_logs where action = 'conduct_lottery'`);
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ admin_id: ADMIN, entity_id: r.draw_id });
    expect(rows[0].details).toMatchObject({ selected: { 1: 3, 2: 0, 3: 0, total: 3 }, shortfall: 197, policy_version: '2026-12-provisional' });
    expect(JSON.stringify(rows[0].details)).not.toContain('Uniquename');
  });
});

// =============================================================================
describe('history is preserved', () => {
  it('results and snapshots do not change when beneficiaries are later edited or archived', async () => {
    const ids = await seed(3, 'p1', { name: 'Original Name' });
    const r = await conduct();
    const before = await selections(r.draw_id);
    const draw = (await db.query('select * from public.lottery_draw_summary where id = $1', [r.draw_id])).rows[0];

    await as(ADMIN, () =>
      db.query(
        `update public.beneficiaries set full_name = 'Edited Name', date_of_birth = '2000-01-01',
                has_disability = false, disability_details = null, registration_status = 'archived' where id = any($1)`,
        [ids],
      ),
    );

    expect(await selections(r.draw_id)).toEqual(before);
    expect(before.every((s) => s.full_name_snapshot.startsWith('Original Name') && s.priority_category === 1)).toBe(true);
    const after = (await db.query('select * from public.lottery_draw_summary where id = $1', [r.draw_id])).rows[0];
    expect(after).toEqual(draw);
    const elig = await db.query('select count(*)::int as n from public.lottery_draw_eligibility where lottery_draw_id = $1 and priority_category = 1', [r.draw_id]);
    expect(elig.rows[0].n).toBe(3);
  });

  it('the stored results hash matches the selections', async () => {
    await seed(25, 'p2');
    const r = await conduct();
    const rows = await selections(r.draw_id);
    const text = rows.map((s) => `${s.selection_order}:${s.beneficiary_id}:${s.priority_category}`).join(',');
    const { rows: d } = await db.query('select results_sha256 from public.lottery_draws where id = $1', [r.draw_id]);
    expect(d[0].results_sha256).toBe(createHash('sha256').update(text).digest('hex'));
  });

  it('stores each winner as she was on the lottery date (ID, name, age)', async () => {
    await seed(1, 'p2', { name: 'Snapshot Person' });
    const r = await conduct();
    const [s] = await selections(r.draw_id);
    const b = (await db.query('select beneficiary_code, date_of_birth from public.beneficiaries where id = $1', [s.beneficiary_id])).rows[0];
    expect(s.beneficiary_code).toBe(b.beneficiary_code);
    expect(s.full_name_snapshot).toBe('Snapshot Person 1');
    expect(s.age_at_draw).toBeGreaterThanOrEqual(51);
  });
});

// =============================================================================
describe('overview and dashboard', () => {
  it('previews eligibility and the expected breakdown before the lottery', async () => {
    await seed(80, 'p1');
    await seed(150, 'p2');
    await seed(300, 'p3');
    await seed(4, 'none');
    await seed(2, 'p1', { status: 'archived' });
    const { year, month } = thisMonth();
    const { rows } = await as(ADMIN, () => db.query('select public.get_lottery_overview($1, $2) as o', [year, month]));
    expect(rows[0].o).toMatchObject({
      target: 200,
      total_registered: 534,
      eligible: { 1: 80, 2: 150, 3: 300, total: 530 },
      expected: { 1: 80, 2: 120, 3: 0, total: 200, shortfall: 0 },
      draw: null,
      can_conduct: true,
    });
    await conduct();
    const after = (await as(ADMIN, () => db.query('select public.get_lottery_overview($1, $2) as o', [year, month]))).rows[0].o;
    expect(after.can_conduct).toBe(false);
    expect(after.draw).toMatchObject({ total_selected: 200, selected_priority_1: 80, selected_priority_2: 120, pending_collections: 200 });
    const past = previousMonth();
    const old = (await as(ADMIN, () => db.query('select public.get_lottery_overview($1, $2) as o', [past.year, past.month]))).rows[0].o;
    expect(old).toMatchObject({ month_allowed: false, can_conduct: false });
  });

  it('dashboard shows the current month lottery and collection counts', async () => {
    await seed(12, 'p1');
    await seed(3, 'p3');
    const before = (await as(ADMIN, () => db.query('select public.get_dashboard_summary(6) as s'))).rows[0].s;
    expect(before.current_lottery.draw).toBeNull();
    expect(before.stats.eligible).toBe(15);
    await conduct();
    await db.query(`update public.lottery_selections set collection_status = 'collected' where selection_order <= 4`);
    const s = (await as(ADMIN, () => db.query('select public.get_dashboard_summary(6) as s'))).rows[0].s;
    expect(s.stats).toMatchObject({ selected_this_month: 15, pending_collection: 11, collected_this_month: 4 });
    expect(s.current_lottery.draw).toMatchObject({ selected_priority_1: 12, selected_priority_3: 3, completed_collections: 4 });
  });

  it('a lottery for next month does not appear as this month on the dashboard', async () => {
    await seed(5, 'p1');
    await conduct(nextMonth());
    const s = (await as(ADMIN, () => db.query('select public.get_dashboard_summary(6) as s'))).rows[0].s;
    expect(s.current_lottery.draw).toBeNull();
    expect(s.stats.selected_this_month).toBe(0);
  });
});
