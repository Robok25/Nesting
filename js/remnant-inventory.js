// Intercambio local de inventario rectangular. No guarda datos en la nube.
// Las regiones se consideran recortes libres aproximados y deben medirse
// físicamente antes de convertirse en material utilizable.
import { freeRectangles } from './nest-quality.js';
const finite=x=>typeof x==='number'&&Number.isFinite(x);
const safe=x=>String(x??'').slice(0,150);
export function makeRemnantInventory(sections,unit,minimumWidth=0,minimumHeight=0) {
  if(!['mm','in'].includes(unit))throw new Error('Unidad de inventario inválida.');
  const items=[];
  for(let index=0;index<sections.length;index++){
    const sheet=sections[index],d=sheet.def;
    const candidates=freeRectangles(sheet).filter(r=>
      r.w>=minimumWidth&&r.h>=minimumHeight)
      .sort((a,b)=>b.w*b.h-a.w*a.h);
    // Solo una región de cada lámina: los rectángulos libres máximos
    // pueden solaparse, no se pueden inventariar como piezas separadas.
    const r=candidates[0];
    if(r){
      items.push({id:'L'+(index+1),material:safe(d.material),
        calibre:safe(d.calibre),W:r.w,H:r.h,qty:1,
        source:'Lámina '+(index+1),verified:false});
    }
  }
  return {format:'nesting-remnant-inventory',version:1,unit,items};
}
export function readRemnantInventory(data) {
  if(!data||data.format!=='nesting-remnant-inventory'||data.version!==1||
     !['mm','in'].includes(data.unit)||!Array.isArray(data.items)||
     data.items.length>500)throw new Error('Inventario de retazos incompatible.');
  const items=data.items.map((r,i)=>{
    if(!r||!finite(r.W)||!finite(r.H)||r.W<=0||r.H<=0||
       !Number.isSafeInteger(r.qty)||r.qty<1||r.qty>1000)
      throw new Error('Retazo inválido en registro '+(i+1));
    return {id:safe(r.id)||'R'+i,material:safe(r.material),
      calibre:safe(r.calibre),W:r.W,H:r.H,qty:r.qty,
      source:safe(r.source),verified:r.verified===true};
  });
  return {format:'nesting-remnant-inventory',version:1,unit:data.unit,items};
}
export function remnantToSheetDefs(inventory,startId,unit) {
  const data=readRemnantInventory(inventory);
  if(data.unit!==unit)throw new Error('Las unidades del inventario no coinciden.');
  // Exigir verificación humana antes de habilitar un recorte del taller.
  const pending=data.items.filter(i=>!i.verified);
  if(pending.length)throw new Error('Confirma las dimensiones físicas de los retazos antes de usarlos.');
  return data.items.map((i,n)=>({
    id:startId+n,material:i.material,calibre:i.calibre,
    W:i.W,H:i.H,margin:0,gap:unit==='in'?0.12:3,
    angles:'0,90',available:i.qty,
    origin:'retazo',remnantId:i.id,
  }));
}
