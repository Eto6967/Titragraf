// Az egész felület nagyítása (gyengénlátóknak, kis kijelzőn vagy projektoron): 25–300 %.
// Az asztali programban a webnézet valódi nagyítását használja (olyan, mint a böngészők Ctrl + / Ctrl −),
// így a diagram és a táblázat is élesen, hibátlanul nagyodik. Böngészőben a CSS `zoom` tulajdonságot használja;
// ott a Ctrl + / Ctrl − és a Ctrl + görgő a böngésző saját nagyítása marad, a lenyíló lista ettől függetlenül működik.

import { $ } from './dom.ts';

const inTauri = typeof window !== 'undefined' && '__TAURI_INTERNALS__' in window;
const KEY = 'titragraf-zoom';

/** A választható nagyítások, százalékban. */
export const ZOOM_LEVELS = [25, 50, 75, 90, 100, 110, 125, 150, 175, 200, 250, 300];
export const ZOOM_DEFAULT = 100;

/** A legközelebbi választható szint (hibás vagy régi mentett érték ellen). */
export function nearestLevel(p: number): number {
  if (!Number.isFinite(p) || p <= 0) return ZOOM_DEFAULT; // hiányzó (0) vagy hibás érték: alaphelyzet
  return ZOOM_LEVELS.reduce((best, l) => (Math.abs(l - p) < Math.abs(best - p) ? l : best), ZOOM_DEFAULT);
}

/** Egy lépés fel vagy le a szintek listáján; a végén megáll. */
export function stepLevel(current: number, dir: 1 | -1): number {
  const i = ZOOM_LEVELS.indexOf(nearestLevel(current));
  return ZOOM_LEVELS[Math.min(ZOOM_LEVELS.length - 1, Math.max(0, i + dir))];
}

/** Az elrendezés töréspontjai (tényleges szélesség, CSS képpontban). A stíluslapban `:root.wN` osztályok jelzik őket. */
export const WIDTH_STEPS = [640, 900, 959, 1100];

export function widthClasses(effectiveWidth: number): string[] {
  return WIDTH_STEPS.filter((n) => effectiveWidth <= n).map((n) => `w${n}`);
}

let level = ZOOM_DEFAULT;

/**
 * A szélesség szerinti osztályok és a --vh mérték beállítása. Az asztali programban a webnézet nagyítása a
 * CSS-képpontokat is átszámolja, böngészőben a CSS `zoom` miatt magunk osztunk: így a „szűk nézet” nagyításnál is bekapcsol.
 */
export function syncLayout(): void {
  const f = inTauri ? 1 : level / 100;
  const root = document.documentElement;
  const w = window.innerWidth / f;
  for (const n of WIDTH_STEPS) root.classList.toggle(`w${n}`, w <= n);
  root.style.setProperty('--vh', `${window.innerHeight / f / 100}px`);
}

async function apply(p: number): Promise<void> {
  if (!inTauri) {
    document.documentElement.style.zoom = p === ZOOM_DEFAULT ? '' : String(p / 100);
    syncLayout();
    window.dispatchEvent(new Event('resize')); // a diagram igazodjon
    return;
  }
  const { getCurrentWebview } = await import('@tauri-apps/api/webview');
  await getCurrentWebview().setZoom(p / 100);
  syncLayout();
}

function show(): void {
  $<HTMLSelectElement>('#zoom-level').value = String(level);
  $<HTMLButtonElement>('#zoom-out').disabled = level <= ZOOM_LEVELS[0];
  $<HTMLButtonElement>('#zoom-in').disabled = level >= ZOOM_LEVELS[ZOOM_LEVELS.length - 1];
}

export function setZoom(p: number, notify: (msg: string) => void = () => {}): void {
  const next = nearestLevel(p);
  const prev = level;
  level = next;
  show();
  try {
    localStorage.setItem(KEY, String(next));
  } catch {
    /* nem kritikus: legfeljebb újraindításkor 100 %-on indul */
  }
  apply(next).catch(() => {
    level = prev; // nem sikerült: a kijelzett érték ne hazudjon
    show();
    notify('A nagyítás nem sikerült.');
  });
}

export function initZoom(notify: (msg: string) => void): void {
  syncLayout();
  window.addEventListener('resize', syncLayout);
  $('#zoom-box').hidden = false;
  $('#zoom-level').innerHTML = ZOOM_LEVELS.map((l) => `<option value="${l}">${l}%</option>`).join('');
  let saved = ZOOM_DEFAULT;
  try {
    const raw = localStorage.getItem(KEY);
    if (raw !== null) saved = nearestLevel(Number(raw));
  } catch {
    /* marad a 100 % */
  }
  level = ZOOM_DEFAULT;
  show();
  if (saved !== ZOOM_DEFAULT) setZoom(saved, notify);

  $('#zoom-in').addEventListener('click', () => setZoom(stepLevel(level, 1), notify));
  $('#zoom-out').addEventListener('click', () => setZoom(stepLevel(level, -1), notify));
  $('#zoom-level').addEventListener('change', (e) => setZoom(Number((e.target as HTMLSelectElement).value), notify));

  if (!inTauri) return; // böngészőben a böngésző saját billentyűs és görgős nagyítása marad

  window.addEventListener('keydown', (e) => {
    if (!(e.ctrlKey || e.metaKey) || e.altKey) return;
    if (e.key === '+' || e.key === '=') setZoom(stepLevel(level, 1), notify);
    else if (e.key === '-' || e.key === '_') setZoom(stepLevel(level, -1), notify);
    else if (e.key === '0') setZoom(ZOOM_DEFAULT, notify);
    else return;
    e.preventDefault();
  });

  // Ctrl + görgő; az érintőpad apró görgetéseit összegyűjtjük, hogy ne ugráljon
  let acc = 0;
  window.addEventListener(
    'wheel',
    (e) => {
      if (!(e.ctrlKey || e.metaKey)) return;
      e.preventDefault();
      acc += e.deltaY;
      if (Math.abs(acc) < 50) return;
      setZoom(stepLevel(level, acc < 0 ? 1 : -1), notify);
      acc = 0;
    },
    { passive: false },
  );
}
