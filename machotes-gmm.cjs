const fs = require('node:fs/promises');
const path = require('node:path');

const MACHOTES_DEFAULT = {
  correoAsunto: 'Tu propuesta personalizada de Gastos Médicos GNP · QUILLUM ({nombre})',
  correoCuerpo: 'Hola {nombre},\n\nTe comparto tu propuesta personalizada de Seguro de Gastos Médicos Mayores GNP ({folio}), con una inversión anual de {prima}.\n\nPuedes descargar tu propuesta en PDF en el siguiente enlace:\n{url}\n\nQuedo atento para revisarla juntos por WhatsApp o llamada.\n\nSaludos,\nQUILLUM Seguros y Fianzas',
  whatsappMensaje: 'Hola {nombre} 👋 Te comparto tu propuesta personalizada de *Gastos Médicos GNP* (Inversión anual: *{prima}*).\n\n📄 Descarga tu PDF aquí:\n{url}\n\nCualquier duda estoy al pie contigo para revisarla.'
};

let archivoMachotes = null;
let cacheMachotes = { ...MACHOTES_DEFAULT };
let cargado = false;

function configurarMachotes(baseDir) {
  if (!baseDir) return;
  archivoMachotes = path.join(baseDir, 'gmm-machotes.json');
  cargado = false;
}

async function leerMachotes() {
  if (cargado || !archivoMachotes) return { ...cacheMachotes };
  cargado = true;
  try {
    const raw = JSON.parse(await fs.readFile(archivoMachotes, 'utf8'));
    if (raw && typeof raw === 'object') {
      cacheMachotes = {
        correoAsunto: String(raw.correoAsunto || MACHOTES_DEFAULT.correoAsunto).slice(0, 200),
        correoCuerpo: String(raw.correoCuerpo || MACHOTES_DEFAULT.correoCuerpo).slice(0, 3000),
        whatsappMensaje: String(raw.whatsappMensaje || MACHOTES_DEFAULT.whatsappMensaje).slice(0, 2000),
      };
    }
  } catch (e) {
    if (e.code !== 'ENOENT') console.warn('No se pudo leer gmm-machotes.json:', e.message);
  }
  return { ...cacheMachotes };
}

async function guardarMachotes(entrada) {
  await leerMachotes();
  cacheMachotes = {
    correoAsunto: String(entrada?.correoAsunto ?? cacheMachotes.correoAsunto).trim().slice(0, 200) || MACHOTES_DEFAULT.correoAsunto,
    correoCuerpo: String(entrada?.correoCuerpo ?? cacheMachotes.correoCuerpo).trim().slice(0, 3000) || MACHOTES_DEFAULT.correoCuerpo,
    whatsappMensaje: String(entrada?.whatsappMensaje ?? cacheMachotes.whatsappMensaje).trim().slice(0, 2000) || MACHOTES_DEFAULT.whatsappMensaje,
  };
  if (archivoMachotes) {
    const tmp = archivoMachotes + '.tmp';
    await fs.mkdir(path.dirname(archivoMachotes), { recursive: true });
    await fs.writeFile(tmp, JSON.stringify(cacheMachotes, null, 2), { mode: 0o600 });
    await fs.rename(tmp, archivoMachotes);
  }
  return { ...cacheMachotes };
}

function aplicarVariablesMachote(plantilla, vars = {}) {
  return String(plantilla || '')
    .replace(/\{nombre\}/gi, String(vars.nombre || 'Cliente'))
    .replace(/\{folio\}/gi, String(vars.folio || 'GNP'))
    .replace(/\{prima\}/gi, String(vars.prima || '—'))
    .replace(/\{url\}/gi, String(vars.url || ''));
}

function normalizarWhatsappMx(raw) {
  const d = String(raw || '').replace(/\D+/g, '');
  if (!d) return '';
  if (d.length === 10) return '521' + d;
  if (d.length === 12 && d.startsWith('52')) return '521' + d.slice(2);
  if (d.length === 13 && d.startsWith('521')) return d;
  return d.length >= 10 ? d : '';
}

module.exports = {
  MACHOTES_DEFAULT,
  configurarMachotes,
  leerMachotes,
  guardarMachotes,
  aplicarVariablesMachote,
  normalizarWhatsappMx,
};
