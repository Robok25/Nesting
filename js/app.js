import { parseDXF, inspectDXFUnits } from './dxf.js';
import { nestGroup, centroid } from './nester.js';
import { createSheetProject, readSheetProject, projectFilename } from './project-io.js';
import { freeRectangles } from './nest-quality.js';
import { makeRemnantInventory, readRemnantInventory, remnantToSheetDefs } from './remnant-inventory.js';
import { prepareCutSequence, cutSequenceCSV } from './cut-preparation.js';

const $ = (id) => document.getElementById(id);
const NS = 'http://www.w3.org/2000/svg';
const ANGLE_OPTIONS = [
  { value: '0,90', label: '0° y 90°' },
  { value: '0,45,90', label: '0°, 45° y 90°' },
];
const MATERIAL_OPTIONS = [
  'Acero al carbón',
  'Acero galvanizado',
  'Acero inoxidable 304',
  'Acero inoxidable 316',
  'Aluminio',
];
const CALIBRE_OPTIONS = [
  'Calibre 10', 'Calibre 11', 'Calibre 12', 'Calibre 14', 'Calibre 16',
  'Calibre 18', 'Calibre 20', 'Calibre 22', 'Calibre 24', 'Calibre 26', 'Calibre 28', 'Calibre 30',
  'Placa 1/8 in', 'Placa 3/16 in', 'Placa 1/4 in', 'Placa 3/8 in', 'Placa 1/2 in',
];

// Estado solo en memoria. No se usa localStorage ni IndexedDB.
let files = [];   // { name, qty, material, calibre, geom, error }
let defs = [];    // { id, material, calibre, W, H, margin, gap, angles }
let result = null;
let nextId = 1;
let labelScale = 1;   // 0.5 a 1.5, relativo al tamaño de cada pieza
let showLabels = true;
let unitMode = 'mm'; // La unidad es única para todos los DXF y láminas de esta sesión.

const unitLabel = () => unitMode === 'in' ? 'in' : 'mm';
const areaUnitLabel = () => unitMode === 'in' ? 'in²' : 'mm²';
const unitToMm = () => unitMode === 'in' ? 25.4 : 1;
// Muestra u oculta la capa de carga con el texto de progreso
const statusBox = {
  set textContent(t) {
    $('loading').hidden = !t;
    $('loadingText').textContent = t || '';
  },
};

const keyOf = (m, c) => `${m.trim().toUpperCase()}|${c.trim().toUpperCase()}`;
const defLabel = (d) => `${d.material.trim()} · ${d.calibre.trim()} · ${d.W} × ${d.H} ${unitLabel()}`;

function updateUnitsUI() {
  const u = unitLabel();
  $('areaHeader').textContent = `Área ${areaUnitLabel()}`;
  $('units').disabled = files.length > 0 || defs.length > 0;
  document.querySelectorAll('[data-unit-label]').forEach((n) => { n.textContent = u; });
}
const parseAngles = (s) => s.split(',').map(Number);

function el(tag, props = {}, children = []) {
  const n = document.createElement(tag);
  Object.assign(n, props);
  for (const c of children) n.append(c);
  return n;
}

function input(type, value, onInput, extra = {}) {
  const n = el('input', { type, value, ...extra });
  n.addEventListener('input', () => onInput(type === 'number' ? parseFloat(n.value) : n.value));
  return n;
}

function dropdown(value, options, onChange, placeholder = 'Seleccionar...', disabled = false) {
  const n = el('select', { disabled });
  n.append(el('option', { value: '', textContent: placeholder }));
  options.forEach((option) => n.append(el('option', { value: option, textContent: option })));
  if (value && !options.includes(value)) {
    n.append(el('option', { value, textContent: `Personalizado: ${value}` }));
  }
  n.append(el('option', { value: '__OTHER__', textContent: 'Otro (escribir...)' }));
  n.value = value || '';
  n.addEventListener('change', () => {
    if (n.value === '__OTHER__') {
      const custom = prompt('Escribe el valor personalizado:');
      if (custom && custom.trim()) {
        const v = custom.trim();
        if (![...n.options].some((o) => o.value === v)) n.insertBefore(el('option', { value: v, textContent: `Personalizado: ${v}` }), n.lastElementChild);
        n.value = v;
        onChange(v);
        invalidateSheetResult();
      } else n.value = value || '';
      return;
    }
    onChange(n.value);
    invalidateSheetResult();
  });
  return n;
}

// Evita descargar un plano que ya no corresponde a las entradas actuales.
function invalidateSheetResult() {
  if (!result) return;
  result = null;
  $('finalize').disabled = true;
  $('exportDxf').disabled = true;
  $('exportCutList').disabled = true;
  $('exportRemnants').disabled = true;
  $('saveRemnantInventory').disabled = true;
  $('cutSequence').disabled = true;
  $('saveRemnantInventory').disabled = true;
  $('cutSequence').disabled = true;
  $('summary').replaceChildren();
  $('results').replaceChildren();
  $('pdfStatus').textContent = 'Se modificaron las entradas. Vuelve a calcular para exportar un plano actualizado.';
}
for (const id of ['pieces', 'defs']) {
  $(id).addEventListener('input', invalidateSheetResult);
  $(id).addEventListener('change', invalidateSheetResult);
}
$('pieces').addEventListener('click', (e) => {
  if (e.target.closest('button')) invalidateSheetResult();
});
$('defs').addEventListener('click', (e) => {
  if (e.target.closest('button')) invalidateSheetResult();
});
$('addDef').addEventListener('click', invalidateSheetResult);
$('bulkMaterialBtn').addEventListener('click', invalidateSheetResult);
$('bulkCalibreBtn').addEventListener('click', invalidateSheetResult);

// Copia explícita del proyecto, sin almacenamiento silencioso.
function downloadLocal(content, filename, mime) {
  const blob=new Blob([content],{type:mime});
  const url=URL.createObjectURL(blob);
  const link=document.createElement('a');
  link.href=url;link.download=filename;
  document.body.append(link);link.click();link.remove();
  setTimeout(()=>URL.revokeObjectURL(url),1000);
}
$('saveSheetProject').addEventListener('click',()=>{
  try {
    const project=createSheetProject({
      unit:unitMode,
      meta:{project:$('projectName').value,assembly:$('assemblyName').value,
        preparedBy:$('preparedBy').value},
      parts:files,defs,
    });
    downloadLocal(JSON.stringify(project,null,2),
      projectFilename(project.meta.project),'application/json');
    $('projectFileStatus').textContent='Proyecto editable guardado.';
  } catch(error) { $('projectFileStatus').textContent=error.message; }
});
$('loadSheetProject').addEventListener('click',()=>$('sheetProjectFile').click());
$('sheetProjectFile').addEventListener('change',async(e)=>{
  const file=e.target.files?.[0];e.target.value='';
  if(!file)return;
  if(file.size>25*1024*1024) {
    $('projectFileStatus').textContent='Archivo mayor a 25 MB.';
    return;
  }
  try {
    const parsed=readSheetProject(JSON.parse(await file.text()));
    if((files.length||defs.length) &&
       !confirm('¿Reemplazar el proyecto actual? Guarda antes una copia si deseas conservarlo.'))return;
    invalidateSheetResult();
    files=parsed.parts;
    defs=parsed.defs.map((d,i)=>({...d,id:i+1}));
    nextId=defs.length+1;
    unitMode=parsed.unit;
    $('units').value=unitMode;
    $('projectName').value=parsed.meta.project;
    $('assemblyName').value=parsed.meta.assembly;
    $('preparedBy').value=parsed.meta.preparedBy;
    const inch=unitMode==='in';
    $('capW').value=inch?48:1220;
    $('capH').value=inch?96:2440;
    $('capMargin').value=inch?0.4:10;
    $('capGap').value=inch?0.12:3;
    updateUnitsUI();renderPieces();renderDefs();showPanel('filesPanel');
    $('projectFileStatus').textContent='Proyecto restaurado. Recalcula antes de exportar.';
  } catch(err) { $('projectFileStatus').textContent='No se pudo abrir: '+err.message; }
});
$('exportCutList').addEventListener('click',()=>{
  if(!result||result.unplaced.length)return;
  const rows=[['Lámina','Material','Calibre','Pieza','Ítem','Rotación (°)','X','Y','Ancho','Alto','Unidad']];
  for(let i=0;i<result.sections.length;i++){
    const sh=result.sections[i];
    for(let j=0;j<sh.items.length;j++){
      const it=sh.items[j],b=it.bb;
      rows.push([i+1,sh.def.material,sh.def.calibre,it.name,j+1,it.angle,
        b.minX.toFixed(4),b.minY.toFixed(4),(b.maxX-b.minX).toFixed(4),
        (b.maxY-b.minY).toFixed(4),unitLabel()]);
    }
  }
  const csv='\uFEFF'+rows.map(r=>r.map(v=>'"'+String(v).replaceAll('"','""')+'"').join(',')).join('\r\n');
  downloadLocal(csv,'nesting_lista_cortes.csv','text/csv;charset=utf-8');
});

