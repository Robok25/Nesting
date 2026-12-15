// Motor de nesting: heurística bottom-left con índice espacial y posiciones candidatas.
// Se ejecuta por grupo (material + calibre). Las piezas se comparan por su contorno exterior:
// los agujeros no permiten anidar otra pieza (criterio conservador).
import { packRectangles } from './maxrects.js';
import { betterNest, measureNest } from './nest-quality.js';
import { compactPlan } from './compact-plan.js';
import { contourContactPositions } from './contour-search.js';
import { isConvex, convexNfpCandidates } from './nfp-convex.js';
import { concaveNfpCandidates } from './nfp-concave.js';
const EPS = 1e-9;
// Cuántas piezas recientes se usan como referencia para generar posiciones (equilibrio velocidad/precisión)
const RECENT = 15;
const BAND = 0.6; // fracción de la altura de la pieza en la que se busca contacto

export function bbox(p) {
  let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
  for (const [x, y] of p) {
    if (x < minX) minX = x;
    if (y < minY) minY = y;
    if (x > maxX) maxX = x;
    if (y > maxY) maxY = y;
  }
  return { minX, minY, maxX, maxY };
}

export function rotate(p, deg) {
  const r = (deg * Math.PI) / 180;
  const c = Math.cos(r), s = Math.sin(r);
  return p.map(([x, y]) => [x * c - y * s, x * s + y * c]);
}

export function normalize(p) {
  const b = bbox(p);
  return p.map(([x, y]) => [x - b.minX, y - b.minY]);
}

export function centroid(p) {
  const n = p.length;
  return [p.reduce((s, q) => s + q[0], 0) / n, p.reduce((s, q) => s + q[1], 0) / n];
}

function translate(p, dx, dy) {
  return p.map(([x, y]) => [x + dx, y + dy]);
}

function rectGap(a, b) {
  const dx = Math.max(0, b.minX - a.maxX, a.minX - b.maxX);
  const dy = Math.max(0, b.minY - a.maxY, a.minY - b.maxY);
  return Math.hypot(dx, dy);
}

function segInter(a, b, c, d) {
  const o = (p, q, r) => (q[0] - p[0]) * (r[1] - p[1]) - (q[1] - p[1]) * (r[0] - p[0]);
  const o1 = o(a, b, c), o2 = o(a, b, d), o3 = o(c, d, a), o4 = o(c, d, b);
  return o1 * o2 < 0 && o3 * o4 < 0;
}

function segDist(p, a, b) {
  const dx = b[0] - a[0], dy = b[1] - a[1];
  const L = dx * dx + dy * dy;
  let t = L ? ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / L : 0;
  t = Math.max(0, Math.min(1, t));
  return Math.hypot(p[0] - (a[0] + t * dx), p[1] - (a[1] + t * dy));
}

function inside(pt, poly) {
  let c = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const [xi, yi] = poly[i], [xj, yj] = poly[j];
    if (yi > pt[1] !== yj > pt[1] && pt[0] < ((xj - xi) * (pt[1] - yi)) / (yj - yi) + xi) c = !c;
  }
  return c;
}

// Distancia mínima entre dos polígonos. Devuelve 0 si se intersectan.
export function polyDistance(A, B) {
  for (let i = 0; i < A.length; i++) {
    const a1 = A[i], a2 = A[(i + 1) % A.length];
    for (let j = 0; j < B.length; j++) {
      if (segInter(a1, a2, B[j], B[(j + 1) % B.length])) return 0;
    }
  }
  if (inside(A[0], B) || inside(B[0], A)) return 0;
  let d = Infinity;
  for (let i = 0; i < A.length; i++) {
    for (const v of B) d = Math.min(d, segDist(v, A[i], A[(i + 1) % A.length]));
  }
  for (let i = 0; i < B.length; i++) {
    for (const v of A) d = Math.min(d, segDist(v, B[i], B[(i + 1) % B.length]));
  }
  return d;
}

// Muestra de vértices para generar posiciones "pegadas" vértice con vértice.
function sampleVerts(poly, max = 6) {
  if (poly.length <= max) return poly;
  const step = poly.length / max;
  const out = [];
  for (let i = 0; i < max; i++) out.push(poly[Math.floor(i * step)]);
  return out;
}

