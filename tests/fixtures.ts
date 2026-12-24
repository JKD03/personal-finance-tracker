// Test fixtures: an invented tracker workbook. Every name and figure here is made up.
import ExcelJS from 'exceljs';
import initSqlJs from 'sql.js';
import { SqlJsDriver } from '../src/lib/db/sqljsDriver';
import { migrate } from '../src/lib/db/schema';

export const DATES = ['2023-01-10', '2023-03-15', '2023-05-05', '2023-05-25', '2023-08-10', '2023-10-20'];

type Pair = [number | string | object, number | string | object];
const same = (...v: (number | string)[]): Pair[] => v.map((x) => [x, x]);

// [name, one [invested, current] pair per date]
export const ROWS: [string, Pair[]][] = [
  ['Mutual Funds', [[10000, 10100], [{ formula: 'SUM(7000+5000)', result: 12000 }, { formula: 'SUM(6900+4900)', result: 11800 }], [14000, 14600], [15000, 15500], [18000, 19000], [17000, 18200]]],
  ['Insurance Plan', [[4000, 4010], [4500, 4400], [5000, 5200], [5500, 5700], [6000, 6500], [6500, 7100]]],
  ['FD', same(30000, 30000, 30000, 30000, 30000, 30000)],
  ['RD', same(1000, 2000, 3000, 3000, 5000, 6000)],
  ['GOLD MF', [[5000, 7000], [6000, 8000], [6500, 8600], [7000, 9400], [8000, 9800], [8500, 11000]]],
  ['Silver MF', [[3000, 3600], [4000, 4500], [4200, 4900], [4500, 5300], [5000, 5100], [5500, 5900]]],
  ['Index MF', [[2000, 2050], [2100, 2150], [2200, 2300], [2300, 2400], [2500, 2650], [2600, 2750]]],
  ['Stocks', [[0, 0], [0, 0], [0, 0], [900, 890], [900, 850], [900, 940]]],
  ['PPF', [[5000, 5050], [5000, 5400], [5000, 5400], [5000, 5400], [5100, 5600], [5100, 5600]]],
  ['US Stocks', [['100$', '105.5$'], ['100$', '104$'], ['120$', '130$'], ['120$', '135$'], ['150$', '155$'], ['200$', '220$']]],
  ['Digital Gold', same('0g', '0g', '0g', '0.2g', '0.5g', '0.75g')],
  ['Gold Coins', same('2g', '2g', '2.5g', '2.5g', '2.5g', '2.5g')],
  ['NPS', same(2000, 2500, 2600, 3000, 4000, 5000)],
];

const amount = (v: unknown) => (typeof v === 'number' ? v : typeof v === 'object' ? (v as { result: number }).result : 0);
/** Sheet totals: rupee rows only, the way a "US stocks not included" total row adds up. */
export const SHEET_TOTALS = DATES.map((_, i) => [0, 1].map((k) => ROWS.reduce((t, [, pairs]) => t + amount(pairs[i][k]), 0)));
export const LATEST = { invested: SHEET_TOTALS[5][0], current: SHEET_TOTALS[5][1] };
export const PREVIOUS = { invested: SHEET_TOTALS[4][0], current: SHEET_TOTALS[4][1] };

export function buildTrackerWorkbook(opts: { includeOldBlock?: boolean } = {}) {
  const wb = new ExcelJS.Workbook();
  const ws = wb.addWorksheet('Sheet1');
  // Unrelated content above the tracker must be ignored.
  ws.getCell('C4').value = 'Budget';
  ws.getCell('D4').value = 1000;
  ws.getCell('D30').value = 'Notes';

  const startCol = 4; // column D
  DATES.forEach((d, i) => {
    ws.getRow(46).getCell(startCol + i * 2).value = new Date(d + 'T00:00:00Z');
    ws.getRow(46).getCell(startCol + i * 2 + 1).value = new Date(d + 'T00:00:00Z');
    ws.getRow(47).getCell(startCol + i * 2).value = 'Invested';
    ws.getRow(47).getCell(startCol + i * 2 + 1).value = 'Amount';
  });
  // Empty trailing header pairs.
  ws.getRow(47).getCell(16).value = 'Invested';
  ws.getRow(47).getCell(17).value = 'Amount';
  ROWS.forEach(([name, pairs], r) => {
    const vals = pairs.flat();
    const row = ws.getRow(48 + r);
    row.getCell(3).value = name;
    vals.forEach((v, c) => (row.getCell(startCol + c).value = v as ExcelJS.CellValue));
  });
  const totalRow = ws.getRow(61);
  totalRow.getCell(3).value = 'Total (US stocks not included)';
  SHEET_TOTALS.forEach(([inv, cur], i) => {
    totalRow.getCell(startCol + i * 2).value = { formula: 'SUM(x)', result: inv } as ExcelJS.CellValue;
    totalRow.getCell(startCol + i * 2 + 1).value = { formula: 'SUM(y)', result: cur } as ExcelJS.CellValue;
  });
  ws.getRow(62).getCell(3).value = 'Profit';

  if (opts.includeOldBlock) {
    // A second, older block further down, with typical data problems.
    const dates = ['2022-02-10', '2022-03-05', '2022-11-20', '2022-12-15'];
    dates.forEach((d, i) => {
      ws.getRow(80).getCell(5 + i * 2).value = new Date(d + 'T00:00:00Z');
      ws.getRow(81).getCell(5 + i * 2).value = 'Invested';
      ws.getRow(81).getCell(6 + i * 2).value = 'Amount';
    });
    const rows: [string, ...(number | string | object | null)[]][] = [
      ['Mutual Funds', 4000, 3900, { formula: 'SUM(12+30+4700)', result: 4742 }, { formula: 'SUM(4+0.7)*1000', result: 4700 }, 8000, 8300, 9000, 9100],
      ['PPF', 0, 0, 0, 0, 5000, 5200, 5000, 5200],
      ['NPS', 0, 0, 0, 0, 1500, 1510, 'None', 1800],
      ['US Stocks', 0, 0, 0, 0, '60$', '70$', '60$', '75$'],
    ];
    ws.getRow(83).getCell(3).value = { text: 'Fund link', hyperlink: 'https://example.invalid' };
    rows.forEach(([name, ...vals], r) => {
      const row = ws.getRow(82 + r);
      row.getCell(4).value = name;
      vals.forEach((v, c) => (row.getCell(5 + c).value = v as ExcelJS.CellValue));
    });
    const t = ws.getRow(86);
    t.getCell(4).value = 'Total (US stocks not included)';
    const sheetTotals = [[4000, 3900], [4742, 4700], [14500, 15010], [14000, 16100]];
    sheetTotals.forEach(([a, b], i) => {
      t.getCell(5 + i * 2).value = { formula: 'SUM(a)', result: a } as ExcelJS.CellValue;
      t.getCell(6 + i * 2).value = { formula: 'SUM(b)', result: b } as ExcelJS.CellValue;
    });
  }
  return wb;
}

export async function freshDb() {
  const SQL = await initSqlJs();
  const db = await SqlJsDriver.create(SQL);
  await migrate(db);
  return { SQL, db };
}
