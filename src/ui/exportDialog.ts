// „Diagram mentése” párbeszéd: beállítások bal oldalt, élő előnézet jobb oldalt.
// A stílusbeállítások (méret, betű, vonalvastagság, háttér, rács, ekvivalenciapont-felirat) megmaradnak a következő mentésig is.

import type { ChartSpec } from './chart.ts';
import { $, readNumber } from './dom.ts';
import { MAX_SIDE, MIN_SIDE, defaultExportOptions, renderChartCanvas } from './exportChart.ts';
import type { Background, ExportOptions, LegendPos } from './exportChart.ts';

const STORE = 'titragraf-export-2'; // új kulcs: az ekvivalenciapont alapfelirata megváltozott (Ve → F1, F2 …)
type Saved = Pick<ExportOptions, 'width' | 'height' | 'fontSize' | 'lineWidth' | 'background' | 'grid' | 'eqPrefix' | 'eqDecimals'>;

let wired = false;
let session: { spec: ChartSpec; title: string; resolve: (o: ExportOptions | null) => void } | null = null;
let timer = 0;
let token = 0;

const dlg = () => $<HTMLDialogElement>('#exp-dlg');
const inp = (id: string) => $<HTMLInputElement>(id);
const sel = (id: string) => $<HTMLSelectElement>(id);

function loadSaved(): Partial<Saved> {
  try {
    const raw = localStorage.getItem(STORE);
    return raw ? (JSON.parse(raw) as Partial<Saved>) : {};
  } catch {
    return {};
  }
}

function save(o: ExportOptions): void {
  const s: Saved = { width: o.width, height: o.height, fontSize: o.fontSize, lineWidth: o.lineWidth, background: o.background, grid: o.grid, eqPrefix: o.eqPrefix, eqDecimals: o.eqDecimals };
  try {
    localStorage.setItem(STORE, JSON.stringify(s));
  } catch {
    /* nem kritikus */
  }
}

const clampSide = (n: number | null, fallback: number): number => Math.round(Math.min(MAX_SIDE, Math.max(MIN_SIDE, n ?? fallback)));
const numText = (n: number | null): string => (n === null ? '' : String(n).replace('.', ','));
const pick = <T extends string>(el: HTMLSelectElement, allowed: readonly T[], fallback: T): T => (allowed.includes(el.value as T) ? (el.value as T) : fallback);

function setPreset(w: number, h: number): void {
  const key = `${w}x${h}`;
  const known = Array.from(sel('#ex-preset').options).some((o) => o.value === key);
  sel('#ex-preset').value = known ? key : 'custom';
}

/** Az űrlap kitöltése a beállításokkal. */
function write(o: ExportOptions): void {
  inp('#ex-showtitle').checked = o.showTitle;
  inp('#ex-title').value = o.title;
  inp('#ex-xlabel').value = o.xLabel;
  inp('#ex-ylabel').value = o.yLabel;
  inp('#ex-eqprefix').value = o.eqPrefix;
  sel('#ex-eqdec').value = String(o.eqDecimals);
  sel('#ex-legend').value = o.legend;
  inp('#ex-grid').checked = o.grid;
  inp('#ex-points').checked = o.points;
  inp('#ex-fill').checked = o.fill;
  inp('#ex-dashes').checked = o.dashes;
  inp('#ex-eqlines').checked = o.eqLines;
  inp('#ex-eqlabels').checked = o.eqLabels;
  inp('#ex-eqdots').checked = o.eqDots;
  inp('#ex-fit').checked = o.fitLines;
  inp('#ex-xmin').value = numText(o.xMin);
  inp('#ex-xmax').value = numText(o.xMax);
  inp('#ex-ymin').value = numText(o.yMin);
  inp('#ex-ymax').value = numText(o.yMax);
  inp('#ex-w').value = String(o.width);
  inp('#ex-h').value = String(o.height);
  setPreset(o.width, o.height);
  sel('#ex-font').value = String(o.fontSize);
  sel('#ex-lw').value = String(o.lineWidth);
  sel('#ex-bg').value = o.background;

  const box = $('#ex-series');
  box.innerHTML = '';
  o.series.forEach((s, i) => {
    const row = document.createElement('div');
    row.className = 'srow';
    const color = document.createElement('input');
    color.type = 'color';
    color.value = /^#[0-9a-fA-F]{6}$/.test(s.color) ? s.color : '#2563a8';
    color.dataset.i = String(i);
    color.setAttribute('aria-label', `${i + 1}. görbe színe`);
    const name = document.createElement('input');
    name.type = 'text';
    name.maxLength = 80;
    name.value = s.label;
    name.dataset.i = String(i);
    name.setAttribute('aria-label', `${i + 1}. görbe neve a jelmagyarázatban`);
    row.append(color, name);
    box.append(row);
  });
}

