// Métricas independientes de calidad de nesting. Las zonas libres se
// calculan de forma conservadora contra las CAJAS de las piezas.
// No se presenta una caja libre como retazo real para geometría irregular:
// es únicamente una cota segura y útil para comparar acomodos.
const EPS=1e-7;
const intersects=(a,b)=>a.x<b.x+b.w-EPS&&a.x+a.w>b.x+EPS&&
  a.y<b.y+b.h-EPS&&a.y+a.h>b.y+EPS;
const contains=(a,b)=>b.x>=a.x-EPS&&b.y>=a.y-EPS&&
  b.x+b.w<=a.x+a.w+EPS&&b.y+b.h<=a.y+a.h+EPS;

export function freeRectangles(sheet) {
  const d=sheet.def,m=d.margin||0,g=Math.max(0,d.gap||0);
  const W=d.W-2*m,H=d.H-2*m;
  if(!(W>0&&H>0))return [];
  let free=[{x:m,y:m,w:W,h:H}];
  for(const it of sheet.items) {
    const b=it.bb;
    // Conservador: gap hacia +X/+Y. No ampliar fuera del margen permitido.
    const blocked={x:b.minX,y:b.minY,
      w:Math.min(d.W-m,b.maxX+g)-b.minX,
      h:Math.min(d.H-m,b.maxY+g)-b.minY};
    const next=[];
    for(const r of free) {
      if(!intersects(r,blocked)){next.push(r);continue;}
      const x2=r.x+r.w,y2=r.y+r.h;
      const bx2=blocked.x+blocked.w,by2=blocked.y+blocked.h;
      if(blocked.x>r.x+EPS)next.push({x:r.x,y:r.y,w:blocked.x-r.x,h:r.h});
      if(bx2<x2-EPS)next.push({x:bx2,y:r.y,w:x2-bx2,h:r.h});
      if(blocked.y>r.y+EPS)next.push({x:r.x,y:r.y,w:r.w,h:blocked.y-r.y});
      if(by2<y2-EPS)next.push({x:r.x,y:by2,w:r.w,h:y2-by2});
    }
    free=next.filter((r,i)=>r.w>EPS&&r.h>EPS&&
      !next.some((other,j)=>j!==i&&contains(other,r)&&
        (!contains(r,other)||j<i)));
  }
  return free;
}
export function measureNest(plan) {
  let purchased=0, largestRemnant=0, fragmentPenalty=0, compactness=0;
  for(const sh of plan.sheets) {
    const d=sh.def;
    purchased+=d.W*d.H;
    if(!sh.items.length)continue;
    const free=freeRectangles(sh);
    const largest=free.reduce((a,r)=>Math.max(a,r.w*r.h),0);
    largestRemnant+=largest;
    const occupied=sh.items.reduce((a,it)=>a+it.area,0);
    const usable=(d.W-2*d.margin)*(d.H-2*d.margin);
    // Descontar kerf/gap de manera conservadora de la zona recuperable.
    const unused=Math.max(0,usable-occupied);
    fragmentPenalty+=Math.max(0,unused-largest);
    const minX=Math.min(...sh.items.map(it=>it.bb.minX));
    const minY=Math.min(...sh.items.map(it=>it.bb.minY));
    const maxX=Math.max(...sh.items.map(it=>it.bb.maxX));
    const maxY=Math.max(...sh.items.map(it=>it.bb.maxY));
    compactness+=(maxX-minX)*(maxY-minY)/(d.W*d.H);
  }
  return {missing:plan.unplaced.length,purchased,
    sheets:plan.sheets.length,largestRemnant,fragmentPenalty,compactness};
}
export function betterNest(a,b) {
  const x=measureNest(a),y=measureNest(b);
  if(x.missing!==y.missing)return x.missing<y.missing;
  if(Math.abs(x.purchased-y.purchased)>EPS)return x.purchased<y.purchased;
  if(x.sheets!==y.sheets)return x.sheets<y.sheets;
  // Equivalente compra y hojas: favorecer un sobrante recuperable grande,
  // antes que numerosos pasillos de desperdicio.
  if(Math.abs(x.fragmentPenalty-y.fragmentPenalty)>1e-5)
    return x.fragmentPenalty<y.fragmentPenalty;
  if(Math.abs(x.largestRemnant-y.largestRemnant)>1e-5)
    return x.largestRemnant>y.largestRemnant;
  return x.compactness<y.compactness-EPS;
}
