// Almacén persistente de usuarios y equipos en disco (DATA_DIR/usuarios.json).
const fs = require('node:fs/promises');
const path = require('node:path');
const crypto = require('node:crypto');

const SECCIONES_DISPONIBLES = [
  'inicio',
  'gastos-medicos',
  'retiro',
  'ppr',
  'educacion',
  'trasciende',
  'total',
  'hombre-clave',
  'autos',
  'tramites',
  'usuarios',
  'app-emision',
  'app-cotizar',
  'app-hospitales',
  'app-notificaciones'
];

const PERMISOS_POR_DEFECTO = [
  'inicio',
  'gastos-medicos',
  'retiro',
  'ppr',
  'trasciende',
  'total',
  'hombre-clave',
  'autos',
  'tramites'
];

class UsuarioInvalido extends Error {
  constructor(msg) {
    super(msg);
    this.name = 'UsuarioInvalido';
  }
}

function normalizarWhatsapp(raw) {
  const digitos = String(raw || '').replace(/\D/g, '');
  if (!digitos) return '';
  if (digitos.length === 10) return '521' + digitos;
  if (digitos.length === 12 && digitos.startsWith('52') && digitos[2] !== '1') {
    return '521' + digitos.slice(2);
  }
  if (digitos.length < 10 || digitos.length > 15) {
    throw new UsuarioInvalido('WhatsApp inválido: ingresa 10 dígitos (ej. 8180202414) o con lada de país.');
  }
  return digitos;
}

function normalizarAppPushRules(raw) {
  const r = raw && typeof raw === 'object' ? raw : {};
  return {
    activada: r.activada !== false,
    enProceso: r.enProceso !== false,
    emitida: r.emitida !== false,
    rechazada: r.rechazada !== false,
    cotizaciones: r.cotizaciones !== false,
  };
}

function normalizarPermisos(entrada, rol) {
  if (rol === 'admin') return [...SECCIONES_DISPONIBLES];
  const base = Array.isArray(entrada) ? entrada : PERMISOS_POR_DEFECTO;
  const set = new Set(['inicio']);
  for (const p of base) {
    if (SECCIONES_DISPONIBLES.includes(p)) set.add(p);
  }
  return [...set];
}

function hashClave(clave, salt = crypto.randomBytes(16).toString('hex')) {
  const derived = crypto.scryptSync(String(clave), salt, 64).toString('hex');
  return { salt, hash: derived };
}

function verificarClave(clave, salt, hash) {
  if (!salt || !hash) return false;
  const a = Buffer.from(crypto.scryptSync(String(clave), salt, 64).toString('hex'), 'hex');
  const b = Buffer.from(hash, 'hex');
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}

function publico(u) {
  return {
    id: u.id,
    usuario: u.usuario,
    nombre: u.nombre,
    empresa: u.empresa || '',
    correo: u.correo || '',
    whatsapp: u.whatsapp || '',
    rol: u.rol === 'admin' ? 'admin' : 'equipo',
    activo: u.activo !== false,
    permisos: normalizarPermisos(u.permisos, u.rol),
    appPushRules: normalizarAppPushRules(u.appPushRules),
    creadoEn: u.creadoEn,
    actualizadoEn: u.actualizadoEn
  };
}

class TiendaUsuarios {
  constructor(baseDir) {
    this.archivo = path.join(baseDir, 'usuarios.json');
    this.cola = Promise.resolve();
    this.cache = null;
    this.principalContacto = null;
  }

  _encolar(fn) {
    const sig = this.cola.then(fn, fn);
    this.cola = sig.catch(() => {});
    return sig;
  }

  async _leer() {
    if (this.cache) return this.cache;
    try {
      const txt = await fs.readFile(this.archivo, 'utf8');
      const data = JSON.parse(txt);
      this.cache = Array.isArray(data.usuarios) ? data.usuarios : [];
      this.principalContacto = (data.principalContacto && typeof data.principalContacto === 'object')
        ? data.principalContacto
        : null;
    } catch {
      this.cache = [];
      this.principalContacto = null;
    }
    return this.cache;
  }

