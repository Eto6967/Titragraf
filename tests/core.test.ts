import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { decodeText, guessKind, parseTable } from '../src/core/parse.ts';
import { RangeFit, derivative, peakX, smooth, sortClean, zeroCrossing } from '../src/core/numeric.ts';
import { analyze } from '../src/core/analysis.ts';
import { measurementCsv, newMeasurement, parseProject, serializeProject, toCsv } from '../src/core/project.ts';
import { applyScale, clearPoints, parseClipboard, pasteCells, prefilledPoints, removeRow, scaleValues, setCell, tidyRows } from '../src/core/edit.ts';
import { cleanUnit, derivLabel, isPh, withUnit } from '../src/core/types.ts';
import type { Measurement } from '../src/core/types.ts';

function loadExample(file: string, mode: 'cond' | 'pot', unit: string): Measurement {
  const t = parseTable(decodeText(new Uint8Array(readFileSync(`examples/${file}`))));
  assert.ok(t, 'a példafájlnak értelmezhetőnek kell lennie');
  const nums = t.numeric.map((n, i) => (n ? i : -1)).filter((i) => i >= 0);
  const pts = t.rows.map((r) => ({ v: r[nums[0]], y: r[nums[1]] }));
  return newMeasurement(file, mode, unit, pts, 0);
}

test('parseTable: pontosvesszős, tizedesvesszős, Windows-1250 fájl', () => {
  const t = parseTable(decodeText(new Uint8Array(readFileSync('examples/konduktometria_HCl_NaOH.csv'))));
  assert.ok(t);
  assert.equal(t.delimiter, ';');
  assert.equal(t.headers[1], 'Vezetőképesség (mS/cm)'); // ékezetek épen maradnak
  assert.equal(t.rows.length, 41);
  assert.deepEqual(t.numeric, [true, true]);
});

test('parseTable: elválasztók és tizedesjelek', () => {
  const dot = parseTable('V,E\n0,100.5\n1,98.2\n2,90.1\n');
  assert.equal(dot?.delimiter, ',');
  assert.deepEqual(dot?.rows[0], [0, 100.5]);
  const tab = parseTable('0,0\t12,5\n1,0\t13,5\n');
  assert.equal(tab?.delimiter, '\t');
  assert.deepEqual(tab?.rows[1], [1, 13.5]);
  const space = parseTable('0,5 12,5\n1,5 13,5\n2,5 14,5\n');
  assert.equal(space?.delimiter, ' ');
  assert.deepEqual(space?.rows[2], [2.5, 14.5]);
  assert.equal(parseTable('csak szöveg\nsemmi szám\n'), null);
});

test('decodeText: UTF-8 BOM és UTF-16', () => {
  const utf8 = new Uint8Array([0xef, 0xbb, 0xbf, 0x61]);
  assert.equal(decodeText(utf8), 'a');
  const utf16 = new Uint8Array([0xff, 0xfe, 0x61, 0x00, 0x62, 0x00]);
  assert.equal(decodeText(utf16), 'ab');
});

test('guessKind', () => {
  assert.deepEqual(guessKind('pH'), { mode: 'pot', unit: 'pH' });
  assert.deepEqual(guessKind('E (mV)'), { mode: 'pot', unit: 'mV' });
  assert.deepEqual(guessKind('κ (mS/cm)'), { mode: 'cond', unit: 'mS/cm' });
  assert.deepEqual(guessKind('Vezetés [µS/cm]'), { mode: 'cond', unit: 'µS/cm' });
  assert.equal(guessKind('V (mL)'), null);
});

test('RangeFit: pontos egyenes és nagy eltolás mellett is stabil', () => {
  const xs = [0, 1, 2, 3, 4];
  const ys = xs.map((x) => 1e6 + 2.5 * x); // nagy offset
  const f = new RangeFit(xs, ys).fit(0, 4);
  assert.ok(f);
  assert.ok(Math.abs(f.slope - 2.5) < 1e-6);
  assert.ok(Math.abs(f.intercept - 1e6) < 1e-4);
  assert.ok(f.r2 > 0.999999);
  assert.equal(new RangeFit([1, 1, 1], [1, 2, 3]).fit(0, 2), null); // minden x azonos
  assert.equal(new RangeFit(xs, ys).fit(2, 2), null);
});

