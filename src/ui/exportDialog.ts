// „Diagram mentése” párbeszéd: beállítások bal oldalt, élő előnézet jobb oldalt.
// A stílusbeállítások (méret, betű, vonalvastagság, háttér, rács, ekvivalenciapont-felirat) megmaradnak a következő mentésig is.
// Az ekvivalenciapont-feliratokat és a jelmagyarázatot az előnézeten egérrel (vagy ujjal) odébb lehet húzni; ez csak az éppen mentett diagramra érvényes.

import type { ChartSpec } from './chart.ts';
import { $, readNumber } from './dom.ts';
import { LEGEND_ID, MAX_SIDE, MIN_SIDE, composeChart, defaultExportOptions, moveLabel, moveLegend, renderChart } from './exportChart.ts';
import type { Background, ChartRender, EqPlace, ExportOptions, LegendPos, PlacedLabel } from './exportChart.ts';

const STORE = 'titragraf-export-2'; // új kulcs: az ekvivalenciapont alapfelirata megváltozott (Ve → F1, F2 …)
type Saved = Pick<ExportOptions, 'width' | 'height' | 'fontSize' | 'lineWidth' | 'background' | 'grid' | 'eqPrefix' | 'eqDecimals' | 'eqPlace'>;

let wired = false;
interface Session {
  spec: ChartSpec;
  title: string;
  resolve: (o: ExportOptions | null) => void;
  offsets: ExportOptions['eqOffsets']; // a húzással odébb tett feliratok
  legendOffset: [number, number]; // a húzással odébb tett jelmagyarázat
  render: ChartRender | null; // a legutóbb kirajzolt diagram (a feliratok nélkül)
  opts: ExportOptions | null; // az ehhez használt beállítások
  boxes: PlacedLabel[]; // a feliratok mostani helye az előnézeten
}
let session: Session | null = null;
let drag: { i: number; gx: number; gy: number } | null = null;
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
  const s: Saved = { width: o.width, height: o.height, fontSize: o.fontSize, lineWidth: o.lineWidth, background: o.background, grid: o.grid, eqPrefix: o.eqPrefix, eqDecimals: o.eqDecimals, eqPlace: o.eqPlace };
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
  sel('#ex-eqplace').value = o.eqPlace;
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
    eqPlace: pick<EqPlace>(sel('#ex-eqplace'), ['top', 'dot', 'out'], 'top'),
    legendOffset: s.legendOffset,
    eqOffsets: s.offsets,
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
    const render = await renderChart(session.spec, o);
    if (mine !== token || !session) return; // közben újabb beállítás érkezett
    const view = $<HTMLCanvasElement>('#exp-canvas');
    session.render = render;
    session.opts = o;
    session.boxes = composeChart(render, o, view).boxes;
    $('.exp-canvas-wrap').classList.toggle('checker', o.background === 'transparent');
    info.textContent = `${view.width} × ${view.height} képpont`;
  } catch (e) {
    if (mine === token) info.textContent = `Az előnézet nem készült el: ${e instanceof Error ? e.message : String(e)}`;
  }
}

/** Az előnézeten az egér képpontja a kép képpontjában. */
function toImage(cv: HTMLCanvasElement, e: PointerEvent): { x: number; y: number } {
  const r = cv.getBoundingClientRect();
  return { x: (e.clientX - r.left) * (cv.width / Math.max(1, r.width)), y: (e.clientY - r.top) * (cv.height / Math.max(1, r.height)) };
}

/** Melyik feliraton van a pont (a felül lévő a nyerő); a kép képpontjában egy kis ráhagyással. */
function labelAt(p: { x: number; y: number }): PlacedLabel | undefined {
  const m = 3;
  return session?.boxes.slice().reverse().find((b) => p.x >= b.x - m && p.x <= b.x + b.w + m && p.y >= b.y - m && p.y <= b.y + b.h + m);
}

/** Az ekvivalenciapont-feliratok húzása az előnézeten. Húzás közben csak az alapkép + feliratok újrarajzolása fut, a diagramé nem. */
function wireDrag(): void {
  const cv = $<HTMLCanvasElement>('#exp-canvas');
  cv.addEventListener('pointerdown', (e) => {
    if (!session?.render || e.button !== 0) return;
    const p = toImage(cv, e);
    const hit = labelAt(p);
    if (!hit) return;
    drag = { i: hit.i, gx: p.x - hit.x, gy: p.y - hit.y };
    cv.setPointerCapture(e.pointerId);
    cv.style.cursor = 'grabbing';
    e.preventDefault();
  });
  cv.addEventListener('pointermove', (e) => {
    if (!session?.render || !session.opts) return;
    const p = toImage(cv, e);
    if (!drag) {
      cv.style.cursor = labelAt(p) ? 'grab' : '';
      return;
    }
    if (drag.i === LEGEND_ID) session.legendOffset = moveLegend(session.render, p.x - drag.gx, p.y - drag.gy) ?? session.legendOffset;
    else moveLabel(session.render, session.offsets, drag.i, p.x - drag.gx, p.y - drag.gy);
    session.boxes = composeChart(session.render, { ...session.opts, eqOffsets: session.offsets, legendOffset: session.legendOffset }, cv).boxes;
  });
  const end = (e: PointerEvent): void => {
    if (!drag) return;
    drag = null;
    if (cv.hasPointerCapture(e.pointerId)) cv.releasePointerCapture(e.pointerId);
    cv.style.cursor = labelAt(toImage(cv, e)) ? 'grab' : '';
  };
  cv.addEventListener('pointerup', end);
  cv.addEventListener('pointercancel', end);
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
    if (t.id === 'ex-eqplace' && session) session.offsets = {}; // az eltolás az előző alaphelyhez képest volt értendő
    if (t.id === 'ex-legend' && session) session.legendOffset = [0, 0]; // más sarok: az eltolás az új helyhez képest értendő
    if (t.id === 'ex-w' || t.id === 'ex-h') {
      inp('#ex-w').value = String(clampSide(readNumber(inp('#ex-w').value), 1200)); // a határokon belülre tesszük
      inp('#ex-h').value = String(clampSide(readNumber(inp('#ex-h').value), 750));
    }
    schedule();
  });
  $('#exp-reset').addEventListener('click', () => {
    if (!session) return;
    session.offsets = {};
    session.legendOffset = [0, 0];
    write(defaultExportOptions(session.spec, session.title));
    schedule();
  });
  $('#ex-eqreset').addEventListener('click', () => {
    if (!session) return;
    session.offsets = {};
    session.legendOffset = [0, 0];
    schedule();
  });
  wireDrag();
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
    drag = null;
    session = { spec, title, resolve, offsets: {}, legendOffset: [0, 0], render: null, opts: null, boxes: [] };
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
      eqPlace: saved.eqPlace === 'dot' || saved.eqPlace === 'out' ? saved.eqPlace : base.eqPlace,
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
