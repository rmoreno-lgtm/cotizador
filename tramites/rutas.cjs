const fs = require('node:fs/promises');
const path = require('node:path');
const { randomUUID } = require('node:crypto');
const { ConsultaIncompleta } = require('./portal.cjs');
const { crearVigilancias } = require('./vigilancias.cjs');
const { ReglaInvalida, fechaHaceDias, partesLocales, normalizar } = require('./reglas.cjs');

function registrarVigilancias(app, { env, base, leer, enviar, programar, resolverDestinatarios }) {
  const vigilancias = crearVigilancias({
    env,
    base,
    leer: leer || require('./lector.cjs').leerSecciones,
    ...(enviar ? { enviar } : {}),
    ...(resolverDestinatarios ? { resolverDestinatarios } : {})
  });
  if (programar) vigilancias.iniciar();
  const manejar = fn => async (req, res, next) => {
    try { await fn(req, res); }
    catch (error) {
      if (error instanceof ReglaInvalida) return res.status(400).json({ error: error.message });
      next(error);
    }
  };
  app.get('/tramites.css', (req, res) => res.sendFile(path.join(__dirname, '../web/tramites.css')));
  app.get('/api/tramites/vigilancias', manejar(async (req, res) => res.json(await vigilancias.listar())));
  app.post('/api/tramites/vigilancias', manejar(async (req, res) => res.status(201).json(await vigilancias.crear(req.body))));
  app.put('/api/tramites/vigilancias/:id', manejar(async (req, res) => {
    const regla = await vigilancias.actualizar(req.params.id, req.body);
    regla ? res.json(regla) : res.status(404).json({ error: 'La regla no existe.' });
  }));
  app.delete('/api/tramites/vigilancias/avisos', manejar(async (req, res) => { await vigilancias.limpiarAvisos(); res.sendStatus(204); }));
  app.delete('/api/tramites/vigilancias/:id', manejar(async (req, res) => {
    (await vigilancias.eliminar(req.params.id)) ? res.sendStatus(204) : res.status(404).json({ error: 'La regla no existe.' });
  }));
  app.get('/api/tramites/vigilancias/captura-error', (req, res) => {
    res.set('Cache-Control', 'no-store');
    res.sendFile(vigilancias.captura, error => { if (error && !res.headersSent) res.status(404).json({ error: 'No hay captura de error.' }); });
  });
  app.get('/api/tramites/vigilancias/:id/tramites', manejar(async (req, res) => res.json(await vigilancias.tramites(req.params.id))));
  app.post('/api/tramites/vigilancias/:id/probar', manejar(async (req, res) => {
    const r = await vigilancias.probarRegla(req.params.id);
    if (!r) return res.status(404).json({ error: 'La regla no existe.' });
    res.json(r);
  }));
  app.post('/api/tramites/vigilancias/:id/ejecutar', manejar(async (req, res) => {
    if (!env.GNP_USERNAME || !env.GNP_PASSWORD) return res.status(503).json({ error: 'La consulta requiere las credenciales de GNP en Railway.' });
    const r = await vigilancias.ejecutarAhora(req.params.id);
    if (r === null) return res.status(404).json({ error: 'La regla no existe.' });
    if (r === false) return res.status(409).json({ error: 'Ya hay una revisión en curso. Intenta en unos minutos.' });
    res.sendStatus(202);
  }));
  return vigilancias;
}

function esEnProcesoPostEmision(t) {
  const est = normalizar(t?.estatus || '');
  return est === 'en proceso' || est === 'reprocesada';
}