test('sortClean: rendez, átlagol, szűr', () => {
  const r = sortClean([
    { v: 2, y: 4 },
    { v: 1, y: 1 },
    { v: 1, y: 3 },
    { v: NaN, y: 1 },
  ]);
  assert.deepEqual(r, [
    { v: 1, y: 2 },
    { v: 2, y: 4 },
  ]);
});

test('smooth: lineáris adatot nem változtat, szélek érintetlenek', () => {
  const ys = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10];
  const s = smooth(ys, 5);
  s.forEach((v, i) => assert.ok(Math.abs(v - ys[i]) < 1e-12));
});

test('derivative + peakX + zeroCrossing: x² deriváltjának csúcsa', () => {
  // y = -(x-5)^2 → d1 nullátmenet x=5-nél; |d1| maximuma a szélen van, ezért sigmoidot használunk
  const xs = Array.from({ length: 41 }, (_, i) => i * 0.25);
  const ys = xs.map((x) => 1 / (1 + Math.exp(-(x - 5.1) * 3)));
  const d1 = derivative(xs, ys);
  const d2 = derivative(d1.x, d1.d);
  const p = peakX(d1.x, d1.d);
  assert.ok(p !== null && Math.abs(p - 5.1) < 0.02, `peak=${p}`);
  const z = zeroCrossing(d2.x, d2.d, p!);
  assert.ok(z !== null && Math.abs(z - 5.1) < 0.02, `zero=${z}`);
});

test('konduktometria (HCl + NaOH): a metszéspont 10,00 mL körül van', () => {
  const m = loadExample('konduktometria_HCl_NaOH.csv', 'cond', 'mS/cm');
  m.settings.v0 = 50;
  m.settings.dilution = true;
  const a = analyze(m);
  assert.ok(a.cond?.cross, 'kell metszéspont');
  assert.ok(a.cond.auto);
  assert.ok(Math.abs(a.cond.cross.v - 10) < 0.1, `Ve=${a.cond.cross.v}`);
  assert.ok(a.cond.l1!.slope < 0 && a.cond.l2!.slope > 0, 'V alakú görbe');
  // kézi szakaszokkal ugyanaz
  m.settings.seg1 = { from: 0, to: 9 };
  m.settings.seg2 = { from: 11, to: 20 };
  const b = analyze(m);
  assert.ok(!b.cond!.auto);
  assert.ok(Math.abs(b.cond!.cross!.v - 10) < 0.1, `kézi Ve=${b.cond!.cross!.v}`);
});

test('konduktometria: hőmérséklet-korrekció', () => {
  const m = newMeasurement('t', 'cond', 'mS/cm', [{ v: 0, y: 1.2 }, { v: 1, y: 1.2 }, { v: 2, y: 1.2 }], 0);
  m.settings.tempOn = true;
  m.settings.temp = 30; // 1 + 0,02·5 = 1,1
  const a = analyze(m);
  assert.ok(Math.abs(a.pts[0].y - 1.2 / 1.1) < 1e-12);
});

test('potenciometria (pH): 1. és 2. derivált is 10,00 mL körül', () => {
  const m = loadExample('potenciometria_HCl_NaOH_pH.csv', 'pot', 'pH');
  const a = analyze(m);
  assert.ok(a.pot?.vFirst != null && Math.abs(a.pot.vFirst - 10) < 0.15, `1. derivált: ${a.pot?.vFirst}`);
  assert.ok(a.pot?.vSecond != null && Math.abs(a.pot.vSecond - 10) < 0.15, `2. derivált: ${a.pot?.vSecond}`);
  assert.notEqual(a.pot.vFirst, a.pot.vSecond, 'a két módszer nem lehet azonos számolás');
  assert.ok(a.pot!.yAt! > 5 && a.pot!.yAt! < 9, `pH az ekvivalenciapontban: ${a.pot!.yAt}`);
});

test('Gran: kiindulási térfogat nélkül nem számol, vele 10,00 mL-t ad', () => {
  const m = loadExample('potenciometria_HCl_NaOH_pH.csv', 'pot', 'pH');
  assert.ok(analyze(m).gran!.needV0);
  m.settings.v0 = 50;
  const g = analyze(m).gran!;
  assert.ok(!g.needV0 && g.v !== null);
  assert.ok(Math.abs(g.v! - 10) < 0.1, `sav ág: ${g.v}`);
  m.settings.granBranch = 'base';
  const gb = analyze(m).gran!;
  assert.ok(gb.v !== null && Math.abs(gb.v - 10) < 0.15, `lúg ág: ${gb.v}`);
});

