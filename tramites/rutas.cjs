const fs=require('node:fs/promises');
const path=require('node:path');
const {randomUUID}=require('node:crypto');
const {consultar,ConsultaIncompleta}=require('./portal.cjs');
const {crearVigilancias}=require('./vigilancias.cjs');
const {ReglaInvalida,fechaHaceDias}=require('./reglas.cjs');

function registrarVigilancias(app,{env,base,leer,enviar,programar}) {
  const vigilancias=crearVigilancias({env,base,leer:leer || require('./lector.cjs').leerSecciones,...(enviar?{enviar}:{})});
  if(programar)vigilancias.iniciar();
  const manejar=fn=>async(req,res,next)=>{
    try {await fn(req,res);}
    catch(error){
      if(error instanceof ReglaInvalida)return res.status(400).json({error:error.message});
      next(error);
    }
  };
  app.get('/tramites.css',(req,res)=>res.sendFile(path.join(__dirname,'../web/tramites.css')));
  app.get('/api/tramites/vigilancias',manejar(async(req,res)=>res.json(await vigilancias.listar())));
  app.post('/api/tramites/vigilancias',manejar(async(req,res)=>res.status(201).json(await vigilancias.crear(req.body))));
  app.put('/api/tramites/vigilancias/:id',manejar(async(req,res)=>{
    const regla=await vigilancias.actualizar(req.params.id,req.body);
    regla?res.json(regla):res.status(404).json({error:'La regla no existe.'});
  }));
  app.delete('/api/tramites/vigilancias/avisos',manejar(async(req,res)=>{await vigilancias.limpiarAvisos();res.sendStatus(204);}));
  app.delete('/api/tramites/vigilancias/:id',manejar(async(req,res)=>{
    (await vigilancias.eliminar(req.params.id))?res.sendStatus(204):res.status(404).json({error:'La regla no existe.'});
  }));
  app.get('/api/tramites/vigilancias/captura-error',(req,res)=>{
    res.set('Cache-Control','no-store');
    res.sendFile(vigilancias.captura,error=>{if(error && !res.headersSent)res.status(404).json({error:'No hay captura de error.'});});
  });
  app.get('/api/tramites/vigilancias/:id/tramites',manejar(async(req,res)=>res.json(await vigilancias.tramites(req.params.id))));
  app.post('/api/tramites/vigilancias/:id/ejecutar',manejar(async(req,res)=>{
    if(!env.GNP_USERNAME || !env.GNP_PASSWORD)return res.status(503).json({error:'La consulta requiere las credenciales de GNP en Railway.'});
    const r=await vigilancias.ejecutarAhora(req.params.id);
    if(r===null)return res.status(404).json({error:'La regla no existe.'});
    if(r===false)return res.status(409).json({error:'Ya hay una revisión en curso. Intenta en unos minutos.'});
    res.sendStatus(202);
  }));
  return vigilancias;
}

