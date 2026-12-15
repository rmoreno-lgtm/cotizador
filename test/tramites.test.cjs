const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs/promises');
const os=require('node:os');
const path=require('node:path');
const express=require('express');
const {crearApp}=require('../server.cjs');
const {registrar}=require('../tramites/rutas.cjs');
const {ConsultaIncompleta}=require('../tramites/portal.cjs');

test('Trámites exige autenticación y usa la configuración de GNP existente',async t=>{
  const dir=await fs.mkdtemp(path.join(os.tmpdir(),'quillum-tramites-'));
  t.after(()=>fs.rm(dir,{recursive:true,force:true}));
  const clave='clave-local-de-pruebas-de-tramites';
  const {app}=await crearApp({env:{APP_SECRET:clave,DATA_DIR:dir}});
  const server=await escuchar(app,t);
  assert.equal((await fetch(server+'/api/tramites')).status,401);
  const headers={Authorization:'Bearer '+clave};
  assert.deepEqual(await (await fetch(server+'/api/tramites',{headers})).json(),{
    configurado:false,enCurso:false,error:null,exploracion:[],ultimaConsulta:null,vistaPrevia:null
  });
  assert.equal((await fetch(server+'/api/tramites/actualizar',{method:'POST',headers})).status,503);
});

async function escuchar(app,t) {
  const server=app.listen(0,'127.0.0.1');
  await new Promise(resolve=>server.once('listening',resolve));
  t.after(()=>new Promise(resolve=>server.close(resolve)));
  return 'http://127.0.0.1:'+server.address().port;
}

test('consolida actualizaciones simultáneas y conserva el último resultado tras un fallo',async t=>{
  const dir=await fs.mkdtemp(path.join(os.tmpdir(),'quillum-tramites-'));
  t.after(()=>fs.rm(dir,{recursive:true,force:true}));
  const app=express();
  let consultas=0;
  let completar;
  const muestra={columnas:['Folio','Estado','Columna adicional'],filas:[['A-1','En proceso','Sintético'],['A-2','Cerrado','Sintético']]};
  const esperado={tramites:[{folio:'A-1',estado:'En proceso'}],paginas:1};
  registrar(app,{base:dir,env:{GNP_USERNAME:'prueba',GNP_PASSWORD:'prueba'},consultarPortal:async(env,paso,modo)=>{
    paso('Servicios asistidos');
    if(modo==='vista')return muestra;
    consultas++;
    if(consultas>1)throw new ConsultaIncompleta('La tabla cambió.');
    return await new Promise(resolve=>{completar=resolve;});
  }});
  const base=await escuchar(app,t);
  const actualizar=()=>fetch(base+'/api/tramites/actualizar',{method:'POST'});
  const estado=async()=>await (await fetch(base+'/api/tramites')).json();
  assert.equal((await actualizar()).status,409);
  assert.equal((await fetch(base+'/api/tramites/vista',{method:'POST'})).status,202);
  const previa=await estado();
  assert.deepEqual(previa.vistaPrevia.filas,muestra.filas);
  assert.equal(previa.ultimaConsulta,null);
  await assert.rejects(fs.access(path.join(dir,'tramites-gnp.json')),{code:'ENOENT'});
  assert.deepEqual((await Promise.all([actualizar(),actualizar()])).map(r=>r.status),[202,202]);
  assert.equal(consultas,1);
  assert.equal((await estado()).enCurso,true);
  completar(esperado);
  let resultado=await estado();
  for(let i=0;i<50 && resultado.enCurso;i++) {
    await new Promise(r=>setTimeout(r,10));
    resultado=await estado();
  }
  assert.equal(resultado.enCurso,false);
  assert.deepEqual(resultado.ultimaConsulta.tramites,esperado.tramites);
  assert.equal(await actualizar().then(r=>r.status),202);
  const fallo=await estado();
  assert.equal(fallo.error,'La tabla cambió.');
  assert.deepEqual(fallo.ultimaConsulta,resultado.ultimaConsulta);
  assert.deepEqual(fallo.exploracion,['Servicios asistidos']);
});

