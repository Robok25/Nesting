// Formato de proyecto transportable, sin depender del navegador.
// Incluye contornos ya interpretados para poder reabrir sin DXF original.
// Nada se envia a servidores; el usuario conserva la copia JSON.
export const PROJECT_VERSION=1;
const MAX_PARTS=1000,MAX_DEFS=100,MAX_VERTICES=20000;
const finite=x=>typeof x==='number'&&Number.isFinite(x);
const text=(v,n=250)=>String(v??'').slice(0,n);
function polygon(value) {
  if(!Array.isArray(value)||value.length<3||value.length>MAX_VERTICES)
    throw new Error('El archivo contiene un contorno incompatible.');
  const out=value.map(p=>{
    if(!Array.isArray(p)||p.length!==2||!finite(p[0])||!finite(p[1]))
      throw new Error('Se encontraron coordenadas inválidas.');
    return [p[0],p[1]];
  });
  return out;
}
function normalizePart(part) {
  if(!part||typeof part!=='object')throw new Error('Pieza de proyecto inválida.');
  const qty=Number(part.qty);
  if(!Number.isSafeInteger(qty)||qty<0||qty>100000)
    throw new Error('La cantidad de una pieza es inválida.');
  let geom=null;
  if(part.geom){
    const outer=polygon(part.geom.outer);
    const holes=Array.isArray(part.geom.holes)?part.geom.holes.map(polygon):[];
    if(holes.length>3000)throw new Error('Demasiados recortes DXF.');
    const area=Number(part.geom.area);
    if(!finite(area)||area<=0)throw new Error('Área de pieza inválida.');
    geom={outer,holes,area};
  }
  return {name:text(part.name),qty,material:text(part.material),
    calibre:text(part.calibre),geom,error:part.error?text(part.error,500):null};
}
function normalizeDef(def) {
  if(!def||typeof def!=='object')throw new Error('Lámina de proyecto inválida.');
  const values=['W','H','margin','gap'].map(k=>Number(def[k]));
  const [W,H,margin,gap]=values;
  if(!values.every(finite)||W<=0||H<=0||margin<0||gap<0||
    2*margin>=Math.min(W,H)||Math.max(W,H)>1e9)
    throw new Error('Dimensiones de lámina inválidas.');
  const angles=String(def.angles);
  if(!['0,90','0,45,90'].includes(angles))
    throw new Error('Rotaciones no admitidas.');
  const available=def.available===undefined?undefined:Number(def.available);
  if(available!==undefined&&(!Number.isSafeInteger(available)||available<1||available>1000))
    throw new Error('Cantidad de láminas disponibles inválida.');
  return {id:Number.isSafeInteger(def.id)?def.id:0,
    material:text(def.material),calibre:text(def.calibre),
    W,H,margin,gap,angles,available,
    origin:def.origin==='retazo'?'retazo':undefined,
    remnantId:def.remnantId?text(def.remnantId):undefined};
}
export function createSheetProject({unit,meta,parts,defs}) {
  if(!['mm','in'].includes(unit))throw new Error('Unidad inválida.');
  if(!Array.isArray(parts)||parts.length>MAX_PARTS||
    !Array.isArray(defs)||defs.length>MAX_DEFS)
    throw new Error('El proyecto excede el tamaño admitido.');
  return {format:'nesting-sheet-project',version:PROJECT_VERSION,unit,
    meta:{project:text(meta.project),assembly:text(meta.assembly),
      preparedBy:text(meta.preparedBy)},
    parts:parts.map(normalizePart),defs:defs.map(normalizeDef)};
}
export function readSheetProject(data) {
  if(!data||data.format!=='nesting-sheet-project'||data.version!==PROJECT_VERSION)
    throw new Error('Formato o versión de proyecto no admitido.');
  return createSheetProject({
    unit:data.unit,meta:data.meta||{},parts:data.parts,defs:data.defs,
  });
}
export function projectFilename(title) {
  return (text(title,70).normalize('NFD').replace(/[\u0300-\u036f]/g,'')
    .replace(/[^a-zA-Z0-9_-]+/g,'_').replace(/^_+|_+$/g,'')||'Nesting')
    +'.nesting.json';
}
