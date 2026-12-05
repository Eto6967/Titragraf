// Az „Adatok” fül: szerkeszthető táblázat, hogy a mérési adatokhoz ne kelljen külön fájl vagy Excel.
//
// Működés:
//  - Egy cella = egy beviteli mező. A beírt érték a mezőből való kilépéskor (Tab, Enter, kattintás) kerül a mérésbe.
//  - A tábla alján mindig van egy üres „új sor”; ha abba írsz, a sor létrejön.
//  - Tab jobbra lép, Enter a következő sor ugyanabba az oszlopába (ha Tabbal indultál, abba, ahol kezdted),
//    a nyilak fel/le mozognak, Esc visszaállítja a cella eredeti értékét.
//  - Excelből / szövegből másolt táblázat beilleszthető, a kijelölt cellától kezdve.
//  - Szerkesztés közben a tábla nem épül újra, csak ha sor jött létre vagy tűnt el, így a kurzor a helyén marad.

import type { Analysis } from '../core/analysis.ts';
import { MAX_SCALE, applyScale, clearPoints, parseClipboard, pasteCells, removeRow, setCell, tidyRows } from '../core/edit.ts';
import type { Measurement } from '../core/types.ts';
import { withUnit } from '../core/types.ts';
import { $, esc, fmt, readNumber } from './dom.ts';

export const GRID_LIMIT = 3000; // ennél több sort nem rajzolunk ki (régi gépen a sok beviteli mező lassú)
const LIMIT = GRID_LIMIT;

export interface GridHooks {
  onEdit(): void; // a mérés adatai megváltoztak
  analysis(m: Measurement): Analysis;
  toast(msg: string): void;
  confirm(key: string, msg: string): boolean; // kétlépéses megerősítés
}

const cellText = (n: number): string => (Number.isFinite(n) ? String(n).replace('.', ',') : '');

export class DataGrid {
  private m: Measurement | null = null;
  private builtFor = '';
  private builtRows = -1;
  private tabOrigin: number | null = null;
  private typing: HTMLInputElement | null = null; // a cella, amelybe gépeltek, de az érték még nincs rögzítve
  private body = $<HTMLTableSectionElement>('#grid-body');

  constructor(private hooks: GridHooks) {
    const body = this.body;
    body.addEventListener('input', (e) => (this.typing = e.target as HTMLInputElement));
    body.addEventListener('change', (e) => this.commit(e.target as HTMLInputElement));
    body.addEventListener('keydown', (e) => this.onKey(e));
    body.addEventListener('paste', (e) => this.onPaste(e));
    body.addEventListener('focusin', (e) => {
      const t = e.target as HTMLElement;
      if (t instanceof HTMLInputElement) t.select(); // átírásnál ne kelljen törölni
    });
    body.addEventListener('mousedown', () => (this.tabOrigin = null));
    body.addEventListener('click', (e) => {
      const b = (e.target as HTMLElement).closest<HTMLElement>('[data-act="rowdel"]');
      if (!b || !this.m) return;
      removeRow(this.m, Number(b.closest('tr')?.dataset.i));
      this.hooks.onEdit();
      this.show(this.m);
    });

    $('#btn-tidy').addEventListener('click', () => {
      if (!this.m) return;
      const removed = tidyRows(this.m);
      this.hooks.onEdit();
      this.show(this.m);
      this.hooks.toast(removed > 0 ? `Rendezve, ${removed} üres sor törölve.` : 'Rendezve a fogyás szerint.');
    });
    $('#btn-scale').addEventListener('click', () => {
      if (!this.m) return;
      const count = readNumber($<HTMLInputElement>('#sc-count').value);
      const step = readNumber($<HTMLInputElement>('#sc-step').value) ?? 1;
      if (count === null || count < 1) return this.hooks.toast('Írd be, hány adatod van (pl. 50).');
      if (step <= 0) return this.hooks.toast('A lépésköz pozitív szám legyen.');
      const n = Math.min(MAX_SCALE, Math.floor(count));
      const left = applyScale(this.m, n, step);
      this.hooks.onEdit();
      this.show(this.m);
      this.hooks.toast(`A fogyás kitöltve 0-tól ${n}×${String(step).replace('.', ',')}-ig (${n + 1} sor).` + (left > 0 ? ` ${left} adatos sor a tartomány után megmaradt.` : ''));
    });
    $('#btn-clear-data').addEventListener('click', () => {
      if (!this.m || this.m.points.length === 0) return;
      if (!this.hooks.confirm(`clear:${this.m.id}`, 'Kattints még egyszer, ha minden adatot törölsz ebből a mérésből.')) return;
      clearPoints(this.m);
      this.hooks.onEdit();
      this.show(this.m);
    });
  }

