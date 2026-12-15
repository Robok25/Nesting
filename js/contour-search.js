// Búsqueda de puntos de contacto entre CONTORNOS reales.
// Genera posiciones candidatas a partir de vértices, segmentos y normales.
// No es el NFP cerrado completo; la factibilidad la determina el verificador
// de colisión poligonal. Permite aprovechar concavidades que MaxRects ignora.
const EPS=1e-10;
function sample(poly,n){
  if(poly.length<=n)return poly;
  return Array.from({length:n},(_,i)=>poly[Math.floor(i*poly.length/n)]);
}
function edges(poly,n){
  const stride=Math.max(1,Math.ceil(poly.length/n));
  const out=[];
  for(let i=0;i<poly.length;i+=stride){
    const a=poly[i],b=poly[(i+1)%poly.length];
    const len=Math.hypot(b[0]-a[0],b[1]-a[1]);
    if(len>EPS)out.push({a,b,len,ux:(b[0]-a[0])/len,uy:(b[1]-a[1])/len});
  }
  return out;
}
export function contourContactPositions(moving,fixed,gap=0,limit=2400){
  if(!Array.isArray(moving)||!Array.isArray(fixed)||moving.length<3||fixed.length<3)return [];
  const pts=[];
  const used=new Set();
  const add=(x,y)=>{
    if(!Number.isFinite(x)||!Number.isFinite(y))return;
    const key=Math.round(x*1e5)+':'+Math.round(y*1e5);
    if(used.has(key))return;
    used.add(key);pts.push([x,y]);
  };
  const mv=sample(moving,18),fv=sample(fixed,18);
  const me=edges(moving,16),fe=edges(fixed,16);
  // Contacto de vértices y desplazamiento normal que conserva el gap.
  for(const a of fv)for(const b of mv){
    add(a[0]-b[0],a[1]-b[1]);
    if(pts.length>=limit)return pts;
  }
  // Proyecta un vértice sobre cada segmento contrario, también en las
  // posiciones 0/50/100% del segmento y con ambos sentidos de normal.
  const project=(vertices,segments,reverse)=>{
    for(const p of vertices)for(const e of segments){
      const t=Math.max(0,Math.min(1,((p[0]-e.a[0])*e.ux+
        (p[1]-e.a[1])*e.uy)/e.len));
      for(const u of [0,t,.5,1]){
        const x=e.a[0]+e.ux*e.len*u;
        const y=e.a[1]+e.uy*e.len*u;
        for(const side of [-1,1]){
          const tx=x+side*(-e.uy)*gap,ty=y+side*e.ux*gap;
          if(reverse)add(p[0]-tx,p[1]-ty);
          else add(tx-p[0],ty-p[1]);
          if(pts.length>=limit)return;
        }
      }
    }
  };
  project(mv,fe,false);
  if(pts.length<limit)project(fv,me,true);
  return pts.slice(0,limit);
}
