import test from 'node:test';
import assert from 'node:assert/strict';
import { nestGroup, polyDistance } from '../js/nester.js';
import { parseDXF } from '../js/dxf.js';
import { optimizeProfile } from '../js/profile-optimizer.js';
import { packRectangles } from '../js/maxrects.js';
import { validateNestResult } from '../js/nester.js';
import { measureNest, betterNest, freeRectangles } from '../js/nest-quality.js';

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

test('interpola bulge circular sin perder contorno ni área', () => {
  const arc=parseDXF(dxf(rectangle(30, 20), 0.5));
  assert.ok(arc.outer.length>4);
  assert.ok(Number.isFinite(arc.area)&&arc.area>600);
  const flat=parseDXF(dxf(rectangle(30, 20), 0));
  assert.ok(Math.abs(flat.area-600)<1e-7);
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

test('caso de lámina con piezas grandes y rellenos pequeños: todas caben sin colisión', async () => {
  // Regresión orientada a acomodos parecidos al ejemplo de fabricación.
  const parts = [
    piece('Panel', 345, 920, 3),
    piece('Traviesa', 600, 120, 4),
    piece('Soporte', 95, 210, 6),
    piece('Oreja', 65, 85, 6),
  ];
  const W = 1220, H = 2440, gap = 3, margin = 10;
  const result = await nestGroup({
    pieces: parts,
    defs: [{ id: 'original', W, H, gap, margin, angles: [0, 90] }],
  });
  assert.equal(result.unplaced.length, 0, 'Ninguna pieza del conjunto debe quedar fuera');
  assert.equal(result.sheets.reduce((n, sh) => n + sh.items.length, 0), 19);
  for (const sh of result.sheets) {
    for (const item of sh.items) {
      assert.ok(item.bb.minX >= margin - 1e-8);
      assert.ok(item.bb.minY >= margin - 1e-8);
      assert.ok(item.bb.maxX <= W - margin + 1e-8);
      assert.ok(item.bb.maxY <= H - margin + 1e-8);
    }
    for (let i = 0; i < sh.items.length; i++) {
      for (let j = i + 1; j < sh.items.length; j++) {
        assert.ok(polyDistance(sh.items[i].poly, sh.items[j].poly) >= gap - 1e-7,
          'Todas las piezas deben conservar separación de corte');
      }
    }
  }
});

test('optimización determinista: mismo resultado con mismos datos', async () => {
  const args = {
    pieces: [piece('Grande', 180, 130, 3), piece('Chico', 35, 45, 5)],
    defs: [def('lamina', 400, 320)],
  };
  const a = await nestGroup(args);
  const b = await nestGroup(args);
  const summary = (res) => res.sheets.map(sh => sh.items.map(it =>
    [it.name, it.angle, it.bb.minX, it.bb.minY]));
  assert.deepEqual(summary(a), summary(b));
});

test('MaxRects: acomoda cuatro rectángulos en retícula compacta sin huecos internos', async () => {
  const parts = [piece('Panel', 60, 40, 4)];
  const defs = [{id: 'hoja', W: 120, H: 80, margin: 0, gap: 0, angles: [0, 45, 90]}];
  const r = await packRectangles({pieces:parts,defs});
  assert.equal(r.sheets.length, 1);
  assert.equal(r.unplaced.length, 0);
  assert.equal(r.sheets[0].items.length, 4);
  assert.ok(validateNestResult(r,parts).ok);
  const occupied = r.sheets[0].items.reduce((a,p)=>a+p.area,0);
  assert.equal(occupied,9600);
});

test('MaxRects: geometría DXF de chapa con orificios y separación', async () => {
  const p = piece('Chapa', 65, 180, 6);
  p.holes = [[[10,10],[15,10],[15,15],[10,15]]];
  const defs = [{id:'A',W:220,H:550,margin:5,gap:3,angles:[0,90]}];
  const r = await packRectangles({pieces:[p],defs});
  assert.equal(r.unplaced.length,0);
  assert.ok(validateNestResult(r,[p]).ok);
  assert.equal(r.sheets.flatMap(s=>s.items).length,6);
  assert.equal(r.sheets[0].items[0].holes.length,1);
});

test('motor principal: elige un plan válido al comparar optimizadores', async () => {
  const parts=[piece('Grande',270,150,2),piece('Largo',60,210,3),
    piece('Soporte',80,70,5)];
  const defs=[{id:'A',W:600,H:500,margin:5,gap:3,angles:[0,90]}];
  const result=await nestGroup({pieces:parts,defs});
  assert.equal(result.unplaced.length,0);
  assert.ok(validateNestResult(result,parts).ok);
  assert.equal(result.sheets.flatMap(s=>s.items).length,10);
});

test('gap cero: se permiten piezas que comparten borde', () => {
  const a=rectangle(10,10), b=a.map(([x,y])=>[x+10,y]);
  const plan={sheets:[{def:{W:20,H:10,margin:0,gap:0},
    items:[{name:'A',poly:a,bb:{minX:0,minY:0,maxX:10,maxY:10}},
      {name:'B',poly:b,bb:{minX:10,minY:0,maxX:20,maxY:10}}]}],unplaced:[]};
  assert.deepEqual(validateNestResult(plan,[{name:'A',qty:1},{name:'B',qty:1}]),{ok:true,issues:[]});
});

test('gap cero: se rechazan dos piezas superpuestas', () => {
  const a=rectangle(10,10), b=a.map(([x,y])=>[x+5,y]);
  const plan={sheets:[{def:{W:20,H:10,margin:0,gap:0},
    items:[{name:'A',poly:a,bb:{minX:0,minY:0,maxX:10,maxY:10}},
      {name:'B',poly:b,bb:{minX:5,minY:0,maxX:15,maxY:10}}]}],unplaced:[]};
  assert.equal(validateNestResult(plan,[{name:'A',qty:1},{name:'B',qty:1}]).ok,false);
});

test('MaxRects V2: prioriza rellenar una sola hoja en retícula de 6 paneles', async () => {
  const items=[piece('Panel A',100,80,6)];
  const defs=[{id:'comercial',W:300,H:160,margin:0,gap:0,angles:[0,45,90]}];
  for(const style of ['short','area','compact']) {
    const r=await packRectangles({pieces:items,defs,order:'global',style});
    assert.equal(r.unplaced.length,0);
    assert.equal(r.sheets.length,1);
    assert.ok(validateNestResult(r,items).ok);
  }
});

test('MaxRects V2: respeta gap y márgenes en extremos de hoja', async () => {
  const items=[piece('Panel',40,20,6)];
  const defs=[{id:'material',W:135,H:60,margin:2,gap:3,angles:[0]}];
  const r=await packRectangles({pieces:items,defs,order:'global'});
  assert.ok(validateNestResult(r,items).ok);
  assert.equal(r.sheets.flatMap(s=>s.items).length,6);
});

test('MaxRects V2: no pierde piezas al alternar tamaños y orientaciones', async () => {
  const items=[piece('Larga',120,30,3),piece('Media',65,45,4),
    piece('Corta',25,20,7),piece('Cuadrada',40,40,2)];
  const defs=[{id:'hoja',W:350,H:270,margin:5,gap:3,angles:[0,90]}];
  const r=await packRectangles({pieces:items,defs,order:'global',style:'short'});
  assert.ok(validateNestResult(r,items).ok);
  assert.equal(r.sheets.flatMap(s=>s.items).length,16);
});

test('MaxRects V2: no modifica los contornos DXF originales',async()=>{
  const p=piece('Chapa',90,40,3);
  p.holes=[[[10,10],[20,10],[20,20],[10,20]]];
  const snapshot=JSON.stringify(p);
  const defs=[{id:'hoja',W:250,H:150,margin:3,gap:2,angles:[0,90]}];
  const r=await packRectangles({pieces:[p],defs,order:'global'});
  assert.equal(JSON.stringify(p),snapshot);
  assert.equal(r.sheets.flatMap(s=>s.items).length,3);
  assert.ok(validateNestResult(r,[p]).ok);
});

test('MaxRects V2: resultado reproducible y sin pérdida de piezas por formato', async()=>{
  const pieces=[piece('A',48,67,5),piece('B',70,22,7),piece('C',31,39,4)];
  const defs=[
    {id:'grande',W:270,H:180,margin:2,gap:2,angles:[0,90]},
    {id:'pequeña',W:160,H:130,margin:2,gap:2,angles:[0,90]},
  ];
  const a=await packRectangles({pieces,defs,order:'global'});
  const b=await packRectangles({pieces,defs,order:'global'});
  const signature=r=>r.sheets.map(s=>[s.def.id,s.items.map(p=>[p.name,p.angle,p.bb])]);
  assert.deepEqual(signature(a),signature(b));
  assert.ok(validateNestResult(a,pieces).ok);
});

test('MaxRects V2: pruebas reproducibles de lotes mixtos sin colisiones',async()=>{
  let seed=19123;
  const rand=()=>{ seed=(Math.imul(seed,1664525)+1013904223)>>>0;return seed/4294967296; };
  for(let round=0;round<12;round++) {
    const pieces=Array.from({length:6},(_,i)=>
      piece('Prueba-'+i,10+Math.floor(rand()*90),10+Math.floor(rand()*75),1+Math.floor(rand()*3)));
    const defn={id:'stock',W:260,H:220,margin:3,gap:round%3,angles:[0,90]};
    for(const mode of ['area','global']) {
      const plan=await packRectangles({pieces,defs:[defn],order:mode,style:'short'});
      const check=validateNestResult(plan,pieces);
      assert.ok(check.ok,JSON.stringify({round,mode,issues:check.issues}));
      assert.equal(plan.unplaced.length,0);
    }
  }
});

test('MaxRects V2: la caja DXF rotada coincide con el contorno exportado',async()=>{
  const pieceA=piece('Rect',90,30,2);
  const stock={id:'sheet',W:60,H:200,margin:2,gap:2,angles:[0,90]};
  const plan=await packRectangles({pieces:[pieceA],defs:[stock],order:'global'});
  assert.equal(plan.unplaced.length,0);
  assert.ok(validateNestResult(plan,[pieceA]).ok);
  for(const item of plan.sheets.flatMap(s=>s.items)) {
    const xs=item.poly.map(p=>p[0]),ys=item.poly.map(p=>p[1]);
    assert.ok(Math.abs(Math.min(...xs)-item.bb.minX)<1e-6);
    assert.ok(Math.abs(Math.max(...xs)-item.bb.maxX)<1e-6);
    assert.ok(Math.abs(Math.min(...ys)-item.bb.minY)<1e-6);
    assert.ok(Math.abs(Math.max(...ys)-item.bb.maxY)<1e-6);
  }
});

test('MaxRects V2: piezas giradas 45° mantienen su contorno y separación',async()=>{
  const item=piece('Panel',50,25,7);
  const defs=[{id:'stock',W:190,H:170,margin:4,gap:3,angles:[0,45,90]}];
  const result=await packRectangles({pieces:[item],defs,order:'global',style:'short'});
  assert.ok(validateNestResult(result,[item]).ok);
  assert.equal(result.sheets.flatMap(s=>s.items).length,7);
  for(const p of result.sheets.flatMap(s=>s.items))
    assert.ok([0,45,90].includes(p.angle));
});

test('MaxRects V2: contorno cóncavo conserva geometría y no invade vecinos',async()=>{
  const concave={name:'Escuadra',outer:[[0,0],[70,0],[70,20],[40,20],[40,55],[0,55]],
    holes:[],area:2800,qty:5};
  const defs=[{id:'stock',W:220,H:190,margin:5,gap:4,angles:[0,45,90]}];
  const plan=await packRectangles({pieces:[concave],defs,order:'global',style:'area'});
  assert.equal(plan.unplaced.length,0);
  assert.equal(plan.sheets.flatMap(sh=>sh.items).length,5);
  assert.ok(validateNestResult(plan,[concave]).ok);
  assert.equal(plan.sheets[0].items[0].poly.length,concave.outer.length);
});

test('comparador de calidad: prefiere un retazo rectangular continuo, no huecos dispersos',()=>{
  const def={id:'stock',W:100,H:100,margin:0,gap:0};
  const item=(name,x,y,w,h)=>({name,area:w*h,bb:{minX:x,minY:y,maxX:x+w,maxY:y+h}});
  const compact={sheets:[{def,items:[
    item('P1',0,0,50,50),item('P2',50,0,50,50)]}],unplaced:[]};
  const fragmented={sheets:[{def,items:[
    item('P1',0,0,50,50),item('P2',50,50,50,50)]}],unplaced:[]};
  assert.equal(measureNest(compact).purchased,measureNest(fragmented).purchased);
  assert.ok(measureNest(compact).largestRemnant>measureNest(fragmented).largestRemnant);
  assert.equal(betterNest(compact,fragmented),true);
});

test('plan final: nunca peor que MaxRects clásico en consumo con el mismo lote',async()=>{
  const pieces=[
    piece('Chapa principal',340,700,2),piece('Placa',240,360,3),
    piece('Refuerzo',60,420,4),piece('Soporte',70,95,8),
  ];
  const defs=[{id:'A',W:1220,H:2440,margin:10,gap:3,angles:[0,90]}];
  const baseline=await packRectangles({pieces,defs,order:'area',style:'short'});
  const result=await nestGroup({pieces,defs});
  assert.equal(result.unplaced.length,0);
  assert.ok(validateNestResult(result,pieces).ok);
  assert.equal(betterNest(baseline,result),false);
  assert.equal(result.sheets.reduce((a,s)=>a+s.items.length,0),17);
});

test('rectángulos libres no invaden contornos ni márgenes',()=>{
  const def={id:'A',W:100,H:70,margin:5,gap:2};
  const plan={def,items:[
    {bb:{minX:5,minY:5,maxX:45,maxY:35},area:1200},
    {bb:{minX:47,minY:5,maxX:77,maxY:25},area:600},
  ]};
  const regions=freeRectangles(plan);
  assert.ok(regions.length>0);
  for(const r of regions) {
    assert.ok(r.x>=5-1e-7 && r.y>=5-1e-7);
    assert.ok(r.x+r.w<=95+1e-7 && r.y+r.h<=65+1e-7);
    for(const it of plan.items){
      const b=it.bb;
      const intersects=r.x<b.maxX-1e-7&&r.x+r.w>b.minX+1e-7&&
        r.y<b.maxY-1e-7&&r.y+r.h>b.minY+1e-7;
      assert.equal(intersects,false);
    }
  }
});

test('perfiles: clasifica retazos recuperables sin alterar el balance de material',()=>{
  const r=optimizeProfile({
    family:'PTR rectangular',material:'Acero al carbón',section:'2x1',
    stockLength:6000,kerf:3,trimStart:10,trimEnd:10,minReusable:700,
    cuts:[{name:'Travesaño',length:2000,qty:4}],
  });
  assert.equal(r.pieces,4);
  assert.ok(Math.abs(r.reusableRemnant+r.shortRemnant-r.remnant)<1e-6);
  assert.equal(r.minimumReusable,700);
  assert.equal(r.reusableBars,r.bars.filter(b=>b.remaining>=700).length);
});

test('perfiles: longitudes comerciales alternativas reducen desperdicio frente a barras cortas',()=>{
  const p={
    family:'Solera',section:'3/16 x 2',material:'A36',
    stockLength:1000,stockLengths:[2000],kerf:0,trimStart:0,trimEnd:0,minReusable:300,
    cuts:[{name:'Largo',length:900,qty:2}],
  };
  const result=optimizeProfile(p);
  assert.equal(result.pieces,2);
  assert.equal(result.bars.length,1);
  assert.equal(result.bars[0].stockLength,2000);
  assert.equal(result.gross,2000);
  assert.equal(result.remnant,200);
  assert.ok(Math.abs(result.net+result.kerf+result.trims+result.remnant-result.gross)<1e-8);
});
test('perfiles: combinaciones de longitudes conservan piezas y balance',()=>{
  const p={family:'PTR',section:'2x2',material:'A36',
    stockLength:6000,stockLengths:[3000,12000],kerf:3,trimStart:15,trimEnd:15,
    cuts:[{name:'A',length:2900,qty:4},{name:'B',length:1500,qty:5}]};
  const r=optimizeProfile(p);
  assert.equal(r.pieces,9);
  assert.equal(r.bars.flatMap(b=>b.items).length,9);
  assert.ok(Math.abs(r.net+r.kerf+r.trims+r.remnant-r.gross)<1e-6);
});

test('motor poligonal con gap cero aprovecha borde compartido sin invadir piezas', async () => {
  const parts=[piece('Cuadro',50,50,4)];
  const defs=[{id:'justa',W:100,H:100,margin:0,gap:0,angles:[0,90]}];
  const plan=await nestGroup({pieces:parts,defs,singlePass:true});
  assert.equal(plan.sheets.length,1);
  assert.equal(plan.unplaced.length,0);
  assert.ok(validateNestResult(plan,parts).ok);
  for(const sh of plan.sheets){
    for(let i=0;i<sh.items.length;i++)for(let j=i+1;j<sh.items.length;j++){
      const a=sh.items[i].bb,b=sh.items[j].bb;
      const overlapX=Math.min(a.maxX,b.maxX)-Math.max(a.minX,b.minX);
      const overlapY=Math.min(a.maxY,b.maxY)-Math.max(a.minY,b.minY);
      assert.ok(overlapX<=1e-7||overlapY<=1e-7);
    }
  }
});
test('motor poligonal con gap positivo conserva distancia real', async () => {
  const parts=[piece('Cuadro',50,50,4)];
  const defs=[{id:'separada',W:102,H:102,margin:0,gap:2,angles:[0,90]}];
  const plan=await nestGroup({pieces:parts,defs,singlePass:true});
  assert.equal(plan.sheets.length,1);
  assert.ok(validateNestResult(plan,parts).ok);
  for(const sh of plan.sheets)for(let i=0;i<sh.items.length;i++)
    for(let j=i+1;j<sh.items.length;j++)
      assert.ok(polyDistance(sh.items[i].poly,sh.items[j].poly)>=2-1e-7);
});
