import test from 'node:test';
import assert from 'node:assert/strict';
import { nestGroup, polyDistance } from '../js/nester.js';
import { parseDXF } from '../js/dxf.js';
import { optimizeProfile } from '../js/profile-optimizer.js';

const rectangle = (w, h) => [[0, 0], [w, 0], [w, h], [0, h]];
const def = (id, w, h) => ({ id, W: w, H: h, margin: 0, gap: 1, angles: [0, 90] });
const piece = (name, w, h, qty) => ({
  name, outer: rectangle(w, h), holes: [], area: w * h, qty,
});
const dxf = (points, bulge = null) => {
  const pairs = [[0, 'SECTION'], [2, 'ENTITIES'], [0, 'LWPOLYLINE'],
    [90, points.length], [70, 1]];
  points.forEach(([x, y], i) => {
    pairs.push([10, x], [20, y]);
    if (i === 0 && bulge !== null) pairs.push([42, bulge]);
  });
  pairs.push([0, 'ENDSEC'], [0, 'EOF']);
  return pairs.map(([code, value]) => code + '\n' + value).join('\n') + '\n';
};

test('cuenta piezas y no coloca contornos que se traslapan', async () => {
  const r = await nestGroup({
    pieces: [piece('A', 20, 20, 4)],
    defs: [def(1, 50, 50)],
  });
  assert.equal(r.unplaced.length, 0);
  assert.equal(r.sheets.reduce((n, sheet) => n + sheet.items.length, 0), 4);
  for (const sheet of r.sheets) {
    for (let i = 0; i < sheet.items.length; i++) {
      for (let j = i + 1; j < sheet.items.length; j++) {
        assert.ok(polyDistance(sheet.items[i].poly, sheet.items[j].poly) >= 1 - 1e-8);
      }
    }
  }
});

test('selecciona la menor superficie comercial entre planes factibles', async () => {
  const r = await nestGroup({
    pieces: [piece('Cuadrado', 8, 8, 1)],
    defs: [def('grande', 30, 30), def('pequena', 12, 12)],
  });
  assert.equal(r.sheets.length, 1);
  assert.equal(r.sheets[0].def.id, 'pequena');
});

test('conserva la evaluación de una sola hoja para la herramienta de capacidad', async () => {
  const r = await nestGroup({
    pieces: [piece('A', 8, 8, 4)],
    defs: [def('uno', 10, 10)],
    singlePass: true,
  });
  assert.equal(r.sheets[0].items.length, 1);
});

test('lee una polilínea DXF cerrada y calcula área', () => {
  const geom = parseDXF(dxf(rectangle(30, 20)));
  assert.equal(geom.area, 600);
  assert.equal(geom.holes.length, 0);
});

test('rechaza arcos bulge sin interpolación para evitar cortes equivocados', () => {
  assert.throws(() => parseDXF(dxf(rectangle(30, 20), 0.5)), /bulge/);
});

test('rechaza contornos DXF autointersecados', () => {
  assert.throws(() => parseDXF(dxf([[0, 0], [20, 20], [0, 20], [20, 0]])), /contorno|área/i);
});

test('perfiles: respeta kerf y despuntes, y conserva balance material', () => {
  const r = optimizeProfile({
    family: 'PTR rectangular', section: '2 x 1', material: 'A36',
    stockLength: 6000, kerf: 3, trimStart: 10, trimEnd: 10,
    cuts: [{ name: 'Travesaño', length: 1500, qty: 6 }],
  });
  assert.equal(r.pieces, 6);
  assert.equal(r.kerf, 18);
  assert.equal(r.bars.length, 2);
  assert.ok(Math.abs(r.net + r.kerf + r.trims + r.remnant - r.gross) < 1e-6);
  for (const bar of r.bars) {
    assert.ok(bar.used <= bar.usable + 1e-7);
    assert.ok(bar.remaining >= -1e-7);
  }
});

test('perfiles: todas las piezas caben sin perder longitudes', () => {
  const cuts = [{ name: 'A', length: 49, qty: 2 },
    { name: 'B', length: 28, qty: 2 }, { name: 'C', length: 22, qty: 2 }];
  const r = optimizeProfile({
    family: 'Solera', section: '1', material: 'Acero',
    stockLength: 100, kerf: 0, trimStart: 0, trimEnd: 0, cuts,
  });
  assert.equal(r.pieces, 6);
  assert.equal(r.bars.flatMap((b) => b.items).length, 6);
  assert.ok(r.bars.length <= 3);
});
