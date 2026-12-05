// Mérések létrehozása, projektfájl (JSON) és CSV-export.

import type { MeasureInfo, Measurement, Mode, Point, Settings } from './types.ts';
import { DEFAULT_X_NAME, DEFAULT_X_UNIT, MAX_NAME, MAX_UNIT, UNITS, cleanInfo, cleanName, defaultYName, emptyInfo, withUnit } from './types.ts';
import type { Analysis } from './analysis.ts';

export const COLORS = ['#2563a8', '#c2410c', '#0f8a6a', '#7c3aed', '#b45309', '#be185d', '#4d7c0f', '#0e7490'];

export function defaultSettings(): Settings {
  return {
    smooth: 0,
    v0: 0,
    dilution: true, // csak akkor hat, ha a kiindulási térfogat meg van adva
    tempOn: false,
    temp: 25,
    alpha: 2,
    seg1: null,
    seg2: null,
    eqMethod: 'second',
    granBranch: 'acid',
    pKw: 14,
    granSeg: null,
  };
}

let counter = 0;
export function newId(): string {
  return `m${Date.now().toString(36)}${(counter++).toString(36)}`;
}

/** A mérés tengelyeinek nevei és mértékegysége. Ami kimarad, annak alapértéke van (Fogyás, cm³, a típus szerinti jelnév). */
export interface Axes {
  xName: string;
  xUnit: string;
  yName: string;
}

export function newMeasurement(name: string, mode: Mode, unit: string, points: Point[], colorIndex: number, axes: Partial<Axes> = {}, info: MeasureInfo = emptyInfo()): Measurement {
  return {
    id: newId(),
    name,
    mode,
    unit,
    yName: axes.yName ?? defaultYName(mode, unit),
    xName: axes.xName ?? DEFAULT_X_NAME,
    xUnit: axes.xUnit ?? DEFAULT_X_UNIT,
    points,
    color: COLORS[colorIndex % COLORS.length],
    visible: true,
    settings: defaultSettings(),
    info,
    rev: 0,
  };
}

const finiteOrNull = (x: number): number | null => (Number.isFinite(x) ? x : null);

/** Projektfájl. A teljesen üres sorokat nem menti, a félig kitöltöttet igen (a hiányzó érték null). */
export function serializeProject(ms: Measurement[]): string {
  const measurements = ms.map((m) => ({
    id: m.id,
    name: m.name,
    mode: m.mode,
    unit: m.unit,
    yName: m.yName,
    xName: m.xName,
    xUnit: m.xUnit,
    points: m.points.filter((p) => Number.isFinite(p.v) || Number.isFinite(p.y)).map((p) => ({ v: finiteOrNull(p.v), y: finiteOrNull(p.y) })),
    color: m.color,
    visible: m.visible,
    settings: m.settings,
    info: m.info,
  }));
  return JSON.stringify({ app: 'titragraf', version: 2, measurements });
}

function isNum(x: unknown): x is number {
  return typeof x === 'number' && Number.isFinite(x);
}

/** Régi (1-es verziójú) projektek is megnyílnak: a hiányzó nevek és mértékegységek alapértéket kapnak. */
export function parseProject(text: string): Measurement[] {
  const data = JSON.parse(text);
  if (!data || data.app !== 'titragraf' || !Array.isArray(data.measurements)) {
    throw new Error('Ez nem Titragraf projektfájl.');
  }
  return data.measurements.map((raw: any, i: number): Measurement => {
    const mode: Mode = raw?.mode === 'pot' ? 'pot' : 'cond';
    const unit = typeof raw?.unit === 'string' && raw.unit.length <= MAX_UNIT ? raw.unit : UNITS[mode][0];
    const points: Point[] = Array.isArray(raw?.points)
      ? raw.points
          .filter((p: any) => p && (isNum(p.v) || isNum(p.y)))
          .map((p: any): Point => ({ v: isNum(p.v) ? p.v : NaN, y: isNum(p.y) ? p.y : NaN }))
      : [];
    return {
      id: typeof raw?.id === 'string' && /^[\w-]{1,40}$/.test(raw.id) ? raw.id : newId(),
      name: typeof raw?.name === 'string' && raw.name ? raw.name : `Mérés ${i + 1}`,
      mode,
      unit,
      yName: typeof raw?.yName === 'string' && raw.yName.trim() ? cleanName(raw.yName, defaultYName(mode, unit)) : defaultYName(mode, unit),
      xName: typeof raw?.xName === 'string' && raw.xName.trim() ? raw.xName.trim().slice(0, MAX_NAME) : DEFAULT_X_NAME,
      xUnit: typeof raw?.xUnit === 'string' && raw.xUnit.length <= MAX_UNIT ? raw.xUnit : DEFAULT_X_UNIT,
      points,
      color: typeof raw?.color === 'string' && /^#[0-9a-fA-F]{6}$/.test(raw.color) ? raw.color : COLORS[i % COLORS.length],
      visible: raw?.visible !== false,
      settings: (() => {
        const st = { ...defaultSettings(), ...(raw?.settings ?? {}) };
        st.eqMethod = st.eqMethod === 'first' ? 'first' : 'second'; // régi vagy hibás fájlban is érvényes érték legyen
        return st;
      })(),
      info: cleanInfo(raw?.info),
      rev: 0,
    };
  });
}