$('exportRemnants').addEventListener('click',()=>{
  if(!result||result.unplaced.length)return;
  const rows=[['Lámina','Material','Calibre','Ancho libre','Alto libre','X','Y','Unidad','Nota']];
  for(let i=0;i<result.sections.length;i++){
    const sh=result.sections[i];
    const minW=Math.max(sh.def.gap*2,sh.def.W*0.08);
    const minH=Math.max(sh.def.gap*2,sh.def.H*0.08);
    // Solo UNA zona principal de cada lámina: las regiones maximales
    // se superponen entre sí, por lo que no deben contarse como
    // múltiples retazos independientes.
    const remnant=freeRectangles(sh)
      .filter(r=>r.w>=minW&&r.h>=minH)
      .sort((a,b)=>b.w*b.h-a.w*a.h)[0];
    if(!remnant)continue;
    rows.push([i+1,sh.def.material,sh.def.calibre,
      remnant.w.toFixed(4),remnant.h.toFixed(4),
      remnant.x.toFixed(4),remnant.y.toFixed(4),unitLabel(),
      'Área rectangular libre conservadora. Verificar físicamente antes de reutilizar.']);
  }
  const csv='\uFEFF'+rows.map(row=>row.map(v=>'"'+String(v).replaceAll('"','""')+'"').join(',')).join('\r\n');
  downloadLocal(csv,'nesting_retasos_rectangulares.csv','text/csv;charset=utf-8');
});

// Inventario explícito de retazos. No se almacena permanentemente
// ni se marcan como verificados retazos sin confirmación del operario.
$('saveRemnantInventory').addEventListener('click',()=>{
  if(!result||result.unplaced.length)return;
  const min=unitMode==='in'?3:75;
  const inventory=makeRemnantInventory(result.sections,unitMode,min,min);
  if(!inventory.items.length) {
    $('pdfStatus').textContent='No se detectaron retazos rectangulares de tamaño suficiente.';
    return;
  }
  downloadLocal(JSON.stringify(inventory,null,2),
    'nesting_inventario_retazos.json','application/json');
  $('pdfStatus').textContent='Inventario descargado. Verifica y mide físicamente cada retazo antes de reutilizarlo.';
});
$('importRemnants').addEventListener('click',()=>$('remnantFile').click());
$('remnantFile').addEventListener('change',async(e)=>{
  const file=e.target.files?.[0];e.target.value='';
  if(!file)return;
  if(file.size>3*1024*1024) {
    $('remnantStatus').textContent='Inventario demasiado grande.';return;
  }
  try{
    const data=readRemnantInventory(JSON.parse(await file.text()));
    if(!$('confirmRemnantMeasurements').checked)
      throw new Error('Marca la confirmación después de medir físicamente todos los retazos.');
    const verified={...data,items:data.items.map(i=>({...i,verified:true}))};
    const imported=remnantToSheetDefs(verified,nextId,unitMode);
    if(!imported.length)throw new Error('El inventario no tiene retazos.');
    // Se exige verificación en el JSON para impedir cortar con medidas
    // estimadas automáticamente que aún no se han contrastado.
    const existing=new Set(defs.filter(d=>d.remnantId).map(d=>d.remnantId));
    const fresh=imported.filter(d=>!existing.has(d.remnantId));
    if(!fresh.length)throw new Error('Estos retazos ya están cargados.');
    for(const def of fresh)def.id=nextId++;
    defs.push(...fresh);
    invalidateSheetResult();
    renderDefs();
    $('remnantStatus').textContent=fresh.length+' retazo(s) importados. Cada uno tiene cantidad disponible limitada.';
  }catch(err){$('remnantStatus').textContent='No se importó: '+err.message;}
});
$('cutSequence').addEventListener('click',()=>{
  if(!result||result.unplaced.length)return;
  try{
    const operations=prepareCutSequence(result.sections);
    downloadLocal(cutSequenceCSV(operations,unitMode),
      'nesting_orden_corte.csv','text/csv;charset=utf-8');
    $('pdfStatus').textContent='Secuencia geométrica guardada: interiores antes de exteriores. No es G-code CNC.';
  }catch(err){$('pdfStatus').textContent='No se generó la secuencia: '+err.message;}
});

// ---------- Aplicar material o calibre a todas las piezas ----------
function fillSelect(id, options) {
  const sel = $(id);
  sel.append(el('option', { value: '', textContent: 'Seleccionar...' }));
  options.forEach((o) => sel.append(el('option', { value: o, textContent: o })));
}
fillSelect('bulkMaterial', MATERIAL_OPTIONS);
fillSelect('bulkCalibre', CALIBRE_OPTIONS);

function applyBulk(field, value, label) {
  if (!value) { alert(`Elige primero un ${label}.`); return; }
  const targets = files.filter((f) => !f.error);
  if (!targets.length) { alert('No hay DXF cargados.'); return; }
  if (!confirm(`¿Asignar ${label} "${value}" a las ${targets.length} pieza(s)? Se reemplazan los valores actuales.`)) return;
  targets.forEach((f) => (f[field] = value));
  invalidateSheetResult();
  renderPieces();
  $('fileMsg').textContent = `${label} "${value}" aplicado a ${targets.length} pieza(s).`;
}
$('bulkMaterialBtn').addEventListener('click', () => applyBulk('material', $('bulkMaterial').value, 'material'));
$('bulkCalibreBtn').addEventListener('click', () => applyBulk('calibre', $('bulkCalibre').value, 'calibre'));