// Variantes (rotaciones) de una pieza para una definición de lámina.
function variantsFor(inst, def) {
  const key = def.id + ':' + def.angles.join(',');
  if (!inst.cache.has(key)) {
    inst.cache.set(
      key,
      def.angles.map((a) => {
        const rot = rotate(inst.outer, a);
        const b = bbox(rot);
        const poly = rot.map(([x, y]) => [x - b.minX, y - b.minY]);
        const holes = inst.holes.map((h) => translate(rotate(h, a), -b.minX, -b.minY));
        return { angle: a, poly, holes, bb: bbox(poly) };
      })
    );
  }
  return inst.cache.get(key);
}

// ---------- Índice espacial de la lámina ----------
function newSheet(def) {
  const cs = Math.max(10, Math.min(def.W, def.H) / 25);
  return {
    def,
    ctx: { W: def.W, H: def.H, margin: def.margin, g: Math.max(def.gap, 0) },
    items: [],
    grid: new Map(),
    cs,
    used: 0,
    bounds: { minX: Infinity, minY: Infinity, maxX: -Infinity, maxY: -Infinity },
    fail: new Set(), // piezas que ya no caben aquí (las láminas solo se llenan, nunca se vacían)
  };
}

function cellRange(bb, cs) {
  return [Math.floor(bb.minX / cs), Math.floor(bb.maxX / cs), Math.floor(bb.minY / cs), Math.floor(bb.maxY / cs)];
}

function addItem(sh, pl) {
  const idx = sh.items.length;
  sh.items.push(pl);
  sh.used += pl.area;
  sh.bounds.minX = Math.min(sh.bounds.minX, pl.bb.minX);
  sh.bounds.minY = Math.min(sh.bounds.minY, pl.bb.minY);
  sh.bounds.maxX = Math.max(sh.bounds.maxX, pl.bb.maxX);
  sh.bounds.maxY = Math.max(sh.bounds.maxY, pl.bb.maxY);
  const [i0, i1, j0, j1] = cellRange(pl.bb, sh.cs);
  for (let i = i0; i <= i1; i++) {
    for (let j = j0; j <= j1; j++) {
      const key = i * 100003 + j;
      let list = sh.grid.get(key);
      if (!list) { list = []; sh.grid.set(key, list); }
      list.push(idx);
    }
  }
}

function nearItems(sh, bb, g) {
  const [i0, i1, j0, j1] = cellRange(
    { minX: bb.minX - g, maxX: bb.maxX + g, minY: bb.minY - g, maxY: bb.maxY + g },
    sh.cs
  );
  // Marca de visita por índice para no repetir piezas que ocupan varias celdas
  sh.stamp = (sh.stamp || 0) + 1;
  if (!sh.seen || sh.seen.length < sh.items.length) sh.seen = new Int32Array(sh.items.length + 64);
  const out = [];
  for (let i = i0; i <= i1; i++) {
    for (let j = j0; j <= j1; j++) {
      const list = sh.grid.get(i * 100003 + j);
      if (!list) continue;
      for (const idx of list) {
        if (sh.seen[idx] !== sh.stamp) { sh.seen[idx] = sh.stamp; out.push(idx); }
      }
    }
  }
  return out;
}

// ¿Cabe la pieza con su esquina inferior izquierda en (x, y)?
function feasible(sh, v, x, y) {
  const { W, H, margin, g } = sh.ctx;
  if (x < margin - EPS || y < margin - EPS) return false;
  if (x + v.bb.maxX > W - margin + EPS || y + v.bb.maxY > H - margin + EPS) return false;
  const bb = { minX: x, minY: y, maxX: x + v.bb.maxX, maxY: y + v.bb.maxY };
  let cand = null;
  for (const idx of nearItems(sh, bb, g)) {
    const it = sh.items[idx];
    if (rectGap(bb, it.bb) > g + EPS) continue;
    if (!cand) cand = translate(v.poly, x, y);
    if (g === 0 ? interiorsOverlap(cand, it.poly) : polyDistance(cand, it.poly) < g - 1e-7) return false;
  }
  return true;
}

const before = (a, b) => a.y < b.y - EPS || (Math.abs(a.y - b.y) < EPS && a.x < b.x);

// Contacto perimetral exacto: longitud del contorno de la pieza que queda a distancia
// de gap de otra pieza o de un borde útil de la lámina.
function edgeSamples(poly, step) {
  const out = [];
  for (let i = 0; i < poly.length; i++) {
    const a = poly[i], b = poly[(i + 1) % poly.length];
    const L = Math.hypot(b[0] - a[0], b[1] - a[1]);
    if (L <= 0) continue;
    const n = Math.max(1, Math.ceil(L / step));
    const seg = L / n;
    for (let k = 0; k < n; k++) {
      const t = (k + 0.5) / n;
      out.push([a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, seg]);
    }
  }
  return out;
}