/** Az űrlap tartalma beállításokként. */
function read(): ExportOptions {
  const s = session!;
  const base = defaultExportOptions(s.spec, s.title);
  const colors = Array.from($('#ex-series').querySelectorAll<HTMLInputElement>('input[type="color"]'));
  const names = Array.from($('#ex-series').querySelectorAll<HTMLInputElement>('input[type="text"]'));
  const dec = Math.round(readNumber(sel('#ex-eqdec').value) ?? 3);
  return {
    width: clampSide(readNumber(inp('#ex-w').value), base.width),
    height: clampSide(readNumber(inp('#ex-h').value), base.height),
    fontSize: readNumber(sel('#ex-font').value) ?? base.fontSize,
    lineWidth: readNumber(sel('#ex-lw').value) ?? base.lineWidth,
    background: pick<Background>(sel('#ex-bg'), ['white', 'transparent', 'dark'], 'white'),
    title: inp('#ex-title').value,
    showTitle: inp('#ex-showtitle').checked,
    xLabel: inp('#ex-xlabel').value,
    yLabel: inp('#ex-ylabel').value,
    legend: pick<LegendPos>(sel('#ex-legend'), ['none', 'tr', 'tl', 'br', 'bl', 'below'], 'none'),
    grid: inp('#ex-grid').checked,
    fill: inp('#ex-fill').checked,
    points: inp('#ex-points').checked,
    dashes: inp('#ex-dashes').checked,
    eqLines: inp('#ex-eqlines').checked,
    eqLabels: inp('#ex-eqlabels').checked,
    eqDots: inp('#ex-eqdots').checked,
    fitLines: inp('#ex-fit').checked,
    eqPrefix: inp('#ex-eqprefix').value,
    eqDecimals: Math.min(4, Math.max(0, dec)),
    xMin: readNumber(inp('#ex-xmin').value),
    xMax: readNumber(inp('#ex-xmax').value),
    yMin: readNumber(inp('#ex-ymin').value),
    yMax: readNumber(inp('#ex-ymax').value),
    series: base.series.map((b, i) => ({ label: names[i]?.value ?? b.label, color: colors[i]?.value ?? b.color })),
  };
}

function schedule(): void {
  window.clearTimeout(timer);
  timer = window.setTimeout(() => void preview(), 140);
}

async function preview(): Promise<void> {
  if (!session) return;
  const mine = ++token;
  const o = read();
  const info = $('#exp-info');
  try {
    const canvas = await renderChartCanvas(session.spec, o);
    if (mine !== token || !session) return; // közben újabb beállítás érkezett
    const view = $<HTMLCanvasElement>('#exp-canvas');
    view.width = canvas.width;
    view.height = canvas.height;
    view.getContext('2d')?.drawImage(canvas, 0, 0);
    $('.exp-canvas-wrap').classList.toggle('checker', o.background === 'transparent');
    info.textContent = `${canvas.width} × ${canvas.height} képpont`;
  } catch (e) {
    if (mine === token) info.textContent = `Az előnézet nem készült el: ${e instanceof Error ? e.message : String(e)}`;
  }
}

