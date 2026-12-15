import { optimizeProfile } from './profile-optimizer.js';
// Motor independiente de nesting de perfiles (corte unidimensional).
// Trabaja en mm internamente; la interfaz permite capturar en mm, m o pulgadas.
// No importa ni modifica el lector DXF ni el motor de nesting de láminas.

const $p = (id) => document.getElementById(id);
const FAMILIES = [
  'PTR rectangular',
  'PTR cuadrado',
  'Tubo redondo',
  'Ángulo',
  'Solera',
  'Redondo macizo',
  'Cuadrado macizo',
  'Canal / perfil C',
  'Otro perfil',
];

const MATERIAL_OPTIONS = [
  'Acero al carbón',
  'Acero galvanizado',
  'Acero inoxidable 304',
  'Acero inoxidable 316',
  'Aluminio',
];

const SECTION_OPTIONS = {
  'PTR cuadrado': [
    '1/2" × 1/2" · cal. 18', '3/4" × 3/4" · cal. 18',
    '1" × 1" · cal. 18', '1" × 1" · cal. 16', '1" × 1" · cal. 14',
    '1 1/4" × 1 1/4" · cal. 14', '1 1/2" × 1 1/2" · cal. 16', '1 1/2" × 1 1/2" · cal. 14',
    '2" × 2" · cal. 16', '2" × 2" · cal. 14', '2" × 2" · cal. 12', '2" × 2" · cal. 11',
    '2 1/2" × 2 1/2" · cal. 14', '2 1/2" × 2 1/2" · cal. 12',
    '3" × 3" · cal. 14', '3" × 3" · cal. 12',
    '4" × 4" · cal. 14', '4" × 4" · cal. 12', '4" × 4" · cal. 11',
  ],
  'PTR rectangular': [
    '1" × 1/2" · cal. 18', '1 1/2" × 1" · cal. 18', '1 1/2" × 1" · cal. 16',
    '2" × 1" · cal. 18', '2" × 1" · cal. 16', '2" × 1" · cal. 14',
    '2" × 1 1/2" · cal. 16', '2" × 1 1/2" · cal. 14',
    '2" × 2 1/2" · cal. 14',
    '3" × 1 1/2" · cal. 16', '3" × 1 1/2" · cal. 14', '3" × 1 1/2" · cal. 12',
    '3" × 2" · cal. 14', '3" × 2" · cal. 12',
    '4" × 2" · cal. 14', '4" × 2" · cal. 12', '4" × 2" · cal. 11',
    '4" × 3" · cal. 14', '4" × 3" · cal. 12',
    '6" × 2" · cal. 14', '6" × 2" · cal. 12',
  ],
  'Tubo redondo': [
    'Ø 1/2" · cal. 18', 'Ø 3/4" · cal. 18', 'Ø 1" · cal. 18', 'Ø 1" · cal. 16',
    'Ø 1 1/4" · cal. 18', 'Ø 1 1/2" · cal. 18', 'Ø 1 1/2" · cal. 16',
    'Ø 2" · cal. 16', 'Ø 2" · cal. 14', 'Ø 2 1/2" · cal. 14',
    'Ø 3" · cal. 14', 'Ø 4" · cal. 14',
  ],
  'Ángulo': [
    '3/4" × 3/4" × 1/8"', '1" × 1" × 1/8"',
    '1 1/4" × 1 1/4" × 1/8"', '1 1/2" × 1 1/2" × 1/8"',
    '1 1/2" × 1 1/2" × 3/16"', '2" × 2" × 1/8"',
    '2" × 2" × 3/16"', '2 1/2" × 2 1/2" × 1/4"',
    '3" × 3" × 1/4"',
  ],
  'Solera': [
    '1/8" × 1/2"', '1/8" × 3/4"', '1/8" × 1"', '1/8" × 1 1/2"', '1/8" × 2"',
    '3/16" × 1"', '3/16" × 1 1/2"', '3/16" × 2"', '3/16" × 3"',
    '1/4" × 1"', '1/4" × 1 1/2"', '1/4" × 2"', '1/4" × 3"', '1/4" × 4"',
    '3/8" × 2"', '3/8" × 3"', '3/8" × 4"', '1/2" × 2"', '1/2" × 3"', '1/2" × 4"',
  ],
  'Redondo macizo': [
    'Ø 3/8"', 'Ø 1/2"', 'Ø 5/8"', 'Ø 3/4"', 'Ø 7/8"',
    'Ø 1"', 'Ø 1 1/4"', 'Ø 1 1/2"', 'Ø 1 3/4"', 'Ø 2"', 'Ø 2 1/2"',
  ],
  'Cuadrado macizo': [
    '3/8" × 3/8"', '1/2" × 1/2"', '5/8" × 5/8"', '3/4" × 3/4"',
    '7/8" × 7/8"', '1" × 1"', '1 1/4" × 1 1/4"', '1 1/2" × 1 1/2"', '2" × 2"',
  ],
  'Canal / perfil C': [
    'Canal CPS 3"', 'Canal CPS 4"', 'Canal CPS 6"', 'Canal CPS 8"', 'Canal CPS 10"', 'Canal CPS 12"',
    'Monten C 3" × 1 1/2" · cal. 16', 'Monten C 4" × 2" · cal. 16',
    'Monten C 6" × 2" · cal. 14', 'Monten C 8" × 2 1/2" · cal. 14',
    'Monten C 10" × 3" · cal. 12', 'Monten C 12" × 3 1/2" · cal. 12',
  ],
  'Otro perfil': [],
};

