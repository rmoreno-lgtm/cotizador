const crypto = require('node:crypto');
const fs = require('node:fs');
const fsp = require('node:fs/promises');
const path = require('node:path');

let estado = {
  base: null,
  env: process.env,
  credCache: null,
  tokenCache: { token: '', exp: 0 },
};

function configurarPush(base, env = process.env) {
  estado.base = base;
  estado.env = env;
  estado.credCache = null;
  estado.tokenCache = { token: '', exp: 0 };
}

function cargarCredenciales() {
  if (estado.credCache) return estado.credCache;
  const rawEnv = String(estado.env?.FIREBASE_SERVICE_ACCOUNT_JSON || '').trim();
  if (rawEnv) {
    try {
      const parsed = JSON.parse(rawEnv);
      if (parsed.project_id && parsed.client_email && parsed.private_key) {
        estado.credCache = parsed;
        return parsed;
      }
    } catch {}
  }
  if (estado.base) {
    const filePath = path.join(estado.base, 'firebase-service-account.json');
    try {
      const raw = fs.readFileSync(filePath, 'utf8');
      const parsed = JSON.parse(raw);
      if (parsed.project_id && parsed.client_email && parsed.private_key) {
        estado.credCache = parsed;
        return parsed;
      }
    } catch {}
  }
  return null;
}

function archivoDispositivos() {
  if (!estado.base) return null;
  return path.join(estado.base, 'push-dispositivos.json');
}

async function leerDispositivos() {
  const file = archivoDispositivos();
  if (!file) return [];
  try {
    const data = JSON.parse(await fsp.readFile(file, 'utf8'));
    return Array.isArray(data) ? data : [];
  } catch {
    return [];
  }
}

async function guardarDispositivos(lista) {
  const file = archivoDispositivos();
  if (!file) return;
  await fsp.mkdir(path.dirname(file), { recursive: true });
  await fsp.writeFile(file, JSON.stringify(lista, null, 2));
}

async function registrarDispositivo({ token, nombre = 'Android', usuario = '', reglas = {} }) {
  const clean = String(token || '').trim();
  if (!clean || clean.length < 20) throw new Error('Token FCM inválido.');
  const lista = await leerDispositivos();
  const ahora = new Date().toISOString();
  const prev = lista.find((d) => d.token === clean);
  const normalizado = {
    token: clean,
    nombre: String(nombre || 'Android').slice(0, 80),
    usuario: String(usuario || prev?.usuario || '').trim().toLowerCase(),
    reglas: {
      activada: reglas.activada !== false,
      enProceso: reglas.enProceso !== false,
      emitida: reglas.emitida !== false,
      rechazada: reglas.rechazada !== false,
      cotizaciones: reglas.cotizaciones !== false,
    },
    actualizadoEn: ahora,
    creadoEn: prev?.creadoEn || ahora,
  };
  const siguiente = lista.filter((d) => d.token !== clean);
  siguiente.push(normalizado);
  await guardarDispositivos(siguiente);
  return normalizado;
}

function b64url(input) {
  return Buffer.from(input).toString('base64url');
}

async function obtenerAccessToken(cred, hacerFetch = fetch) {
  const ahora = Math.floor(Date.now() / 1000);
  if (estado.tokenCache.token && estado.tokenCache.exp - 120 > ahora) {
    return estado.tokenCache.token;
  }
  const header = b64url(JSON.stringify({ alg: 'RS256', typ: 'JWT' }));
  const payload = b64url(JSON.stringify({
    iss: cred.client_email,
    scope: 'https://www.googleapis.com/auth/firebase.messaging',
    aud: 'https://oauth2.googleapis.com/token',
    iat: ahora,
    exp: ahora + 3600,
  }));
  const unsigned = `${header}.${payload}`;
  const signer = crypto.createSign('RSA-SHA256');
  signer.update(unsigned);
  const sig = signer.sign(cred.private_key, 'base64url');
  const jwt = `${unsigned}.${sig}`;

  const res = await hacerFetch('https://oauth2.googleapis.com/token', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer',
      assertion: jwt,
    }),
    signal: AbortSignal.timeout(15000),
  });
  if (!res.ok) {
    const errTxt = await res.text().catch(() => '');
    throw new Error(`OAuth Firebase ${res.status}: ${errTxt.slice(0, 200)}`);
  }
  const data = await res.json();
  estado.tokenCache = { token: data.access_token, exp: ahora + (Number(data.expires_in) || 3600) };
  return data.access_token;
}

function detectarCategoria(texto = '') {
  const t = String(texto || '').toUpperCase();
  if (t.includes('ACTIVADA')) return 'activada';
  if (t.includes('EMITIDA') || t.includes('EMITIDO')) return 'emitida';
  if (t.includes('RECHAZAD') || t.includes('CANCELAD')) return 'rechazada';
  if (t.includes('COTIZACI')) return 'cotizaciones';
  return 'enProceso';
}

