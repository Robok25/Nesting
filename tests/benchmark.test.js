import test from 'node:test';
import assert from 'node:assert/strict';
import { performance } from 'node:perf_hooks';
import { nestGroup, validateNestResult } from '../js/nester.js';
import { measureNest } from '../js/nest-quality.js';

// Referencias geométricas SINTÉTICAS. No contienen geometría de clientes.
// Cada caso tiene un límite geométrico de área que permite detectar
// distribuciones peores y medir cambios sin depender de la interfaz.
const rect=(name,w,h,qty=1)=>({
  name,qty,area:w*h,holes:[],
  outer:[[0,0],[w,0],[w,h],[0,h]],
});
const sheet=(W,H,gap=0)=>({id:'stock',W,H,margin:0,gap,angles:[0,90]});
const areaBound=(parts,d)=>Math.ceil(
  parts.reduce((sum,p)=>sum+p.area*p.qty,0) /
  ((d.W-2*d.margin)*(d.H-2*d.margin))
);

const cases=[
  {name:'paneles repetidos',def:sheet(120,80),
    pieces:[rect('Panel',60,40,4)],maxSheets:1},
  {name:'paneles con rellenos pequeños',def:sheet(120,100),
    pieces:[rect('A',60,50,2),rect('B',30,50,2),
      rect('C',30,25,4)],maxSheets:1},
  {name:'láminas iguales con corte longitudinal',def:sheet(240,120),
    pieces:[rect('Panel',120,60,8)],maxSheets:2},
  {name:'escuadra cóncava y pieza en entrante',def:sheet(90,90,1),
    pieces:[
      {name:'Escuadra',qty:1,area:3200,holes:[],
        outer:[[0,0],[80,0],[80,20],[20,20],[20,80],[0,80]]},
      rect('Relleno',25,25,1),
    ],maxSheets:1},
];

for(const fixture of cases) {
  test('benchmark geométrico reproducible: '+fixture.name, async()=>{
    const t0=performance.now();
    const plan=await nestGroup({pieces:fixture.pieces,defs:[fixture.def]});
    const elapsed=performance.now()-t0;
    const validation=validateNestResult(plan,fixture.pieces);
    assert.ok(validation.ok,validation.issues.join('; '));
    assert.equal(plan.unplaced.length,0);
    assert.ok(plan.sheets.length<=fixture.maxSheets,
      'El algoritmo consumió '+plan.sheets.length+' láminas, referencia '+fixture.maxSheets);
    const measure=measureNest(plan);
    assert.equal(measure.missing,0);
    assert.ok(measure.sheets>=areaBound(fixture.pieces,fixture.def));
    assert.ok(Number.isFinite(measure.fragmentPenalty));
    assert.ok(Number.isFinite(measure.largestRemnant));
    console.log(JSON.stringify({
      benchmark:fixture.name,
      sheets:plan.sheets.length,
      areaLowerBound:areaBound(fixture.pieces,fixture.def),
      utilization:fixture.pieces.reduce((a,p)=>a+p.area*p.qty,0)/
        (measure.purchased||1),
      largestRemnant:measure.largestRemnant,
      elapsedMs:Math.round(elapsed),
    }));
  });
}
