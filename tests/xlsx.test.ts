import { test } from 'node:test';
import assert from 'node:assert/strict';
import { strToU8, zipSync } from 'fflate';
import { XlsxError, looksLikeXlsx, readXlsx } from '../src/core/xlsx.ts';
import { guessKindFromValues, parseNumber, parseTable, tableFromGrid } from '../src/core/parse.ts';

/** Kis .xlsx-et épít: minden munkalap egy sor-lista, a cella szám, szöveg (közös karakterlánc) vagy null. */
function makeXlsx(sheets: { name: string; rows: (string | number | null)[][]; state?: string }[], opts: { inline?: boolean } = {}): Uint8Array {
  const strings: string[] = [];
  const sst = (s: string) => {
    let i = strings.indexOf(s);
    if (i < 0) i = strings.push(s) - 1;
    return i;
  };
  const col = (c: number) => String.fromCharCode(65 + c);
  const files: Record<string, Uint8Array> = {};
  sheets.forEach((sh, si) => {
    const rows = sh.rows
      .map((r, ri) => {
        const cs = r
          .map((v, ci) => {
            if (v === null) return '';
            const ref = `${col(ci)}${ri + 1}`;
            if (typeof v === 'number') return `<c r="${ref}"><v>${v}</v></c>`;
            if (opts.inline) return `<c r="${ref}" t="inlineStr"><is><t>${v}</t></is></c>`;
            return `<c r="${ref}" t="s"><v>${sst(v)}</v></c>`;
          })
          .join('');
        return `<row r="${ri + 1}">${cs}</row>`;
      })
      .join('');
    files[`xl/worksheets/sheet${si + 1}.xml`] = strToU8(`<?xml version="1.0"?><worksheet><sheetData>${rows}</sheetData></worksheet>`);
  });
  files['xl/workbook.xml'] = strToU8(
    `<?xml version="1.0"?><workbook xmlns:r="x"><sheets>${sheets.map((s, i) => `<sheet name="${s.name}" sheetId="${i + 1}"${s.state ? ` state="${s.state}"` : ''} r:id="rId${i + 1}"/>`).join('')}</sheets></workbook>`,
  );
  files['xl/_rels/workbook.xml.rels'] = strToU8(
    `<?xml version="1.0"?><Relationships>${sheets.map((_, i) => `<Relationship Id="rId${i + 1}" Type="x/worksheet" Target="worksheets/sheet${i + 1}.xml"/>`).join('')}</Relationships>`,
  );
  if (!opts.inline) files['xl/sharedStrings.xml'] = strToU8(`<?xml version="1.0"?><sst>${strings.map((s) => `<si><t>${s}</t></si>`).join('')}</sst>`);
  return zipSync(files);
}

test('xlsx: két oszlop, fejléc, negatív és pozitív mV, a fogyás sorszámszerű', () => {
  const bytes = makeXlsx([
    {
      name: 'Mérés',
      rows: [
        ['Fogyás (mL)', 'Potenciál (mV)'],
        [0, -120.5],
        [1, -80],
        [2, 15.25],
        [3, 210],
      ],
    },
  ]);
  assert.ok(looksLikeXlsx(bytes));
  const sheets = readXlsx(bytes);
  assert.equal(sheets.length, 1);
  assert.equal(sheets[0].name, 'Mérés');
  const t = tableFromGrid(sheets[0].rows);
  assert.ok(t);
  assert.equal(t.autoX, undefined);
  assert.deepEqual(t.headers, ['Fogyás (mL)', 'Potenciál (mV)']);
  assert.deepEqual(t.rows, [
    [0, -120.5],
    [1, -80],
    [2, 15.25],
    [3, 210],
  ]);
  assert.deepEqual(t.numeric, [true, true]);
});

test('xlsx: csak a mért jelek vannak egy oszlopban, a fogyás 0, 1, 2 … lesz', () => {
  const t = tableFromGrid(readXlsx(makeXlsx([{ name: 'Munka1', rows: [['mV'], [-250], [-120], [30], [180], [260]] }]))[0].rows);
  assert.ok(t);
  assert.equal(t.autoX, true);
  assert.deepEqual(t.rows.map((r) => r[0]), [0, 1, 2, 3, 4]);
  assert.deepEqual(t.rows.map((r) => r[1]), [-250, -120, 30, 180, 260]);
  assert.equal(t.headers[1], 'mV');
  assert.deepEqual(t.numeric, [true, true]);
});

