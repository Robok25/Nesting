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
  assert.equal(await page.locator('#cutSequence').isEnabled(),true);
  const sequenceDownload=page.waitForEvent('download');
  await page.locator('#cutSequence').click();
  assert.match((await sequenceDownload).suggestedFilename(),/orden_corte\.csv/);
  const inventoryDownload=page.waitForEvent('download');
  await page.locator('#saveRemnantInventory').click();
  assert.match((await inventoryDownload).suggestedFilename(),/inventario_retazos\.json/);
  await page.locator('[data-panel="sheetsPanel"]').click();
  await page.locator('#confirmRemnantMeasurements').check();
  await page.locator('#remnantFile').setInputFiles({
    name:'retazos.json',mimeType:'application/json',
    buffer:Buffer.from(JSON.stringify({
      format:'nesting-remnant-inventory',version:1,unit:'mm',
      items:[{id:'TEST-1',W:250,H:200,material:'Acero al carbón',
        calibre:'Calibre 11',qty:1,verified:false,source:'Retazo medido'}],
    })),
  });
  await page.getByText(/retazo\(s\) importados/).waitFor();
  assert.equal(await page.locator('#defs .defcard').count(),2);
  // Nueva interfaz: navegación izquierda, coherencia visual y responsive.
  assert.equal(await page.locator('#workspaceSidebar').isVisible(),true);
  assert.equal(await page.locator('#workspaceTopbar').isVisible(),true);
  const theme=await page.locator('body').evaluate(node=>getComputedStyle(node).backgroundColor);
  assert.equal(theme,'rgb(11, 21, 30)');
  await page.locator('#workspaceSidebar [data-workspace="profiles"]').click();
  assert.equal(await page.locator('#profileApp').isVisible(),true);
  assert.equal(await page.locator('#sheetApp').isVisible(),false);
  await page.locator('#workspaceSidebar [data-workspace="filesPanel"]').click();
  assert.equal(await page.locator('#sheetApp').isVisible(),true);
  assert.equal(await page.locator('#filesPanel').isVisible(),true);
  await page.locator('#workspaceSidebar [data-workspace="home"]').click();
  assert.equal(await page.locator('#homeScreen').isVisible(),true);
  // Comprobar que el menú móvil no produce desbordamiento horizontal.
  await page.setViewportSize({width:390,height:844});
  assert.equal(await page.locator('#workspaceMenu').isVisible(),true);
  await page.locator('#workspaceMenu').click();
  assert.equal(await page.locator('#workspaceSidebar').isVisible(),true);
  assert.equal(await page.locator('#workspaceMenu').getAttribute('aria-expanded'),'true');
  await page.locator('#workspaceSidebar [data-workspace="profiles"]').click();
  assert.equal(await page.locator('#profileApp').isVisible(),true);
  assert.equal(await page.locator('#workspaceMenu').getAttribute('aria-expanded'),'false');
  const width=await page.evaluate(()=>({
    screen:document.documentElement.clientWidth,
    content:document.documentElement.scrollWidth,
  }));
  assert.ok(width.content<=width.screen+2,'La interfaz móvil genera desplazamiento horizontal: '+JSON.stringify(width));
  assert.deepEqual(errors,[],'Errores de JavaScript en el navegador: '+errors.join('; '));
  console.log('Browser smoke: OK (cálculo DXF, navegación oscura y menú móvil)');
} finally {
  await browser.close();
}
