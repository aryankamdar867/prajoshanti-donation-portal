// @vitest-environment node
import { describe, expect, it } from 'vitest';
import writeExcelFile from 'write-excel-file/node';
import readExcelFile from 'read-excel-file/node';
import { unzipSync, strFromU8 } from 'fflate';
import {
  addMonths,
  currentIstMonth,
  drawSummaryRows,
  EXPORT_COLUMNS,
  expectedAllocation,
  lotteryFileName,
  selectionExportRows,
  yearOptions,
} from '../../src/utils/lottery';
import { buildLotteryWorkbook } from '../../src/utils/excel';

const DRAW = {
  id: 'd1',
  draw_year: 2026,
  draw_month: 12,
  lottery_date: '2026-12-28',
  conducted_at: '2026-12-28T06:30:00Z',
  conducted_by_email: 'admin@example.org',
  target_count: 200,
  total_registered: 260,
  eligible_total: 230,
  eligible_priority_1: 80,
  eligible_priority_2: 150,
  eligible_priority_3: 0,
  total_selected: 200,
  selected_priority_1: 80,
  selected_priority_2: 120,
  selected_priority_3: 0,
  shortfall: 0,
  pending_collections: 199,
  completed_collections: 1,
  policy_version: '2026-12-provisional',
  results_sha256: 'ab'.repeat(32),
};

// Fictional selections, including hostile-looking names.
const SELECTIONS = [
  { id: 's1', beneficiary_id: 'b1', selection_order: 1, priority_category: 1, beneficiary_code: 'PRA-2026-00007', full_name_snapshot: 'Sita Fictional', age_at_draw: 34, selected_at: '2026-12-28T06:30:00Z', collection_status: 'pending' },
  { id: 's2', beneficiary_id: 'b2', selection_order: 2, priority_category: 2, beneficiary_code: 'PRA-2026-00011', full_name_snapshot: '=HYPERLINK("http://evil.example","x")', age_at_draw: 51, selected_at: '2026-12-28T06:30:00Z', collection_status: 'collected' },
  { id: 's3', beneficiary_id: 'b3', selection_order: 3, priority_category: 3, beneficiary_code: 'PRA-2026-00012', full_name_snapshot: '+Gita -Test', age_at_draw: 40, selected_at: '2026-12-28T06:30:00Z', collection_status: 'not_collected' },
];

describe('expectedAllocation (mirrors the database rule)', () => {
  it.each([
    [{ 1: 80, 2: 150, 3: 300 }, { 1: 80, 2: 120, 3: 0, total: 200, shortfall: 0 }],
    [{ 1: 250, 2: 10, 3: 10 }, { 1: 200, 2: 0, 3: 0, total: 200, shortfall: 0 }],
    [{ 1: 10, 2: 20, 3: 30 }, { 1: 10, 2: 20, 3: 30, total: 60, shortfall: 140 }],
    [{ 1: 50, 2: 50, 3: 100 }, { 1: 50, 2: 50, 3: 100, total: 200, shortfall: 0 }],
    [{ 1: 0, 2: 0, 3: 0 }, { 1: 0, 2: 0, 3: 0, total: 0, shortfall: 200 }],
    [{ 1: 0, 2: 199, 3: 5 }, { 1: 0, 2: 199, 3: 1, total: 200, shortfall: 0 }],
  ])('%j -> %j', (eligible, expected) => {
    expect(expectedAllocation(eligible, 200)).toEqual(expected);
  });
});