// ---------- 1 y 2. Archivos y piezas ----------
$('dxf').addEventListener('change', async (e) => {
  const selected = Array.from(e.target.files || []);
  e.target.value = '';
  let added = 0, replaced = 0, skipped = 0, cancelled = 0;
  for (const file of selected) {
    if (!/\.dxf$/i.test(file.name)) { skipped++; continue; }
    const name = file.name.replace(/\.dxf$/i, '');
    const index = files.findIndex((item) => item.name.toLocaleLowerCase() === name.toLocaleLowerCase());
    let previous = null;
    if (index >= 0) {
      const answer = confirm('Ya existe "' + name + '".\n\n¿Deseas reemplazar el DXF existente?\nAceptar = reemplazar · Cancelar = omitir este archivo');
      if (!answer) { cancelled++; continue; }
      previous = files[index];
    }
    statusBox.textContent = `Leyendo ${name}…`;
    await new Promise((r) => setTimeout(r, 0));
    let entry;
    try {
      const raw=await file.text();
      const sourceUnit=inspectDXFUnits(raw);
      if(sourceUnit.unit && sourceUnit.unit!==unitMode) {
        throw new Error(`El DXF declara ${sourceUnit.unit === 'in' ? 'pulgadas' : 'milímetros'}, pero el proyecto está en ${unitLabel()}. Selecciona la unidad correcta antes de cargarlo.`);
      }
      entry = { name, qty: previous ? previous.qty : 1, material: previous ? previous.material : '', calibre: previous ? previous.calibre : '', geom: parseDXF(raw), error: null };
    } catch (err) {
      entry = { name, qty: previous ? previous.qty : 0, material: previous ? previous.material : '', calibre: previous ? previous.calibre : '', geom: null, error: err.message };
    }
    if (index >= 0) { files[index] = entry; replaced++; } else { files.push(entry); added++; }
  }
  files.sort((x, y) => x.name.localeCompare(y.name, 'es', { numeric: true }));
  updateUnitsUI();
  const messages = [];
  if (added) messages.push(`${added} agregado(s)`);
  if (replaced) messages.push(`${replaced} reemplazado(s)`);
  if (cancelled) messages.push(`${cancelled} duplicado(s) omitido(s)`);
  if (skipped) messages.push(`${skipped} archivo(s) no DXF ignorado(s)`);
  statusBox.textContent = '';
  $('fileMsg').textContent = messages.join(' · ') || 'No se agregaron archivos.';
  renderPieces();
  if (added || replaced) invalidateSheetResult();
});

function renderPieces() {
  const body = $('pieces');
  body.replaceChildren();
  $('piecesBox').hidden = files.length === 0;
  for (const f of files) {
    const disabled = !!f.error;
    body.append(
      el('tr', {}, [
        el('td', { textContent: f.name }),
        el('td', { textContent: f.geom ? f.geom.area.toLocaleString('es-MX', { maximumFractionDigits: unitMode === 'in' ? 2 : 0 }) : '—' }),
        el('td', {}, [input('number', f.qty, (v) => (f.qty = Math.max(0, parseInt(v, 10) || 0)), { min: 0, step: 1, disabled })]),
        el('td', {}, [dropdown(f.material, MATERIAL_OPTIONS, (v) => (f.material = v), 'Material...', disabled)]),
        el('td', {}, [dropdown(f.calibre, CALIBRE_OPTIONS, (v) => (f.calibre = v), 'Calibre...', disabled)]),
        el('td', { textContent: f.error ? 'Error: ' + f.error : 'OK', className: f.error ? 'err' : 'ok' }),
        el('td', {}, [el('button', { type: 'button', className: 'danger small', textContent: 'Quitar', onclick: () => {
          if (confirm(`¿Quitar el archivo "${f.name}" de la lista?`)) { files = files.filter((item) => item !== f); invalidateSheetResult(); renderPieces(); updateUnitsUI(); }
        } })]),
      ])
    );
  }
}

// ---------- 3. Láminas disponibles ----------
$('units').addEventListener('change', () => {
  if (files.length || defs.length) {
    alert('Para cambiar de unidad debes iniciar un cálculo nuevo. Todos los archivos y láminas deben usar la misma unidad.');
    $('units').value = unitMode;
    return;
  }
  unitMode = $('units').value === 'in' ? 'in' : 'mm';
  const inch = unitMode === 'in';
  $('capW').value = inch ? 48 : 1220;
  $('capH').value = inch ? 96 : 2440;
  $('capMargin').value = inch ? 0.4 : 10;
  $('capGap').value = inch ? 0.12 : 3;
  updateUnitsUI();
  renderDefs();
});

$('addDef').addEventListener('click', () => {
  const inch = unitMode === 'in';
  defs.push({ id: nextId++, material: '', calibre: '', W: inch ? 48 : 1220, H: inch ? 96 : 2440, margin: inch ? 0.4 : 10, gap: inch ? 0.12 : 3, angles: '0,90' });
  updateUnitsUI();
  renderDefs();
});

function renderDefs() {
  const box = $('defs');
  box.replaceChildren();
  defs.forEach((d, i) => {
    const angles = el('select', {}, ANGLE_OPTIONS.map((o) => el('option', { value: o.value, textContent: o.label })));
    angles.value = d.angles;
    angles.addEventListener('change', () => { d.angles = angles.value; invalidateSheetResult(); });
    box.append(
      el('div', { className: 'defcard' }, [
        el('div', { className: 'defhead', textContent:
          d.origin === 'retazo' ? `Retazo ${d.remnantId} · disponible ${d.available}`
          : `Lámina tipo ${i + 1}` }),
        el('div', { className: 'grid' }, [
          el('label', {}, [el('span', { textContent: 'Material' }), dropdown(d.material, MATERIAL_OPTIONS, (v) => (d.material = v), 'Material...')]),
          el('label', {}, [el('span', { textContent: 'Calibre' }), dropdown(d.calibre, CALIBRE_OPTIONS, (v) => (d.calibre = v), 'Calibre...')]),
          el('label', {}, [el('span', { textContent: `Ancho (${unitLabel()})` }), input('number', d.W, (v) => (d.W = v), { min: 1, step: 'any' })]),
          el('label', {}, [el('span', { textContent: `Alto (${unitLabel()})` }), input('number', d.H, (v) => (d.H = v), { min: 1, step: 'any' })]),
          el('label', {}, [el('span', { textContent: `Margen (${unitLabel()})` }), input('number', d.margin, (v) => (d.margin = v), { min: 0, step: 'any' })]),
          el('label', {}, [el('span', { textContent: `Gap (${unitLabel()})` }), input('number', d.gap, (v) => (d.gap = v), { min: 0, step: 'any' })]),
          el('label', {}, [el('span', { textContent: 'Rotaciones' }), angles]),
          ...(d.origin === 'retazo' ? [el('p', { className: 'small', textContent:
            'Retazo rectangular verificado · cantidad disponible: '+d.available+
            ' · el margen físico ya está descontado en sus medidas.' })] : []),
        ]),
        el('button', {
          className: 'danger small',
          textContent: 'Quitar',
          onclick: () => { defs.splice(i, 1); invalidateSheetResult(); renderDefs(); },
        }),
      ])
    );
  });
  updateUnitsUI();
}

// ---------- 4. Cálculo ----------
function validate() {
  const used = files.filter((f) => f.geom && f.qty > 0);
  if (!used.length) return 'Sube al menos un DXF y asigna cantidad mayor a 0.';
  const noMat = used.filter((f) => !f.material.trim() || !f.calibre.trim()).map((f) => f.name);
  if (noMat.length) return `Falta material o calibre en: ${noMat.join(', ')}`;
  const keys = new Set(used.map((f) => keyOf(f.material, f.calibre)));
  for (const k of keys) {
    if (!defs.some((d) => keyOf(d.material, d.calibre) === k)) {
      const [m, c] = k.split('|');
      return `No hay lámina definida para ${m} · ${c}. Agrégala en el paso 3.`;
    }
  }
  for (const d of defs) {
    if (!(d.W > 0 && d.H > 0) || !(d.margin >= 0) || !(d.gap >= 0) ||
      (d.available !== undefined && (!Number.isInteger(d.available)||d.available<1))) {
      return `Revisa las medidas de la lámina ${d.material || ''} ${d.calibre || ''}.`;
    }
  }
  return null;
}

