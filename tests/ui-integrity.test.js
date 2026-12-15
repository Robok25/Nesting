import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const html=readFileSync(new URL('../index.html',import.meta.url),'utf8');
const app=readFileSync(new URL('../js/app.js',import.meta.url),'utf8');
const profiles=readFileSync(new URL('../js/profiles.js',import.meta.url),'utf8');
function ids(code,pattern) {
  return [...code.matchAll(pattern)].map(m=>m[1]);
}
test('la interfaz tiene los elementos utilizados por las funciones principales',()=>{
  const hardcoded=[...ids(app,/\$\('([A-Za-z][\w-]*)'\)/g),
    ...ids(profiles,/\$p\('([A-Za-z][\w-]*)'\)/g)];
  const dynamic=new Set(['profileResultProjectValue','profileResultAssemblyValue',
    'profileResultPreparedValue']);
  for(const id of new Set(hardcoded)) {
    assert.ok(html.includes('id="'+id+'"')||dynamic.has(id),
      'Falta control de interfaz: '+id);
  }
});
test('los módulos de láminas y perfiles se cargan independientemente',()=>{
  assert.match(html,/type="module" src="\.\/js\/app\.js\?v=\d+"/);
  assert.match(html,/type="module" src="\.\/js\/profiles\.js\?v=\d+"/);
  assert.ok(html.includes('id="sheetApp"'));
  assert.ok(html.includes('id="profileApp"'));
});
