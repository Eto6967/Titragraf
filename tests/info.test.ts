import { test } from 'node:test';
import assert from 'node:assert/strict';
import { analyze } from '../src/core/analysis.ts';
import { measurementCsv, newMeasurement, parseProject, serializeProject } from '../src/core/project.ts';
import { cleanInfo, emptyInfo, infoSummary } from '../src/core/types.ts';
import { ZOOM_LEVELS, nearestLevel, stepLevel, widthClasses } from '../src/ui/zoom.ts';
import { liftColor } from '../src/core/color.ts';
import { THEMES, resolveTheme, selectedChoice } from '../src/ui/theme.ts';

const pts = [0, 1, 2, 3, 4, 5, 6].map((v, i) => ({ v, y: i < 3 ? 10 - i * 2 : i * 2 - 2 }));

test('cleanInfo: csak szöveg marad, levágja a szóközöket és a hosszt, a hibás üres lesz', () => {
  const i = cleanInfo({ reaction: '  Sav–bázis ', sample: 5, titrant: 'x'.repeat(200), note: 'y'.repeat(500), extra: 'nem kell' });
  assert.equal(i.reaction, 'Sav–bázis');
  assert.equal(i.sample, '');
  assert.equal(i.titrant.length, 80);
  assert.equal(i.note.length, 300);
  assert.deepEqual(cleanInfo(null), emptyInfo());
  assert.deepEqual(cleanInfo('szöveg'), emptyInfo());
  assert.ok(!('extra' in i));
});

test('infoSummary: üres adatnál üres, egyébként a kitöltött részek', () => {
  assert.equal(infoSummary(emptyInfo()), '');
  const s = infoSummary({ ...emptyInfo(), reaction: 'Sav–bázis', sample: 'HCl', titrant: 'NaOH', titrantConc: '0,1 mol/dm³', sensor: 'Üvegelektród' });
  assert.equal(s, 'Sav–bázis · HCl ← NaOH (0,1 mol/dm³) · Üvegelektród');
});

test('a mérés adatai megmaradnak a projektfájlban, a régi projekt üres adatot kap', () => {
  const m = newMeasurement('Teszt', 'pot', 'pH', pts, 0, {}, { ...emptyInfo(), sample: 'HCl', titrant: 'NaOH', titrantConc: '0,1 mol/dm³' });
  const back = parseProject(serializeProject([m]))[0];
  assert.equal(back.info.sample, 'HCl');
  assert.equal(back.info.titrantConc, '0,1 mol/dm³');

  const old = JSON.parse(serializeProject([m]));
  delete old.measurements[0].info;
  assert.deepEqual(parseProject(JSON.stringify(old))[0].info, emptyInfo());
  old.measurements[0].info = { sample: { rossz: true }, note: 'jó' };
  const bad = parseProject(JSON.stringify(old))[0].info;
  assert.equal(bad.sample, '');
  assert.equal(bad.note, 'jó');
});

test('a CSV elején szerepelnek a mérés adatai és a kiindulási térfogat', () => {
  const m = newMeasurement('Teszt', 'cond', 'mS', pts, 0, {}, { ...emptyInfo(), reaction: 'Sav–bázis', sample: 'HCl', titrant: 'NaOH', titrantConc: '0,1 mol/dm³', sensor: 'Vezetőképességi cella' });
  m.settings.v0 = 50;
  const csv = measurementCsv(m, analyze(m));
  assert.match(csv, /A titrálás fajtája;Sav–bázis/);
  assert.match(csv, /Titrált oldat \(minta\);HCl/);
  assert.match(csv, /Mérőoldat;NaOH, 0,1 mol\/dm³/);
  assert.match(csv, /Mérőeszköz;Vezetőképességi cella/);
  assert.match(csv, /Kiindulási térfogat, cm³;50/);
  // adatok nélkül nincs üres sor ezekből
  const plain = measurementCsv(newMeasurement('X', 'cond', 'mS', pts, 0), analyze(newMeasurement('X', 'cond', 'mS', pts, 0)));
  assert.doesNotMatch(plain, /Mérőoldat|Titrált oldat|Mérőeszköz|Kiindulási térfogat/);
});

test('nagyítás: a lépések a szintek listáján járnak és a végén megállnak', () => {
  assert.ok(ZOOM_LEVELS.includes(125) && ZOOM_LEVELS.includes(100));
  assert.equal(stepLevel(100, 1), 110);
  assert.equal(stepLevel(110, 1), 125);
  assert.equal(stepLevel(125, -1), 110);
  assert.equal(stepLevel(300, 1), 300);
  assert.equal(stepLevel(25, -1), 25);
  assert.equal(stepLevel(50, -1), 25);
  assert.equal(stepLevel(75, 1), 90);
  for (const l of [25, 50, 75, 100, 110, 125, 150]) assert.ok(ZOOM_LEVELS.includes(l), `${l}% hiányzik`);
  assert.equal(nearestLevel(NaN), 100);
  assert.equal(nearestLevel(0), 100); // hiányzó mentett érték: Number(null) = 0
  assert.equal(nearestLevel(124), 125);
  assert.equal(nearestLevel(999), 300);
});

test('téma: a mentett érték érvényes, a régi mentések és az ismeretlen érték is kezelt', () => {
  assert.ok(THEMES.length >= 5);
  assert.equal(new Set(THEMES.map((t) => t.id)).size, THEMES.length);
  assert.equal(resolveTheme('sepia', false), 'sepia');
  assert.equal(resolveTheme('dark', false), 'dark'); // régi mentés
  assert.equal(resolveTheme('light', true), 'light');
  assert.equal(resolveTheme(null, true), 'dark'); // automatikus: a rendszer szerint
  assert.equal(resolveTheme(null, false), 'light');
  assert.equal(resolveTheme('nincs-ilyen', true), 'dark');
  assert.equal(selectedChoice(null), 'auto');
  assert.equal(selectedChoice('nincs-ilyen'), 'auto');
  assert.equal(selectedChoice('contrast'), 'contrast');
});

test('liftColor: világosít, a hibás színt és a 0-t változatlanul hagyja', () => {
  assert.equal(liftColor('#000000', 1), '#ffffff');
  assert.equal(liftColor('#2563a8', 0), '#2563a8');
  assert.equal(liftColor('rossz', 0.5), 'rossz');
  assert.equal(liftColor('#000000', 0.5), '#808080');
  assert.equal(liftColor('#ffffff', 0.5), '#ffffff');
});

test('szűk nézet: a töréspontok a tényleges szélességből adódnak', () => {
  assert.deepEqual(widthClasses(1280), []);
  assert.deepEqual(widthClasses(1100), ['w1100']);
  assert.deepEqual(widthClasses(959), ['w959', 'w1100']);
  assert.deepEqual(widthClasses(640), ['w640', 'w900', 'w959', 'w1100']);
  assert.deepEqual(widthClasses(1280 / 2), ['w640', 'w900', 'w959', 'w1100']); // 200 %-os nagyítás 1280 px-es ablakban
});
