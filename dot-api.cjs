// Endpoints dedicados y esquema OpenAPI para conectar Dot (ChatGPT) con QUILLUM Cotizador.
const fs = require('node:fs/promises');
const path = require('node:path');
const crypto = require('node:crypto');

function registrarDot(app, { base, env, cola, logoPath, secretValido, secreto, resolverArchivoJob, enviarCotizacionCliente }) {
  const baseUrl = (env.COTIZADOR_PUBLIC_URL || 'https://cotizador.quillum.com').replace(/\/$/, '');

  function firmarPdf(id, tipo, formasPago = '0', ttlSegundos = 86400) {
    if (!secretValido) return null;
    const exp = Math.floor(Date.now() / 1000) + ttlSegundos;
    const msg = `${id}:${tipo}:${formasPago}:${exp}`;
    const sig = crypto.createHmac('sha256', secreto).update(msg).digest('base64url');
    const qs = new URLSearchParams({ exp: String(exp), sig, ...(formasPago === '1' ? { formasPago: '1' } : {}) });
    return `${baseUrl}/api/dot/pdf/${encodeURIComponent(id)}/${encodeURIComponent(tipo)}?${qs.toString()}`;
  }

  function verificarFirmaPdf(id, tipo, formasPago, expStr, sig) {
    if (!secretValido || !expStr || !sig) return false;
    const exp = Number(expStr);
    if (!Number.isSafeInteger(exp) || exp < Math.floor(Date.now() / 1000)) return false;
    const msg = `${id}:${tipo}:${formasPago}:${exp}`;
    const esperada = crypto.createHmac('sha256', secreto).update(msg).digest('base64url');
    const a = Buffer.from(esperada);
    const b = Buffer.from(String(sig));
    return a.length === b.length && crypto.timingSafeEqual(a, b);
  }

  function firmarHospitalesPdf(estado = '19', ttlSegundos = 7 * 86400, tipo = 'pdf') {
    if (!secretValido) return null;
    const est = String(estado || '19').trim();
    const exp = Math.floor(Date.now() / 1000) + ttlSegundos;
    const pref = tipo === 'excel' ? 'hosp-excel' : 'hosp';
    const msg = `${pref}:${est}:${exp}`;
    const sig = crypto.createHmac('sha256', secreto).update(msg).digest('base64url');
    const qs = new URLSearchParams({ estado: est, exp: String(exp), sig });
    const ruta = tipo === 'excel' ? 'excel' : 'pdf';
    return `${baseUrl}/api/dot/hospitales/${ruta}?${qs.toString()}`;
  }

  function verificarFirmaHospitalesPdf(estado, expStr, sig, tipo = 'pdf') {
    if (!secretValido || !expStr || !sig) return false;
    const exp = Number(expStr);
    if (!Number.isSafeInteger(exp) || exp < Math.floor(Date.now() / 1000)) return false;
    const pref = tipo === 'excel' ? 'hosp-excel' : 'hosp';
    const msg = `${pref}:${String(estado || '19').trim()}:${exp}`;
    const esperada = crypto.createHmac('sha256', secreto).update(msg).digest('base64url');
    const a = Buffer.from(esperada);
    const b = Buffer.from(String(sig));
    return a.length === b.length && crypto.timingSafeEqual(a, b);
  }

  app.get('/api/dot/hospitales/pdf', async (req, res) => {
    const estado = String(req.query.estado || '19').trim();
    if (!verificarFirmaHospitalesPdf(estado, req.query.exp, req.query.sig)) {
      return res.status(403).json({ error: 'Enlace de descarga expirado o inválido.' });
    }
    const hosp = require('./hospitales-gnp.cjs');
    const { generarPdfHospitales } = require('./hospitales-pdf.cjs');
    try {
      const cat = await hosp.obtenerCatalogoEstado(estado, { refresh: false });
      const pdfBuf = await generarPdfHospitales(cat, { logoPath, executablePath: env.CHROMIUM_EXECUTABLE_PATH });
      const nombre = `Hospitales-GNP-${String(cat.estado || 'Estado').replace(/\s+/g, '-')}.pdf`;
      res.setHeader('Content-Type', 'application/pdf');
      res.setHeader('Content-Disposition', `attachment; filename="${nombre}"`);
      res.send(pdfBuf);
    } catch (e) {
      res.status(500).json({ error: 'No se pudo generar el PDF de hospitales: ' + e.message });
    }
  });

  app.get('/api/dot/hospitales/excel', async (req, res) => {
    const estado = String(req.query.estado || '19').trim();
    if (!verificarFirmaHospitalesPdf(estado, req.query.exp, req.query.sig, 'excel')) {
      return res.status(403).json({ error: 'Enlace de descarga expirado o inválido.' });
    }
    const hosp = require('./hospitales-gnp.cjs');
    try {
      const cat = await hosp.obtenerCatalogoEstado(estado, { refresh: false });
      const escXml = (v) => String(v ?? '')
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;');
      const fila = (celdas) => '<Row>' + celdas.map((c) => `<Cell><Data ss:Type="String">${escXml(c)}</Data></Cell>`).join('') + '</Row>';
      const filas = [fila(['Nivel', 'Hospital', 'Municipio', 'Estado', 'Acceso', 'Módulo GNP'])];
      for (const niv of ['A', 'B', 'C', 'D']) {
        for (const h of (cat.niveles?.[niv] || [])) {
          filas.push(fila([
            niv,
            h.nombre || '',
            h.municipio || '',
            cat.estado || '',
            Array.isArray(h.acceso) ? h.acceso.join(' / ') : 'Amplio',
            h.centroAtencion ? 'Sí' : 'No'
          ]));
        }
      }
      const xml = [
        '<?xml version="1.0" encoding="UTF-8"?>',
        '<?mso-application progid="Excel.Sheet"?>',
        '<Workbook xmlns="urn:schemas-microsoft-com:office:spreadsheet" xmlns:ss="urn:schemas-microsoft-com:office:spreadsheet">',
        '<Worksheet ss:Name="Hospitales"><Table>',
        ...filas,
        '</Table></Worksheet></Workbook>'
      ].join('');
      const nombre = `Hospitales-GNP-${String(cat.estado || 'Estado').replace(/\s+/g, '-')}.xls`;
      res.setHeader('Content-Type', 'application/vnd.ms-excel; charset=utf-8');
      res.setHeader('Content-Disposition', `attachment; filename="${nombre}"`);
      res.send(Buffer.from(xml, 'utf8'));
    } catch (e) {
      res.status(500).json({ error: 'No se pudo generar el Excel de hospitales: ' + e.message });
    }
  });

  // Ruta pública firmada por HMAC para descargar PDFs desde ChatGPT sin cookie de sesión
  app.get('/api/dot/pdf/:id/:tipo', async (req, res) => {
    const { id, tipo } = req.params;
    const formasPago = req.query.formasPago === '1' ? '1' : '0';
    if (!verificarFirmaPdf(id, tipo, formasPago, req.query.exp, req.query.sig)) {
      return res.status(403).json({ error: 'Enlace de descarga expirado o inválido.' });
    }
    const j = cola.jobs.get(id);
    if (!j) return res.status(404).json({ error: 'Cotización no encontrada.' });
    const resuelto = await resolverArchivoJob(
      j,
      tipo,
      formasPago === '1',
      String(req.query.diseno || ''),
      String(req.query.estadoHosp || ''),
      String(req.query.nivelesHosp || ''),
      String(req.query.msi || '')
    );
    if (!resuelto) return res.status(404).json({ error: 'Archivo PDF no disponible.' });
    res.download(resuelto.archivo, resuelto.nombreDescarga);
  });

  // Esquema OpenAPI 3.1 público para importar directo en ChatGPT / Plugin Creator
  app.get('/openapi.json', (req, res) => {
    const hostProto = req.get('x-forwarded-proto') || req.protocol || 'https';
    const hostHeader = req.get('host');
    const serverUrl = hostHeader ? `${hostProto}://${hostHeader}` : baseUrl;
    res.json({
      openapi: '3.1.0',
      info: {
        title: 'QUILLUM Cotizador y Trámites GNP API',
        version: '1.0.0',
        description: 'API para generar cotizaciones de Gastos Médicos GNP, obtener enlaces de descarga PDF y consultar trámites digitales y asistidos de GMM y Vida.'
      },
      servers: [{ url: serverUrl }],
      components: {
        securitySchemes: {
          bearerAuth: { type: 'http', scheme: 'bearer' }
        }
      },
      security: [{ bearerAuth: [] }],
      paths: {
        '/api/config': {
          get: {
            operationId: 'obtenerConfiguracionGmm',
            summary: 'Consultar deducibles, tabuladores y accesos válidos para Gastos Médicos GNP',
            responses: { '200': { description: 'Opciones válidas' } }
          }
        },
        '/api/jobs': {
          get: {
            operationId: 'listarCotizaciones',
            summary: 'Buscar o listar cotizaciones de Gastos Médicos',
            parameters: [
              { name: 'q', in: 'query', schema: { type: 'string' }, description: 'Buscar por nombre de cliente, folio o CP' },
              { name: 'estado', in: 'query', schema: { type: 'string', enum: ['pendiente', 'procesando', 'completada', 'error'] } },
              { name: 'page', in: 'query', schema: { type: 'integer', default: 1 } }
            ],
            responses: { '200': { description: 'Listado de cotizaciones' } }
          },
          post: {
            operationId: 'crearCotizacionGmm',
            summary: 'Generar una nueva cotización de Gastos Médicos GNP',
            requestBody: {
              required: true,
              content: {
                'application/json': {
                  schema: {
                    type: 'object',
                    required: ['nombre', 'edad', 'genero', 'cp', 'familiares', 'deducible', 'tabulador', 'acceso', 'alta'],
                    properties: {
                      nombre: { type: 'string' },
                      edad: { type: 'integer' },
                      genero: { type: 'string', enum: ['Masculino', 'Femenino'] },
                      cp: { type: 'string' },
                      familiares: {
                        type: 'array',
                        items: {
                          type: 'object',
                          required: ['edad', 'genero'],
                          properties: {
                            edad: { type: 'integer' },
                            genero: { type: 'string', enum: ['Masculino', 'Femenino'] }
                          }
                        }
                      },
                      deducible: { type: 'string', enum: ['21000', '32000', '45000', '56000', '68000', '87000', '111000', '128000', '175000', '233000'] },
                      tabulador: { type: 'string', enum: ['A', 'B', 'C', 'D'] },
                      acceso: { type: 'string', enum: ['Amplio', 'Esencial'] },
                      alta: { type: 'boolean' },
                      modalidad: { type: 'string', enum: ['individual', 'comparativo'], default: 'individual' }
                    }
                  }
                }
              }
            },
            responses: { '202': { description: 'Cotización en cola' } }
          }
        },
        '/api/jobs/{id}': {
          get: {
            operationId: 'consultarCotizacion',
            summary: 'Consultar estado, importes (en centavos MXN), formas de pago y enlaces PDF firmados',
            parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'string' } }],
            responses: { '200': { description: 'Detalle de cotización con downloadUrls' } }
          }
        },
        '/api/dot/jobs/{id}/enviar': {
          post: {
            operationId: 'enviarCotizacionCliente',
            summary: 'Enviar propuesta PDF de Gastos Médicos por WhatsApp y/o Correo usando el machote guardado',
            parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'string' } }],
            requestBody: {
              required: true,
              content: {
                'application/json': {
                  schema: {
                    type: 'object',
                    properties: {
                      email: { type: 'string', description: 'Correo del cliente (opcional si envías WhatsApp)' },
                      whatsapp: { type: 'string', description: 'WhatsApp 10 dígitos del cliente (opcional si envías correo)' },
                      formasPago: { type: 'boolean', default: false },
                      msi: { type: 'string', enum: ['', '3', '6', '3-6'], default: '3' }
                    }
                  }
                }
              }
            },
            responses: { '200': { description: 'Resultado del envío por correo y/o WhatsApp' } }
          }
        },
        '/api/dot/tramites': {
          get: {
            operationId: 'consultarTramitesGnp',
            summary: 'Consultar trámites de Solicitud Digital GMM, Asistidos GMM y Asistidos Vida',
            parameters: [
              { name: 'seccion', in: 'query', schema: { type: 'string', enum: ['todas', 'gmm_dinamica', 'gmm', 'vida'], default: 'todas' } },
              { name: 'estatus', in: 'query', schema: { type: 'string', default: 'todos' }, description: 'Filtrar por estatus (ej. en_proceso, activada, emitida, todos)' }
            ],
            responses: { '200': { description: 'Resumen de trámites por sección y estatus' } }
          }
        },
        '/api/dot/hospitales': {
          get: {
            operationId: 'consultarHospitalesGnp',
            summary: 'Consultar red de hospitales GNP Personaliza Variable por estado y nivel (A, B, C, D)',
            parameters: [
              { name: 'estado', in: 'query', schema: { type: 'string', default: '19' }, description: 'Clave o nombre de estado (ej. 19 o Nuevo León, 9 o CDMX, 14 o Jalisco)' },
              { name: 'refresh', in: 'query', schema: { type: 'string', enum: ['0', '1'], default: '0' }, description: '1 para consultar en vivo el catálogo oficial de GNP' }
            ],
            responses: { '200': { description: 'Catálogo de hospitales agrupado por nivel A, B, C, D' } }
          }
        },
        '/api/tramites/sincronizar': {
          post: {
            operationId: 'sincronizarTramitesGnp',
            summary: 'Iniciar una actualización en vivo de trámites desde el portal GNP',
            requestBody: {
              required: false,
              content: {
                'application/json': {
                  schema: {
                    type: 'object',
                    properties: {
                      secciones: { type: 'array', items: { type: 'string', enum: ['gmm_dinamica', 'gmm', 'vida'] } }
                    }
                  }
                }
              }
            },
            responses: { '202': { description: 'Sincronización iniciada' } }
          }
        }
      }
    });
  });

  // Endpoint autenticado para Dot: resumen compacto de trámites digitales y asistidos (GMM y Vida)
  function registrarRutasProtegidasDot() {
    app.post('/api/dot/jobs/:id/enviar', async (req, res) => {
      const j = cola.jobs.get(req.params.id);
      if (!j) return res.status(404).json({ error: 'Cotización no encontrada.' });
      if (j.estado !== 'completada') return res.status(409).json({ error: 'La cotización aún no está completada.' });
      try {
        const out = await enviarCotizacionCliente(j, req.body || {});
        return res.json(out);
      } catch (e) {
        return res.status(400).json({ error: e.message });
      }
    });
    app.post('/api/dot/hospitales/enviar', async (req, res) => {
      try {
        const body = req.body || {};
        const estado = String(body.estado || '19').trim();
        const emailRaw = String(body.email || '').trim();
        const waRaw = String(body.whatsapp || '').trim();
        const machotesGmm = require('./machotes-gmm.cjs');
        const emails = emailRaw ? emailRaw.split(/[,;]+/).map((s) => s.trim()).filter((s) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(s)) : [];
        const waNum = machotesGmm.normalizarWhatsappMx(waRaw);
        if (!emails.length && !waNum) return res.status(400).json({ error: 'Indica un correo o un WhatsApp válido (10 dígitos).' });

        const hosp = require('./hospitales-gnp.cjs');
        const cat = await hosp.obtenerCatalogoEstado(estado, { refresh: false }).catch(() => hosp.CATALOGO_NL_BASE);
        const nombreEstado = cat.estado || 'Estado seleccionado';
        const urlPdf = firmarHospitalesPdf(estado, 7 * 86400);
        if (!urlPdf) return res.status(500).json({ error: 'Falta APP_SECRET para firmar el PDF.' });

        const nombreCliente = String(body.nombre || '').trim();
        const saludo = nombreCliente ? `Hola ${nombreCliente}, ` : 'Hola, ';
        const waTexto = `${saludo}te compartimos la Red de Hospitales GNP (${nombreEstado}) de *QUILLUM Seguros y Fianzas*.\n\n📄 Descarga el directorio oficial en PDF aquí:\n${urlPdf}`;
        const asunto = `Red de Hospitales GNP · ${nombreEstado} — QUILLUM Seguros y Fianzas`;
        const escHtml = (s) => String(s || '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
        const html = `<div style="font-family:Arial,sans-serif;max-width:600px;margin:0 auto;color:#0a3052;line-height:1.55">
          <div style="background:#0a3052;color:#fff;padding:16px 20px;border-radius:10px 10px 0 0;border-bottom:4px solid #ef8924">
            <b style="font-size:16px">QUILLUM · Seguros y Fianzas</b>
          </div>
          <div style="padding:20px;border:1px solid #dce5ed;border-top:0;border-radius:0 0 10px 10px;background:#fff">
            <p>${escHtml(saludo)}te compartimos el directorio oficial de la <strong>Red de Hospitales GNP — ${escHtml(nombreEstado)}</strong> (Personaliza Variable, niveles A, B, C y D).</p>
            <p style="margin:16px 0 0"><a href="${escHtml(urlPdf)}" style="display:inline-block;background:#0a3052;color:#fff;padding:11px 18px;border-radius:7px;text-decoration:none;font-weight:bold">🏥 Descargar Directorio de Hospitales (PDF)</a></p>
          </div>
        </div>`;

        const avisos = require('./tramites/avisos.cjs');
        const c = avisos.canales(env);
        if (emails.length && !c.correo) return res.status(400).json({ error: 'Canal de correo no configurado.' });
        if (waNum && !c.whatsapp) return res.status(400).json({ error: 'Canal de WhatsApp no configurado.' });

        const directoCorreo = Boolean(env?.RESEND_API_KEY && env?.AVISOS_CORREO_REMITENTE);
        const directoWa = Boolean(env?.WHATSAPP_TOKEN && env?.WHATSAPP_PHONE_ID && env?.WHATSAPP_PLANTILLA);
        if (env?.APP_SECRET && ((emails.length && !directoCorreo) || (waNum && !directoWa))) {
          await avisos.enviarPorPortalRelay(env, {
            emails: !directoCorreo ? emails : [],
            whatsapps: !directoWa && waNum ? [waNum] : [],
            asunto,
            html,
            waTexto,
          });
        }
        if (emails.length && directoCorreo) await avisos.enviarCorreo(env, emails, { asunto, texto: waTexto, html });
        if (waNum && directoWa) await avisos.enviarWhatsapp(env, waNum, waTexto);

        return res.json({ ok: true, estado: nombreEstado, urlPdf, enviados: { emails, whatsapp: waNum } });
      } catch (e) {
        return res.status(400).json({ error: e.message });
      }
    });
    app.get('/api/dot/hospitales', async (req, res) => {
      const hosp = require('./hospitales-gnp.cjs');
      const refreshRaw = String(req.query.refresh || '0');
      const conUrls = (cat) => {
        const est = String(cat?.claveEstado || req.query.estado || '19').trim();
        return {
          ...cat,
          downloadUrls: {
            pdf: firmarHospitalesPdf(est, 7 * 86400, 'pdf'),
            excel: firmarHospitalesPdf(est, 7 * 86400, 'excel'),
          },
        };
      };
      try {
        if (refreshRaw === 'all') {
          const resumen = await hosp.actualizarTodosGuardados();
          const cat = await hosp.obtenerCatalogoEstado(String(req.query.estado || '19'), { refresh: false });
          return res.json(conUrls({ ...cat, actualizadosTodos: resumen.actualizados }));
        }
        const cat = await hosp.obtenerCatalogoEstado(String(req.query.estado || '19'), { refresh: refreshRaw === '1' });
        return res.json(conUrls(cat));
      } catch (e) {
        return res.json(conUrls({ ...hosp.CATALOGO_NL_BASE, aviso: 'Catálogo base NL: ' + e.message }));
      }
    });
    app.get('/api/dot/tramites', async (req, res) => {
      const normTxt = (v) => String(v || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-z0-9\s]/g, ' ').replace(/\s+/g, ' ').trim();
      const tokensNombre = (v) => normTxt(v).split(' ').filter((w) => w.length >= 2);
      const mismoContratante = (a, b) => {
        const na = normTxt(a);
        const nb = normTxt(b);
        if (!na || !nb) return false;
        if (na === nb) return true;
        const ta = tokensNombre(na);
        const tb = tokensNombre(nb);
        if (ta.length < 2 || tb.length < 2) return false;
        const [corto, largo] = ta.length <= tb.length ? [ta, new Set(tb)] : [tb, new Set(ta)];
        return corto.every((w) => largo.has(w));
      };
      const esEmitido = (est) => {
        const s = normTxt(est);
        return s.includes('emitid') || s.includes('terminad');
      };
      const esAbiertoGmm = (est) => {
        const s = normTxt(est);
        return s.includes('proceso') || s.includes('activad') || s.includes('tarificad') || s.includes('firmad') || s.includes('reproces');
      };

      const seccionFiltro = String(req.query.seccion || 'todas').trim();
      const estatusFiltro = String(req.query.estatus || 'todos').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').trim();
      const incluirRegistro = req.query.incluirRegistro === '1' || estatusFiltro === 'registro' || estatusFiltro.includes('registro');
      const archivoSnap = path.join(base, 'tramites-snapshot.json');
      let snap = null;
      try {
        snap = JSON.parse(await fs.readFile(archivoSnap, 'utf8'));
      } catch {
        return res.json({ consultadoEn: null, mensaje: 'Aún no hay snapshot guardado. Ejecuta POST /api/tramites/sincronizar.', secciones: {} });
      }

      const gmmEmitidos = [];
      for (const secKey of ['gmm', 'gmm_dinamica']) {
        const listaSec = Array.isArray(snap.secciones?.[secKey]?.tramites) ? snap.secciones[secKey].tramites : [];
        for (const t of listaSec) {
          if (esEmitido(t?.estatus)) {
            gmmEmitidos.push({
              contratante: t?.contratante || '',
              solicitud: String(t?.numeroSolicitud || '').trim().toUpperCase(),
              ot: String(t?.ot || '').trim().toUpperCase(),
            });
          }
        }
      }

      const nombresSec = {
        gmm: 'Asistidos Gastos Médicos',
        vida: 'Asistidos Vida'
      };
      const esNuevoNeg = (tipo) => /(nuevo[\s_]+negocio|^emision$|emision nueva)/.test(normTxt(tipo));
      const out = {};
      for (const [key, sec] of Object.entries(snap.secciones || {})) {
        if (key === 'gmm_dinamica') continue;
        if (seccionFiltro !== 'todas' && seccionFiltro !== key) continue;
        const lista = Array.isArray(sec?.tramites) ? sec.tramites : [];
        const conteo = {};
        const filtrados = [];
        for (const t of lista) {
          const est = String(t.estatus || 'SIN ESTATUS').trim();
          const estNorm = est.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');
          if (!incluirRegistro && estNorm.includes('registro')) continue;
          if (esNuevoNeg(t.tipo)) continue;

          conteo[est] = (conteo[est] || 0) + 1;
          if (estatusFiltro === 'todos' || estatusFiltro === '' ||
            (estatusFiltro === 'en_proceso' && (estNorm.includes('proceso') || estNorm.includes('activad') || estNorm.includes('reproces'))) ||
            estNorm.includes(estatusFiltro)) {
            const obsList = (Array.isArray(t.observaciones) ? t.observaciones : [])
              .filter((o) => o && String(o.texto || '').trim())
              .sort((a, b) => {
                const fa = String(a.fecha || '');
                const fb = String(b.fecha || '');
                return fa === fb ? 0 : (fa < fb ? 1 : -1);
              });
            const obs = obsList[0] || null;
            filtrados.push({
              ot: t.ot || '',
              solicitud: t.numeroSolicitud || '',
              contratante: t.contratante || '',
              tipo: t.tipo || '',
              poliza: t.poliza || '',
              estatus: est,
              registro: t.fechaRegistro || '',
              compromiso: t.fechaCompromiso || '',
              ultimaObservacion: obs ? `${obs.fecha || ''} ${obs.autor || ''}: ${obs.texto || ''}`.trim() : '',
              observaciones: obsList
            });
          }
        }
        filtrados.sort((a, b) => String(b.registro || '').localeCompare(String(a.registro || '')));
        out[key] = {
          nombre: nombresSec[key] || key,
          total: filtrados.length,
          conteoPorEstatus: conteo,
          tramites: filtrados.slice(0, 80)
        };
      }
      res.json({ consultadoEn: snap.consultadoEn || null, secciones: out });
    });

    const portalBase = String(env.PORTAL_URL || 'https://portal.quillum.com').replace(/\/$/, '');
    const portalHeaders = () => {
      const secret = String(env.APP_SECRET || '').trim();
      return secret ? { 'X-Cotizador-Secret': secret, Authorization: 'Bearer ' + secret } : {};
    };

    app.get('/api/dot/portal/tramites', async (req, res) => {
      try {
        const r = await fetch(`${portalBase}/api/tramites.php?action=dashboard`, { headers: portalHeaders() });
        const json = await r.json().catch(() => ({}));
        if (!r.ok || json.status !== 'success') {
          return res.status(r.status >= 400 ? r.status : 502).json({ error: json.message || 'No se pudo consultar el Portal Quillum.' });
        }
        res.json(json.data || {});
      } catch (e) {
        res.status(502).json({ error: 'Error conectando con Portal Quillum: ' + (e?.message || e) });
      }
    });

    app.post('/api/dot/portal/tramites/sync', async (req, res) => {
      try {
        const r = await fetch(`${portalBase}/api/tramites.php?action=sync_now`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', ...portalHeaders() },
          body: JSON.stringify(req.body || {})
        });
        const json = await r.json().catch(() => ({}));
        if (!r.ok || json.status !== 'success') {
          return res.status(r.status >= 400 ? r.status : 502).json({ error: json.message || 'No se pudo iniciar la sincronización en Portal.' });
        }
        res.json(json.data || { ok: true });
      } catch (e) {
        res.status(502).json({ error: 'Error conectando con Portal Quillum: ' + (e?.message || e) });
      }
    });

    app.get('/api/dot/portal/expedientes', async (req, res) => {
      try {
        const r = await fetch(`${portalBase}/api/tramites.php?action=expedientes_app`, { headers: portalHeaders() });
        const json = await r.json().catch(() => ({}));
        if (!r.ok || json.status !== 'success') {
          return res.status(r.status >= 400 ? r.status : 502).json({ error: json.message || 'No se pudieron consultar los expedientes.' });
        }
        res.json(json.data || { expedientes: [], dias: 25 });
      } catch (e) {
        res.status(502).json({ error: 'Error conectando con Portal Quillum: ' + (e?.message || e) });
      }
    });

    app.get('/api/dot/portal/expedientes/:id', async (req, res) => {
      try {
        const id = encodeURIComponent(String(req.params.id || ''));
        const r = await fetch(`${portalBase}/api/tramites.php?action=expediente_detalle_app&id=${id}`, { headers: portalHeaders() });
        const json = await r.json().catch(() => ({}));
        if (!r.ok || json.status !== 'success') {
          return res.status(r.status >= 400 ? r.status : 502).json({ error: json.message || 'No se pudo leer el expediente.' });
        }
        res.json(json.data || {});
      } catch (e) {
        res.status(502).json({ error: 'Error conectando con Portal Quillum: ' + (e?.message || e) });
      }
    });

    app.get('/api/dot/portal/archivo', async (req, res) => {
      try {
        const id = encodeURIComponent(String(req.query.id || ''));
        const fileId = encodeURIComponent(String(req.query.file_id || ''));
        if (!id || !fileId) return res.status(400).json({ error: 'Faltan parámetros id y file_id.' });
        const r = await fetch(`${portalBase}/api/tramites.php?action=archivo_app&id=${id}&file_id=${fileId}`, { headers: portalHeaders() });
        if (!r.ok) {
          const json = await r.json().catch(() => ({}));
          return res.status(r.status).json({ error: json.message || 'Archivo no disponible.' });
        }
        const ct = r.headers.get('content-type') || 'application/octet-stream';
        const cd = r.headers.get('content-disposition');
        res.setHeader('Content-Type', ct);
        if (cd) res.setHeader('Content-Disposition', cd);
        const buf = Buffer.from(await r.arrayBuffer());
        res.send(buf);
      } catch (e) {
        res.status(502).json({ error: 'Error descargando archivo del Portal: ' + (e?.message || e) });
      }
    });
  }

  return { firmarPdf, registrarRutasProtegidasDot };
}

module.exports = { registrarDot };
