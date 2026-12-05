// Egyszerű .xlsx olvasó. Csak az első lépéshez kell: a cellák értéke (szám vagy szöveg) munkalaponként.
// DOM nélkül működik (Node-ban is tesztelhető), az XML-t kis reguláris kifejezésekkel olvassa,
// a kicsomagolást az fflate (kb. 8 KB) végzi. Képleteknél a gyorsítótárazott értéket olvassa.

import { strFromU8, unzipSync } from 'fflate';

export type Cell = string | number | null;

export interface Sheet {
  name: string;
  rows: Cell[][]; // a sor hossza változhat; a hiányzó cella null
}

const MAX_ROWS = 50000;
const MAX_COLS = 100;
const MAX_INFLATED = 150 * 1024 * 1024;

export class XlsxError extends Error {}

/** A fájl .xlsx / .xlsm (zip) csomag-e. */
export function looksLikeXlsx(bytes: Uint8Array): boolean {
  return bytes.length > 4 && bytes[0] === 0x50 && bytes[1] === 0x4b && bytes[2] === 0x03 && bytes[3] === 0x04;
}

/** A régi bináris .xls (OLE) fejléce. */
export function looksLikeLegacyXls(bytes: Uint8Array): boolean {
  return bytes.length > 8 && bytes[0] === 0xd0 && bytes[1] === 0xcf && bytes[2] === 0x11 && bytes[3] === 0xe0;
}

function decodeEntities(s: string): string {
  return s.replace(/&(#x[0-9a-fA-F]+|#\d+|lt|gt|amp|quot|apos);/g, (_, e: string) => {
    switch (e) {
      case 'lt':
        return '<';
      case 'gt':
        return '>';
      case 'amp':
        return '&';
      case 'quot':
        return '"';
      case 'apos':
        return "'";
      default: {
        const code = e[1] === 'x' ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10);
        return Number.isFinite(code) && code > 0 && code <= 0x10ffff ? String.fromCodePoint(code) : '';
      }
    }
  });
}