describe('month helpers', () => {
  it('uses the Indian date for the current month', () => {
    // 31 Dec 2026 20:00 UTC is already 1 Jan 2027 in India.
    expect(currentIstMonth(new Date('2026-12-31T20:00:00Z'))).toEqual({ year: 2027, month: 1 });
  });
  it('adds months across years', () => {
    expect(addMonths({ year: 2026, month: 12 }, 1)).toEqual({ year: 2027, month: 1 });
    expect(addMonths({ year: 2027, month: 1 }, -1)).toEqual({ year: 2026, month: 12 });
  });
  it('offers years up to the year of next month', () => {
    expect(yearOptions(new Date('2026-12-15T00:00:00Z'))).toEqual([2027, 2026]);
    expect(yearOptions(new Date('2026-06-15T00:00:00Z'))).toEqual([2026]);
  });
  it('names export files by month', () => {
    expect(lotteryFileName({ draw_year: 2027, draw_month: 3 })).toBe('prajoshanti-lottery-2027-03.xlsx');
  });
});

describe('Excel export', () => {
  it('exports only lottery fields, never Aadhaar, mobile or address data', () => {
    const rows = selectionExportRows([{ ...SELECTIONS[0], masked_aadhaar_number: 'XXXX XXXX 1234', mobile_number: '9000000000', address: 'x' }]);
    expect(Object.keys(rows[0]).sort()).toEqual(EXPORT_COLUMNS.map((c) => c.key).sort());
    expect(JSON.stringify(rows)).not.toMatch(/XXXX|9000000000/);
    expect(EXPORT_COLUMNS.map((c) => c.header).join(' ')).not.toMatch(/aadhaar|mobile|address/i);
  });

  it('round-trips: the .xlsx contains exactly the results and summary', async () => {
    const { sheets, fileName } = buildLotteryWorkbook(DRAW, SELECTIONS);
    expect(fileName).toBe('prajoshanti-lottery-2026-12.xlsx');
    const buffer = await writeExcelFile(sheets).toBuffer();
    const book = await readExcelFile(buffer);
    expect(book.map((s) => s.sheet)).toEqual(['Selected women', 'Summary']);

    const [header, ...data] = book[0].data;
    expect(header).toEqual(EXPORT_COLUMNS.map((c) => c.header));
    expect(data).toEqual([
      [1, 'PRA-2026-00007', 'Sita Fictional', 34, 'Priority 1 · Disability', '28 Dec 2026', 'Pending'],
      [2, 'PRA-2026-00011', '=HYPERLINK("http://evil.example","x")', 51, 'Priority 2 · Above 50', '28 Dec 2026', 'Collected'],
      [3, 'PRA-2026-00012', '+Gita -Test', 40, 'Priority 3 · Without husband', '28 Dec 2026', 'Not collected'],
    ]);

    const summary = Object.fromEntries(book[1].data.slice(1));
    expect(summary).toMatchObject({
      'Lottery month': 'December 2026',
      'Eligible women': 230,
      'Selected women': 200,
      'Selected · Priority 1': 80,
      'Selected · Priority 2': 120,
      'Selected · Priority 3': 0,
      Shortfall: 0,
      'Pending ration collections': 199,
      'Completed ration collections': 1,
      'Conducted by': 'admin@example.org',
      'Results checksum (SHA-256)': 'ab'.repeat(32),
    });
    expect(Object.keys(summary)).toHaveLength(drawSummaryRows(DRAW).length);
  });

  it('never writes formulas, so names starting with = + - stay plain text', async () => {
    const { sheets } = buildLotteryWorkbook(DRAW, SELECTIONS);
    const files = unzipSync(new Uint8Array(await writeExcelFile(sheets).toBuffer()));
    const sheetXml = Object.entries(files)
      .filter(([name]) => /^xl\/worksheets\/sheet\d+\.xml$/.test(name))
      .map(([, bytes]) => strFromU8(bytes));
    expect(sheetXml.length).toBe(2);
    for (const xml of sheetXml) expect(xml).not.toMatch(/<f[\s>]/);
  });

  it('exports an empty result as a header-only sheet', async () => {
    const { sheets } = buildLotteryWorkbook({ ...DRAW, total_selected: 0 }, []);
    const book = await readExcelFile(await writeExcelFile(sheets).toBuffer());
    expect(book[0].data).toHaveLength(1);
  });
});