  async _guardar(lista) {
    this.cache = lista;
    await fs.mkdir(path.dirname(this.archivo), { recursive: true });
    const tmp = this.archivo + '.tmp';
    const payload = { schemaVersion: 1, usuarios: lista };
    if (this.principalContacto) payload.principalContacto = this.principalContacto;
    await fs.writeFile(tmp, JSON.stringify(payload, null, 2));
    await fs.rename(tmp, this.archivo);
  }

  async obtenerPrincipalContacto() {
    await this._leer();
    const p = this.principalContacto || {};
    const correoEnv = String(process.env.ADMIN_CORREO || process.env.ALERTA_CORREO || '').trim().toLowerCase();
    let waEnv = '';
    try {
      waEnv = process.env.ADMIN_WHATSAPP ? normalizarWhatsapp(process.env.ADMIN_WHATSAPP) : '';
    } catch {}
    return {
      nombre: String(p.nombre || 'Administrador Principal').trim(),
      empresa: String(p.empresa || 'QUILLUM · Dirección / Admin').trim(),
      correo: String(p.correo || correoEnv || '').trim().toLowerCase(),
      whatsapp: String(p.whatsapp || waEnv || '').trim(),
      tieneClavePersonalizada: Boolean(p.passwordHash && p.passwordSalt)
    };
  }

  async versionPrincipal(sesionVersionEnv) {
    await this._leer();
    return (this.principalContacto && this.principalContacto.versionHash)
      ? this.principalContacto.versionHash
      : sesionVersionEnv;
  }

  async verificarClavePrincipal(claveRecibida, passwordEnv, igualesFn) {
    await this._leer();
    const p = this.principalContacto;
    if (p && p.passwordHash && p.passwordSalt) {
      return verificarClave(claveRecibida, p.passwordSalt, p.passwordHash);
    }
    return igualesFn(claveRecibida, passwordEnv);
  }

  async actualizarPrincipalContacto(entrada = {}) {
    return this._encolar(async () => {
      const lista = await this._leer();
      const previoRaw = this.principalContacto || {};
      const previo = await this.obtenerPrincipalContacto();
      const nombre = entrada.nombre !== undefined ? String(entrada.nombre || '').trim() : previo.nombre;
      if (!nombre) throw new UsuarioInvalido('El nombre del administrador es obligatorio.');
      const empresa = entrada.empresa !== undefined ? String(entrada.empresa || '').trim() : previo.empresa;
      const correo = entrada.correo !== undefined ? String(entrada.correo || '').trim().toLowerCase() : previo.correo;
      if (correo && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(correo)) {
        throw new UsuarioInvalido('Correo electrónico inválido.');
      }
      const whatsapp = entrada.whatsapp !== undefined ? normalizarWhatsapp(entrada.whatsapp) : previo.whatsapp;
      const siguiente = {
        nombre,
        empresa,
        correo,
        whatsapp,
        ...(previoRaw.passwordSalt ? { passwordSalt: previoRaw.passwordSalt } : {}),
        ...(previoRaw.passwordHash ? { passwordHash: previoRaw.passwordHash } : {}),
        ...(previoRaw.versionHash ? { versionHash: previoRaw.versionHash } : {})
      };
      if (entrada.password !== undefined && String(entrada.password).trim() !== '') {
        const clave = String(entrada.password);
        if (clave.length < 6) {
          throw new UsuarioInvalido('La nueva contraseña debe tener al menos 6 caracteres.');
        }
        const { salt, hash } = hashClave(clave);
        siguiente.passwordSalt = salt;
        siguiente.passwordHash = hash;
        siguiente.versionHash = crypto.createHash('sha256').update(salt + hash).digest('hex').slice(0, 16);
      }
      this.principalContacto = siguiente;
      await this._guardar(lista);
      return await this.obtenerPrincipalContacto();
    });
  }

