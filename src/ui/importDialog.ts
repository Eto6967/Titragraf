// Fájl beolvasása előtt megkérdezi, melyik oszlop a fogyás és melyik a jel, és hogy minek hívjuk őket.

import type { Mode, Point } from '../core/types.ts';
import { DEFAULT_X_NAME, DEFAULT_X_UNIT, UNITS, cleanName, cleanUnit, defaultYName } from '../core/types.ts';
import type { ParsedTable } from '../core/parse.ts';
import { guessKind, guessKindFromValues } from '../core/parse.ts';
import { $, esc, fmt, readNumber } from './dom.ts';
import { setYSuggestions, unitsAfterModeChange } from './axes.ts';

export interface ImportChoice {
  name: string;
  mode: Mode;
  unit: string; // a mért jel mértékegysége
  yName: string;
  xName: string;
  xUnit: string;
  points: Point[];
}

let wired = false;
export interface ImportSheet {
  name: string; // munkalap neve (szöveges fájlnál üres)
  table: ParsedTable;
}

let session: { fileName: string; sheets: ImportSheet[]; idx: number; resolve: (c: ImportChoice | null) => void } | null = null;
let lastMode: Mode = 'cond';

const dlg = () => $<HTMLDialogElement>('#imp-dlg');
const sel = (id: string) => $<HTMLSelectElement>(id);
const inp = (id: string) => $<HTMLInputElement>(id);

/** Az átváltási szorzó; érvénytelen vagy nem pozitív értéknél null. */
function factor(): number | null {
  const k = readNumber(inp('#imp-xfactor').value);
  return k !== null && k > 0 ? k : null;
}

function currentPoints(table: ParsedTable): Point[] {
  const x = Number(sel('#imp-x').value);
  const y = Number(sel('#imp-y').value);
  const k = factor() ?? 1;
  return table.rows.map((r) => ({ v: r[x] * k, y: r[y] })).filter((p) => Number.isFinite(p.v) && Number.isFinite(p.y));
}

function update(): void {
  if (!session) return;
  const info = $('#imp-info');
  const ok = $<HTMLButtonElement>('#imp-ok');
  if (sel('#imp-x').value === sel('#imp-y').value) {
    info.textContent = 'A fogyás és a jel oszlopa nem lehet ugyanaz.';
    ok.disabled = true;
    return;
  }
  if (factor() === null) {
    info.textContent = 'Az átváltási szorzó pozitív szám legyen (alapból 1).';
    ok.disabled = true;
    return;
  }
  const pts = currentPoints(session.sheets[session.idx].table);
  if (pts.length < 3) {
    info.textContent = 'Legalább 3 érvényes számpár kell. Nézd meg, jó oszlopokat választottál-e.';
    ok.disabled = true;
    return;
  }
  const falling = pts.filter((p, i) => i > 0 && p.v < pts[i - 1].v).length;
  const vMin = pts.reduce((m, p) => Math.min(m, p.v), Infinity);
  const vMax = pts.reduce((m, p) => Math.max(m, p.v), -Infinity);
  const unit = cleanUnit(inp('#imp-xunit').value);
  let msg = `${pts.length} érvényes pont, a fogyás ${fmt(vMin, 2)} és ${fmt(vMax, 2)}${unit ? ' ' + unit : ''} között.`;
  if (session.sheets[session.idx].table.autoX && Number(sel('#imp-x').value) === 0) {
    msg += ' A fájlban csak a mért jelek vannak, ezért a fogyást a sorszámból állítottam elő (0, 1, 2 …). Ha nem 1 egységenként lépsz, a szorzóban add meg a lépésközt.';
  } else if (falling > 0.1 * pts.length) msg += ' Figyelem: a fogyás oszlopa nem növekvő, biztosan ez a fogyás?';
  info.textContent = msg;
  ok.disabled = false;
}