$('calc').addEventListener('click', async () => {
  const err = validate();
  if (err) { alert(err); return; }

  const groups = new Map();
  for (const f of files) {
    if (!f.geom || f.qty <= 0) continue;
    const k = keyOf(f.material, f.calibre);
    if (!groups.has(k)) groups.set(k, []);
    groups.get(k).push({ name: f.name, outer: f.geom.outer, holes: f.geom.holes || [], area: f.geom.area, qty: f.qty });
  }

  $('calc').disabled = true;
  // No publicar resultados parciales ni planos obsoletos si hay un error.
  result = null;
  $('finalize').disabled = true;
  $('exportDxf').disabled = true;
  $('exportCutList').disabled = true;
  $('exportRemnants').disabled = true;
  const nextResult = { sections: [], unplaced: [] };
  try {
    for (const [k, pcs] of groups) {
      const gdefs = defs
        .filter((d) => keyOf(d.material, d.calibre) === k)
        .map((d) => ({ ...d, angles: parseAngles(d.angles) }));
      statusBox.textContent = `Acomodando ${k.split('|').join(' · ')}…`;
      const r = await nestGroup({
        pieces: pcs,
        defs: gdefs,
        onProgress: (i, t) => (statusBox.textContent = `${k.split('|').join(' · ')}: pieza ${i} de ${t}`),
      });
      nextResult.sections.push(...r.sheets.map((s) => s));
      nextResult.unplaced.push(...r.unplaced.map((n) => `${n} (${k.split('|').join(' · ')})`));
    }
    result = nextResult;
    renderResult();
  } catch (error) {
    result = null;
    $('finalize').disabled = true;
    $('exportDxf').disabled = true;
    $('pdfStatus').textContent = 'No se pudo validar el nesting. Corrige los datos antes de exportar.';
    alert('No se pudo completar un nesting seguro: ' + error.message);
  } finally {
    $('calc').disabled = false;
    statusBox.textContent = '';
  }
});

// Resumen por definición de lámina: cuántas láminas de cada tipo se usan.
function summaryRows() {
  return defs.map((d) => {
    const sheets = result.sections.filter((s) => s.def.id === d.id);
    const used = sheets.reduce((a, s) => a + s.items.reduce((b, it) => b + it.area, 0), 0);
    const total = sheets.length * d.W * d.H;
    const util = total ? (used / total) * 100 : 0;
    return { def: d, sheets, util, waste: Math.max(0, 100 - util) };
  });
}

function renderResult() {
  $('pdfStatus').textContent = '';
  const out = $('results');
  out.replaceChildren();
  const ctl = el('div', { className: 'label-controls' });
  const chk = el('input', { type: 'checkbox', checked: showLabels });
  chk.addEventListener('change', () => { showLabels = chk.checked; renderResult(); });
  ctl.append(
    el('label', { className: 'inline' }, [chk, el('span', { textContent: 'Mostrar números' })])
  );
  out.append(ctl);
  const rows = summaryRows();
  const totalSheets = rows.reduce((a, r) => a + r.sheets.length, 0);
  const requested = files.filter(f => f.geom && f.qty > 0).reduce((n, f) => n + f.qty, 0);
  const placed = result.sections.reduce((n, sh) => n + sh.items.length, 0);
  const complete = result.unplaced.length === 0;

  $('summary').replaceChildren(
    el('p', { className: 'big', textContent: complete
      ? `Láminas necesarias: ${totalSheets} · ${placed} de ${requested} piezas acomodadas`
      : `Resultado incompleto · ${placed} de ${requested} piezas acomodadas` }),
    el('p', { className: 'small', textContent: complete
      ? 'Distribución comparada por consumo de material y compactación. Revisa la vista previa antes de cortar.'
      : 'Faltan piezas por acomodar. Revisa las medidas disponibles, márgenes y rotaciones antes de fabricar.' }),
    el('table', {}, [
      el('thead', {}, [el('tr', {}, ['Lámina', 'Láminas necesarias', 'Uso', 'Merma'].map((t) => el('th', { textContent: t })))]),
      el('tbody', {}, rows.map((r) =>
        el('tr', {}, [
          el('td', { textContent: defLabel(r.def) }),
          el('td', { textContent: String(r.sheets.length) }),
          el('td', { textContent: r.sheets.length ? `${r.util.toFixed(1)}%` : '—' }),
          el('td', { textContent: r.sheets.length ? `${r.waste.toFixed(1)}%` : '—' }),
        ])
      )),
    ])
  );
  if (result.unplaced.length) {
    $('summary').append(el('p', { className: 'err', textContent: `No caben: ${result.unplaced.join(', ')}` }));
  }

  for (const r of rows) {
    if (!r.sheets.length) continue;
    out.append(el('h3', { textContent: defLabel(r.def) }));
    r.sheets.forEach((sh, i) => {
      const usedArea = sh.items.reduce((a, it) => a + it.area, 0);
      const totalArea = sh.def.W * sh.def.H;
      const usePct = totalArea ? usedArea / totalArea * 100 : 0;
      const wastePct = Math.max(0, 100 - usePct);
      const occupiedW = Math.max(...sh.items.map(it => it.bb.maxX)) - Math.min(...sh.items.map(it => it.bb.minX));
      const occupiedH = Math.max(...sh.items.map(it => it.bb.maxY)) - Math.min(...sh.items.map(it => it.bb.minY));
      const possibleRetazos=freeRectangles(sh)
        .filter(r=>r.w>=Math.max(sh.def.gap*2,sh.def.W*0.08) &&
                    r.h>=Math.max(sh.def.gap*2,sh.def.H*0.08))
        .sort((a,b)=>b.w*b.h-a.w*a.h);
      const principal=possibleRetazos[0];
      const retazoText=principal
        ? ` · Zona rectangular libre aprox. ${principal.w.toFixed(2)} × ${principal.h.toFixed(2)} ${unitLabel()}`
        : ' · Sin retazo rectangular grande detectado';
      const heading = el('p', { className: 'small metric', textContent:
        `Lámina ${i + 1} de ${r.sheets.length} · ${sh.items.length} piezas · Uso neto ${usePct.toFixed(1)}% · Sin usar ${wastePct.toFixed(1)}% · Bloque ocupado ${occupiedW.toFixed(1)} × ${occupiedH.toFixed(1)} ${unitLabel()}`+retazoText });
      sh.items.forEach((it, index) => { it.displayNumber = index + 1; });
      // Agrupa por pieza: número de item y cantidad en esta lámina
      const groups = new Map();
      sh.items.forEach((it) => {
        if (!groups.has(it.name)) groups.set(it.name, { nums: [], angles: new Set() });
        const g = groups.get(it.name);
        g.nums.push(it.displayNumber);
        g.angles.add(it.angle);
      });
      const rowsList = [...groups.entries()].map(([name, g]) =>
        el('tr', {}, [
          el('td', { className: 'nums', textContent: g.nums.join(', ') }),
          el('td', { textContent: name }),
          el('td', { className: 'qty', textContent: `× ${g.nums.length}` }),
          el('td', { className: 'muted', textContent: [...g.angles].map((a) => a + '°').join(' / ') }),
        ])
      );
      const list = el('table', { className: 'piece-table' }, [
        el('thead', {}, [el('tr', {}, ['Item', 'Pieza', 'Cant.', 'Giro'].map((t) => el('th', { textContent: t })))]),
        el('tbody', {}, rowsList),
        el('tfoot', {}, [el('tr', {}, [
          el('td', { textContent: '' }),
          el('td', { textContent: 'Total' }),
          el('td', { className: 'qty', textContent: `× ${sh.items.length}` }),
          el('td', { textContent: '' }),
        ])]),
      ]);
      const preview = el('div', { className: 'sheet-preview' }, [sheetSVG(sh)]);
      const detail = el('div', { className: 'detail' }, [el('div', { className: 'metric', textContent: 'Piezas en esta lámina' }), el('p', { className: 'muted', textContent: 'El número dentro del plano corresponde al item de esta lista.' }), el('div', { className: 'tablewrap' }, [list])]);
      out.append(heading, el('div', { className: 'result-sheet' }, [preview, detail]));
    });
  }
  $('finalize').disabled = false;
  $('exportDxf').disabled = !complete;
  $('exportCutList').disabled = !complete;
  $('exportRemnants').disabled = !complete;
  $('saveRemnantInventory').disabled = !complete;
  $('cutSequence').disabled = !complete;
  $('finalize').disabled = !complete;
  showPanel('resultPanel');
}