  async listar() {
    const lista = await this._leer();
    return lista.map(publico);
  }

  async contactosActivos({ usuarioPrincipal = 'admin' } = {}) {
    const lista = await this._leer();
    const principal = await this.obtenerPrincipalContacto();
    const res = [];
    if (principal.correo || principal.whatsapp) {
      res.push({
        id: 'principal',
        usuario: usuarioPrincipal,
        nombre: principal.nombre,
        empresa: principal.empresa,
        correo: principal.correo,
        whatsapp: principal.whatsapp,
        rol: 'admin',
        principal: true
      });
    }
    for (const u of lista) {
      if (u.activo !== false && (u.correo || u.whatsapp)) {
        res.push({
          id: u.id,
          usuario: u.usuario,
          nombre: u.nombre,
          empresa: u.empresa || '',
          correo: u.correo || '',
          whatsapp: u.whatsapp || '',
          rol: u.rol || 'equipo'
        });
      }
    }
    return res;
  }

  async buscarPorUsuario(usuario) {
    const clave = String(usuario || '').trim().toLowerCase();
    if (!clave) return null;
    const lista = await this._leer();
    return lista.find((u) => u.usuario === clave) || null;
  }

  async autenticar(usuario, password) {
    const u = await this.buscarPorUsuario(usuario);
    if (!u || u.activo === false) return null;
    if (!verificarClave(password, u.passwordSalt, u.passwordHash)) return null;
    return {
      ...publico(u),
      versionHash: u.versionHash
    };
  }

