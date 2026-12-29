import { EXPORT_COLUMNS, drawSummaryRows, lotteryFileName, selectionExportRows } from './lottery';

/**
 * Sheets for one lottery in write-excel-file v4 form. Pure, so it can be tested.
 * Every cell is typed String/Number (never 'Formula'), so text that starts
 * with "=" is stored as text and cannot run as a spreadsheet formula.
 */
export function buildLotteryWorkbook(draw, selections) {
  const header = EXPORT_COLUMNS.map((c) => ({ type: String, value: c.header, fontWeight: 'bold' }));
  const results = [
    header,
    ...selectionExportRows(selections).map((row) =>
      EXPORT_COLUMNS.map((c) => (row[c.key] == null || row[c.key] === '' ? null : { type: c.type, value: row[c.key] })),
    ),
  ];
  const summary = [
    [{ type: String, value: 'Item', fontWeight: 'bold' }, { type: String, value: 'Value', fontWeight: 'bold' }],
    ...drawSummaryRows(draw).map(([label, value]) => [
      { type: String, value: label },
      typeof value === 'number' ? { type: Number, value } : { type: String, value: value == null ? '—' : String(value) },
    ]),
  ];
  return {
    fileName: lotteryFileName(draw),
    sheets: [
      { data: results, sheet: 'Selected women', columns: EXPORT_COLUMNS.map((c) => ({ width: c.width })), stickyRowsCount: 1 },
      { data: summary, sheet: 'Summary', columns: [{ width: 34 }, { width: 70 }] },
    ],
  };
}

/** Downloads the lottery results as .xlsx (library loaded only when needed). */
export async function downloadLotteryWorkbook(draw, selections) {
  const { default: writeExcelFile } = await import('write-excel-file/browser');
  const { sheets, fileName } = buildLotteryWorkbook(draw, selections);
  await writeExcelFile(sheets).toFile(fileName);
}