function contactScore(sh, v, x, y) {
  const { W, H, margin, g } = sh.ctx;
  const tol = 2.5 * g + 0.5;
  const cand = translate(v.poly, x, y);
  const bb = { minX: x, minY: y, maxX: x + v.bb.maxX, maxY: y + v.bb.maxY };
  const near = nearItems(sh, bb, tol).map((idx) => sh.items[idx]);
  const step = Math.max(3, Math.min(v.bb.maxX, v.bb.maxY) / 8);
  let total = 0;
  for (const [px, py, len] of edgeSamples(cand, step)) {
    let touch = false;
    if (px - margin <= tol || W - margin - px <= tol || py - margin <= tol || H - margin - py <= tol) touch = true;
    if (!touch) {
      for (const it of near) {
        const b = it.bb;
        if (px < b.minX - tol || px > b.maxX + tol || py < b.minY - tol || py > b.maxY + tol) continue;
        const P = it.poly;
        let d = Infinity;
        for (let i = 0; i < P.length && d > tol; i++) d = Math.min(d, segDist([px, py], P[i], P[(i + 1) % P.length]));
        if (d <= tol) { touch = true; break; }
      }
    }
    if (touch) total += len;
  }
  return total;
}

// Un acomodo útil no es simplemente una posición válida: debe dejar superficies
// compactas y reducir huecos fragmentados. La selección es determinista.
// Las tres políticas prueban desde abajo, desde la izquierda y por envolvente.
function compactMetrics(sh, v, x, y, policy) {
  const maxX = Math.max(x + v.bb.maxX, sh.bounds.maxX);
  const maxY = Math.max(y + v.bb.maxY, sh.bounds.maxY);
  const minX = Math.min(x, sh.bounds.minX);
  const minY = Math.min(y, sh.bounds.minY);
  const W = sh.ctx.W, H = sh.ctx.H;
  const nx = (maxX - sh.ctx.margin) / W;
  const ny = (maxY - sh.ctx.margin) / H;
  const occupiedEnvelope = (maxX - minX) * (maxY - minY) / (W * H);
  const xPos = x / W, yPos = y / H;
  let priority;
  if (policy === 'left-bottom') {
    priority = xPos * 4 + yPos + occupiedEnvelope * 1.5;
  } else if (policy === 'compact') {
    priority = occupiedEnvelope * 5 + (nx + ny) * 1.25 + (xPos + yPos) * 0.15;
  } else {
    priority = yPos * 4 + xPos + occupiedEnvelope * 1.5;
  }
  return priority;
}

