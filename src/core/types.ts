// Közös adattípusok.
// A fogyás (X) értéke abban a mértékegységben van, amit a mérés `xUnit` mezője mond.
// A program nem számol át egységet, az egység csak felirat (1 mL = 1 cm³).

export type Mode = 'cond' | 'pot';
export type Tab = 'curve' | 'd1' | 'd2' | 'gran' | 'data';

export interface Point {
  v: number; // fogyás (X). NaN = üres cella a szerkesztőben
  y: number; // mért jel (Y). NaN = üres cella a szerkesztőben
}

export interface Segment {
  from: number;
  to: number;
}

export interface Settings {
  smooth: number; // 0 = ki, különben 5 / 7 / 9 pontos Savitzky–Golay
  v0: number; // a titrált oldat kiindulási térfogata, a fogyással azonos egységben (0 = ismeretlen)
  dilution: boolean; // konduktometria: hígítási korrekció
  tempOn: boolean; // konduktometria: hőmérséklet-korrekció 25 °C-ra
  temp: number; // mérési hőmérséklet, °C
  alpha: number; // hőmérsékleti együttható, %/°C
  seg1: Segment | null; // konduktometria: 1. egyenes szakasza (null = automatikus)
  seg2: Segment | null;
  eqMethod: 'second' | 'first'; // potenciometria: az ekvivalenciapont a 2. derivált nullpontja vagy az 1. derivált maximuma
  granBranch: 'acid' | 'base';
  pKw: number;
  granSeg: Segment | null;
}

/** A mérés leíró adatai (nem kötelezők, a kiértékelést nem befolyásolják; a projektfájlba és a CSV-be kerülnek). */
export interface MeasureInfo {
  reaction: string; // a titrálás fajtája (pl. sav–bázis)
  sensor: string; // mérőeszköz, érzékelő (pl. kombinált üvegelektród)
  sample: string; // titrált oldat (minta), pl. HCl
  titrant: string; // mérőoldat, pl. NaOH
  titrantConc: string; // a mérőoldat koncentrációja szövegesen, pl. 0,1 mol/dm³
  note: string; // szabad megjegyzés
}

export interface Measurement {
  id: string;
  name: string;
  mode: Mode;
  unit: string; // a mért jel mértékegysége (szabad szöveg: mS, mV, pH, µS/cm ...)
  yName: string; // a mért jel neve (pl. Vezetőképesség)
  xName: string; // a fogyás neve (pl. Fogyás, Fogyott NaOH)
  xUnit: string; // a fogyás mértékegysége (pl. cm³)
  points: Point[];
  color: string;
  visible: boolean;
  settings: Settings;
  info: MeasureInfo;
  rev: number; // adatszerkesztéskor nő; a kiértékelés gyorsítótára ebből tudja, hogy változtak a pontok (nem mentődik)
}

export const DEFAULT_X_NAME = 'Fogyás';
export const DEFAULT_X_UNIT = 'cm³';
export const MAX_NAME = 40;
export const MAX_INFO = 80;
export const MAX_NOTE = 300;
export const MAX_UNIT = 16;

/** Javasolt mértékegységek a legördülő listában. Bármi más is beírható. */
export const UNITS: Record<Mode, string[]> = {
  cond: ['mS', 'µS', 'mS/cm', 'µS/cm', 'S/m'],
  pot: ['mV', 'pH', 'V'],
};
export const X_UNITS = ['cm³', 'mL', 'dm³', 'L', 'µL'];
export const X_NAMES = ['Fogyás', 'Fogyott mérőoldat', 'Térfogat', 'Leolvasás'];
export const Y_NAMES: Record<Mode, string[]> = {
  cond: ['Vezetőképesség', 'Vezetés', 'Fajlagos vezetés'],
  pot: ['Potenciál', 'Elektródpotenciál', 'pH'],
};

export function defaultYName(mode: Mode, unit: string): string {
  if (mode === 'pot') return unit.trim().toLowerCase() === 'ph' ? 'pH' : 'Potenciál';
  return 'Vezetőképesség';
}

/** „Fogyás (cm³)”; ha nincs mértékegység, csak a név. */
export function withUnit(name: string, unit: string): string {
  return unit ? `${name} (${unit})` : name;
}

/** Mértékegység-szöveg rendbetétele: szóközök, hossz, és a begépelhető rövidítések (cm3 → cm³, uS → µS). */
export function cleanUnit(s: string): string {
  return s
    .trim()
    .slice(0, MAX_UNIT)
    .replace(/\b(cm|dm|mm)\^?3(?!\d)/g, '$1³')
    .replace(/^u(?=[SLVAg])/, 'µ');
}

export function cleanName(s: string, fallback: string): string {
  return s.trim().slice(0, MAX_NAME) || fallback;
}

