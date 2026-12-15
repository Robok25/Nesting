import test from 'node:test';
import assert from 'node:assert/strict';
import { compactPlan } from '../js/compact-plan.js';
import { validateNestResult } from '../js/nester.js';
import { measureNest } from '../js/nest-quality.js';
const rect=(name,x,y,w,h)=>({name,area:w*h,angle:0,
  poly:[[x,y],[x+w,y],[x+w,y+h],[x,y+h]],holes:[],
  bb:{minX:x,minY:y,maxX:x+w,maxY:y+h}});
const def={id:1,W:100,H:100,margin:3,gap:2,angles:[0,90]};
test('compactación reubica piezas desconectadas sin perder gap',()=>{
  const a=rect('A',20,20,20,20),b=rect('B',60,60,15,15);
  const plan={sheets:[{def,items:[a,b]}],unplaced:[]};
  const before=measureNest(plan);
  compactPlan(plan);
  assert.equal(validateNestResult(plan,[{name:'A',qty:1},{name:'B',qty:1}]).ok,true);
  assert.ok(a.bb.minX<=20&&a.bb.minY<=20);
  assert.ok(measureNest(plan).compactness<=before.compactness+1e-8);
});
test('compactador conserva la geometría de los barrenos',()=>{
  const a=rect('A',15,18,20,20);
  a.holes=[[[20,22],[23,22],[23,25],[20,25]]];
  const originalArea=a.area;
  const plan={sheets:[{def,items:[a]}],unplaced:[]};
  compactPlan(plan);
  assert.equal(a.holes.length,1);
  assert.equal(a.area,originalArea);
  assert.equal(validateNestResult(plan,[{name:'A',qty:1}]).ok,true);
});
