// Rutas del comparativo de autos: carga de cotizaciones, logos de aseguradoras, opciones,
// vista previa y PDF.
const fs=require('node:fs/promises');
const path=require('node:path');
const crypto=require('node:crypto');
const multer=require('multer');
const {almacenLogos}=require('../retiro/logos.cjs');
const {renderizarPdf}=require('../documento-pdf.cjs');
const {leer,ASEGURADORAS}=require('./modelo.cjs');
const {vista,MSI_VALIDOS}=require('./vista.cjs');

const MARCAS=['chubb','axa','qualitas'];

// Logos de aseguradoras: se aceptan PNG, JPG o WebP (los que se descargan de internet suelen venir así).
function tipoImagen(b){
 if(!b||b.length<16||b.length>2*1024*1024)return null;
 if(b.subarray(0,8).equals(Buffer.from([137,80,78,71,13,10,26,10]))&&b.toString('ascii',12,16)==='IHDR')return 'image/png';
 if(b[0]===0xff&&b[1]===0xd8&&b[2]===0xff)return 'image/jpeg';
 if(b.toString('ascii',0,4)==='RIFF'&&b.toString('ascii',8,12)==='WEBP')return 'image/webp';
 return null;
}
function validarLogo(b){if(!tipoImagen(b))throw Error('El logo debe ser una imagen PNG, JPG o WebP de máximo 2 MB.');}

function almacenAseguradoras(base){
 const ruta=m=>path.join(base,'logo-'+m+'.png');
 async function leerTodos(){
  const logos={};
  for(const m of MARCAS)try{const b=await fs.readFile(ruta(m));const t=tipoImagen(b);if(t)logos[m]='data:'+t+';base64,'+b.toString('base64');}catch(e){if(e.code!=='ENOENT')throw e;}
  return logos;
 }
 async function guardar(archivos){
  const entradas=Object.entries(archivos).filter(([m,b])=>MARCAS.includes(m)&&b);
  if(!entradas.length)throw Error('Selecciona al menos un logo para guardar.');
  for(const [,b]of entradas)validarLogo(b);
  await fs.mkdir(base,{recursive:true});
  for(const [m,b]of entradas){const temp=ruta(m)+'.'+crypto.randomUUID()+'.tmp';try{await fs.writeFile(temp,b);await fs.rename(temp,ruta(m));}finally{await fs.rm(temp,{force:true});}}
  return leerTodos();
 }
 return {leer:leerTodos,guardar};
}

// Comparativo-QUILLUM-Mazda-CX-5-2025-Juan-Perez.pdf: marca y modelo (de la cotización de GNP si
// viene), año y, al final, el nombre del cliente. Sin acentos para que abra igual en cualquier equipo.
function nombreArchivo(modelo,cliente=''){
 const c=modelo.cotizaciones.find(x=>x.aseguradora==='gnp')||modelo.cotizaciones[0]||{};
 const limpiar=t=>String(t||'').normalize('NFD').replace(/[\u0300-\u036f]/g,'').replace(/[^\w-]+/g,'-').replace(/-+/g,'-').replace(/^-|-$/g,'');
 const palabras=String(c.vehiculo||'').trim().split(/\s+/).slice(0,2);
 if(palabras[0])palabras[0]=palabras[0][0].toUpperCase()+palabras[0].slice(1).toLowerCase();
 const partes=['Comparativo-QUILLUM',limpiar(palabras.join(' ')),c.modelo,limpiar(cliente).slice(0,60)].filter(Boolean);
 return partes.join('-')+'.pdf';
}

