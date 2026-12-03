const {leer:leerIlustracion}=require('../retiro/modelo.cjs');
const {ilustracion}=require('../retiro/ilustracion.cjs');

const TEMAS={clave:'Hombre Clave',socios:'Seguro de Socios'};
const ENFOQUES={
 continuidad:'Continuidad de la empresa',
 sucesion:'Sucesión y trascendencia',
 herencia:'Herencia y patrimonio',
 salida:'Salida del dueño y retiro'
};

function analizar(texto){
 if(!/T[eé]cnicos\s+y\s+Dirigentes/i.test(texto)||!/D[o0][tf][aá][l!i]\b|D[o0][tf][aá][l!](?=\s)/im.test(texto)){
  throw Error('Adjunta un estudio Dotal de Técnicos y Dirigentes de GNP.');
 }
 const m=ilustracion(texto,{dotal:true,pagoNarrado:true});
 if(!m)return {tablaValida:false,incidencias:['No se reconoció la tabla del estudio.']};
 if(!['MXN','USD','DOLARES','UDIS'].includes(m.campos.moneda?.valor)){
  m.tablaValida=false;
  m.incidencias.push('Revisa la moneda del estudio.');
 }
 return m;
}

async function cargar(files,body){
 const tema=body.tema, enfoque=body.enfoque;
 if(!Object.hasOwn(TEMAS,tema)||!Object.hasOwn(ENFOQUES,enfoque))throw Error('Selecciona el tipo de presentación y el enfoque.');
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
 return {tema,enfoque,estudios,campos:estudios[0]?.campos||{}};
}

module.exports={analizar,cargar,TEMAS,ENFOQUES};