function calcularEstadoAutoSync(snapshot, cfg) {
  const sched = cfg.schedule || {};
  const gmmList = Array.isArray(snapshot?.secciones?.gmm?.tramites) ? snapshot.secciones.gmm.tramites : [];
  const vidaList = Array.isArray(snapshot?.secciones?.vida?.tramites) ? snapshot.secciones.vida.tramites : [];
  const enProcesoGmm = gmmList.filter(esEnProcesoPostEmision).length;
  const enProcesoVida = vidaList.filter(esEnProcesoPostEmision).length;

  const seccionesActivas = [];
  if (enProcesoGmm > 0 && (sched.ramos === 'ambos' || sched.ramos === 'gmm')) seccionesActivas.push('gmm');
  if (enProcesoVida > 0 && (sched.ramos === 'ambos' || sched.ramos === 'vida')) seccionesActivas.push('vida');

  const shouldSync = seccionesActivas.length > 0 && !sched.paused;
  let intervalMin = Math.max(30, Number(sched.freq_min || 120));
  if (sched.modo !== 'fijo' && shouldSync) {
    const abiertos = [...gmmList, ...vidaList].filter(esEnProcesoPostEmision);
    const nowMs = Date.now();
    let maxDays = 0;
    for (const t of abiertos) {
      const ts = t.fechaRegistro ? Date.parse(t.fechaRegistro) : NaN;
      if (!Number.isNaN(ts)) maxDays = Math.max(maxDays, (nowMs - ts) / 86400000);
    }
    intervalMin = maxDays >= 1 ? 120 : 240;
  }
  let modeLabel = '';
  if (sched.paused) {
    modeLabel = 'Pausado manualmente';
  } else if (!seccionesActivas.length) {
    modeLabel = 'Detenido automáticamente (sin trámites En Proceso)';
  } else {
    const ramoTxt = (enProcesoGmm > 0 && enProcesoVida > 0) ? 'GMM + Vida' : (enProcesoGmm > 0 ? 'Solo GMM' : 'Solo Vida');
    const freqTxt = intervalMin >= 60 ? (intervalMin === 90 ? '1.5h' : Math.round(intervalMin / 60) + 'h') : intervalMin + ' min';
    modeLabel = `${ramoTxt} · ${enProcesoGmm + enProcesoVida} En Proceso · cada ${freqTxt}`;
  }
  return {
    shouldSync,
    seccionesActivas,
    intervalMinutes: intervalMin,
    enProcesoGmm,
    enProcesoVida,
    modeLabel
  };
}

