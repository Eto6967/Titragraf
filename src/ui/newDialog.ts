// „Új mérés” párbeszéd: a mérés típusa (kártyákról), a mérőeszköz és a mért mennyiség, a titrálás részletei,
// a tengelyek nevei és mértékegységei. Az adatokat a táblázatban kell bevinni.

import type { MeasureInfo, Mode } from '../core/types.ts';
import { DEFAULT_X_NAME, DEFAULT_X_UNIT, METHOD_INFO, QUANTITIES, SENSORS, UNITS, cleanInfo, cleanName, cleanUnit, defaultYName } from '../core/types.ts';
import { $, readNumber } from './dom.ts';
import { MAX_SCALE } from '../core/edit.ts';
import { setYSuggestions, unitsAfterModeChange } from './axes.ts';

export interface NewChoice {
  name: string;
  mode: Mode;
  xName: string;
  xUnit: string;
  yName: string;
  unit: string;
  count: number; // hány adatod van (0 = nem töltünk elő): a fogyás 0-tól count·lépésig előre kitöltődik
  step: number; // a fogyás lépésköze
  v0: number; // a minta térfogata a fogyás egységében (0 = nincs megadva)
  info: MeasureInfo;
}

let wired = false;
let resolver: ((c: NewChoice | null) => void) | null = null;
let lastMode: Mode = 'cond';

const dlg = () => $<HTMLDialogElement>('#new-dlg');
const input = (id: string) => $<HTMLInputElement>(id);
const radios = () => Array.from(dlg().querySelectorAll<HTMLInputElement>('input[name="new-mode"]'));
const getMode = (): Mode => (radios().find((r) => r.checked)?.value === 'pot' ? 'pot' : 'cond');
const setMode = (m: Mode): void => radios().forEach((r) => (r.checked = r.value === m));

/** A kártyák szövege a közös leírásból jön, hogy egy helyen legyen szerkeszthető. */
function fillCards(): void {
  for (const mode of ['cond', 'pot'] as const) {
    $(`[data-method="${mode}-what"]`, dlg()).textContent = METHOD_INFO[mode].what;
    $(`[data-method="${mode}-how"]`, dlg()).textContent = METHOD_INFO[mode].how;
  }
}

/** A mért mennyiség gyorsválasztó gombjai; az éppen beírt mértékegységű ki van emelve. */
function renderQuantities(): void {
  const mode = getMode();
  const unit = cleanUnit(input('#new-yunit').value);
  const box = $('#new-quantity');
  box.innerHTML = '';
  let hint = '';
  for (const q of QUANTITIES[mode]) {
    const b = document.createElement('button');
    b.type = 'button';
    b.className = 'chip';
    b.textContent = q.label;
    const on = unit === q.unit;
    b.setAttribute('aria-pressed', String(on));
    if (on) hint = q.hint;
    b.addEventListener('click', () => {
      const wasDefault = input('#new-yname').value.trim() === defaultYName(mode, cleanUnit(input('#new-yunit').value)) || input('#new-yname').value.trim() === '';
      input('#new-yunit').value = q.unit;
      if (wasDefault) input('#new-yname').value = defaultYName(mode, q.unit);
      renderQuantities();
    });
    box.appendChild(b);
  }
  $('#new-quantity-hint').textContent = hint || 'Egyéb mértékegységet a lenti „függőleges tengely” mezőbe írhatsz.';
}

function wire(): void {
  if (wired) return;
  wired = true;
  fillCards();
  radios().forEach((r) =>
    r.addEventListener('change', () => {
      const to = getMode();
      if (to === lastMode) return;
      const next = unitsAfterModeChange(lastMode, to, input('#new-yname').value.trim(), input('#new-yunit').value.trim());
      input('#new-yname').value = next.yName;
      input('#new-yunit').value = next.unit;
      // a másik típus javasolt eszköze nem marad bent, de amit a felhasználó maga írt, ahhoz nem nyúlunk
      if (SENSORS[lastMode].includes(input('#new-sensor').value.trim())) input('#new-sensor').value = '';
      setYSuggestions(to);
      lastMode = to;
      renderQuantities();
    }),
  );
  input('#new-yunit').addEventListener('input', renderQuantities);
  input('#new-xunit').addEventListener('input', () => {
    $('[data-new-xunit]', dlg()).textContent = cleanUnit(input('#new-xunit').value) || 'egység';
  });
  $('#new-cancel').addEventListener('click', () => dlg().close('cancel'));
  $('#new-ok').addEventListener('click', () => dlg().close('ok'));
  // Enter a szövegmezőkben jóváhagyja a párbeszédet (a választókártyákon és gombokon nem)
  dlg().addEventListener('keydown', (e) => {
    const t = e.target as HTMLInputElement;
    if (e.key === 'Enter' && t.tagName === 'INPUT' && t.type === 'text') {
      e.preventDefault();
      dlg().close('ok');
    }
  });
  dlg().addEventListener('close', () => {
    const r = resolver;
    resolver = null;
    if (!r) return;
    if (dlg().returnValue !== 'ok') return r(null);
    const mode = getMode();
    const unit = cleanUnit(input('#new-yunit').value);
    const rawStep = readNumber(input('#new-step').value);
    const stepValue = rawStep !== null && rawStep > 0 ? rawStep : 1;
    const v0 = readNumber(input('#new-v0').value);
    r({
      name: input('#new-name').value.trim() || 'Új mérés',
      mode,
      xName: cleanName(input('#new-xname').value, DEFAULT_X_NAME),
      xUnit: cleanUnit(input('#new-xunit').value),
      yName: cleanName(input('#new-yname').value, defaultYName(mode, unit)),
      unit,
      count: Math.min(MAX_SCALE, Math.max(0, Math.floor(readNumber(input('#new-count').value) ?? 0))),
      step: stepValue,
      v0: v0 !== null && v0 > 0 ? v0 : 0,
      info: cleanInfo({
        reaction: input('#new-reaction').value,
        sensor: input('#new-sensor').value,
        sample: input('#new-sample').value,
        titrant: input('#new-titrant').value,
        titrantConc: input('#new-conc').value,
        note: input('#new-note').value,
      }),
    });
  });
}

/** Megnyitja a párbeszédet; null, ha a felhasználó mégsem hoz létre mérést. */
export function askNew(defaultName: string): Promise<NewChoice | null> {
  wire();
  return new Promise((resolve) => {
    resolver = resolve;
    lastMode = 'cond';
    setMode('cond');
    input('#new-name').value = defaultName;
    input('#new-xname').value = DEFAULT_X_NAME;
    input('#new-xunit').value = DEFAULT_X_UNIT;
    input('#new-yname').value = defaultYName('cond', UNITS.cond[0]);
    input('#new-yunit').value = UNITS.cond[0];
    for (const id of ['#new-sensor', '#new-reaction', '#new-sample', '#new-titrant', '#new-conc', '#new-v0', '#new-note', '#new-count']) input(id).value = '';
    input('#new-step').value = '1';
    $('[data-new-xunit]', dlg()).textContent = DEFAULT_X_UNIT;
    setYSuggestions('cond');
    renderQuantities();
    dlg().returnValue = '';
    dlg().showModal();
    input('#new-name').select();
  });
}