type Cell = string | number | null;

/** Magyar Excelnek való CSV: ';' elválasztó, tizedesvessző, UTF-8 BOM. */
export function toCsv(rows: Cell[][]): string {
  const cell = (c: Cell): string => {
    if (c === null) return '';
    if (typeof c === 'number') return Number.isFinite(c) ? String(c).replace('.', ',') : '';
    return /[;"\n\r]/.test(c) ? `"${c.replace(/"/g, '""')}"` : c;
  };
  return '﻿' + rows.map((r) => r.map(cell).join(';')).join('\r\n') + '\r\n';
}

/** Egy mérés exportja: nyers és feldolgozott görbe, deriváltak és az eredmények. A feliratok a mérés saját neveit és mértékegységeit használják. */
export function measurementCsv(m: Measurement, a: Analysis): string {
  const xl = withUnit(m.xName, m.xUnit);
  const yl = withUnit(m.yName, m.unit);
  const sfx = m.xUnit ? `, ${m.xUnit}` : '';
  const yu = m.unit || m.yName;
  const xu = m.xUnit || m.xName;

  const rows: Cell[][] = [['Név', m.name], ['Típus', m.mode === 'cond' ? 'Konduktometria' : 'Potenciometria']];
  const i = m.info;
  if (i.reaction) rows.push(['A titrálás fajtája', i.reaction]);
  if (i.sample) rows.push(['Titrált oldat (minta)', i.sample]);
  if (i.titrant) rows.push(['Mérőoldat', i.titrantConc ? `${i.titrant}, ${i.titrantConc}` : i.titrant]);
  if (i.sensor) rows.push(['Mérőeszköz', i.sensor]);
  if (i.note) rows.push(['Megjegyzés', i.note]);
  if (m.settings.v0 > 0) rows.push([`Kiindulási térfogat${sfx}`, m.settings.v0]);
  if (a.cond?.cross) rows.push([`Ekvivalenciapont (metszéspont)${sfx}`, a.cond.cross.v]);
  if (a.pot?.vFirst != null) rows.push([`Ekvivalenciapont (1. derivált maximuma)${sfx}`, a.pot.vFirst]);
  if (a.pot?.vSecond != null) rows.push([`Ekvivalenciapont (2. derivált nullpontja)${sfx}`, a.pot.vSecond]);
  if (a.gran?.v != null) rows.push([`Ekvivalenciapont (Gran)${sfx}`, a.gran.v]);
  rows.push([], [
    xl,
    `nyers: ${yl}`,
    `feldolgozott: ${yl}`,
    '',
    `${m.xName}, intervallum közepe${m.xUnit ? ` (${m.xUnit})` : ''}`,
    `d(${yu})/d(${xu})`,
    '',
    `${m.xName}, intervallum közepe${m.xUnit ? ` (${m.xUnit})` : ''}`,
    `d²(${yu})/d(${xu})²`,
  ]);
  const raw = new Map(m.points.map((p) => [p.v, p.y] as const));
  const n = Math.max(a.pts.length, a.d1.x.length, a.d2.x.length);
  for (let i = 0; i < n; i++) {
    const p = a.pts[i];
    rows.push([
      p ? p.v : null,
      p ? raw.get(p.v) ?? null : null,
      p ? p.y : null,
      '',
      a.d1.x[i] ?? null,
      a.d1.d[i] ?? null,
      '',
      a.d2.x[i] ?? null,
      a.d2.d[i] ?? null,
    ]);
  }
  return toCsv(rows);
}
