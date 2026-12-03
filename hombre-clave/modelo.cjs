const {leer:leerIlustracion}=require('../retiro/modelo.cjs');
const {ilustracion}=require('../retiro/ilustracion.cjs');
const {analizar:analizarDotal}=require('../dotal/modelo.cjs');

const TEMAS={clave:'Hombre Clave',socios:'Seguro de Socios'};
const ENFOQUES={
 continuidad:'Continuidad de la empresa',
 sucesion:'Sucesión y trascendencia',
 herencia:'Herencia y patrimonio',
 salida:'Salida del dueño y retiro'
};

const ETAPAS={
 inicial:{titulo:'1 · Start-up',texto:'El fundador concentra decisiones y relaciones. Documente lo que solo sabe hacer usted y designe a quien pueda actuar si falta.'},
 crecimiento:{titulo:'2 · Grow-up',texto:'La operación empieza a depender del equipo. Delegue decisiones, forme relevos y comparta las relaciones con clientes clave.'},
 escalamiento:{titulo:'3 · Scale-up',texto:'La empresa necesita líderes que dirijan a otros líderes. Pruebe quién puede asumir la dirección y acuerde cómo funcionaría la sucesión.'}
};

function analizar(texto){
 const tecnicos=/T[eé]cnicos\s+y\s+Dirigentes/i.test(texto);
 if(!tecnicos)return {...analizarDotal(texto),tipoEstudio:'Dotal de GNP'};
 if(!/D[o0][tf][aá][l!i]\b|D[o0][tf][aá][l!](?=\s)/im.test(texto)){
  throw Error('Adjunta una ilustración Dotal de GNP.');
 }
 const m=ilustracion(texto,{dotal:true,pagoNarrado:true});
 if(!m)return {tablaValida:false,incidencias:['No se reconoció la tabla del estudio.']};
 if(!['MXN','USD','DOLARES','UDIS'].includes(m.campos.moneda?.valor)){
  m.tablaValida=false;
  m.incidencias.push('Revisa la moneda del estudio.');
 }
 return {...m,tipoEstudio:'Dotal · Técnicos y Dirigentes'};
}

async function cargar(files,body){
 const tema=body.tema,enfoque=body.enfoque,etapa=body.etapa??'general';
 if(!Object.hasOwn(TEMAS,tema)||!Object.hasOwn(ENFOQUES,enfoque))throw Error('Selecciona el tipo de presentación y el enfoque.');
 if(etapa!=='general'&&!Object.hasOwn(ETAPAS,etapa))throw Error('Selecciona una etapa de la empresa.');
 const estudios=[];
 for(const [i,file] of files.entries()){
  let estudio;
  try{estudio=await leerIlustracion(file.buffer,analizar);}
  catch(error){throw Error('Estudio '+(i+1)+': '+error.message);}
  if(!estudio.tablaValida)throw Error('Estudio '+(i+1)+': '+estudio.incidencias.join(' '));
  estudios.push(estudio);
 }
 if(estudios.length===2){
  const [a,b]=estudios;
  const moneda=m=>m.campos.moneda.valor.replace(/^DOLARES$/,'USD');
  if(moneda(a)!==moneda(b))throw Error('Para el comparativo, los dos estudios deben usar la misma moneda.');
  if(a.sha256===b.sha256)throw Error('Carga dos estudios distintos para preparar el comparativo.');
 }
 return {tema,enfoque,etapa,estudios,campos:estudios[0]?.campos||{}};
}

module.exports={analizar,cargar,TEMAS,ENFOQUES,ETAPAS};
