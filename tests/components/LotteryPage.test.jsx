import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('../../src/services/lotteryService', () => {
  class LotteryAlreadyConductedError extends Error {}
  return {
    LotteryAlreadyConductedError,
    getLotteryOverview: vi.fn(),
    conductLottery: vi.fn(),
    listSelections: vi.fn(async () => ({ rows: [], total: 0 })),
    fetchAllSelections: vi.fn(async () => []),
  };
});
let idCounter = 0;
vi.mock('../../src/services/beneficiaryService', () => ({ newSubmissionId: () => `req-${(idCounter += 1)}` }));
vi.mock('react-hot-toast', () => ({ default: { success: vi.fn(), error: vi.fn() } }));

const service = await import('../../src/services/lotteryService');
const { default: toast } = await import('react-hot-toast');
const { default: LotteryPage } = await import('../../src/pages/lottery/LotteryPage');
const { currentIstMonth, addMonths } = await import('../../src/utils/lottery');

const NOW = currentIstMonth();

function overview({ eligible = { 1: 10, 2: 20, 3: 30 }, draw = null, monthAllowed = true } = {}) {
  const total = eligible[1] + eligible[2] + eligible[3];
  const a1 = Math.min(eligible[1], 200);
  const a2 = Math.min(eligible[2], 200 - a1);
  const a3 = Math.min(eligible[3], 200 - a1 - a2);
  return {
    year: NOW.year,
    month: NOW.month,
    preview_date: '2026-12-28',
    policy: { version: '2026-12-provisional' },
    target: 200,
    total_registered: total + 5,
    eligible: { ...eligible, total },
    expected: { 1: a1, 2: a2, 3: a3, total: a1 + a2 + a3, shortfall: 200 - (a1 + a2 + a3) },
    draw,
    month_allowed: monthAllowed,
    can_conduct: monthAllowed && !draw,
  };
}

const DRAW = {
  id: 'd1', draw_year: NOW.year, draw_month: NOW.month, lottery_date: '2026-12-28', conducted_at: '2026-12-28T06:30:00Z',
  conducted_by_email: 'admin@example.org', target_count: 200, total_selected: 60, eligible_total: 60, shortfall: 140,
  eligible_priority_1: 10, eligible_priority_2: 20, eligible_priority_3: 30,
  selected_priority_1: 10, selected_priority_2: 20, selected_priority_3: 30,
  pending_collections: 60, completed_collections: 0, policy_version: '2026-12-provisional', results_sha256: 'ab',
};

function renderPage(path = '/lottery') {
  return render(
    <MemoryRouter initialEntries={[path]}>
      <LotteryPage />
    </MemoryRouter>,
  );
}

beforeEach(() => {
  vi.clearAllMocks();
  idCounter = 0;
});

describe('LotteryPage', () => {
  it('shows eligibility, the expected breakdown and a shortfall warning', async () => {
    service.getLotteryOverview.mockResolvedValue(overview());
    renderPage();
    expect(await screen.findByText(/Only 60 women are eligible/)).toBeInTheDocument();
    expect(screen.getByText(/shortfall of 140 will be recorded/)).toBeInTheDocument();
    expect(service.getLotteryOverview).toHaveBeenCalledWith(NOW.year, NOW.month);
    expect(screen.getByRole('button', { name: 'Conduct lottery' })).toBeEnabled();
  });

  it('requires confirmation and acknowledgement, then conducts once and shows the results', async () => {
    const user = userEvent.setup();
    service.getLotteryOverview.mockResolvedValueOnce(overview()).mockResolvedValue(overview({ draw: DRAW }));
    service.conductLottery.mockResolvedValue({ draw_id: 'd1', replayed: false, total_selected: 60 });
    renderPage();
    await user.click(await screen.findByRole('button', { name: 'Conduct lottery' }));

    const dialog = screen.getByRole('dialog');
    expect(within(dialog).getByText(/randomly select/)).toHaveTextContent('60: 10 from Priority 1, 20 from Priority 2 and 30 from Priority 3');
    const confirm = within(dialog).getByRole('button', { name: 'Conduct lottery' });
    expect(confirm).toBeDisabled();
    await user.click(within(dialog).getByRole('checkbox'));
    expect(confirm).toBeEnabled();
    await user.click(confirm);

    await waitFor(() => expect(service.conductLottery).toHaveBeenCalledTimes(1));
    expect(service.conductLottery).toHaveBeenCalledWith(NOW.year, NOW.month, expect.stringMatching(/^req-/));
    expect(await screen.findByText(/results are final/)).toBeInTheDocument();
    expect(screen.getByText('Selected women')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Conduct lottery' })).not.toBeInTheDocument();
    expect(toast.success).toHaveBeenCalledWith(expect.stringMatching(/60 women selected/), expect.anything());
  });

  it('reuses the same request id when retrying after a failure', async () => {
    const user = userEvent.setup();
    service.getLotteryOverview.mockResolvedValue(overview());
    service.conductLottery.mockRejectedValueOnce(new Error('Network error')).mockResolvedValue({ draw_id: 'd1', replayed: true, total_selected: 60 });
    renderPage();
    for (let attempt = 0; attempt < 2; attempt += 1) {
      await user.click(await screen.findByRole('button', { name: 'Conduct lottery' }));
      const dialog = screen.getByRole('dialog');
      await user.click(within(dialog).getByRole('checkbox'));
      await user.click(within(dialog).getByRole('button', { name: 'Conduct lottery' }));
      await waitFor(() => expect(service.conductLottery).toHaveBeenCalledTimes(attempt + 1));
    }
    const [first, second] = service.conductLottery.mock.calls.map((c) => c[2]);
    expect(second).toBe(first);
    expect(toast.error).toHaveBeenCalledWith('Network error', expect.anything());
  });

  it('blocks the lottery when nobody is eligible', async () => {
    service.getLotteryOverview.mockResolvedValue(overview({ eligible: { 1: 0, 2: 0, 3: 0 } }));
    renderPage();
    expect(await screen.findByText(/No women are eligible right now/)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Conduct lottery' })).toBeDisabled();
  });

  it('does not allow conducting a past month', async () => {
    const past = addMonths(NOW, -1);
    service.getLotteryOverview.mockResolvedValue({ ...overview({ monthAllowed: false }), year: past.year, month: past.month });
    renderPage(`/lottery?year=${past.year}&month=${past.month}`);
    expect(await screen.findByText(/only be conducted for the current month or the next month/)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Conduct lottery' })).toBeDisabled();
    expect(service.getLotteryOverview).toHaveBeenCalledWith(past.year, past.month);
  });

  it('shows a conducted lottery read-only with its results', async () => {
    service.getLotteryOverview.mockResolvedValue(overview({ draw: DRAW }));
    renderPage();
    expect(await screen.findByText(/Shortfall of 140/)).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Conduct lottery' })).not.toBeInTheDocument();
    await waitFor(() => expect(service.listSelections).toHaveBeenCalledWith(expect.objectContaining({ drawId: 'd1' })));
  });
});