let profiles = [];
let profileResult = null;
let unitMode = 'm';
let nextProfileId = 1;
let nextCutId = 1;

const factor = () => unitMode === 'm' ? 1000 : unitMode === 'in' ? 25.4 : 1;
const fromMM = (value) => Number.isFinite(value) ? value / factor() : '';
const toMM = (value) => Number(value) * factor();
const unit = () => unitMode;
const fmt = (mm, digits) => {
  if (!Number.isFinite(mm)) return '—';
  const n = fromMM(mm);
  const max = digits === undefined ? (unitMode === 'm' ? 3 : unitMode === 'in' ? 3 : 1) : digits;
  return n.toLocaleString('es-MX', { minimumFractionDigits: 0, maximumFractionDigits: max }) + ' ' + unit();
};

function el(tag, props, children) {
  const n = document.createElement(tag);
  if (props) Object.assign(n, props);
  (children || []).forEach((child) => n.append(child));
  return n;
}

function makeButton(label, className, action) {
  const b = el('button', { type: 'button', className: className || 'p-button', textContent: label });
  b.addEventListener('click', action);
  return b;
}

function makeInput(type, value, action, placeholder) {
  const n = el('input', {
    type: type,
    value: value === null || value === undefined ? '' : String(value),
    placeholder: placeholder || '',
  });
  if (type === 'number') {
    n.min = '0';
    n.step = 'any';
  }
  n.addEventListener('input', () => {
    action(type === 'number' ? (n.value === '' ? null : Number(n.value)) : n.value);
  });
  return n;
}

function makeSelect(value, options, action) {
  const n = el('select');
  options.forEach((option) => n.append(el('option', { value: option, textContent: option })));
  n.value = value;
  n.addEventListener('change', () => action(n.value));
  return n;
}

function makeCatalogControl(value, options, placeholder, customPlaceholder, action) {
  const wrap = el('div', { className: 'p-catalog-control' });
  const select = el('select', { className: 'p-catalog-select' });
  select.append(el('option', { value: '', textContent: placeholder }));
  options.forEach((option) => select.append(el('option', { value: option, textContent: option })));
  select.append(el('option', { value: '__CUSTOM__', textContent: 'Otra medida / escribir...' }));

  const isStandard = options.includes(value);
  const isCustom = !isStandard && !!value;
  const custom = makeInput('text', isCustom ? value : '', (next) => action(next.trim()), customPlaceholder);
  custom.className = 'p-catalog-custom';
  custom.hidden = !isCustom;

  select.value = isStandard ? value : isCustom ? '__CUSTOM__' : '';
  select.addEventListener('change', () => {
    if (select.value === '__CUSTOM__') {
      custom.hidden = false;
      custom.focus();
      action(custom.value.trim());
    } else {
      custom.hidden = true;
      custom.value = '';
      action(select.value);
    }
  });
  wrap.append(select, custom);
  return wrap;
}

function field(labelText, control, hint) {
  const wrap = el('label', { className: 'p-field' });
  wrap.append(el('span', { textContent: labelText }), control);
  if (hint) wrap.append(el('small', { textContent: hint }));
  return wrap;
}

function newCut() {
  return { id: nextCutId++, name: '', length: 0, qty: 1 };
}

function newProfile() {
  return {
    id: nextProfileId++,
    family: 'PTR rectangular',
    material: 'Acero al carbón',
    section: '',
    stockLength: 6000,
    stockLengths: [],
    kerf: 3,
    trimStart: 0,
    trimEnd: 0,
    minReusable: 300,
    cuts: [newCut()],
  };
}

function profileName(p) {
  return [p.family, p.section, p.material].filter(Boolean).join(' · ');
}

