const fs = require('node:fs/promises');
const path = require('node:path');

// Catálogo oficial de hospitales de GNP (Personaliza Variable / RNGD1) por estado,
// con soporte de consulta en vivo y persistencia en disco (DATA_DIR/hospitales-gnp.json).

const ESTADOS_GNP = [
  { clave: '19', nombre: 'Nuevo León' },
  { clave: '9', nombre: 'Ciudad de México' },
  { clave: '14', nombre: 'Jalisco' },
  { clave: '15', nombre: 'Estado de México' },
  { clave: '5', nombre: 'Coahuila' },
  { clave: '28', nombre: 'Tamaulipas' },
  { clave: '1', nombre: 'Aguascalientes' },
  { clave: '2', nombre: 'Baja California' },
  { clave: '3', nombre: 'Baja California Sur' },
  { clave: '4', nombre: 'Campeche' },
  { clave: '7', nombre: 'Chiapas' },
  { clave: '8', nombre: 'Chihuahua' },
  { clave: '6', nombre: 'Colima' },
  { clave: '10', nombre: 'Durango' },
  { clave: '11', nombre: 'Guanajuato' },
  { clave: '12', nombre: 'Guerrero' },
  { clave: '13', nombre: 'Hidalgo' },
  { clave: '16', nombre: 'Michoacán' },
  { clave: '17', nombre: 'Morelos' },
  { clave: '18', nombre: 'Nayarit' },
  { clave: '20', nombre: 'Oaxaca' },
  { clave: '21', nombre: 'Puebla' },
  { clave: '22', nombre: 'Querétaro' },
  { clave: '23', nombre: 'Quintana Roo' },
  { clave: '24', nombre: 'San Luis Potosí' },
  { clave: '25', nombre: 'Sinaloa' },
  { clave: '26', nombre: 'Sonora' },
  { clave: '27', nombre: 'Tabasco' },
  { clave: '29', nombre: 'Tlaxcala' },
  { clave: '30', nombre: 'Veracruz' },
  { clave: '31', nombre: 'Yucatán' },
  { clave: '32', nombre: 'Zacatecas' },
];

const CATALOGO_NL_BASE = {
  estado: 'Nuevo León',
  claveEstado: '19',
  plan: 'GNP Personaliza Variable (RNGD1)',
  actualizado: '2026-12-11',
  niveles: {
    A: [
      { nombre: 'Christus Muguerza Hospital Alta Especialidad', municipio: 'Monterrey', acceso: ['Amplio', 'Esencial'], centroAtencion: true },
      { nombre: 'Hospital Zambrano Hellion', municipio: 'San Pedro Garza García', acceso: ['Amplio'], centroAtencion: true },
      { nombre: 'Hospital Ángeles Monterrey', municipio: 'San Pedro Garza García', acceso: ['Amplio'], centroAtencion: true },
    ],
    B: [
      { nombre: 'Doctors Hospital', municipio: 'Monterrey', acceso: ['Amplio', 'Esencial'], centroAtencion: true },
      { nombre: 'Christus Muguerza Hospital Sur', municipio: 'Monterrey', acceso: ['Amplio', 'Esencial'], centroAtencion: true },
      { nombre: 'Christus Muguerza Hospital Conchita', municipio: 'Monterrey', acceso: ['Amplio', 'Esencial'], centroAtencion: false },
      { nombre: 'Hospital y Clínica OCA', municipio: 'Monterrey', acceso: ['Amplio'], centroAtencion: true },
      { nombre: 'Swiss Hospital', municipio: 'Monterrey', acceso: ['Amplio'], centroAtencion: false },
      { nombre: 'Hospitaria', municipio: 'General Escobedo', acceso: ['Amplio', 'Esencial'], centroAtencion: false },
      { nombre: 'Christus Muguerza Cumbres', municipio: 'García', acceso: ['Amplio'], centroAtencion: false },
      { nombre: 'Christus Muguerza Hospital San Nicolás', municipio: 'San Nicolás de los Garza', acceso: ['Amplio'], centroAtencion: false },
      { nombre: 'Doctors East', municipio: 'Guadalupe', acceso: ['Amplio'], centroAtencion: false },
      { nombre: 'Hospital San Felipe de Jesús', municipio: 'Monterrey', acceso: ['Amplio'], centroAtencion: false },
      { nombre: 'Centro Médico Ossis', municipio: 'San Pedro Garza García', acceso: ['Amplio'], centroAtencion: false },
      { nombre: 'Hospital Nova', municipio: 'San Nicolás de los Garza', acceso: ['Amplio'], centroAtencion: false },
      { nombre: 'Centro Médico San Mateo', municipio: 'Montemorelos', acceso: ['Amplio'], centroAtencion: false },
    ],
    C: [
      { nombre: 'Hospital de Ginecología y Obstetricia Ginequito', municipio: 'Monterrey', acceso: ['Amplio', 'Esencial'], centroAtencion: false },
      { nombre: 'Christus Muguerza Clínica Vidriera', municipio: 'Monterrey', acceso: ['Amplio', 'Esencial'], centroAtencion: false },
      { nombre: 'San Jorge Hospital', municipio: 'Monterrey', acceso: ['Amplio'], centroAtencion: false },
      { nombre: 'Centro de Urología Avanzada del Noreste', municipio: 'San Pedro Garza García', acceso: ['Amplio'], centroAtencion: false },
      { nombre: 'Oncología y Especialidades', municipio: 'Monterrey', acceso: ['Amplio'], centroAtencion: false },
      { nombre: 'Hospital La Carlota', municipio: 'Montemorelos', acceso: ['Amplio'], centroAtencion: false },
    ],
    D: [],
  },
};