function findPosition(sh, v, policy = 'bottom-left') {
  const { W, H, margin, g } = sh.ctx;
  const maxX = W - margin - v.bb.maxX, maxY = H - margin - v.bb.maxY;
  if (maxX < margin - EPS || maxY < margin - EPS) return null;
  if (!sh.items.length) return { x: margin, y: margin, score: 0 };

  // Índice espacial para colisiones; referencias tanto recientes como antiguas
  // para que las piezas pequeñas puedan rellenar huecos entre piezas grandes.
  const refs = sh.items.length <= 50 ? sh.items :
    [...sh.items.slice(0, 20), ...sh.items.slice(-30)];
  const xs = new Set([margin, maxX]);
  const ys = new Set([margin, maxY]);
  const addX = (x) => { if (x >= margin - EPS && x <= maxX + EPS) xs.add(Math.max(margin, Math.min(maxX, x))); };
  const addY = (y) => { if (y >= margin - EPS && y <= maxY + EPS) ys.add(Math.max(margin, Math.min(maxY, y))); };
  for (const it of refs) {
    const b = it.bb;
    addX(b.maxX + g);
    addX(b.minX - v.bb.maxX - g);
    addX(b.minX);
    addX(b.maxX - v.bb.maxX);
    addY(b.maxY + g);
    addY(b.minY - v.bb.maxY - g);
    addY(b.minY);
    addY(b.maxY - v.bb.maxY);
  }

  // Evalúa múltiples posiciones, no solo las primeras 15 factibles.
  // Esto impide que el contacto perimetral mande piezas a zonas aleatorias.
  const X = [...xs].sort((a, b) => a - b);
  const Y = [...ys].sort((a, b) => a - b);
  const candidates = [];
  const evaluated = new Set();
  const limit = sh.items.length < 50 ? 3000 : 1400;
  let tested = 0;
  const evaluate = (x, y) => {
    if (x < margin - EPS || y < margin - EPS || x > maxX + EPS || y > maxY + EPS) return;
    // La retícula, los vértices y las fronteras NFP generan a menudo
    // la misma traslación. Evitar comprobar una posición repetida ahorra
    // colisiones poligonales sin reducir la búsqueda de lugares distintos.
    const key = Math.round(x * 1e6) + ':' + Math.round(y * 1e6);
    if (evaluated.has(key)) return;
    evaluated.add(key);
    if (!feasible(sh, v, x, y)) return;
    candidates.push({ x, y, score: compactMetrics(sh, v, x, y, policy) });
  };
  const outer = policy === 'left-bottom' ? X : Y;
  const inner = policy === 'left-bottom' ? Y : X;
  for (const a of outer) {
    for (const b of inner) {
      if (++tested > limit) break;
      if (policy === 'left-bottom') evaluate(a, b);
      else evaluate(b, a);
    }
    if (tested > limit) break;
  }

  // En piezas cóncavas, alinear vértices puede cerrar espacios que la caja
  // envolvente nunca detectaría.
  if (sh.items.length <= 55) {
    const verts = sampleVerts(v.poly, 8);
    let tries = 0;
    for (const it of refs) {
      for (const [ax, ay] of sampleVerts(it.poly, 8)) {
        for (const [px, py] of verts) {
          if (++tries > 3500) break;
          const x = ax - px, y = ay - py;
          evaluate(x + g, y);
          evaluate(x, y + g);
          evaluate(x + g, y + g);
        }
        if (tries > 3500) break;
      }
      if (tries > 3500) break;
    }
  }
  // Explorar contactos de contorno sobre piezas ya colocadas. Esto
  // permite que un entrante real reciba una pieza menor incluso cuando
  // los rectángulos envolventes se solaparían.
  if (sh.items.length<=45 && v.poly.length<=240) {
    let extra=0;
    const nearby=refs.slice(-24);
    for(const it of nearby){
      const points=contourContactPositions(v.poly,it.poly,g,320);
      // Si ambos contornos son convexos, añadir la frontera de
      // No-Fit Polygon exacta (Minkowski F + -M). Para cóncavos,
      // conservar la búsqueda de contactos y el filtro de colisión.
      if(isConvex(v.poly)&&isConvex(it.poly) &&
        v.poly.length*it.poly.length<=30000) {
        points.push(...convexNfpCandidates(it.poly,v.poly,g));
      } else if (v.poly.length <= 24 && it.poly.length <= 24) {
        // Contornos cóncavos simples: fronteras de la unión de sumas
        // triangulares, filtradas por el verificador geométrico.
        points.push(...concaveNfpCandidates(it.poly,v.poly,g,280));
      }
      for(const [x,y] of points){
        if(++extra>2700)break;
        evaluate(x,y);
      }
      if(extra>2700)break;
    }
  }
  if (!candidates.length) return null;
  candidates.sort((a, b) => a.score - b.score || a.y - b.y || a.x - b.x);

  // Entre posiciones de compactación comparable, aprovechar el contacto
  // real del perímetro para reducir regiones de sobrante fragmentadas.
  const bestScore = candidates[0].score;
  let best = candidates[0], contact = -1;
  for (const c of candidates.slice(0, 8)) {
    if (c.score > bestScore + 0.015) break;
    const sc = contactScore(sh, v, c.x, c.y);
    if (sc > contact + 1e-8 || (Math.abs(sc - contact) <= 1e-8 && c.score < best.score)) {
      best = c;
      contact = sc;
    }
  }
  return best;
}

function bestPlacement(sh, inst, policy = 'bottom-left') {
  let best = null;
  for (const v of variantsFor(inst, sh.def)) {
    const pos = findPosition(sh, v, policy);
    if (!pos) continue;
    if (!best || pos.score < best.pos.score - EPS ||
        (Math.abs(pos.score - best.pos.score) <= EPS &&
         (pos.y < best.pos.y - EPS ||
          (Math.abs(pos.y - best.pos.y) <= EPS && pos.x < best.pos.x)))) {
      best = { pos, v };
    }
  }
  if (!best) return null;
  const { x, y } = best.pos, v = best.v;
  return {
    name: inst.name,
    area: inst.area,
    angle: v.angle,
    poly: translate(v.poly, x, y),
    holes: v.holes.map((h) => translate(h, x, y)),
    bb: { minX: x, minY: y, maxX: x + v.bb.maxX, maxY: y + v.bb.maxY },
  };
}