function attrs(s: string): Record<string, string> {
  const out: Record<string, string> = {};
  for (const m of s.matchAll(/([\w:.-]+)\s*=\s*(?:"([^"]*)"|'([^']*)')/g)) out[m[1]] = decodeEntities(m[2] ?? m[3] ?? '');
  return out;
}

/** Egy <si> vagy <is> elem szövege: az összes <t>, a fonetikus (rPh) részek nélkül. */
function textOf(xml: string): string {
  const clean = xml.replace(/<rPh\b[\s\S]*?<\/rPh>/g, '');
  let out = '';
  for (const m of clean.matchAll(/<t\b[^>]*?(?:\/>|>([\s\S]*?)<\/t>)/g)) out += m[1] ?? '';
  return decodeEntities(out);
}

function sharedStrings(xml: string | undefined): string[] {
  if (!xml) return [];
  const out: string[] = [];
  for (const m of xml.matchAll(/<si\b[^>]*?(?:\/>|>([\s\S]*?)<\/si>)/g)) out.push(textOf(m[1] ?? ''));
  return out;
}

/** „AB12” → oszlop 27 (0-tól), sor 11 (0-tól). */
function cellRef(ref: string): { col: number; row: number } | null {
  const m = /^([A-Za-z]+)(\d+)$/.exec(ref);
  if (!m) return null;
  let col = 0;
  for (const ch of m[1].toUpperCase()) col = col * 26 + (ch.charCodeAt(0) - 64);
  return { col: col - 1, row: Number(m[2]) - 1 };
}

function readSheet(xml: string, strings: string[]): Cell[][] {
  const rows = new Map<number, Cell[]>();
  let lastRow = -1;
  let nextCol = 0;
  for (const m of xml.matchAll(/<c\b([^>]*?)(?:\/>|>([\s\S]*?)<\/c>)/g)) {
    const a = attrs(m[1]);
    const pos = a.r ? cellRef(a.r) : null;
    const row = pos ? pos.row : Math.max(lastRow, 0);
    const col = pos ? pos.col : nextCol;
    lastRow = row;
    nextCol = col + 1;
    if (row < 0 || row >= MAX_ROWS || col < 0 || col >= MAX_COLS) continue;
    const body = m[2] ?? '';
    const v = /<v\b[^>]*>([\s\S]*?)<\/v>/.exec(body)?.[1];
    let value: Cell = null;
    switch (a.t) {
      case 's': {
        const s = v === undefined ? undefined : strings[Number(v)];
        value = s === undefined || s === '' ? null : s;
        break;
      }
      case 'inlineStr': {
        const s = textOf(/<is\b[^>]*>([\s\S]*?)<\/is>/.exec(body)?.[1] ?? '');
        value = s === '' ? null : s;
        break;
      }
      case 'str': {
        const s = v === undefined ? '' : decodeEntities(v);
        value = s === '' ? null : s;
        break;
      }
      case 'b':
      case 'e':
        value = null; // logikai érték és hibaérték nem mérési adat
        break;
      default: {
        // szám (t hiányzik vagy "n"); a dátum is számként jön, azt sem alakítjuk át
        if (v !== undefined && v.trim() !== '') {
          const n = Number(v);
          value = Number.isFinite(n) ? n : null;
        }
      }
    }
    if (value === null) continue;
    let r = rows.get(row);
    if (!r) rows.set(row, (r = []));
    while (r.length < col) r.push(null);
    r[col] = value;
  }
  if (rows.size === 0) return [];
  const last = Math.max(...rows.keys());
  const out: Cell[][] = [];
  for (let i = 0; i <= last; i++) out.push(rows.get(i) ?? []);
  return out;
}

/** Az összes látható munkalap, a munkafüzet sorrendjében. */
export function readXlsx(bytes: Uint8Array): Sheet[] {
  if (looksLikeLegacyXls(bytes)) {
    throw new XlsxError('Ez a régi, bináris .xls formátum. Mentsd el Excelben „Excel-munkafüzet (.xlsx)” néven, és úgy nyisd meg.');
  }
  if (!looksLikeXlsx(bytes)) throw new XlsxError('Ez nem érvényes .xlsx fájl.');

  let files: Record<string, Uint8Array>;
  try {
    let budget = MAX_INFLATED;
    files = unzipSync(bytes, {
      filter: (f) => {
        if (!/^xl\/(workbook\.xml|_rels\/workbook\.xml\.rels|sharedStrings\.xml|worksheets\/[^/]+\.xml)$/.test(f.name)) return false;
        budget -= f.originalSize;
        return budget >= 0;
      },
    });
  } catch {
    throw new XlsxError('Az .xlsx fájl sérült, vagy jelszóval védett.');
  }
  const text = (name: string): string | undefined => (files[name] ? strFromU8(files[name]) : undefined);

  const workbook = text('xl/workbook.xml');
  if (!workbook) throw new XlsxError('Az .xlsx fájl sérült, vagy jelszóval védett.');
  const rels = new Map<string, string>();
  for (const m of (text('xl/_rels/workbook.xml.rels') ?? '').matchAll(/<Relationship\b([^>]*?)\/?>/g)) {
    const a = attrs(m[1]);
    if (a.Id && a.Target) rels.set(a.Id, a.Target.startsWith('/') ? a.Target.slice(1) : 'xl/' + a.Target);
  }

  const strings = sharedStrings(text('xl/sharedStrings.xml'));
  const sheets: Sheet[] = [];
  let idx = 0;
  for (const m of workbook.matchAll(/<sheet\b([^>]*?)\/?>/g)) {
    idx++;
    const a = attrs(m[1]);
    if (a.state === 'hidden' || a.state === 'veryHidden') continue;
    const path = rels.get(a['r:id'] ?? '') ?? `xl/worksheets/sheet${idx}.xml`;
    const xml = text(path);
    if (xml === undefined) continue; // pl. diagramlap
    sheets.push({ name: a.name || `Munkalap ${idx}`, rows: readSheet(xml, strings) });
  }
  return sheets;
}