function registrar(app,{env,base,consultarPortal=consultar,leerPortal,enviarAviso,programar=env.NODE_ENV==='production'}) {
  registrarVigilancias(app,{env,base,leer:leerPortal,enviar:enviarAviso,programar});
  const archivo=path.join(base,'tramites-gnp.json');
  const configurado=Boolean(env.GNP_USERNAME && env.GNP_PASSWORD);
  let enCurso=false;
  let error=null;
  let exploracion=[];
  let vistaPrevia=null;
  let caducidadVista;

  async function actualizar(modo) {
    try {
      const resultado=await consultarPortal(env,paso=>exploracion.push(paso),modo);
      if(modo==='vista'){
        const vista={...resultado,exploracion,consultadoEn:new Date().toISOString()};
        vistaPrevia=vista;
        caducidadVista=setTimeout(()=>{vistaPrevia=null;},10*60*1000).unref();
        return;
      }
      const instantanea={...resultado,exploracion,consultadoEn:new Date().toISOString()};
      const temporal=archivo+'.'+randomUUID()+'.tmp';
      try {
        await fs.writeFile(temporal,JSON.stringify(instantanea),{mode:0o600});
        await fs.rename(temporal,archivo);
      } finally {
        await fs.rm(temporal,{force:true});
      }
    } catch(causa) {
      error=causa instanceof ConsultaIncompleta?causa.message:'No se pudo consultar GNP o guardar el resultado.';
    } finally {enCurso=false;}
  }

  app.get('/api/tramites',async(req,res)=>{
    let ultimaConsulta=null;
    try {ultimaConsulta=JSON.parse(await fs.readFile(archivo,'utf8'));}
    catch(causa) {if(causa.code!=='ENOENT')throw causa;}
    res.json({configurado,enCurso,error,exploracion:enCurso || error ? exploracion : vistaPrevia?.exploracion || ultimaConsulta?.exploracion || [],ultimaConsulta,vistaPrevia});
  });
  function iniciar(modo,res) {
    if(!configurado)return res.status(503).json({error:'La consulta requiere las credenciales de GNP en Railway.'});
    if(modo==='reporte' && !vistaPrevia)return res.status(409).json({error:'Abre primero la vista previa de la tabla en GNP.'});
    if(!enCurso) {
      enCurso=true;
      error=null;
      exploracion=[];
      if(modo==='vista'){
        clearTimeout(caducidadVista);
        vistaPrevia=null;
      }
      void actualizar(modo);
    }
    res.sendStatus(202);
  }
  app.post('/api/tramites/vista',(req,res)=>iniciar('vista',res));
  app.post('/api/tramites/actualizar',(req,res)=>iniciar('reporte',res));

  const archivoSnapshot=path.join(base,'tramites-snapshot.json');
  let syncEnCurso=false;
  let syncError=null;
  let syncProgreso=[];
  let syncSnapshot=null;

  async function cargarSnapshot() {
    if(syncSnapshot)return syncSnapshot;
    try {syncSnapshot=JSON.parse(await fs.readFile(archivoSnapshot,'utf8'));}
    catch(e){if(e.code!=='ENOENT')throw e;}
    return syncSnapshot;
  }

  async function ejecutarSync(seccionesSolicitadas=['gmm_dinamica','gmm','vida'],fechaDesde='',conObservaciones=true,soloPortal=false) {
    try {
      const leer=leerPortal || require('./lector.cjs').leerSecciones;
      const diasDefecto=soloPortal?30:15;
      const desdeEfectivo=String(fechaDesde || '').trim() || fechaHaceDias(diasDefecto,env.AVISOS_ZONA_HORARIA || 'America/Monterrey');
      const pedidos={};
      for(const sec of seccionesSolicitadas){
        if(sec==='gmm_dinamica' || sec==='vida' || sec==='gmm'){
          pedidos[sec]={
            fechaDesde:desdeEfectivo,
            observaciones:Boolean(conObservaciones && (sec==='gmm_dinamica' || sec==='gmm' || sec==='vida')),
            soloPortal:Boolean(soloPortal)
          };
        }
      }
      if(!Object.keys(pedidos).length){
        pedidos.gmm_dinamica={fechaDesde:desdeEfectivo,observaciones:Boolean(conObservaciones),soloPortal:Boolean(soloPortal)};
        pedidos.gmm={fechaDesde:desdeEfectivo,observaciones:Boolean(conObservaciones),soloPortal:Boolean(soloPortal)};
        pedidos.vida={fechaDesde:desdeEfectivo,observaciones:Boolean(conObservaciones),soloPortal:Boolean(soloPortal)};
      }
      const resultado=await leer(env,pedidos,paso=>syncProgreso.push(paso),{captura:path.join(base,'tramites-sync-error.png')});
      const consultadoEn=new Date().toISOString();
      const previo=await cargarSnapshot().catch(()=>null);
      const seccionesCombinadas={...(previo?.secciones || {}),...resultado};
      const nuevo={consultadoEn,secciones:seccionesCombinadas};
      syncSnapshot=nuevo;
      const temporal=archivoSnapshot+'.'+randomUUID()+'.tmp';
      try {
        await fs.writeFile(temporal,JSON.stringify(nuevo),{mode:0o600});
        await fs.rename(temporal,archivoSnapshot);
      } finally {
        await fs.rm(temporal,{force:true});
      }
      const webhookUrl=env.PORTAL_WEBHOOK_URL || ((env.PORTAL_BASE_URL || 'https://portal.quillum.com').replace(/\/$/,'')+'/api/solicitudes.php?action=gnp_webhook');
      const webhookSecret=env.PORTAL_WEBHOOK_SECRET || env.APP_SECRET || '';
      if(webhookUrl){
        const rWeb=await fetch(webhookUrl,{
          method:'POST',
          headers:{'Content-Type':'application/json',...(webhookSecret?{Authorization:'Bearer '+webhookSecret,'X-Cotizador-Secret':webhookSecret}:{})},
          body:JSON.stringify({secret:webhookSecret,consultadoEn,secciones:seccionesCombinadas}),
          signal:AbortSignal.timeout(45000)
        }).catch(e=>({ok:false,status:0,err:e?.message}));
        if(rWeb && !rWeb.ok)console.warn('Webhook Portal GNP falló:',rWeb.status || rWeb.err);
      }
    } catch(causa) {
      syncError=causa instanceof ConsultaIncompleta?causa.message:'No se pudo sincronizar con GNP.';
      console.warn('Sync GNP falló:',syncError);
    } finally {syncEnCurso=false;}
  }

  app.get('/api/tramites/snapshot',async(req,res)=>{
    const snap=await cargarSnapshot();
    res.json({configurado,enCurso:syncEnCurso,error:syncError,progreso:syncProgreso,snapshot:snap});
  });

  app.get('/api/tramites/sincronizar/captura-error',(req,res)=>{
    res.set('Cache-Control','no-store');
    res.sendFile(path.join(base,'tramites-sync-error.png'),error=>{if(error && !res.headersSent)res.status(404).json({error:'No hay captura de error de sincronización.'});});
  });

  app.post('/api/tramites/sincronizar',(req,res)=>{
    if(!configurado)return res.status(503).json({error:'La consulta requiere las credenciales de GNP en Railway.'});
    if(syncEnCurso)return res.status(409).json({error:'Ya hay una sincronización en curso.'});
    const body=req.body || {};
    const secciones=Array.isArray(body.secciones) && body.secciones.length?body.secciones:['gmm_dinamica','gmm','vida'];
    const fechaDesde=typeof body.fechaDesde==='string'?body.fechaDesde:'';
    const conObservaciones=body.observaciones!==false;
    const soloPortal=Boolean(body.soloPortal);
    syncEnCurso=true;
    syncError=null;
    syncProgreso=[];
    void ejecutarSync(secciones,fechaDesde,conObservaciones,soloPortal);
    res.status(202).json({ok:true,enCurso:true});
  });

  // Programador automático para solicitudes nuevas de portal.quillum.com (Día 1: 4h, Día 2: 2h hábiles, Día 3+: 1h hábiles)
  if(programar && configurado && env.APP_SECRET){
    const {partesLocales}=require('./reglas.cjs');
    const zona=env.AVISOS_ZONA_HORARIA || 'America/Monterrey';
    const portalBase=(env.PORTAL_BASE_URL || 'https://portal.quillum.com').replace(/\/$/,'');
    let ultimoAutoSync=0;
    let reintentoPendienteEn=0;
    let fallosConsecutivos=0;
    const revisarPendientesPortal=async()=>{
      if(syncEnCurso)return;
      const {dia,hora}=partesLocales(new Date(),zona);
      try {
        if(!ultimoAutoSync){
          const snap=await cargarSnapshot().catch(()=>null);
          if(snap?.consultadoEn){
            const ts=Date.parse(snap.consultadoEn);
            if(!Number.isNaN(ts))ultimoAutoSync=ts;
          }
        }
        const res=await fetch(portalBase+'/api/solicitudes.php?action=gnp_auto_schedule',{
          headers:{Authorization:'Bearer '+env.APP_SECRET,'X-Cotizador-Secret':env.APP_SECRET,Accept:'application/json'},
          signal:AbortSignal.timeout(12000)
        });
        if(!res.ok){console.warn('Auto-sync Portal GNP HTTP',res.status);return;}
        const data=await res.json();
        const sched=data?.schedule || {};
        const intervalMin=Math.max(30,Number(data?.interval_minutes || sched.freq_min || 240));
        const ramos=String(sched.ramos || 'ambos');
        const seccionesSync=ramos==='gmm'?['gmm_dinamica','gmm']:(ramos==='vida'?['vida']:['gmm_dinamica','gmm','vida']);
        const fechaDesde=String(sched.fecha_desde || '').trim() || fechaHaceDias(30,zona);
        const lvDesde=sched.lv_desde || '08:00';
        const lvHasta=sched.lv_hasta || '20:00';
        const sabActivo=sched.sabado!==false;
        const sabDesde=sched.sab_desde || '08:00';
        const sabHasta=sched.sab_hasta || '14:00';
        const enHorarioHabil=(dia>=1 && dia<=5 && hora>=lvDesde && hora<lvHasta) ||
          (sabActivo && dia===6 && hora>=sabDesde && hora<sabHasta);
        if(!enHorarioHabil)return;
        const ahora=Date.now();
        const tocaPorReintento=reintentoPendienteEn>0 && ahora>=reintentoPendienteEn;
        const tocaPorFrecuencia=(ahora-ultimoAutoSync)>=intervalMin*60000;
        if(!tocaPorReintento && !tocaPorFrecuencia)return;
        console.log('Auto-sync Portal GNP ejecutando ('+ramos+', '+(tocaPorReintento?'reintento':'cada '+intervalMin+' min')+', desde '+fechaDesde+')');
        syncEnCurso=true;
        syncError=null;
        syncProgreso=[];
        await ejecutarSync(seccionesSync,fechaDesde,true,true);
        if(syncError){
          fallosConsecutivos++;
          const backoffMin=Math.min(120,30*(2**(fallosConsecutivos-1)));
          reintentoPendienteEn=Date.now()+backoffMin*60000;
          console.warn(`Auto-sync Portal GNP reprogramado en ${backoffMin} min por error:`,syncError);
        }else{
          fallosConsecutivos=0;
          ultimoAutoSync=Date.now();
          reintentoPendienteEn=0;
        }
      } catch(e) {
        fallosConsecutivos++;
        const backoffMin=Math.min(120,30*(2**(fallosConsecutivos-1)));
        reintentoPendienteEn=Date.now()+backoffMin*60000;
        console.warn(`Auto-sync Portal GNP error (reintento en ${backoffMin} min):`,e?.message || e);
      }
    };
    setTimeout(()=>{void revisarPendientesPortal();},60*1000).unref?.();
    const timer=setInterval(()=>{void revisarPendientesPortal();},2*60*1000);
    timer.unref?.();
  }
}
module.exports={registrar};
