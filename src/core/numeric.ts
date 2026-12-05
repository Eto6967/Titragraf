// Numerikus alapfüggvények. Nincs külső függőség, és semmi nem függ a böngészőtől,
// így Node-ban is tesztelhető.

import type { Point, Segment } from './types.ts';

export interface Fit {
  slope: number;
  intercept: number;
  r2: number;
  sse: number;
  n: number;
}

/** Érvénytelen pontok eldobása, rendezés V szerint, azonos V-jű pontok átlagolása. */
export function sortClean(points: Point[]): Point[] {
  const ok = points.filter((p) => Number.isFinite(p.v) && Number.isFinite(p.y));
  ok.sort((a, b) => a.v - b.v);
  const out: Point[] = [];
  let i = 0;
  while (i < ok.length) {
    let j = i;
    let sum = 0;
    while (j < ok.length && ok[j].v === ok[i].v) {
      sum += ok[j].y;
      j++;
    }
    out.push({ v: ok[i].v, y: sum / (j - i) });
    i = j;
  }
  return out;
}

/**
 * Egyenes illesztése tetszőleges index-tartományra O(1) idő alatt (prefixösszegek).
 * Így az automatikus töréspont-keresés is O(n), nem O(n²) – gyenge gépen is villámgyors.
 * Az adatokat a számolás előtt középre toljuk, hogy a kivonások ne veszítsenek pontosságot.
 */
export class RangeFit {
  readonly n: number;
  private x0: number;
  private ym: number;
  private sx: Float64Array;
  private sy: Float64Array;
  private sxx: Float64Array;
  private sxy: Float64Array;
  private syy: Float64Array;

  constructor(xs: number[], ys: number[]) {
    const n = xs.length;
    this.n = n;
    this.x0 = n > 0 ? xs[0] : 0;
    this.ym = n > 0 ? ys.reduce((a, b) => a + b, 0) / n : 0;
    this.sx = new Float64Array(n + 1);
    this.sy = new Float64Array(n + 1);
    this.sxx = new Float64Array(n + 1);
    this.sxy = new Float64Array(n + 1);
    this.syy = new Float64Array(n + 1);
    for (let i = 0; i < n; i++) {
      const x = xs[i] - this.x0;
      const y = ys[i] - this.ym;
      this.sx[i + 1] = this.sx[i] + x;
      this.sy[i + 1] = this.sy[i] + y;
      this.sxx[i + 1] = this.sxx[i] + x * x;
      this.sxy[i + 1] = this.sxy[i] + x * y;
      this.syy[i + 1] = this.syy[i] + y * y;
    }
  }

  /** Legkisebb négyzetek egyenes az i..j (zárt) index-tartományra. */
  fit(i: number, j: number): Fit | null {
    const n = j - i + 1;
    if (i < 0 || j >= this.n || n < 2) return null;
    const Sx = this.sx[j + 1] - this.sx[i];
    const Sy = this.sy[j + 1] - this.sy[i];
    const Sxx = this.sxx[j + 1] - this.sxx[i];
    const Sxy = this.sxy[j + 1] - this.sxy[i];
    const Syy = this.syy[j + 1] - this.syy[i];
    const den = n * Sxx - Sx * Sx;
    if (!(den > 1e-14 * n * Sxx)) return null; // minden x azonos
    const slope = (n * Sxy - Sx * Sy) / den;
    const b = (Sy - slope * Sx) / n;
    const sse = Math.max(0, Syy - b * Sy - slope * Sxy);
    const sst = Syy - (Sy * Sy) / n;
    const r2 = sst > 1e-300 ? Math.max(0, 1 - sse / sst) : 1;
    return { slope, intercept: this.ym + b - slope * this.x0, r2, sse, n };
  }
}

/** A [from, to] V-tartományba eső pontok index-tartománya (zárt), vagy null. */
export function indexRange(xs: number[], seg: Segment): [number, number] | null {
  const lo = Math.min(seg.from, seg.to);
  const hi = Math.max(seg.from, seg.to);
  const tol = 1e-9 * Math.max(1, Math.abs(hi), Math.abs(lo));
  let i = 0;
  while (i < xs.length && xs[i] < lo - tol) i++;
  let j = xs.length - 1;
  while (j >= 0 && xs[j] > hi + tol) j--;
  return j >= i ? [i, j] : null;
}

