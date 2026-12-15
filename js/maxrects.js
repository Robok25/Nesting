// MaxRects V2: motor de empaquetado RECTANGULAR, independiente de la UI.
// Inspirado por la estructura de rectangulos libres maximales descrita
// por Jukka Jylanki. Implementacion propia, sin codigo de terceros.
// Para contornos irregulares se reserva toda la caja envolvente;
// el motor poligonal de nester.js sigue siendo una alternativa.
// No asigna una pieza dentro de agujeros; conserva contornos DXF originales.

const EPS = 1e-7;
const cmp = (a, b) => a < b - EPS ? -1 : a > b + EPS ? 1 : 0;

function bounds(poly) {
  let minX=Infinity,minY=Infinity,maxX=-Infinity,maxY=-Infinity;
  for(const [x,y] of poly) {
    minX=Math.min(minX,x); minY=Math.min(minY,y);
    maxX=Math.max(maxX,x); maxY=Math.max(maxY,y);
  }
  return {minX,minY,maxX,maxY};
}
function rotate(poly, degrees) {
  const r=degrees*Math.PI/180,c=Math.cos(r),s=Math.sin(r);
  return poly.map(([x,y])=>[x*c-y*s,x*s+y*c]);
}
function variants(part, def, cache) {
  const key=part.uid+'|'+def.angles.join(',');
  if(cache.has(key))return cache.get(key);
  const output=[];
  for(const angle of def.angles) {
    const outline=rotate(part.outer,angle), b=bounds(outline);
    const w=b.maxX-b.minX,h=b.maxY-b.minY;
    if(!(w>EPS&&h>EPS))continue;
    if(output.some(v=>Math.abs(v.w-w)<=EPS&&Math.abs(v.h-h)<=EPS))continue;
    const normalize=poly=>poly.map(([x,y])=>[x-b.minX,y-b.minY]);
    output.push({angle,w,h,poly:normalize(outline),
      holes:part.holes.map(p=>normalize(rotate(p,angle)))});
  }
  cache.set(key,output);
  return output;
}
function overlap(a,b) {
  return a.x < b.x+b.w-EPS && a.x+a.w > b.x+EPS &&
    a.y < b.y+b.h-EPS && a.y+a.h > b.y+EPS;
}
function encloses(a,b) {
  return b.x>=a.x-EPS&&b.y>=a.y-EPS&&
    b.x+b.w<=a.x+a.w+EPS&&b.y+b.h<=a.y+a.h+EPS;
}

// Divide TODOS los espacios libres que se cruzan con la pieza reservada.
// Es importante conservar los rectangulos libres SOLAPADOS: borrarlos
// puede destruir candidatos validos. Solo quitar subrectangulos contenidos.
export function splitFreeRectangles(free, placed) {
  const next=[];
  for(const r of free) {
    if(!overlap(r,placed)) { next.push(r); continue; }
    const rx=r.x+r.w,ry=r.y+r.h;
    const px=placed.x+placed.w,py=placed.y+placed.h;
    if(placed.x>r.x+EPS)next.push({x:r.x,y:r.y,w:placed.x-r.x,h:r.h});
    if(px<rx-EPS)next.push({x:px,y:r.y,w:rx-px,h:r.h});
    if(placed.y>r.y+EPS)next.push({x:r.x,y:r.y,w:r.w,h:placed.y-r.y});
    if(py<ry-EPS)next.push({x:r.x,y:py,w:r.w,h:ry-py});
  }
  return next.filter((r,i)=>r.w>EPS&&r.h>EPS&&
    !next.some((o,j)=>j!==i&&encloses(o,r)&&
      (!encloses(r,o)||j<i)));
}