  /** Kirajzolja vagy frissíti a táblázatot a mérés aktuális állapota szerint. */
  show(m: Measurement): void {
    this.m = m;
    $('#gh-x').textContent = withUnit(m.xName, m.xUnit);
    $('#gh-y').textContent = withUnit(m.yName, m.unit);

    const shown = Math.min(m.points.length, LIMIT);
    const phantom = m.points.length < LIMIT;
    const rowsNow = this.body.rows.length;
    const expected = shown + (phantom ? 1 : 0);

    if (this.builtFor !== m.id || this.builtRows !== expected || rowsNow !== expected) this.rebuild(m, shown, phantom);
    else this.refreshValues(m, shown);
    this.builtFor = m.id;
    this.builtRows = expected;
  }

  /** Fókuszba hozza az első üres cellát (új mérés után ide lehet rögtön gépelni): előre kitöltött fogyásnál az első üres jelet. */
  focusEntry(): void {
    if (!this.m) return;
    const first = this.m.points.findIndex((p) => !Number.isFinite(p.y));
    if (first >= 0 && Number.isFinite(this.m.points[first].v)) this.input(first, 1)?.focus();
    else this.input(this.m.points.length, 0)?.focus();
  }

  // ——— kirajzolás ———

  private processed(m: Measurement): Map<number, number> {
    return new Map(this.hooks.analysis(m).pts.map((p) => [p.v, p.y] as const));
  }

  private procText(p: { v: number; y: number }, proc: Map<number, number>): string {
    if (!Number.isFinite(p.v) || !Number.isFinite(p.y)) return '';
    const y = proc.get(p.v);
    return y === undefined ? '' : fmt(y, 4);
  }

  private rebuild(m: Measurement, shown: number, phantom: boolean): void {
    // a fókusz és a még be nem fejezett gépelés átmentése az újraépítésen
    const active = document.activeElement;
    let keep: { i: number; c: number; text: string | null } | null = null;
    if (active instanceof HTMLInputElement && this.body.contains(active)) {
      keep = { i: Number(active.closest('tr')?.dataset.i), c: Number(active.dataset.c), text: active === this.typing ? active.value : null };
    }
    this.typing = null;

    const proc = this.processed(m);
    const rows: string[] = [];
    for (let i = 0; i < shown; i++) {
      const p = m.points[i];
      rows.push(
        `<tr data-i="${i}"><td class="idx">${i + 1}</td>` +
          `<td><input class="cell" data-c="0" inputmode="decimal" autocomplete="off" aria-label="${esc(m.xName)}, ${i + 1}. sor" value="${cellText(p.v)}" /></td>` +
          `<td><input class="cell" data-c="1" inputmode="decimal" autocomplete="off" aria-label="${esc(m.yName)}, ${i + 1}. sor" value="${cellText(p.y)}" /></td>` +
          `<td class="proc">${this.procText(p, proc)}</td>` +
          `<td class="act"><button class="rowdel" data-act="rowdel" aria-label="${i + 1}. sor törlése" title="Sor törlése" tabindex="-1">×</button></td></tr>`,
      );
    }
    if (phantom) {
      rows.push(
        `<tr data-i="${shown}" class="phantom"><td class="idx">${shown + 1}</td>` +
          `<td><input class="cell" data-c="0" inputmode="decimal" autocomplete="off" aria-label="${esc(m.xName)}, új sor" placeholder="…" /></td>` +
          `<td><input class="cell" data-c="1" inputmode="decimal" autocomplete="off" aria-label="${esc(m.yName)}, új sor" placeholder="…" /></td>` +
          `<td class="proc"></td><td class="act"></td></tr>`,
      );
    }
    this.body.innerHTML = rows.join('');

    if (keep) {
      const el = this.input(keep.i, keep.c);
      if (el) {
        if (keep.text !== null) {
          el.value = keep.text; // még nem rögzített gépelés
          this.typing = el;
        }
        el.focus();
        el.setSelectionRange(el.value.length, el.value.length);
      }
    }
  }