// Savitzky–Golay együtthatók (másodfokú polinom). A szélső pontokat érintetlenül hagyjuk.
const SG: Record<number, number[]> = {
  5: [-3, 12, 17, 12, -3].map((c) => c / 35),
  7: [-2, 3, 6, 7, 6, 3, -2].map((c) => c / 21),
  9: [-21, 14, 39, 54, 59, 54, 39, 14, -21].map((c) => c / 231),
};

export function smooth(ys: number[], window: number): number[] {
  const c = SG[window];
  if (!c || ys.length < window) return ys.slice();
  const h = (window - 1) / 2;
  const out = ys.slice();
  for (let i = h; i < ys.length - h; i++) {
    let s = 0;
    for (let k = -h; k <= h; k++) s += c[k + h] * ys[i + k];
    out[i] = s;
  }
  return out;
}

export interface Deriv {
  x: number[];
  d: number[];
}

/** Első derivált véges differenciával, az intervallumok középpontjaiban (egyenetlen lépésközre is jó). */
export function derivative(xs: number[], ys: number[]): Deriv {
  const x: number[] = [];
  const d: number[] = [];
  for (let i = 0; i + 1 < xs.length; i++) {
    const dx = xs[i + 1] - xs[i];
    if (dx <= 0) continue;
    x.push((xs[i] + xs[i + 1]) / 2);
    d.push((ys[i + 1] - ys[i]) / dx);
  }
  return { x, d };
}

/**
 * A legnagyobb abszolút értékű pont helye. `refine` = true esetén parabolával finomítva.
 * Figyelem: a parabolás csúcs algebrailag megegyezik a 2. derivált lineáris nullátmenetével,
 * ezért a két "módszert" csak akkor érdemes külön mutatni, ha az 1. derivált nincs finomítva.
 */
export function peakX(x: number[], d: number[], refine = true): number | null {
  if (d.length === 0) return null;
  let m = 0;
  for (let i = 1; i < d.length; i++) if (Math.abs(d[i]) > Math.abs(d[m])) m = i;
  if (!refine || m === 0 || m === d.length - 1) return x[m];
  const [x0, x1, x2] = [x[m - 1], x[m], x[m + 1]];
  const [y0, y1, y2] = [d[m - 1], d[m], d[m + 1]];
  const f01 = (y1 - y0) / (x1 - x0);
  const f12 = (y2 - y1) / (x2 - x1);
  const a = (f12 - f01) / (x2 - x0);
  if (a === 0) return x1;
  const xv = (x0 + x1) / 2 - f01 / (2 * a);
  return xv >= x0 && xv <= x2 ? xv : x1;
}

/** A `near`-hez legközelebbi nullátmenet lineáris interpolációval. */
export function zeroCrossing(x: number[], d: number[], near: number): number | null {
  let best: number | null = null;
  for (let i = 0; i + 1 < d.length; i++) {
    const a = d[i];
    const b = d[i + 1];
    let cand: number;
    if (a === 0) cand = x[i];
    else if (a * b < 0) cand = x[i] + ((x[i + 1] - x[i]) * a) / (a - b);
    else continue;
    if (best === null || Math.abs(cand - near) < Math.abs(best - near)) best = cand;
  }
  return best;
}

/** Lineáris interpoláció rendezett xs mentén. */
export function interp(xs: number[], ys: number[], x: number): number | null {
  if (xs.length < 2 || x < xs[0] || x > xs[xs.length - 1]) return null;
  let lo = 0;
  let hi = xs.length - 1;
  while (hi - lo > 1) {
    const mid = (lo + hi) >> 1;
    if (xs[mid] <= x) lo = mid;
    else hi = mid;
  }
  const t = (x - xs[lo]) / (xs[hi] - xs[lo]);
  return ys[lo] + t * (ys[hi] - ys[lo]);
}