// pieces: [{ name, outer, holes, area, qty }]   defs: [{ id, W, H, margin, gap, angles }]
// Devuelve sheets: [{ def, items }] y unplaced: nombres de piezas que no caben.
async function nestPass({ pieces, defs, onProgress, order = 'area', policy = 'bottom-left', seed = 1 }) {
  const instances = [];
  for (const pc of pieces) {
    // Todas las copias de un mismo DXF comparten variantes geométricas
    // inmutables. Antes se recalculaban las rotaciones diez veces para
    // diez copias de una misma referencia.
    const sharedVariants = new Map();
    for (let k = 0; k < pc.qty; k++) {
      instances.push({ name: pc.name, area: pc.area, outer: pc.outer,
        holes: pc.holes || [], cache: sharedVariants });
    }
  }
  // Piezas más grandes primero (por el espacio que ocupan en la caja), sin importar el orden de carga
  // Orden por área real de la geometría (sin caja envolvente), de mayor a menor
  const space = (inst) => { const b = bbox(inst.outer); return (b.maxX - b.minX) * (b.maxY - b.minY); };
  if (order === 'envelope') instances.sort((a, b) => space(b) - space(a) || b.area - a.area);
  else if (order === 'small-first') instances.sort((a, b) => a.area - b.area || space(b) - space(a));
  else if (order === 'longest') instances.sort((a, b) => { const x = bbox(a.outer), y = bbox(b.outer); return Math.max(y.maxX - y.minX, y.maxY - y.minY) - Math.max(x.maxX - x.minX, x.maxY - x.minY) || b.area - a.area; });
  else instances.sort((a, b) => b.area - a.area);
  if (order === 'perturbed') {
    // La clasificación por área es una solución local. Explorar
    // permutaciones cercanas permite probar otras piezas en huecos
    // residuales sin obligar al usuario a elegir estrategias.
    let state = seed >>> 0;
    const random = () => {
      state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
      return state / 4294967296;
    };
    // Perturbación restringida para conservar piezas mayores al inicio
    // y no degradar en exceso el rendimiento de la búsqueda.
    const window = Math.max(2, Math.min(9, Math.ceil(instances.length / 5)));
    for (let k = instances.length - 1; k > 0; k--) {
      const j = Math.max(0, k - Math.floor(random() * (window + 1)));
      [instances[k], instances[j]] = [instances[j], instances[k]];
    }
  }

  const sheets = [];
  const unplaced = [];
  let last = performance.now();
  for (let i = 0; i < instances.length; i++) {
    const inst = instances[i];
    let placed = false;

    for (const sh of sheets) {
      if (sh.fail.has(inst.name)) continue;
      if (inst.area > sh.ctx.W * sh.ctx.H - sh.used) { sh.fail.add(inst.name); continue; }
      const pl = bestPlacement(sh, inst, policy);
      if (pl) { addItem(sh, pl); placed = true; break; }
      sh.fail.add(inst.name);
    }

    if (!placed) {
      for (const def of defs) {
        if (Number.isInteger(def.available) && sheets.filter(sh=>sh.def.id===def.id).length>=def.available) continue;
        const sh = newSheet(def);
        const pl = bestPlacement(sh, inst, policy);
        if (pl) { addItem(sh, pl); sheets.push(sh); placed = true; break; }
      }
    }

    if (!placed) unplaced.push(inst.name);
    if (onProgress) onProgress(i + 1, instances.length);
    // Cede el control al navegador para que no se congele
    if (performance.now() - last > 40) {
      await new Promise((r) => setTimeout(r, 0));
      last = performance.now();
    }
  }
  return { sheets: sheets.map((s) => ({ def: s.def, items: s.items })), unplaced };
}


