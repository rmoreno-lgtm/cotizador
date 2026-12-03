const {randomUUID}=require('node:crypto');
const path=require('node:path');
const multer=require('multer');
const trasciende=require('./modelo.cjs');
const dotal=require('../dotal/modelo.cjs');
const {vista}=require('./vista.cjs');
const hombreClave=require('../hombre-clave/modelo.cjs');
const {vista:vistaEmpresa,textosSugeridos}=require('../hombre-clave/vista.cjs');
const {validarPerfil}=require('../hombre-clave/neto-fiscal.cjs');
const {almacenLogos}=require('../retiro/logos.cjs');
const {redactarPlan,redactarComentario}=require('../retiro/redaccion.cjs');
const {validarTitulo,validarFrase,validarParrafo}=require('../retiro/titulos.cjs');
const {renderizarPdf}=require('../documento-pdf.cjs');

function registrar(app,dependencias){
 app.get('/trasciende.js',(req,res)=>res.sendFile(path.join(__dirname,'../web/trasciende.js')));
 registrarPlan(app,dependencias,{ruta:'trasciende',nombre:'Trasciende',leer:trasciende.leer,enfoque:'Ahorro e inversión para un proyecto personal'});
 registrarPlan(app,dependencias,{ruta:'total',nombre:'Dotal',leer:dotal.leer,enfoque:'Ahorro Dotal para una meta al vencimiento'});
 registrarPlan(app,dependencias,{ruta:'hombre-clave',nombre:'Hombre-Clave',empresa:hombreClave,ver:vistaEmpresa});
}

