// NFP de contornos simples CÓNCAVOS: representación por unión de
// sumas de Minkowski de triángulos (descomposición ear-clipping).
// El conjunto de intersecciones es exactamente la unión de los NFP
// convexos parciales SI ambos contornos son simples y sin perforaciones.
// Generamos puntos cerca de sus fronteras; un filtro geométrico externo
// valida las posiciones. No es una operación booleana de polígonos unidos.
import { convexNoFitPolygon } from './nfp-convex.js';
const EPS=1e-9;
const cross=(a,b,c)=>(b[0]-a[0])*(c[1]-a[1])-
  (b[1]-a[1])*(c[0]-a[0]);
function area(p){
  let sum=0;
  for(let i=0;i<p.length;i++){
    const a=p[i],b=p[(i+1)%p.length];
    sum+=a[0]*b[1]-b[0]*a[1];
  }
  return sum/2;
}
function pointInTriangle(p,a,b,c){
  const x=cross(a,b,p),y=cross(b,c,p),z=cross(c,a,p);
  return x>=-EPS&&y>=-EPS&&z>=-EPS;
}
export function triangulateSimplePolygon(points){
  if(!Array.isArray(points)||points.length<3||points.length>80)return null;
  const clean=points.filter((p,i)=>i===0||
    Math.hypot(p[0]-points[i-1][0],p[1]-points[i-1][1])>EPS);
  if(clean.length>3&&Math.hypot(clean[0][0]-clean.at(-1)[0],clean[0][1]-clean.at(-1)[1])<EPS)
    clean.pop();
  if(clean.length<3||!clean.every(p=>p.length===2&&p.every(Number.isFinite))||
    Math.abs(area(clean))<EPS)return null;
  const v=area(clean)>0?[...clean]:[...clean].reverse();
  const idx=v.map((_,i)=>i),triangles=[];
  let guard=0;
  while(idx.length>3&&guard++<v.length*v.length){
    let found=false;
    for(let j=0;j<idx.length;j++){
      const a=v[idx[(j-1+idx.length)%idx.length]];
      const b=v[idx[j]],c=v[idx[(j+1)%idx.length]];
      if(cross(a,b,c)<=EPS)continue;
      let contains=false;
      for(const k of idx){
        const p=v[k];
        if(p===a||p===b||p===c)continue;
        if(pointInTriangle(p,a,b,c)){contains=true;break;}
      }
      if(contains)continue;
      triangles.push([a,b,c]);
      idx.splice(j,1);found=true;break;
    }
    if(!found)return null;
  }
  if(idx.length!==3)return null;
  triangles.push(idx.map(k=>v[k]));
  return triangles;
}
function strictInside(point,poly){
  for(let i=0;i<poly.length;i++){
    const a=poly[i],b=poly[(i+1)%poly.length];
    if(Math.abs(cross(a,b,point))<EPS &&
      point[0]>=Math.min(a[0],b[0])-EPS&&point[0]<=Math.max(a[0],b[0])+EPS &&
      point[1]>=Math.min(a[1],b[1])-EPS&&point[1]<=Math.max(a[1],b[1])+EPS)return false;
  }
  let inside=false;
  for(let i=0,j=poly.length-1;i<poly.length;j=i++){
    const a=poly[i],b=poly[j];
    if((a[1]>point[1])!==(b[1]>point[1])&&
      point[0]<(b[0]-a[0])*(point[1]-a[1])/(b[1]-a[1])+a[0])
      inside=!inside;
  }
  return inside;
}
export function concaveNfpCandidates(fixed,moving,gap=0,limit=1200){
  const ft=triangulateSimplePolygon(fixed),mt=triangulateSimplePolygon(moving);
  if(!ft||!mt||ft.length*mt.length>400)return [];
  const components=[];
  for(const a of ft)for(const b of mt)
    components.push(convexNoFitPolygon(a,b));
  const points=[],keys=new Set();
  for(let compIndex=0;compIndex<components.length;compIndex++){
    const hull=components[compIndex];
    for(let i=0;i<hull.length;i++){
      const a=hull[i],b=hull[(i+1)%hull.length];
      const dx=b[0]-a[0],dy=b[1]-a[1],len=Math.hypot(dx,dy);
      if(len<EPS)continue;
      const nx=dy/len,ny=-dx/len;
      for(const t of [0,.5,1]){
        const x=a[0]+t*dx,y=a[1]+t*dy;
        // Descartar fronteras interiores a la unión, salvo puntos
        // exactamente sobre otra frontera (contacto múltiple).
        if(components.some((poly,j)=>j!==compIndex&&strictInside([x,y],poly)))continue;
        const px=x+nx*gap,py=y+ny*gap;
        const key=Math.round(px*1e5)+','+Math.round(py*1e5);
        if(keys.has(key))continue;
        keys.add(key);points.push([px,py]);
        if(points.length>=limit)return points;
      }
    }
  }
  return points;
}