// ---------- Dibujo ----------
function sheetSVG(sh) {
  const { W, H } = sh.def;
  const svg = document.createElementNS(NS, 'svg');
  svg.setAttribute('viewBox', `0 0 ${W} ${H}`);
  svg.setAttribute('class', 'sheet');
  const add = (tag, attrs) => {
    const n = document.createElementNS(NS, tag);
    for (const k in attrs) n.setAttribute(k, attrs[k]);
    svg.append(n);
    return n;
  };
  add('rect', { x: 0, y: 0, width: W, height: H, class: 'bg' });
  for (const it of sh.items) {
    const d = it.poly
      .map(([x, y], i) => `${i ? 'L' : 'M'}${x.toFixed(2)} ${(H - y).toFixed(2)}`)
      .join(' ') + ' Z';
    add('path', { d, class: 'piece' });
    for (const hole of (it.holes || [])) {
      const hd = hole.map(([x, y], i) => `${i ? 'L' : 'M'}${x.toFixed(2)} ${(H - y).toFixed(2)}`).join(' ') + ' Z';
      add('path', { d: hd, fill: '#fff', stroke: '#0066b3', 'stroke-width': 1.4, 'vector-effect': 'non-scaling-stroke' });
    }
    if (showLabels && labelScale > 0) {
      const [cx, cy] = centroid(it.poly);
      const minDim = Math.min(it.bb.maxX - it.bb.minX, it.bb.maxY - it.bb.minY);
      const base = Math.min(W, H);
      const fs = Math.max(base * 0.008, Math.min(minDim * 0.42, base / 14)) * labelScale;
      if (fs >= base * 0.004) {
        const t = add('text', { x: cx.toFixed(2), y: (H - cy).toFixed(2), 'font-size': fs.toFixed(2), class: 'label' });
        t.textContent = String(it.displayNumber || sh.items.indexOf(it) + 1);
      }
    }
  }
  return svg;
}

// ---------- PDF ----------
// Mismo lenguaje visual que la pantalla de resultados: página 1 con datos generales
// y resumen; cada lámina en su página con plano a la izquierda y tabla de piezas a la derecha.
let logoCache = null;
async function getLogoData() {
  if (logoCache) return logoCache;
  try {
    const blob = await (await fetch('./icons/logo.png')).blob();
    logoCache = await new Promise((resolve) => {
      const fr = new FileReader();
      fr.onload = () => resolve(fr.result);
      fr.readAsDataURL(blob);
    });
  } catch (e) {
    logoCache = null;
  }
  return logoCache;
}