test('üres és minimális adatsor nem dob hibát', () => {
  for (const mode of ['cond', 'pot'] as const) {
    for (const n of [0, 1, 2, 3]) {
      const pts = Array.from({ length: n }, (_, i) => ({ v: i, y: i * i }));
      const a = analyze(newMeasurement('x', mode, mode === 'pot' ? 'pH' : 'mS/cm', pts, 0));
      assert.equal(a.pts.length, n);
    }
  }
});

test('projekt: mentés → betöltés körút, hibás fájl elutasítása', () => {
  const m = loadExample('konduktometria_HCl_NaOH.csv', 'cond', 'mS/cm');
  m.settings.seg1 = { from: 0, to: 9 };
  const back = parseProject(serializeProject([m]));
  assert.equal(back.length, 1);
  assert.deepEqual(back[0].points, m.points);
  assert.deepEqual(back[0].settings.seg1, { from: 0, to: 9 });
  assert.throws(() => parseProject('{"valami":1}'), /projektfájl/);
});

test('CSV export: tizedesvessző, idézőjel, BOM', () => {
  const csv = toCsv([['a;b', 1.5], ['"x"', null]]);
  assert.ok(csv.startsWith('\uFEFF'));
  assert.ok(csv.includes('"a;b";1,5'));
  assert.ok(csv.includes('"""x""";'));
  const m = loadExample('potenciometria_HCl_NaOH_pH.csv', 'pot', 'pH');
  const out = measurementCsv(m, analyze(m));
  assert.match(out, /1\. derivált maximuma\), cm³;(9,9\d+|10,0\d*)/);
});

// Zajmentes, a tesztben magában számolt görbe: a módszerek hibája itt csak a módszeré.
function cleanTitration(steps: number[]): Measurement {
  const V0 = 50, ca = 0.01, cb = 0.05, Kw = 1e-14;
  const pts = steps.map((v) => {
    const d = (ca * V0 - cb * v) / (V0 + v);
    const h = (d + Math.sqrt(d * d + 4 * Kw)) / 2;
    return { v, y: -Math.log10(h) };
  });
  const m = newMeasurement('tiszta', 'pot', 'pH', pts, 0);
  m.settings.v0 = V0;
  return m;
}

test('zajmentes erős sav–erős bázis titrálás: minden módszer ~10,00 mL-t ad', () => {
  const fine = Array.from({ length: 201 }, (_, i) => i * 0.1); // 0,1 mL lépés
  const a = analyze(cleanTitration(fine));
  assert.ok(Math.abs(a.pot!.vSecond! - 10) < 0.01, `2. derivált: ${a.pot!.vSecond}`);
  assert.ok(Math.abs(a.pot!.vFirst! - 10) < 0.06, `1. derivált: ${a.pot!.vFirst}`); // legfeljebb fél lépés
  assert.ok(Math.abs(a.gran!.v! - 10) < 0.01, `Gran (sav): ${a.gran!.v}`);
  const mb = cleanTitration(fine);
  mb.settings.granBranch = 'base';
  assert.ok(Math.abs(analyze(mb).gran!.v! - 10) < 0.01, `Gran (lúg): ${analyze(mb).gran!.v}`);
});

test('durva lépésköz (0,5 mL): a 2. derivált pontosabb, mint a diszkrét 1. derivált', () => {
  const coarse = Array.from({ length: 41 }, (_, i) => i * 0.5);
  const a = analyze(cleanTitration(coarse));
  const e1 = Math.abs(a.pot!.vFirst! - 10);
  const e2 = Math.abs(a.pot!.vSecond! - 10);
  assert.ok(e2 <= e1, `2. derivált hibája ${e2}, 1. deriváltté ${e1}`);
  assert.ok(e2 < 0.2, `2. derivált: ${a.pot!.vSecond}`);
});

// ——— Testreszabható nevek és mértékegységek ———