function renderProfiles() {
  const root = $p('profileCards');
  root.replaceChildren();

  if (!profiles.length) {
    root.append(el('div', { className: 'p-empty' }, [
      el('div', { className: 'p-empty-icon', textContent: '▤' }),
      el('strong', { textContent: 'Todavía no hay perfiles agregados' }),
      el('p', { textContent: 'Agrega un tipo de perfil comercial y después captura las longitudes y cantidades que necesitas cortar.' }),
    ]));
    return;
  }

  profiles.forEach((p, profileIndex) => {
    const card = el('section', { className: 'p-card p-profile-card' });
    const header = el('div', { className: 'p-card-heading' }, [
      el('div', {}, [
        el('span', { className: 'p-step', textContent: String(profileIndex + 1) }),
        el('h3', { textContent: profileName(p) || 'Nuevo tipo de perfil' }),
      ]),
      makeButton('Quitar perfil', 'p-button p-button-danger p-button-compact', () => {
        if (confirm('¿Quitar este perfil y todos sus cortes?')) {
          profiles = profiles.filter((item) => item.id !== p.id);
          invalidateProfiles();
          renderProfiles();
          hideResults();
        }
      }),
    ]);
    card.append(header);

    const config = el('div', { className: 'p-grid p-grid-profile' });
    const family = makeSelect(p.family, FAMILIES, (v) => {
      p.family = v;
      p.section = '';
      invalidateProfiles();
      renderProfiles();
    });
    const material = makeCatalogControl(p.material, MATERIAL_OPTIONS, 'Selecciona material...', 'Escribe el material', (v) => {
      p.material = v;
      updateProfileHeading(p, header);
      invalidateProfiles();
    });
    const section = makeCatalogControl(p.section, SECTION_OPTIONS[p.family] || [], 'Selecciona sección comercial...', 'Escribe la medida y espesor', (v) => {
      p.section = v;
      updateProfileHeading(p, header);
      invalidateProfiles();
    });
    const stock = makeInput('number', fromMM(p.stockLength), (v) => { p.stockLength = v === null ? NaN : toMM(v); invalidateProfiles(); }, '6');
    const otherStocks=makeInput('text',(p.stockLengths||[]).map(n=>String(Number(fromMM(n).toFixed(5)))).join('; '),(v)=>{
      const raw=String(v||'').split(';').map(s=>s.trim()).filter(Boolean);
      p.stockLengths=raw.map(s=>Number(s)*factor());
      invalidateProfiles();
    },'Ej. 6; 12');
    const kerf = makeInput('number', fromMM(p.kerf), (v) => { p.kerf = v === null ? NaN : toMM(v); invalidateProfiles(); }, '0.003');
    const trimStart = makeInput('number', fromMM(p.trimStart), (v) => { p.trimStart = v === null ? NaN : toMM(v); invalidateProfiles(); });
    const trimEnd = makeInput('number', fromMM(p.trimEnd), (v) => { p.trimEnd = v === null ? NaN : toMM(v); invalidateProfiles(); });
    const minReusable = makeInput('number', fromMM(p.minReusable ?? 300), (v) => { p.minReusable = v === null ? NaN : toMM(v); invalidateProfiles(); });

    config.append(
      field('Tipo de perfil', family),
      field('Material', material, 'Selecciona una opción comercial o escribe otro material.'),
      field('Sección / medida comercial', section, 'Las opciones cambian según el tipo de perfil. Puedes registrar una medida especial.'),
      field('Longitud de barra comercial (' + unit() + ')', stock, 'Longitud inicial: 6 m'),
      field('Otras longitudes disponibles (' + unit() + ')', otherStocks, 'Opcional. Separa las medidas con punto y coma (;). Se comparan opciones por material total comprado.'),
      field('Ancho de corte / kerf (' + unit() + ')', kerf, 'Valor inicial editable: 3 mm. Se descuenta una pasada por pieza; confirma el ancho real de tu sierra.'),
      field('Despunta inicial (' + unit() + ')', trimStart, 'Longitud descartada total, incluyendo el kerf de esa operación'),
      field('Despunta final (' + unit() + ')', trimEnd, 'Longitud descartada total, incluyendo el kerf de esa operación'),
      field('Retazo recuperable desde (' + unit() + ')', minReusable, 'El sobrante más corto se reporta separado; no cambia el número de barras.')
    );
    card.append(config);

    const cutsHeader = el('div', { className: 'p-subheading' }, [
      el('div', {}, [
        el('strong', { textContent: 'Lista de cortes' }),
        el('small', { textContent: 'Longitudes de pieza y cantidades requeridas' }),
      ]),
      makeButton('+ Agregar corte', 'p-button p-button-outline p-button-compact', () => {
        p.cuts.push(newCut());
        invalidateProfiles();
        renderProfiles();
        hideResults();
      }),
    ]);
    card.append(cutsHeader);

    const tableWrap = el('div', { className: 'p-table-wrap' });
    const table = el('table', { className: 'p-table' });
    table.append(el('thead', {}, [
      el('tr', {}, [
        el('th', { textContent: 'Identificación de pieza' }),
        el('th', { textContent: 'Longitud (' + unit() + ')' }),
        el('th', { textContent: 'Cantidad' }),
        el('th', { textContent: 'Longitud total' }),
        el('th', { textContent: '' }),
      ]),
    ]));
    const body = el('tbody');
    p.cuts.forEach((cut) => {
      const qty = Number(cut.qty) || 0;
      const row = el('tr');
      const totalCell = el('td', { className: 'p-total-cell' });
      const updateTotalCell = () => { totalCell.textContent = fmt((Number(cut.length) || 0) * (Number(cut.qty) || 0), 3); };
      const nameInput = makeInput('text', cut.name, (v) => { cut.name = v; invalidateProfiles(); }, 'Ej. Travesaño A');
      const lengthInput = makeInput('number', fromMM(cut.length), (v) => { cut.length = v === null ? NaN : toMM(v); updateTotalCell(); invalidateProfiles(); }, 'Ej. 2.450');
      const qtyInput = makeInput('number', cut.qty, (v) => { cut.qty = v; updateTotalCell(); invalidateProfiles(); });
      qtyInput.min = '1';
      qtyInput.step = '1';
      updateTotalCell();
      row.append(
        el('td', {}, [nameInput]),
        el('td', {}, [lengthInput]),
        el('td', {}, [qtyInput]),
        totalCell,
        el('td', {}, [makeButton('×', 'p-icon-button', () => {
          p.cuts = p.cuts.filter((item) => item.id !== cut.id);
          invalidateProfiles();
          renderProfiles();
          hideResults();
        })])
      );
      body.append(row);
    });
    table.append(body);
    tableWrap.append(table);
    card.append(tableWrap);

    const footer = el('div', { className: 'p-profile-footer' }, [
      el('span', { textContent: 'Piezas capturadas: ' + p.cuts.reduce((sum, cut) => sum + (Number(cut.qty) > 0 ? Number(cut.qty) : 0), 0) }),
      el('span', { textContent: 'Longitud neta solicitada: ' + fmt(p.cuts.reduce((sum, cut) => sum + (Number(cut.length) || 0) * (Number(cut.qty) || 0), 0), 3) }),
    ]);
    card.append(footer);
    root.append(card);
  });
}

