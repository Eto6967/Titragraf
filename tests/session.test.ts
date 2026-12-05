import { test } from 'node:test';
import assert from 'node:assert/strict';
import { newMeasurement } from '../src/core/project.ts';
import { parseSession, serializeSession } from '../src/core/session.ts';
import type { Session } from '../src/core/session.ts';

const pts = [0, 1, 2, 3].map((v) => ({ v, y: 10 - v }));

function sample(): Session {
  const a = newMeasurement('Első', 'cond', 'mS/cm', pts, 0);
  const b = newMeasurement('Második', 'pot', 'pH', pts, 1);
  b.settings.v0 = 25;
  b.settings.seg1 = { from: 0, to: 1 };
  return { ms: [a, b], selectedId: b.id, tab: 'd1', showPoints: true, colorIdx: 5, dirty: true };
}

test('munkamenet: a mérések, a kijelölés, a fül és a nézetbeállítások visszajönnek', () => {
  const s = sample();
  const r = parseSession(serializeSession(s));
  assert.ok(r);
  assert.equal(r.ms.length, 2);
  assert.equal(r.ms[1].name, 'Második');
  assert.equal(r.ms[1].settings.v0, 25);
  assert.deepEqual(r.ms[1].settings.seg1, { from: 0, to: 1 });
  assert.deepEqual(r.ms[0].points, pts);
  assert.equal(r.selectedId, s.selectedId); // az azonosítók megmaradnak, így a kijelölés is
  assert.equal(r.tab, 'd1');
  assert.equal(r.showPoints, true);
  assert.equal(r.colorIdx, 5);
  assert.equal(r.dirty, true);
});

test('munkamenet: a félig kitöltött sor (hiányzó jel) is megmarad', () => {
  const s = sample();
  s.ms[0].points.push({ v: 4, y: NaN });
  const r = parseSession(serializeSession(s));
  assert.ok(r);
  assert.equal(r.ms[0].points.length, 5);
  assert.equal(r.ms[0].points[4].v, 4);
  assert.ok(Number.isNaN(r.ms[0].points[4].y));
});

test('munkamenet: hibás, üres vagy idegen tartalomból null lesz, nem hiba', () => {
  assert.equal(parseSession(''), null);
  assert.equal(parseSession('{"fél'), null); // megszakadt írás
  assert.equal(parseSession('null'), null);
  assert.equal(parseSession('{"app":"valami más"}'), null);
  assert.equal(parseSession(JSON.stringify({ app: 'titragraf-session', project: 'nem json' })), null);
  const empty = serializeSession({ ...sample(), ms: [], selectedId: null });
  assert.equal(parseSession(empty), null); // mérés nélkül nincs mit helyreállítani
});

test('munkamenet: hibás fül, hiányzó kijelölés és színsorszám biztonságos alapértéket kap', () => {
  const s = sample();
  const raw = JSON.parse(serializeSession(s));
  raw.tab = 'nincs-ilyen';
  raw.selectedId = 'torolt-meres';
  raw.colorIdx = -3;
  raw.showPoints = 'igen';
  delete raw.dirty;
  const r = parseSession(JSON.stringify(raw));
  assert.ok(r);
  assert.equal(r.tab, 'curve');
  assert.equal(r.selectedId, r.ms[0].id);
  assert.equal(r.colorIdx, 2);
  assert.equal(r.showPoints, false);
  assert.equal(r.dirty, true); // bizonytalannál mentetlennek vesszük
});
