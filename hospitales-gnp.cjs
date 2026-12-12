// Catálogo oficial de hospitales de GNP (Personaliza Variable / RNGD1) para Nuevo León,
// con soporte de actualización desde soycliente.gnp.com.mx/integracion/catalogo/hospitales.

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

async function actualizarCatalogoGnp(claveEstado = '19', fetchImpl = globalThis.fetch) {
  if (typeof fetchImpl !== 'function') throw new Error('fetch no disponible');
  const niveles = { A: [], B: [], C: [], D: [] };
  const vistos = new Set();
  for (let pagina = 1; pagina <= 5; pagina++) {
    const url = `https://soycliente.gnp.com.mx/integracion/catalogo/hospitales?claveEstado=${encodeURIComponent(claveEstado)}&clavePlan=RNGD1&origen=intermediarios&pagina=${pagina}`;
    const res = await fetchImpl(url, { signal: AbortSignal.timeout(12000) });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const data = await res.json();
    const items = Array.isArray(data?.hospitales) ? data.hospitales
      : Array.isArray(data?.data) ? data.data
      : Array.isArray(data?.content) ? data.content
      : [];
    if (!items.length) break;
    for (const item of items) {
      const niv = String(item.nivel || item.nivelHospitalario || '').trim().toUpperCase();
      if (!niveles[niv]) continue;
      const nombre = String(item.nombre || item.nombreHospital || '').trim();
      if (!nombre || vistos.has(`${niv}:${nombre}`)) continue;
      vistos.add(`${niv}:${nombre}`);
      niveles[niv].push({
        nombre,
        municipio: String(item.municipio || item.ciudad || '').trim(),
        acceso: /esencial/i.test(String(item.acceso || '')) ? ['Amplio', 'Esencial'] : ['Amplio'],
        centroAtencion: Boolean(item.centroAtencion || item.centroAtencionGnp),
      });
    }
    const totalPag = Number(data?.totalPaginas || data?.totalPages || 1);
    if (pagina >= totalPag) break;
  }
  const total = niveles.A.length + niveles.B.length + niveles.C.length + niveles.D.length;
  if (!total) throw new Error('Catálogo vacío desde GNP');
  return {
    estado: claveEstado === '19' ? 'Nuevo León' : `Estado ${claveEstado}`,
    claveEstado: String(claveEstado),
    plan: 'GNP Personaliza Variable (RNGD1)',
    actualizado: new Date().toISOString().slice(0, 10),
    niveles,
  };
}

module.exports = {
  CATALOGO_NL_BASE,
  ETIQUETAS_NIVEL,
  obtenerHospitalesNivel,
  resumenHospitalesNivel,
  actualizarCatalogoGnp,
};