test('xlsx: fejléc nélküli egyoszlopos adat, és az üres sor megtartja a fogyás helyét', () => {
  const t = tableFromGrid(readXlsx(makeXlsx([{ name: 'a', rows: [[-5], [-1], [null], [4], [9]] }]))[0].rows);
  assert.ok(t);
  assert.equal(t.autoX, true);
  assert.deepEqual(t.rows.map((r) => r[0]), [0, 1, 3, 4]); // a 2. sor üres, a fogyás oda nem kerül
  assert.deepEqual(t.rows.map((r) => r[1]), [-5, -1, 4, 9]);
});

test('xlsx: szövegként tárolt számok (tizedesvessző, Unicode mínusz, ezres tagolás) és inline szöveg', () => {
  const bytes = makeXlsx(
    [
      {
        name: 'x',
        rows: [
          ['V', 'E'],
          ['0', '−12,5'],
          ['1', '−3,25'],
          ['2', '1 234,5'],
          ['3', '7'],
        ],
      },
    ],
    { inline: true },
  );
  const t = tableFromGrid(readXlsx(bytes)[0].rows);
  assert.ok(t);
  assert.deepEqual(t.rows, [
    [0, -12.5],
    [1, -3.25],
    [2, 1234.5],
    [3, 7],
  ]);
});

test('xlsx: több munkalap, a rejtett kimarad; közös karakterláncok és XML-entitások', () => {
  const bytes = makeXlsx([
    { name: 'Adatok &amp; jegyzet', rows: [['A', 'B'], [1, 2], [2, 3], [3, 5]] },
    { name: 'Rejtett', rows: [[1, 2]], state: 'hidden' },
    { name: 'Második', rows: [['x', 'y'], [0, 1], [1, 4], [2, 9]] },
  ]);
  const sheets = readXlsx(bytes);
  assert.deepEqual(sheets.map((s) => s.name), ['Adatok & jegyzet', 'Második']);
  assert.equal(tableFromGrid(sheets[1].rows)?.rows.length, 3);
});

test('xlsx: fejléc előtti címsor nem zavar, adatok közti szöveges sor kimarad', () => {
  const t = tableFromGrid(
    readXlsx(
      makeXlsx([
        {
          name: 's',
          rows: [
            ['Titrálás, 2026. dec. 5.'],
            ['Fogyás', 'mV'],
            [0, -100],
            [1, -50],
            ['megjegyzés'],
            [2, 40],
          ],
        },
      ]),
    )[0].rows,
  );
  assert.ok(t);
  assert.deepEqual(t.headers, ['Fogyás', 'mV']);
  assert.equal(t.rows.length, 3);
  assert.equal(t.skipped, 1);
});

test('xlsx: régi .xls és nem zip fájl érthető hibát ad', () => {
  const ole = new Uint8Array([0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1, 0, 0]);
  assert.throws(() => readXlsx(ole), (e: unknown) => e instanceof XlsxError && /\.xlsx/.test(e.message));
  assert.throws(() => readXlsx(strToU8('csak szöveg, nem zip')), XlsxError);
  assert.throws(() => readXlsx(new Uint8Array([0x50, 0x4b, 0x03, 0x04, 1, 2, 3, 4, 5, 6])), XlsxError);
});

test('tableFromGrid: túl kevés szám esetén null', () => {
  assert.equal(tableFromGrid([['cím'], ['csak szöveg']]), null);
  assert.equal(tableFromGrid([[1]]), null);
});

test('parseNumber: Unicode mínusz és gondolatjel is negatív szám', () => {
  assert.equal(parseNumber('−12,5', true), -12.5);
  assert.equal(parseNumber('–3', true), -3);
  assert.ok(Number.isNaN(parseNumber('1−2', true)));
});

test('szöveges fájl: egyetlen oszlopnyi mért jel is beolvasható (fogyás sorszámból)', () => {
  const t = parseTable('mV\n-100\n-40\n25\n130\n');
  assert.ok(t);
  assert.equal(t.autoX, true);
  assert.deepEqual(t.rows.map((r) => r[1]), [-100, -40, 25, 130]);
});

test('guessKindFromValues: negatív jel csak potenciometria lehet', () => {
  assert.deepEqual(guessKindFromValues([12, -3, 40]), { mode: 'pot', unit: 'mV' });
  assert.equal(guessKindFromValues([0.5, 1.2, 3]), null);
});