const ETIQUETAS_NIVEL = {
  A: 'Alta Especialidad',
  B: 'Gama Media-Alta',
  C: 'Gama Media / Accesible',
  D: 'Corta estancia, consultorios y red básica',
};

const normTxt = (s) => String(s || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').trim();

function resolverEstado(entrada) {
  const raw = String(entrada || '').trim();
  if (!raw) return ESTADOS_GNP[0];
  const sinCero = raw.replace(/^0+/, '');
  const porClave = ESTADOS_GNP.find((e) => e.clave.replace(/^0+/, '') === sinCero);
  if (porClave) return porClave;
  const n = normTxt(raw);
  if (n === 'cdmx' || n === 'df') return ESTADOS_GNP.find((e) => e.clave === '9');
  if (n === 'nl') return ESTADOS_GNP[0];
  if (n === 'edomex') return ESTADOS_GNP.find((e) => e.clave === '15');
  return ESTADOS_GNP.find((e) => normTxt(e.nombre).includes(n)) || ESTADOS_GNP[0];
}

function normalizarAcceso(acceso) {
  const s = String(acceso || '').toLowerCase();
  if (s.includes('esencial')) return 'Esencial';
  return 'Amplio';
}

function obtenerHospitalesNivel(nivel, acceso = 'Amplio', catalogo = CATALOGO_NL_BASE) {
  const clave = String(nivel || '').trim().toUpperCase();
  const lista = catalogo?.niveles?.[clave] || [];
  const acc = normalizarAcceso(acceso);
  if (acc === 'Esencial') {
    const filtrados = lista.filter((h) => !Array.isArray(h.acceso) || h.acceso.includes('Esencial'));
    return filtrados.length ? filtrados : lista;
  }
  return lista;
}

function resumenHospitalesNivel(nivel, acceso = 'Amplio', limite = 4, catalogo = CATALOGO_NL_BASE) {
  const clave = String(nivel || '').trim().toUpperCase();
  const lista = obtenerHospitalesNivel(clave, acceso, catalogo);
  if (!lista.length) {
    return clave === 'D'
      ? 'Clínicas de corta estancia, consultorios y red básica (en NL no hay hospitales Nivel D; aplica en otras plazas).'
      : 'Consulta red vigente en GNP.';
  }
  const principales = lista.slice(0, limite).map((h) => h.nombre);
  const extra = lista.length > limite ? ` (+${lista.length - limite} más en NL)` : '';
  return `${principales.join(', ')}${extra}`;
}

async function actualizarCatalogoGnp(estadoInput = '19', fetchImpl = globalThis.fetch) {
  if (typeof fetchImpl !== 'function') throw new Error('fetch no disponible');
  const estObj = resolverEstado(estadoInput);
  const niveles = { A: [], B: [], C: [], D: [] };
  const vistos = new Set();
  const claveApi = String(estObj.clave).padStart(2, '0');
  for (let pagina = 1; pagina <= 10; pagina++) {
    const url = `https://soycliente.gnp.com.mx/integracion/catalogo/hospitales?claveEstado=${encodeURIComponent(claveApi)}&clavePlan=RNGD1&origen=intermediarios&pagina=${pagina}`;
    const res = await fetchImpl(url, { signal: AbortSignal.timeout(12000) });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const data = await res.json();
    const grupos = Array.isArray(data?.gruposHospitalarios) ? data.gruposHospitalarios : [];
    const items = grupos.length
      ? grupos.flatMap((g) => (Array.isArray(g.hospitales) ? g.hospitales : []))
      : (Array.isArray(data?.hospitales) ? data.hospitales : Array.isArray(data?.data) ? data.data : []);
    if (!items.length) break;
    for (const item of items) {
      const nivRaw = String(item.nivelHospitalarioAbreviado || item.nivelHosptilarioNuevaGama || item.nivel || item.nivelHospitalario || '').trim().toUpperCase();
      const m = /\b([ABCD])\b/.exec(nivRaw);
      const niv = m ? m[1] : (['A', 'B', 'C', 'D'].includes(nivRaw) ? nivRaw : '');
      if (!niveles[niv]) continue;
      const nombre = String(item.nombreComercial || item.nombre || item.nombreHospital || '').trim();
      if (!nombre || vistos.has(`${niv}:${nombre}`)) continue;
      vistos.add(`${niv}:${nombre}`);
      niveles[niv].push({
        nombre,
        municipio: String(item.municipio || item.ciudad || '').trim(),
        acceso: /esencial/i.test(String(item.accesoHospitalario || item.acceso || '')) ? ['Amplio', 'Esencial'] : ['Amplio'],
        centroAtencion: Boolean(item.centroDeAtencion || item.centroAtencion || item.centroAtencionGnp),
      });
    }
    const totalPag = Number(data?.pagTotales || data?.totalPaginas || data?.totalPages || 1);
    if (pagina >= totalPag) break;
  }
  const total = niveles.A.length + niveles.B.length + niveles.C.length + niveles.D.length;
  if (!total) throw new Error('Catálogo vacío desde GNP');
  return {
    estado: estObj.nombre,
    claveEstado: estObj.clave,
    plan: 'GNP Personaliza Variable (RNGD1)',
    actualizado: new Date().toISOString().slice(0, 10),
    niveles,
  };
}

const DIAS_VIGENCIA_DEFAULT = 30;
const cachePorEstado = new Map([['19', CATALOGO_NL_BASE]]);
let archivoAlmacen = null;
let almacenCargado = false;

function configurarAlmacen(baseDir) {
  if (!baseDir) return;
  archivoAlmacen = path.join(baseDir, 'hospitales-gnp.json');
  almacenCargado = false;
}

async function cargarAlmacen() {
  if (almacenCargado || !archivoAlmacen) return;
  almacenCargado = true;
  try {
    const raw = JSON.parse(await fs.readFile(archivoAlmacen, 'utf8'));
    if (raw && typeof raw === 'object') {
      for (const [clave, cat] of Object.entries(raw)) {
        if (cat && cat.niveles) cachePorEstado.set(String(clave), cat);
      }
    }
  } catch (e) {
    if (e.code !== 'ENOENT') console.warn('No se pudo leer hospitales-gnp.json:', e.message);
  }
}

async function guardarAlmacen() {
  if (!archivoAlmacen) return;
  const obj = Object.fromEntries(cachePorEstado.entries());
  const tmp = archivoAlmacen + '.tmp';
  await fs.mkdir(path.dirname(archivoAlmacen), { recursive: true });
  await fs.writeFile(tmp, JSON.stringify(obj, null, 2), { mode: 0o600 });
  await fs.rename(tmp, archivoAlmacen);
}

function estaVencido(cat, diasVigencia = DIAS_VIGENCIA_DEFAULT) {
  if (!cat?.actualizado) return true;
  const ms = Date.now() - Date.parse(cat.actualizado);
  return !Number.isFinite(ms) || ms > diasVigencia * 86400000;
}

async function obtenerCatalogoEstado(estadoInput = '19', { refresh = false, diasVigencia = DIAS_VIGENCIA_DEFAULT, fetchImpl = globalThis.fetch } = {}) {
  await cargarAlmacen();
  const estObj = resolverEstado(estadoInput);
  const existente = cachePorEstado.get(estObj.clave);
  if (!refresh && existente && !estaVencido(existente, diasVigencia)) {
    return existente;
  }
  const cat = await actualizarCatalogoGnp(estObj.clave, fetchImpl);
  cachePorEstado.set(estObj.clave, cat);
  await guardarAlmacen().catch(() => {});
  return cat;
}

async function actualizarTodosGuardados({ fetchImpl = globalThis.fetch } = {}) {
  await cargarAlmacen();
  const claves = [...cachePorEstado.keys()];
  const actualizados = [];
  for (const clave of claves) {
    try {
      const cat = await actualizarCatalogoGnp(clave, fetchImpl);
      cachePorEstado.set(clave, cat);
      actualizados.push(cat.estado);
    } catch {}
  }
  await guardarAlmacen().catch(() => {});
  return { actualizados, totalEstados: cachePorEstado.size };
}

function estadosGuardados() {
  return [...cachePorEstado.keys()];
}

module.exports = {
  ESTADOS_GNP,
  CATALOGO_NL_BASE,
  ETIQUETAS_NIVEL,
  configurarAlmacen,
  resolverEstado,
  obtenerHospitalesNivel,
  resumenHospitalesNivel,
  actualizarCatalogoGnp,
  obtenerCatalogoEstado,
  actualizarTodosGuardados,
  estadosGuardados,
};
