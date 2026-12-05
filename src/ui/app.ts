// A felület összekötése a számítási maggal. Keretrendszer nélkül, szándékosan:
// kevesebb kód, gyorsabb indulás, kisebb memóriahasználat régi gépeken.

import { analyze } from '../core/analysis.ts';
import type { Analysis } from '../core/analysis.ts';
import { decodeText, parseTable, tableFromGrid } from '../core/parse.ts';
import type { ParsedTable } from '../core/parse.ts';
import { looksLikeLegacyXls, looksLikeXlsx, readXlsx } from '../core/xlsx.ts';
import { prefilledPoints } from '../core/edit.ts';
import { demoMeasurements } from '../core/demo.ts';
import { measurementCsv, newMeasurement, parseProject, serializeProject } from '../core/project.ts';
import { parseSession, serializeSession } from '../core/session.ts';
import type { InfoKey, Measurement, Mode, Tab } from '../core/types.ts';
import { DEFAULT_X_NAME, INFO_KEYS, cleanInfo, cleanName, cleanUnit, defaultYName, derivLabel, infoSummary, isPh, withUnit } from '../core/types.ts';
import { Chart } from './chart.ts';
import type { ChartSpec, LineSeg, SeriesSpec, VLine } from './chart.ts';
import { initSuggestions, setYSuggestions, unitsAfterModeChange } from './axes.ts';
import { DataGrid, GRID_LIMIT } from './dataGrid.ts';
import { $, esc, fmt, readNumber, toast } from './dom.ts';
import { askImport } from './importDialog.ts';
import type { ImportSheet } from './importDialog.ts';
import type { ImportChoice } from './importDialog.ts';
import { askNew } from './newDialog.ts';
import { initZoom } from './zoom.ts';
import { AUTO, THEMES, THEME_KEY, resolveTheme, selectedChoice } from './theme.ts';
import { askExport } from './exportDialog.ts';
import { canvasToPng, renderChartCanvas } from './exportChart.ts';
import { onFileDrop, pickFiles, saveFile } from './io.ts';
import { initAutosave, loadAutosave, scheduleAutosave } from './autosave.ts';
import type { PickedFile } from './io.ts';

interface State {
  ms: Measurement[];
  selectedId: string | null;
  tab: Tab;
  showPoints: boolean;
  colorIdx: number;
  dirty: boolean; // van nem mentett módosítás
}

const state: State = { ms: [], selectedId: null, tab: 'curve', showPoints: false, colorIdx: 0, dirty: false };
let chart: Chart;
let grid: DataGrid;
let focusGridNext = false; // új mérés után a következő kirajzolás végén az első üres cellába ugrunk

const selected = (): Measurement | null => state.ms.find((m) => m.id === state.selectedId) ?? null;
const errMsg = (e: unknown): string => (e instanceof Error ? e.message : String(e));
const kindName = (m: Measurement) => (m.mode === 'cond' ? 'konduktometria' : 'potenciometria');
const num3 = (n: number | null | undefined): string => (n == null || !Number.isFinite(n) ? '' : String(+n.toFixed(3)).replace('.', ','));
/** „ cm³” a szám után; üres mértékegységnél semmi. */
const xu = (m: Measurement): string => (m.xUnit ? ' ' + m.xUnit : '');

// ——— Kétlépéses megerősítés (a natív confirm() nem megbízható minden webview-ban) ———

let armedKey = '';
let armedTimer = 0;
function confirmOnce(key: string, msg: string): boolean {
  if (armedKey === key) {
    armedKey = '';
    return true;
  }
  armedKey = key;
  toast(msg);
  window.clearTimeout(armedTimer);
  armedTimer = window.setTimeout(() => (armedKey = ''), 4500);
  return false;
}

// ——— Frissítés (egy képkockába összevonva) ———

let pending = false;
function refresh(): void {
  if (autosaveOn) scheduleAutosave(); // minden változás (adat, kijelölés, fül) után az állapot a háttérben lemezre kerül
  if (pending) return;
  pending = true;
  requestAnimationFrame(() => {
    pending = false;
    renderList();
    renderTabs();
    renderStage();
    renderPanel();
    updateToolbar();
    if (focusGridNext) {
      focusGridNext = false;
      if (state.tab === 'data') grid.focusEntry();
    }
  });
}

function touch(): void {
  state.dirty = true;
  refresh();
}

// ——— Mérések listája ———