function registrarPlan(app,{base,env,limpiarError},{ruta,nombre,leer,enfoque,empresa,ver=vista}){
 const api='/api/'+ruta;
 const borradores=new Map(),logos=almacenLogos(base);
 let leyendo=false,redactando=false,exportando=false,proximaRedaccion=0;
 const limpiar=()=>{for(const [id,b]of borradores)if(b.expira<Date.now())borradores.delete(id);};
 const multerPlan=multer({storage:multer.memoryStorage(),limits:{
  fileSize:40*1024*1024,files:empresa?2:1,fields:empresa?3:0,fieldSize:100
 }});
 const upload=empresa?multerPlan.array('pdf',2):multerPlan.single('pdf');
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
   const modelo=empresa?await empresa.cargar(req.files||[],req.body||{}):await leer(req.file?.buffer);
   if(!empresa&&!modelo.tablaValida)return res.status(422).json({error:modelo.incidencias.join(' ')});
   const id=randomUUID(),l=await logos.leer();
   borradores.set(id,{modelo,opciones:{},expira:Date.now()+30*60000});
   const datos=empresa?{estudios:modelo.estudios.length,moneda:modelo.campos.moneda?.valor,nombre:empresa.TEMAS[modelo.tema],textos:textosSugeridos(modelo)}:{
    moneda:modelo.campos.moneda?.valor,plazoPago:modelo.campos.plazoPago.valor,plazoPlan:modelo.campos.plazoPlan.valor,hitos:trasciende.hitos(modelo)
   };
   res.status(201).json({id,...datos,iaDisponible:!!env.OPENAI_API_KEY,
    logosListos:!!(l.quillum&&(l.gnp||(empresa&&!modelo.estudios.length)))});

  }catch(e){res.status(400).json({error:limpiarError(e,env)});}
  finally{leyendo=false;}
 });
 app.delete(api+'/:id',(req,res)=>{borradores.delete(req.params.id);res.sendStatus(204);});
 app.post(api+'/:id/sugerir',async(req,res)=>{
  const b=borrador(req,res);if(!b)return;
  if(redactando||Date.now()<proximaRedaccion)return res.status(429).json({error:'Espera unos segundos antes de solicitar otra redacción.'});
  redactando=true;
  try{
   const nombreEnfoque=empresa?empresa.TEMAS[b.modelo.tema]+' · '+empresa.ENFOQUES[b.modelo.enfoque]+(empresa.ETAPAS[b.modelo.etapa]?' · '+empresa.ETAPAS[b.modelo.etapa].titulo:''):enfoque;
   const textos=await redactarPlan({modelo:b.modelo,nombreEnfoque,contexto:req.body?.contexto,env});
   proximaRedaccion=Date.now()+10000;res.json(textos);
  }catch(e){res.status(e.status||502).json({error:e.status?e.message:'No se pudo redactar la sugerencia.'});}
  finally{redactando=false;}
 });
 const temaYEnfoque=fuente=>{
  const tema=String(fuente?.tema||''),enfoque=String(fuente?.enfoque||'');
  if(!Object.hasOwn(empresa.TEMAS,tema)||!Object.hasOwn(empresa.ENFOQUES,enfoque))throw Object.assign(Error('Selecciona el tipo de presentación y el enfoque.'),{status:400});
  return {tema,enfoque};
 };
 if(empresa){
  app.get(api+'/textos',(req,res)=>{
   try{res.json({textos:textosSugeridos(temaYEnfoque(req.query)),iaDisponible:!!env.OPENAI_API_KEY});}
   catch(e){res.status(400).json({error:e.message});}
  });
  app.post(api+'/comentario',async(req,res)=>{
   let elegido;
   try{elegido=temaYEnfoque(req.body);}catch(e){return res.status(400).json({error:e.message});}
   if(redactando||Date.now()<proximaRedaccion)return res.status(429).json({error:'Espera unos segundos antes de solicitar otra redacción.'});
   redactando=true;
   try{
    const b={modelo:elegido};
    const nombreEnfoque=empresa.TEMAS[b.modelo.tema]+' · '+empresa.ENFOQUES[b.modelo.enfoque];
    const textos=await redactarComentario({modelo:b.modelo,nombreEnfoque,notas:req.body?.notas,env});
    proximaRedaccion=Date.now()+5000;res.json(textos);
   }catch(e){res.status(e.status||502).json({error:e.status?e.message:'No se pudo redactar el comentario.'});}
   finally{redactando=false;}
  });
 }
 app.patch(api+'/:id/textos',(req,res)=>{
  const b=borrador(req,res);if(!b)return;
  try{
   const {titulo='',parrafo='',frase='',retiro=null}=req.body||{};
   if(retiro!==null&&(!Number.isSafeInteger(retiro)||retiro<=0))throw Error('Escribe un importe de retiro válido.');
   if(empresa&&req.body?.tema!==undefined){
    const {tema,enfoque}=temaYEnfoque(req.body);
    const etapa=String(req.body.etapa??'general');
    if(etapa!=='general'&&!Object.hasOwn(empresa.ETAPAS,etapa))throw Error('Selecciona una etapa de la empresa.');
    Object.assign(b.modelo,{tema,enfoque,etapa});
   }
   // Ejercicio fiscal fijo para propuestas empresariales en pesos: ISR 30% y PTU 10% sobre el 100% de la prima.
   const perfilFiscal=empresa&&b.modelo.estudios?.length&&b.modelo.campos.moneda?.valor==='MXN'
    ?validarPerfil({baseIsr:100,tasaIsr:30,basePtu:100,tasaPtu:10}):null;
   const crudo=typeof req.body?.comentarios==='string'?req.body.comentarios.replace(/\s+/g,' ').trim():'';
   if(empresa&&crudo.length>320)throw Error('Los comentarios del asesor admiten hasta 320 caracteres. Pulsa «Redactar con IA» para resumir tus notas o recórtalas.');
   const comentarios=empresa?validarParrafo(req.body?.comentarios??''):'';
   const portada=empresa&&Number.isInteger(req.body?.portada)&&req.body.portada>=0&&req.body.portada<3?req.body.portada:0;
   b.opciones={titulo:validarTitulo(titulo)||undefined,parrafo:empresa?'':validarParrafo(parrafo),frase:validarFrase(frase),retiro,perfilFiscal,comentarios,portada};
   res.json({ok:true});
  }catch(e){res.status(400).json({error:limpiarError(e,env)});}
 });
 app.get(api+'/:id/vista',async(req,res)=>{
  const b=borrador(req,res);if(!b)return;
  try{
   res.set('Content-Security-Policy',"default-src 'none'; style-src 'unsafe-inline'; img-src data:; frame-ancestors 'self'; base-uri 'none'; sandbox");
   res.type('html').send(ver(b.modelo,await logos.leer(),b.opciones,nombre));
  }catch(e){res.status(422).type('text').send(limpiarError(e,env));}
 });
 app.get(api+'/:id/pdf',async(req,res)=>{
  const b=borrador(req,res);if(!b)return;
  if(exportando)return res.status(429).json({error:'Se está preparando otra propuesta.'});
  exportando=true;
  try{
   const l=await logos.leer();
   if(!l.quillum||(!l.gnp&&(!empresa||b.modelo.estudios.length)))throw Error('Guarda los logos de QUILLUM y GNP antes de descargar.');
   const pdf=await renderizarPdf(ver(b.modelo,l,b.opciones,nombre),env);
   const nombreArchivo=empresa?empresa.TEMAS[b.modelo.tema].replaceAll(' ','-'):nombre;
   res.type('pdf').attachment('Propuesta-QUILLUM-'+nombreArchivo+'.pdf').send(pdf);
  }catch(e){res.status(422).json({error:limpiarError(e,env)});}
  finally{exportando=false;}
 });
}
module.exports={registrar};