test('alapértelmezés: a fogyás neve „Fogyás”, egysége cm³; a jel neve a típustól függ', () => {
  const c = newMeasurement('a', 'cond', 'mS', [], 0);
  assert.equal(c.xName, 'Fogyás');
  assert.equal(c.xUnit, 'cm³');
  assert.equal(c.yName, 'Vezetőképesség');
  assert.equal(newMeasurement('b', 'pot', 'pH', [], 0).yName, 'pH');
  assert.equal(newMeasurement('c', 'pot', 'mV', [], 0).yName, 'Potenciál');
});

test('egyéni nevek és mértékegységek: mentés → betöltés és CSV-fejlécek', () => {
  const m = loadExample('konduktometria_HCl_NaOH.csv', 'cond', 'mS');
  m.xName = 'Fogyott NaOH';
  m.xUnit = 'mL';
  m.yName = 'Vezetés';
  m.unit = 'µS/cm';
  const back = parseProject(serializeProject([m]))[0];
  assert.deepEqual([back.xName, back.xUnit, back.yName, back.unit], ['Fogyott NaOH', 'mL', 'Vezetés', 'µS/cm']);
  const csv = measurementCsv(m, analyze(m));
  assert.match(csv, /Fogyott NaOH \(mL\);nyers: Vezetés \(µS\/cm\);feldolgozott: Vezetés \(µS\/cm\)/);
  assert.match(csv, /Ekvivalenciapont \(metszéspont\), mL;/);
  assert.match(csv, /d\(µS\/cm\)\/d\(mL\)/);
});

test('üres mértékegység megengedett, a feliratból kimarad a zárójel', () => {
  assert.equal(withUnit('Fogyás', ''), 'Fogyás');
  assert.equal(withUnit('Fogyás', 'cm³'), 'Fogyás (cm³)');
  const m = newMeasurement('x', 'pot', '', [], 0, { xUnit: '' });
  assert.equal(derivLabel(m, 1), 'd(Potenciál)/d(Fogyás)');
  assert.ok(!measurementCsv(m, analyze(m)).includes('()'));
});

test('régi (1-es verziójú) projekt: hiányzó nevek és egységek alapértéket kapnak', () => {
  const old = JSON.stringify({
    app: 'titragraf',
    version: 1,
    measurements: [{ id: 'm1', name: 'régi', mode: 'pot', unit: 'pH', points: [{ v: 0, y: 3 }, { v: 1, y: 4 }], settings: {} }],
  });
  const m = parseProject(old)[0];
  assert.deepEqual([m.xName, m.xUnit, m.yName, m.unit], ['Fogyás', 'cm³', 'pH', 'pH']);
  assert.equal(m.points.length, 2);
});

test('cleanUnit: begépelhető rövidítések', () => {
  assert.equal(cleanUnit(' cm3 '), 'cm³');
  assert.equal(cleanUnit('dm3'), 'dm³');
  assert.equal(cleanUnit('uS/cm'), 'µS/cm');
  assert.equal(cleanUnit('mS'), 'mS');
  assert.equal(cleanUnit('mL'), 'mL');
});

test('isPh: a mértékegység, üres egységnél a jel neve dönt; vezetésmérésre sosem igaz', () => {
  assert.ok(isPh(newMeasurement('a', 'pot', 'pH', [], 0)));
  assert.ok(isPh(newMeasurement('a', 'pot', 'ph', [], 0)));
  assert.ok(isPh(newMeasurement('a', 'pot', '', [], 0, { yName: 'pH' })));
  assert.ok(!isPh(newMeasurement('a', 'pot', 'mV', [], 0)));
  assert.ok(!isPh(newMeasurement('a', 'cond', 'pH', [], 0)));
});

test('egyéni mértékegységgel is megmarad a Gran-számítás (pH), és mL helyett cm³ is jó', () => {
  const m = loadExample('potenciometria_HCl_NaOH_pH.csv', 'pot', 'pH');
  m.settings.v0 = 50;
  m.xUnit = 'mL';
  const a = analyze(m);
  assert.ok(a.gran && !a.gran.needV0);
  assert.ok(Math.abs(a.gran!.v! - 10) < 0.2);
});

// ——— Adatbeviteli felület (core/edit.ts) ———

