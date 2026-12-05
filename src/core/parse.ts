// Mérési adatfájlok beolvasása. A magyar műszerexportok jellemzően ';' elválasztóval,
// tizedesvesszővel és gyakran Windows-1250 kódolással készülnek, ezeket automatikusan kezeljük.

import type { Mode } from './types.ts';

export interface ParsedTable {
  delimiter: string;
  headers: string[];
  rows: number[][]; // NaN, ahol a cella nem szám
  numeric: boolean[]; // oszloponként: túlnyomórészt számokat tartalmaz
  skipped: number; // figyelmen kívül hagyott, nem adatsor jellegű sorok
  autoX?: boolean; // a fájlban csak egy számoszlop volt: a 0. oszlop (a fogyás) a sorszámból készült, 0, 1, 2 …
}

const DELIMS = [';', '\t', ' ', ','];

/** UTF-16 / UTF-8 / Windows-1250 felismerés. */
export function decodeText(bytes: Uint8Array): string {
  if (bytes.length >= 2 && bytes[0] === 0xff && bytes[1] === 0xfe) {
    return new TextDecoder('utf-16le').decode(bytes.subarray(2));
  }
  if (bytes.length >= 2 && bytes[0] === 0xfe && bytes[1] === 0xff) {
    return new TextDecoder('utf-16be').decode(bytes.subarray(2));
  }
  try {
    return new TextDecoder('utf-8', { fatal: true }).decode(bytes).replace(/^\uFEFF/, '');
  } catch {
    return new TextDecoder('windows-1250').decode(bytes);
  }
}

export function parseNumber(s: string, decimalComma: boolean): number {
  // Az Excel és a Word néha valódi mínuszjelet (−) vagy gondolatjelet (–) tesz a kötőjel helyére
  let t = s.trim().replace(/^"|"$/g, '').replace(/^[\u2212\u2013\u2012]/, '-');
  if (t === '') return NaN;
  if (decimalComma) t = t.replace(',', '.');
  if (!/^[+-]?(\d+\.?\d*|\.\d+)([eE][+-]?\d+)?$/.test(t)) return NaN;
  return Number(t);
}

function splitLine(line: string, d: string): string[] {
  return d === ' ' ? line.split(/\s+/) : line.split(d).map((s) => s.trim());
}

export function parseTable(text: string): ParsedTable | null {
  const lines = text
    .split(/\r\n|\n|\r/)
    .map((l) => l.trim())
    .filter((l) => l !== '' && !l.startsWith('#'));
  if (lines.length < 2) return null;

  // Elválasztó: amelyik a legtöbb sort tudja legalább két számra bontani. Döntetlennél a sorrend számít.
  const sample = lines.slice(0, 80);
  let delimiter = '';
  let bestScore = 0;
  for (const d of DELIMS) {
    let score = 0;
    for (const l of sample) {
      const f = splitLine(l, d);
      if (f.length >= 2 && f.filter((c) => Number.isFinite(parseNumber(c, d !== ','))).length >= 2) score++;
    }
    if (score > bestScore) {
      delimiter = d;
      bestScore = score;
    }
  }
  if (!delimiter) return tableFromGrid(lines.map((l) => [l]));

  const decimalComma = delimiter !== ',';
  let header: string[] | null = null;
  const rows: number[][] = [];
  let skipped = 0;
  for (const l of lines) {
    const f = splitLine(l, delimiter);
    const nums = f.map((c) => parseNumber(c, decimalComma));
    if (f.length >= 2 && nums.filter(Number.isFinite).length >= 2) rows.push(nums);
    else if (rows.length === 0) header = f; // az utolsó nem szám sor az adatok előtt a fejléc
    else skipped++;
  }
  if (rows.length < 2) return null;

  const ncols = rows.reduce((m, r) => Math.max(m, r.length), 0);
  for (const r of rows) while (r.length < ncols) r.push(NaN);
  const numeric = Array.from({ length: ncols }, (_, c) => rows.filter((r) => Number.isFinite(r[c])).length >= 0.8 * rows.length);
  const headers = Array.from({ length: ncols }, (_, c) => (header && header[c] ? header[c].replace(/^"|"$/g, '') : '') || `Oszlop ${c + 1}`);
  return { delimiter, headers, rows, numeric, skipped };
}