// Recuperación de láminas parcialmente ocupadas: intenta trasladar TODO
// el contenido de una lámina a las demás sin alterar los cortes existentes.
// Los grupos de material/calibre ya vienen separados por la interfaz.
// La salida se acepta solamente después de validar cantidades y geometría.
export function consolidateNestPlan(plan, pieces, maxSourcePieces = 24) {
  if (!plan || plan.unplaced?.length || plan.sheets?.length < 2 ||
      plan.sheets.length > 8) return plan;
  const sourceIndexes = plan.sheets.map((sh, i) => ({
    i, count: sh.items.length,
    area: sh.items.reduce((sum, item) => sum + item.area, 0),
  })).filter(x => x.count > 0 && x.count <= maxSourcePieces)
    .sort((a, b) => a.area - b.area || a.count - b.count)
    .slice(0, 3);
  for (const { i: removedIndex } of sourceIndexes) {
    const removed = plan.sheets[removedIndex];
    // Ensayar piezas mayores primero y luego geometrías más largas.
    const methods = [
      (a, b) => b.area - a.area,
      (a, b) => {
        const A = a.bb, B = b.bb;
        return Math.max(B.maxX-B.minX,B.maxY-B.minY) -
               Math.max(A.maxX-A.minX,A.maxY-A.minY);
      },
    ];
    for (const ordering of methods) {
      const targets = plan.sheets.filter((_, j) => j !== removedIndex)
        .map(sh => {
          const target = newSheet(sh.def);
          for (const item of sh.items) addItem(target, item);
          return target;
        });
      let success = true;
      const moving = [...removed.items].sort(ordering);
      for (const item of moving) {
        // Rehacer la variante desde el DXF original. La pieza de la
        // lámina origen ya tiene una rotación y coordenadas absolutas:
        // tratarla como geometría original cambiaría el ángulo rotulado.
        const source = pieces.find(p => p.name === item.name && Array.isArray(p.outer));
        if (!source) { success = false; break; }
        const inst = { name:item.name, area:source.area, outer:source.outer,
          holes:source.holes || [], cache:new Map() };
        let placed = false;
        // Priorizar las hojas más utilizadas evita fragmentar todas
        // las hojas existentes al intentar liberar la hoja sobrante.
        const ranked = [...targets].sort((a,b)=>b.used-a.used);
        for (const target of ranked) {
          if (item.area > (target.ctx.W-2*target.ctx.margin)*
              (target.ctx.H-2*target.ctx.margin)-target.used+1e-7) continue;
          const fit = bestPlacement(target,inst,'compact');
          if (fit) { addItem(target,fit); placed = true; break; }
        }
        if (!placed) { success = false; break; }
      }
      if (!success) continue;
      const candidate = {sheets:targets.map(sh=>({def:sh.def,items:sh.items})),
        unplaced:[]};
      if (validateNestResult(candidate,pieces).ok &&
          betterNest(candidate,plan)) return candidate;
    }
  }
  return plan;
}


// Se prueban varias disposiciones sin cambiar el flujo de la aplicación.
// El resultado original siempre compite: jamás se entrega un plan peor según
// cantidad sin colocar, superficie comprada y número de láminas.
export async function nestGroup({ pieces, defs, onProgress, singlePass = false }) {
  const count = pieces.reduce((total, p) => total + p.qty, 0);
  const byArea = [...defs].sort((a, b) => a.W * a.H - b.W * b.H);
  const strategies = [{ order: 'area', policy: 'bottom-left', defs: byArea }];
  if (!singlePass && count <= 250) {
    strategies.push({ order: 'envelope', policy: 'compact', defs: byArea });
  }
  if (!singlePass && count <= 120) {
    strategies.push({ order: 'longest', policy: 'left-bottom', defs: byArea });
    strategies.push({ order: 'area', policy: 'compact', defs: byArea });
  }
  if (!singlePass && count <= 40) {
    strategies.push({ order: 'small-first', policy: 'bottom-left', defs: byArea });
  }
  // Multiarranque específico de contornos: MaxRects no puede explotar
  // entrantes y recortes. Aplicar unas pocas permutaciones de piezas
  // directamente al motor poligonal mantiene acotado el tiempo.
  const contourTrials = singlePass ? 0 : count <= 20 ? 5 : count <= 50 ? 3 : count <= 90 ? 1 : 0;
  for (let seed = 1; seed <= contourTrials; seed++) {
    strategies.push({
      order: 'perturbed',
      policy: seed % 2 ? 'compact' : 'bottom-left',
      seed: seed * 104729,
      defs: byArea,
    });
  }
  // MaxRects es especialmente apropiado para chapas y piezas con
  // envolventes rectangulares: evalúa ocupación por espacios libres.
  // Se compara con el motor poligonal y nunca empeora la solución final
  // en cantidad y superficie comercial según los criterios seleccionados.
  if (!singlePass && count <= 350) {
    strategies.push({ engine: 'maxrects', order: 'area', style: 'short', defs: byArea });
    strategies.push({ engine: 'maxrects', order: 'longest', style: 'area', defs: byArea });
  }
  if (!singlePass && count <= 100) {
    strategies.push({ engine: 'maxrects', order: 'perimeter', style: 'bottom', defs: byArea });
    strategies.push({ engine: 'maxrects', order: 'global', style: 'short', defs: byArea });
    strategies.push({ engine: 'maxrects', order: 'global', style: 'area', defs: byArea });
  }
  if (!singlePass && count <= 50) {
    strategies.push({ engine: 'maxrects', order: 'global', style: 'compact', defs: byArea });
  }
  // Reordenamiento multiarranque, acotado según tamaño del lote:
  // compara calidad del material recuperable, no solo ausencia de colisiones.
  const trials = singlePass ? 0 : count <= 35 ? 24 : count <= 80 ? 12 : count <= 160 ? 5 : 0;
  for (let seed = 1; seed <= trials; seed++) {
    strategies.push({
      engine: 'maxrects', order: 'shake',
      style: ['short', 'area', 'compact', 'bottom'][seed % 4],
      seed: seed * 7919, defs: byArea,
    });
  }
  let best = null;
  for (let i = 0; i < strategies.length; i++) {
    const strategy = strategies[i];
    const args = {
      pieces,
      defs: strategy.defs,
      order: strategy.order,
      seed: strategy.seed,
      onProgress: onProgress && ((done, total) => onProgress(i * total + done, strategies.length * total)),
    };
    const candidate = strategy.engine === 'maxrects'
      ? await packRectangles({ ...args, style: strategy.style })
      : await nestPass({ ...args, policy: strategy.policy });
    // Nunca permitir que un motor con un error geométrico gane por su score.
    const checkCandidate = validateNestResult(candidate, pieces);
    if (!checkCandidate.ok) continue;
    // Cerrar huecos conservadoramente, sin reducir separaciones.
    // Si la compactación invalidase el plano, se descarta el intento.
    const original=candidate.sheets.map(sh=>sh.items.map(it=>({
      ...it,poly:it.poly.map(p=>[...p]),
      holes:(it.holes||[]).map(h=>h.map(p=>[...p])),
      bb:{...it.bb},
    })));
    compactPlan(candidate);
    if (!validateNestResult(candidate, pieces).ok) {
      candidate.sheets.forEach((sh,j)=>{sh.items=original[j];});
    }
    if (!best || betterNest(candidate, best)) best = candidate;
  }
  if (!best) throw new Error('Ninguna estrategia produjo un plano geométricamente válido.');
  if (!singlePass && count <= 100) best = consolidateNestPlan(best, pieces);
  const check = validateNestResult(best, pieces);
  if (!check.ok) throw new Error('El plan no pasó la verificación geométrica: ' + check.issues.slice(0, 3).join('; '));
  best.quality = measureNest(best);
  return best;
}