function renderList(): void {
  $('#list-empty').hidden = state.ms.length > 0;
  $('.list-tools').hidden = state.ms.length === 0;
  const active = document.activeElement as HTMLElement | null;
  const focusKey = active && $('#list').contains(active) ? `${active.closest('li')?.dataset.id}|${active.dataset.act}` : '';

  const sel = selected();
  const together = sel ? state.ms.filter((x) => x.visible && sameAxes(x, sel)).length : 0;
  const note = $('#list-note');
  note.hidden = state.ms.length === 0 || !sel;
  note.textContent = together > 1 ? `${together} mérés látszik együtt a diagramon.` : 'Pipáld ki, melyik mérések legyenek egy diagramon.';
  $<HTMLButtonElement>('#btn-vis-same').disabled = !sel;
  $<HTMLButtonElement>('#btn-vis-one').disabled = !sel;

  $('#list').innerHTML = state.ms
    .map(
      (m) => `
    <li class="item${m.id === state.selectedId ? ' selected' : ''}${sel && !sameAxes(m, sel) ? ' other' : ''}" data-id="${esc(m.id)}"${sel && !sameAxes(m, sel) ? ' title="Más mértékegységű, mint a kijelölt mérés, ezért nem fér ugyanarra a diagramra."' : ''}>
      <input type="checkbox" data-act="vis" ${m.visible ? 'checked' : ''} aria-label="Megjelenítés a diagramon: ${esc(m.name)}" />
      <span class="swatch" style="background:${m.color}"></span>
      <button class="name" data-act="sel" title="${esc(infoSummary(m.info) ? m.name + ' – ' + infoSummary(m.info) : m.name)}">${esc(m.name)}<small>${kindName(m)}, ${esc(withUnit(m.yName, m.unit))}</small></button>
      <button class="del" data-act="del" aria-label="Törlés: ${esc(m.name)}" title="Törlés">×</button>
    </li>`,
    )
    .join('');

  if (focusKey) {
    const [id, act] = focusKey.split('|');
    $('#list').querySelector<HTMLElement>(`li[data-id="${id}"] [data-act="${act}"]`)?.focus();
  }
}

// ——— Fülek ———

function renderTabs(): void {
  const m = selected();
  const granOk = !!m && isPh(m);
  if (state.tab === 'gran' && !granOk) state.tab = 'curve';
  document.querySelectorAll<HTMLButtonElement>('.tabs [data-tab]').forEach((b) => {
    b.setAttribute('aria-selected', String(b.dataset.tab === state.tab));
    if (b.dataset.tab === 'gran') b.hidden = !granOk;
  });
}

// ——— Diagram és táblázat ———

/** Egy diagramon azok a mérések látszanak együtt, amelyeknek a jele és a fogyása is azonos mértékegységű. */
const sameAxes = (a: Measurement, b: Measurement): boolean => a.unit === b.unit && a.xUnit === b.xUnit;

/** Egy görbe ekvivalenciapontja az aktuális nézetben (az összehasonlító táblázathoz). */
interface EqRow {
  n: number;
  name: string;
  color: string;
  v: number;
}

function buildSpec(group: Measurement[], eq: EqRow[]): ChartSpec {
  const first = group[0];
  const series: SeriesSpec[] = [];
  const vlines: VLine[] = [];
  const segs: LineSeg[] = [];
  const tab = state.tab;

  let n = 0; // a kirajzolt görbék sorszáma: F1, F2, F3 …
  group.forEach((m) => {
    const a = analyze(m);
    if (a.pts.length === 0) return; // még nincs érvényes adat
    const row = n++;
    const mark = (x: number | null | undefined, y?: number | null) => {
      if (x == null) return;
      vlines.push({ x, color: m.color, n: row + 1, total: 0, row, y: y ?? undefined, series: series.length - 1 });
      eq.push({ n: row + 1, name: m.name, color: m.color, v: x });
    };
    if (tab === 'curve') {
      series.push({ label: m.name, color: m.color, x: a.pts.map((p) => p.v), y: a.pts.map((p) => p.y) });
      if (a.pot) mark(a.pot.v, a.pot.yAt);
      if (a.cond?.cross) {
        const { cross, l1, l2, seg1, seg2 } = a.cond;
        mark(cross.v, cross.y);
        if (l1 && seg1) {
          const x2 = Math.max(seg1.to, cross.v);
          segs.push({ x1: seg1.from, y1: l1.slope * seg1.from + l1.intercept, x2, y2: l1.slope * x2 + l1.intercept, color: m.color, series: series.length - 1 });
        }
        if (l2 && seg2) {
          const x1 = Math.min(seg2.from, cross.v);
          segs.push({ x1, y1: l2.slope * x1 + l2.intercept, x2: seg2.to, y2: l2.slope * seg2.to + l2.intercept, color: m.color, series: series.length - 1 });
        }
      }
    } else if (tab === 'd1') {
      series.push({ label: m.name, color: m.color, x: a.d1.x, y: a.d1.d });
      if (a.pot) mark(a.pot.vFirst);
    } else if (tab === 'd2') {
      series.push({ label: m.name, color: m.color, x: a.d2.x, y: a.d2.d });
      if (a.pot) mark(a.pot.vSecond);
    } else if (tab === 'gran' && a.gran && !a.gran.needV0) {
      series.push({ label: m.name, color: m.color, x: a.gran.series.map((p) => p.v), y: a.gran.series.map((p) => p.y) });
      mark(a.gran.v, 0);
      const { fit, seg, v } = a.gran;
      if (fit && seg && v != null) {
        segs.push({ x1: seg.from, y1: fit.slope * seg.from + fit.intercept, x2: v, y2: 0, color: m.color, series: series.length - 1 });
      }
    }
  });

  vlines.forEach((l) => (l.total = n));
  const yLabel =
    tab === 'd1' ? derivLabel(first, 1) : tab === 'd2' ? derivLabel(first, 2) : tab === 'gran' ? 'Gran-függvény (relatív)' : withUnit(first.yName, first.unit);
  return {
    series,
    xLabel: withUnit(first.xName, first.xUnit),
    xName: first.xName,
    xUnit: first.xUnit,
    yLabel,
    vlines,
    segs,
    showPoints: state.showPoints,
    fill: tab === 'curve' && series.length === 1,
  };
}

