const express=require('express');
const multer=require('multer');
const crypto=require('node:crypto');
const fs=require('node:fs/promises');
const path=require('node:path');
const {Cola,idValido}=require('./cola.cjs');
const {solicitud}=require('./solicitud.cjs');
const {TiendaUsuarios,UsuarioInvalido,SECCIONES_DISPONIBLES}=require('./usuarios/tienda.cjs');

const png=b=>b && b.subarray(0,8).equals(Buffer.from([137,80,78,71,13,10,26,10]));
const iguales=(a,b)=>{const x=Buffer.from(String(a)),y=Buffer.from(String(b));return x.length===y.length && crypto.timingSafeEqual(x,y);};
function limpiarError(error,env) {
  let mensaje=String(error?.message || 'No se pudo completar la solicitud.');
  for(const valor of [env.GNP_USERNAME,env.GNP_PASSWORD,env.APP_SECRET,env.APP_PASSWORD]) if(valor) mensaje=mensaje.split(valor).join('[oculto]');
  return mensaje.slice(0,1800);
}
async function crearApp({env=process.env,ejecutor}={}) {
  const app=express();app.disable('x-powered-by');app.set('trust proxy',1);
  const base=path.resolve(env.DATA_DIR || path.join(__dirname,'data'));
  await fs.mkdir(base,{recursive:true});
  const tiendaUsuarios=new TiendaUsuarios(base);
  await tiendaUsuarios._leer();
  const secreto=String(env.APP_SECRET||'');
  const secretValido=secreto.length>=32;
  const usuario=String(env.APP_USERNAME||'quillum').trim();
  const password=env.APP_PASSWORD===undefined || env.APP_PASSWORD===''?secreto:String(env.APP_PASSWORD);
  const loginValido=secretValido && /^[\p{L}\p{N}._@-]{1,80}$/u.test(usuario) && password.length>=12;
  const sesionVersion=crypto.createHmac('sha256',secreto).update(usuario+'\0'+password).digest('base64url');
  const upload=multer({storage:multer.memoryStorage(),limits:{fileSize:40*1024*1024,files:1,fields:2,fieldSize:20000}});
  const uploadLogo=multer({storage:multer.memoryStorage(),limits:{fileSize:2*1024*1024,files:1,fields:0}});
  const logoPath=path.join(base,'logo-quillum.png');
  let version=env.RAILWAY_GIT_COMMIT_SHA || '';
  try{const release=JSON.parse(await fs.readFile(path.join(__dirname,'release.json'),'utf8'));if(/^[a-f0-9]{40}$/.test(release.commit||''))version=release.commit;}catch{}
  const puedeLogo=async()=>{try{return png(await fs.readFile(logoPath));}catch{return false;}};
  const ejecutar=ejecutor || (async(job,dir)=>{
    if(job.solicitud.modalidad==='comparativo') return require('./comparativo.cjs').ejecutarComparativo(job,dir,{env,logoPath});
    let s=job.solicitud;
    const pdf=path.join(dir,'gnp.pdf');
    if(job.tipo==='gnp') s=await require('./cotizador-gnp.cjs').cotizar(s,pdf,env);
    await fs.writeFile(path.join(dir,'solicitud.json'),JSON.stringify({schemaVersion:1,solicitud:s},null,2));
    const resultado=await require('./integracion.cjs').generarDesdePdf(pdf,s,{
      baseDir:dir,logoPath,abrir:false,executablePath:env.CHROMIUM_EXECUTABLE_PATH
    });
    return {propuesta:path.relative(dir,resultado.archivo),folio:resultado.datos.folio,advertencias:resultado.datos.advertencias,monto:resultado.datos.monto,totalAnual:resultado.datos.monto.total,descuentoFamiliar:resultado.datos.monto.descuento,descuentoIncluidoEnNeta:resultado.datos.descuentoIncluidoEnNeta,niveles:resultado.datos.niveles};
  });
  const cola=new Cola(base,async(j,d)=>{
    try{return await ejecutar(j,d);}catch(e){throw new Error(limpiarError(e,env));}
  });
  const firma=p=>crypto.createHmac('sha256',secreto).update(p).digest('base64url');
  require('./hospitales-gnp.cjs').configurarAlmacen(base);
  const machotesGmm = require('./machotes-gmm.cjs');
  machotesGmm.configurarMachotes(base);
  const firebasePush = require('./firebase-push.cjs');
  firebasePush.configurarPush(base, env);
  const sesionMaster={usuario,nombre:'Administrador',empresa:'QUILLUM',rol:'admin',master:true,permisos:[...SECCIONES_DISPONIBLES],appPushRules:{activada:true,enProceso:true,emitida:true,rechazada:true,cotizaciones:true}};
  const tokenValido=rawToken=>{
    if(!secretValido || !rawToken)return null;
    const [p,sign,...extra]=String(rawToken).split('.');
    if(!p || !sign || extra.length || !iguales(sign,firma(p)))return null;
    try{
      const data=JSON.parse(Buffer.from(p,'base64url').toString());
      if(typeof data.exp!=='number' || Date.now()>=data.exp)return null;
      if(data.u && !data.master){
        const u=(tiendaUsuarios.cache || []).find(x=>x.usuario===data.u && x.activo!==false);
        if(!u || !iguales(data.v || '',u.versionHash || ''))return null;
        return {
          id:u.id,
          usuario:u.usuario,
          nombre:u.nombre,
          empresa:u.empresa || '',
          rol:u.rol==='admin'?'admin':'equipo',
          master:false,
          permisos:u.rol==='admin'?[...SECCIONES_DISPONIBLES]:u.permisos,
          appPushRules:u.appPushRules || {activada:true,enProceso:true,emitida:true,rechazada:true,cotizaciones:true}
        };
      }
      const vActual = (tiendaUsuarios.principalContacto && tiendaUsuarios.principalContacto.versionHash)
        ? tiendaUsuarios.principalContacto.versionHash
        : sesionVersion;
      return loginValido && data.v===vActual ? sesionMaster : null;
    }catch{return null;}
  };
  const cookieValida=req=>{
    const cookie=String(req.headers.cookie||'').split(';').map(s=>s.trim()).find(s=>s.startsWith('quillum='));
    return cookie ? tokenValido(cookie.slice(8)) : null;
  };
  const auth=req=>{
    const deCookie=cookieValida(req);
    if(deCookie){req.sesion=deCookie;return true;}
    const authHdr=String(req.get('Authorization')||'');
    if(secretValido && iguales(authHdr,'Bearer '+secreto)){
      req.sesion=sesionMaster;
      return true;
    }
    if(authHdr.startsWith('Bearer ')){
      const ses=tokenValido(authHdr.slice(7).trim());
      if(ses){req.sesion=ses;return true;}
    }
    return false;
  };
  const ORIGINS_APP = new Set(['https://localhost', 'http://localhost', 'capacitor://localhost']);
  app.use((req,res,next)=>{
    const origin = req.get('Origin') || '';
    if (ORIGINS_APP.has(origin)) {
      res.set({
        'Access-Control-Allow-Origin': origin,
        'Access-Control-Allow-Headers': 'Authorization, Content-Type',
        'Access-Control-Allow-Methods': 'GET, POST, PUT, PATCH, DELETE, OPTIONS',
        'Vary': 'Origin'
      });
      if (req.method === 'OPTIONS') return res.status(204).end();
    }
    res.set({'Cache-Control':'no-store','X-Content-Type-Options':'nosniff','Referrer-Policy':'same-origin','Content-Security-Policy':"default-src 'self'; script-src 'self'; style-src 'self'; img-src 'self' data:; frame-ancestors 'none'; form-action 'self'"});
    if(['POST','PUT','PATCH','DELETE'].includes(req.method) && origin) {
      let host;try{host=new URL(origin).host;}catch{return res.status(403).json({error:'Origen no permitido.'});}
      const esAppConBearer = ORIGINS_APP.has(origin) && String(req.get('Authorization')||'').startsWith('Bearer ');
      if(host!==req.get('Host') && !esAppConBearer)return res.status(403).json({error:'Origen no permitido.'});
    }
    next();
  });
  app.use(express.json({limit:'20kb'}));
  app.use(express.urlencoded({extended:false,limit:'20kb'}));
  app.get('/healthz',(req,res)=>res.json({ok:true,configurada:loginValido,version}));
  app.get('/style.css',(req,res)=>res.sendFile(path.join(__dirname,'web/style.css')));
  app.get('/favicon.svg',(req,res)=>res.type('image/svg+xml').sendFile(path.join(__dirname,'web/favicon.svg')));

  async function resolverArchivoJob(j, tipo, conFormasPago = false, disenoRaw = '', estadoHosp = '', nivelesHospRaw = '', msiRaw = '') {
    if (!j || !['gnp', 'gnp-1', 'gnp-2', 'gnp-3', 'propuesta'].includes(tipo)) return null;
    const dir = cola.carpeta(j.id);
    const numero = /^gnp-([123])$/.exec(tipo);
    const relativo = numero && j.solicitud.modalidad === 'comparativo' && Number(numero[1]) <= j.solicitud.opciones.length
      ? 'opcion-' + numero[1] + '/gnp.pdf'
      : (tipo === 'gnp' && j.solicitud.modalidad !== 'comparativo'
        ? 'gnp.pdf'
        : (tipo === 'propuesta' && j.estado === 'completada' ? j.resultado?.propuesta : null));
    if (!relativo) return null;
    let archivo = path.resolve(dir, relativo);
    if (!archivo.startsWith(dir + path.sep)) return null;
    const diseno = ['unificado', 'ejecutivo', 'visual', 'detallado'].includes(disenoRaw) ? disenoRaw : '';
    const estH = String(estadoHosp || '').trim();
    const nivH = String(nivelesHospRaw || '').trim();
    const msi = ['3', '6', '3-6'].includes(String(msiRaw || '')) ? String(msiRaw) : '';
    const customHosp = Boolean((estH && estH !== '19') || (nivH && nivH !== 'A,B,C,D'));
    const necesitaVariante = tipo === 'propuesta' && j.solicitud.modalidad !== 'comparativo' && (conFormasPago || (diseno && diseno !== 'detallado') || customHosp || msi);
    if (necesitaVariante) {
      const verifPath = archivo.replace(/\.pdf$/i, '.verificado.json');
      const hospTag = customHosp ? `-h${(estH || '19').replace(/[^a-zA-Z0-9]/g, '')}-${(nivH || 'ABCD').replace(/[^ABCDnone]/gi, '')}` : '';
      const msiTag = msi ? `-msi${msi}` : '';
      const sufijo = `${diseno && diseno !== 'detallado' ? '-' + diseno : ''}${conFormasPago ? '-fp' : ''}${hospTag}${msiTag}`;
      const varPath = archivo.replace(/\.pdf$/i, `${sufijo}.pdf`);
      try {
        await fs.access(varPath);
        archivo = varPath;
      } catch {
        try {
          const verif = JSON.parse(await fs.readFile(verifPath, 'utf8'));
          const { crearVista } = require('./integracion.cjs');
          const { generarPropuesta } = require('./propuesta.cjs');
          const hosp = require('./hospitales-gnp.cjs');
          const catalogoHospitales = estH ? await hosp.obtenerCatalogoEstado(estH).catch(() => hosp.CATALOGO_NL_BASE) : hosp.CATALOGO_NL_BASE;
          const nivelesHospitales = nivH === 'none' ? [] : (nivH ? nivH.split(',').filter((x) => ['A', 'B', 'C', 'D'].includes(x)) : ['A', 'B', 'C', 'D']);
          const nombreSalida = path.relative(path.join(dir, 'propuestas'), varPath).replace(/\.pdf$/i, '');
          await generarPropuesta(crearVista(verif, { mostrarFormasPago: conFormasPago, diseno: diseno || 'detallado', catalogoHospitales, nivelesHospitales, msi }), {
            baseDir: dir, nombreSalida, abrir: false, executablePath: env.CHROMIUM_EXECUTABLE_PATH, logoPath
          });
          archivo = varPath;
        } catch {}
      }
    }
    try { await fs.access(archivo); } catch { return null; }
    const nombreDescarga = tipo.startsWith('gnp')
      ? 'Cotizacion-GNP-' + (numero?.[1] || 'individual') + '.pdf'
      : (j.solicitud.modalidad === 'comparativo' ? 'Comparativo-QUILLUM.pdf' : `Propuesta-QUILLUM-${j.resultado.folio}.pdf`);
    return { archivo, nombreDescarga };
  }

  async function enviarCotizacionCliente(j, opts = {}) {
    const emailRaw = String(opts.email || '').trim();
    const waRaw = String(opts.whatsapp || '').trim();
    const emails = emailRaw ? emailRaw.split(/[,;]+/).map((s) => s.trim()).filter((s) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(s)) : [];
    const waNum = machotesGmm.normalizarWhatsappMx(waRaw);
    if (!emails.length && !waNum) throw new Error('Indica un correo o un WhatsApp válido (10 dígitos).');
    const formasPago = opts.formasPago === true || opts.formasPago === '1';
    const diseno = j.solicitud?.modalidad === 'comparativo' ? '' : (String(opts.diseno || 'unificado'));
    const msi = opts.msi !== undefined ? String(opts.msi) : '3';
    const urlBase = dot.firmarPdf(j.id, 'propuesta', formasPago ? '1' : '0', 7 * 86400);
    if (!urlBase) throw new Error('Falta APP_SECRET para firmar el enlace del PDF.');
    const u = new URL(urlBase);
    if (diseno) u.searchParams.set('diseno', diseno);
    if (msi) u.searchParams.set('msi', msi);
    if (opts.estadoHosp) u.searchParams.set('estadoHosp', String(opts.estadoHosp));
    if (opts.nivelesHosp) u.searchParams.set('nivelesHosp', String(opts.nivelesHosp));
    const urlPdf = u.toString();

    const r = await resumen(j);
    const primaNum = Number.isFinite(Number(r.resultado?.totalAnual))
      ? '$' + (Number(r.resultado.totalAnual) / 100).toLocaleString('es-MX', { minimumFractionDigits: 2, maximumFractionDigits: 2 })
      : 'Ver detalle en PDF';
    const vars = {
      nombre: j.solicitud?.nombre || 'Cliente',
      folio: r.resultado?.folio || 'GNP',
      prima: primaNum,
      url: urlPdf,
    };
    const m = await machotesGmm.leerMachotes();
    const asunto = machotesGmm.aplicarVariablesMachote(opts.asunto || m.correoAsunto, vars);
    const textoCorreo = machotesGmm.aplicarVariablesMachote(opts.mensaje || m.correoCuerpo, vars);
    const waTexto = machotesGmm.aplicarVariablesMachote(opts.waMensaje || m.whatsappMensaje, vars);
    const escHtml = (s) => String(s || '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
    const html = `<div style="font-family:Arial,sans-serif;max-width:600px;margin:0 auto;color:#0a3052;line-height:1.55">
      <div style="background:#0a3052;color:#fff;padding:16px 20px;border-radius:10px 10px 0 0;border-bottom:4px solid #ef8924">
        <b style="font-size:16px">QUILLUM · Seguros y Fianzas</b>
      </div>
      <div style="padding:20px;border:1px solid #dce5ed;border-top:0;border-radius:0 0 10px 10px;background:#fff">
        <p style="white-space:pre-line;margin:0 0 16px">${escHtml(textoCorreo)}</p>
        <p style="margin:16px 0 0"><a href="${escHtml(urlPdf)}" style="display:inline-block;background:#0a3052;color:#fff;padding:11px 18px;border-radius:7px;text-decoration:none;font-weight:bold">📄 Descargar Propuesta QUILLUM (PDF)</a></p>
      </div>
    </div>`;

    const avisos = require('./tramites/avisos.cjs');
    const c = avisos.canales(env);
    if (emails.length && !c.correo) throw new Error('Canal de correo no configurado en Railway.');
    if (waNum && !c.whatsapp) throw new Error('Canal de WhatsApp no configurado en Railway.');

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
    if (emails.length && directoCorreo) await avisos.enviarCorreo(env, emails, { asunto, texto: textoCorreo, html });
    if (waNum && directoWa) await avisos.enviarWhatsapp(env, waNum, waTexto);
    return { ok: true, emails, whatsapp: waNum || null, urlPdf };
  }

  const dot = require('./dot-api.cjs').registrarDot(app, {
    base, env, cola, logoPath, secretValido, secreto, resolverArchivoJob, enviarCotizacionCliente
  });
  app.get('/login',(req,res)=>auth(req)?res.redirect('/'):res.sendFile(path.join(__dirname,'web/login.html')));
  const intentos=new Map();
  app.post('/login',async (req,res)=>{
    if(!secretValido)return res.status(503).send('Configura APP_SECRET con al menos 32 caracteres en Variables de Railway.');
    if(!loginValido)return res.status(503).send('Configura APP_PASSWORD con al menos 12 caracteres y un APP_USERNAME válido en Railway.');
    const ip=req.ip || 'sin-ip';const ahora=Date.now();const t=intentos.get(ip);
    if(t && t.hasta>ahora && t.cantidad>=10)return res.status(429).send('Demasiados intentos. Espera 15 minutos.');
    const recibido=String(req.body?.usuario||(env.APP_PASSWORD?'':usuario)).trim();
    const claveRecibida=String(req.body?.clave||'');
    let payload=null;
    if(iguales(recibido,usuario) && await tiendaUsuarios.verificarClavePrincipal(claveRecibida,password,iguales)){
      const vPrincipal=await tiendaUsuarios.versionPrincipal(sesionVersion);
      payload={master:true,u:usuario,v:vPrincipal};
    } else {
      const encontrado=await tiendaUsuarios.autenticar(recibido,claveRecibida);
      if(encontrado) payload={master:false,u:encontrado.usuario,v:encontrado.versionHash};
    }
    if(!payload){
      if(!t || t.hasta<=ahora)intentos.set(ip,{cantidad:1,hasta:ahora+900000});else t.cantidad++;
      return res.status(401).send('Usuario o contraseña incorrectos. Vuelve a /login e intenta nuevamente.');
    }
    intentos.delete(ip);
    for(const [key,v] of intentos)if(v.hasta<ahora)intentos.delete(key);
    const duracion=req.body?.recordar==='si'?30*86400000:86400000;
    const token=Buffer.from(JSON.stringify({exp:Date.now()+duracion,...payload,nonce:crypto.randomBytes(12).toString('hex')})).toString('base64url');
    res.cookie('quillum',token+'.'+firma(token),{httpOnly:true,secure:env.NODE_ENV==='production',sameSite:'lax',maxAge:duracion,path:'/'});
    res.redirect('/');
  });
  app.post('/api/app/login', async (req, res) => {
    const ip = req.ip || req.socket?.remoteAddress || 'local';
    const ahora = Date.now();
    const t = intentos.get(ip);
    if (t && t.cantidad >= 10 && t.hasta > ahora) {
      return res.status(429).json({ error: 'Demasiados intentos. Espera 15 minutos.' });
    }
    const u = String(req.body?.usuario || '').trim().toLowerCase();
    const p = String(req.body?.password || '');
    let payload = null;
    let userObj = null;
    if (loginValido && iguales(u, usuario.toLowerCase()) && await tiendaUsuarios.verificarClavePrincipal(p, password, iguales)) {
      const vPrincipal = await tiendaUsuarios.versionPrincipal(sesionVersion);
      payload = { master: true, v: vPrincipal };
      const prin = await tiendaUsuarios.obtenerPrincipalContacto();
      userObj = {
        id: 'principal',
        usuario,
        nombre: prin.nombre || 'Administrador',
        rol: 'admin',
        esAdmin: true,
        permisos: [...SECCIONES_DISPONIBLES],
        appPushRules: sesionMaster.appPushRules,
      };
    } else {
      const emp = await tiendaUsuarios.autenticar(u, p);
      if (emp) {
        payload = { master: false, u: emp.usuario, v: emp.versionHash };
        userObj = {
          id: emp.id,
          usuario: emp.usuario,
          nombre: emp.nombre,
          rol: emp.rol,
          esAdmin: emp.rol === 'admin',
          permisos: emp.permisos,
          appPushRules: emp.appPushRules,
        };
      }
    }
    if (!payload) {
      if (!t || t.hasta <= ahora) intentos.set(ip, { cantidad: 1, hasta: ahora + 900000 });
      else t.cantidad++;
      return res.status(401).json({ error: 'Usuario o contraseña incorrectos.' });
    }
    intentos.delete(ip);
    const duracion = 30 * 86400000;
    const raw = Buffer.from(JSON.stringify({ exp: Date.now() + duracion, ...payload, nonce: crypto.randomBytes(12).toString('hex') })).toString('base64url');
    const token = raw + '.' + firma(raw);
    return res.json({ token, user: userObj });
  });
  app.use((req,res,next)=>auth(req)?next():req.path.startsWith('/api/')?res.status(401).json({error:'Inicia sesión.'}):res.redirect('/login'));
  app.get('/api/app/me', async (req, res) => {
    const s = req.sesion || sesionMaster;
    let live = null;
    if (!s.master && s.id) {
      live = tiendaUsuarios.obtenerPorIdSync(s.id);
    }
    const baseUser = live || s;
    const esAdmin = Boolean(s.master || baseUser.rol === 'admin');
    res.json({
      user: {
        id: baseUser.id || 'principal',
        usuario: baseUser.usuario,
        nombre: baseUser.nombre,
        rol: baseUser.rol || 'admin',
        esAdmin,
        permisos: esAdmin ? [...SECCIONES_DISPONIBLES] : (baseUser.permisos || []),
        appPushRules: baseUser.appPushRules || sesionMaster.appPushRules,
      }
    });
  });
  app.put('/api/app/notificaciones', async (req, res) => {
    const s = req.sesion || {};
    const esAdmin = Boolean(s.master || s.rol === 'admin');
    if (!esAdmin && !(s.permisos || []).includes('app-notificaciones')) {
      return res.status(403).json({ error: 'El administrador no habilitó la edición de notificaciones para tu cuenta.' });
    }
    const reglas = req.body?.reglas || {};
    if (!s.master && s.id) {
      const act = await tiendaUsuarios.actualizarAppPushRules(s.id, reglas);
      if (act) await firebasePush.actualizarReglasUsuario(act.usuario, act.appPushRules);
      return res.json({ ok: true, appPushRules: act?.appPushRules || reglas });
    }
    await firebasePush.actualizarReglasUsuario(s.usuario, reglas);
    return res.json({ ok: true, appPushRules: reglas });
  });
  app.post('/logout',(req,res)=>{res.clearCookie('quillum',{path:'/'});res.redirect('/login');});
  app.get('/',(req,res)=>res.sendFile(path.join(__dirname,'web/index.html')));
  app.get('/app.js',(req,res)=>res.sendFile(path.join(__dirname,'web/app.js')));
  app.get('/api/config',async(req,res)=>res.json({
    logo:await puedeLogo(),gnpConfigurado:Boolean(env.GNP_USERNAME && env.GNP_PASSWORD),
    deducibles:['21000','32000','45000','56000','68000','87000','111000','128000','175000','233000'],tabuladores:['A','B','C','D'],accesos:['Esencial','Amplio'],
    nota:'Las opciones disponibles se validan en GNP al cotizar. WhatsApp todavía no está conectado.'
  }));
  app.get('/navegacion.js',(req,res)=>res.sendFile(path.join(__dirname,'web/navegacion.js')));
  app.get('/retiro.js',(req,res)=>res.sendFile(path.join(__dirname,'web/retiro.js')));
  require('./retiro/rutas.cjs').registrar(app,{limpiarError,env,base});
  require('./ppr/rutas.cjs').registrar(app,{limpiarError,env,base});
  require('./trasciende/rutas.cjs').registrar(app,{limpiarError,env,base});
  require('./autos/rutas.cjs').registrar(app,{limpiarError,env,base});
  app.get('/tramites.js',(req,res)=>res.sendFile(path.join(__dirname,'web/tramites.js')));
  dot.registrarRutasProtegidasDot();
  app.get('/autos.js',(req,res)=>res.sendFile(path.join(__dirname,'web/autos.js')));
  app.get('/usuarios.js',(req,res)=>res.sendFile(path.join(__dirname,'web/usuarios.js')));
  app.get('/api/sesion',(req,res)=>res.json(req.sesion || sesionMaster));
  const soloAdmin=(req,res,next)=>{
    const s=req.sesion;
    if(s && (s.rol==='admin' || s.master || (s.permisos || []).includes('usuarios')))return next();
    return res.status(403).json({error:'Solo el administrador puede gestionar usuarios.'});
  };
  app.get('/api/equipo-contactos',async(req,res)=>{
    const s=req.sesion;
    if(s && s.rol!=='admin' && !s.master && !(s.permisos || []).includes('tramites') && !(s.permisos || []).includes('usuarios')){
      return res.status(403).json({error:'No tienes permiso para ver contactos de trámites.'});
    }
    res.json({contactos:await tiendaUsuarios.contactosActivos({usuarioPrincipal:usuario})});
  });
  app.get('/api/usuarios',soloAdmin,async(req,res)=>{
    const p=await tiendaUsuarios.obtenerPrincipalContacto();
    res.json({
      principal:{usuario,...p,rol:'admin',master:true},
      usuarios:await tiendaUsuarios.listar(),
      secciones:SECCIONES_DISPONIBLES
    });
  });
  app.put('/api/usuarios/principal',soloAdmin,async(req,res)=>{
    try{
      const p=await tiendaUsuarios.actualizarPrincipalContacto(req.body || {});
      if(req.sesion && req.sesion.master){
        const vPrincipal=await tiendaUsuarios.versionPrincipal(sesionVersion);
        const token=Buffer.from(JSON.stringify({exp:Date.now()+30*86400000,master:true,u:usuario,v:vPrincipal,nonce:crypto.randomBytes(12).toString('hex')})).toString('base64url');
        res.cookie('quillum',token+'.'+firma(token),{httpOnly:true,secure:env.NODE_ENV==='production',sameSite:'lax',maxAge:30*86400000,path:'/'});
      }
      res.json({principal:{usuario,...p,rol:'admin',master:true}});
    }catch(error){
      if(error instanceof UsuarioInvalido)return res.status(400).json({error:error.message});
      throw error;
    }
  });
  app.post('/api/usuarios',soloAdmin,async(req,res)=>{
    try{
      const creado=await tiendaUsuarios.crear(req.body || {},usuario);
      res.status(201).json({usuario:creado});
    }catch(error){
      if(error instanceof UsuarioInvalido)return res.status(400).json({error:error.message});
      throw error;
    }
  });
  app.put('/api/usuarios/:id',soloAdmin,async(req,res)=>{
    try{
      const actualizado=await tiendaUsuarios.actualizar(req.params.id,req.body || {});
      if(!actualizado)return res.status(404).json({error:'Usuario no encontrado.'});
      await firebasePush.actualizarReglasUsuario(actualizado.usuario, actualizado.appPushRules).catch(()=>{});
      res.json({usuario:actualizado});
    }catch(error){
      if(error instanceof UsuarioInvalido)return res.status(400).json({error:error.message});
      throw error;
    }
  });
  app.delete('/api/usuarios/:id',soloAdmin,async(req,res)=>{
    const ok=await tiendaUsuarios.eliminar(req.params.id);
    if(!ok)return res.status(404).json({error:'Usuario no encontrado.'});
    res.status(204).end();
  });
  require('./tramites/rutas.cjs').registrar(app,{env,base,tiendaUsuarios});
  firebasePush.registrarRutasPush(app, auth);
  app.post('/api/logo',uploadLogo.single('logo'),async(req,res)=>{
    if(!png(req.file?.buffer))return res.status(400).json({error:'Adjunta tu logo como PNG real, de hasta 2 MB.'});
    const temp=logoPath+'.'+crypto.randomUUID();await fs.writeFile(temp,req.file.buffer);await fs.rename(temp,logoPath);res.json({ok:true});
  });
  const historial=new Map();
  async function resumen(j) {
    let resultado=j.resultado?{...j.resultado}:undefined;
    // Leer los datos verificados de propuestas anteriores, sin regenerarlas ni modificarlas.
    if(j.estado==='completada' && resultado?.propuesta && (resultado.totalAnual===undefined || !resultado.monto)) {
      const clave=j.id+':'+resultado.propuesta;
      let datos=historial.get(clave);
      if(!datos) {
        const dir=cola.carpeta(j.id);
        const archivo=path.resolve(dir,resultado.propuesta.replace(/\.pdf$/i,'.verificado.json'));
        if(archivo.startsWith(dir+path.sep)) {
          try{const d=JSON.parse(await fs.readFile(archivo,'utf8'));if(d.folio===resultado.folio && Number.isSafeInteger(d.monto?.total) && d.monto.total>=0){datos=d;historial.set(clave,d);}}catch{}
        }
      }
      if(datos) resultado={...resultado,monto:datos.monto,totalAnual:datos.monto.total,descuentoFamiliar:datos.monto.descuento,descuentoIncluidoEnNeta:datos.descuentoIncluidoEnNeta,niveles:datos.niveles};
    }
    if(resultado?.monto && !resultado.formasPago) {
      resultado.formasPago=require('./propuesta.cjs').calcularFormasPago(resultado.monto);
    }
    if(j.estado==='completada' && resultado?.propuesta) {
      resultado.downloadUrls={
        propuestaQuillum:dot.firmarPdf(j.id,'propuesta','0'),
        propuestaQuillumConFormasPago:j.solicitud?.modalidad!=='comparativo'?dot.firmarPdf(j.id,'propuesta','1'):null,
        gnpOriginal:j.solicitud?.modalidad!=='comparativo'?dot.firmarPdf(j.id,'gnp','0'):null
      };
    }
    return {id:j.id,estado:j.estado,nombre:j.solicitud.nombre,tipo:j.tipo,creadaEn:j.creadaEn,iniciadaEn:j.iniciadaEn,terminadaEn:j.terminadaEn,error:j.error,solicitud:j.solicitud,resultado};
  }
  app.get('/api/jobs',async(req,res)=>{
    const q=String(req.query.q||'').trim().toLocaleLowerCase('es-MX').slice(0,120);
    const estado=String(req.query.estado||'');
    if(estado && !['pendiente','procesando','completada','error'].includes(estado))return res.status(400).json({error:'Estado inválido.'});
    const completo=[...cola.jobs.values()].sort((a,b)=>b.creadaEn.localeCompare(a.creadaEn)||b.id.localeCompare(a.id));
    const filtrado=completo.filter(j=>(!estado || j.estado===estado) && (!q || [j.solicitud.nombre,j.resultado?.folio,j.solicitud.cp].some(v=>String(v||'').toLocaleLowerCase('es-MX').includes(q))));
    // Mantener el formato anterior para clientes que no soliciten paginación.
    if(req.query.page===undefined)return res.json(await Promise.all(filtrado.slice(0,30).map(resumen)));
    const page=Number(req.query.page), limite=Math.min(50,Math.max(5,Number(req.query.limit)||10));
    if(!Number.isSafeInteger(page) || page<1 || page>1000000)return res.status(400).json({error:'Página inválida.'});
    res.json({items:await Promise.all(filtrado.slice((page-1)*limite,page*limite).map(resumen)),total:filtrado.length,page,pages:Math.max(1,Math.ceil(filtrado.length/limite))});
  });
  app.get('/api/jobs/:id',async(req,res)=>{
    const j=cola.jobs.get(req.params.id);if(!j)return res.status(404).json({error:'Solicitud no encontrada.'});res.json(await resumen(j));
  });
  async function crear(req,res,tipo,pdf) {
    if(!await puedeLogo())return res.status(409).json({error:'Carga primero el logo de QUILLUM.'});
    if(tipo==='gnp' && (!env.GNP_USERNAME || !env.GNP_PASSWORD))return res.status(409).json({error:'Faltan las credenciales de GNP en Variables de Railway.'});
    let s;
    try{s=solicitud(tipo==='pdf'?JSON.parse(req.body.solicitud):req.body);}catch(e){return res.status(400).json({error:limpiarError(e,env)});}
    if(tipo==='pdf' && s.modalidad==='comparativo')return res.status(400).json({error:'El comparativo requiere cotizar en GNP; un solo PDF no contiene las otras opciones.'});
    const key=req.get('Idempotency-Key');
    if(key && !/^[A-Za-z0-9_-]{1,100}$/.test(key))return res.status(400).json({error:'Identificador de solicitud inválido.'});
    try{const j=await cola.crear(s,tipo,pdf,key);res.status(202).json(await resumen(j));}catch(e){res.status(409).json({error:limpiarError(e,env)});}
  }
  app.post('/api/jobs',(req,res)=>crear(req,res,'gnp'));
  app.post('/api/pdf',upload.single('pdf'),(req,res)=>{
    if(!req.file?.buffer.subarray(0,5).equals(Buffer.from('%PDF-')))return res.status(400).json({error:'Adjunta un PDF de GNP válido.'});
    return crear(req,res,'pdf',req.file.buffer);
  });
  app.get('/api/gmm/machotes',async(req,res)=>{res.json(await machotesGmm.leerMachotes());});
  app.put('/api/gmm/machotes',async(req,res)=>{res.json(await machotesGmm.guardarMachotes(req.body||{}));});
  app.post('/api/jobs/:id/enviar',async(req,res)=>{
    const j=cola.jobs.get(req.params.id);
    if(!idValido(req.params.id)||!j)return res.status(404).json({error:'Solicitud no encontrada.'});
    if(j.estado!=='completada')return res.status(409).json({error:'La cotización aún no está completada.'});
    try{res.json(await enviarCotizacionCliente(j,req.body||{}));}
    catch(e){res.status(400).json({error:limpiarError(e,env)});}
  });
  app.post('/api/jobs/:id/retry',async(req,res)=>{
    try{res.status(202).json(await resumen(await cola.reintentar(req.params.id)));}catch(e){res.status(409).json({error:limpiarError(e,env)});}
  });
  app.delete('/api/jobs/:id',async(req,res)=>{
    if(req.body?.confirmar!==true)return res.status(400).json({error:'Confirma la eliminación de la solicitud y de sus archivos.'});
    if(!cola.jobs.has(req.params.id))return res.status(404).json({error:'Solicitud no encontrada.'});
    try{
      const resultado=await cola.eliminar(req.params.id);
      for(const key of historial.keys())if(key.startsWith(req.params.id+':'))historial.delete(key);
      res.json(resultado);
    }catch(e){res.status(409).json({error:limpiarError(e,env)});}
  });
  app.get('/api/hospitales-gnp',async(req,res)=>{
    const hosp=require('./hospitales-gnp.cjs');
    const estado=String(req.query.estado||'19');
    const refreshRaw=String(req.query.refresh||'0');
    try{
      if(refreshRaw==='all'){
        const resumen=await hosp.actualizarTodosGuardados();
        const cat=await hosp.obtenerCatalogoEstado(estado,{refresh:false});
        return res.json({...cat,estados:hosp.ESTADOS_GNP,guardados:hosp.estadosGuardados(),aviso:'Actualizados '+resumen.actualizados.length+' estados guardados'});
      }
      const cat=await hosp.obtenerCatalogoEstado(estado,{refresh:refreshRaw==='1'});
      res.json({...cat,estados:hosp.ESTADOS_GNP,guardados:hosp.estadosGuardados()});
    }catch(e){
      res.json({...hosp.CATALOGO_NL_BASE,estados:hosp.ESTADOS_GNP,guardados:hosp.estadosGuardados(),aviso:'Usando catálogo base NL: '+e.message});
    }
  });
  app.get('/api/hospitales-gnp/pdf',async(req,res)=>{
    const hosp=require('./hospitales-gnp.cjs');
    const { generarPdfHospitales }=require('./hospitales-pdf.cjs');
    const estado=String(req.query.estado||'19');
    try{
      const cat=await hosp.obtenerCatalogoEstado(estado,{refresh:req.query.refresh==='1'});
      const pdfBuf=await generarPdfHospitales(cat,{logoPath,executablePath:env.CHROMIUM_EXECUTABLE_PATH});
      const nombre=`Hospitales-GNP-${String(cat.estado||'Estado').replace(/\s+/g,'-')}.pdf`;
      res.setHeader('Content-Type','application/pdf');
      res.setHeader('Content-Disposition',`attachment; filename="${nombre}"`);
      res.send(pdfBuf);
    }catch(e){
      res.status(500).json({error:'No se pudo generar el PDF de hospitales: '+e.message});
    }
  });
  app.get('/api/jobs/:id/files/:tipo',async(req,res)=>{
    const {id,tipo}=req.params;const j=cola.jobs.get(id);
    if(!idValido(id) || !j)return res.status(404).json({error:'Archivo no encontrado.'});
    const resuelto=await resolverArchivoJob(j,tipo,req.query.formasPago==='1',String(req.query.diseno||''),String(req.query.estadoHosp||''),String(req.query.nivelesHosp||''),String(req.query.msi||''));
    if(!resuelto)return res.status(404).json({error:'El documento aún no está disponible.'});
    res.download(resuelto.archivo,resuelto.nombreDescarga);
  });
  app.use((error,req,res,next)=>{
    if(res.headersSent)return next(error);
    const status=error instanceof multer.MulterError?400:error.status===400?400:500;
    res.status(status).json({error:status===400?'Revisa el archivo (PDF hasta 40 MB; logo hasta 2 MB) y los datos enviados.':'No se pudo completar la solicitud.'});
  });
  await cola.iniciar();
  return {app,cola};
}
if(require.main===module) {
  crearApp().then(({app,cola})=>{
    const port=Number(process.env.PORT || 3000);
    const servidor=app.listen(port,'0.0.0.0',()=>console.log('QUILLUM escuchando en el puerto',port));
    process.on('SIGTERM',()=>{cola.cerrada=true;servidor.close();});
  }).catch(()=>{console.error('No se pudo iniciar el servicio. Revisa DATA_DIR y sus permisos.');process.exitCode=1;});
}
module.exports={crearApp,limpiarError};
