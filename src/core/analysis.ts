// A mérésekből ekvivalenciapontot számoló logika.

import type { Measurement, Point, Segment, Settings } from './types.ts';
import { isPh } from './types.ts';
import { RangeFit, derivative, indexRange, interp, peakX, smooth, sortClean, zeroCrossing } from './numeric.ts';
import type { Deriv, Fit } from './numeric.ts';

export interface CondResult {
  seg1: Segment | null;
  seg2: Segment | null;
  auto: boolean; // a szakaszokat a program találta ki
  l1: Fit | null;
  l2: Fit | null;
  cross: { v: number; y: number } | null;
}

export interface PotResult {
  vFirst: number | null; // a legnagyobb meredekségű intervallum közepe (diszkrét, a lépésköz szab határt)
  vSecond: number | null; // a 2. derivált interpolált nullátmenete (pontosabb)
  v: number | null; // a kiválasztott módszer szerinti ekvivalenciapont
  used: 'first' | 'second' | null; // melyik derivált adta (ha a 2. nem sikerült, az 1. a tartalék)
  yAt: number | null; // a jel értéke az ekvivalenciapontban
}

export interface GranResult {
  series: Point[]; // normált Gran-függvény
  seg: Segment | null;
  fit: Fit | null;
  v: number | null;
  needV0: boolean;
}

export interface Analysis {
  pts: Point[]; // korrigált, simított pontok
  d1: Deriv;
  d2: Deriv;
  cond: CondResult | null;
  pot: PotResult | null;
  gran: GranResult | null;
}

/** Hőmérséklet- és hígítási korrekció, majd simítás. */
export function preprocess(m: Measurement): Point[] {
  const s = m.settings;
  let pts = sortClean(m.points);
  if (m.mode === 'cond') {
    if (s.tempOn) {
      const k = 1 + (s.alpha / 100) * (s.temp - 25);
      if (k > 0) pts = pts.map((p) => ({ v: p.v, y: p.y / k }));
    }
    if (s.dilution && s.v0 > 0) {
      pts = pts.map((p) => ({ v: p.v, y: (p.y * (s.v0 + p.v)) / s.v0 }));
    }
  }
  if (s.smooth > 0 && pts.length > 0) {
    const ys = smooth(pts.map((p) => p.y), s.smooth);
    pts = pts.map((p, i) => ({ v: p.v, y: ys[i] }));
  }
  return pts;
}

function fitSegment(xs: number[], rf: RangeFit, seg: Segment | null): Fit | null {
  if (!seg) return null;
  const r = indexRange(xs, seg);
  return r ? rf.fit(r[0], r[1]) : null;
}

/**
 * Automatikus töréspont: két, közös pontban találkozó egyenes, a legkisebb összes négyzetes hibával.
 * A prefixösszegeknek köszönhetően O(n).
 */
export function autoBreakpoint(pts: Point[], rf: RangeFit, minPts = 3): { seg1: Segment; seg2: Segment } | null {
  const n = pts.length;
  if (n < 2 * minPts - 1) return null;
  let best = -1;
  let bestSse = Infinity;
  for (let k = minPts - 1; k <= n - minPts; k++) {
    const a = rf.fit(0, k);
    const b = rf.fit(k, n - 1);
    if (!a || !b) continue;
    const sse = a.sse + b.sse;
    if (sse < bestSse) {
      bestSse = sse;
      best = k;
    }
  }
  if (best < 0) return null;
  return {
    seg1: { from: pts[0].v, to: pts[best].v },
    seg2: { from: pts[best].v, to: pts[n - 1].v },
  };
}

export function conductometric(pts: Point[], s: Settings): CondResult {
  const xs = pts.map((p) => p.v);
  const rf = new RangeFit(xs, pts.map((p) => p.y));
  let seg1 = s.seg1;
  let seg2 = s.seg2;
  let auto = false;
  if (!seg1 || !seg2) {
    const a = autoBreakpoint(pts, rf);
    seg1 = a ? a.seg1 : null;
    seg2 = a ? a.seg2 : null;
    auto = true;
  }
  const l1 = fitSegment(xs, rf, seg1);
  const l2 = fitSegment(xs, rf, seg2);
  let cross: CondResult['cross'] = null;
  if (l1 && l2) {
    const dm = l1.slope - l2.slope;
    if (Math.abs(dm) > 1e-12 * (Math.abs(l1.slope) + Math.abs(l2.slope) + 1e-300)) {
      const v = (l2.intercept - l1.intercept) / dm;
      cross = { v, y: l1.slope * v + l1.intercept };
    }
  }
  return { seg1, seg2, auto, l1, l2, cross };
}

