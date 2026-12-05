// Munkamenet-helyreállítás: a program a háttérben folyamatosan elmenti, hol tart a felhasználó
// (mérések, kijelölt mérés, fül, nézetbeállítások), és induláskor ugyanoda tér vissza.
// Ez a rész csak a sorosítás; a tényleges fájlírás az ui/autosave.ts-ben van.

import type { Measurement, Tab } from './types.ts';
import { parseProject, serializeProject } from './project.ts';

export interface Session {
  ms: Measurement[];
  selectedId: string | null;
  tab: Tab;
  showPoints: boolean;
  colorIdx: number;
  dirty: boolean; // volt-e nem mentett módosítás (a projektfájlhoz képest)
}

const TABS: Tab[] = ['curve', 'd1', 'd2', 'gran', 'data'];

/** A mérések a projektfájl formátumában kerülnek bele, így ugyanaz a tisztítás és ellenőrzés védi, mint a megnyitott projektet. */
export function serializeSession(s: Session): string {
  return JSON.stringify({
    app: 'titragraf-session',
    version: 1,
    project: serializeProject(s.ms),
    selectedId: s.selectedId,
    tab: s.tab,
    showPoints: s.showPoints,
    colorIdx: s.colorIdx,
    dirty: s.dirty,
  });
}

/** Hibás, régi vagy üres mentésből null (ilyenkor tiszta lappal indul a program, nem omlik össze). */
export function parseSession(text: string): Session | null {
  try {
    const d = JSON.parse(text);
    if (!d || d.app !== 'titragraf-session' || typeof d.project !== 'string') return null;
    const ms = parseProject(d.project);
    if (ms.length === 0) return null;
    return {
      ms,
      selectedId: ms.some((m) => m.id === d.selectedId) ? d.selectedId : ms[0].id,
      tab: TABS.includes(d.tab) ? d.tab : 'curve',
      showPoints: d.showPoints === true,
      colorIdx: Number.isInteger(d.colorIdx) && d.colorIdx >= 0 ? d.colorIdx : ms.length,
      dirty: d.dirty !== false, // ha nem tudjuk, inkább mentetlennek vesszük
    };
  } catch {
    return null;
  }
}
