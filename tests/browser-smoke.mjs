import assert from 'node:assert/strict';
import { chromium } from 'playwright';

const browser=await chromium.launch({headless:true,channel:'chrome',args:['--no-sandbox']});
const page=await browser.newPage({viewport:{width:1366,height:900}});
const errors=[];
page.on('pageerror',error=>errors.push(error.message));
try {
  await page.goto('http://127.0.0.1:8000/',{waitUntil:'networkidle'});
  await page.locator('#openSheets').click();
  await page.locator('#saveSheetProject').waitFor({state:'visible'});
  assert.equal(await page.locator('#sheetApp').isVisible(),true);
  await page.locator('#goHome').click();
  await page.locator('#openProfiles').click();
  await page.locator('#saveProfileProject').waitFor({state:'visible'});
  assert.equal(await page.locator('#profileApp').isVisible(),true);
  await page.locator('#addProfile').click();
  assert.ok(await page.locator('.p-profile-card').count()>=1);
  await page.locator('#profileHome').click();
  await page.locator('#openSheets').click();
  const dxf=[
    '0','SECTION','2','ENTITIES','0','LWPOLYLINE','90','4','70','1',
    '10','0','20','0','10','100','20','0','10','100','20','50',
    '10','0','20','50','0','ENDSEC','0','EOF',''
  ].join('\n');
  await page.locator('#dxf').setInputFiles({
    name:'PruebaIntegracion.dxf',mimeType:'application/dxf',buffer:Buffer.from(dxf),
  });
  await page.locator('#pieces tr').first().waitFor();
  assert.equal(await page.locator('#pieces tr').count(),1);
  await page.locator('#pieces tr').first().locator('select').nth(0).selectOption('Acero al carbón');
  await page.locator('#pieces tr').first().locator('select').nth(1).selectOption('Calibre 11');
  await page.locator('[data-panel="sheetsPanel"]').click();
  await page.locator('#addDef').click();
  assert.equal(await page.locator('#defs .defcard').count(),1);
  await page.locator('#defs .defcard').first().locator('select').nth(0).selectOption('Acero al carbón');
  await page.locator('#defs .defcard').first().locator('select').nth(1).selectOption('Calibre 11');
  await page.locator('#calc').click();
  await page.locator('#summary p.big').waitFor({timeout:20000});
  assert.match(await page.locator('#summary p.big').innerText(),/Láminas necesarias: 1/);
  assert.equal(await page.locator('#resultPanel').isVisible(),true);
  assert.equal(await page.locator('#exportCutList').isEnabled(),true);
  assert.deepEqual(errors,[],'Errores de JavaScript en el navegador: '+errors.join('; '));
  console.log('Browser smoke: OK (navegación, DXF y ambos módulos)');
} finally {
  await browser.close();
}
