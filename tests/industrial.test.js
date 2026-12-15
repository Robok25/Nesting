import test from 'node:test';
import assert from 'node:assert/strict';
import { nestGroup, validateNestResult, consolidateNestPlan } from '../js/nester.js';
import { contourContactPositions } from '../js/contour-search.js';
import { isConvex, convexNoFitPolygon, convexNfpCandidates } from '../js/nfp-convex.js';
import { triangulateSimplePolygon, concaveNfpCandidates } from '../js/nfp-concave.js';
import { makeRemnantInventory,readRemnantInventory,remnantToSheetDefs } from '../js/remnant-inventory.js';
import { prepareCutSequence,cutSequenceCSV } from '../js/cut-preparation.js';

function rect(name,w,h,qty=1){
  return {name,outer:[[0,0],[w,0],[w,h],[0,h]],holes:[],area:w*h,qty};
}
const stock=(extra={})=>({id:1,W:100,H:100,margin:0,gap:1,angles:[0,90],material:'A36',calibre:'11',...extra});

test('búsqueda de contornos devuelve contactos candidatos finitos y reproducibles',()=>{
  const A=[[0,0],[80,0],[80,20],[20,20],[20,80],[0,80]];
  const B=[[0,0],[15,0],[15,15],[0,15]];
  const a=contourContactPositions(B,A,1);
  const b=contourContactPositions(B,A,1);
  assert.deepEqual(a,b);
  assert.ok(a.length>20);
  assert.ok(a.every(([x,y])=>Number.isFinite(x)&&Number.isFinite(y)));
});
test('contorno en L admite una pieza dentro del entrante aunque las cajas se crucen',async()=>{
  const L={name:'Escuadra',outer:[[0,0],[80,0],[80,20],[20,20],[20,80],[0,80]],
    holes:[],area:2800,qty:1};
  const B=rect('Relleno',15,15,1);
  const plan=await nestGroup({pieces:[L,B],defs:[stock({W:83,H:83})]});
  assert.equal(plan.unplaced.length,0);
  assert.equal(plan.sheets.length,1);
  assert.equal(plan.sheets[0].items.length,2);
  assert.ok(validateNestResult(plan,[L,B]).ok);
});
test('inventario de retazos se exporta, valida y requiere confirmación física',()=>{
  const sheet={def:stock({W:120,H:80}),items:[{
    name:'P',area:3000,poly:[[0,0],[60,0],[60,50],[0,50]],
    holes:[],bb:{minX:0,minY:0,maxX:60,maxY:50},
  }]};
  const inv=makeRemnantInventory([sheet],'in',10,10);
  assert.equal(inv.items.length,1);
  assert.equal(inv.items[0].verified,false);
  assert.throws(()=>remnantToSheetDefs(inv,10,'in'),/Confirma/);
  const confirmed={...inv,items:inv.items.map(i=>({...i,verified:true}))};
  const data=readRemnantInventory(JSON.parse(JSON.stringify(confirmed)));
  assert.equal(remnantToSheetDefs(data,10,'in')[0].available,1);
  assert.throws(()=>remnantToSheetDefs(data,10,'mm'),/unidades/);
});
test('inventario limitado nunca abre más retazos de los disponibles',async()=>{
  const pieces=[rect('Corte',90,90,2)];
  const def=stock({gap:0,available:1});
  const limited=await nestGroup({pieces,defs:[def]});
  assert.equal(limited.sheets.length,1);
  assert.equal(limited.unplaced.length,1);
  const free=await nestGroup({pieces,defs:[stock({gap:0})]});
  assert.equal(free.sheets.length,2);
  assert.equal(free.unplaced.length,0);
});
test('secuencia de corte prepara barrenos antes del contorno exterior',()=>{
  const outside=[[0,0],[50,0],[50,40],[0,40]];
  const hole=[[10,10],[20,10],[20,20],[10,20]];
  const operations=prepareCutSequence([{def:stock(),items:[{
    name:'Placa A',poly:outside,holes:[hole],area:1900,angle:0,
  }]}]);
  assert.deepEqual(operations.map(o=>o.type),['INTERIOR','EXTERIOR']);
  assert.match(cutSequenceCSV(operations,'mm'),/INTERIOR/);
  assert.match(cutSequenceCSV(operations,'mm'),/EXTERIOR/);
});