/** Több görbénél táblázat az ekvivalenciapontokról: átlag és szórás is, párhuzamos mérésekhez. */
function renderCompare(eq: EqRow[], unit: string): void {
  const box = $('#compare');
  if (eq.length < 2) {
    box.hidden = true;
    box.innerHTML = '';
    return;
  }
  const n = eq.length;
  const mean = eq.reduce((acc, r) => acc + r.v, 0) / n;
  const sd = Math.sqrt(eq.reduce((acc, r) => acc + (r.v - mean) ** 2, 0) / (n - 1));
  const dev = (v: number): string => {
    const d = v - mean;
    return (d > 0 ? '+' : d < 0 ? '−' : '') + fmt(Math.abs(d), 3);
  };
  const head = unit ? `F (${esc(unit)})` : 'F';
  box.innerHTML =
    `<table><thead><tr><th>Mérés</th><th>${head}</th><th>Eltérés az átlagtól</th></tr></thead><tbody>` +
    eq.map((r) => `<tr><td><span class="swatch" style="background:${r.color}"></span>F${r.n}: ${esc(r.name)}</td><td>${fmt(r.v, 3)}</td><td>${dev(r.v)}</td></tr>`).join('') +
    `</tbody><tfoot><tr><td>Átlag (${n} mérés)</td><td>${fmt(mean, 3)}</td><td></td></tr>` +
    `<tr><td>Szórás (n−1)</td><td>${fmt(sd, 3)}</td><td></td></tr></tfoot></table>`;
  box.hidden = false;
}

function renderStage(): void {
  const chartEl = $('#chart');
  const tableEl = $('#table-wrap');
  const note = $('#stage-note');
  const m = selected();
  renderCompare([], ''); // a többi ágban nincs összehasonlítás; a diagram ága újra kirajzolja
  $('#welcome').hidden = !!m;
  $('.tabs').hidden = !m;

  const say = (text: string) => {
    note.textContent = text;
    note.hidden = !text;
  };

  if (!m) {
    chart.destroy();
    chartEl.hidden = true;
    tableEl.hidden = true;
    say('');
    return;
  }

  if (state.tab === 'data') {
    chartEl.hidden = true;
    tableEl.hidden = false;
    grid.show(m);
    say(m.points.length > GRID_LIMIT ? `Csak az első ${GRID_LIMIT} sor látszik és szerkeszthető; az exportban minden pont benne van.` : '');
    return;
  }

  tableEl.hidden = true;
  chartEl.hidden = false;
  const group = state.ms.filter((x) => x.visible && sameAxes(x, m));
  if (group.length === 0) {
    chart.destroy();
    say('A kiválasztott mérés el van rejtve. Pipáld ki a bal oldali listában.');
    return;
  }

  const eq: EqRow[] = [];
  const spec = buildSpec(group, eq);
  chart.update(spec);
  renderCompare(eq, m.xUnit);

  const hidden = state.ms.filter((x) => x.visible && !sameAxes(x, m)).length;
  if (spec.series.length === 0 && state.tab === 'gran' && m.settings.v0 <= 0) say('A Gran-függvényhez add meg a kiindulási térfogatot a jobb oldali panelen.');
  else if (spec.series.length === 0) say('Ehhez a méréshez még nincs érvényes adat. Az „Adatok” fülön viheted be.');
  else if (hidden > 0) {
    say(`A diagramon csak az azonos mértékegységű (${m.unit || m.yName}, ${m.xUnit || m.xName}) mérések látszanak; ${hidden} további mérés más mértékegységű, ezért nincs rajta.`);
  } else say('');
}

