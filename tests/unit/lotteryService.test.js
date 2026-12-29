import { beforeEach, describe, expect, it, vi } from 'vitest';

// Fake Supabase client that records query-builder calls.
const calls = [];
const result = { data: [], error: null, count: 0 };
const pages = []; // queued responses, consumed one per awaited query
const builder = new Proxy(
  {},
  {
    get(_, prop) {
      if (prop === 'then') return (resolve) => resolve(pages.length ? { data: pages.shift(), error: null } : result);
      return (...args) => {
        calls.push([prop, ...args]);
        return builder;
      };
    },
  },
);
const fakeClient = {
  from: (table) => {
    calls.push(['from', table]);
    return builder;
  },
  rpc: vi.fn(async () => ({ data: { draw_id: 'd1', replayed: false, total_selected: 3 }, error: null })),
};
vi.mock('../../src/lib/supabase', () => ({ supabase: fakeClient }));

const service = await import('../../src/services/lotteryService');

beforeEach(() => {
  calls.length = 0;
  vi.clearAllMocks();
  result.error = null;
  result.data = [];
  pages.length = 0;
});

describe('conductLottery', () => {
  it('calls the server function with the request id', async () => {
    await service.conductLottery(2026, 12, 'req-1');
    expect(fakeClient.rpc).toHaveBeenCalledWith('conduct_monthly_lottery', { p_year: 2026, p_month: 12, p_request_id: 'req-1' });
  });

  it('maps "already conducted" to a typed error carrying the draw id', async () => {
    fakeClient.rpc.mockResolvedValueOnce({ data: null, error: { code: 'PL001', message: 'already conducted', details: 'd9' } });
    const error = await service.conductLottery(2026, 12, 'r').catch((e) => e);
    expect(error).toBeInstanceOf(service.LotteryAlreadyConductedError);
    expect(error.drawId).toBe('d9');
  });

  it('passes through month and zero-eligible refusals, hides permission details', async () => {
    fakeClient.rpc.mockResolvedValueOnce({ data: null, error: { code: 'PL003', message: 'No beneficiaries are eligible.' } });
    await expect(service.conductLottery(2026, 12, 'r')).rejects.toThrow('No beneficiaries are eligible.');
    fakeClient.rpc.mockResolvedValueOnce({ data: null, error: { code: '42501', message: 'Not authorised' } });
    await expect(service.conductLottery(2026, 12, 'r')).rejects.toThrow('You are not authorised to perform this action.');
    fakeClient.rpc.mockResolvedValueOnce({ data: null, error: { code: 'PGRST202', message: 'missing' } });
    await expect(service.conductLottery(2026, 12, 'r')).rejects.toThrow(/migration 007/);
  });
});

describe('listSelections', () => {
  it('searches the snapshot columns, filters by priority and paginates', async () => {
    await service.listSelections({ drawId: 'd1', search: 'PRA-2026, (x)', priority: '2', page: 3, pageSize: 25 });
    expect(calls).toContainEqual(['from', 'lottery_selections']);
    expect(calls).toContainEqual(['eq', 'lottery_draw_id', 'd1']);
    expect(calls).toContainEqual(['or', 'beneficiary_code.ilike.*PRA-2026 x*,full_name_snapshot.ilike.*PRA-2026 x*']);
    expect(calls).toContainEqual(['eq', 'priority_category', 2]);
    expect(calls).toContainEqual(['range', 50, 74]);
  });

  it('never selects Aadhaar, mobile or address columns', async () => {
    await service.listSelections({ drawId: 'd1' });
    const select = calls.find((c) => c[0] === 'select')[1];
    expect(select).not.toMatch(/aadhaar|mobile|address/);
  });
});

describe('fetchAllSelections', () => {
  it('pages through all rows in selection order', async () => {
    pages.push(Array.from({ length: 1000 }, (_, i) => ({ id: i })), [{ id: 'last' }]);
    const rows = await service.fetchAllSelections('d1');
    expect(rows).toHaveLength(1001);
    expect(calls.filter((c) => c[0] === 'range')).toEqual([['range', 0, 999], ['range', 1000, 1999]]);
    expect(calls).toContainEqual(['order', 'selection_order', { ascending: true }]);
  });
});

describe('listDraws', () => {
  it('reads the summary view newest first', async () => {
    await service.listDraws({ page: 2, pageSize: 12 });
    expect(calls).toContainEqual(['from', 'lottery_draw_summary']);
    expect(calls).toContainEqual(['order', 'draw_year', { ascending: false }]);
    expect(calls).toContainEqual(['range', 12, 23]);
  });
});
