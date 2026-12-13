const { chromium } = require('playwright');
const fs = require('node:fs/promises');
const path = require('node:path');
const { ETIQUETAS_NIVEL } = require('./hospitales-gnp.cjs');

const esc = (v) => String(v ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

function documentoHospitalesHtml(logo, cat, qr = '') {
  const nivs = cat?.niveles || { A: [], B: [], C: [], D: [] };
  const total = (nivs.A?.length || 0) + (nivs.B?.length || 0) + (nivs.C?.length || 0) + (nivs.D?.length || 0);
  const orden = ['A', 'B', 'C', 'D'];

  const tarjetas = orden.map((k) => {
    const lista = nivs[k] || [];
    const filas = lista.length
      ? lista.map((h) => `
          <tr>
            <td><b>${esc(h.nombre)}</b>${h.centroAtencion ? ' <span class="badge-gnp">Módulo GNP en sitio</span>' : ''}</td>
            <td>${esc(h.municipio || '—')}</td>
            <td>${esc(Array.isArray(h.acceso) ? h.acceso.join(' / ') : 'Amplio')}</td>
          </tr>`).join('')
      : `<tr><td colspan="3" class="vacio">${k === 'D' ? `Sin hospitales Nivel D en ${esc(cat.estado)} (aplica en clínicas de corta estancia y consultorios en otras plazas).` : `Sin hospitales registrados en Nivel ${k} para ${esc(cat.estado)}.`}</td></tr>`;

    return `
      <div class="nivel-bloque">
        <div class="nivel-head">
          <span><b>Nivel ${k}</b> · ${esc(ETIQUETAS_NIVEL[k] || '')}</span>
          <span class="nivel-count">${lista.length} hospital${lista.length === 1 ? '' : 'es'}</span>
        </div>
        <table>
          <thead><tr><th>Hospital</th><th>Municipio</th><th>Acceso</th></tr></thead>
          <tbody>${filas}</tbody>
        </table>
      </div>`;
  }).join('');

  return `<!doctype html><html lang="es"><meta charset="utf-8">
<title>Red Hospitalaria GNP · ${esc(cat.estado)}</title>
<style>
  @page { size: A4; margin: 14mm 15mm 16mm; }
  * { box-sizing: border-box; }
  body { margin: 0; font-family: Arial, sans-serif; color: #0a3052; -webkit-print-color-adjust: exact; print-color-adjust: exact; }
  header { display: flex; justify-content: space-between; align-items: center; border-bottom: 2px solid #ef8924; padding-bottom: 10px; margin-bottom: 14px; }
  .logo { width: 120px; height: 74px; object-fit: contain; }
  .head-meta { text-align: right; font-size: 10px; color: #506276; line-height: 1.5; }
  .head-meta b { color: #0a3052; font-size: 12px; }
  .eyebrow { border-left: 3px solid #ef8924; padding-left: 8px; font-size: 10px; letter-spacing: .8px; color: #104b74; font-weight: 700; }
  h1 { margin: 6px 0 4px; font-size: 23px; color: #0a3052; }
  .sub { font-size: 11px; color: #506276; margin: 0 0 12px; }
  .kpis { display: grid; grid-template-columns: repeat(4, 1fr); gap: 8px; margin-bottom: 14px; }
  .kpi { background: #f0f5f9; border-top: 3px solid #0a3052; border-radius: 8px; padding: 8px 10px; }
  .kpi.n-a { border-top-color: #ef8924; }
  .kpi span { display: block; font-size: 9px; color: #506276; font-weight: 700; text-transform: uppercase; }
  .kpi strong { display: block; font-size: 20px; color: #0a3052; margin-top: 2px; }
  .nivel-bloque { margin-bottom: 12px; break-inside: avoid-page; }
  .nivel-head { display: flex; justify-content: space-between; align-items: center; background: #0a3052; color: #fff; padding: 7px 10px; border-radius: 7px 7px 0 0; font-size: 11px; }
  .nivel-count { background: #ef8924; color: #fff; padding: 2px 8px; border-radius: 999px; font-size: 10px; font-weight: 700; }
  table { width: 100%; border-collapse: collapse; font-size: 10px; border: 1px solid #cbd5e1; }
  th { background: #f1f5f9; color: #0a3052; text-align: left; padding: 5px 8px; font-size: 9.5px; border-bottom: 1px solid #cbd5e1; }
  td { padding: 5px 8px; border-bottom: 1px solid #e2e8f0; vertical-align: middle; }
  tbody tr:nth-child(even) td { background: #f8fafc; }
  .vacio { color: #64748b; font-style: italic; text-align: center; padding: 8px; }
  .badge-gnp { display: inline-block; margin-left: 5px; background: #fff1e3; color: #9a3412; border: 1px solid #fed7aa; border-radius: 4px; padding: 1px 5px; font-size: 8px; font-weight: 700; }
  .contacto-card { margin-top: 16px; background: #0a3052; color: #fff; border-radius: 10px; padding: 14px 18px; display: flex; justify-content: space-between; align-items: center; gap: 14px; border-left: 5px solid #ef8924; break-inside: avoid-page; }
  .contacto-card h3 { margin: 0 0 4px; font-size: 13px; color: #fff; }
  .contacto-card p { margin: 0 0 6px; font-size: 10px; color: #cbd5e1; line-height: 1.45; }
  .contacto-datos { font-size: 11px; font-weight: 700; color: #fed7aa; }
  .contacto-datos a { color: #fff; text-decoration: none; }
  .qr-wrap { background: #fff; padding: 6px; border-radius: 8px; text-align: center; flex-shrink: 0; }
  .qr-wrap img { width: 74px; height: 74px; display: block; }
  .qr-wrap span { display: block; font-size: 8px; color: #0a3052; font-weight: 700; margin-top: 2px; }
  .pie { margin-top: 12px; padding-top: 8px; border-top: 1px solid #cbd5e1; font-size: 9px; color: #64748b; display: flex; justify-content: space-between; }
</style>
<header>
  ${logo ? `<img class="logo" src="${logo}" alt="QUILLUM">` : '<div style="font-size:20px;font-weight:800;letter-spacing:2px">QUILLUM</div>'}
  <div class="head-meta"><b>DIRECTORIO HOSPITALARIO GNP</b><br>${esc(cat.plan || 'Personaliza Variable (RNGD1)')}<br>Actualizado: ${esc(cat.actualizado || '—')}</div>
</header>
<div class="eyebrow">RED MÉDICA POR NIVEL HOSPITALARIO</div>
<h1>Hospitales en ${esc(cat.estado)}</h1>
<p class="sub">Total en red: <b>${total} hospitales</b>. El acceso efectivo depende del plan contratado (Amplio o Esencial) y las condiciones vigentes de GNP.</p>
<div class="kpis">
  <div class="kpi n-a"><span>Nivel A · Alta Esp.</span><strong>${nivs.A?.length || 0}</strong></div>
  <div class="kpi"><span>Nivel B · Media-Alta</span><strong>${nivs.B?.length || 0}</strong></div>
  <div class="kpi"><span>Nivel C · Media</span><strong>${nivs.C?.length || 0}</strong></div>
  <div class="kpi"><span>Nivel D · Corta est.</span><strong>${nivs.D?.length || 0}</strong></div>
</div>
${tarjetas}
<div class="contacto-card">
  <div>
    <h3>QUILLUM Seguros y Fianzas · Contigo en todo momento</h3>
    <p>Atención 100% personalizada y cercanía humana apoyada en alta tecnología para programación de cirugías, reembolsos y acompañamiento hospitalario desde que entras hasta que sales.</p>
    <div class="contacto-datos">
      WhatsApp / Teléfono: <a href="https://wa.me/528180202414">81 80 20 24 14</a> · portal.quillum.com
    </div>
  </div>
  ${qr ? `<div class="qr-wrap"><img src="${qr}" alt="QR WhatsApp QUILLUM"><span>Escríbenos</span></div>` : ''}
</div>
<div class="pie">
  <span>QUILLUM Seguros y Fianzas · Atención 100% personalizada y digital · WhatsApp 81 80 20 24 14 · *Módulo GNP en sitio: personal de GNP dentro del hospital.</span>
  <span>Catálogo GNP (${esc(cat.estado)})</span>
</div>
</html>`;
}

async function generarPdfHospitales(cat, { logoPath, executablePath } = {}) {
  let logo = '';
  if (logoPath) {
    try {
      const buf = await fs.readFile(logoPath);
      if (buf.subarray(0, 8).equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]))) {
        logo = 'data:image/png;base64,' + buf.toString('base64');
      }
    } catch {}
  }
  const QR = require('qrcode');
  let qr = '';
  try {
    const svg = await QR.toString('https://wa.me/528180202414', { type: 'svg', margin: 2, errorCorrectionLevel: 'M' });
    qr = 'data:image/svg+xml;base64,' + Buffer.from(svg).toString('base64');
  } catch {}
  const html = documentoHospitalesHtml(logo, cat, qr);
  const browser = await chromium.launch({ headless: true, ...(executablePath ? { executablePath } : {}) });
  try {
    const page = await browser.newPage();
    await page.setContent(html, { waitUntil: 'load' });
    await page.evaluate(() => document.fonts?.ready);
    return await page.pdf({
      format: 'A4',
      printBackground: true,
      preferCSSPageSize: true,
    });
  } finally {
    await browser.close();
  }
}

module.exports = { documentoHospitalesHtml, generarPdfHospitales };
