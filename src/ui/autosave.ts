// Automatikus mentés összeomlás, áramszünet vagy bezárás utáni folytatáshoz.
// Tauri alatt egy fájl az alkalmazás adatmappájában (a Rust oldal atomikusan írja: ideiglenes fájl, fsync, átnevezés,
// így áramszünetnél sem marad félig írt fájl). Sima böngészőben (npm run dev) a localStorage a tartalék.

const inTauri = typeof window !== 'undefined' && '__TAURI_INTERNALS__' in window;
const KEY = 'titragraf-session';
const DELAY_MS = 800;

async function call<T>(cmd: string, args?: Record<string, unknown>): Promise<T> {
  const { invoke } = await import('@tauri-apps/api/core');
  return invoke<T>(cmd, args);
}

export async function loadAutosave(): Promise<string | null> {
  if (inTauri) return call<string | null>('autosave_read');
  try {
    return localStorage.getItem(KEY);
  } catch {
    return null;
  }
}

async function writeAutosave(text: string): Promise<void> {
  if (inTauri) return call<void>('autosave_write', { data: text });
  localStorage.setItem(KEY, text);
}

async function clearAutosave(): Promise<void> {
  if (inTauri) return call<void>('autosave_clear');
  localStorage.removeItem(KEY);
}

let snapshot: (() => string | null) | null = null;
let onError: ((msg: string) => void) | null = null;
let timer = 0;
let queue: Promise<void> = Promise.resolve();
let failedBefore = false;

/**
 * `snap` a mentendő állapot szövege, vagy null, ha nincs mit őrizni (ilyenkor a régi mentés törlődik).
 * A hibát csak az első alkalommal jelezzük, hogy ne árasszuk el a felhasználót.
 */
export function initAutosave(snap: () => string | null, error: (msg: string) => void): void {
  snapshot = snap;
  onError = error;
  // Bezáráskor vagy háttérbe kerüléskor ne várjunk az időzítőre.
  window.addEventListener('pagehide', flushAutosave);
  window.addEventListener('beforeunload', flushAutosave);
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'hidden') flushAutosave();
  });
}

function run(): void {
  timer = 0;
  if (!snapshot) return;
  const text = snapshot();
  // A mentések sorban futnak, hogy egy lassabb régi írás ne írhassa felül az újabbat.
  queue = queue
    .then(() => (text === null ? clearAutosave() : writeAutosave(text)))
    .then(() => {
      failedBefore = false;
    })
    .catch((e) => {
      if (!failedBefore) onError?.(`Az automatikus mentés nem sikerült: ${e instanceof Error ? e.message : String(e)}`);
      failedBefore = true;
    });
}

/** Módosítás után hívjuk. Nem húzza újra az időzítőt, így folyamatos gépelésnél is legfeljebb DELAY_MS-nyi munka veszhet el. */
export function scheduleAutosave(): void {
  if (!snapshot || timer) return;
  timer = window.setTimeout(run, DELAY_MS);
}

export function flushAutosave(): void {
  if (!snapshot || !timer) return;
  window.clearTimeout(timer);
  run();
}