function startSheet(def) {
  const m=def.margin||0,g=def.gap||0;
  const W=def.W-2*m,H=def.H-2*m;
  if(!(W>EPS&&H>EPS))return null;
  // Espacio virtual: se reserva un gap hacia +X/+Y por pieza.
  // Ampliar el tablero virtual por un gap permite llegar exactamente
  // hasta el margen de la derecha y el superior.
  return {def,items:[],free:[{x:m,y:m,w:W+g,h:H+g}],
    usedArea:0,limitX:m,limitY:m};
}
function scores(sheet, rect, x, y, w, h, style) {
  const waste=rect.w*rect.h-w*h;
  const dw=rect.w-w,dh=rect.h-h;
  const short=Math.min(dw,dh),long=Math.max(dw,dh);
  const extentX=Math.max(sheet.limitX,x+w),extentY=Math.max(sheet.limitY,y+h);
  const compact=((extentX-sheet.def.margin)*(extentY-sheet.def.margin)) /
    (sheet.def.W*sheet.def.H);
  if(style==='area')return [waste,short,compact,y,x];
  if(style==='bottom')return [y,x,short,waste,compact];
  if(style==='compact')return [compact,short,waste,y,x];
  if(style==='long')return [long,short,waste,y,x];
  return [short,long,waste,compact,y,x];
}
function lexCompare(a,b) {
  for(let i=0;i<Math.min(a.length,b.length);i++) {
    const c=cmp(a[i],b[i]); if(c)return c;
  }
  return 0;
}
function offer(sheet, part, style, cache, repeatCount=1) {
  let best=null;
  const g=sheet.def.gap||0;
  for(const v of variants(part,sheet.def,cache)) {
    const aw=v.w+g,ah=v.h+g;
    for(const space of sheet.free) {
      if(aw>space.w+EPS||ah>space.h+EPS)continue;
      const x=space.x,y=space.y;
      // La doble verificacion es importante para errores de punto flotante.
      if(x+v.w>sheet.def.W-sheet.def.margin+EPS ||
         y+v.h>sheet.def.H-sheet.def.margin+EPS)continue;
      const base=scores(sheet,space,x,y,aw,ah,style);
      // Para piezas repetidas, anticipar cuantas caben en una
      // reticula antes de elegir la primera orientación.
      // Este desempate evita que 4 paneles de 60x40 se giren a 40x60
      // en una lámina 120x80, desperdiciando otra lámina.
      const grid=Math.floor((space.w+EPS)/aw)*Math.floor((space.h+EPS)/ah);
      const earlier=sheet.items.find(p=>p.uid===part.uid);
      // Mantener filas consistentes para chapas repetidas. Si la
      // orientación habitual ya no entra, se permite girar la pieza.
      const orientationPenalty=earlier && earlier.angle!==v.angle ? 1 : 0;
      const score=sheet.items.length===0&&repeatCount>1
        ? [-Math.min(repeatCount,grid),...base]
        : [orientationPenalty,...base];
      if(!best||lexCompare(score,best.score)<0||
        (lexCompare(score,best.score)===0&&v.angle<best.v.angle))
        best={x,y,v,score,part};
    }
  }
  return best;
}
function insert(sh,fit) {
  const {x,y,v,part}=fit,g=sh.def.gap||0;
  const translate=poly=>poly.map(([px,py])=>[px+x,py+y]);
  sh.items.push({uid:part.uid,name:part.name,area:part.area,angle:v.angle,
    poly:translate(v.poly),holes:v.holes.map(translate),
    bb:{minX:x,minY:y,maxX:x+v.w,maxY:y+v.h}});
  sh.usedArea+=part.area;
  sh.limitX=Math.max(sh.limitX,x+v.w);
  sh.limitY=Math.max(sh.limitY,y+v.h);
  sh.free=splitFreeRectangles(sh.free,{x,y,w:v.w+g,h:v.h+g});
}
function expand(pieces) {
  const out=[];
  for(let i=0;i<pieces.length;i++) {
    const p=pieces[i];
    if(!Number.isInteger(p.qty)||p.qty<0)throw new Error('Cantidad DXF invalida');
    for(let n=0;n<p.qty;n++)out.push({
      uid:i,name:p.name,outer:p.outer,holes:p.holes||[],area:p.area,
    });
  }
  return out;
}
function rank(p) {
  const b=bounds(p.outer),w=b.maxX-b.minX,h=b.maxY-b.minY;
  return {area:w*h,long:Math.max(w,h),perimeter:w+h};
}
function orderParts(parts,mode,seed=1) {
  const ranked=parts.map((p,i)=>({...p,index:i,rank:rank(p)}));
  const metric=mode==='longest'?'long':mode==='perimeter'?'perimeter':'area';
  ranked.sort((a,b)=>b.rank[metric]-a.rank[metric]||
    b.rank.area-a.rank.area||a.index-b.index);
  if(mode==='shake') {
    // Variantes reproducibles: cambiar el orden de cortes de tamaños
    // cercanos permite escapar de mínimos locales del empaquetador.
    let state=seed>>>0;
    const random=()=>{state=(Math.imul(state,1664525)+1013904223)>>>0;return state/4294967296;};
    for(let i=ranked.length-1;i>0;i--) {
      const maxJump=Math.min(i,Math.max(2,Math.floor(ranked.length/3)));
      const j=i-Math.floor(random()*(maxJump+1));
      [ranked[i],ranked[j]]=[ranked[j],ranked[i]];
    }
  }
  return ranked;
}
function chooseNext(sheet, pending, style, order, cache) {
  let choice=null;
  // Global: en cada espacio evalua todas las piezas restantes, no solo
  // la primera. Evita dejar huecos utilizables para un corte anterior.
  const global=order==='global';
  const counts=new Map();
  for(const p of pending)counts.set(p.uid,(counts.get(p.uid)||0)+1);
  for(let i=0;i<pending.length;i++) {
    const part=pending[i];
    const candidate=offer(sheet,part,style,cache,counts.get(part.uid));
    if(!candidate)continue;
    if(!global)return {index:i,fit:candidate};
    // Priorizar una region ajustada; en igualdad, pieza de mayor area
    // para evitar que piezas diminutas ocupen el ultimo espacio util.
    // Iniciar cada lámina con la pieza mayor: los cortes pequeños
    // deben rellenar el espacio residual, no fragmentarlo al principio.
    // Después del anclaje se escoge el ajuste geométrico más estrecho.
    const score=sheet.items.length===0
      ? [-part.rank.area,...candidate.score]
      : [...candidate.score.slice(0,3),-part.rank.area,
          ...candidate.score.slice(3)];
    if(!choice||lexCompare(score,choice.score)<0)
      choice={index:i,fit:candidate,score};
  }
  return choice;
}
function selectNewSheet(pending,defs,style,cache,opened) {
  let choice=null;
  for(const def of defs) {
    if(Number.isInteger(def.available)&&opened.filter(s=>s.def.id===def.id).length>=def.available)continue;
    const sh=startSheet(def);
    if(!sh)continue;
    let largest=0,first=null;
    const counts=new Map();
    for(const p of pending)counts.set(p.uid,(counts.get(p.uid)||0)+1);
    for(const p of pending) {
      const fit=offer(sh,p,style,cache,counts.get(p.uid));
      if(!fit)continue;
      largest=Math.max(largest,p.rank.area);
      if(!first||p.rank.area>first.part.rank.area)first=fit;
    }
    if(!first)continue;
    // Precio comercial desconocido: usar menor area de lámina.
    // En empate preferir la que pueda albergar la mayor pieza.
    const score=[def.W*def.H,-largest,def.W,def.H];
    if(!choice||lexCompare(score,choice.score)<0)choice={sheet:sh,score};
  }
  return choice?.sheet||null;
}

