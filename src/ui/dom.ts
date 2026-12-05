// Kis DOM- és formázó segédfüggvények.

export function $<T extends HTMLElement = HTMLElement>(sel: string, root: ParentNode = document): T {
  const el = root.querySelector<T>(sel);
  if (!el) throw new Error(`Hiányzó elem: ${sel}`);
  return el;
}

export function esc(s: string): string {
  return s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c] as string);
}

/** Fix tizedesjegyű, magyar formátumú szám (tizedesvessző). */
export function fmt(n: number | null | undefined, digits = 3): string {
  if (n === null || n === undefined || !Number.isFinite(n)) return '–';
  return n.toLocaleString('hu-HU', { minimumFractionDigits: digits, maximumFractionDigits: digits });
}

/** Rövid, értékes jegyekre kerekített szám tengelyfeliratokhoz. */
export function short(n: number): string {
  return String(+n.toPrecision(6)).replace('.', ',');
}

/** Beviteli mezőből szám; elfogad tizedesvesszőt is. */
export function readNumber(s: string): number | null {
  const t = s.trim().replace(/\s/g, '').replace(',', '.');
  if (t === '') return null;
  const n = Number(t);
  return Number.isFinite(n) ? n : null;
}

let toastTimer = 0;
export function toast(msg: string): void {
  const el = $('#toast');
  el.textContent = msg;
  el.hidden = false;
  window.clearTimeout(toastTimer);
  toastTimer = window.setTimeout(() => (el.hidden = true), 4500);
}