function wire(): void {
  if (wired) return;
  wired = true;
  const body = dlg();
  body.addEventListener('input', (e) => {
    const t = e.target as HTMLElement;
    if (t.id === 'ex-w' || t.id === 'ex-h') setPreset(readNumber(inp('#ex-w').value) ?? 0, readNumber(inp('#ex-h').value) ?? 0);
    schedule();
  });
  body.addEventListener('change', (e) => {
    const t = e.target as HTMLElement;
    if (t.id === 'ex-preset') {
      const v = sel('#ex-preset').value;
      if (v !== 'custom') {
        const [w, h] = v.split('x');
        inp('#ex-w').value = w;
        inp('#ex-h').value = h;
      }
    }
    if (t.id === 'ex-w' || t.id === 'ex-h') {
      inp('#ex-w').value = String(clampSide(readNumber(inp('#ex-w').value), 1200)); // a határokon belülre tesszük
      inp('#ex-h').value = String(clampSide(readNumber(inp('#ex-h').value), 750));
    }
    schedule();
  });
  $('#exp-reset').addEventListener('click', () => {
    if (!session) return;
    write(defaultExportOptions(session.spec, session.title));
    schedule();
  });
  $('#exp-cancel').addEventListener('click', () => dlg().close('cancel'));
  $('#exp-ok').addEventListener('click', () => dlg().close('ok'));
  // Enter a szövegmezőkben ne mentsen azonnal, csak frissítse az előnézetet
  body.addEventListener('keydown', (e) => {
    if (e.key === 'Enter' && (e.target as HTMLElement).tagName === 'INPUT') {
      e.preventDefault();
      schedule();
    }
  });
  body.addEventListener('close', () => {
    window.clearTimeout(timer);
    token++;
    const s = session;
    if (!s) return;
    if (dlg().returnValue !== 'ok') {
      session = null;
      return s.resolve(null);
    }
    const o = read(); // az űrlap még él, amíg a session be van állítva
    session = null;
    save(o);
    s.resolve(o);
  });
}

/** Megnyitja a párbeszédet; a kiválasztott beállításokat adja vissza, null, ha a felhasználó mégsem ment. */
export function askExport(spec: ChartSpec, title: string): Promise<ExportOptions | null> {
  wire();
  return new Promise((resolve) => {
    session = { spec, title, resolve };
    const base = defaultExportOptions(spec, title);
    const saved = loadSaved();
    const o: ExportOptions = {
      ...base,
      width: clampSide(saved.width ?? null, base.width),
      height: clampSide(saved.height ?? null, base.height),
      fontSize: saved.fontSize && [11, 14, 17, 21].includes(saved.fontSize) ? saved.fontSize : base.fontSize,
      lineWidth: saved.lineWidth && [1.5, 2.5, 4, 6].includes(saved.lineWidth) ? saved.lineWidth : base.lineWidth,
      background: saved.background === 'transparent' || saved.background === 'dark' ? saved.background : base.background,
      grid: typeof saved.grid === 'boolean' ? saved.grid : base.grid,
      eqPrefix: typeof saved.eqPrefix === 'string' ? saved.eqPrefix.slice(0, 30) : base.eqPrefix,
      eqDecimals: typeof saved.eqDecimals === 'number' && saved.eqDecimals >= 0 && saved.eqDecimals <= 4 ? Math.round(saved.eqDecimals) : base.eqDecimals,
    };
    write(o);

    // ami a diagramon nincs, annak a kapcsolója se látszik
    const has = {
      eq: spec.vlines.length > 0,
      dots: spec.vlines.some((l) => l.y !== undefined),
      fit: spec.segs.length > 0,
      fill: spec.series.length === 1,
      dashes: spec.series.length > 1,
    };
    dlg()
      .querySelectorAll<HTMLElement>('[data-need]')
      .forEach((el) => (el.hidden = !has[el.dataset.need as keyof typeof has]));

    dlg().returnValue = '';
    dlg().showModal();
    void preview();
  });
}