test('szerkesztés: cellák beírása, a kiértékelés frissül (gyorsítótár nem ragad be)', () => {
  const m = newMeasurement('kézi', 'cond', 'mS', [], 0);
  assert.equal(analyze(m).pts.length, 0); // üres mérés nem omlik össze
  assert.equal(analyze(m).cond?.cross, null);
  const xs = [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10];
  xs.forEach((x, i) => {
    setCell(m, i, 0, x);
    setCell(m, i, 1, x <= 5 ? 10 - 2 * x : 2 * (x - 5)); // V alakú görbe, töréspont 5-nél
  });
  assert.equal(m.points.length, 11);
  const first = analyze(m).cond!.cross!;
  assert.ok(Math.abs(first.v - 5) < 1e-9, `metszéspont: ${first.v}`);
  // ugyanannyi pont, de egy érték megváltozik: új eredménynek kell jönnie
  setCell(m, 10, 1, 40);
  const second = analyze(m).cond!.cross!;
  assert.notEqual(second.v, first.v);
});

test('szerkesztés: félig kitöltött sor nem számít a kiértékelésben, de megmarad, és az üres farok törlődik', () => {
  const m = newMeasurement('k', 'pot', 'mV', [], 0);
  setCell(m, 0, 0, 1);
  assert.equal(m.points.length, 1);
  assert.equal(analyze(m).pts.length, 0); // az y hiányzik
  setCell(m, 0, 1, 100);
  assert.equal(analyze(m).pts.length, 1);
  setCell(m, 0, 0, null);
  setCell(m, 0, 1, null);
  assert.equal(m.points.length, 0); // teljesen üres utolsó sor eltűnik
  setCell(m, 5, 0, null); // üres cella a tábla vége után: nem hoz létre sorokat
  assert.equal(m.points.length, 0);
});

test('szerkesztés: sor törlése, rendezés, üres sorok eltávolítása, minden adat törlése', () => {
  const m = newMeasurement('k', 'pot', 'mV', [{ v: 3, y: 1 }, { v: NaN, y: NaN }, { v: 1, y: 2 }, { v: NaN, y: 9 }, { v: 2, y: 3 }], 0);
  assert.equal(tidyRows(m), 1);
  assert.deepEqual(m.points.map((p) => p.v), [1, 2, 3, NaN]);
  removeRow(m, 3);
  assert.equal(m.points.length, 3);
  clearPoints(m);
  assert.equal(m.points.length, 0);
});

test('beillesztés Excelből: tabulátor, tizedesvessző, fejléc kihagyása', () => {
  const c = parseClipboard('Fogyás\tκ\r\n0\t1,5\r\n0,5\t1,25\r\n1\t1.0\r\n');
  assert.ok(c);
  assert.equal(c.header, true);
  assert.deepEqual(c.cells, [[0, 1.5], [0.5, 1.25], [1, 1]]);
  assert.equal(parseClipboard('12,5'), null); // egyetlen érték: a mező kezeli
  assert.equal(parseClipboard('12,5\n')?.cells.length, undefined); // egy sor, egy érték, újsorral: szintén a mező dolga
  assert.deepEqual(parseClipboard('1;2\n3;4')?.cells, [[1, 2], [3, 4]]);
  assert.deepEqual(parseClipboard('1\n2\n3')?.cells, [[1], [2], [3]]); // egy oszlop
  assert.deepEqual(parseClipboard('1\tabc\n2\t')?.cells, [[1, null], [2, null]]);
});

test('beillesztés: a kijelölt cellától, két oszlop vagy egy oszlop, nem ír túl a második oszlopon', () => {
  const m = newMeasurement('k', 'cond', 'mS', [{ v: 0, y: 0 }], 0);
  const n = pasteCells(m, 1, 0, [[1, 10, 99], [2, 20, 99]]); // a harmadik oszlop nem fér be
  assert.equal(n, 2);
  assert.deepEqual(m.points, [{ v: 0, y: 0 }, { v: 1, y: 10 }, { v: 2, y: 20 }]);
  pasteCells(m, 0, 1, [[5], [6]]); // egy oszlop a jel oszlopába
  assert.deepEqual(m.points.map((p) => p.y), [5, 6, 20]);
  assert.deepEqual(m.points.map((p) => p.v), [0, 1, 2]);
});