// ——— Kiértékelő panel ———

const panel = () => $('#panel');

function setField(field: string, value: string | boolean): void {
  const el = panel().querySelector<HTMLInputElement | HTMLSelectElement>(`[data-field="${field}"]`);
  if (!el || el === document.activeElement) return; // gépelés közben nem írjuk felül
  if (el instanceof HTMLInputElement && el.type === 'checkbox') el.checked = value as boolean;
  else el.value = String(value);
}

function dl(rows: [string, string][]): string {
  return rows.map(([k, v]) => `<dt>${esc(k)}</dt><dd>${esc(v)}</dd>`).join('');
}

function renderPanel(): void {
  const m = selected();
  $('#panel-empty').hidden = !!m;
  $('#panel-body').hidden = !m;
  if (!m) return;
  const a = analyze(m);
  const s = m.settings;
  const slopeUnit = `${m.unit || m.yName}/${m.xUnit || m.xName}`;

  panel()
    .querySelectorAll<HTMLElement>('[data-for]')
    .forEach((el) => {
      const f = el.dataset.for;
      el.hidden = f === 'cond' ? m.mode !== 'cond' : f === 'pot' ? m.mode !== 'pot' : f === 'gran' ? !a.gran : false;
    });
  panel()
    .querySelectorAll<HTMLElement>('[data-xunit]')
    .forEach((el) => (el.textContent = m.xUnit || 'egység'));
  $('#big-unit').textContent = m.xUnit;

  setYSuggestions(m.mode);
  setField('name', m.name);
  setField('mode', m.mode);
  setField('xName', m.xName);
  setField('xUnit', m.xUnit);
  setField('yName', m.yName);
  setField('yUnit', m.unit);
  for (const k of INFO_KEYS) setField(`info.${k}`, m.info[k]);
  $('#info-sum').textContent = infoSummary(m.info) || 'nincs kitöltve';
  setField('smooth', String(s.smooth));
  setField('v0', s.v0 > 0 ? num3(s.v0) : '');
  setField('dilution', s.dilution);
  setField('tempOn', s.tempOn);
  setField('temp', num3(s.temp));
  setField('alpha', num3(s.alpha));
  setField('eqMethod', s.eqMethod);
  setField('granBranch', s.granBranch);
  setField('pKw', num3(s.pKw));
  $('#temp-fields').hidden = !s.tempOn;
  $('#dilution-hint').hidden = !(m.mode === 'cond' && s.dilution && s.v0 <= 0);

  const vs = a.pts;
  $('#meta').textContent = vs.length
    ? `${vs.length} pont, ${fmt(vs[0].v, 2)}–${fmt(vs[vs.length - 1].v, 2)}${xu(m)}, jel: ${withUnit(m.yName, m.unit)}`
    : 'Még nincs érvényes mérési pont. Az „Adatok” fülön viheted be.';

  // Nagy eredménykártya
  let label = 'Ekvivalenciapont';
  let value: number | null = null;
  let sub = '';
  if (a.cond) {
    label = 'Ekvivalenciapont (az egyenesek metszéspontja)';
    value = a.cond.cross?.v ?? null;
    sub = a.cond.cross
      ? `Jel a metszéspontban: ${fmt(a.cond.cross.y, 3)}${m.unit ? ' ' + m.unit : ''}` + (a.cond.auto ? ' · szakaszok: automatikus' : ' · szakaszok: kézi')
      : vs.length
        ? 'Nem sikerült két egyenest illeszteni. Adj meg szakaszokat kézzel.'
        : 'Nincs elég pont a kiértékeléshez.';
  } else if (a.pot) {
    label = a.pot.used === 'first' ? 'Ekvivalenciapont (1. derivált maximuma)' : 'Ekvivalenciapont (2. derivált nullpontja)';
    value = a.pot.v;
    sub = a.pot.yAt != null ? `Jel az ekvivalenciapontban: ${fmt(a.pot.yAt, isPh(m) ? 2 : 1)}${m.unit ? ' ' + m.unit : ''}` : 'Nincs elég pont a kiértékeléshez.';
  }
  $('#big-label').textContent = label;
  $('#big-value').textContent = fmt(value, 3);
  $('#big-sub').textContent = sub;

  if (a.cond) {
    const c = a.cond;
    setField('seg1from', num3(c.seg1?.from));
    setField('seg1to', num3(c.seg1?.to));
    setField('seg2from', num3(c.seg2?.from));
    setField('seg2to', num3(c.seg2?.to));
    $<HTMLButtonElement>('#btn-auto-seg').disabled = !s.seg1 && !s.seg2;
    $('#res-cond').innerHTML = dl([
      ['1. meredekség', c.l1 ? `${fmt(c.l1.slope, 4)} ${slopeUnit}` : '–'],
      ['1. illesztés R²', c.l1 ? fmt(c.l1.r2, 5) : '–'],
      ['2. meredekség', c.l2 ? `${fmt(c.l2.slope, 4)} ${slopeUnit}` : '–'],
      ['2. illesztés R²', c.l2 ? fmt(c.l2.r2, 5) : '–'],
    ]);
  }

  if (a.pot) {
    $('#res-pot').innerHTML = dl([
      ['1. derivált maximuma', `${fmt(a.pot.vFirst, 3)}${xu(m)}`],
      ['2. derivált nullpontja', `${fmt(a.pot.vSecond, 3)}${xu(m)}`],
    ]);
  }

  if (a.gran) {
    const g = a.gran;
    setField('granfrom', num3(g.seg?.from));
    setField('granto', num3(g.seg?.to));
    $<HTMLButtonElement>('#btn-auto-gran').disabled = !s.granSeg;
    $('#res-gran').innerHTML = g.needV0
      ? '<dt>Add meg a kiindulási térfogatot (V₀).</dt><dd></dd>'
      : dl([
          ['Ekvivalenciapont', `${fmt(g.v, 3)}${xu(m)}`],
          ['Illesztés R²', g.fit ? fmt(g.fit.r2, 5) : '–'],
        ]);
  }
}

