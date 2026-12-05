// A nevek és mértékegységek javaslatlistái (<datalist>) és a típusváltáskor adódó alapértékek.
// A mezők szabad szövegesek, a lista csak segít.

import type { Mode } from '../core/types.ts';
import { CONCENTRATIONS, REACTIONS, SAMPLES, SENSORS, TITRANTS, UNITS, X_NAMES, X_UNITS, Y_NAMES, defaultYName } from '../core/types.ts';
import { $, esc } from './dom.ts';

const options = (items: string[]) => items.map((x) => `<option value="${esc(x)}"></option>`).join('');

let ySuggestionsFor: Mode | null = null;

/** A fogyás javaslatai egyszer töltődnek, a jelé a mérés típusától függ. */
export function initSuggestions(): void {
  $('#dl-xname').innerHTML = options(X_NAMES);
  $('#dl-xunit').innerHTML = options(X_UNITS);
  $('#dl-reaction').innerHTML = options(REACTIONS);
  $('#dl-sample').innerHTML = options(SAMPLES);
  $('#dl-titrant').innerHTML = options(TITRANTS);
  $('#dl-conc').innerHTML = options(CONCENTRATIONS);
  setYSuggestions('cond');
}

/** A jel javaslatai. Csak típusváltáskor írja újra a listát, hogy ne záródjon be egy nyitott legördülő. */
export function setYSuggestions(mode: Mode): void {
  if (ySuggestionsFor === mode) return;
  ySuggestionsFor = mode;
  $('#dl-yname').innerHTML = options(Y_NAMES[mode]);
  $('#dl-yunit').innerHTML = options(UNITS[mode]);
  $('#dl-sensor').innerHTML = options(SENSORS[mode]);
}

/**
 * Típusváltáskor a jel nevét és mértékegységét csak akkor cseréljük, ha még az előző típus
 * alapértéke áll bennük. Amit a felhasználó átírt, ahhoz nem nyúlunk.
 */
export function unitsAfterModeChange(from: Mode, to: Mode, yName: string, unit: string): { yName: string; unit: string } {
  const nameIsDefault = Y_NAMES[from].includes(yName) || yName === defaultYName(from, unit);
  const unitIsDefault = UNITS[from].includes(unit);
  const nextUnit = unitIsDefault && !UNITS[to].includes(unit) ? UNITS[to][0] : unit;
  const nextName = nameIsDefault && !Y_NAMES[to].includes(yName) ? defaultYName(to, nextUnit) : yName;
  return { yName: nextName, unit: nextUnit };
}