async function exportPDF() {
  if (!window.jspdf?.jsPDF) throw new Error('El generador PDF no está disponible. Verifica tu conexión y vuelve a intentarlo.');
  statusBox.textContent = 'Generando PDF…';
  const logo = await getLogoData();
  const { jsPDF } = window.jspdf;
  const doc = new jsPDF({ unit: 'mm', format: 'a4' });
  const rows = summaryRows();
  const totalSheets = rows.reduce((a, r) => a + r.sheets.length, 0);
  const project = $('projectName')?.value.trim() || 'Proyecto sin nombre';
  const assembly = $('assemblyName')?.value.trim() || 'No especificado';
  const prepared = $('preparedBy')?.value.trim() || 'No especificado';
  const stamp = new Date().toLocaleString();
  const usedFiles = files.filter((f) => f.geom && f.qty > 0);
  const totalPieces = usedFiles.reduce((a, f) => a + f.qty, 0);

  const NAVY = [11, 31, 51], NAVY2 = [19, 50, 79], BLUE = [0, 102, 179], BLUE2 = [11, 143, 224];
  const ORANGE = [255, 122, 26], ORANGE2 = [255, 77, 0], INK = [11, 31, 51], MUTED = [91, 111, 132];
  const LINE = [215, 227, 239], PALE = [234, 241, 248], PALE2 = [255, 244, 234], WHITE = [255, 255, 255];
  const RED = [192, 57, 43];
  const PW = 210, M = 12, CW = PW - 2 * M, BOTTOM = 280, FOOT_Y = 291;

  const setText = (size, style, color) => {
    doc.setFont('helvetica', style);
    doc.setFontSize(size);
    doc.setTextColor(...color);
  };
  const fit = (t, w) => {
    const s0 = String(t);
    if (doc.getTextWidth(s0) <= w) return s0;
    let s = s0;
    while (s.length > 1 && doc.getTextWidth(s + '…') > w) s = s.slice(0, -1);
    return s + '…';
  };
  const card = (x, y, w, h, fill = WHITE, stroke = LINE) => {
    doc.setFillColor(...fill);
    doc.setDrawColor(...stroke);
    doc.setLineWidth(0.25);
    doc.roundedRect(x, y, w, h, 3, 3, 'FD');
  };
  const sectionTitle = (x, y, text) => {
    doc.setFillColor(...ORANGE);
    doc.roundedRect(x, y - 3.4, 1.6, 4.8, 0.6, 0.6, 'F');
    setText(10.5, 'bold', NAVY);
    doc.text(text, x + 4, y);
    return y + 4;
  };
  const band = (title, sub, tw = CW) => {
    doc.setFillColor(...NAVY);
    doc.rect(0, 0, PW, 28, 'F');
    doc.setFillColor(...ORANGE);
    doc.rect(0, 28, PW, 1.2, 'F');
    setText(13.5, 'bold', WHITE);
    doc.text(fit(title, tw), M, 12);
    setText(8.5, 'normal', [200, 220, 240]);
    doc.text(fit(sub, tw), M, 20);
  };
  const newPage = (title, sub) => {
    doc.addPage();
    band(title, sub);
    return 38;
  };
  const ensure = (y, h, title, sub) => (y + h > BOTTOM ? newPage(title, sub) : y);

  // Tabla genérica con encabezado azul marino y filas alternadas
  const table = (cols, data, startY, title, sub, x0 = M, width = CW) => {
    let ty = startY;
    const drawHeader = () => {
      doc.setFillColor(...NAVY);
      doc.rect(x0, ty - 4.6, width, 7, 'F');
      setText(7.5, 'bold', WHITE);
      cols.forEach((c) => doc.text(c.label, c.x, ty, { align: c.align }));
      ty += 7;
    };
    drawHeader();
    data.forEach((row, ri) => {
      setText(8.2, 'normal', INK);
      const cells = cols.map((c, i) => doc.splitTextToSize(String(row[i]), c.w));
      const h = Math.max(...cells.map((l) => l.length)) * 3.9 + 3.2;
      if (ty + h > BOTTOM) {
        newPage(title, sub);
        ty = 38;
        drawHeader();
        setText(8.2, 'normal', INK);
      }
      if (ri % 2 === 1) {
        doc.setFillColor(...PALE);
        doc.rect(x0, ty - 3.4, width, h, 'F');
      }
      cells.forEach((lines, i) => doc.text(lines, cols[i].x, ty + 0.6, { align: cols[i].align }));
      doc.setDrawColor(...LINE);
      doc.setLineWidth(0.2);
      doc.line(x0, ty + h - 2.6, x0 + width, ty + h - 2.6);
      ty += h;
    });
    return ty + 4;
  };

  // ---------- Página 1: datos generales ----------
  band('REPORTE DE NESTING', 'Optimización de corte de lámina', CW - 36);
  if (logo) {
    doc.setFillColor(...WHITE);
    doc.roundedRect(PW - M - 31, 2.5, 31, 23, 2.5, 2.5, 'F');
    doc.addImage(logo, 'PNG', PW - M - 29, 4.5, 27, 21.8);
  }
  let y = 42;
  setText(17, 'bold', NAVY);
  doc.text(fit(project, CW), M, y);
  y += 6;

  // Tarjeta de datos del proyecto
  card(M, y, CW, 26, PALE);
  const info = [
    ['Ensamble', assembly], ['Elaboró', prepared],
    ['Fecha de emisión', stamp], ['Unidades de trabajo', unitLabel()],
  ];
  info.forEach(([label, value], idx) => {
    const x = M + 6 + (idx % 2) * (CW / 2);
    const yy = y + 8 + Math.floor(idx / 2) * 10;
    setText(7.3, 'normal', MUTED);
    doc.text(label.toUpperCase(), x, yy);
    setText(9.6, 'bold', INK);
    doc.text(fit(value, CW / 2 - 12), x, yy + 4.4);
  });
  y += 34;

  // Indicadores
  const sheetArea = rows.reduce((a, r) => a + r.sheets.length * r.def.W * r.def.H, 0);
  const usedArea = rows.reduce((a, r) => a + r.sheets.reduce((b, s) => b + s.items.reduce((c, it) => c + it.area, 0), 0), 0);
  const overallUse = sheetArea ? (usedArea / sheetArea) * 100 : 0;
  const kpis = [
    ['Láminas requeridas', String(totalSheets), BLUE],
    ['Piezas a fabricar', String(totalPieces), NAVY2],
    ['Uso promedio', `${overallUse.toFixed(1)}%`, ORANGE2],
  ];
  const bw = (CW - 8) / 3;
  kpis.forEach(([label, value, color], idx) => {
    const x = M + idx * (bw + 4);
    card(x, y, bw, 24, WHITE);
    doc.setFillColor(...color);
    doc.roundedRect(x, y, 2.4, 24, 1, 1, 'F');
    setText(7.5, 'bold', MUTED);
    doc.text(label.toUpperCase(), x + 7, y + 8);
    setText(18, 'bold', color);
    doc.text(value, x + 7, y + 19);
  });
  y += 34;

  // Material requerido por tipo de lámina
  y = sectionTitle(M, y, 'Material requerido');
  y += 2;
  const matCols = [
    { label: 'TIPO DE LÁMINA', x: M + 3, w: 100, align: 'left' },
    { label: 'LÁMINAS', x: M + 124, w: 20, align: 'right' },
    { label: 'USO', x: M + 150, w: 14, align: 'right' },
    { label: 'MERMA', x: PW - M - 3, w: 18, align: 'right' },
  ];
  const matData = rows.map((r) => [
    defLabel(r.def),
    String(r.sheets.length),
    r.sheets.length ? `${r.util.toFixed(1)}%` : '—',
    r.sheets.length ? `${r.waste.toFixed(1)}%` : '—',
  ]);
  y = table(matCols, matData, y + 4, 'Reporte de nesting', 'Material requerido (continuación)');

  // Piezas del proyecto
  y = ensure(y, 24, 'Reporte de nesting', 'Piezas del proyecto (continuación)');
  y = sectionTitle(M, y, 'Piezas del proyecto');
  y += 2;
  const pieceCols = [
    { label: 'PIEZA', x: M + 3, w: 80, align: 'left' },
    { label: 'MATERIAL', x: M + 88, w: 44, align: 'left' },
    { label: 'CALIBRE', x: M + 136, w: 30, align: 'left' },
    { label: 'CANT.', x: PW - M - 3, w: 14, align: 'right' },
  ];
  const pieceData = usedFiles.map((f) => [f.name, f.material, f.calibre, String(f.qty)]);
  y = table(pieceCols, pieceData, y + 4, 'Reporte de nesting', 'Piezas del proyecto (continuación)');

  if (result.unplaced.length) {
    const lines = doc.splitTextToSize(`No caben en la lámina: ${result.unplaced.join(', ')}`, CW - 10);
    const h = lines.length * 4.2 + 8;
    y = ensure(y, h, 'Reporte de nesting', 'Advertencias');
    card(M, y, CW, h, [253, 237, 235], [240, 190, 185]);
    setText(8.6, 'bold', RED);
    doc.text(lines, M + 5, y + 6);
  }

  // ---------- Láminas: plano a la izquierda, piezas a la derecha ----------
  for (const r of rows) {
    r.sheets.forEach((sh, i) => {
      const { W, H } = sh.def;
      const title = defLabel(sh.def);
      const sub = `Lámina ${i + 1} de ${r.sheets.length} · ${project} · Ensamble: ${assembly}`;
      newPage(title, sub);

      const usedA = sh.items.reduce((a, it) => a + it.area, 0);
      const usePct = (usedA / (W * H)) * 100;
      const wastePct = Math.max(0, 100 - usePct);

      // Tarjeta de métricas
      card(M, 36, CW, 14, PALE);
      const metrics = [
        ['USO', `${usePct.toFixed(1)}%`], ['MERMA', `${wastePct.toFixed(1)}%`],
        ['PIEZAS', String(sh.items.length)], ['MARGEN', `${sh.def.margin} ${unitLabel()}`],
        ['GAP', `${sh.def.gap} ${unitLabel()}`], ['GIROS', sh.def.angles.join('°, ') + '°'],
      ];
      const mw = CW / metrics.length;
      metrics.forEach(([l, v], idx) => {
        const x = M + idx * mw + 4;
        setText(6.8, 'bold', MUTED);
        doc.text(l, x, 42);
        setText(9, 'bold', NAVY);
        doc.text(fit(v, mw - 6), x, 47);
      });

      // Plano
      const top = 60;
      const planeW = 112;
      const maxH = BOTTOM - top - 6;
      const k = Math.min(planeW / W, maxH / H);
      const X = (x) => M + x * k;
      const Y = (yy) => top + (H - yy) * k;
      y = sectionTitle(M, 55, 'Plano de corte');

      doc.setFillColor(...WHITE);
      doc.setDrawColor(...NAVY);
      doc.setLineWidth(0.5);
      doc.rect(M, top, W * k, H * k, 'FD');

      const drawLoop = (poly, fill, stroke, lw) => {
        if (!poly || poly.length < 3) return;
        const deltas = [];
        for (let q = 1; q < poly.length; q++) {
          deltas.push([poly[q][0] - poly[q - 1][0], poly[q][1] - poly[q - 1][1]]);
        }
        doc.setFillColor(...fill);
        doc.setDrawColor(...stroke);
        doc.setLineWidth(lw);
        doc.lines(deltas, X(poly[0][0]), Y(poly[0][1]), [k, -k], 'FD', true);
      };
      sh.items.forEach((it, idx) => {
        drawLoop(it.poly, [204, 226, 244], BLUE, 0.3);
        (it.holes || []).forEach((hole) => drawLoop(hole, WHITE, BLUE, 0.25));
        const [cx, cy] = centroid(it.poly);
        const minMM = Math.min(it.bb.maxX - it.bb.minX, it.bb.maxY - it.bb.minY) * k;
        const fsPt = Math.max(4.5, Math.min(8, minMM * 0.45 * 2.835));
        setText(fsPt, 'bold', NAVY);
        doc.text(String(idx + 1), X(cx), Y(cy) + fsPt * 0.124, { align: 'center' });
      });

      // Tabla agrupada por pieza (mismo contenido que la pantalla)
      const groups = new Map();
      sh.items.forEach((it, idx) => {
        if (!groups.has(it.name)) groups.set(it.name, { nums: [], angles: new Set() });
        const g = groups.get(it.name);
        g.nums.push(idx + 1);
        g.angles.add(it.angle);
      });
      const listRows = [...groups.entries()].map(([name, g]) => [
        g.nums.join(', '), name, `× ${g.nums.length}`, [...g.angles].map((a) => a + '°').join(' / '),
      ]);
      listRows.push(['', 'Total', `× ${sh.items.length}`, '']);

      const lx = M + planeW + 8, lw = PW - M - lx;
      let ly = sectionTitle(lx, 55, 'Piezas en esta lámina');
      ly += 2;
      const listCols = [
        { label: 'ITEM', x: lx + 2, w: 16, align: 'left' },
        { label: 'PIEZA', x: lx + 19, w: lw - 40, align: 'left' },
        { label: 'CANT.', x: lx + lw - 19, w: 10, align: 'right' },
        { label: 'GIRO', x: lx + lw - 2, w: 12, align: 'right' },
      ];
      table(listCols, listRows, ly + 4, title, `${sub} (continuación)`, lx, lw);
    });
  }

  // Pie de página y numeración en todas las hojas
  const total = doc.getNumberOfPages();
  for (let pg = 1; pg <= total; pg++) {
    doc.setPage(pg);
    setText(7, 'normal', MUTED);
    doc.text(`Generado por Nesting · ${stamp}`, M, FOOT_Y);
    doc.text(`Página ${pg} de ${total}`, PW - M, FOOT_Y, { align: 'right' });
  }

  const stampFile = new Date().toISOString().slice(0, 16).replace(/[:T]/g, '-');
  const safeProject = project.replace(/[^a-z0-9-_]+/gi, '_').slice(0, 40);
  doc.save(`nesting_${safeProject}_${stampFile}.pdf`);
  statusBox.textContent = '';
}