function editSegment(m: Measurement, a: Analysis, field: string, n: number | null): void {
  if (n === null) return;
  const s = m.settings;
  if (field.startsWith('seg')) {
    const cur1 = s.seg1 ?? a.cond?.seg1;
    const cur2 = s.seg2 ?? a.cond?.seg2;
    if (!cur1 || !cur2) return;
    const seg1 = { ...cur1 };
    const seg2 = { ...cur2 };
    if (field === 'seg1from') seg1.from = n;
    if (field === 'seg1to') seg1.to = n;
    if (field === 'seg2from') seg2.from = n;
    if (field === 'seg2to') seg2.to = n;
    s.seg1 = seg1; // az első kézi módosításnál mindkét szakasz kézire vált
    s.seg2 = seg2;
  } else {
    const cur = s.granSeg ?? a.gran?.seg;
    if (!cur) return;
    s.granSeg = { from: field === 'granfrom' ? n : cur.from, to: field === 'granto' ? n : cur.to };
  }
}

function onPanelChange(e: Event): void {
  const el = e.target as HTMLInputElement | HTMLSelectElement;
  const field = el.dataset.field;
  const m = selected();
  if (!field || !m) return;
  const s = m.settings;
  const n = readNumber(el.value);
  const checked = (el as HTMLInputElement).checked;

  if (field.startsWith('info.')) {
    const key = field.slice(5) as InfoKey;
    if (!INFO_KEYS.includes(key)) return;
    m.info = cleanInfo({ ...m.info, [key]: el.value });
    el.value = m.info[key];
    touch();
    return;
  }

  switch (field) {
    case 'name':
      m.name = el.value.trim() || m.name;
      el.value = m.name;
      break;
    case 'mode': {
      const to: Mode = el.value === 'pot' ? 'pot' : 'cond';
      if (to !== m.mode) {
        const next = unitsAfterModeChange(m.mode, to, m.yName, m.unit);
        m.mode = to;
        m.yName = next.yName;
        m.unit = next.unit;
        s.granSeg = null;
      }
      break;
    }
    case 'xName':
      m.xName = cleanName(el.value, DEFAULT_X_NAME);
      el.value = m.xName;
      break;
    case 'xUnit':
      m.xUnit = cleanUnit(el.value); // üres is lehet
      el.value = m.xUnit;
      break;
    case 'yName':
      m.yName = cleanName(el.value, defaultYName(m.mode, m.unit));
      el.value = m.yName;
      break;
    case 'yUnit': {
      const nameWasDefault = m.yName === defaultYName(m.mode, m.unit);
      m.unit = cleanUnit(el.value);
      if (nameWasDefault) m.yName = defaultYName(m.mode, m.unit); // pl. mV → pH: a „Potenciál” név „pH”-ra vált
      el.value = m.unit;
      break;
    }
    case 'smooth':
      s.smooth = Number(el.value);
      break;
    case 'v0':
      if (el.value.trim() === '') s.v0 = 0;
      else if (n !== null && n >= 0) s.v0 = n;
      else toast('A kiindulási térfogat nem negatív szám lehet.');
      break;
    case 'dilution':
      s.dilution = checked;
      break;
    case 'tempOn':
      s.tempOn = checked;
      break;
    case 'temp':
      if (n !== null) s.temp = n;
      break;
    case 'alpha':
      if (n !== null) s.alpha = n;
      break;
    case 'eqMethod':
      s.eqMethod = el.value === 'first' ? 'first' : 'second';
      break;
    case 'granBranch':
      s.granBranch = el.value === 'base' ? 'base' : 'acid';
      s.granSeg = null; // másik ágnál más a használható szakasz
      break;
    case 'pKw':
      if (n !== null && n > 0) s.pKw = n;
      break;
    default:
      editSegment(m, analyze(m), field, n);
  }
  touch();
}