// Con gap cero se permite tocar aristas, pero NO solapar interiores.
// Comprueba cruces propios y puntos interiores sin clasificar como
// colisión los vértices situados exactamente sobre una arista.
function strictInside(point, poly) {
  for (let i = 0; i < poly.length; i++) {
    if (segDist(point, poly[i], poly[(i + 1) % poly.length]) < 1e-7) return false;
  }
  return inside(point, poly);
}
function interiorsOverlap(A, B) {
  for (let i=0;i<A.length;i++)
    for (let j=0;j<B.length;j++)
      if (segInter(A[i], A[(i+1)%A.length], B[j], B[(j+1)%B.length])) return true;
  if (A.some(p=>strictInside(p,B)) || B.some(p=>strictInside(p,A))) return true;
  if ((strictInside(centroid(A),A) && strictInside(centroid(A),B)) ||
      (strictInside(centroid(B),B) && strictInside(centroid(B),A))) return true;
  // Las piezas pueden solaparse con todas sus esquinas sobre bordes
  // (dos rectángulos desplazados horizontalmente). Examinar el centro
  // de la intersección de sus cajas evita ese falso negativo.
  const a=bbox(A), b=bbox(B);
  const left=Math.max(a.minX,b.minX), right=Math.min(a.maxX,b.maxX);
  const bottom=Math.max(a.minY,b.minY), top=Math.min(a.maxY,b.maxY);
  if (right-left>1e-7 && top-bottom>1e-7) {
    const p=[(left+right)/2,(bottom+top)/2];
    if (strictInside(p,A) && strictInside(p,B)) return true;
  }
  return false;
}