/** pH-mérés-e (a Gran-módszer csak ilyenre való). A mértékegység vagy, ha az üres, a jel neve dönt. */
export function isPh(m: Pick<Measurement, 'mode' | 'unit' | 'yName'>): boolean {
  if (m.mode !== 'pot') return false;
  const u = m.unit.trim().toLowerCase();
  return u === 'ph' || (u === '' && m.yName.trim().toLowerCase() === 'ph');
}

/** A derivált tengelyfelirata: d(mS)/d(cm³), illetve d²(mS)/d(cm³)². */
export function derivLabel(m: Pick<Measurement, 'unit' | 'yName' | 'xUnit' | 'xName'>, order: 1 | 2): string {
  const y = m.unit || m.yName;
  const x = m.xUnit || m.xName;
  return order === 1 ? `d(${y})/d(${x})` : `d²(${y})/d(${x})²`;
}

export const INFO_KEYS = ['reaction', 'sensor', 'sample', 'titrant', 'titrantConc', 'note'] as const;
export type InfoKey = (typeof INFO_KEYS)[number];

export function emptyInfo(): MeasureInfo {
  return { reaction: '', sensor: '', sample: '', titrant: '', titrantConc: '', note: '' };
}

/** Leíró adatok rendbetétele: csak szöveg maradhat, a hossz korlátos, a szóközök levágva. Bármi hibás üres lesz. */
export function cleanInfo(raw: unknown): MeasureInfo {
  const out = emptyInfo();
  if (!raw || typeof raw !== 'object') return out;
  for (const k of INFO_KEYS) {
    const v = (raw as Record<string, unknown>)[k];
    if (typeof v === 'string') out[k] = v.trim().slice(0, k === 'note' ? MAX_NOTE : MAX_INFO);
  }
  return out;
}

/** Egy sorban összefoglalva, ami ki van töltve (listához, súgószöveghez). Üres, ha semmi sincs. */
export function infoSummary(info: MeasureInfo): string {
  const parts: string[] = [];
  if (info.reaction) parts.push(info.reaction);
  if (info.sample || info.titrant) {
    const t = info.titrant ? (info.titrantConc ? `${info.titrant} (${info.titrantConc})` : info.titrant) : '';
    parts.push([info.sample, t].filter(Boolean).join(' ← '));
  }
  if (info.sensor) parts.push(info.sensor);
  return parts.join(' · ');
}

/** Méréstípusok leírása a választókártyákhoz. */
export const METHOD_INFO: Record<Mode, { title: string; what: string; how: string }> = {
  cond: {
    title: 'Konduktometria',
    what: 'Az oldat vezetőképességét méred vezetőképességi cellával (mS, µS).',
    how: 'A görbe két egyenes szakaszból áll, az ekvivalenciapont a két egyenes metszéspontja. Hígítási és hőmérséklet-korrekció is kérhető.',
  },
  pot: {
    title: 'Potenciometria',
    what: 'pH-t vagy elektródpotenciált (mV) méred, pl. üvegelektróddal.',
    how: 'Az ekvivalenciapont az 1. derivált maximuma vagy a 2. derivált nullpontja. pH-mérésnél Gran-módszerrel is kiértékelhető.',
  },
};

/** Javasolt mért mennyiségek (gyorsválasztó gombok): felirat, név, egység. */
export const QUANTITIES: Record<Mode, { label: string; unit: string; hint: string }[]> = {
  cond: [
    { label: 'mS', unit: 'mS', hint: 'millisiemens: a mérőcella kijelzett vezetése' },
    { label: 'µS', unit: 'µS', hint: 'mikrosiemens: híg oldatoknál, kis értékeknél' },
    { label: 'mS/cm', unit: 'mS/cm', hint: 'fajlagos vezetés (a cellaállandóval átszámolva)' },
    { label: 'µS/cm', unit: 'µS/cm', hint: 'fajlagos vezetés, híg oldatoknál' },
  ],
  pot: [
    { label: 'pH', unit: 'pH', hint: 'pH-mérő kijelzése; a Gran-módszer csak ennél érhető el' },
    { label: 'mV', unit: 'mV', hint: 'elektródpotenciál millivoltban' },
  ],
};

export const SENSORS: Record<Mode, string[]> = {
  cond: ['Vezetőképességi cella', 'Kézi konduktométer', 'Platinázott Pt-elektródos cella', 'Laborkonduktométer'],
  pot: ['Kombinált üvegelektród', 'pH-mérő', 'Üvegelektród + Ag/AgCl referencia', 'Pt-elektród (redoxi)', 'Ionszelektív elektród'],
};
export const REACTIONS = ['Sav–bázis', 'Csapadékos', 'Redoxi', 'Komplexometriás'];
export const SAMPLES = ['HCl', 'CH₃COOH', 'H₂SO₄', 'NaOH', 'NH₃', 'AgNO₃', 'NaCl'];
export const TITRANTS = ['NaOH', 'HCl', 'KOH', 'AgNO₃', 'KMnO₄', 'EDTA'];
export const CONCENTRATIONS = ['0,1 mol/dm³', '0,05 mol/dm³', '0,01 mol/dm³', '1 mol/dm³'];