// ——— Mérések hozzáadása, törlése ———

function addMeasurement(c: ImportChoice): void {
  const m = newMeasurement(c.name, c.mode, c.unit, c.points, state.colorIdx++, { xName: c.xName, xUnit: c.xUnit, yName: c.yName });
  state.ms.push(m);
  state.selectedId = m.id;
  touch();
}

/** Üres mérés létrehozása, utána rögtön lehet gépelni az adatokat a táblázatba. */
async function newMeasurementFlow(): Promise<void> {
  const c = await askNew(`Új mérés ${state.ms.length + 1}`);
  if (!c) return;
  const m = newMeasurement(c.name, c.mode, c.unit, prefilledPoints(c.count, c.step), state.colorIdx++, { xName: c.xName, xUnit: c.xUnit, yName: c.yName }, c.info);
  m.settings.v0 = c.v0;
  state.ms.push(m);
  state.selectedId = m.id;
  state.tab = 'data';
  focusGridNext = true;
  touch();
}

/** Egy fájlból a beolvasható táblázatok: Excelnél munkalaponként, szövegfájlnál egy. Hibánál a hibaüzenet szövege. */
function tablesFromFile(f: PickedFile): ImportSheet[] | string {
  if (looksLikeXlsx(f.bytes) || looksLikeLegacyXls(f.bytes)) {
    const sheets: ImportSheet[] = [];
    for (const sh of readXlsx(f.bytes)) {
      const table = tableFromGrid(sh.rows);
      if (table) sheets.push({ name: sh.name, table });
    }
    return sheets.length > 0 ? sheets : `${f.name}: egyik munkalapon sem találtam számadatot. Legalább két mért értéknek kell lennie.`;
  }
  const table: ParsedTable | null = parseTable(decodeText(f.bytes));
  return table ? [{ name: '', table }] : `${f.name}: nem találtam benne számadatot. Legalább két számnak kell lennie (a fogyás és a jel, vagy csak a mért jelek egy oszlopban).`;
}

async function handleFiles(files: PickedFile[]): Promise<void> {
  for (const f of files) {
    try {
      if (/\.(titragraf)$/i.test(f.name)) {
        toast('Projektfájlt a „Projekt megnyitása” gombbal tudsz megnyitni.');
        continue;
      }
      const sheets = tablesFromFile(f);
      if (typeof sheets === 'string') {
        toast(sheets);
        continue;
      }
      const choice = await askImport(f.name, sheets);
      if (choice) addMeasurement(choice);
    } catch (e) {
      toast(`${f.name}: nem sikerült megnyitni: ${errMsg(e)}`);
    }
  }
}

async function importFiles(): Promise<void> {
  try {
    const files = await pickFiles(
      'Mérés megnyitása',
      [
        { name: 'Excel és szöveges adatok', extensions: ['xlsx', 'xlsm', 'csv', 'txt', 'tsv', 'dat', 'asc'] },
        { name: 'Minden fájl', extensions: ['*'] },
      ],
      true,
    );
    await handleFiles(files);
  } catch (e) {
    toast(`Nem sikerült megnyitni a fájlt: ${errMsg(e)}`);
  }
}

async function openProject(): Promise<void> {
  if (state.dirty && state.ms.length > 0 && !confirmOnce('open', 'Nem mentett módosítások vannak. Kattints újra, ha eldobod őket.')) return;
  try {
    const [f] = await pickFiles('Projekt megnyitása', [{ name: 'Titragraf projekt', extensions: ['titragraf', 'json'] }], false);
    if (!f) return;
    state.ms = parseProject(decodeText(f.bytes));
    state.colorIdx = state.ms.length;
    state.selectedId = state.ms[0]?.id ?? null;
    state.dirty = false;
    refresh();
  } catch (e) {
    toast(`Nem sikerült megnyitni a projektet: ${errMsg(e)}`);
  }
}

