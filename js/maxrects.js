// Empaquetado de cajas envolventes por espacios libres (MaxRects).
// Conservador para DXF irregulares: nunca usa un hueco interior ni superpone
// sus cajas, y conserva los polígonos originales para PDF/DXF.
// Este algoritmo es una alternativa, no sustituye al cálculo poligonal.
import { bbox, rotate } from './nester.js';

const TOL = 1e-7;
const overlaps = (a,b) => a.x < b.x+b.w-TOL && a.x+a.w > b.x+TOL &&
  a.y < b.y+b.h-TOL && a.y+a.h > b.y+TOL;
const contains = (a,b) => b.x >= a.x-TOL && b.y >= a.y-TOL &&
  b.x+b.w <= a.x+a.w+TOL && b.y+b.h <= a.y+a.h+TOL;

function subtract(free, placed) {
  const next = [];
  for (const r of free) {
    if (!overlaps(r, placed)) { next.push(r); continue; }
    const right = r.x+r.w, top = r.y+r.h;
    const px = placed.x, py = placed.y;
    const pr = px+placed.w, pt = py+placed.h;
    if (px > r.x+TOL) next.push({x:r.x,y:r.y,w:px-r.x,h:r.h});
    if (pr < right-TOL) next.push({x:pr,y:r.y,w:right-pr,h:r.h});
    if (py > r.y+TOL) next.push({x:r.x,y:r.y,w:r.w,h:py-r.y});
    if (pt < top-TOL) next.push({x:r.x,y:pt,w:r.w,h:top-pt});
  }
  // Distintas regiones libres pueden solaparse: elimina las contenidas.
  return next.filter((a,i)=>a.w>TOL && a.h>TOL &&
    !next.some((b,j)=>i!==j && contains(b,a) &&
      (!contains(a,b) || j<i)));
}
function variant(piece,angle) {
  const outer=rotate(piece.outer,angle);
  const b=bbox(outer);
  const shift=(poly)=>poly.map(([x,y])=>[x-b.minX,y-b.minY]);
  return {angle,poly:shift(outer),holes:(piece.holes||[]).map(h=>shift(rotate(h,angle))),
    w:b.maxX-b.minX,h:b.maxY-b.minY};
}
function newSheet(def) {
  return {def,items:[],free:[{x:def.margin,y:def.margin,
    w:def.W-2*def.margin,h:def.H-2*def.margin}]};
}
function offer(sheet,piece,style) {
  let best=null;
  const gap=sheet.def.gap||0;
  for(const a of sheet.def.angles) {
    const v=variant(piece,a);
    for(const r of sheet.free) {
      if (v.w>r.w+TOL || v.h>r.h+TOL) continue;
      const dw=r.w-v.w, dh=r.h-v.h;
      // En la primera pieza de cada hoja, elegir una orientación que
      // favorezca filas/columnas repetibles. La puntuación short-side
      // sin este criterio puede girar 60x40 a 40x60 y necesitar dos
      // hojas aunque cuatro unidades quepan exactamente en una.
      const repeatX=Math.floor((r.w+gap+TOL)/(v.w+gap));
      const repeatY=Math.floor((r.h+gap+TOL)/(v.h+gap));
      const repeat=Math.min(1000,repeatX*repeatY);
      const baseCost=style==='area' ? dw*r.h+dh*v.w :
        style==='bottom' ? r.y*100000+r.x :
        Math.min(dw,dh)*10000+Math.max(dw,dh);
      const cost=sheet.items.length===0 ? -repeat*1e10+baseCost : baseCost;
      if(!best || cost<best.cost-TOL ||
        (Math.abs(cost-best.cost)<=TOL && (r.y<best.y-TOL ||
        (Math.abs(r.y-best.y)<=TOL&&r.x<best.x)))) {
        best={x:r.x,y:r.y,v,cost};
      }
    }
  }
  return best;
}
function add(sheet,piece,fit) {
  const {x,y,v}=fit, gap=sheet.def.gap||0;
  const offset=(poly)=>poly.map(([px,py])=>[px+x,py+y]);
  sheet.items.push({name:piece.name,area:piece.area,angle:v.angle,
    poly:offset(v.poly),holes:v.holes.map(offset),
    bb:{minX:x,minY:y,maxX:x+v.w,maxY:y+v.h}});
  // El intervalo de seguridad se asigna una sola vez hacia +X/+Y.
  // El espacio residual en el borde derecho/superior puede medir <gap,
  // y se descarta, sin declarar colisiones.
  sheet.free=subtract(sheet.free,{x,y,w:v.w+gap,h:v.h+gap});
}
export async function packRectangles({pieces,defs,order='area',style='short',onProgress}) {
  const expanded=[];
  for(const p of pieces) for(let i=0;i<p.qty;i++) expanded.push(p);
  const dimensions=(p)=>{const b=bbox(p.outer);return [b.maxX-b.minX,b.maxY-b.minY];};
  expanded.sort((a,b)=>{
    const [aw,ah]=dimensions(a),[bw,bh]=dimensions(b);
    if(order==='longest')return Math.max(bw,bh)-Math.max(aw,ah) || bw*bh-aw*ah;
    if(order==='perimeter')return bw+bh-aw-ah || bw*bh-aw*ah;
    return bw*bh-aw*ah;
  });
  const sheets=[],unplaced=[];
  for(let i=0;i<expanded.length;i++){
    const p=expanded[i];
    let fit=null,sheet=null;
    // Antes de comprar otra lámina, aprovechar el material ya abierto.
    for(const sh of sheets) {
      const candidate=offer(sh,p,style);
      if(candidate && (!fit || candidate.cost<fit.cost)) {fit=candidate;sheet=sh;}
    }
    if(!fit){
      // Evalúa formatos disponibles sin depender del orden de captura.
      for(const d of defs){
        const candidateSheet=newSheet(d);
        const candidate=offer(candidateSheet,p,style);
        if(candidate && (!fit || d.W*d.H<sheet.def.W*sheet.def.H)) {
          fit=candidate;sheet=candidateSheet;
        }
      }
      if(fit) sheets.push(sheet);
    }
    if(fit)add(sheet,p,fit);
    else unplaced.push(p.name);
    onProgress?.(i+1,expanded.length);
    if(i%20===19)await new Promise(resolve=>setTimeout(resolve,0));
  }
  return {sheets:sheets.map(s=>({def:s.def,items:s.items})),unplaced};
}