function updateProfileHeading(profile, header) {
  const h = header.querySelector('h3');
  if (h) h.textContent = profileName(profile) || 'Nuevo tipo de perfil';
}

function hideResults() {
  $p('profileResults').hidden = true;
  $p('profileResultsContent').replaceChildren();
}

function invalidateProfiles() {
  profileResult = null;
  hideResults();
}

function validateProfiles() {
  if (!profiles.length) return 'Agrega al menos un tipo de perfil.';
  for (let i = 0; i < profiles.length; i++) {
    const p = profiles[i];
    const label = profileName(p) || ('Perfil ' + (i + 1));
    if (!p.family || !String(p.material || '').trim() || !String(p.section || '').trim()) {
      return 'Completa tipo, material y sección del ' + label + '.';
    }
    if (!(p.stockLength > 0) || !(p.kerf >= 0) || !(p.trimStart >= 0) || !(p.trimEnd >= 0) || !(p.minReusable >= 0) ||
        !Array.isArray(p.stockLengths||[]) || (p.stockLengths||[]).length>12 ||
        (p.stockLengths||[]).some(v=>!Number.isFinite(v)||v<=p.trimStart+p.trimEnd)) {
      return 'Revisa longitud comercial, kerf y despuntes de ' + label + '.';
    }
    if (p.stockLength <= p.trimStart + p.trimEnd) {
      return 'Los despuntes consumen toda la barra de ' + label + '.';
    }
    if (!p.cuts.length) return 'Agrega al menos un corte para ' + label + '.';
    for (const cut of p.cuts) {
      if (!String(cut.name || '').trim()) return 'Hay un corte sin identificación en ' + label + '.';
      if (!(cut.length > 0)) return 'Revisa la longitud de "' + cut.name + '" en ' + label + '.';
      if (!(Number.isInteger(cut.qty) && cut.qty > 0)) return 'La cantidad de "' + cut.name + '" debe ser un entero mayor que cero.';
      if (cut.length + p.kerf > Math.max(p.stockLength,...(p.stockLengths||[])) - p.trimStart - p.trimEnd + 1e-7) {
        return 'La pieza "' + cut.name + '" más el kerf no cabe en una barra comercial de ' + label + '.';
      }
    }
  }
  return null;
}