/** Az oszlopfejlécből megtippeli a mérés típusát és mértékegységét. */
export function guessKind(header: string): { mode: Mode; unit: string } | null {
  const h = header.toLowerCase();
  if (/(^|[^a-z])ph([^a-z]|$)/.test(h)) return { mode: 'pot', unit: 'pH' };
  if (/(^|[^a-z])mv([^a-z]|$)|millivolt|potenc/.test(h)) return { mode: 'pot', unit: 'mV' };
  if (/(^|[^a-z])[µμu]s(\/cm|[^a-z]|$)/.test(h)) return { mode: 'cond', unit: h.includes('/cm') ? 'µS/cm' : 'µS' };
  if (/(^|[^a-z])ms(\/cm|[^a-z]|$)/.test(h)) return { mode: 'cond', unit: h.includes('/cm') ? 'mS/cm' : 'mS' };
  if (/vezet|kond|cond|κ/.test(h)) return { mode: 'cond', unit: 'mS/cm' };
  return null;
}

export type GridCell = string | number | null;

/** „1 234,5” vagy „−12,5”: a szövegként tárolt szám tisztítása (szóközök, nemtörő szóköz, Unicode mínusz). */
function cleanCellText(c: string): string {
  const t = c.trim();
  return /^[+\-\u2212\u2013]?\d{1,3}([ \u00a0\u202f\u2009]\d{3})+([.,]\d+)?$/.test(t) ? t.replace(/[ \u00a0\u202f\u2009]/g, '') : t;
}

/**
 * Cellarácsból (Excel-munkalapból, egyoszlopos szövegből) táblázatot épít.
 * - A számok közt a negatív és a pozitív érték is lehet (mV), a szövegként tárolt szám is megy, tizedesvesszővel is.
 * - Két vagy több számoszlopnál a legelső számoszlop a fogyás, a másik a jel (a párbeszédben átállítható).
 * - Ha csak egyetlen számoszlop van (csak a mért jelek), a fogyás a sorszámból készül: 0, 1, 2 …
 *   A lépésköz a beolvasó ablak szorzójával adható meg.
 */
export function tableFromGrid(grid: GridCell[][]): ParsedTable | null {
  const cells = grid.map((r) => r.map((c) => (typeof c === 'number' ? (Number.isFinite(c) ? c : NaN) : c == null ? NaN : parseNumber(cleanCellText(c), true))));
  const counts = cells.map((r) => r.filter(Number.isFinite).length);
  const withNumber = counts.filter((n) => n >= 1).length;
  if (withNumber < 2) return null;
  // Ha a számos sorok többségében legalább két szám van, kétoszlopos az adat; különben egyoszlopos.
  const multi = counts.filter((n) => n >= 2).length >= 0.5 * withNumber;
  const need = multi ? 2 : 1;

  const first = counts.findIndex((n) => n >= need);
  if (first < 0) return null;
  let header: GridCell[] | null = null;
  for (let i = first - 1; i >= 0; i--) {
    if (grid[i].some((c) => c !== null && String(c).trim() !== '')) {
      header = grid[i];
      break;
    }
  }

  const pos: number[] = []; // az adatsor helye a munkalapon (a fogyás sorszámához)
  const rows: number[][] = [];
  let skipped = 0;
  for (let i = first; i < cells.length; i++) {
    if (counts[i] >= need) {
      rows.push(cells[i].slice());
      pos.push(i - first);
    } else if (grid[i].some((c) => c !== null && String(c).trim() !== '')) skipped++;
  }
  if (rows.length < 2) return null;

  const ncols = rows.reduce((m, r) => Math.max(m, r.length), 0);
  for (const r of rows) while (r.length < ncols) r.push(NaN);
  const numeric = Array.from({ length: ncols }, (_, c) => rows.filter((r) => Number.isFinite(r[c])).length >= 0.8 * rows.length);
  const headers = Array.from({ length: ncols }, (_, c) => {
    const h = header?.[c];
    return (h !== null && h !== undefined ? String(h).trim() : '') || `Oszlop ${c + 1}`;
  });

  if (numeric.filter(Boolean).length === 0) return null;
  if (numeric.filter(Boolean).length === 1) {
    // csak a mért jelek vannak meg: elé tesszük a sorszámból készült fogyást
    rows.forEach((r, i) => r.unshift(pos[i]));
    numeric.unshift(true);
    headers.unshift('Fogyás (sorszám)');
    return { delimiter: '', headers, rows, numeric, skipped, autoX: true };
  }
  return { delimiter: '', headers, rows, numeric, skipped };
}

/** A mért jel értékeiből: negatív érték vezetésmérésnél nem fordul elő, tehát ez potenciometria (mV). */
export function guessKindFromValues(values: number[]): { mode: Mode; unit: string } | null {
  return values.some((v) => Number.isFinite(v) && v < 0) ? { mode: 'pot', unit: 'mV' } : null;
}
