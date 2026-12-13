// Envío de avisos por correo (Resend o relay SMTP del portal) y WhatsApp (Meta o relay LiveConnect del portal).
// Se usan APIs HTTPS con fetch para no agregar dependencias ni depender de SMTP directo.

function canales(env) {
  const tienePortalRelay = Boolean(env && env.APP_SECRET);
  return {
    correo: Boolean((env?.RESEND_API_KEY && env?.AVISOS_CORREO_REMITENTE) || tienePortalRelay),
    whatsapp: Boolean((env?.WHATSAPP_TOKEN && env?.WHATSAPP_PHONE_ID && env?.WHATSAPP_PLANTILLA) || tienePortalRelay)
  };
}

async function respuestaError(res, servicio) {
  let detalle = '';
  try { detalle = JSON.stringify(await res.json()).slice(0, 300); } catch {}
  return new Error(servicio + ' respondió ' + res.status + (detalle ? ': ' + detalle : ''));
}

async function enviarCorreo(env, destinatarios, { asunto, texto, html }, hacerFetch = fetch) {
  const res = await hacerFetch('https://api.resend.com/emails', {
    method: 'POST',
    headers: { Authorization: 'Bearer ' + env.RESEND_API_KEY, 'Content-Type': 'application/json' },
    body: JSON.stringify({ from: env.AVISOS_CORREO_REMITENTE, to: destinatarios, subject: asunto, text: texto, html }),
    signal: AbortSignal.timeout(20000)
  });
  if (!res.ok) throw await respuestaError(res, 'El servicio de correo');
}

async function enviarWhatsapp(env, numero, mensaje, hacerFetch = fetch) {
  const version = env.WHATSAPP_API_VERSION || 'v21.0';
  const res = await hacerFetch('https://graph.facebook.com/' + version + '/' + encodeURIComponent(env.WHATSAPP_PHONE_ID) + '/messages', {
    method: 'POST',
    headers: { Authorization: 'Bearer ' + env.WHATSAPP_TOKEN, 'Content-Type': 'application/json' },
    body: JSON.stringify({
      messaging_product: 'whatsapp', to: numero, type: 'template',
      template: {
        name: env.WHATSAPP_PLANTILLA, language: { code: env.WHATSAPP_IDIOMA || 'es_MX' },
        components: [{ type: 'body', parameters: [{ type: 'text', text: mensaje }] }]
      }
    }),
    signal: AbortSignal.timeout(20000)
  });
  if (!res.ok) throw await respuestaError(res, 'WhatsApp');
}

async function enviarPorPortalRelay(env, { emails = [], whatsapps = [], asunto, html, waTexto }, hacerFetch = fetch) {
  const portalBase = (env.PORTAL_BASE_URL || 'https://portal.quillum.com').replace(/\/$/, '');
  const res = await hacerFetch(portalBase + '/api/solicitudes.php?action=gnp_relay_alert', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: 'Bearer ' + env.APP_SECRET,
      'X-Cotizador-Secret': env.APP_SECRET
    },
    body: JSON.stringify({
      secret: env.APP_SECRET,
      emails,
      whatsapps,
      subject: asunto,
      html,
      whatsapp_text: waTexto
    }),
    signal: AbortSignal.timeout(25000)
  });
  if (!res.ok) throw await respuestaError(res, 'Portal Quillum Relay');
  return await res.json();
}

// Envía por todos los canales configurados de la regla. Nunca lanza: devuelve el resultado por canal.
async function enviarAviso(env, regla, aviso, hacerFetch = fetch) {
  const directoCorreo = Boolean(env?.RESEND_API_KEY && env?.AVISOS_CORREO_REMITENTE);
  const directoWa = Boolean(env?.WHATSAPP_TOKEN && env?.WHATSAPP_PHONE_ID && env?.WHATSAPP_PLANTILLA);
  const tieneRelay = Boolean(env?.APP_SECRET);
  const resultado = { correo: null, whatsapp: [] };

  const usarRelayCorreo = regla.correos.length > 0 && !directoCorreo && tieneRelay;
  const usarRelayWa = regla.whatsapp.length > 0 && !directoWa && tieneRelay;

  if (usarRelayCorreo || usarRelayWa) {
    try {
      const r = await enviarPorPortalRelay(env, {
        emails: usarRelayCorreo ? regla.correos : [],
        whatsapps: usarRelayWa ? regla.whatsapp : [],
        asunto: aviso.asunto,
        html: aviso.html,
        waTexto: aviso.whatsappMultiline || aviso.whatsapp
      }, hacerFetch);
      if (usarRelayCorreo) resultado.correo = r.correo || { ok: true };
      if (usarRelayWa) {
        resultado.whatsapp = Array.isArray(r.whatsapp)
          ? r.whatsapp
          : regla.whatsapp.map((numero) => ({ numero, ok: true }));
      }
    } catch (error) {
      if (usarRelayCorreo) resultado.correo = { ok: false, error: error.message };
      if (usarRelayWa) {
        resultado.whatsapp = regla.whatsapp.map((numero) => ({ numero, ok: false, error: error.message }));
      }
    }
  }

  if (regla.correos.length && !usarRelayCorreo) {
    if (!directoCorreo) resultado.correo = { ok: false, error: 'Correo no configurado en Railway.' };
    else {
      try { await enviarCorreo(env, regla.correos, aviso, hacerFetch); resultado.correo = { ok: true }; }
      catch (error) { resultado.correo = { ok: false, error: error.message }; }
    }
  }

  if (regla.whatsapp.length && !usarRelayWa) {
    for (const numero of regla.whatsapp) {
      if (!directoWa) { resultado.whatsapp.push({ numero, ok: false, error: 'WhatsApp no configurado en Railway.' }); continue; }
      try { await enviarWhatsapp(env, numero, aviso.whatsapp, hacerFetch); resultado.whatsapp.push({ numero, ok: true }); }
      catch (error) { resultado.whatsapp.push({ numero, ok: false, error: error.message }); }
    }
  }
  try {
    const firebasePush = require('../firebase-push.cjs');
    if (firebasePush.cargarCredenciales()) {
      const texto = String(aviso.whatsapp || aviso.texto || '').trim();
      const categoria = firebasePush.detectarCategoria((aviso.asunto || '') + ' ' + texto);
      resultado.push = await firebasePush.enviarPush({
        titulo: aviso.asunto || 'Quillum · Trámite GNP',
        cuerpo: texto.slice(0, 220) || 'Actualización de trámite en GNP',
        categoria,
        data: { tipo: 'tramite', categoria },
      }, hacerFetch);
    }
  } catch (error) {
    resultado.push = { ok: false, error: error.message };
  }

  return resultado;
}

module.exports = { canales, enviarAviso, enviarCorreo, enviarWhatsapp, enviarPorPortalRelay };
