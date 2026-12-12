const { chromium } = require('playwright');
const fs = require('node:fs/promises');
const path = require('node:path');
const { execFileSync } = require('node:child_process');

function formatoMonedaCentavos(c) {
  return (Number(c || 0) / 100).toLocaleString('es-MX', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
}

function calcularFormasPago(monto) {
  if (!monto || !Number.isFinite(Number(monto.neta)) || !Number.isFinite(Number(monto.total))) return null;
  const neta = Number(monto.neta);
  const derecho = Number(monto.derecho || 0);
  const iva = Number(monto.iva || 0);
  const total = Number(monto.total);
  const baseIva = neta + derecho;
  const tasaIva = baseIva > 0 ? (iva / baseIva) : 0.16;

  const calc = (pagos, recargoPct) => {
    if (recargoPct === 0) {
      return { pagos, recargoPct: 0, recargo: 0, totalAnual: total, porPago: total };
    }
    const recargo = Math.round(neta * recargoPct);
    const subtotal = neta + recargo + derecho;
    const ivaMod = Math.round(subtotal * tasaIva);
    const totalAnual = subtotal + ivaMod;
    const porPago = Math.round(totalAnual / pagos);
    return { pagos, recargoPct, recargo, totalAnual, porPago };
  };

  return {
    anual: calc(1, 0),
    semestral: calc(2, 0.04),
    trimestral: calc(4, 0.063),
    mensual: calc(12, 0.08)
  };
}

function renderFormasPagoHtml(monto) {
  const fp = calcularFormasPago(monto);
  if (!fp) return '';
  return `<div class="formas-pago-nota">
    <div class="fp-titulo">FORMAS DE PAGO DISPONIBLES (MONEDA NACIONAL · MXN)</div>
    <div class="fp-grid">
      <div><span>Anual (1 pago):</span> <b>$${formatoMonedaCentavos(fp.anual.porPago)}</b></div>
      <div><span>Semestral (2 pagos):</span> <b>$${formatoMonedaCentavos(fp.semestral.porPago)}</b> <small>(Total: $${formatoMonedaCentavos(fp.semestral.totalAnual)})</small></div>
      <div><span>Trimestral (4 pagos):</span> <b>$${formatoMonedaCentavos(fp.trimestral.porPago)}</b> <small>(Total: $${formatoMonedaCentavos(fp.trimestral.totalAnual)})</small></div>
      <div><span>Mensual (12 pagos):</span> <b>$${formatoMonedaCentavos(fp.mensual.porPago)}</b> <small>(Total: $${formatoMonedaCentavos(fp.mensual.totalAnual)})</small></div>
    </div>
    <p class="fp-pie">*Estimación informativa calculada con recargo sobre prima neta (4% semestral, 6.30% trimestral, 8% mensual) más derecho de póliza e IVA.</p>
  </div>`;
}

function documento(logo, qr, datos, opciones = {}) {
  const alta=!!datos.altaBeneficioHtml;
  const diseno = ['ejecutivo', 'visual', 'detallado'].includes(datos.diseno || opciones.diseno)
    ? (datos.diseno || opciones.diseno)
    : 'detallado';
  const totalPaginas = diseno === 'detallado' ? 3 : 2;
  const header = `<header><img class="logo" src="${logo}" alt="QUILLUM Seguros y Fianzas"><div class="insurer">PROPUESTA PERSONALIZADA<br><b>Aseguradora: GNP</b><br>Seguro Médico ${datos.plan}</div></header>`;
  const footer = n => `<footer>QUILLUM · Cotización GNP ${datos.folio} · Propuesta informativa<span>${n} / ${totalPaginas}</span></footer>`;
  const icono = {
    escudo: '<svg class="ico" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z"/></svg>',
    dental: '<svg class="ico" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M7 3c-2.2 0-4 1.8-4 4.2 0 2.7 1.3 5 2 8.2.5 2.2 1.2 4.6 2.5 4.6 1.1 0 1.6-2.2 2.5-4 .5-1 1.5-1 2 0 .9 1.8 1.4 4 2.5 4 1.3 0 2-2.4 2.5-4.6.7-3.2 2-5.5 2-8.2C21 4.8 19.2 3 17 3c-1.8 0-3 1-5 1S8.8 3 7 3z"/></svg>',
    mente: '<svg class="ico" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M12 21a9 9 0 1 0-9-9c0 2.5 1 4.8 2.7 6.4L5 21l3.2-1.1c1.2.7 2.5 1.1 3.8 1.1z"/></svg>',
    ambulancia: '<svg class="ico" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M10 17h4V5H2v12h3m15-5h-4v5h4v-5zM16 7l3 5h1"/><circle cx="7.5" cy="17.5" r="2.5"/><circle cx="17.5" cy="17.5" r="2.5"/><path d="M7 9h4m-2-2v4"/></svg>',
    tech: '<svg class="ico" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><rect x="2" y="3" width="20" height="14" rx="2"/><path d="M8 21h8m-4-4v4"/></svg>'
  };
  const respaldoQuillumHtml = `<h2>El respaldo de QUILLUM · Tecnología y Acompañamiento</h2>
<div class="quillum-grid">
  <div class="q-item"><b>${icono.tech} Atención 100% digitalizada</b><p>Procesos automatizados con alta tecnología para agilizar autorizaciones, expediente digital y alertas puntuales.</p></div>
  <div class="q-item"><b>${icono.escudo} Acompañamiento en cada paso</b><p>Te acompañamos en programación de cirugías, gestión de reembolsos y seguimiento durante tu hospitalización.</p></div>
</div>
<p class="small">Contamos con convenios con <b>Grupo Muguerza, Grupo Auna, Grupo Ángeles y Hospitaria, entre otros</b>, para coordinar la atención y facilitar tus trámites.</p>`;
  const tablaNiveles = datos.tablaHospitalesHtml || datos.tablaHtml;
  return `<!doctype html><html lang="es"><meta charset="utf-8"><title>Propuesta QUILLUM ${datos.folio}</title>
<style>
@page { size:A4; margin:0; }
* { box-sizing:border-box; }
body { margin:0; color:#0a3052; font-family:Arial,sans-serif; -webkit-print-color-adjust:exact; print-color-adjust:exact; }
.page { width:210mm; height:297mm; padding:12mm 16mm 18mm; position:relative; break-after:page; overflow:hidden; }
.page:last-child { break-after:auto; }
header { height:102px; display:flex; justify-content:space-between; align-items:center; border-bottom:1px solid #dce5ed; padding-bottom:12px; }
.logo { width:130px; height:88px; object-fit:contain; }
.insurer { font-size:10px; line-height:1.7; text-align:right; color:#506276; }
.eyebrow { margin:18px 0 8px; font-size:10px; letter-spacing:1px; color:#104b74; }
h1 { font-size:28px; line-height:1.15; margin:12px 0; }
h2 { font-size:16px; margin:18px 0 9px; }
h3 { font-size:12px; margin:0 0 6px; }
p,li { font-size:12px; line-height:1.5; color:#506276; margin:7px 0; }
.small { font-size:10px; line-height:1.45; }
.row { display:flex; gap:10px; }
.card { background:#f0f5f9; border-radius:10px; padding:13px; flex:1; }
.card strong { font-size:17px; display:block; margin:7px 0; }
.card p { font-size:11px; }
.hero { background:#0a3052; border-radius:12px; padding:18px 22px; color:white; margin:14px 0 6px; display:flex; justify-content:space-between; align-items:center; border-left:7px solid #ef8924; box-shadow:0 4px 12px rgba(10,48,82,.16); }
.hero small { color:#fed7aa; font-weight:700; letter-spacing:.8px; font-size:10px; }
.hero strong { display:block; font-size:38px; line-height:1.05; margin-top:5px; color:#ffffff; letter-spacing:-.5px; }
.hero p { color:#e2e8f0; font-size:11px; text-align:right; line-height:1.45; }
.strip { border-left:4px solid #ef8924; background:#f8fafc; padding:12px 15px; margin-top:15px; }
.strip p { font-size:11px; }
table { width:100%; border-collapse:collapse; margin:9px 0; font-size:11px; }
td,th { text-align:left; padding:7px 8px; }
th { background:#0a3052; color:white; font-size:11px; }
tr:nth-child(even) { background:#f0f5f9; }
.amount { text-align:right; white-space:nowrap; }
.example { border-radius:10px; background:#f0f5f9; padding:10px; margin-top:10px; }
.example table { margin:6px 0; font-size:11px; }
.example td { padding:6px; }
.example b { font-size:12px; }
.contact { display:flex; gap:18px; align-items:center; padding:16px; background:#0a3052; color:white; border-radius:12px; margin-top:20px; }
.contact img { width:98px; height:98px; background:white; }
.contact p { color:white; }
.contact a { color:white; text-decoration:none; font-weight:bold; font-size:20px; }
footer { position:absolute; left:16mm; right:16mm; bottom:11mm; border-top:1px solid #dce5ed; padding-top:9px; font-size:9px; color:#506276; }
footer span { float:right; }
.eyebrow { border-left:3px solid #ef8924; padding-left:9px; }
.desglose-suave { color:#7a8b9c; font-size:9.5px; margin:4px 0 8px; }
.formas-pago-nota { background:#f8fafc; border:1px solid #cbd5e1; border-left:3px solid #104b74; border-radius:8px; padding:8px 11px; margin:6px 0 10px; }
.fp-titulo { font-size:9px; font-weight:700; color:#104b74; letter-spacing:.5px; margin-bottom:5px; }
.fp-grid { display:grid; grid-template-columns:1fr 1fr; gap:4px 12px; font-size:10px; color:#0a3052; }
.fp-grid small { color:#64748b; font-size:8.5px; }
.fp-pie { font-size:8px; color:#64748b; margin:5px 0 0; line-height:1.3; }
.difference { color:#8b4009; background:#fff1e3; padding:8px; border-left:3px solid #ef8924; font-size:11px; }
.comparison tr:last-child { background:#fff1e3; }
.example { padding:12px; margin-top:12px; }
.example td { padding:5px; }
.keybenefits { display:flex; gap:10px; margin:7px 0; }
.keybenefit { flex:1; border-left:3px solid #ef8924; background:#fff1e3; border-radius:6px; padding:7px 9px; }
.keybenefit p { font-size:9.5px; line-height:1.3; margin:3px 0 0; }
.keybenefit h3 { font-size:10.5px; margin:0; }
.asistencias .card { border-top:3px solid #ef8924; }
.asistencias h3 { color:#104b74; font-size:13px; display:flex; align-items:center; gap:6px; }
.ico { width:15px; height:15px; color:#ef8924; flex-shrink:0; vertical-align:middle; }
.small-muted { font-size:9px; color:#64748b; font-weight:normal; }
.hosp-col { font-size:9.5px; line-height:1.35; color:#334155; }
.quillum-grid { display:flex; gap:10px; margin:8px 0; }
.q-item { flex:1; background:#f0f5f9; border-left:3px solid #ef8924; border-radius:8px; padding:9px 11px; }
.q-item b { font-size:11px; color:#0a3052; display:flex; align-items:center; gap:5px; }
.q-item p { font-size:10px; margin:4px 0 0; line-height:1.35; }
.visual-niveles { display:grid; grid-template-columns:1fr 1fr; gap:8px; margin:8px 0; }
.vn-card { background:#f8fafc; border:1px solid #cbd5e1; border-top:3px solid #0a3052; border-radius:8px; padding:8px 10px; }
.vn-card h4 { margin:0 0 4px; font-size:11px; color:#0a3052; }
.vn-card .vn-nums { font-size:10px; font-weight:700; color:#104b74; margin-bottom:4px; }
.vn-card p { font-size:9px; margin:0; line-height:1.35; }
${require('./alta-tecnologia.cjs').estilo}
${require('node:fs').readFileSync(path.join(__dirname,'participacion.css'),'utf8')}
.alta-portada .eyebrow { margin:10px 0 4px; }
.alta-portada h1 { font-size:24px; margin:6px 0; }
.alta-portada h2:not(.alta-beneficio h2) { font-size:14px; margin:9px 0 5px; }
.alta-portada .card { padding:9px 11px; }
.alta-portada .hero { padding:10px 16px; margin:7px 0 3px; }
.alta-portada .hero strong { font-size:28px; }
.alta-portada .formas-pago-nota { padding:5px 9px; margin:4px 0 6px; }
.alta-portada .asistencias .card { padding:8px; }
.alta-portada .alta-beneficio { margin:8px 0; }
</style>
${diseno === 'ejecutivo' ? `
<section class="page${alta?' alta-portada':''}">${header}
<div class="eyebrow">01 / PROPUESTA EJECUTIVA · COSTO Y BENEFICIOS</div>
<h1>Tu protección médica,<br>clara desde el primer vistazo.</h1>
<p>Preparada para <b>${datos.nombre}</b>.<br>${datos.perfilHtml}</p>
${datos.altaBeneficioHtml || ""}
<div class="hero"><div><small>INVERSIÓN ANUAL TOTAL · COSTO DE TU PÓLIZA (MXN)</small><strong>$${datos.total}</strong></div><p>Pago anual.<br>Incluye derecho de póliza e IVA.</p></div>
<p class="small desglose-suave">Desglose: Prima neta $${datos.neta} · Derecho de póliza $${datos.derecho} · IVA $${datos.iva} · Recargo $${datos.recargo} · Descuento por Solidez Familiar${datos.descuentoIncluidoEnNeta ? ' (ya aplicado)' : ''}: $${datos.descuento}.</p>
${datos.formasPagoHtml || ''}
<div class="row">
<div class="card"><h3>Suma asegurada básica</h3><strong>$${datos.suma}</strong><p>Por año póliza, por asegurado.</p></div>
<div class="card"><h3>Tu configuración</h3><strong>Acceso ${datos.acceso}</strong><p>Tabulador médico ${datos.tabulador}. Participación variable por nivel.</p></div>
</div>
${datos.beneficiosHtml || ""}
<h2>Asistencias y servicios incluidos</h2>
<div class="row asistencias">
<div class="card"><h3>${icono.dental} Asistencia dental</h3><p>${datos.dentalHtml}</p></div>
<div class="card"><h3>${icono.mente} Apoyo psicológico</h3><p>${datos.psicologicaHtml}</p></div>
<div class="card"><h3>${icono.ambulancia} Médica Móvil y Ambulancia</h3><p>${datos.movilHtml}</p></div>
</div>
<p class="small">Cotizada: ${datos.fecha} · Válida hasta: ${datos.vence} · Asesor registrado en GNP: ${datos.agente}.</p>
${footer(1)}</section>

<section class="page">${header}
<div class="eyebrow">02 / HOSPITALES EN ${String(datos.catalogoHospitales?.estado || 'NUEVO LEÓN').toUpperCase()} Y RESPALDO QUILLUM</div>
<h1>¿Qué hospitales puedes usar y cómo participas?</h1>
<table><tr><th>Nivel</th><th>Deducible</th><th>Coaseguro</th><th>Tope</th><th>Hospitales representativos (${datos.catalogoHospitales?.estado || 'NL'})</th></tr>
${tablaNiveles}</table>
<p class="small"><b>Nota:</b> Catálogo de <b>${datos.catalogoHospitales?.estado || 'Nuevo León'}</b>. El tabulador médico (${datos.tabulador}) define los honorarios médicos reconocidos.</p>
<div class="card" style="margin:8px 0"><h3>Adicionales en tu cotización</h3><p>${datos.adicionalesHtml}</p>${datos.altaHtml ? `<p class="small">${datos.altaHtml}</p>` : ''}</div>
${respaldoQuillumHtml}
<div class="contact" style="margin-top:10px;padding:12px 16px">
<img src="${qr}" alt="QR de WhatsApp" style="width:76px;height:76px">
<div><h3>Revisemos juntos tu propuesta</h3>
<p>Escanea el QR o escríbenos por WhatsApp.</p>
<a href="https://wa.me/528180202414">81 80 20 24 14</a></div>
</div>
<p class="small">Resumen informativo GNP ${datos.folio}. No es una póliza; sujeto a condiciones contractuales y autorización de GNP.</p>
${footer(2)}</section></html>
` : diseno === 'visual' ? `
<section class="page${alta?' alta-portada':''}">${header}
<div class="eyebrow">01 / PROPUESTA VISUAL · TU INVERSIÓN</div>
<h1>Protección médica moderna,<br>con el respaldo de QUILLUM.</h1>
<p>Preparada para <b>${datos.nombre}</b> · ${datos.perfilHtml}</p>
${datos.altaBeneficioHtml || ""}
<div class="hero"><div><small>INVERSIÓN ANUAL TOTAL · COSTO DE TU PÓLIZA (MXN)</small><strong>$${datos.total}</strong></div><p>Pago anual.<br>Incluye derecho de póliza e IVA.</p></div>
${datos.formasPagoHtml || ''}
<div class="row">
<div class="card"><h3>${icono.escudo} Suma asegurada</h3><strong>$${datos.suma}</strong><p>Por año póliza, por asegurado.</p></div>
<div class="card"><h3>${icono.tech} Configuración</h3><strong>Acceso ${datos.acceso}</strong><p>Tabulador ${datos.tabulador} · Solidez${datos.descuentoIncluidoEnNeta ? ' aplicada' : ''}: $${datos.descuento}</p></div>
</div>
${datos.beneficiosHtml || ""}
<div class="row asistencias">
<div class="card"><h3>${icono.dental} Dental</h3><p>${datos.dentalHtml}</p></div>
<div class="card"><h3>${icono.mente} Psicólogo</h3><p>${datos.psicologicaHtml}</p></div>
<div class="card"><h3>${icono.ambulancia} Médica Móvil</h3><p>${datos.movilHtml}</p></div>
</div>
<p class="small">Cotizada: ${datos.fecha} · Válida hasta: ${datos.vence} · Asesor GNP: ${datos.agente}.</p>
${footer(1)}</section>

<section class="page">${header}
<div class="eyebrow">02 / RED HOSPITALARIA (${String(datos.catalogoHospitales?.estado || 'NUEVO LEÓN').toUpperCase()}) Y SERVICIO DIGITAL</div>
<h1>Hospitales por nivel y tu participación</h1>
<div class="visual-niveles">
${(datos.niveles || []).map(n => {
  const { CATALOGO_NL_BASE, ETIQUETAS_NIVEL, resumenHospitalesNivel } = require('./hospitales-gnp.cjs');
  const fmt = c => '$' + (Number(c||0)/100).toLocaleString('es-MX', { minimumFractionDigits: 0, maximumFractionDigits: 0 });
  const permitidos = Array.isArray(datos.nivelesHospitales) ? datos.nivelesHospitales : ['A','B','C','D'];
  const hospTxt = permitidos.includes(n.nivel) ? resumenHospitalesNivel(n.nivel, datos.acceso, 4, datos.catalogoHospitales || CATALOGO_NL_BASE) : 'Nivel oculto en esta vista.';
  return `<div class="vn-card"><h4>Nivel ${n.nivel} · ${ETIQUETAS_NIVEL[n.nivel] || ''}</h4><div class="vn-nums">Ded. ${fmt(n.deducible)} · Coas. ${n.porcentaje}% · Tope ${fmt(n.tope)}</div><p>${hospTxt}</p></div>`;
}).join('')}
</div>
<div class="card" style="margin:6px 0"><h3>Adicionales incluidos</h3><p>${datos.adicionalesHtml}</p></div>
${respaldoQuillumHtml}
<div class="contact" style="margin-top:10px;padding:12px 16px">
<img src="${qr}" alt="QR de WhatsApp" style="width:74px;height:74px">
<div><h3>¿Listo para avanzar?</h3>
<p>Atención 100% digital por WhatsApp.</p>
<a href="https://wa.me/528180202414">81 80 20 24 14</a></div>
</div>
<p class="small">Resumen informativo GNP ${datos.folio}. Sujeto a condiciones de póliza y suscripción.</p>
${footer(2)}</section></html>
` : `
<section class="page${alta?' alta-portada':''}">${header}
<div class="eyebrow">01 / PROTECCIÓN Y ACOMPAÑAMIENTO</div>
<h1>Tu protección médica,<br>con el respaldo de QUILLUM.</h1>
<p>Preparada para <b>${datos.nombre}</b>.<br>${datos.perfilHtml}</p>
${datos.beneficiosHtml || ""}
${datos.altaBeneficioHtml || ""}
<div class="row">
<div class="card"><h3>Suma asegurada básica</h3><strong>$${datos.suma}</strong><p>Por año póliza, por asegurado.</p></div>
<div class="card"><h3>Tu configuración</h3><strong>Acceso ${datos.acceso}</strong><p>Tabulador médico ${datos.tabulador}. Participación variable según nivel hospitalario.</p></div>
</div>
<div class="hero"><div><small>INVERSIÓN ANUAL TOTAL · COSTO DE TU PÓLIZA (MXN)</small><strong>$${datos.total}</strong></div><p>Pago anual.<br>Incluye derecho de póliza e IVA.</p></div>
<p class="small desglose-suave">Desglose: Prima neta $${datos.neta} · Derecho de póliza $${datos.derecho} · IVA $${datos.iva} · Recargo $${datos.recargo} · Descuento por Solidez Familiar${datos.descuentoIncluidoEnNeta ? ' (ya aplicado)' : ''}: $${datos.descuento}.</p>
${datos.formasPagoHtml || ''}
<h2>También te acompaña en el día a día</h2>
<div class="row asistencias">
<div class="card"><h3>${icono.dental} Asistencia dental</h3><p>${datos.dentalHtml}</p></div>
<div class="card"><h3>${icono.mente} Apoyo psicológico</h3><p>${datos.psicologicaHtml}</p></div>
<div class="card"><h3>${icono.ambulancia} Médica Móvil</h3><p>${datos.movilHtml}</p></div>
</div>
<p class="small">Aplican condiciones, disponibilidad y alcance de cada servicio.</p>
${alta?'':'<div class="strip"><h3>El respaldo de QUILLUM, cuando más lo necesitas</h3><p>Atención 100% digitalizada y automatizada con alta tecnología en cirugía, reembolsos y hospitalización.</p></div>'}
<p class="small">Cotizada: ${datos.fecha} · Válida hasta: ${datos.vence}.<br>Asesor registrado en GNP: ${datos.agente}.</p>
${footer(1)}</section>

<section class="page">${header}
<div class="eyebrow">02 / CUÁNTO PARTICIPARÍAS AL USAR TU SEGURO</div>
<h1>Deducible y coaseguro,<br>explicados con claridad.</h1>
<p><b>Deducible:</b> cantidad inicial a tu cargo en los gastos cubiertos (máximo 2 deducibles por año póliza).</p>
<p><b>Coaseguro:</b> porcentaje de los gastos cubiertos después de descontar el deducible. Tiene un tope según el nivel hospitalario.</p>
<table><tr><th>Nivel hospitalario</th><th>Deducible</th><th>Coaseguro</th><th>Tope</th></tr>
${datos.tablaHtml}</table>
<p class="small"><b>Hospitales en NL:</b> Nivel A (Alta Esp.): Muguerza Alta Esp., Zambrano Hellion, Ángeles Mty · Nivel B: Doctors, Muguerza Sur/Conchita/Cumbres/San Nicolás, OCA, Swiss, Hospitaria · Nivel C: Ginequito, Vidriera, San Jorge. (En NL no hay Nivel D).</p>
${datos.comparacionHtml}
${datos.topeHtml}
<p class="small">Estos ejemplos son para una enfermedad cubierta y suponen que aún no has pagado el deducible. Solo consideran gastos reconocidos por GNP. En accidentes cubiertos con Cero Deducible no pagas ese deducible.</p>
${footer(2)}</section>

<section class="page">${header}
<div class="eyebrow">03 / TU PLAN Y EL SERVICIO DE TU DESPACHO</div>
<h1>Respaldo para tu salud.<br>Acompañamiento para ti.</h1>
<h2>Coberturas descritas en tu cotización</h2>
<p>La cobertura básica contempla diagnóstico, honorarios médicos, hospitalización, cirugía, medicamentos y rehabilitación, conforme a condiciones y límites.</p>
<div class="card">
<h3>Adicionales expresamente descritos por GNP</h3>
<p>${datos.adicionalesHtml}</p>
</div>
<p class="small">${datos.altaHtml}</p>
${respaldoQuillumHtml}
<p class="small">El acceso y la cobertura están sujetos al plan contratado, al hospital y a la autorización de GNP. Los convenios del despacho no amplían la cobertura de la póliza.</p>
<div class="contact" style="margin-top:8px;padding:12px 14px">
<img src="${qr}" alt="QR de WhatsApp" style="width:78px;height:78px">
<div><h3>Revisemos juntos tu propuesta</h3>
<p>Escanea el QR o pulsa el número.</p>
<a href="https://wa.me/528180202414">81 80 20 24 14</a></div>
</div>
<p class="small">Resumen de la cotización GNP ${datos.folio}. Es informativo y no es una póliza. Conserva el PDF original de GNP junto con este resumen.</p>
${footer(3)}</section></html>`}`;
}

async function generarPropuesta(datos, opciones = {}) {
  if (!datos || datos.schemaVersion !== 1 || !datos.folio || (!datos.tablaHtml && !(opciones.documento && Array.isArray(datos.opciones) && datos.opciones.every(d=>d.schemaVersion===1)))) {
    throw new Error('Faltan datos verificados. Usa el cotizador o integracion.cjs con el PDF de GNP y su solicitud.');
  }
  const baseDir = opciones.baseDir || __dirname;
  const logoPath = opciones.logoPath || path.join(baseDir, 'logo-quillum.png');
  const buffer = await fs.readFile(logoPath);
  if (!buffer.subarray(0,8).equals(Buffer.from([137,80,78,71,13,10,26,10]))) {
    throw new Error('El logo no es un PNG real. Expórtalo como PNG desde Vista Previa.');
  }
  const QR = require('qrcode');
  const svg = await QR.toString('https://wa.me/528180202414', {
    type: 'svg', margin: 4, errorCorrectionLevel: 'M'
  });
  const qr = 'data:image/svg+xml;base64,' + Buffer.from(svg).toString('base64');
  const logo = 'data:image/png;base64,' + buffer.toString('base64');
  const carpeta = path.join(baseDir, 'propuestas');
  await fs.mkdir(carpeta, { recursive: true });
  const nombre = path.join(carpeta, opciones.nombreSalida || `QUILLUM-${datos.folio}-${Date.now()}`);
  const html = (opciones.documento || documento)(logo, qr, datos);
  await fs.writeFile(nombre + '.html', html);
  const browser = await chromium.launch({ headless: true, ...(opciones.executablePath ? {executablePath: opciones.executablePath} : {}) });
  try {
    const page = await browser.newPage();
    await page.setContent(html, { waitUntil: 'load' });
    await page.evaluate(async () => {
      await document.fonts.ready;
      await Promise.all([...document.images].map(async img => {
        await img.decode();
        if (!img.naturalWidth) throw new Error('No se pudo cargar el logo o el QR.');
      }));
    });
    const invade = await page.evaluate(() =>
      [...document.querySelectorAll('.page')].some(p => {
        const limite = p.querySelector('footer').getBoundingClientRect().top;
        return [...p.children]
          .filter(e => e.tagName !== 'FOOTER')
          .some(e => e.getBoundingClientRect().bottom > limite - 5);
      })
    );
    if (invade) throw new Error('El contenido invade el pie de página.');
    await page.pdf({
      path: nombre + '.pendiente.pdf',
      format: 'A4',
      printBackground: true,
      preferCSSPageSize: true
    });
  } finally {
    await browser.close();
  }
  await fs.rename(nombre + '.pendiente.pdf', nombre + '.pdf');

  if (process.platform === 'darwin' && opciones.abrir !== false) {
    try { execFileSync('open', [nombre + '.pdf']); }
    catch { console.warn('El PDF se guardó, pero no se pudo abrir automáticamente.'); }
  }
  return nombre + '.pdf';
}

module.exports = { generarPropuesta, documento, calcularFormasPago, renderFormasPagoHtml };
if (require.main === module) {
  const [pdf, solicitud] = process.argv.slice(2);
  if (!pdf || !solicitud) {
    console.log('Para una nueva cotización: node cotizar.cjs');
    console.log('Para regenerar: node propuesta.cjs "cotizacion.pdf" "solicitud.json"');
  } else {
    fs.readFile(solicitud, 'utf8').then(JSON.parse)
      .then(s => require('./integracion.cjs').generarDesdePdf(pdf, s.solicitud || s))
      .catch(e => { console.error(e.message); process.exitCode = 1; });
  }
}
