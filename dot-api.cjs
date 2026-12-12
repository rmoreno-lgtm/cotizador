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
    app.get('/api/dot/hospitales', async (req, res) => {
      const hosp = require('./hospitales-gnp.cjs');
      const refreshRaw = String(req.query.refresh || '0');
      try {
        if (refreshRaw === 'all') {
          const resumen = await hosp.actualizarTodosGuardados();
          const cat = await hosp.obtenerCatalogoEstado(String(req.query.estado || '19'), { refresh: false });
          return res.json({ ...cat, actualizadosTodos: resumen.actualizados });
        }
        const cat = await hosp.obtenerCatalogoEstado(String(req.query.estado || '19'), { refresh: refreshRaw === '1' });
        return res.json(cat);
      } catch (e) {
        return res.json({ ...hosp.CATALOGO_NL_BASE, aviso: 'Catálogo base NL: ' + e.message });
      }
    });
    app.get('/api/dot/tramites', async (req, res) => {
      const seccionFiltro = String(req.query.seccion || 'todas').trim();
      const estatusFiltro = String(req.query.estatus || 'todos').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').trim();
      const archivoSnap = path.join(base, 'tramites-snapshot.json');
      let snap = null;
      try {
        snap = JSON.parse(await fs.readFile(archivoSnap, 'utf8'));
      } catch {
        return res.json({ consultadoEn: null, mensaje: 'Aún no hay snapshot guardado. Ejecuta POST /api/tramites/sincronizar.', secciones: {} });
      }

      const nombresSec = {
        gmm_dinamica: 'Solicitud Digital GMM',
        gmm: 'Asistidos Gastos Médicos',
        vida: 'Asistidos Vida'
      };
      const out = {};
      for (const [key, sec] of Object.entries(snap.secciones || {})) {
        if (seccionFiltro !== 'todas' && seccionFiltro !== key) continue;
        const lista = Array.isArray(sec?.tramites) ? sec.tramites : [];
        const conteo = {};
        const filtrados = [];
        for (const t of lista) {
          const est = String(t.estatus || 'SIN ESTATUS').trim();
          conteo[est] = (conteo[est] || 0) + 1;
          const estNorm = est.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');
          if (estatusFiltro === 'todos' || estatusFiltro === '' ||
            (estatusFiltro === 'en_proceso' && (estNorm.includes('proceso') || estNorm.includes('registro') || estNorm.includes('reproceso'))) ||
            estNorm.includes(estatusFiltro)) {
            const obs = Array.isArray(t.observaciones) && t.observaciones.length ? t.observaciones[t.observaciones.length - 1] : null;
            filtrados.push({
              ot: t.ot || '',
              solicitud: t.numeroSolicitud || '',
              contratante: t.contratante || '',
              tipo: t.tipo || '',
              poliza: t.poliza || '',
              estatus: est,
              registro: t.fechaRegistro || '',
              compromiso: t.fechaCompromiso || '',
              ultimaObservacion: obs ? `${obs.fecha || ''} ${obs.autor || ''}: ${obs.texto || ''}`.trim() : ''
            });
          }
        }
        out[key] = {
          nombre: nombresSec[key] || key,
          total: lista.length,
          conteoPorEstatus: conteo,
          tramites: filtrados.slice(0, 40)
        };
      }
      res.json({ consultadoEn: snap.consultadoEn || null, secciones: out });
    });
  }

  return { firmarPdf, registrarRutasProtegidasDot };
}

module.exports = { registrarDot };
