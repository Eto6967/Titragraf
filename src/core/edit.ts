// A mérési pontok szerkesztése (táblázatos felület). Nincs benne DOM, így Node-ban tesztelhető.
// Minden módosítás növeli a mérés `rev` számlálóját, ebből veszi észre a kiértékelés gyorsítótára a változást.

import type { Measurement, Point } from './types.ts';
import { parseNumber } from './parse.ts';

export const MAX_ROWS = 100000;
export const MAX_SCALE = 2000; // az előre kitöltött fogyás-sor legfeljebb ennyi lépés (a táblázat 3000 sort rajzol ki)

const isEmpty = (p: Point): boolean => !Number.isFinite(p.v) && !Number.isFinite(p.y);

function trimTail(m: Measurement): void {
  while (m.points.length > 0 && isEmpty(m.points[m.points.length - 1])) m.points.pop();
}

/** Egy cella beírása (col: 0 = fogyás, 1 = jel). null / NaN = cella törlése. A tábla végét szükség szerint bővíti. */
export function setCell(m: Measurement, row: number, col: 0 | 1, value: number | null): void {
  const v = value === null || !Number.isFinite(value) ? NaN : value;
  if (row < 0 || row >= MAX_ROWS) return;
  if (row >= m.points.length && Number.isNaN(v)) return; // üres cella a tábla vége után: nincs mit tenni
  while (m.points.length <= row) m.points.push({ v: NaN, y: NaN });
  if (col === 0) m.points[row].v = v;
  else m.points[row].y = v;
  trimTail(m);
  m.rev++;
}

export function removeRow(m: Measurement, row: number): void {
  if (row < 0 || row >= m.points.length) return;
  m.points.splice(row, 1);
  m.rev++;
}

export function clearPoints(m: Measurement): void {
  m.points = [];
  m.rev++;
}

/** Üres sorok törlése, a többi rendezése a fogyás szerint (a hiányos sorok a végére kerülnek). Visszaadja a törölt sorok számát. */
export function tidyRows(m: Measurement): number {
  const before = m.points.length;
  const kept = m.points.filter((p) => !isEmpty(p));
  kept.sort((a, b) => {
    const an = Number.isNaN(a.v);
    const bn = Number.isNaN(b.v);
    return an || bn ? Number(an) - Number(bn) : a.v - b.v;
  });
  m.points = kept;
  m.rev++;
  return before - kept.length;
}

export interface Clipboard {
  cells: (number | null)[][]; // soronként; null = üres vagy nem szám
  header: boolean; // az első (szöveges) sort fejlécnek vettük és kihagytuk
}

/**
 * Excelből, LibreOffice-ból vagy szövegfájlból másolt táblázat értelmezése (tabulátor vagy ';' elválasztóval,
 * tizedesvesszővel vagy ponttal). null, ha egyetlen értékről van szó: azt a beviteli mező maga kezeli.
 */
export function parseClipboard(text: string): Clipboard | null {
  const lines = text.replace(/ /g, ' ').split(/\r\n|\n|\r/);
  while (lines.length > 0 && lines[lines.length - 1].trim() === '') lines.pop();
  if (lines.length === 0) return null;
  const sep = lines.some((l) => l.includes('\t')) ? '\t' : lines.some((l) => l.includes(';')) ? ';' : null;
  if (lines.length === 1 && sep === null) return null;

  let grid = lines.map((l) => (sep ? l.split(sep) : [l]).map((s) => s.trim()));
  const num = (s: string): number => parseNumber(s, true);
  let header = false;
  if (grid.length > 1 && grid[0].some((s) => s !== '') && grid[0].every((s) => s === '' || !Number.isFinite(num(s)))) {
    header = true;
    grid = grid.slice(1);
  }
  return { cells: grid.map((r) => r.map((s) => (Number.isFinite(num(s)) ? num(s) : null))), header };
}

/** Beillesztés a (row, col) cellától kezdve. Két oszlopnál mindkettő, egynél csak az aktuális oszlop töltődik. Visszaadja a sorok számát. */
export function pasteCells(m: Measurement, row: number, col: 0 | 1, cells: (number | null)[][]): number {
  const rows = Math.min(cells.length, MAX_ROWS - row);
  if (rows <= 0) return 0;
  while (m.points.length < row + rows) m.points.push({ v: NaN, y: NaN });
  for (let k = 0; k < rows; k++) {
    cells[k].forEach((val, j) => {
      const c = col + j;
      if (c > 1) return;
      const v = val === null ? NaN : val;
      if (c === 0) m.points[row + k].v = v;
      else m.points[row + k].y = v;
    });
  }
  trimTail(m);
  m.rev++;
  return rows;
}

/** Kerekítés a lebegőpontos hibák (0,1 × 3 = 0,30000000000000004) ellen. */
const tidyNum = (x: number): number => Math.round(x * 1e9) / 1e9;

/** A fogyás-sor értékei: 0, lépés, 2·lépés, … count·lépés, vagyis count + 1 pont. A count 0…MAX_SCALE közé szorul. */
export function scaleValues(count: number, step = 1): number[] {
  const n = Number.isFinite(count) ? Math.min(MAX_SCALE, Math.max(0, Math.floor(count))) : 0;
  const st = Number.isFinite(step) && step > 0 ? step : 1;
  return Array.from({ length: n + 1 }, (_, i) => tidyNum(i * st));
}

/** Üres mérési pontok előre kitöltött fogyással (a jel üres). count = 0 vagy érvénytelen: nincs előre kitöltés. */
export function prefilledPoints(count: number, step = 1): Point[] {
  if (!Number.isFinite(count) || count < 1) return [];
  return scaleValues(count, step).map((v) => ({ v, y: NaN }));
}

/**
 * A fogyás oszlop (újra)kitöltése 0-tól count·lépésig, a már beírt mért jelek a helyükön maradnak (sor szerint).
 * A végén a felesleges sorokat törli, ha a jelük üres; ha van bennük adat, azokat meghagyja.
 * Visszaadja a megmaradt, a tartományon kívüli adatos sorok számát.
 */
export function applyScale(m: Measurement, count: number, step = 1): number {
  const xs = scaleValues(count, step);
  while (m.points.length < xs.length) m.points.push({ v: NaN, y: NaN });
  xs.forEach((v, i) => (m.points[i].v = v));
  let kept = 0;
  for (let i = m.points.length - 1; i >= xs.length; i--) {
    if (Number.isFinite(m.points[i].y)) kept++;
    else m.points.splice(i, 1);
  }
  trimTail(m);
  m.rev++;
  return kept;
}