async function saveProject(): Promise<void> {
  if (state.ms.length === 0) return toast('Nincs mit menteni.');
  try {
    const ok = await saveFile('Projekt mentése', 'projekt.titragraf', [{ name: 'Titragraf projekt', extensions: ['titragraf'] }], serializeProject(state.ms));
    if (ok) {
      state.dirty = false;
      refresh(); // az autosave-ben is „mentett” legyen az állapot
      toast('Projekt elmentve.');
    }
  } catch (e) {
    toast(`Nem sikerült menteni: ${errMsg(e)}`);
  }
}

const safeName = (s: string) => s.replace(/[^\p{L}\p{N}._-]+/gu, '_').slice(0, 60) || 'meres';

async function exportPng(): Promise<void> {
  const m = selected();
  if (!m) return;
  if (state.tab === 'data') return toast('A diagram mentéséhez válts egy diagramnézetre.');
  const spec = chart.getSpec();
  if (!spec || spec.series.length === 0) return toast('Nincs mentendő diagram.');
  try {
    // alapcím: egy görbénél a mérés neve, több görbénél nincs
    const o = await askExport(spec, spec.series.length === 1 ? spec.series[0].label : '');
    if (!o) return;
    const png = await canvasToPng(await renderChartCanvas(spec, o));
    if (!png) return toast('A kép nem készült el.');
    if (await saveFile('Diagram mentése', `${safeName(m.name)}-${state.tab}.png`, [{ name: 'PNG kép', extensions: ['png'] }], png)) toast('Diagram elmentve.');
  } catch (e) {
    toast(`Nem sikerült menteni: ${errMsg(e)}`);
  }
}

async function exportCsv(): Promise<void> {
  const m = selected();
  if (!m) return;
  try {
    if (await saveFile('Adatok mentése', `${safeName(m.name)}.csv`, [{ name: 'CSV (Excel)', extensions: ['csv'] }], measurementCsv(m, analyze(m)))) toast('Adatok elmentve.');
  } catch (e) {
    toast(`Nem sikerült menteni: ${errMsg(e)}`);
  }
}

function updateToolbar(): void {
  const none = !selected();
  $<HTMLButtonElement>('#btn-export-png').disabled = none;
  $<HTMLButtonElement>('#btn-export-csv').disabled = none;
  $<HTMLButtonElement>('#btn-save-project').disabled = state.ms.length === 0;
}

// ——— Téma ———

const prefersDark = (): boolean => window.matchMedia?.('(prefers-color-scheme: dark)').matches ?? false;

function savedTheme(): string | null {
  try {
    return localStorage.getItem(THEME_KEY);
  } catch {
    return null; // tiltott tárhely: marad a rendszerbeállítás
  }
}

function applyTheme(saved: string | null): void {
  document.documentElement.dataset.theme = resolveTheme(saved, prefersDark());
  $<HTMLSelectElement>('#theme-select').value = selectedChoice(saved);
}

function initTheme(): void {
  const sel = $<HTMLSelectElement>('#theme-select');
  sel.innerHTML =
    `<option value="${AUTO}">Automatikus (a rendszer szerint)</option>` + THEMES.map((t) => `<option value="${t.id}">${esc(t.label)}</option>`).join('');
  applyTheme(savedTheme());
  // automatikus témánál a rendszer átváltását is követjük
  window.matchMedia?.('(prefers-color-scheme: dark)').addEventListener?.('change', () => {
    if (selectedChoice(savedTheme()) === AUTO) {
      applyTheme(null);
      refresh();
    }
  });
}

// ——— Munkamenet-helyreállítás ———

let autosaveOn = false; // a helyreállítás végéig nem írunk, nehogy a még üres állapot felülírja a mentést

/** Induláskor visszatölti az előző munkamenetet (bezárás, összeomlás vagy áramszünet után is). */
async function restoreSession(): Promise<void> {
  try {
    const text = await loadAutosave();
    const s = text ? parseSession(text) : null;
    if (s && state.ms.length === 0) {
      Object.assign(state, s);
      $<HTMLInputElement>('#chk-points').checked = state.showPoints;
      toast(`Az előző munkamenet helyreállítva (${s.ms.length} mérés${s.dirty ? ', nem mentett módosításokkal' : ''}).`);
    }
  } catch {
    /* sérült vagy olvashatatlan mentés: tiszta lappal indulunk */
  }
  autosaveOn = true;
  refresh();
}

