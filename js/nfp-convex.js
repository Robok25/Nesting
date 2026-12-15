// No-Fit Polygon (NFP) matemáticamente exacto para POLÍGONOS CONVEXOS
// sin recortes: frontera de la suma de Minkowski F + (-M), donde F es
// contorno fijo y M se traslada (origen normalizado).
// Para cóncavos no debe usarse este casco: se usa búsqueda de contactos.
// El clearance positivo se aproxima con normales y se VALIDA después.
const EPS=1e-9;
const cross=(a,b,c)=>(b[0]-a[0])*(c[1]-a[1])-
  (b[1]-a[1])*(c[0]-a[0]);
export function isConvex(poly) {
  if(!Array.isArray(poly)||poly.length<3)return false;
  let sign=0;
  for(let i=0;i<poly.length;i++){
    const value=cross(poly[i],poly[(i+1)%poly.length],poly[(i+2)%poly.length]);
    if(Math.abs(value)<EPS)continue;
    const s=Math.sign(value);
    if(sign&&sign!==s)return false;
    sign=s;
  }
  return sign!==0;
}
export function convexHull(points) {
  const sorted=points.filter(p=>p.length===2&&p.every(Number.isFinite))
    .map(p=>[p[0],p[1]])
    .sort((a,b)=>a[0]-b[0]||a[1]-b[1]);
  const unique=sorted.filter((p,i)=>i===0||
    Math.abs(p[0]-sorted[i-1][0])>EPS||
    Math.abs(p[1]-sorted[i-1][1])>EPS);
  if(unique.length<3)return unique;
  const low=[],high=[];
  for(const p of unique){
    while(low.length>=2&&cross(low[low.length-2],low[low.length-1],p)<=EPS)low.pop();
    low.push(p);
  }
  for(let i=unique.length-1;i>=0;i--){
    const p=unique[i];
    while(high.length>=2&&cross(high[high.length-2],high[high.length-1],p)<=EPS)high.pop();
    high.push(p);
  }
  low.pop();high.pop();
  return [...low,...high];
}
export function convexNoFitPolygon(fixed,moving) {
  if(!isConvex(fixed)||!isConvex(moving))
    throw new Error('NFP convexo requiere dos contornos convexos.');
  if(fixed.length*moving.length>30000)
    throw new Error('NFP demasiado complejo para evaluación acotada.');
  const differences=[];
  for(const f of fixed)for(const m of moving)
    differences.push([f[0]-m[0],f[1]-m[1]]);
  return convexHull(differences);
}
export function convexNfpCandidates(fixed,moving,gap=0) {
  const hull=convexNoFitPolygon(fixed,moving);
  const points=[],keys=new Set();
  const add=(x,y)=>{
    const key=Math.round(x*1e6)+','+Math.round(y*1e6);
    if(keys.has(key))return;
    keys.add(key);points.push([x,y]);
  };
  for(let i=0;i<hull.length;i++){
    const a=hull[i],b=hull[(i+1)%hull.length];
    const dx=b[0]-a[0],dy=b[1]-a[1],d=Math.hypot(dx,dy);
    if(d<EPS)continue;
    // Hull CCW; normal exterior a la derecha del segmento.
    const nx=dy/d,ny=-dx/d;
    for(const t of [0,.25,.5,.75,1])
      add(a[0]+dx*t+nx*gap,a[1]+dy*t+ny*gap);
    if(gap>0){
      const prev=hull[(i-1+hull.length)%hull.length];
      const pdx=a[0]-prev[0],pdy=a[1]-prev[1],plen=Math.hypot(pdx,pdy);
      if(plen>EPS){
        const px=pdy/plen,py=-pdx/plen;
        add(a[0]+gap*(nx+px),a[1]+gap*(ny+py));
      }
    }
  }
  return points;
}