function registrar(app,{base,env,limpiarError}){
 const api='/api/autos';
 const propios=almacenLogos(base),aseguradoras=almacenAseguradoras(base);
 const logos=async()=>({...await propios.leer(),...await aseguradoras.leer()});
 const borradores=new Map();
 let leyendo=false,exportando=false;
 const limpiar=()=>{for(const [id,b]of borradores)if(b.expira<Date.now())borradores.delete(id);};
 const borrador=(req,res)=>{limpiar();const b=borradores.get(req.params.id);if(!b)res.status(404).json({error:'El comparativo expiró. Vuelve a cargar las cotizaciones.'});return b;};
 const upload=multer({storage:multer.memoryStorage(),limits:{fileSize:20*1024*1024,files:5,fields:0}}).array('pdf',5);
 const uploadLogos=multer({storage:multer.memoryStorage(),limits:{fileSize:2*1024*1024,files:3,fields:0}}).fields(MARCAS.map(name=>({name,maxCount:1})));

 app.get(api+'/logos',async(req,res)=>{
  try{const l=await logos();res.json(Object.fromEntries(['quillum','gnp',...MARCAS].map(m=>[m,!!l[m]])));}
  catch{res.status(500).json({error:'No se pudieron leer los logos guardados.'});}
 });
 app.post(api+'/logos',uploadLogos,async(req,res)=>{
  try{await aseguradoras.guardar(Object.fromEntries(MARCAS.map(m=>[m,req.files?.[m]?.[0]?.buffer])));
   const l=await logos();res.json(Object.fromEntries(['quillum','gnp',...MARCAS].map(m=>[m,!!l[m]])));}
  catch(e){res.status(400).json({error:limpiarError(e,env)});}
 });

 app.post(api+'/preview',upload,async(req,res)=>{
  limpiar();
  if(leyendo||borradores.size>=5)return res.status(429).json({error:'Espera a que termine la lectura o cierra un comparativo abierto.'});
  leyendo=true;
  try{
   const archivos=req.files||[];
   if(!archivos.length)throw Error('Carga al menos una cotización en PDF.');
   const cotizaciones=[];
   for(const [i,f] of archivos.entries()){
    let c;
    try{c=await leer(f.buffer);}catch(e){throw Error('Archivo '+(i+1)+' ('+String(f.originalname||'').slice(0,60)+'): '+e.message);}
    if(!c.valida)throw Error(c.nombre+': '+c.incidencias.join(' '));
    if(cotizaciones.some(x=>x.aseguradora===c.aseguradora))throw Error('Cargaste dos cotizaciones de '+c.nombre+'. Deja una por aseguradora.');
    cotizaciones.push(c);
   }
   const id=crypto.randomUUID();
   borradores.set(id,{modelo:{cotizaciones},opciones:{},expira:Date.now()+30*60000});
   const ordenadas=[...cotizaciones].sort((a,b)=>(b.aseguradora==='gnp')-(a.aseguradora==='gnp')||a.contado-b.contado);
   res.status(201).json({id,aseguradoras:ordenadas.map(c=>({clave:c.aseguradora,nombre:c.nombre,contado:c.contado,incidencias:c.incidencias})),
    vehiculo:[cotizaciones[0].vehiculo,cotizaciones[0].modelo].filter(Boolean).join(' ')});
  }catch(e){res.status(400).json({error:limpiarError(e,env)});}
  finally{leyendo=false;}
 });
 app.delete(api+'/:id',(req,res)=>{borradores.delete(req.params.id);res.sendStatus(204);});
 app.patch(api+'/:id/opciones',(req,res)=>{
  const b=borrador(req,res);if(!b)return;
  try{
   const cuerpo=req.body||{};
   const claves=b.modelo.cotizaciones.map(c=>c.aseguradora);
   const cliente=String(cuerpo.cliente||'').replace(/\s+/g,' ').trim();
   if(cliente.length>80||/[<>]/.test(cliente))throw Error('El nombre del cliente admite hasta 80 caracteres.');
   const msi={},servicio={};
   for(const k of claves){
    const m=Number(cuerpo.msi?.[k]||0);if(m&&!MSI_VALIDOS.includes(m))throw Error('Meses sin intereses no válidos.');if(m)msi[k]=m;
    const s=Number(cuerpo.servicio?.[k]||4);if(!Number.isInteger(s)||s<1||s>5)throw Error('El servicio se califica de 1 a 5.');servicio[k]=s;
   }
   const recomendada=cuerpo.recomendada&&claves.includes(cuerpo.recomendada)?cuerpo.recomendada:'';
   const mejorCobertura=cuerpo.mejorCobertura==='ninguna'||claves.includes(cuerpo.mejorCobertura)?cuerpo.mejorCobertura:'';
   b.opciones={cliente,msi,servicio,recomendada,mejorCobertura};
   res.json({ok:true});
  }catch(e){res.status(400).json({error:limpiarError(e,env)});}
 });
 app.get(api+'/:id/vista',async(req,res)=>{
  const b=borrador(req,res);if(!b)return;
  try{
   res.set('Content-Security-Policy',"default-src 'none'; style-src 'unsafe-inline'; img-src data:; frame-ancestors 'self'; base-uri 'none'; sandbox");
   res.type('html').send(vista(b.modelo,await logos(),b.opciones));
  }catch(e){res.status(422).type('text').send(limpiarError(e,env));}
 });
 app.get(api+'/:id/pdf',async(req,res)=>{
  const b=borrador(req,res);if(!b)return;
  if(exportando)return res.status(429).json({error:'Se está preparando otro PDF.'});
  exportando=true;
  try{
   const l=await logos();
   if(!l.quillum)throw Error('Guarda el logo de QUILLUM (en Retiro) antes de descargar.');
   const pdf=await renderizarPdf(vista(b.modelo,l,b.opciones),env);
   res.type('pdf').attachment(nombreArchivo(b.modelo,b.opciones?.cliente)).send(pdf);
  }catch(e){res.status(422).json({error:limpiarError(e,env)});}
  finally{exportando=false;}
 });
}

module.exports={nombreArchivo,registrar,ASEGURADORAS};