// Best Fit Decreasing: ordena cortes de mayor a menor y elige la barra abierta
// que deja el sobrante más pequeño. Es una heurística, no una prueba de óptimo global.
function renderResult() {
  const root = $p('profileResultsContent');
  root.replaceChildren();
  if (!profileResult || !profileResult.groups.length) {
    hideResults();
    return;
  }

  const projectMeta = el('div', { className: 'p-project-meta' });
  [
    ['Proyecto', profileResult.project, 'profileResultProjectValue'],
    ['Ensamble', profileResult.assembly, 'profileResultAssemblyValue'],
    ['Elaboró', profileResult.preparedBy, 'profileResultPreparedValue'],
  ].forEach(([label, value, id]) => {
    projectMeta.append(el('div', { className: 'p-project-meta-item' }, [
      el('span', { textContent: label }),
      el('strong', { id: id, textContent: value || '—' }),
    ]));
  });
  root.append(projectMeta);

  const totals = profileResult.groups.reduce((acc, group) => {
    acc.bars += group.bars.length;
    acc.pieces += group.pieces;
    acc.net += group.net;
    acc.gross += group.gross;
    acc.kerf += group.kerf;
    acc.trims += group.trims;
    acc.remnant += group.remnant;
    return acc;
  }, { bars: 0, pieces: 0, net: 0, gross: 0, kerf: 0, trims: 0, remnant: 0 });

  const kpis = el('div', { className: 'p-kpis' });
  [
    ['Barras requeridas', String(totals.bars)],
    ['Piezas a cortar', String(totals.pieces)],
    ['Longitud neta', fmt(totals.net, 3)],
    ['Aprovechamiento', (totals.gross ? (totals.net / totals.gross * 100) : 0).toFixed(1) + '%'],
  ].forEach(([label, value]) => {
    kpis.append(el('div', { className: 'p-kpi' }, [
      el('span', { textContent: label }),
      el('strong', { textContent: value }),
    ]));
  });
  root.append(kpis);

  const summary = el('div', { className: 'p-summary' });
  summary.append(
    el('div', {}, [
      el('strong', { textContent: 'Balance de material' }),
      el('p', { textContent: 'Compra: ' + fmt(totals.gross, 3) + ' · Piezas: ' + fmt(totals.net, 3) }),
      el('p', { textContent: 'Kerf: ' + fmt(totals.kerf, 3) + ' · Despuntes: ' + fmt(totals.trims, 3) + ' · Sobrante: ' + fmt(totals.remnant, 3) }),
      el('p', { textContent: 'Retazo potencialmente reutilizable: ' + fmt(profileResult.groups.reduce((v,g)=>v+g.reusableRemnant,0),3) + ' · Retazo corto: ' + fmt(profileResult.groups.reduce((v,g)=>v+g.shortRemnant,0),3) }),
    ]),
    el('small', { textContent: 'El aprovechamiento se calcula con longitud neta de piezas / longitud comercial comprada. El sobrante final se muestra por separado; no se clasifica automáticamente como chatarra.' })
  );
  root.append(summary);

  profileResult.groups.forEach((group, groupIndex) => {
    const section = el('section', { className: 'p-result-group' });
    section.append(el('div', { className: 'p-result-heading' }, [
      el('div', {}, [
        el('h3', { textContent: group.profile.family + ' · ' + group.profile.section }),
        el('p', { textContent: group.profile.material + ' · Barra comercial ' + fmt(group.profile.stockLength) + ' · Kerf ' + fmt(group.profile.kerf) }),
      ]),
      el('strong', { textContent: group.bars.length + ' barras' }),
    ]));

    group.bars.forEach((bar) => {
      const card = el('div', { className: 'p-bar-card' });
      card.append(el('div', { className: 'p-bar-heading' }, [
        el('strong', { textContent: 'Barra ' + bar.index }),
        el('span', { textContent: 'Barra: ' + fmt(bar.stockLength||group.profile.stockLength) + ' · Piezas: ' + bar.items.length + ' · Sobrante: ' + fmt(bar.remaining) }),
      ]));
      const track = el('div', { className: 'p-bar-track', title: 'Distribución proporcional de la barra' });
      const addSegment = (className, grow, title, label) => {
        const seg = el('div', { className: className, title: title });
        seg.style.flexGrow = String(Math.max(grow, 0.00001));
        seg.style.flexBasis = '0px';
        if (label) seg.append(el('span', { textContent: label }));
        track.append(seg);
      };
      if (bar.trimStart > 0) addSegment('p-segment p-trim', bar.trimStart, 'Despunta inicial: ' + fmt(bar.trimStart), '');
      bar.items.forEach((piece, index) => {
        addSegment('p-segment p-piece', piece.length, piece.name + ': ' + fmt(piece.length), piece.name);
        if (piece.kerf > 0) addSegment('p-segment p-kerf', piece.kerf, 'Kerf: ' + fmt(piece.kerf), '');
      });
      if (bar.trimEnd > 0) addSegment('p-segment p-trim', bar.trimEnd, 'Despunta final: ' + fmt(bar.trimEnd), '');
      if (bar.remaining > 0) addSegment('p-segment p-remnant', bar.remaining, 'Sobrante: ' + fmt(bar.remaining), '');
      card.append(track);

      const detail = el('div', { className: 'p-bar-detail' });
      bar.items.forEach((piece, index) => {
        detail.append(el('span', { textContent: (index + 1) + '. ' + piece.name + ' — ' + fmt(piece.length) }));
      });
      section.append(card, detail);
    });

    const groupStats = el('div', { className: 'p-group-stats' }, [
      el('span', { textContent: 'Longitud neta: ' + fmt(group.net) }),
      el('span', { textContent: 'Merma de sierra: ' + fmt(group.kerf) }),
      el('span', { textContent: 'Despuntes: ' + fmt(group.trims) }),
      el('span', { textContent: 'Sobrante: ' + fmt(group.remnant) }),
      el('span', { textContent: 'Recuperable (≥ ' + fmt(group.minimumReusable) + '): ' + fmt(group.reusableRemnant) }),
      el('span', { textContent: 'Uso de barra: ' + group.utilization.toFixed(1) + '%' }),
    ]);
    section.append(groupStats);
    root.append(section);
  });

  root.append(el('p', { className: 'p-method-note', textContent: 'Método: Best Fit Decreasing (BFD) y búsqueda adicional acotada en lotes pequeños. El programa busca reducir las barras necesarias, pero no garantiza el óptimo absoluto. Confirma el kerf y los despuntes reales de tu sierra antes de fabricar.' }));
  $p('profileResults').hidden = false;
}