test('projekt: a félig kitöltött sor átmegy a mentésen, a teljesen üres nem', () => {
  const m = newMeasurement('k', 'pot', 'mV', [{ v: 1, y: 5 }, { v: 2, y: NaN }, { v: NaN, y: NaN }, { v: 3, y: 6 }], 0);
  const back = parseProject(serializeProject([m]))[0];
  assert.equal(back.points.length, 3);
  assert.equal(back.points[1].v, 2);
  assert.ok(Number.isNaN(back.points[1].y));
});

test('prefilledPoints: 50 adat → 0…50, 51 pont, a jel üres', () => {
  const pts = prefilledPoints(50);
  assert.equal(pts.length, 51);
  assert.equal(pts[0].v, 0);
  assert.equal(pts[50].v, 50);
  assert.ok(pts.every((p) => Number.isNaN(p.y)));
  assert.deepEqual(prefilledPoints(0), []);
  assert.deepEqual(prefilledPoints(NaN), []);
});

test('scaleValues: lépésköz, kerekítés, határok', () => {
  assert.deepEqual(scaleValues(3, 0.1), [0, 0.1, 0.2, 0.3]); // nem 0,30000000000000004
  assert.deepEqual(scaleValues(2, 0.5), [0, 0.5, 1]);
  assert.equal(scaleValues(5000).length, 2001); // felső korlát
  assert.deepEqual(scaleValues(2, -1), [0, 1, 2]); // érvénytelen lépés → 1
});

test('applyScale: a beírt jelek a helyükön maradnak, a felesleges üres sorok törlődnek', () => {
  const m = newMeasurement('t', 'cond', 'mS', prefilledPoints(5), 0);
  setCell(m, 2, 1, 7.5);
  const rev = m.rev;
  assert.equal(applyScale(m, 3, 2), 0); // 0, 2, 4, 6
  assert.deepEqual(m.points.map((p) => p.v), [0, 2, 4, 6]);
  assert.equal(m.points[2].y, 7.5);
  assert.ok(m.rev > rev);
  setCell(m, 3, 1, 9);
  assert.equal(applyScale(m, 1, 1), 2); // a 2. és 3. sor jele megmarad, azokhoz nem nyúl
  assert.deepEqual(m.points.map((p) => p.v), [0, 1, 4, 6]);
  assert.deepEqual(m.points.map((p) => p.y).slice(2), [7.5, 9]);
});

test('előre kitöltött, még üres mérés: a kiértékelés nem dől el, a mentés megőrzi a sorokat', () => {
  const m = newMeasurement('t', 'cond', 'mS', prefilledPoints(10), 0);
  assert.doesNotThrow(() => analyze(m));
  const back = parseProject(serializeProject([m]))[0];
  assert.equal(back.points.length, 11);
  assert.equal(back.points[10].v, 10);
  assert.ok(Number.isNaN(back.points[10].y));
});

test('potenciometria: az ekvivalenciapontot a választott derivált adja', () => {
  const m = loadExample('potenciometria_HCl_NaOH_pH.csv', 'pot', 'pH');
  assert.equal(m.settings.eqMethod, 'second'); // alapból a 2. derivált
  const second = analyze(m).pot!;
  assert.equal(second.used, 'second');
  assert.equal(second.v, second.vSecond);

  m.settings.eqMethod = 'first';
  const first = analyze(m).pot!; // a beállítás a gyorsítótár kulcsában van, nem a régi eredményt kapjuk
  assert.equal(first.used, 'first');
  assert.equal(first.v, first.vFirst);
  assert.notEqual(first.v, second.v);
  assert.ok(first.yAt! > 5 && first.yAt! < 9);
});

test('eqMethod: projektfájlban megmarad, hibás érték „second”-ra áll', () => {
  const m = newMeasurement('t', 'pot', 'pH', [{ v: 0, y: 2 }, { v: 1, y: 3 }], 0);
  m.settings.eqMethod = 'first';
  assert.equal(parseProject(serializeProject([m]))[0].settings.eqMethod, 'first');
  const bad = JSON.parse(serializeProject([m]));
  bad.measurements[0].settings.eqMethod = 'valami';
  assert.equal(parseProject(JSON.stringify(bad))[0].settings.eqMethod, 'second');
  const old = JSON.parse(serializeProject([m]));
  delete old.measurements[0].settings.eqMethod; // régi fájl
  assert.equal(parseProject(JSON.stringify(old))[0].settings.eqMethod, 'second');
});