export function potentiometric(pts: Point[], d1: Deriv, d2: Deriv, method: 'first' | 'second' = 'second'): PotResult {
  const vFirst = peakX(d1.x, d1.d, false);
  const vSecond = vFirst === null ? null : zeroCrossing(d2.x, d2.d, vFirst);
  const useSecond = method === 'second' && vSecond !== null;
  const v = useSecond ? vSecond : vFirst;
  const used = v === null ? null : useSecond ? 'second' : 'first';
  const yAt = v === null ? null : interp(pts.map((p) => p.v), pts.map((p) => p.y), v);
  return { vFirst, vSecond, v, used, yAt };
}

/**
 * Gran-függvény pH-adatokból, normálva (a legnagyobb érték = 1).
 * Sav ágon (erős sav lúggal): F = (V0+V)·10^(−pH), az ekvivalenciapont felé lineárisan nullához tart.
 * Lúg ágon: F = (V0+V)·10^(pH−pKw), az ekvivalenciapont után lineárisan nő.
 */
export function granSeries(pts: Point[], v0: number, branch: 'acid' | 'base', pKw: number): Point[] {
  const raw = pts.map((p) => ({
    v: p.v,
    y: (v0 + p.v) * Math.pow(10, branch === 'acid' ? -p.y : p.y - pKw),
  }));
  const max = raw.reduce((m, p) => Math.max(m, p.y), 0);
  return max > 0 ? raw.map((p) => ({ v: p.v, y: p.y / max })) : raw;
}

/** Alapértelmezett Gran-szakasz: az ugrás előtti, illetve utáni egyenes rész belseje. */
export function defaultGranSegment(pts: Point[], d1: Deriv, branch: 'acid' | 'base'): Segment | null {
  const vp = peakX(d1.x, d1.d);
  if (vp === null || pts.length < 2) return null;
  const vmin = pts[0].v;
  const vmax = pts[pts.length - 1].v;
  return branch === 'acid'
    ? { from: vmin + 0.3 * (vp - vmin), to: vmin + 0.9 * (vp - vmin) }
    : { from: vp + 0.2 * (vmax - vp), to: vmax };
}

export function gran(pts: Point[], d1: Deriv, s: Settings): GranResult {
  if (s.v0 <= 0) return { series: [], seg: null, fit: null, v: null, needV0: true };
  const series = granSeries(pts, s.v0, s.granBranch, s.pKw);
  const seg = s.granSeg ?? defaultGranSegment(pts, d1, s.granBranch);
  const xs = series.map((p) => p.v);
  const rf = new RangeFit(xs, series.map((p) => p.y));
  const fit = fitSegment(xs, rf, seg);
  const v = fit && Math.abs(fit.slope) > 1e-300 ? -fit.intercept / fit.slope : null;
  return { series, seg, fit, v, needV0: false };
}

const cache = new Map<string, Analysis>();

/** Teljes kiértékelés egy mérésre (a beállítások alapján gyorsítótárazva). */
export function analyze(m: Measurement): Analysis {
  const key = `${m.id}|${m.mode}|${isPh(m)}|${m.rev}|${m.points.length}|${JSON.stringify(m.settings)}`;
  const hit = cache.get(key);
  if (hit) return hit;

  const pts = preprocess(m);
  const xs = pts.map((p) => p.v);
  const ys = pts.map((p) => p.y);
  const d1 = derivative(xs, ys);
  const d2 = derivative(d1.x, d1.d);
  const a: Analysis = {
    pts,
    d1,
    d2,
    cond: m.mode === 'cond' ? conductometric(pts, m.settings) : null,
    pot: m.mode === 'pot' ? potentiometric(pts, d1, d2, m.settings.eqMethod) : null,
    gran: isPh(m) ? gran(pts, d1, m.settings) : null,
  };
  if (cache.size > 200) cache.clear();
  cache.set(key, a);
  return a;
}