async function enviarPush({ titulo, cuerpo, categoria = '', data = {}, tokenEspecifico = '' }, hacerFetch = fetch) {
  const cred = cargarCredenciales();
  if (!cred) return { ok: false, motivo: 'Firebase no configurado.' };

  const dispositivos = await leerDispositivos();
  const destinos = tokenEspecifico
    ? [{ token: tokenEspecifico, reglas: {} }]
    : dispositivos.filter((d) => !categoria || !d.reglas || d.reglas[categoria] !== false);

  if (!destinos.length) return { ok: true, enviados: 0, motivo: 'Sin dispositivos suscritos.' };

  const accessToken = await obtenerAccessToken(cred, hacerFetch);
  const url = `https://fcm.googleapis.com/v1/projects/${encodeURIComponent(cred.project_id)}/messages:send`;

  const invalidos = new Set();
  let enviados = 0;
  let errores = [];

  for (const d of destinos) {
    try {
      const payloadData = {};
      for (const [k, v] of Object.entries(data || {})) payloadData[k] = String(v ?? '');
      const res = await hacerFetch(url, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${accessToken}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          message: {
            token: d.token,
            notification: {
              title: String(titulo || 'Quillum Apps').slice(0, 120),
              body: String(cuerpo || '').slice(0, 240),
            },
            android: {
              priority: 'high',
              notification: {
                sound: 'default',
                channel_id: 'quillum_alertas',
              },
            },
            data: payloadData,
          },
        }),
        signal: AbortSignal.timeout(15000),
      });
      if (res.ok) {
        enviados += 1;
      } else {
        const body = await res.json().catch(() => ({}));
        const code = body?.error?.details?.[0]?.errorCode || body?.error?.status || '';
        if (code === 'UNREGISTERED' || res.status === 404) invalidos.add(d.token);
        errores.push(body?.error?.message || `HTTP ${res.status}`);
      }
    } catch (e) {
      errores.push(e.message);
    }
  }

  if (invalidos.size) {
    await guardarDispositivos(dispositivos.filter((d) => !invalidos.has(d.token)));
  }

  return { ok: enviados > 0 || errores.length === 0, enviados, errores };
}

async function actualizarReglasUsuario(usuario, reglas = {}) {
  const u = String(usuario || '').trim().toLowerCase();
  if (!u) return 0;
  const lista = await leerDispositivos();
  let cambios = 0;
  const normReglas = {
    activada: reglas.activada !== false,
    enProceso: reglas.enProceso !== false,
    emitida: reglas.emitida !== false,
    rechazada: reglas.rechazada !== false,
    cotizaciones: reglas.cotizaciones !== false,
  };
  const next = lista.map((d) => {
    if (d.usuario === u) {
      cambios += 1;
      return { ...d, reglas: normReglas, actualizadoEn: new Date().toISOString() };
    }
    return d;
  });
  if (cambios > 0) await guardarDispositivos(next);
  return cambios;
}

function registrarRutasPush(app, auth) {
  app.get('/api/push/status', async (req, res) => {
    if (!auth(req)) return res.status(401).json({ error: 'Inicia sesión para continuar.' });
    const cred = cargarCredenciales();
    const dispositivos = await leerDispositivos();
    res.json({
      configured: Boolean(cred),
      projectId: cred?.project_id || null,
      dispositivos: dispositivos.length,
    });
  });

  app.post('/api/push/register', async (req, res) => {
    if (!auth(req)) return res.status(401).json({ error: 'Inicia sesión para continuar.' });
    try {
      const s = req.sesion || {};
      const puedeEditar = Boolean(s.master || s.rol === 'admin' || (s.permisos || []).includes('app-notificaciones'));
      const body = req.body || {};
      const reglasFinal = puedeEditar ? body.reglas : (s.appPushRules || body.reglas);
      const reg = await registrarDispositivo({ ...body, usuario: s.usuario || '', reglas: reglasFinal });
      res.json({ ok: true, dispositivo: { nombre: reg.nombre, reglas: reg.reglas, actualizadoEn: reg.actualizadoEn } });
    } catch (e) {
      res.status(400).json({ error: e.message });
    }
  });

  app.post('/api/push/test', async (req, res) => {
    if (!auth(req)) return res.status(401).json({ error: 'Inicia sesión para continuar.' });
    try {
      const r = await enviarPush({
        titulo: 'Quillum Apps · Prueba',
        cuerpo: 'Las notificaciones push de GNP están conectadas correctamente.',
        tokenEspecifico: String(req.body?.token || '').trim(),
        data: { tipo: 'prueba' },
      });
      res.json(r);
    } catch (e) {
      res.status(500).json({ error: e.message });
    }
  });
}

module.exports = {
  configurarPush,
  cargarCredenciales,
  registrarDispositivo,
  actualizarReglasUsuario,
  leerDispositivos,
  detectarCategoria,
  enviarPush,
  registrarRutasPush,
};
