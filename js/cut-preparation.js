// Hoja de operaciones GEOMÉTRICAS, NO es código CNC ni postprocesador.
// Orden: perforaciones/recortes interiores antes del contorno exterior
// de su pieza para evitar soltarla antes de terminar las operaciones.
// No incluye lead-ins, compensación de kerf, alturas, velocidades ni M-codes.
const pointOK=p=>Array.isArray(p)&&p.length===2&&p.every(Number.isFinite);
const center=poly=>poly.reduce((a,p)=>[a[0]+p[0]/poly.length,a[1]+p[1]/poly.length],[0,0]);
export function prepareCutSequence(sheets){
  if(!Array.isArray(sheets))throw new Error('Plano de corte inválido.');
  const operations=[];
  for(let i=0;i<sheets.length;i++){
    const sheet=sheets[i];
    const remaining=sheet.items.map((item,n)=>({...item,index:n+1}));
    let origin=[sheet.def.margin||0,sheet.def.margin||0];
    while(remaining.length){
      let best=0,bestDist=Infinity;
      for(let k=0;k<remaining.length;k++){
        const item=remaining[k];
        if(!Array.isArray(item.poly)||item.poly.length<3||
           !item.poly.every(pointOK))throw new Error('Contorno exterior inválido.');
        const c=center(item.poly);
        const d=Math.hypot(c[0]-origin[0],c[1]-origin[1]);
        if(d<bestDist){bestDist=d;best=k;}
      }
      const item=remaining.splice(best,1)[0];
      for(let k=0;k<(item.holes||[]).length;k++){
        const pts=item.holes[k];
        if(!Array.isArray(pts)||pts.length<3||!pts.every(pointOK))
          throw new Error('Recorte interior inválido.');
        operations.push({sheet:i+1,piece:item.name,item:item.index,
          order:operations.length+1,type:'INTERIOR',hole:k+1,
          vertices:pts.length,points:pts});
      }
      operations.push({sheet:i+1,piece:item.name,item:item.index,
        order:operations.length+1,type:'EXTERIOR',hole:0,
        vertices:item.poly.length,points:item.poly});
      origin=center(item.poly);
    }
  }
  return operations;
}
export function cutSequenceCSV(operations,unit){
  const lines=[['Paso','Lámina','Pieza','Ítem','Operación','Recorte','Vértices','Unidad']];
  for(const o of operations)
    lines.push([o.order,o.sheet,o.piece,o.item,o.type,o.hole,o.vertices,unit]);
  return '\uFEFF'+lines.map(line=>line.map(v=>
    '"'+String(v).replaceAll('"','""')+'"').join(',')).join('\r\n');
}