// Comprueba que el contorno y los barrenos exportables sean exactamente
// los de la definición original, rotados y trasladados. No basta con
// comprobar las cajas: un corte deformado podría no tener colisiones.
function samePlacedGeometry(item, source) {
  if (!Array.isArray(source.outer)) return true; // compatibilidad tests de cantidades
  if (!Number.isFinite(item.angle) || !Array.isArray(item.poly) ||
      !Array.isArray(item.holes)) return false;
  const expectedOuter = rotate(source.outer, item.angle);
  const b = bbox(expectedOuter);
  const actual = bbox(item.poly);
  const w = b.maxX - b.minX, h = b.maxY - b.minY;
  const tolerance = Math.max(1e-6, Math.max(w, h) * 1e-9);
  if (!Number.isFinite(actual.minX) || !Number.isFinite(actual.minY) ||
      Math.abs(item.bb.minX - actual.minX) > tolerance ||
      Math.abs(item.bb.minY - actual.minY) > tolerance ||
      Math.abs(item.bb.maxX - actual.maxX) > tolerance ||
      Math.abs(item.bb.maxY - actual.maxY) > tolerance) return false;
  const samePoints = (expected, placed) => expected.length === placed.length &&
    expected.every(([x, y], i) => Array.isArray(placed[i]) &&
      Math.abs(x - placed[i][0]) <= tolerance &&
      Math.abs(y - placed[i][1]) <= tolerance);
  const outer = expectedOuter.map(([x, y]) => [x - b.minX, y - b.minY]);
  const placedOuter = item.poly.map(([x, y]) =>
    [x - actual.minX, y - actual.minY]);
  if (!samePoints(outer, placedOuter)) return false;
  const originalHoles = source.holes || [];
  if (originalHoles.length !== item.holes.length) return false;
  for (let i = 0; i < originalHoles.length; i++) {
    const hole = rotate(originalHoles[i], item.angle).map(([x, y]) =>
      [x - b.minX, y - b.minY]);
    const placed = item.holes[i].map(([x, y]) =>
      [x - actual.minX, y - actual.minY]);
    if (!samePoints(hole, placed)) return false;
  }
  if (Number.isFinite(source.area) && Number.isFinite(item.area) &&
      Math.abs(source.area - item.area) > Math.max(1e-6, source.area * 1e-9))
    return false;
  return true;
}

// Comprobación independiente del plan antes de permitir usarlo en fabricación.
// Devuelve un reporte legible si algo incumple dimensiones o separación.
export function validateNestResult(plan, pieces) {
  const issues = [];
  const expected = new Map();
  const definitions = new Map();
  for (const p of pieces) {
    expected.set(p.name, (expected.get(p.name) || 0) + p.qty);
    if (!definitions.has(p.name)) definitions.set(p.name,[]);
    definitions.get(p.name).push(p);
  }
  const counted = new Map();
  const inventory = new Map();
  for (const name of plan.unplaced) counted.set(name, (counted.get(name) || 0) + 1);
  for (let si = 0; si < plan.sheets.length; si++) {
    const sh = plan.sheets[si];
    const d = sh.def, gap = Math.max(d.gap, 0);
    if (Number.isInteger(d.available)) {
      const key = String(d.id);
      const used = (inventory.get(key) || 0) + 1;
      inventory.set(key, used);
      if (used > d.available) issues.push('Inventario de láminas excedido: ' + key);
    }
    for (let i = 0; i < sh.items.length; i++) {
      const a = sh.items[i];
      counted.set(a.name, (counted.get(a.name) || 0) + 1);
      const sources = definitions.get(a.name);
      if (sources && !sources.some(src => samePlacedGeometry(a, src))) {
        issues.push('Geometría DXF o rotación alterada en lámina ' +
          (si + 1) + ': ' + a.name);
      }
      const b = a.bb;
      if (b.minX < d.margin - 1e-6 || b.minY < d.margin - 1e-6 ||
          b.maxX > d.W - d.margin + 1e-6 ||
          b.maxY > d.H - d.margin + 1e-6) {
        issues.push('Pieza fuera de límites en lámina ' + (si + 1) + ': ' + a.name);
      }
      for (let j = i + 1; j < sh.items.length; j++) {
        const other = sh.items[j];
        if (rectGap(a.bb, other.bb) > gap + 1e-7) continue;
        const invalid = gap > 0
          ? polyDistance(a.poly, other.poly) < gap - 1e-6
          : interiorsOverlap(a.poly, other.poly);
        if (invalid) {
          issues.push('Separación insuficiente en lámina ' + (si + 1) +
            ': ' + a.name + ' / ' + other.name);
        }
      }
    }
  }
  for (const [name, qty] of expected) {
    if ((counted.get(name) || 0) !== qty) issues.push('Cantidad incorrecta: ' + name);
  }
  for (const name of counted.keys()) {
    if (!expected.has(name)) issues.push('Pieza no solicitada: ' + name);
  }
  return { ok: issues.length === 0, issues };
}