function registrar(app, { env, base, leerPortal, enviarAviso, tiendaUsuarios = null, programar = env.NODE_ENV === 'production' }) {
  const configurado = Boolean(env.GNP_USERNAME && env.GNP_PASSWORD);
  const zona = env.AVISOS_ZONA_HORARIA || 'America/Monterrey';
  const archivoConfig = path.join(base, 'tramites-config.json');
  const archivoSnapshot = path.join(base, 'tramites-snapshot.json');

  const defaultConfig = () => ({
    schedule: {
      modo: 'auto',
      freq_min: 120,
      ramos: 'ambos',
      lv_desde: '08:00',
      lv_hasta: '20:00',
      sabado: true,
      sab_desde: '08:00',
      sab_hasta: '14:00',
      paused: false
    },
    responsables: { gmm: '', vida: '' },
    hiddenOts: []
  });

  let cachedConfig = null;
  async function cargarConfig() {
    if (cachedConfig) return cachedConfig;
    const def = defaultConfig();
    try {
      const parsed = JSON.parse(await fs.readFile(archivoConfig, 'utf8'));
      cachedConfig = {
        schedule: { ...def.schedule, ...(parsed.schedule || {}) },
        responsables: { ...def.responsables, ...(parsed.responsables || {}) },
        hiddenOts: Array.isArray(parsed.hiddenOts) ? parsed.hiddenOts : []
      };
    } catch (e) {
      if (e.code !== 'ENOENT') console.warn('Error leyendo tramites-config.json:', e.message);
      cachedConfig = def;
    }
    return cachedConfig;
  }

  async function guardarConfig(cfg) {
    cachedConfig = cfg;
    const tmp = archivoConfig + '.' + randomUUID() + '.tmp';
    try {
      await fs.writeFile(tmp, JSON.stringify(cfg, null, 2), { mode: 0o600 });
      await fs.rename(tmp, archivoConfig);
    } finally {
      await fs.rm(tmp, { force: true }).catch(() => {});
    }
  }

  async function listarUsuariosCotizador() {
    if (!tiendaUsuarios || typeof tiendaUsuarios.listar !== 'function') return [];
    const todos = await tiendaUsuarios.listar();
    return todos
      .filter(u => u.activo !== false)
      .map(u => ({
        id: u.id,
        usuario: u.usuario,
        nombre: u.nombre || u.usuario,
        correo: u.correo || '',
        whatsapp: u.whatsapp || '',
        rol: u.rol || 'usuario'
      }));
  }

  async function resolverDestinatariosRegla(regla) {
    const usuarios = await listarUsuariosCotizador();
    const byId = new Map(usuarios.map(u => [u.id, u]));
    const byUser = new Map(usuarios.map(u => [normalizar(u.usuario), u]));
    const correos = [];
    const whatsapp = [];
    const agregarUsuario = (u) => {
      if (!u) return;
      if (u.correo) correos.push(u.correo);
      if (u.whatsapp) whatsapp.push(u.whatsapp);
    };
    for (const ref of (regla.usuarios || [])) {
      agregarUsuario(byId.get(ref) || byUser.get(normalizar(ref)));
    }
    if (regla.responsable !== false) {
      const cfg = await cargarConfig();
      const respRef = cfg.responsables?.[regla.seccion === 'vida' ? 'vida' : 'gmm'] || '';
      if (respRef) agregarUsuario(byId.get(respRef) || byUser.get(normalizar(respRef)));
    }
    return {
      correos: [...new Set(correos)],
      whatsapp: [...new Set(whatsapp)]
    };
  }

  const vigilancias = registrarVigilancias(app, {
    env,
    base,
    leer: leerPortal,
    enviar: enviarAviso,
    programar: false,
    resolverDestinatarios: resolverDestinatariosRegla
  });

  let syncEnCurso = false;
  let syncError = null;
  let syncProgreso = [];
  let syncSnapshot = null;

  async function cargarSnapshot() {
    if (syncSnapshot) return syncSnapshot;
    try {
      syncSnapshot = JSON.parse(await fs.readFile(archivoSnapshot, 'utf8'));
      if (syncSnapshot?.secciones?.gmm_dinamica) delete syncSnapshot.secciones.gmm_dinamica;
    }
    catch (e) { if (e.code !== 'ENOENT') throw e; }
    return syncSnapshot;
  }

  async function ejecutarSync(seccionesSolicitadas = ['gmm', 'vida'], fechaDesde = '', conObservaciones = true) {
    try {
      const leer = leerPortal || require('./lector.cjs').leerSecciones;
      const desdeEfectivo = String(fechaDesde || '').trim() || fechaHaceDias(25, zona);
      const pedidos = {};
      for (const sec of seccionesSolicitadas) {
        if (sec === 'gmm' || sec === 'vida') {
          pedidos[sec] = {
            fechaDesde: desdeEfectivo,
            observaciones: Boolean(conObservaciones),
            ...(sec === 'vida' ? { excluirNuevoNegocio: true } : {})
          };
        }
      }
      if (!Object.keys(pedidos).length) {
        pedidos.gmm = { fechaDesde: desdeEfectivo, observaciones: Boolean(conObservaciones) };
        pedidos.vida = { fechaDesde: desdeEfectivo, observaciones: Boolean(conObservaciones), excluirNuevoNegocio: true };
      }
      const resultado = await leer(env, pedidos, paso => syncProgreso.push(paso), { captura: path.join(base, 'tramites-sync-error.png') });
      const consultadoEn = new Date().toISOString();
      const previo = await cargarSnapshot().catch(() => null);
      const seccionesCombinadas = { ...(previo?.secciones || {}), ...resultado };
      delete seccionesCombinadas.gmm_dinamica;
      const nuevo = { consultadoEn, secciones: seccionesCombinadas };
      syncSnapshot = nuevo;
      const temporal = archivoSnapshot + '.' + randomUUID() + '.tmp';
      try {
        await fs.writeFile(temporal, JSON.stringify(nuevo), { mode: 0o600 });
        await fs.rename(temporal, archivoSnapshot);
      } finally {
        await fs.rm(temporal, { force: true }).catch(() => {});
      }
      await vigilancias.procesarLeido(resultado).catch(e => console.warn('Error procesando reglas:', e?.message));
    } catch (causa) {
      syncError = causa instanceof ConsultaIncompleta ? causa.message : 'No se pudo sincronizar con GNP.';
      console.warn('Sync GNP Cotizador falló:', syncError);
    } finally {
      syncEnCurso = false;
    }
  }

  app.get('/api/tramites/snapshot', async (req, res) => {
    const snap = await cargarSnapshot();
    const cfg = await cargarConfig();
    const autoSync = calcularEstadoAutoSync(snap, cfg);
    res.json({
      configurado,
      enCurso: syncEnCurso,
      error: syncError,
      progreso: syncProgreso,
      snapshot: snap,
      config: cfg,
      autoSync
    });
  });

  app.get('/api/tramites/destinatarios', async (req, res) => {
    const usuarios = await listarUsuariosCotizador();
    res.json({ usuarios });
  });

  app.post('/api/tramites/schedule', async (req, res) => {
    const cfg = await cargarConfig();
    const b = req.body || {};
    cfg.schedule = {
      modo: b.modo === 'fijo' ? 'fijo' : 'auto',
      freq_min: Math.max(30, Math.min(1440, Number(b.freq_min || 120))),
      ramos: ['ambos', 'gmm', 'vida'].includes(b.ramos) ? b.ramos : 'ambos',
      lv_desde: /^\d{2}:\d{2}$/.test(String(b.lv_desde || '')) ? b.lv_desde : '08:00',
      lv_hasta: /^\d{2}:\d{2}$/.test(String(b.lv_hasta || '')) ? b.lv_hasta : '20:00',
      sabado: b.sabado !== false,
      sab_desde: /^\d{2}:\d{2}$/.test(String(b.sab_desde || '')) ? b.sab_desde : '08:00',
      sab_hasta: /^\d{2}:\d{2}$/.test(String(b.sab_hasta || '')) ? b.sab_hasta : '14:00',
      paused: Boolean(b.paused)
    };
    await guardarConfig(cfg);
    res.json({ ok: true, schedule: cfg.schedule });
  });

  app.post('/api/tramites/responsables', async (req, res) => {
    const cfg = await cargarConfig();
    const b = req.body || {};
    cfg.responsables = {
      gmm: String(b.gmm || '').trim(),
      vida: String(b.vida || '').trim()
    };
    await guardarConfig(cfg);
    res.json({ ok: true, responsables: cfg.responsables });
  });

  app.post('/api/tramites/ocultar', async (req, res) => {
    const cfg = await cargarConfig();
    const ot = String(req.body?.ot || '').trim().toUpperCase();
    const ocultar = req.body?.ocultar !== false;
    if (!ot) return res.status(400).json({ error: 'Falta OT.' });
    const set = new Set(cfg.hiddenOts || []);
    if (ocultar) set.add(ot);
    else set.delete(ot);
    cfg.hiddenOts = [...set];
    await guardarConfig(cfg);
    res.json({ ok: true, hiddenOts: cfg.hiddenOts });
  });

  app.get('/api/tramites/sincronizar/captura-error', (req, res) => {
    res.set('Cache-Control', 'no-store');
    res.sendFile(path.join(base, 'tramites-sync-error.png'), error => {
      if (error && !res.headersSent) res.status(404).json({ error: 'No hay captura de error de sincronización.' });
    });
  });

  app.post('/api/tramites/sincronizar', (req, res) => {
    if (!configurado) return res.status(503).json({ error: 'La consulta requiere las credenciales de GNP en Railway.' });
    if (syncEnCurso) return res.status(409).json({ error: 'Ya hay una sincronización en curso.' });
    const body = req.body || {};
    const seccionesRaw = Array.isArray(body.secciones) && body.secciones.length ? body.secciones : ['gmm', 'vida'];
    const secciones = seccionesRaw.filter(s => s === 'gmm' || s === 'vida');
    const fechaDesde = typeof body.fechaDesde === 'string' ? body.fechaDesde : '';
    const conObservaciones = body.observaciones !== false;
    syncEnCurso = true;
    syncError = null;
    syncProgreso = [];
    void ejecutarSync(secciones.length ? secciones : ['gmm', 'vida'], fechaDesde, conObservaciones);
    res.status(202).json({ ok: true, enCurso: true });
  });

  // Programador independiente de Cotizador (solo corre si hay trámites EN PROCESO en GMM o Vida)
  if (programar && configurado) {
    let ultimoAutoSync = 0;
    let reintentoPendienteEn = 0;
    let fallosConsecutivos = 0;
    const revisarAutoSync = async () => {
      if (syncEnCurso) return;
      try {
        const snap = await cargarSnapshot().catch(() => null);
        const cfg = await cargarConfig();
        const estado = calcularEstadoAutoSync(snap, cfg);
        if (!estado.shouldSync) return;

        if (!ultimoAutoSync && snap?.consultadoEn) {
          const ts = Date.parse(snap.consultadoEn);
          if (!Number.isNaN(ts)) ultimoAutoSync = ts;
        }
        const sched = cfg.schedule;
        const { dia, hora } = partesLocales(new Date(), zona);
        const enHorario = (dia >= 1 && dia <= 5 && hora >= sched.lv_desde && hora < sched.lv_hasta)
          || (sched.sabado && dia === 6 && hora >= sched.sab_desde && hora < sched.sab_hasta);
        if (!enHorario) return;

        const ahora = Date.now();
        const tocaPorReintento = reintentoPendienteEn > 0 && ahora >= reintentoPendienteEn;
        const tocaPorFrecuencia = (ahora - ultimoAutoSync) >= estado.intervalMinutes * 60000;
        if (!tocaPorReintento && !tocaPorFrecuencia) return;

        const fechaDesde = fechaHaceDias(25, zona);
        console.log(`Auto-sync Cotizador GNP (${estado.seccionesActivas.join('+')}, desde ${fechaDesde})`);
        syncEnCurso = true;
        syncError = null;
        syncProgreso = [];
        await ejecutarSync(estado.seccionesActivas, fechaDesde, true);
        if (syncError) {
          fallosConsecutivos++;
          const backoffMin = Math.min(120, 30 * (2 ** (fallosConsecutivos - 1)));
          reintentoPendienteEn = Date.now() + backoffMin * 60000;
        } else {
          fallosConsecutivos = 0;
          ultimoAutoSync = Date.now();
          reintentoPendienteEn = 0;
        }
      } catch (e) {
        fallosConsecutivos++;
        const backoffMin = Math.min(120, 30 * (2 ** (fallosConsecutivos - 1)));
        reintentoPendienteEn = Date.now() + backoffMin * 60000;
        console.warn('Auto-sync Cotizador GNP error:', e?.message || e);
      }
    };
    setTimeout(() => { void revisarAutoSync(); }, 60 * 1000).unref?.();
    const timer = setInterval(() => { void revisarAutoSync(); }, 2 * 60 * 1000);
    timer.unref?.();
  }
}

module.exports = { registrar, registrarVigilancias, calcularEstadoAutoSync };