function wire(): void {
  if (wired) return;
  wired = true;
  for (const id of ['#imp-x', '#imp-y']) sel(id).addEventListener('change', update);
  sel('#imp-sheet').addEventListener('change', () => {
    if (!session) return;
    session.idx = Number(sel('#imp-sheet').value);
    fill();
  });
  for (const id of ['#imp-xfactor', '#imp-xunit']) inp(id).addEventListener('input', update);
  sel('#imp-mode').addEventListener('change', () => {
    const to = sel('#imp-mode').value as Mode;
    const next = unitsAfterModeChange(lastMode, to, inp('#imp-yname').value.trim(), inp('#imp-yunit').value.trim());
    inp('#imp-yname').value = next.yName;
    inp('#imp-yunit').value = next.unit;
    setYSuggestions(to);
    lastMode = to;
    update();
  });
  $('#imp-cancel').addEventListener('click', () => dlg().close('cancel'));
  $('#imp-ok').addEventListener('click', () => dlg().close('ok'));
  dlg().addEventListener('close', () => {
    if (!session) return;
    const s = session;
    session = null;
    if (dlg().returnValue !== 'ok') return s.resolve(null);
    const mode = sel('#imp-mode').value as Mode;
    const unit = cleanUnit(inp('#imp-yunit').value);
    s.resolve({
      name: inp('#imp-name').value.trim() || 'Mérés',
      mode,
      unit,
      yName: cleanName(inp('#imp-yname').value, defaultYName(mode, unit)),
      xName: cleanName(inp('#imp-xname').value, DEFAULT_X_NAME),
      xUnit: cleanUnit(inp('#imp-xunit').value),
      points: currentPoints(s.sheets[s.idx].table), // a session ekkor már null, ezért a táblázatot a helyi s-ből vesszük
    });
  });
}

/** Kitölti az ablakot az aktuális munkalap táblázatával. */
function fill(): void {
  if (!session) return;
  const { fileName, sheets, idx } = session;
  const table = sheets[idx].table;
  const numCols = table.numeric.map((n, i) => (n ? i : -1)).filter((i) => i >= 0);
  const options = table.headers.map((h, i) => `<option value="${i}">${i + 1}. ${esc(h)}</option>`).join('');
  sel('#imp-x').innerHTML = options;
  sel('#imp-y').innerHTML = options;
  sel('#imp-x').value = String(numCols[0] ?? 0);
  sel('#imp-y').value = String(numCols[1] ?? Math.min(1, table.headers.length - 1));
  inp('#imp-xfactor').value = '1';

  // Típustipp: először a fejlécből (pH, mV, mS …), ha az nem segít, az értékekből (negatív érték csak mV lehet)
  const yi = Number(sel('#imp-y').value);
  const guess = guessKind(table.headers[yi] ?? '') ?? guessKindFromValues(table.rows.map((r) => r[yi]));
  const mode = guess?.mode ?? 'cond';
  const unit = guess?.unit ?? UNITS[mode][0];
  lastMode = mode;
  sel('#imp-mode').value = mode;
  setYSuggestions(mode);
  inp('#imp-yunit').value = unit;
  inp('#imp-yname').value = defaultYName(mode, unit);
  inp('#imp-xname').value = DEFAULT_X_NAME;
  inp('#imp-xunit').value = DEFAULT_X_UNIT;

  const sheetName = sheets[idx].name;
  $('#imp-file').textContent = `${fileName}${sheetName && sheets.length === 1 ? ` (${sheetName})` : ''}, ${table.rows.length} adatsor` + (table.skipped ? `, ${table.skipped} sor kihagyva` : '');
  inp('#imp-name').value = fileName.replace(/\.[^.]+$/, '') + (sheets.length > 1 && sheetName ? ` – ${sheetName}` : '');

  const head = `<thead><tr>${table.headers.map((h, i) => `<th>${i + 1}. ${esc(h)}</th>`).join('')}</tr></thead>`;
  const body = table.rows
    .slice(0, 8)
    .map((r) => `<tr>${r.map((c) => `<td>${Number.isFinite(c) ? esc(String(c).replace('.', ',')) : ''}</td>`).join('')}</tr>`)
    .join('');
  $('#imp-preview').innerHTML = head + `<tbody>${body}</tbody>`;
  update();
}

/**
 * Megnyitja a párbeszédet; null, ha a felhasználó mégsem importál.
 * Egy fájlból több munkalap is jöhet (Excel): ilyenkor a felső legördülő listából lehet választani.
 */
export function askImport(fileName: string, sheets: ImportSheet[]): Promise<ImportChoice | null> {
  wire();
  return new Promise((resolve) => {
    session = { fileName, sheets, idx: 0, resolve };
    $('#imp-sheet-row').hidden = sheets.length < 2;
    sel('#imp-sheet').innerHTML = sheets.map((sh, i) => `<option value="${i}">${esc(sh.name || `Munkalap ${i + 1}`)} (${sh.table.rows.length} sor)</option>`).join('');
    sel('#imp-sheet').value = '0';
    fill();
    dlg().returnValue = ''; // Esc esetén a böngésző az előző értéket tartaná meg
    dlg().showModal();
  });
}
