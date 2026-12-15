import test from 'node:test';
import assert from 'node:assert/strict';
import { createSheetProject, readSheetProject, projectFilename } from '../js/project-io.js';
import { parseDXF, inspectDXFUnits } from '../js/dxf.js';
const poly=[[0,0],[50,0],[50,30],[0,30]];
const data={
  unit:'in',meta:{project:'Mesa 1',assembly:'Assembly',preparedBy:'Taller'},
  parts:[{name:'Placa',qty:5,material:'Acero al carbón',calibre:'Calibre 11',
    geom:{outer:poly,holes:[],area:1500},error:null}],
  defs:[{id:1,material:'Acero al carbón',calibre:'Calibre 11',
    W:48,H:96,margin:.4,gap:.12,angles:'0,90'}],
};
test('proyecto de láminas guarda y restaura geometría y unidades',()=>{
  const original=createSheetProject(data);
  const recovered=readSheetProject(JSON.parse(JSON.stringify(original)));
  assert.deepEqual(recovered,original);
  assert.equal(recovered.parts[0].qty,5);
  assert.equal(projectFilename('Mesa 1'),'Mesa_1.nesting.json');
});
test('proyecto rechaza dimensiones fuera de margen o no finitas',()=>{
  assert.throws(()=>createSheetProject({...data,defs:[{...data.defs[0],margin:25}]}));
  assert.throws(()=>createSheetProject({...data,parts:[{...data.parts[0],geom:
    {...data.parts[0].geom,outer:[[0,0],[1,1],[Infinity,0]]}}]}));
});
test('unidades DXF desde HEADER reconocidas en pulgadas y milímetros',()=>{
  const prefix='0\nSECTION\n2\nHEADER\n9\n$INSUNITS\n70\n';
  assert.equal(inspectDXFUnits(prefix+'1\n0\nENDSEC').unit,'in');
  assert.equal(inspectDXFUnits(prefix+'4\n0\nENDSEC').unit,'mm');
  assert.equal(inspectDXFUnits('0\nEOF').unit,null);
});
test('rechaza entidades de corte SPLINE no interpretadas',()=>{
  const dxf='0\nSECTION\n2\nENTITIES\n0\nSPLINE\n8\n0\n0\nENDSEC\n0\nEOF\n';
  assert.throws(()=>parseDXF(dxf),/SPLINE/);
});
test('círculo de radio 10 se aproxima con tolerancia controlada',()=>{
  const dxf='0\nSECTION\n2\nENTITIES\n0\nCIRCLE\n10\n0\n20\n0\n40\n10\n0\nENDSEC\n0\nEOF\n';
  const part=parseDXF(dxf);
  assert.ok(part.outer.length>48);
  assert.ok(Math.abs(part.area-Math.PI*100)<0.25);
});