test('NFP convexo de dos rectángulos produce frontera de suma de Minkowski',()=>{
  const fixed=[[0,0],[40,0],[40,20],[0,20]];
  const moving=[[0,0],[10,0],[10,10],[0,10]];
  assert.equal(isConvex(fixed),true);
  const hull=convexNoFitPolygon(fixed,moving);
  assert.equal(hull.length,4);
  assert.deepEqual(hull,[[-10,-10],[40,-10],[40,20],[-10,20]]);
  const candidates=convexNfpCandidates(fixed,moving,2);
  assert.ok(candidates.length>=10);
  assert.ok(candidates.every(p=>p.every(Number.isFinite)));
});
test('un contorno en L no se debe tratar como NFP convexo',()=>{
  const concave=[[0,0],[60,0],[60,10],[15,10],[15,60],[0,60]];
  const box=[[0,0],[10,0],[10,10],[0,10]];
  assert.equal(isConvex(concave),false);
  assert.throws(()=>convexNoFitPolygon(concave,box),/convexos/);
});

test('NFP cóncavo: descomposición triangular conserva el área de una escuadra',()=>{
  const l=[[0,0],[60,0],[60,10],[15,10],[15,60],[0,60]];
  const tris=triangulateSimplePolygon(l);
  assert.ok(tris&&tris.length===4);
  const twiceArea=poly=>Math.abs(poly.reduce((acc,p,i)=>{
    const q=poly[(i+1)%poly.length];
    return acc+p[0]*q[1]-q[0]*p[1];
  },0));
  assert.ok(Math.abs(tris.reduce((sum,p)=>sum+twiceArea(p),0)-2700)<1e-7);
  const box=[[0,0],[12,0],[12,12],[0,12]];
  const p=concaveNfpCandidates(l,box,1);
  assert.ok(p.length>0);
  assert.ok(p.every(pair=>pair.every(Number.isFinite)));
});

test('validador independiente: rechaza consumir más retazos que el inventario',()=>{
  const poly=[[0,0],[40,0],[40,30],[0,30]];
  const mk=(id)=>({def:{id,W:100,H:70,margin:0,gap:1,angles:[0,90],available:1},
    items:[{name:'Placa',area:1200,angle:0,poly,
      holes:[],bb:{minX:0,minY:0,maxX:40,maxY:30}}]});
  const r={sheets:[mk(7),mk(7)],unplaced:[]};
  const parts=[{name:'Placa',outer:poly,holes:[],area:1200,qty:2}];
  const report=validateNestResult(r,parts);
  assert.equal(report.ok,false);
  assert.ok(report.issues.some(message=>message.includes('Inventario')));
});
test('motor poligonal multiarranque: no empeora cantidad de láminas ni geometría base',async()=>{
  const parts=[
    rect('Largo',37,78,3),rect('Mediano',48,24,4),
    rect('Angosto',18,61,5),rect('Pequeño',15,12,6)
  ];
  const defs=[stock({W:132,H:170,margin:3,gap:2})];
  const baseline=await nestGroup({pieces:parts,defs,singlePass:true});
  const optimized=await nestGroup({pieces:parts,defs});
  assert.ok(validateNestResult(optimized,parts).ok);
  assert.equal(optimized.unplaced.length,0);
  assert.ok(optimized.sheets.length<=baseline.sheets.length);
});

