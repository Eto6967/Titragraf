// Beépített példamérések (erős sav–erős bázis, zajjal), hogy a program fájl nélkül is kipróbálható legyen.
// 50 mL 0,010 M HCl titrálása 0,050 M NaOH-dal, az ekvivalenciapont 10,00 mL.

import type { Measurement } from './types.ts';
import { newMeasurement } from './project.ts';

function rng(seed: number): () => number {
  return () => {
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function demoMeasurements(colorStart = 0): Measurement[] {
  const V0 = 50;
  const ca = 0.01;
  const cb = 0.05;
  const Kw = 1e-14;
  const rand = rng(42);
  const gauss = () => Math.sqrt(-2 * Math.log(1 - rand())) * Math.cos(2 * Math.PI * rand());
  const species = (v: number) => {
    const tot = V0 + v;
    const cl = (ca * V0) / tot;
    const na = (cb * v) / tot;
    const d = cl - na;
    const h = (d + Math.sqrt(d * d + 4 * Kw)) / 2;
    return { h, oh: Kw / h, na, cl };
  };
  const round = (x: number, d: number) => Math.round(x * 10 ** d) / 10 ** d;

  const cond = [];
  for (let v = 0; v <= 20.0001; v += 0.5) {
    const s = species(v);
    const k = 349.8 * s.h + 198 * s.oh + 50.1 * s.na + 76.3 * s.cl; // mS/cm
    cond.push({ v: round(v, 2), y: round(k + 0.004 * gauss(), 4) });
  }
  const ph = [0, 1, 2, 3, 4, 5, 6, 7, 8, 8.5, 9, 9.3, 9.6, 9.8, 9.9, 10, 10.1, 10.2, 10.4, 10.7, 11, 11.5, 12, 13, 14, 16, 18, 20].map((v) => ({
    v,
    y: round(-Math.log10(species(v).h) + 0.01 * gauss(), 3),
  }));

  const a = newMeasurement('Példa: HCl + NaOH (konduktometria)', 'cond', 'mS/cm', cond, colorStart);
  const b = newMeasurement('Példa: HCl + NaOH (pH)', 'pot', 'pH', ph, colorStart + 1);
  a.settings.v0 = V0;
  b.settings.v0 = V0;
  return [a, b];
}
