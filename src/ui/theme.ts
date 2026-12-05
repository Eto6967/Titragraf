// Kiválasztható témák. Régi, gyenge vagy kopott kijelzőn nem lehet előre tudni, melyik látszik jól,
// ezért több van: a választás megmarad újraindításkor.

export interface ThemeInfo {
  id: string;
  label: string;
  dark: boolean; // sötét hátterű-e (a böngészőnek, az űrlapelemek színéhez)
}

export const THEMES: ThemeInfo[] = [
  { id: 'light', label: 'Világos', dark: false },
  { id: 'dark', label: 'Sötét', dark: true },
  { id: 'contrast', label: 'Nagy kontraszt: fekete fehéren', dark: false },
  { id: 'contrast-dark', label: 'Nagy kontraszt: sárga feketén', dark: true },
  { id: 'sepia', label: 'Szépia (kíméletes, meleg)', dark: false },
];

export const AUTO = 'auto';
export const THEME_KEY = 'titragraf-theme';

/** A mentett érték alapján a használt téma azonosítója. Ismeretlen vagy hiányzó érték: a rendszer beállítása. */
export function resolveTheme(saved: string | null | undefined, prefersDark: boolean): string {
  if (saved && THEMES.some((t) => t.id === saved)) return saved; // a régi „light”/„dark” mentések is jók
  return prefersDark ? 'dark' : 'light';
}

/** Mit mutasson a választó: a mentett témát, vagy az „automatikus”-t, ha nincs (érvényes) mentés. */
export function selectedChoice(saved: string | null | undefined): string {
  return saved && THEMES.some((t) => t.id === saved) ? saved : AUTO;
}