test('/api/dot/tramites excluye En Registro por defecto y deduplica GMM Digital abierto si ya se emitió en Asistidos',async t=>{
  const dir=await fs.mkdtemp(path.join(os.tmpdir(),'quillum-dot-tramites-'));
  t.after(()=>fs.rm(dir,{recursive:true,force:true}));
  await fs.writeFile(path.join(dir,'tramites-snapshot.json'),JSON.stringify({
    consultadoEn:'2026-12-14T15:00:00.000Z',
    secciones:{
      gmm_dinamica:{
        ok:true,
        tramites:[
          {ot:'OT-DIG-1',numeroSolicitud:'SOL-100',contratante:'GUSTAVO MILLAN PEREZ',estatus:'EN PROCESO',fechaRegistro:'2026-12-01'},
          {ot:'OT-DIG-2',numeroSolicitud:'SOL-200',contratante:'ANA LOPEZ',estatus:'EN REGISTRO',fechaRegistro:'2026-12-10'},
          {ot:'OT-DIG-3',numeroSolicitud:'SOL-300',contratante:'CARLOS RUIZ',estatus:'ACTIVADA',fechaRegistro:'2026-12-11'}
        ]
      },
      gmm:{
        ok:true,
        tramites:[
          {ot:'OT-ASI-1',contratante:'MILLAN PEREZ GUSTAVO',estatus:'Terminada',fechaRegistro:'2026-12-05',poliza:'12345'},
          {ot:'OT-ASI-2',contratante:'VERONICA ELIAS DELGADO',estatus:'En Registro',fechaRegistro:'2026-12-14'}
        ]
      }
    }
  }));
  const clave='clave-local-de-pruebas-de-dot-tramites';
  const {app}=await crearApp({env:{APP_SECRET:clave,DATA_DIR:dir}});
  const server=await escuchar(app,t);
  const headers={Authorization:'Bearer '+clave};

  const resTodos=await (await fetch(server+'/api/dot/tramites?seccion=todas&estatus=todos',{headers})).json();
  assert.deepEqual(resTodos.secciones.gmm_dinamica.tramites.map(x=>x.ot),['OT-DIG-3']);
  assert.deepEqual(resTodos.secciones.gmm.tramites.map(x=>x.ot),['OT-ASI-1']);

  const resReg=await (await fetch(server+'/api/dot/tramites?seccion=gmm&estatus=registro',{headers})).json();
  assert.deepEqual(resReg.secciones.gmm.tramites.map(x=>x.ot),['OT-ASI-2']);
});

test('sincronización usa 15 días por defecto cuando no recibe fechaDesde y expone captura de error',async t=>{
  const dir=await fs.mkdtemp(path.join(os.tmpdir(),'quillum-sync-15d-'));
  t.after(()=>fs.rm(dir,{recursive:true,force:true}));
  const app=express();
  app.use(express.json());
  app.post('/api/solicitudes.php',(req,res)=>res.json({status:'success'}));
  let pedidosRecibidos=null;
  const envTest={GNP_USERNAME:'u',GNP_PASSWORD:'p',PORTAL_WEBHOOK_URL:''};
  registrar(app,{base:dir,env:envTest,programar:false,
    leerPortal:async(env,pedidos)=>{
      pedidosRecibidos=pedidos;
      return {gmm_dinamica:{ok:true,tramites:[]}};
    }});
  const base=await escuchar(app,t);
  envTest.PORTAL_WEBHOOK_URL=base+'/api/solicitudes.php';
  assert.equal((await fetch(base+'/api/tramites/sincronizar/captura-error')).status,404);
  const resSync=await fetch(base+'/api/tramites/sincronizar',{
    method:'POST',
    headers:{'Content-Type':'application/json'},
    body:JSON.stringify({secciones:['gmm_dinamica'],soloPortal:true})
  });
  assert.equal(resSync.status,202);
  let snap;
  for(let i=0;i<50;i++){
    snap=await (await fetch(base+'/api/tramites/snapshot')).json();
    if(!snap.enCurso && snap.snapshot)break;
    await new Promise(r=>setTimeout(r,10));
  }
  assert.equal(snap.enCurso,false);
  assert.match(pedidosRecibidos.gmm_dinamica.fechaDesde,/^\d{4}-\d{2}-\d{2}$/);
  assert.equal(pedidosRecibidos.gmm_dinamica.soloPortal,true);
});

test('sincronizar solo gmm y vida conserva gmm_dinamica del snapshot anterior',async t=>{
  const dir=await fs.mkdtemp(path.join(os.tmpdir(),'quillum-sync-merge-'));
  t.after(()=>fs.rm(dir,{recursive:true,force:true}));
  await fs.writeFile(path.join(dir,'tramites-snapshot.json'),JSON.stringify({
    consultadoEn:'2026-12-15T14:00:00.000Z',
    secciones:{gmm_dinamica:{ok:true,tramites:[{ot:'DYN-1',contratante:'Nora Test',estatusSolicitud:'Firmada'}]}}
  }));
  const app=express();
  app.use(express.json());
  app.post('/api/solicitudes.php',(req,res)=>res.json({status:'success'}));
  const envTest={GNP_USERNAME:'u',GNP_PASSWORD:'p',PORTAL_WEBHOOK_URL:''};
  registrar(app,{base:dir,env:envTest,programar:false,
    leerPortal:async()=>({gmm:{ok:true,tramites:[{ot:'GMM-1'}]},vida:{ok:true,tramites:[]}})});
  const base=await escuchar(app,t);
  envTest.PORTAL_WEBHOOK_URL=base+'/api/solicitudes.php';
  await fetch(base+'/api/tramites/sincronizar',{
    method:'POST',
    headers:{'Content-Type':'application/json'},
    body:JSON.stringify({secciones:['gmm','vida']})
  });
  let snap;
  for(let i=0;i<50;i++){
    snap=await (await fetch(base+'/api/tramites/snapshot')).json();
    if(!snap.enCurso && snap.snapshot?.secciones?.gmm)break;
    await new Promise(r=>setTimeout(r,10));
  }
  assert.equal(snap.snapshot.secciones.gmm_dinamica.tramites[0].ot,'DYN-1');
  assert.equal(snap.snapshot.secciones.gmm.tramites[0].ot,'GMM-1');
});