// ——— Indítás ———

export function start(): void {
  chart = new Chart($('#chart'));
  grid = new DataGrid({ onEdit: touch, analysis: analyze, toast, confirm: confirmOnce });
  initSuggestions();
  initTheme();
  initZoom(toast);
  initAutosave(() => (state.ms.length === 0 ? null : serializeSession(state)), toast);
  void onFileDrop(
    (files) => void handleFiles(files),
    (over) => document.body.classList.toggle('dropping', over),
  ).catch(() => {
    /* a behúzás nem kritikus funkció */
  });

  $('#btn-new').addEventListener('click', () => void newMeasurementFlow());
  $('#btn-new-empty').addEventListener('click', () => void newMeasurementFlow());
  $('#btn-import').addEventListener('click', () => void importFiles());
  $('#btn-import-empty').addEventListener('click', () => void importFiles());
  $('#btn-open-project').addEventListener('click', () => void openProject());
  $('#btn-save-project').addEventListener('click', () => void saveProject());
  $('#btn-export-png').addEventListener('click', () => void exportPng());
  $('#btn-export-csv').addEventListener('click', () => void exportCsv());
  $('#btn-demo').addEventListener('click', () => {
    const demo = demoMeasurements(state.colorIdx);
    state.colorIdx += demo.length;
    state.ms.push(...demo);
    state.selectedId = demo[0].id;
    touch();
  });
  $('#theme-select').addEventListener('change', (e) => {
    const v = (e.target as HTMLSelectElement).value;
    try {
      if (v === AUTO) localStorage.removeItem(THEME_KEY);
      else localStorage.setItem(THEME_KEY, v);
    } catch {
      /* nem kritikus */
    }
    applyTheme(v === AUTO ? null : v);
    refresh(); // a diagram színeit újra kell olvasni
  });

  $('.tabs').addEventListener('click', (e) => {
    const t = (e.target as HTMLElement).closest<HTMLElement>('[data-tab]');
    if (t?.dataset.tab) {
      state.tab = t.dataset.tab as Tab;
      refresh();
    }
  });
  $('#chk-points').addEventListener('change', (e) => {
    state.showPoints = (e.target as HTMLInputElement).checked;
    refresh();
  });

  $('#list').addEventListener('click', (e) => {
    const target = e.target as HTMLElement;
    const act = target.dataset.act;
    const id = target.closest<HTMLElement>('li')?.dataset.id;
    if (!act || !id) return;
    if (act === 'sel') {
      state.selectedId = id;
      refresh();
    } else if (act === 'del') {
      const m = state.ms.find((x) => x.id === id);
      if (m && confirmOnce(`del:${id}`, `Kattints még egyszer a „${m.name}” törléséhez.`)) {
        state.ms = state.ms.filter((x) => x.id !== id);
        if (state.selectedId === id) state.selectedId = state.ms[0]?.id ?? null;
        touch();
      }
    }
  });
  $('#btn-vis-same').addEventListener('click', () => {
    const sel = selected();
    if (!sel) return;
    state.ms.forEach((x) => (x.visible = sameAxes(x, sel)));
    refresh();
  });
  $('#btn-vis-one').addEventListener('click', () => {
    const sel = selected();
    if (!sel) return;
    state.ms.forEach((x) => (x.visible = x.id === sel.id));
    refresh();
  });
  $('#list').addEventListener('change', (e) => {
    const target = e.target as HTMLInputElement;
    const id = target.closest<HTMLElement>('li')?.dataset.id;
    const m = state.ms.find((x) => x.id === id);
    if (target.dataset.act === 'vis' && m) {
      m.visible = target.checked;
      refresh();
    }
  });

  panel().addEventListener('change', onPanelChange);
  $('#btn-auto-seg').addEventListener('click', () => {
    const m = selected();
    if (m) {
      m.settings.seg1 = null;
      m.settings.seg2 = null;
      touch();
    }
  });
  $('#btn-auto-gran').addEventListener('click', () => {
    const m = selected();
    if (m) {
      m.settings.granSeg = null;
      touch();
    }
  });

  window.addEventListener('keydown', (e) => {
    if (!(e.ctrlKey || e.metaKey)) return;
    const k = e.key.toLowerCase();
    if (k === 'o') {
      e.preventDefault();
      void importFiles();
    } else if (k === 'n') {
      e.preventDefault();
      void newMeasurementFlow();
    } else if (k === 's') {
      e.preventDefault();
      void saveProject();
    }
  });

  refresh();
  void restoreSession();
}
