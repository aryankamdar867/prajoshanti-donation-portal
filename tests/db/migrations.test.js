// @vitest-environment node
//
// Runs the REAL migration files in PGlite (PostgreSQL compiled to WASM) on top
// of minimal stand-ins for Supabase's auth/storage/vault schemas, then checks
// the registration rules as the `authenticated` role with RLS in force.
import { readFileSync, readdirSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { join } from 'node:path';
import { beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { PGlite } from '@electric-sql/pglite';
import { pgcrypto } from '@electric-sql/pglite/contrib/pgcrypto';
import { makeAadhaar, breakChecksum } from '../helpers/aadhaar';

const ROOT = join(import.meta.dirname, '..', '..');
const MIGRATIONS = readdirSync(join(ROOT, 'supabase/migrations')).sort();
const STUBS = readFileSync(join(ROOT, 'tests/db/supabase-stubs.sql'), 'utf8');

const ADMIN = '00000000-0000-4000-8000-000000000001';
const OTHER = '00000000-0000-4000-8000-000000000002';
const NUMBER_A = makeAadhaar('23456789012');
const NUMBER_B = makeAadhaar('87654321098');

let db;
let seq = 0;

function uuid() {
  seq += 1;
  return `11111111-1111-4111-8111-${String(seq).padStart(12, '0')}`;
}

let snapshot;

async function buildTemplate() {
  const instance = new PGlite({ extensions: { pgcrypto } });
  await instance.exec(STUBS);
  for (const file of MIGRATIONS) {
    await instance.exec(readFileSync(join(ROOT, 'supabase/migrations', file), 'utf8'));
  }
  await instance.exec(`
    insert into auth.users (id, email) values ('${ADMIN}', 'admin@example.org'), ('${OTHER}', 'other@example.org');
    insert into public.admin_users (user_id) values ('${ADMIN}');
  `);
  const dump = await instance.dumpDataDir('none');
  await instance.close();
  return dump;
}

/** Runs fn as an API user (role authenticated, RLS enforced). */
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

/** Puts an object in the stub storage bucket (as the storage service would). */
async function storeObject(path) {
  await db.query(`insert into storage.objects (bucket_id, name) values ('aadhaar-images', $1)`, [path]);
}

function currentYear() {
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata', year: 'numeric' }).format(new Date());
}

async function register(overrides = {}, { store = true } = {}) {
  const submissionId = overrides.submissionId ?? uuid();
  const path = overrides.path ?? `beneficiaries/${currentYear()}/${submissionId}.jpg`;
  if (store) await storeObject(path);
  const args = {
    p_submission_id: submissionId,
    p_full_name: 'Sunita Devi',
    p_date_of_birth: '1970-01-15',
    p_gender: 'female',
    p_address: 'Ward 4, Rampur, Bihar 800001',
    p_aadhaar_number: NUMBER_A,
    p_aadhaar_image_path: path,
    p_mobile_number: '9876543210',
    p_has_disability: false,
    p_disability_details: null,
    p_household_members_count: 4,
    p_husband_status: 'widowed',
    p_husband_name: 'Ramesh',
    p_remarks: null,
    p_consent_confirmed: true,
    p_consent_version: '2026-12-v1',
    p_ocr_assisted: true,
    p_image_masking: 'auto',
    ...overrides.args,
  };
  const names = Object.keys(args);
  const sql = `select public.register_beneficiary(${names.map((n, i) => `${n} => $${i + 1}`).join(', ')}) as result`;
  const { rows } = await db.query(sql, Object.values(args));
  return { ...rows[0].result, submissionId, path };
}

async function enableDedup() {
  await db.query(`insert into vault.secrets (name, secret) values ('aadhaar_dedup_key', $1)`, ['f'.repeat(64)]);
}

// Migrations are applied once; every test starts from a copy of that database.
beforeAll(async () => {
  snapshot = await buildTemplate();
}, 120000);

beforeEach(async () => {
  db = new PGlite({ loadDataDir: snapshot, extensions: { pgcrypto } });
  await db.waitReady;
}, 60000);

describe('migrations', () => {
  it('apply cleanly in order', () => {
    expect(MIGRATIONS.at(-1)).toBe('20261228000007_monthly_lottery.sql');
  });
});

describe('beneficiary ID generation', () => {
  it('issues sequential PRA-<year>-NNNNN codes', async () => {
    const first = await as(ADMIN, () => register());
    const second = await as(ADMIN, () => register({ args: { p_aadhaar_number: NUMBER_B } }));
    expect(first.beneficiary_code).toBe(`PRA-${currentYear()}-00001`);
    expect(second.beneficiary_code).toBe(`PRA-${currentYear()}-00002`);
  });

  it('restarts per year and never truncates beyond 99999', async () => {
    await db.exec(`insert into public.beneficiary_code_counters (code_year, last_value) values (2027, 99999)`);
    const { rows } = await db.query(`
      insert into public.beneficiaries (full_name, date_of_birth, address, husband_status, registration_date, beneficiary_code)
      values ('Test Person', '1970-01-01', 'Some address', 'married', '2027-01-05', 'CLIENT-CHOSEN')
      returning beneficiary_code`);
    expect(rows[0].beneficiary_code).toBe('PRA-2027-100000'); // client value overwritten
  });

  it('cannot be changed after assignment', async () => {
    const { id } = await as(ADMIN, () => register());
    await expect(db.query(`update public.beneficiaries set beneficiary_code = 'X' where id = $1`, [id])).rejects.toThrow(/cannot be changed/);
  });

  it('counter table is hidden from API roles', async () => {
    await expect(as(ADMIN, () => db.query('select * from public.beneficiary_code_counters'))).rejects.toThrow(/permission denied/);
  });
});

describe('register_beneficiary()', () => {
  it('stores the record with only the masked Aadhaar number', async () => {
    const result = await as(ADMIN, () => register());
    expect(result.replayed).toBe(false);
    expect(result.duplicate_check).toBe('not_configured');

    const { rows } = await db.query('select * from public.beneficiaries where id = $1', [result.id]);
    const row = rows[0];
    expect(row.masked_aadhaar_number).toBe(`XXXX XXXX ${NUMBER_A.slice(-4)}`);
    expect(row.registration_status).toBe('active');
    expect(row.created_by).toBe(ADMIN);
    expect(row.consent_recorded_at).toBeInstanceOf(Date);
    expect(row.aadhaar_dedup_hash).toBeNull();
    expect(row.ocr_assisted).toBe(true);

    // The full number appears nowhere in the database.
    const dump = await db.query(`
      select (select string_agg(to_jsonb(b)::text, '') from public.beneficiaries b) ||
             (select string_agg(to_jsonb(a)::text, '') from public.audit_logs a) as all_text`);
    expect(dump.rows[0].all_text).not.toContain(NUMBER_A);
    expect(dump.rows[0].all_text).not.toContain(NUMBER_A.slice(0, 8));
  });

  it('writes audit entries without personal data', async () => {
    const { id } = await as(ADMIN, () => register());
    const { rows } = await db.query(`select action, admin_id, details from public.audit_logs where entity_id = $1 order by action`, [id]);
    expect(rows.map((r) => r.action)).toEqual(['insert', 'register_beneficiary']);
    expect(rows.every((r) => r.admin_id === ADMIN)).toBe(true);
    expect(rows[1].details).toEqual({ ocr_assisted: true, duplicate_check: 'not_configured', consent_version: '2026-12-v1', image_masking: 'auto' });
  });

  it('is idempotent per submission id (duplicate submission prevention)', async () => {
    const first = await as(ADMIN, () => register());
    const again = await as(ADMIN, () => register({ submissionId: first.submissionId, path: first.path }, { store: false }));
    expect(again.replayed).toBe(true);
    expect(again.id).toBe(first.id);
    expect(again.beneficiary_code).toBe(first.beneficiary_code);
    const { rows } = await db.query('select count(*)::int as n from public.beneficiaries');
    expect(rows[0].n).toBe(1);
  });

  it('requires consent', async () => {
    await expect(as(ADMIN, () => register({ args: { p_consent_confirmed: false } }))).rejects.toThrow(/Consent/);
    await expect(as(ADMIN, () => register({ args: { p_consent_confirmed: null } }))).rejects.toThrow(/Consent/);
  });

  it('rejects an invalid Aadhaar number without echoing it', async () => {
    const bad = breakChecksum(NUMBER_A);
    const error = await as(ADMIN, () => register({ args: { p_aadhaar_number: bad } })).catch((e) => e);
    expect(error.message).toMatch(/not valid/);
    expect(error.message).not.toContain(bad);
    await expect(as(ADMIN, () => register({ args: { p_aadhaar_number: '1234' } }))).rejects.toThrow(/not valid/);
  });

  it('requires the document to exist in the private bucket at the submission path', async () => {
    await expect(as(ADMIN, () => register({}, { store: false }))).rejects.toThrow(/not found in secure storage/);
    const id = uuid();
    await storeObject(`beneficiaries/2026/${uuid()}.jpg`);
    await expect(
      as(ADMIN, () => register({ submissionId: id, path: 'https://evil.example/x.jpg' })),
    ).rejects.toThrow(/path is invalid/);
  });

  it('requires disability details when disability is Yes', async () => {
    await expect(as(ADMIN, () => register({ args: { p_has_disability: true } }))).rejects.toThrow(/Disability details/);
    const ok = await as(ADMIN, () => register({ args: { p_has_disability: true, p_disability_details: 'Locomotor' } }));
    expect(ok.beneficiary_code).toBeTruthy();
  });

  it("drops the husband's name for unmarried women and accepts 'other'", async () => {
    const unmarried = await as(ADMIN, () => register({ args: { p_husband_status: 'never_married', p_husband_name: 'X Y' } }));
    const { rows } = await db.query('select husband_name from public.beneficiaries where id = $1', [unmarried.id]);
    expect(rows[0].husband_name).toBeNull();
    const other = await as(ADMIN, () => register({ args: { p_husband_status: 'other', p_aadhaar_number: NUMBER_B } }));
    expect(other.beneficiary_code).toBeTruthy();
  });

  it('rejects Aadhaar-like numbers in free text', async () => {
    await expect(as(ADMIN, () => register({ args: { p_remarks: `card ${NUMBER_B}` } }))).rejects.toThrow(/no_aadhaar_in_free_text/);
  });

  it('refuses non-admin users and anonymous callers', async () => {
    await storeObject('beneficiaries/2026/x.jpg');
    await expect(as(OTHER, () => register({}, { store: false }))).rejects.toThrow(/Not authorised/);
    await expect(asAnon(() => register({}, { store: false }))).rejects.toThrow(/permission denied/);
  });
});

describe('Aadhaar image masking record (migration 006)', () => {
  it('stores how the document was masked', async () => {
    const auto = await as(ADMIN, () => register());
    const manual = await as(ADMIN, () => register({ args: { p_aadhaar_number: NUMBER_B, p_image_masking: 'manual' } }));
    const { rows } = await db.query('select id, aadhaar_image_masking from public.beneficiaries');
    const byId = Object.fromEntries(rows.map((r) => [r.id, r.aadhaar_image_masking]));
    expect(byId[auto.id]).toBe('auto');
    expect(byId[manual.id]).toBe('manual');
  });

  it('refuses registration without a valid masking method', async () => {
    await expect(as(ADMIN, () => register({ args: { p_image_masking: null } }))).rejects.toThrow(/must be masked/);
    await expect(as(ADMIN, () => register({ args: { p_image_masking: 'none' } }))).rejects.toThrow(/must be masked/);
  });

  it('removed the old function signature without a masking parameter', async () => {
    const { rows } = await db.query(`select pg_get_function_identity_arguments(p.oid) as args
      from pg_proc p join pg_namespace n on n.oid = p.pronamespace
      where n.nspname in ('public', 'private') and p.proname in ('register_beneficiary', 'register_beneficiary_internal')`);
    expect(rows).toHaveLength(2);
    rows.forEach((r) => expect(r.args).toMatch(/p_image_masking text/));
  });

  it('does not let the masking record be edited through the API', async () => {
    const { id } = await as(ADMIN, () => register());
    await expect(as(ADMIN, () => db.query(`update public.beneficiaries set aadhaar_image_masking = 'manual' where id = $1`, [id]))).rejects.toThrow(/permission denied/);
  });

  it('a stored document without a masking record violates the constraint', async () => {
    const { id } = await as(ADMIN, () => register());
    await expect(db.query(`update public.beneficiaries set aadhaar_image_masking = null where id = $1`, [id])).rejects.toThrow(/document_must_be_masked/);
  });
});

describe('keyed-HMAC duplicate detection', () => {
  it('is reported as disabled until a Vault key exists', async () => {
    const { rows } = await as(ADMIN, () => db.query('select public.check_aadhaar_duplicate($1) as r', [NUMBER_A]));
    expect(rows[0].r).toEqual({ enabled: false, duplicate: false });
  });

  it('blocks a second registration of the same number once enabled', async () => {
    await enableDedup();
    const first = await as(ADMIN, () => register());
    expect(first.duplicate_check).toBe('hmac');

    const check = await as(ADMIN, () => db.query('select public.check_aadhaar_duplicate($1) as r', [NUMBER_A]));
    expect(check.rows[0].r).toMatchObject({ enabled: true, duplicate: true, beneficiary_code: first.beneficiary_code });

    const error = await as(ADMIN, () => register({ args: { p_full_name: 'Different Name' } })).catch((e) => e);
    expect(error.code).toBe('PJ001');
    expect(error.detail).toBe(first.beneficiary_code);

    const other = await as(ADMIN, () => register({ args: { p_aadhaar_number: NUMBER_B } }));
    expect(other.beneficiary_code).toBeTruthy();
  });

  it('stores a keyed HMAC, not a plain hash', async () => {
    await enableDedup();
    const { id } = await as(ADMIN, () => register());
    const { rows } = await db.query('select aadhaar_dedup_hash from public.beneficiaries where id = $1', [id]);
    const stored = rows[0].aadhaar_dedup_hash;
    expect(stored).toMatch(/^[0-9a-f]{64}$/);
    expect(stored).not.toBe(createHash('sha256').update(NUMBER_A).digest('hex'));
    expect(stored).not.toBe(createHash('sha256').update(`prajoshanti:aadhaar:v1:${NUMBER_A}`).digest('hex'));
  });

  it('keeps the HMAC helper and key out of reach of API roles', async () => {
    await enableDedup();
    await expect(as(ADMIN, () => db.query('select private.aadhaar_dedup_hash($1)', [NUMBER_A]))).rejects.toThrow(/permission denied/);
    await expect(as(ADMIN, () => db.query('select * from vault.decrypted_secrets'))).rejects.toThrow(/permission denied/);
  });
});

describe('privileges and RLS', () => {
  it('blocks direct inserts so every registration goes through the function', async () => {
    await expect(
      as(ADMIN, () =>
        db.query(`insert into public.beneficiaries (full_name, date_of_birth, address, husband_status) values ('A B', '1970-01-01', 'Somewhere', 'married')`),
      ),
    ).rejects.toThrow(/permission denied/);
  });

  it('allows editing permitted columns and audits the changed column names only', async () => {
    const { id } = await as(ADMIN, () => register());
    await as(ADMIN, () => db.query(`update public.beneficiaries set mobile_number = '9123456789', household_members_count = 6 where id = $1`, [id]));
    const { rows } = await db.query(`select details from public.audit_logs where entity_id = $1 and action = 'update'`, [id]);
    expect(rows).toHaveLength(1);
    expect(rows[0].details).toEqual({ changed_columns: ['household_members_count', 'mobile_number'] });
    expect(JSON.stringify(rows[0].details)).not.toContain('9123456789');
  });

  it('forbids editing identity, consent and document columns', async () => {
    const { id } = await as(ADMIN, () => register());
    for (const assignment of [
      `masked_aadhaar_number = 'XXXX XXXX 0000'`,
      `aadhaar_image_path = 'beneficiaries/2026/other.jpg'`,
      `aadhaar_dedup_hash = null`,
      `consent_recorded_at = null`,
      `created_by = null`,
      `submission_id = null`,
    ]) {
      await expect(as(ADMIN, () => db.query(`update public.beneficiaries set ${assignment} where id = $1`, [id]))).rejects.toThrow(/permission denied/);
    }
  });

  it('enforces husband-name and status rules on edit', async () => {
    const { id } = await as(ADMIN, () => register());
    await expect(
      as(ADMIN, () => db.query(`update public.beneficiaries set husband_status = 'never_married' where id = $1`, [id])),
    ).rejects.toThrow(/husband_name_applicable/);
    await as(ADMIN, () => db.query(`update public.beneficiaries set husband_status = 'never_married', husband_name = null where id = $1`, [id]));
  });

  it('shows nothing to an authenticated non-admin', async () => {
    await as(ADMIN, () => register());
    const { rows } = await as(OTHER, () => db.query('select * from public.beneficiaries'));
    expect(rows).toHaveLength(0);
    const updated = await as(OTHER, () => db.query(`update public.beneficiaries set remarks = 'x'`));
    expect(updated.affectedRows).toBe(0);
  });

  it('still prevents deleting beneficiaries', async () => {
    const { id } = await as(ADMIN, () => register());
    await expect(db.query('delete from public.beneficiaries where id = $1', [id])).rejects.toThrow(/not permitted/);
  });
});

describe('Aadhaar image storage policies', () => {
  const deleteObject = (path) =>
    as(ADMIN, () => db.query(`delete from storage.objects where bucket_id = 'aadhaar-images' and name = $1`, [path]));

  it('lets the admin delete only images no beneficiary references', async () => {
    const { path } = await as(ADMIN, () => register());
    const linked = await deleteObject(path);
    expect(linked.affectedRows).toBe(0);

    const orphan = `beneficiaries/2026/${uuid()}.jpg`;
    await storeObject(orphan);
    const removed = await deleteObject(orphan);
    expect(removed.affectedRows).toBe(1);
  });

  it('gives non-admins no access to the documents', async () => {
    const { path } = await as(ADMIN, () => register());
    const { rows } = await as(OTHER, () => db.query('select name from storage.objects'));
    expect(rows).toHaveLength(0);
    const removed = await as(OTHER, () => db.query('delete from storage.objects where name = $1', [path]));
    expect(removed.affectedRows).toBe(0);
  });
});

describe('lottery preparation', () => {
  it('derives priority categories from saved data', async () => {
    const disabled = await as(ADMIN, () => register({ args: { p_has_disability: true, p_disability_details: 'Visual' } }));
    const other = await as(ADMIN, () =>
      register({ args: { p_aadhaar_number: NUMBER_B, p_date_of_birth: '1995-05-05', p_husband_status: 'other' } }),
    );
    const married = await as(ADMIN, () =>
      register({ args: { p_aadhaar_number: makeAadhaar('56789012345'), p_date_of_birth: '1995-05-05', p_husband_status: 'married' } }),
    );
    const { rows } = await as(ADMIN, () =>
      db.query('select id, priority_category, is_eligible, age_years from public.beneficiary_eligibility'),
    );
    const byId = Object.fromEntries(rows.map((r) => [r.id, r]));
    expect(byId[disabled.id].priority_category).toBe(1);
    // Migration 007 policy: 'other' is not automatically "without a husband".
    expect(byId[other.id].priority_category).toBeNull();
    expect(byId[married.id].priority_category).toBeNull();
    expect(byId[married.id].is_eligible).toBe(false);

    const selections = await db.query('select count(*)::int as n from public.lottery_selections');
    expect(selections.rows[0].n).toBe(0);
  });
});