/**
 * Empaquetado rectangular de contornos DXF: conserva su geometria al exportar.
 * MaxRects NO reemplaza nesting NFP para piezas concavas o recortes internos.
 * 'global' explora todas las piezas por iteracion; area/longest/perimeter
 * conserva la secuencia para ofrecer alternativas deterministas.
 */
export async function packRectangles({pieces,defs,order='area',style='short',seed=1,onProgress}) {
  if(!pieces?.length||!defs?.length)return {sheets:[],unplaced:[]};
  const cache=new Map(),sheets=[],unplaced=[],pending=orderParts(expand(pieces),order,seed);
  const total=pending.length;
  let done=0,last=performance.now();
  while(pending.length) {
    let target=null,next=null;
    // Usar siempre láminas ya abiertas antes de comprar una nueva.
    for(const sheet of sheets) {
      const c=chooseNext(sheet,pending,style,order,cache);
      if(c && (!next||lexCompare(c.fit.score,next.fit.score)<0))
        { target=sheet; next=c; }
    }
    if(!next) {
      const sheet=selectNewSheet(pending,defs,style,cache,sheets);
      if(!sheet) {
        unplaced.push(...pending.map(p=>p.name));
        done+=pending.length;
        onProgress?.(done,total);
        break;
      }
      sheets.push(sheet);
      target=sheet;
      next=chooseNext(sheet,pending,style,order,cache);
      if(!next)throw new Error('No se pudo colocar una pieza en la nueva lamina');
    }
    insert(target,next.fit);
    pending.splice(next.index,1);
    done++;
    onProgress?.(done,total);
    if(performance.now()-last>35) {
      await new Promise(resolve=>setTimeout(resolve,0));
      last=performance.now();
    }
  }
  return {sheets:sheets.map(s=>({def:s.def,items:s.items})),unplaced};
}