test('consolidación recupera una lámina poco usada sin perder contornos',()=>{
  const mk=(name,x,y)=>({
    name,area:400,angle:0,
    poly:[[x,y],[x+20,y],[x+20,y+20],[x,y+20]],
    holes:[],bb:{minX:x,minY:y,maxX:x+20,maxY:y+20},
  });
  const d=stock({W:100,H:100,margin:2,gap:2});
  const separate={sheets:[{def:d,items:[mk('A',2,2)]},
    {def:d,items:[mk('B',40,40)]}],unplaced:[]};
  const parts=[rect('A',20,20),rect('B',20,20)];
  assert.ok(validateNestResult(separate,parts).ok);
  const improved=consolidateNestPlan(separate,parts);
  assert.equal(improved.sheets.length,1);
  assert.equal(improved.unplaced.length,0);
  assert.ok(validateNestResult(improved,parts).ok);
  assert.equal(separate.sheets.length,2,'No debe alterar el resultado de entrada');
});
test('consolidación no promete recuperar láminas cuando geométricamente es imposible',()=>{
  const mk=(name,x,y)=>({
    name,area:3600,angle:0,
    poly:[[x,y],[x+60,y],[x+60,y+60],[x,y+60]],
    holes:[],bb:{minX:x,minY:y,maxX:x+60,maxY:y+60},
  });
  const d=stock({W:100,H:100,margin:1,gap:2});
  const source={sheets:[{def:d,items:[mk('A',1,1)]},
    {def:d,items:[mk('B',1,1)]}],unplaced:[]};
  const parts=[rect('A',60,60),rect('B',60,60)];
  assert.ok(validateNestResult(source,parts).ok);
  const result=consolidateNestPlan(source,parts);
  assert.equal(result.sheets.length,2);
  assert.ok(validateNestResult(result,parts).ok);
});

test('verificador detecta alteraciones del contorno, incluso sin colisiones',()=>{
  const source=rect('Contorno',30,20);
  const poly=[[0,0],[30,0],[30,20],[0,20]];
  const item={name:'Contorno',angle:0,area:600,poly,holes:[],
    bb:{minX:0,minY:0,maxX:30,maxY:20}};
  const sheet={def:stock({gap:0}),items:[item]};
  assert.ok(validateNestResult({sheets:[sheet],unplaced:[]},[source]).ok);
  const altered={...item,poly:[[0,0],[30,0],[29,20],[0,20]]};
  const result=validateNestResult({sheets:[{...sheet,items:[altered]}],unplaced:[]},[source]);
  assert.equal(result.ok,false);
  assert.ok(result.issues.some(x=>x.includes('Geometría DXF')));
});
test('verificador rechaza barrenos omitidos y ángulos incorrectos',()=>{
  const source=rect('Perforada',30,20);
  source.holes=[[[5,5],[10,5],[10,10],[5,10]]];
  source.area=575;
  const base={name:'Perforada',angle:0,area:575,
    poly:source.outer.map(p=>[...p]),holes:source.holes.map(h=>h.map(p=>[...p])),
    bb:{minX:0,minY:0,maxX:30,maxY:20}};
  const sheet={def:stock({gap:0}),items:[base]};
  assert.ok(validateNestResult({sheets:[sheet],unplaced:[]},[source]).ok);
  for(const corrupted of [{...base,holes:[]},{...base,angle:90}]) {
    const report=validateNestResult({sheets:[{...sheet,items:[corrupted]}],unplaced:[]},[source]);
    assert.equal(report.ok,false);
  }
});
test('consolidación respeta la orientación DXF original y la de los barrenos',()=>{
  const source=rect('Taladrada',30,20,2);
  source.holes=[[[4,4],[8,4],[8,8],[4,8]]];
  source.area=584;
  const d=stock({W:100,H:100,margin:2,gap:2,angles:[0,90]});
  const rotate90=pts=>pts.map(([x,y])=>[20-y,x]);
  const a={name:'Taladrada',area:584,angle:90,
    poly:rotate90(source.outer).map(([x,y])=>[x+2,y+2]),
    holes:source.holes.map(h=>rotate90(h).map(([x,y])=>[x+2,y+2])),
    bb:{minX:2,minY:2,maxX:22,maxY:32}};
  const b={name:'Taladrada',area:584,angle:0,
    poly:source.outer.map(([x,y])=>[x+2,y+2]),
    holes:source.holes.map(h=>h.map(([x,y])=>[x+2,y+2])),
    bb:{minX:2,minY:2,maxX:32,maxY:22}};
  const before={sheets:[{def:d,items:[a]},{def:d,items:[b]}],unplaced:[]};
  assert.ok(validateNestResult(before,[source]).ok);
  const merged=consolidateNestPlan(before,[source]);
  assert.equal(merged.sheets.length,1);
  assert.ok(validateNestResult(merged,[source]).ok);
});