// ---------- Exportar DXF del nesting ----------
function exportDXF() {
  if (!result || !result.sections.length) {
    alert('Primero calcula el nesting para generar el DXF.');
    return;
  }

  const cleanText = (value) => String(value || '').replace(/[\r\n\t]/g, ' ').replace(/[<>]/g, '').trim();
  const pair = (code, value) => `${code}\n${value}\n`;
  const layers = [
    ['SHEETS', 5],
    ['PARTS', 5],
    ['HOLES', 1],
    ['LABELS', 3],
  ];
  let dxf = '';
  // Formato R12 (AC1009): el más compatible con AutoCAD y otros programas
  dxf += pair(0, 'SECTION') + pair(2, 'HEADER');
  dxf += pair(9, '$ACADVER') + pair(1, 'AC1009');
  dxf += pair(9, '$INSUNITS') + pair(70, unitMode === 'in' ? 1 : 4);
  dxf += pair(9, '$MEASUREMENT') + pair(70, unitMode === 'in' ? 0 : 1);
  dxf += pair(0, 'ENDSEC');
  dxf += pair(0, 'SECTION') + pair(2, 'TABLES');
  dxf += pair(0, 'TABLE') + pair(2, 'LTYPE') + pair(70, 1);
  dxf += pair(0, 'LTYPE') + pair(2, 'CONTINUOUS') + pair(70, 0) + pair(3, 'Solid line') + pair(72, 65) + pair(73, 0) + pair(40, 0);
  dxf += pair(0, 'ENDTAB');
  dxf += pair(0, 'TABLE') + pair(2, 'LAYER') + pair(70, layers.length);
  for (const [name, color] of layers) {
    dxf += pair(0, 'LAYER') + pair(2, name) + pair(70, 0) + pair(62, color) + pair(6, 'CONTINUOUS');
  }
  dxf += pair(0, 'ENDTAB') + pair(0, 'ENDSEC');
  dxf += pair(0, 'SECTION') + pair(2, 'ENTITIES');

  const finite = (pts) => pts.every(([x, y]) => Number.isFinite(x) && Number.isFinite(y));
  const addPolyline = (points, layer, offsetX = 0) => {
    if (!points || points.length < 3 || !finite(points)) return;
    dxf += pair(0, 'POLYLINE') + pair(8, layer) + pair(66, 1) + pair(10, 0) + pair(20, 0) + pair(30, 0) + pair(70, 1);
    for (const [x, y] of points) {
      dxf += pair(0, 'VERTEX') + pair(8, layer) + pair(10, (x + offsetX).toFixed(6)) + pair(20, y.toFixed(6)) + pair(30, 0);
    }
    dxf += pair(0, 'SEQEND') + pair(8, layer);
  };
  const addText = (x, y, height, value) => {
    if (![x, y, height].every(Number.isFinite)) return;
    dxf += pair(0, 'TEXT') + pair(8, 'LABELS');
    dxf += pair(10, x.toFixed(6)) + pair(20, y.toFixed(6)) + pair(30, 0);
    dxf += pair(40, height.toFixed(6)) + pair(1, cleanText(value)) + pair(50, 0);
  };

  const project = cleanText($('projectName').value) || 'Proyecto';
  const sheetGap = Math.max(unitMode === 'in' ? 4 : 100, ...result.sections.map((sh) => sh.def.gap * 10));
  let offsetX = 0;
  result.sections.forEach((sh, sheetIndex) => {
    const { W, H } = sh.def;
    addPolyline([[0, 0], [W, 0], [W, H], [0, H]], 'SHEETS', offsetX);
    addText(offsetX, H + (unitMode === 'in' ? 1 : 25), unitMode === 'in' ? 0.18 : 4.5,
      `LAMINA ${sheetIndex + 1} | ${sh.def.material} | ${sh.def.calibre} | ${W} x ${H} ${unitLabel()}`);
    sh.items.forEach((it, index) => {
      // Orden de entidades sugerido: recortes interiores antes del
      // exterior. Los CAM pueden reordenar entidades al importar DXF.
      (it.holes || []).forEach((hole) => addPolyline(hole, 'HOLES', offsetX));
      addPolyline(it.poly, 'PARTS', offsetX);
      const [cx, cy] = centroid(it.poly);
      const labelHeight = Math.max(Math.min(W, H) * 0.012, unitMode === 'in' ? 0.08 : 2.5);
      addText(offsetX + cx, cy, labelHeight, `${index + 1} - ${it.name}`);
    });
    offsetX += W + sheetGap;
  });
  dxf += pair(0, 'ENDSEC') + pair(0, 'EOF');

  const stamp = new Date().toISOString().slice(0, 16).replace(/[:T]/g, '-');
  const safeProject = project.replace(/[^a-z0-9-_]+/gi, '_').slice(0, 40);
  const blob = new Blob([dxf], { type: 'application/dxf;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = `nesting_${safeProject}_${unitMode}_${stamp}.dxf`;
  document.body.append(link);
  link.click();
  link.remove();
  URL.revokeObjectURL(url);
  $('pdfStatus').textContent = `DXF generado con ${result.sections.length} lámina(s), contornos y recortes interiores. Unidades: ${unitLabel()}.`;
}

$('exportDxf').addEventListener('click', exportDXF);

// ---------- Finalizar / descartar ----------
$('finalize').addEventListener('click', async () => {
  if (!result) return;
  $('finalize').disabled = true;
  try {
    await exportPDF();
    $('pdfStatus').textContent = 'PDF generado. El cálculo permanece en esta sesión y puedes volver a editarlo.';
  } catch (err) {
    statusBox.textContent = '';
    $('pdfStatus').textContent = 'No se pudo generar el PDF: ' + err.message;
  } finally {
    $('finalize').disabled = !result;
  }
});

$('discard').addEventListener('click', () => {
  if (confirm('¿Descartar el cálculo, los DXF y las láminas para empezar uno nuevo?')) {
    clearAll('Cálculo descartado. Puedes crear un nuevo nesting.');
  }
});

function clearAll(message) {
  files = [];
  defs = [];
  result = null;
  $('dxf').value = '';
  $('projectName').value = '';
  $('assemblyName').value = '';
  $('preparedBy').value = '';
  $('pdfStatus').textContent = '';
  $('fileMsg').textContent = '';
  $('pieces').replaceChildren();
  $('piecesBox').hidden = true;
  $('defs').replaceChildren();
  nextId = 1;
  $('results').replaceChildren();
  $('summary').replaceChildren();
  $('finalize').disabled = true;
  $('exportDxf').disabled = true;
  unitMode = 'mm';
  $('units').value = 'mm';
  updateUnitsUI();
  $('status').textContent = message;
  showPanel('filesPanel');
}

// ---------- Capacidad de una lámina (nuevo) ----------
// Calcula cuántas piezas caben en UNA sola lámina o retazo. No modifica el cálculo de láminas.
async function calcCapacity() {
  const num = (id) => parseFloat($(id).value);
  const W = num('capW'), H = num('capH'), margin = num('capMargin'), gap = num('capGap');
  const angles = $('capAngles').value.split(',').map(Number);
  if (!(W > 0 && H > 0) || !(margin >= 0) || !(gap >= 0)) {
    alert('Revisa el tamaño de la lámina, el margen y el gap.');
    return;
  }
  const loaded = files.filter((f) => f.geom);
  if (!loaded.length) {
    alert('Primero carga los DXF en el paso 1.');
    return;
  }
  // Cantidad tope por tipo: suficiente para llenar la lámina
  const pieces = loaded.map((f) => ({
    name: f.name,
    outer: f.geom.outer,
    holes: f.geom.holes || [],
    area: f.geom.area,
    qty: Math.min(200, Math.ceil((W * H) / Math.max(f.geom.area, 1)) + 1),
  }));
  $('capBtn').disabled = true;
  try {
    const def = { id: 'cap', W, H, margin, gap, angles };
    const r = await nestGroup({
      pieces,
      defs: [def],
      singlePass: true, // capacidad de UNA hoja, sin optimizar compras de varias hojas
      onProgress: (i, t) => (statusBox.textContent = `Calculando capacidad: ${i} de ${t}`),
    });
    const sh = r.sheets[0] || { def, items: [] };
    renderCapacity(sh, loaded);
  } finally {
    $('capBtn').disabled = false;
    statusBox.textContent = '';
  }
}

function renderCapacity(sh, loaded) {
  const out = $('capResults');
  out.replaceChildren();
  const { W, H } = sh.def;
  const used = sh.items.reduce((a, it) => a + it.area, 0);
  const pct = (used / (W * H)) * 100;
  const counts = new Map();
  sh.items.forEach((it, i) => {
    it.displayNumber = i + 1;
    counts.set(it.name, (counts.get(it.name) || 0) + 1);
  });
  out.append(
    el('div', { className: 'big', textContent: `Caben ${sh.items.length} pieza(s) en esta lámina` }),
    el('p', { className: 'small', textContent: `Aprovechamiento ${pct.toFixed(1)}% · Merma ${(100 - pct).toFixed(1)}% · Lámina ${W} × ${H} ${unitLabel()}` }),
    el('p', { className: 'small', textContent: 'Si cargas varios tipos de pieza, el programa las acomoda de la más grande a la más chica; las cantidades son las que caben con ese orden.' })
  );
  const rowsData = loaded.map((f) => {
    const n = counts.get(f.name) || 0;
    return el('tr', {}, [
      el('td', { textContent: f.name }),
      el('td', { className: 'qty', textContent: String(n) }),
      el('td', { textContent: Math.round(f.geom.area).toLocaleString('es-MX') }),
    ]);
  });
  const table = el('table', { className: 'piece-table' }, [
    el('thead', {}, [el('tr', {}, ['Pieza', 'Caben', 'Área por pieza'].map((t) => el('th', { textContent: t })))]),
    el('tbody', {}, rowsData),
    el('tfoot', {}, [el('tr', {}, [
      el('td', { textContent: 'Total' }),
      el('td', { className: 'qty', textContent: String(sh.items.length) }),
      el('td', { textContent: '' }),
    ])]),
  ]);
  if (sh.items.length) {
    out.append(el('div', { className: 'result-sheet' }, [
      el('div', { className: 'sheet-preview' }, [sheetSVG(sh)]),
      el('div', { className: 'detail' }, [el('div', { className: 'tablewrap' }, [table])]),
    ]));
  } else {
    out.append(el('p', { className: 'err', textContent: 'Ninguna pieza cabe en esta lámina con esas medidas.' }));
  }
}

$('capBtn').addEventListener('click', calcCapacity);

// ---------- Pantalla inicial ----------
function showScreen(name) {
  $('homeScreen').hidden = name !== 'home';
  $('sheetApp').hidden = name !== 'sheets';
  window.scrollTo(0, 0);
}
$('openSheets').addEventListener('click', () => showScreen('sheets'));
$('goHome').addEventListener('click', () => showScreen('home'));
showScreen('home');

if ('serviceWorker' in navigator) {
  navigator.serviceWorker.register('./sw.js');
}


function showPanel(panelId) {
  document.querySelectorAll('.panel').forEach((panel) => { panel.hidden = panel.id !== panelId; });
  document.querySelectorAll('.nav button[data-panel]').forEach((button) => {
    const active = button.dataset.panel === panelId;
    button.classList.toggle('active', active);
    button.setAttribute('aria-current', active ? 'step' : 'false');
  });
  window.scrollTo({ top: 0, behavior: 'smooth' });
}
document.querySelectorAll('.nav button[data-panel]').forEach((button) => {
  button.addEventListener('click', () => showPanel(button.dataset.panel));
});
