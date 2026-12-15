import { optimizeMultipleStocks } from './profile-multi-stock.js';
// Optimizador 1D sin dependencias de la interfaz.
// BFD como solución inicial; para lotes pequeños realiza una búsqueda
// acotada para intentar reducir el número de barras.
export function optimizeProfile(p) {
  if (Array.isArray(p.stockLengths) && p.stockLengths.some(v=>Number.isFinite(v)&&v>0&&Math.abs(v-p.stockLength)>1e-7)) {
    const original=optimizeProfile({...p,stockLengths:[]});
    const mixed=optimizeMultipleStocks(p);
    // Nunca entregar una compra más grande que la solución anterior.
    return mixed.gross<original.gross-1e-7 ||
      (Math.abs(mixed.gross-original.gross)<1e-7&&mixed.bars.length<original.bars.length)
      ? mixed : original;
  }
  const expanded = [];
  for (const cut of p.cuts) {
    for (let i = 0; i < cut.qty; i++) {
      expanded.push({
        name: String(cut.name).trim(),
        length: cut.length,
        kerf: p.kerf,
        consumption: cut.length + p.kerf,
      });
    }
  }
  expanded.sort((a, b) => b.consumption - a.consumption || a.name.localeCompare(b.name, 'es'));
  const usable = p.stockLength - p.trimStart - p.trimEnd;
  const eps = 1e-7;

  // Solución BFD, rápida y estable para cualquier lote.
  const bfd = [];
  for (const piece of expanded) {
    let target = null, bestRemaining = Infinity;
    for (const bar of bfd) {
      const left = bar.remaining - piece.consumption;
      if (left >= -eps && left < bestRemaining) {
        target = bar;
        bestRemaining = left;
      }
    }
    if (!target) {
      target = { remaining: usable, items: [] };
      bfd.push(target);
    }
    target.items.push(piece);
    target.remaining = Math.max(0, target.remaining - piece.consumption);
  }

  let best = bfd.map((bar) => ({ remaining: bar.remaining, items: [...bar.items] }));
  let bestCount = best.length;

  // Búsqueda exacta acotada: no puede empeorar BFD y no bloquea el navegador
  // indefinidamente. El límite de nodos evita explosiones combinatorias.
  if (expanded.length <= 16 && bestCount > 1) {
    const bins = [];
    let nodes = 0;
    const maxNodes = 80000;
    const remainingSum = new Array(expanded.length + 1).fill(0);
    for (let i = expanded.length - 1; i >= 0; i--) {
      remainingSum[i] = remainingSum[i + 1] + expanded[i].consumption;
    }
    function search(idx) {
      if (++nodes > maxNodes) return;
      if (idx === expanded.length) {
        if (bins.length < bestCount) {
          bestCount = bins.length;
          best = bins.map((b) => ({ remaining: b.remaining, items: [...b.items] }));
        }
        return;
      }
      const available = bins.reduce((sum, b) => sum + b.remaining, 0);
      const stillNeeded = Math.max(0, remainingSum[idx] - available);
      const extra = Math.ceil(Math.max(0, stillNeeded - eps) / usable);
      if (bins.length + extra >= bestCount) return;

      const item = expanded[idx];
      const visited = new Set();
      for (const bin of bins) {
        const signature = Math.round(bin.remaining * 1e6);
        if (visited.has(signature)) continue;
        visited.add(signature);
        if (item.consumption > bin.remaining + eps) continue;
        bin.remaining -= item.consumption;
        bin.items.push(item);
        search(idx + 1);
        bin.items.pop();
        bin.remaining += item.consumption;
      }
      if (bins.length + 1 < bestCount) {
        bins.push({ remaining: usable - item.consumption, items: [item] });
        search(idx + 1);
        bins.pop();
      }
    }
    search(0);
  }

  const bars = best.map((bar, i) => ({
    index: i + 1,
    items: bar.items,
    remaining: Math.max(0, bar.remaining),
    usable,
    used: usable - bar.remaining,
    trimStart: p.trimStart,
    trimEnd: p.trimEnd,
  }));
  const net = expanded.reduce((sum, piece) => sum + piece.length, 0);
  const kerf = expanded.length * p.kerf;
  const trims = bars.length * (p.trimStart + p.trimEnd);
  const gross = bars.length * p.stockLength;
  const remnant = bars.reduce((sum, bar) => sum + bar.remaining, 0);
  const minimumReusable=Number.isFinite(p.minReusable)&&p.minReusable>=0?p.minReusable:300;
  const reusableBars=bars.filter(bar=>bar.remaining>=minimumReusable&&bar.remaining>0);
  const reusableRemnant=reusableBars.reduce((sum,bar)=>sum+bar.remaining,0);
  return {
    minimumReusable,reusableBars:reusableBars.length,
    reusableRemnant,shortRemnant:remnant-reusableRemnant,
    profile: {
      family: p.family, material: p.material, section: p.section,
      stockLength: p.stockLength, kerf: p.kerf,
      trimStart: p.trimStart, trimEnd: p.trimEnd,
    },
    bars, pieces: expanded.length, net, kerf, trims,
    gross, remnant,
    utilization: gross > 0 ? net / gross * 100 : 0,
  };
}
