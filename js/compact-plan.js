// Compactador conservador de contornos, independiente del optimizador.
// Desplaza piezas hacia el origen sin cambiar ángulo ni cantidad.
// Usa cajas como barreras: no atraviesa otras piezas ni altera kerf/gap.
// Las piezas irregulares siguen conservando sus polígonos DXF.
const EPS=1e-8;
function slide(item,dx,dy) {
  const translated=poly=>poly.map(([x,y])=>[x+dx,y+dy]);
  item.poly=translated(item.poly);
  item.holes=(item.holes||[]).map(translated);
  const b=item.bb;
  item.bb={minX:b.minX+dx,minY:b.minY+dy,maxX:b.maxX+dx,maxY:b.maxY+dy};
}
export function compactSheet(sheet,passes=3) {
  const d=sheet.def,m=d.margin||0,g=d.gap||0;
  if(!sheet.items?.length||g<0)return sheet;
  for(let pass=0;pass<passes;pass++){
    let moves=0;
    // Primer orden Y y después X para generar franjas contiguas.
    const ordered=[...sheet.items].sort((a,b)=>
      a.bb.minY-b.bb.minY||a.bb.minX-b.bb.minX);
    for(const it of ordered){
      for(const axis of ['y','x']){
        const b=it.bb;
        const alongMin=axis==='x'?'minX':'minY';
        const alongMax=axis==='x'?'maxX':'maxY';
        const orthMin=axis==='x'?'minY':'minX';
        const orthMax=axis==='x'?'maxY':'maxX';
        let destination=m;
        for(const other of sheet.items){
          if(other===it)continue;
          const o=other.bb;
          const orthOverlap=b[orthMin]<o[orthMax]+g-EPS&&
            b[orthMax]>o[orthMin]-g+EPS;
          if(!orthOverlap)continue;
          // Solo obstáculos anteriores: no permitir atravesar piezas.
          if(o[alongMin]<b[alongMin]-EPS)
            destination=Math.max(destination,o[alongMax]+g);
        }
        const delta=destination-b[alongMin];
        if(delta< -EPS){
          if(axis==='x')slide(it,delta,0);
          else slide(it,0,delta);
          moves++;
        }
      }
    }
    if(!moves)break;
  }
  return sheet;
}
export function compactPlan(plan) {
  // Conserva exactamente los mismos objetos de resultados, sin copiar
  // capas ni metadatos. El verificador del llamador valida el plan final.
  for(const sheet of plan.sheets||[])compactSheet(sheet);
  return plan;
}
