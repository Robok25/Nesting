// Optimizador de cortes 1D con múltiples longitudes comerciales disponibles.
// No garantiza el mínimo matemático global, pero compara tres estrategias.
// Unidades internas: milímetros.
const EPS=1e-7;
function pack(p,lengths,mode) {
  const trims=p.trimStart+p.trimEnd;
  const cuts=p.cuts.flatMap(c=>Array.from({length:c.qty},()=>({
    name:c.name,length:c.length,kerf:p.kerf,consumption:c.length+p.kerf,
  }))).sort((a,b)=>b.consumption-a.consumption);
  const bars=[];
  for(let index=0;index<cuts.length;index++){
    const piece=cuts[index];
    let target=null,remaining=Infinity;
    for(const bar of bars) {
      if(bar.remaining+EPS>=piece.consumption &&
        bar.remaining-piece.consumption<remaining){
        target=bar;remaining=bar.remaining-piece.consumption;
      }
    }
    if(!target){
      const feasible=lengths.filter(l=>l-trims+EPS>=piece.consumption);
      if(!feasible.length)throw new Error('Un corte no cabe en ninguna longitud comercial.');
      const unallocated=cuts.slice(index).reduce((n,c)=>n+c.consumption,0);
      let chosen=feasible[0];
      if(mode==='largest')chosen=feasible[feasible.length-1];
      if(mode==='demand')chosen=feasible.reduce((best,l)=>
        Math.abs(l-trims-Math.min(unallocated,l-trims)) <
          Math.abs(best-trims-Math.min(unallocated,best-trims))?l:best,feasible[0]);
      target={stockLength:chosen,remaining:chosen-trims,items:[]};
      bars.push(target);
    }
    target.items.push(piece);
    target.remaining=Math.max(0,target.remaining-piece.consumption);
  }
  return bars;
}
export function optimizeMultipleStocks(p) {
  const trims=p.trimStart+p.trimEnd;
  const lengths=[...new Set([p.stockLength,...(p.stockLengths||[])]
    .filter(v=>Number.isFinite(v)&&v>trims))].sort((a,b)=>a-b);
  if(!lengths.length||lengths.length>12)
    throw new Error('Selecciona de una a doce longitudes comerciales válidas.');
  const tries=['smallest','largest','demand'].map(mode=>pack(p,lengths,mode));
  const totalStock=bars=>bars.reduce((s,b)=>s+b.stockLength,0);
  tries.sort((a,b)=>totalStock(a)-totalStock(b)||a.length-b.length||
    a.reduce((s,x)=>s+x.remaining,0)-b.reduce((s,x)=>s+x.remaining,0));
  const bars=tries[0].map((b,i)=>({
    index:i+1,stockLength:b.stockLength,items:b.items,
    remaining:b.remaining,used:b.stockLength-trims-b.remaining,
    usable:b.stockLength-trims,trimStart:p.trimStart,trimEnd:p.trimEnd,
  }));
  const net=bars.reduce((s,b)=>s+b.items.reduce((n,p)=>n+p.length,0),0);
  const pieces=bars.reduce((s,b)=>s+b.items.length,0);
  const kerf=pieces*p.kerf;
  const gross=totalStock(bars);
  const remnant=bars.reduce((s,b)=>s+b.remaining,0);
  const totalTrims=bars.length*trims;
  const minimumReusable=Number.isFinite(p.minReusable)&&p.minReusable>=0?p.minReusable:300;
  const reusableBars=bars.filter(b=>b.remaining>0&&b.remaining>=minimumReusable);
  const reusableRemnant=reusableBars.reduce((s,b)=>s+b.remaining,0);
  return {
    profile:{family:p.family,material:p.material,section:p.section,
      stockLength:p.stockLength,stockLengths:lengths,
      kerf:p.kerf,trimStart:p.trimStart,trimEnd:p.trimEnd},
    minimumReusable,reusableBars:reusableBars.length,
    reusableRemnant,shortRemnant:remnant-reusableRemnant,
    bars,pieces,net,kerf,trims:totalTrims,gross,remnant,
    utilization:gross>0?net/gross*100:0,
  };
}