  private refreshValues(m: Measurement, shown: number): void {
    const proc = this.processed(m);
    for (let i = 0; i < shown; i++) {
      const tr = this.body.rows[i];
      const p = m.points[i];
      const a = tr.querySelector<HTMLInputElement>('[data-c="0"]');
      const b = tr.querySelector<HTMLInputElement>('[data-c="1"]');
      if (a && a !== document.activeElement) a.value = cellText(p.v);
      if (b && b !== document.activeElement) b.value = cellText(p.y);
      const pc = tr.querySelector<HTMLElement>('.proc');
      if (pc) pc.textContent = this.procText(p, proc);
    }
  }

  // ——— szerkesztés ———

  private modelText(m: Measurement, i: number, c: number): string {
    const p = m.points[i];
    return p ? cellText(c === 0 ? p.v : p.y) : '';
  }

  private input(row: number, col: number): HTMLInputElement | null {
    return this.body.querySelector<HTMLInputElement>(`tr[data-i="${row}"] [data-c="${col}"]`);
  }

  private commit(inp: HTMLInputElement): void {
    const m = this.m;
    if (!m || !inp.isConnected || !(inp instanceof HTMLInputElement)) return;
    if (this.typing === inp) this.typing = null;
    const i = Number(inp.closest('tr')?.dataset.i);
    const c = Number(inp.dataset.c) as 0 | 1;
    if (!Number.isInteger(i) || (c !== 0 && c !== 1)) return;

    const text = inp.value.trim();
    const n = text === '' ? null : readNumber(text);
    if (text !== '' && n === null) {
      this.hooks.toast(`„${text}” nem szám. Tizedesvesszőt vagy pontot használhatsz.`);
      inp.value = this.modelText(m, i, c);
      return;
    }
    const p = m.points[i];
    const cur = p ? (c === 0 ? p.v : p.y) : NaN;
    const next = n === null ? NaN : n;
    if (next === cur || (Number.isNaN(next) && Number.isNaN(cur))) {
      inp.value = this.modelText(m, i, c); // „1.5” → „1,5”
      return;
    }
    setCell(m, i, c, n);
    inp.value = this.modelText(m, i, c); // egységes formátum (1.5 → 1,5)
    this.hooks.onEdit();
  }

  private onKey(e: KeyboardEvent): void {
    const inp = e.target;
    if (!(inp instanceof HTMLInputElement) || !this.m) return;
    const i = Number(inp.closest('tr')?.dataset.i);
    const c = Number(inp.dataset.c);

    if (e.key === 'Tab' && !e.shiftKey && !e.ctrlKey && !e.altKey) {
      if (c === 0 && this.tabOrigin === null) this.tabOrigin = 0;
      return; // a böngésző lépteti a fókuszt, a blur rögzíti az értéket
    }
    if (e.key === 'Escape') {
      this.typing = null;
      inp.value = this.modelText(this.m, i, c);
      inp.select();
      return;
    }
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp' || e.key === 'Enter') {
      e.preventDefault();
      const col = e.key === 'Enter' ? (this.tabOrigin ?? c) : c;
      const row = e.key === 'ArrowUp' ? i - 1 : i + 1;
      this.tabOrigin = null;
      if (row < 0) return;
      this.commit(inp); // előbb rögzítjük, hogy egy új sor már létezzen, mire odalépünk
      this.show(this.m);
      this.input(row, col)?.focus();
      return;
    }
    if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') this.tabOrigin = null;
  }

  private onPaste(e: ClipboardEvent): void {
    const inp = e.target;
    if (!(inp instanceof HTMLInputElement) || !this.m) return;
    const clip = parseClipboard(e.clipboardData?.getData('text') ?? '');
    if (!clip) return; // egyetlen érték: a mező kezeli
    e.preventDefault();
    this.typing = null; // a beillesztett adat felülírja a cella addigi tartalmát

    const row = Number(inp.closest('tr')?.dataset.i);
    const col = Number(inp.dataset.c) === 1 ? 1 : 0;
    const wide = clip.cells.some((r) => r.length > 2 - col);
    const n = pasteCells(this.m, row, col, clip.cells);
    this.hooks.onEdit();
    this.show(this.m);
    this.hooks.toast(
      `${n} sor beillesztve` + (clip.header ? ' (a fejlécsort kihagytam)' : '') + (wide ? '. Csak az első két oszlop került be.' : '.'),
    );
  }
}