  async crear(entrada, usuarioMaster = 'quillum') {
    return this._encolar(async () => {
      const lista = await this._leer();
      const usuario = String(entrada.usuario || '').trim().toLowerCase();
      if (!/^[a-z0-9._-]{2,40}$/.test(usuario)) {
        throw new UsuarioInvalido('Usuario inválido (usa 2-40 letras minúsculas, números, ., _ o -).');
      }
      if (usuario === String(usuarioMaster || 'quillum').trim().toLowerCase()) {
        throw new UsuarioInvalido('Ese nombre está reservado para el administrador principal.');
      }
      if (lista.some((u) => u.usuario === usuario)) {
        throw new UsuarioInvalido('Ya existe un usuario con ese identificador.');
      }
      const nombre = String(entrada.nombre || '').trim().slice(0, 80);
      if (nombre.length < 2) {
        throw new UsuarioInvalido('Escribe el nombre completo de la persona.');
      }
      const correo = String(entrada.correo || '').trim().toLowerCase().slice(0, 120);
      if (correo && !/^[^\s@<>()",;]{1,64}@[a-z0-9.-]{1,253}\.[a-z]{2,}$/.test(correo)) {
        throw new UsuarioInvalido('Correo electrónico no válido.');
      }
      const whatsapp = normalizarWhatsapp(entrada.whatsapp);
      const empresa = String(entrada.empresa || '').trim().slice(0, 60);
      const password = String(entrada.password || '');
      if (password.length < 6) {
        throw new UsuarioInvalido('La contraseña debe tener al menos 6 caracteres.');
      }
      const rol = entrada.rol === 'admin' ? 'admin' : 'equipo';
      const permisos = normalizarPermisos(entrada.permisos, rol);
      const appPushRules = normalizarAppPushRules(entrada.appPushRules);
      const { salt, hash } = hashClave(password);
      const ahora = new Date().toISOString();
      const nuevo = {
        id: crypto.randomUUID(),
        usuario,
        nombre,
        empresa,
        correo,
        whatsapp,
        rol,
        activo: entrada.activo !== false,
        permisos,
        appPushRules,
        passwordSalt: salt,
        passwordHash: hash,
        versionHash: crypto.randomBytes(12).toString('hex'),
        creadoEn: ahora,
        actualizadoEn: ahora
      };
      await this._guardar([...lista, nuevo]);
      return publico(nuevo);
    });
  }

  async actualizar(id, entrada) {
    return this._encolar(async () => {
      const lista = await this._leer();
      const idx = lista.findIndex((u) => u.id === id);
      if (idx === -1) return null;
      const actual = lista[idx];
      const nombre = entrada.nombre !== undefined ? String(entrada.nombre || '').trim().slice(0, 80) : actual.nombre;
      if (nombre.length < 2) {
        throw new UsuarioInvalido('Escribe el nombre completo de la persona.');
      }
      const correo = entrada.correo !== undefined ? String(entrada.correo || '').trim().toLowerCase().slice(0, 120) : (actual.correo || '');
      if (correo && !/^[^\s@<>()",;]{1,64}@[a-z0-9.-]{1,253}\.[a-z]{2,}$/.test(correo)) {
        throw new UsuarioInvalido('Correo electrónico no válido.');
      }
      const whatsapp = entrada.whatsapp !== undefined ? normalizarWhatsapp(entrada.whatsapp) : (actual.whatsapp || '');
      const empresa = entrada.empresa !== undefined ? String(entrada.empresa || '').trim().slice(0, 60) : (actual.empresa || '');
      const rol = entrada.rol !== undefined ? (entrada.rol === 'admin' ? 'admin' : 'equipo') : actual.rol;
      const activo = entrada.activo !== undefined ? Boolean(entrada.activo) : (actual.activo !== false);
      const permisos = entrada.permisos !== undefined ? normalizarPermisos(entrada.permisos, rol) : normalizarPermisos(actual.permisos, rol);
      const appPushRules = entrada.appPushRules !== undefined ? normalizarAppPushRules(entrada.appPushRules) : normalizarAppPushRules(actual.appPushRules);

      let passwordSalt = actual.passwordSalt;
      let passwordHash = actual.passwordHash;
      let versionHash = actual.versionHash;
      if (entrada.password && String(entrada.password).trim() !== '') {
        const nueva = String(entrada.password);
        if (nueva.length < 6) {
          throw new UsuarioInvalido('La nueva contraseña debe tener al menos 6 caracteres.');
        }
        const hashed = hashClave(nueva);
        passwordSalt = hashed.salt;
        passwordHash = hashed.hash;
        versionHash = crypto.randomBytes(12).toString('hex');
      } else if (activo !== actual.activo || rol !== actual.rol || JSON.stringify(permisos) !== JSON.stringify(actual.permisos)) {
        versionHash = crypto.randomBytes(12).toString('hex');
      }

      const actualizado = {
        ...actual,
        nombre,
        empresa,
        correo,
        whatsapp,
        rol,
        activo,
        permisos,
        appPushRules,
        passwordSalt,
        passwordHash,
        versionHash,
        actualizadoEn: new Date().toISOString()
      };
      const copia = [...lista];
      copia[idx] = actualizado;
      await this._guardar(copia);
      return publico(actualizado);
    });
  }

  obtenerPorIdSync(id) {
    if (!Array.isArray(this.cache)) return null;
    const u = this.cache.find((x) => x.id === id);
    return u ? { ...publico(u), versionHash: u.versionHash } : null;
  }

  async actualizarAppPushRules(id, reglas) {
    return this._encolar(async () => {
      const lista = await this._leer();
      const idx = lista.findIndex((u) => u.id === id);
      if (idx === -1) return null;
      const actualizado = { ...lista[idx], appPushRules: normalizarAppPushRules(reglas), actualizadoEn: new Date().toISOString() };
      const copia = [...lista];
      copia[idx] = actualizado;
      await this._guardar(copia);
      return publico(actualizado);
    });
  }

  async eliminar(id) {
    return this._encolar(async () => {
      const lista = await this._leer();
      const filtrada = lista.filter((u) => u.id !== id);
      if (filtrada.length === lista.length) return false;
      await this._guardar(filtrada);
      return true;
    });
  }
}

module.exports = {
  TiendaUsuarios,
  UsuarioInvalido,
  SECCIONES_DISPONIBLES,
  PERMISOS_POR_DEFECTO,
  normalizarWhatsapp
};
