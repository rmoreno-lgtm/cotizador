const {randomUUID}=require('node:crypto');
const path=require('node:path');
const multer=require('multer');
const trasciende=require('./modelo.cjs');
const dotal=require('../dotal/modelo.cjs');
const {vista}=require('./vista.cjs');
const {almacenLogos}=require('../retiro/logos.cjs');
const {redactarPlan}=require('../retiro/redaccion.cjs');
const {validarTitulo,validarFrase,validarParrafo}=require('../retiro/titulos.cjs');
const {renderizarPdf}=require('../documento-pdf.cjs');

function registrar(app,dependencias){
 app.get('/trasciende.js',(req,res)=>res.sendFile(path.join(__dirname,'../web/trasciende.js')));
 registrarPlan(app,dependencias,{ruta:'trasciende',nombre:'Trasciende',leer:trasciende.leer,enfoque:'Ahorro e inversión para un proyecto personal'});
 registrarPlan(app,dependencias,{ruta:'total',nombre:'Dotal',leer:dotal.leer,enfoque:'Ahorro Dotal para una meta al vencimiento'});
}

function registrarPlan(app,{base,env,limpiarError},{ruta,nombre,leer,enfoque}){
 const api='/api/'+ruta;
 const borradores=new Map(),logos=almacenLogos(base);
 let leyendo=false,redactando=false,exportando=false,proximaRedaccion=0;
 const limpiar=()=>{for(const [id,b]of borradores)if(b.expira<Date.now())borradores.delete(id);};
 const upload=multer({storage:multer.memoryStorage(),limits:{fileSize:40*1024*1024,files:1,fields:0}}).single('pdf');
 function borrador(req,res){
  limpiar();const b=borradores.get(req.params.id);
  if(!b)res.status(404).json({error:'El borrador expiró. Vuelve a cargar la ilustración.'});
  return b;
 }
 app.post(api+'/preview',upload,async(req,res)=>{
  limpiar();
  if(leyendo||borradores.size>=5)return res.status(429).json({error:'Espera a que termine la lectura o cierra un borrador abierto.'});
  leyendo=true;
  try{
   const modelo=await leer(req.file?.buffer);
   if(!modelo.tablaValida)return res.status(422).json({error:modelo.incidencias.join(' ')});
   const id=randomUUID(),l=await logos.leer();
   borradores.set(id,{modelo,opciones:{},expira:Date.now()+30*60000});
   res.status(201).json({id,moneda:modelo.campos.moneda?.valor,plazoPago:modelo.campos.plazoPago.valor,plazoPlan:modelo.campos.plazoPlan.valor,hitos:trasciende.hitos(modelo),
    iaDisponible:!!env.OPENAI_API_KEY,logosListos:!!(l.gnp&&l.quillum)});
  }catch(e){res.status(400).json({error:limpiarError(e,env)});}
  finally{leyendo=false;}
 });
 app.delete(api+'/:id',(req,res)=>{borradores.delete(req.params.id);res.sendStatus(204);});
 app.post(api+'/:id/sugerir',async(req,res)=>{
  const b=borrador(req,res);if(!b)return;
  if(redactando||Date.now()<proximaRedaccion)return res.status(429).json({error:'Espera unos segundos antes de solicitar otra redacción.'});
  redactando=true;
  try{
   const textos=await redactarPlan({modelo:b.modelo,nombreEnfoque:enfoque,contexto:req.body?.contexto,env});
   proximaRedaccion=Date.now()+10000;res.json(textos);
  }catch(e){res.status(e.status||502).json({error:e.status?e.message:'No se pudo redactar la sugerencia.'});}
  finally{redactando=false;}
 });
 app.patch(api+'/:id/textos',(req,res)=>{
  const b=borrador(req,res);if(!b)return;
  try{
   const {titulo='',parrafo='',frase='',retiro=null}=req.body||{};
   if(retiro!==null&&(!Number.isSafeInteger(retiro)||retiro<=0))throw Error('Escribe un importe de retiro válido.');
   b.opciones={titulo:validarTitulo(titulo)||undefined,parrafo:validarParrafo(parrafo),frase:validarFrase(frase),retiro};
   res.json({ok:true});
  }catch(e){res.status(400).json({error:limpiarError(e,env)});}
 });
 app.get(api+'/:id/vista',async(req,res)=>{
  const b=borrador(req,res);if(!b)return;
  try{
   res.set('Content-Security-Policy',"default-src 'none'; style-src 'unsafe-inline'; img-src data:; frame-ancestors 'self'; base-uri 'none'; sandbox");
   res.type('html').send(vista(b.modelo,await logos.leer(),b.opciones,nombre));
  }catch(e){res.status(422).type('text').send(limpiarError(e,env));}
 });
 app.get(api+'/:id/pdf',async(req,res)=>{
  const b=borrador(req,res);if(!b)return;
  if(exportando)return res.status(429).json({error:'Se está preparando otra propuesta.'});
  exportando=true;
  try{
   const l=await logos.leer();
   if(!l.quillum||!l.gnp)throw Error('Guarda los logos de QUILLUM y GNP antes de descargar.');
   const pdf=await renderizarPdf(vista(b.modelo,l,b.opciones,nombre),env);
   res.type('pdf').attachment('Propuesta-QUILLUM-'+nombre+'.pdf').send(pdf);
  }catch(e){res.status(422).json({error:limpiarError(e,env)});}
  finally{exportando=false;}
 });
}
module.exports={registrar};