function calculateProfiles() {
  const error = validateProfiles();
  if (error) {
    alert(error);
    return;
  }
  profileResult = {
    project: ($p('profileProject').value || '').trim() || 'Proyecto sin nombre',
    assembly: ($p('profileAssembly').value || '').trim(),
    preparedBy: ($p('profilePreparedBy').value || '').trim(),
    date: new Date(),
    groups: profiles.map(optimizeProfile),
  };
  renderResult();
  $p('profileResults').scrollIntoView({ behavior: 'smooth', block: 'start' });
}

function exportProfilePDF() {
  if (!profileResult) return;
  const jsPDF = window.jspdf && window.jspdf.jsPDF;
  if (!jsPDF) {
    alert('No está disponible el generador de PDF. Revisa tu conexión e inténtalo nuevamente.');
    return;
  }
  const doc = new jsPDF({ unit: 'mm', format: 'a4', orientation: 'portrait' });
  const pageW = 210;
  const left = 14;
  const right = 196;
  let y = 17;
  const colors = [
    [42, 111, 151], [44, 135, 121], [205, 133, 57],
    [91, 112, 148], [137, 102, 151], [75, 133, 82],
  ];
  const text = (value, x, yy, size, style, color) => {
    doc.setFont('helvetica', style || 'normal');
    doc.setFontSize(size || 8);
    doc.setTextColor(...(color || [25, 42, 58]));
    doc.text(String(value), x, yy);
  };
  const line = () => {
    doc.setDrawColor(218, 226, 234);
    doc.line(left, y, right, y);
    y += 5;
  };
  const ensure = (height) => {
    if (y + height > 278) {
      doc.addPage();
      y = 18;
    }
  };

  doc.setFillColor(11, 31, 51);
  doc.rect(0, 0, pageW, 30, 'F');
  text('REPORTE DE NESTING DE PERFILES', left, 13, 15, 'bold', [255, 255, 255]);
  text(profileResult.project, left, 22, 9, 'normal', [220, 232, 243]);
  text('Generado: ' + profileResult.date.toLocaleString('es-MX'), 138, 22, 7, 'normal', [220, 232, 243]);
  y = 40;

  const projectMetadata = [
    ['Ensamble', profileResult.assembly],
    ['Elaboró', profileResult.preparedBy],
  ];
  projectMetadata.forEach(([label, value]) => {
    const lines = doc.splitTextToSize(label + ': ' + (value || 'No especificado'), right - left);
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(8);
    doc.setTextColor(45, 63, 79);
    doc.text(lines, left, y);
    y += lines.length * 4;
  });
  y += 3;
  ensure(22);

  const totals = profileResult.groups.reduce((acc, group) => {
    acc.bars += group.bars.length;
    acc.pieces += group.pieces;
    acc.net += group.net;
    acc.gross += group.gross;
    acc.kerf += group.kerf;
    acc.trims += group.trims;
    acc.remnant += group.remnant;
    return acc;
  }, { bars: 0, pieces: 0, net: 0, gross: 0, kerf: 0, trims: 0, remnant: 0 });

  text('RESUMEN GENERAL', left, y, 10, 'bold', [11, 31, 51]);
  y += 7;
  text('Barras: ' + totals.bars + '    Piezas: ' + totals.pieces + '    Longitud neta: ' + fmt(totals.net) + '    Aprovechamiento: ' + (totals.gross ? (totals.net / totals.gross * 100).toFixed(1) : '0.0') + '%', left, y, 8);
  y += 6;
  text('Compra: ' + fmt(totals.gross) + '    Kerf: ' + fmt(totals.kerf) + '    Despuntes: ' + fmt(totals.trims) + '    Sobrante: ' + fmt(totals.remnant), left, y, 8);
  y += 8;
  line();

  profileResult.groups.forEach((group) => {
    ensure(22);
    text(group.profile.family + ' — ' + group.profile.section, left, y, 10, 'bold', [11, 31, 51]);
    y += 5;
    text(group.profile.material + ' | Barra ' + fmt(group.profile.stockLength) + ' | Kerf ' + fmt(group.profile.kerf) + ' | Despuntes ' + fmt(group.profile.trimStart) + ' + ' + fmt(group.profile.trimEnd), left, y, 7);
    y += 7;

    group.bars.forEach((bar) => {
      ensure(24);
      text('Barra ' + bar.index + ' — ' + bar.items.length + ' piezas — sobrante ' + fmt(bar.remaining), left, y, 8, 'bold');
      y += 3;
      const bx = left;
      const by = y;
      const bw = 182;
      const bh = 7;
      doc.setDrawColor(11, 31, 51);
      doc.setLineWidth(0.25);
      doc.rect(bx, by, bw, bh);
      const total = group.profile.stockLength;
      let x = bx;
      const drawPart = (length, color) => {
        if (length <= 0) return;
        const w = bw * length / total;
        doc.setFillColor(...color);
        doc.rect(x, by, w, bh, 'F');
        x += w;
      };
      drawPart(bar.trimStart, [160, 170, 180]);
      bar.items.forEach((piece, index) => {
        drawPart(piece.length, colors[index % colors.length]);
        drawPart(piece.kerf, [220, 92, 82]);
      });
      drawPart(bar.trimEnd, [160, 170, 180]);
      drawPart(bar.remaining, [225, 233, 239]);
      y += 12;
      const names = bar.items.map((piece, index) => (index + 1) + ') ' + piece.name + ' ' + fmt(piece.length)).join(' | ');
      const lines = doc.splitTextToSize(names, 180);
      ensure(lines.length * 4 + 3);
      doc.setFont('helvetica', 'normal');
      doc.setFontSize(7);
      doc.setTextColor(25, 42, 58);
      doc.text(lines, left + 2, y);
      y += lines.length * 4 + 3;
    });
    text('Longitud neta: ' + fmt(group.net) + ' | Kerf: ' + fmt(group.kerf) + ' | Despuntes: ' + fmt(group.trims) + ' | Sobrante: ' + fmt(group.remnant) + ' | Aprovechamiento: ' + group.utilization.toFixed(1) + '%', left, y, 7, 'bold');
    y += 7;
    line();
  });

  ensure(15);
  text('Método BFD (Best Fit Decreasing). Resultado heurístico, no garantiza el óptimo matemático global.', left, y, 7, 'normal', [91, 111, 132]);
  const fileProject = profileResult.project.replace(/[^a-z0-9-_]+/gi, '_').slice(0, 40);
  const stamp = new Date().toISOString().slice(0, 16).replace(/[:T]/g, '-');
  doc.save('nesting_perfiles_' + fileProject + '_' + stamp + '.pdf');
}

function resetProfiles() {
  if (!confirm('¿Crear un nuevo cálculo de perfiles? Se eliminarán los perfiles y resultados de esta sesión.')) return;
  profiles = [];
  invalidateProfiles();
  nextProfileId = 1;
  nextCutId = 1;
  $p('profileProject').value = '';
  $p('profileAssembly').value = '';
  $p('profilePreparedBy').value = '';
  hideResults();
  renderProfiles();
}

// Guardado explícito del módulo Perfiles: medidas internas SIEMPRE en mm.
function profileSave() {
  const documentData={
    format:'nesting-profile-project',version:1,unit:unitMode,
    meta:{project:$p('profileProject').value,assembly:$p('profileAssembly').value,
      preparedBy:$p('profilePreparedBy').value},profiles,
  };
  const blob=new Blob([JSON.stringify(documentData,null,2)],{type:'application/json'});
  const link=document.createElement('a'),url=URL.createObjectURL(blob);
  link.href=url;
  link.download=(documentData.meta.project||'Nesting_Perfiles')
    .replace(/[^a-zA-Z0-9_-]/g,'_').slice(0,70)+'.perfiles.json';
  document.body.append(link);link.click();link.remove();
  setTimeout(()=>URL.revokeObjectURL(url),1000);
  $p('profileProjectStatus').textContent='Proyecto editable guardado.';
}
function checkProfileProject(data) {
  if(!data||data.format!=='nesting-profile-project'||data.version!==1||
     !['m','mm','in'].includes(data.unit)||!Array.isArray(data.profiles)||
     data.profiles.length>200)throw new Error('Archivo de proyecto incompatible.');
  return data.profiles.map((p,i)=>{
    if(!p||!Array.isArray(p.cuts)||p.cuts.length>5000)
      throw new Error('Lista de cortes inválida.');
    const numbers=[p.stockLength,p.kerf,p.trimStart,p.trimEnd,p.minReusable??300,...(p.stockLengths||[])];
    if(numbers.some(n=>typeof n!=='number'||!Number.isFinite(n)||n<0)||
       p.stockLength<=p.trimStart+p.trimEnd)
      throw new Error('Longitudes de barra inválidas.');
    return {id:i+1,family:String(p.family||'').slice(0,120),
      material:String(p.material||'').slice(0,120),
      section:String(p.section||'').slice(0,150),
      stockLength:p.stockLength,stockLengths:(p.stockLengths||[]).slice(),kerf:p.kerf,
      trimStart:p.trimStart,trimEnd:p.trimEnd,minReusable:p.minReusable??300,
      cuts:p.cuts.map((c,j)=>{
        if(typeof c.length!=='number'||!Number.isFinite(c.length)||
           c.length<=0||!Number.isSafeInteger(c.qty)||c.qty<1||c.qty>100000)
          throw new Error('Cortes inválidos.');
        return {id:j+1,name:String(c.name||'').slice(0,150),
          length:c.length,qty:c.qty};
      })};
  });
}
$p('saveProfileProject').addEventListener('click',profileSave);
$p('loadProfileProject').addEventListener('click',()=>$p('profileProjectFile').click());
$p('profileProjectFile').addEventListener('change',async(e)=>{
  const file=e.target.files?.[0];e.target.value='';
  if(!file)return;
  if(file.size>10*1024*1024) {
    $p('profileProjectStatus').textContent='Archivo mayor a 10 MB.';return;
  }
  try{
    const data=JSON.parse(await file.text());
    const restored=checkProfileProject(data);
    if(profiles.length&&!confirm('¿Reemplazar los perfiles actuales? Puedes guardarlos primero.'))return;
    profiles=restored;
    unitMode=data.unit;
    nextProfileId=profiles.length+1;
    nextCutId=Math.max(1,...profiles.flatMap(p=>p.cuts.map(c=>c.id)))+1;
    $p('profileUnits').value=unitMode;
    $p('profileProject').value=String(data.meta?.project||'').slice(0,250);
    $p('profileAssembly').value=String(data.meta?.assembly||'').slice(0,250);
    $p('profilePreparedBy').value=String(data.meta?.preparedBy||'').slice(0,250);
    invalidateProfiles();renderProfiles();
    $p('profileProjectStatus').textContent='Proyecto restaurado. Recalcula para generar el reporte.';
  }catch(err){$p('profileProjectStatus').textContent='No se pudo abrir: '+err.message;}
});
$p('openProfiles').addEventListener('click', () => {
  $p('homeScreen').hidden = true;
  $p('sheetApp').hidden = true;
  $p('profileApp').hidden = false;
  window.scrollTo(0, 0);
});
$p('profileHome').addEventListener('click', () => {
  $p('profileApp').hidden = true;
  $p('sheetApp').hidden = true;
  $p('homeScreen').hidden = false;
  window.scrollTo(0, 0);
});
$p('addProfile').addEventListener('click', () => {
  profiles.push(newProfile());
  invalidateProfiles();
  renderProfiles();
  hideResults();
});
$p('calculateProfiles').addEventListener('click', calculateProfiles);
$p('resetProfiles').addEventListener('click', resetProfiles);
$p('profilePdf').addEventListener('click', exportProfilePDF);
$p('profileUnits').addEventListener('change', () => {
  unitMode = $p('profileUnits').value;
  renderProfiles();
  if (profileResult) renderResult();
});
$p('profileProject').addEventListener('input', () => {
  if (!profileResult) return;
  profileResult.project = $p('profileProject').value.trim() || 'Proyecto sin nombre';
  const value = $p('profileResultProjectValue');
  if (value) value.textContent = profileResult.project;
});
$p('profileAssembly').addEventListener('input', () => {
  if (!profileResult) return;
  profileResult.assembly = $p('profileAssembly').value.trim();
  const value = $p('profileResultAssemblyValue');
  if (value) value.textContent = profileResult.assembly || '—';
});
$p('profilePreparedBy').addEventListener('input', () => {
  if (!profileResult) return;
  profileResult.preparedBy = $p('profilePreparedBy').value.trim();
  const value = $p('profileResultPreparedValue');
  if (value) value.textContent = profileResult.preparedBy || '—';
});

renderProfiles();
