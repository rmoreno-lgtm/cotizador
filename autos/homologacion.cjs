// Homologación de coberturas de autos: cada aseguradora nombra y agrupa distinto
// (GNP separa cristales; Chubb y Quálitas los incluyen en Daños materiales; Chubb divide la RC
// en varios renglones). Aquí se llevan a renglones comunes para comparar con justicia.

// importancia: peso en la calificación de cobertura (las básicas pesan más).
const RENGLONES=[
 {id:'dm',nombre:'Daños materiales',ayuda:'Choque, volcadura, incendio, fenómenos naturales',importancia:3,
  coincide:n=>/DA[ÑN]OS MATERIALES/i.test(n)},
 {id:'cristales',nombre:'Cristales',ayuda:'Parabrisas, laterales y medallón',importancia:1,
  coincide:n=>/CRISTAL/i.test(n),
  // En sus condiciones generales, Chubb y Quálitas amparan la rotura de cristales dentro de Daños materiales.
  incluidoEn:{chubb:'dm',qualitas:'dm'}},
 {id:'rt',nombre:'Robo total',ayuda:'Robo del auto completo',importancia:3,coincide:n=>/ROBO TOTAL/i.test(n)},
 {id:'rc',nombre:'Responsabilidad civil a terceros',ayuda:'Daños a otras personas y sus bienes',importancia:3,
  coincide:n=>/RESPONSABILIDAD CIVIL( POR)? DA[ÑN]OS A TERCEROS|^RESPONSABILIDAD CIVIL$/i.test(n)},
 {id:'rcAdicional',nombre:'RC adicional a personas',ayuda:'Límite extra por lesiones o fallecimiento de terceros',importancia:1,
  coincide:n=>/PERSONAS EN EXCESO|^RESPONSABILIDAD CIVIL (BIENES|PERSONAS)$/i.test(n)},
 {id:'rcOcupantes',nombre:'RC a ocupantes',ayuda:'Responsabilidad por lesiones a quienes viajan en el auto',importancia:1,
  coincide:n=>/RESPONSABILIDAD CIVIL.*OCUPANTES/i.test(n)},
 {id:'rcExtranjero',nombre:'RC en EUA y Canadá',ayuda:'Responsabilidad civil al cruzar la frontera',importancia:1,
  coincide:n=>/USA|EUA|CANAD|EXTRANJERO/i.test(n)},
 {id:'extension',nombre:'Extensión de RC',ayuda:'Cuando el asegurado maneja otro auto',importancia:1,
  coincide:n=>/EXTENSI[ÓO]N DE (COBERTURA DE )?RESPONSABILIDAD/i.test(n)},
 {id:'gmo',nombre:'Gastos médicos a ocupantes',ayuda:'Atención médica de quienes viajan en el auto',importancia:1,
  coincide:n=>/GASTOS M[ÉE]DICOS OCUPANTES/i.test(n)},
 {id:'conductor',nombre:'Accidentes o muerte del conductor',ayuda:'Indemnización al conductor por accidente',importancia:1,
  coincide:n=>/ACCIDENTES PERSONALES|ACCIDENTES AUTOMOVIL|MUERTE DEL CONDUCTOR/i.test(n)},
 {id:'legal',nombre:'Asistencia legal',ayuda:'Abogado y fianzas por accidente',importancia:1,
  coincide:n=>/PROTECCI[ÓO]N LEGAL|ASISTENCIA LEGAL|GASTOS LEGALES|DEFENSA LEGAL/i.test(n)},
 {id:'vial',nombre:'Asistencia vial',ayuda:'Grúa, paso de corriente, gasolina, cerrajero',importancia:1,
  coincide:n=>/CLUB GNP|ASISTENCIA EN VIAJE|ASISTENCIA VIAL|SERVICIOS DE ASISTENCIA/i.test(n)}
];

function homologar(cotizacion){
 const celdas={};
 const usadas=new Set();
 for(const r of RENGLONES){
  const coincidencias=cotizacion.coberturas.filter(c=>r.coincide(c.nombre));
  coincidencias.forEach(c=>usadas.add(c));
  if(coincidencias.length){
   const sumas=coincidencias.map(c=>c.suma).filter(Boolean);
   const ded=coincidencias.map(c=>c.deducible).find(Boolean)||null;
   celdas[r.id]={incluida:true,suma:r.id==='rcAdicional'?sumas.reduce((a,b)=>a+b,0)||null:(sumas.length?Math.max(...sumas):null),
    deducible:ded,detalle:coincidencias.map(c=>c.nombre)};
  }else if(r.incluidoEn?.[cotizacion.aseguradora]&&cotizacion.coberturas.some(c=>RENGLONES.find(x=>x.id===r.incluidoEn[cotizacion.aseguradora]).coincide(c.nombre))){
   celdas[r.id]={incluida:true,suma:null,deducible:null,nota:'Incluido en Daños materiales'};
  }else celdas[r.id]={incluida:false};
 }
 const otras=cotizacion.coberturas.filter(c=>!usadas.has(c)).map(c=>c.nombre);
 return {celdas,otras};
}

// Calificación de cobertura (0 a 100): renglones incluidos ponderados, suma asegurada del auto
// relativa a la mayor y deducible de daños materiales relativo al menor.
function calificar(cotizaciones){
 const homologadas=cotizaciones.map(c=>({...c,...homologar(c)}));
 const maxPeso=RENGLONES.reduce((a,r)=>a+r.importancia,0);
 const sa=h=>h.celdas.dm.suma||h.celdas.rt.suma||0;
 const maxSa=Math.max(...homologadas.map(sa),1);
 const dedDm=h=>h.celdas.dm.deducible?.porcentaje??null;
 const dedMin=Math.min(...homologadas.map(dedDm).filter(v=>v!==null));
 const maxGmo=Math.max(...homologadas.map(h=>h.celdas.gmo.suma||0),1);
 for(const h of homologadas){
  const renglones=RENGLONES.reduce((a,r)=>a+(h.celdas[r.id].incluida?r.importancia:0),0)/maxPeso;
  const suma=sa(h)/maxSa;
  const deducible=dedDm(h)?dedMin/dedDm(h):0.5;
  const gmo=(h.celdas.gmo.suma||0)/maxGmo;
  h.puntosCobertura=Math.round((renglones*0.6+suma*0.25+deducible*0.1+gmo*0.05)*100);
  h.renglonesIncluidos=RENGLONES.filter(r=>h.celdas[r.id].incluida).length;
 }
 return homologadas;
}

// Recomendación: precio 35%, cobertura (incluye suma asegurada) 40% y servicio 25% (calificación del asesor, 1 a 5).
function recomendar(homologadas,servicio={}){
 const precios=homologadas.map(h=>h.contado).filter(Boolean);
 const minPrecio=Math.min(...precios);
 const maxCob=Math.max(...homologadas.map(h=>h.puntosCobertura),1);
 for(const h of homologadas){
  const estrellas=Number(servicio[h.aseguradora])||4;
  h.servicio=Math.min(5,Math.max(1,Math.round(estrellas)));
  h.puntaje=Math.round(((minPrecio/h.contado)*0.35+(h.puntosCobertura/maxCob)*0.40+(h.servicio/5)*0.25)*100);
 }
 const masBarata=[...homologadas].sort((a,b)=>a.contado-b.contado)[0];
 const mejorCobertura=[...homologadas].sort((a,b)=>b.puntosCobertura-a.puntosCobertura||(b.celdas.dm.suma||0)-(a.celdas.dm.suma||0))[0];
 const recomendada=[...homologadas].sort((a,b)=>b.puntaje-a.puntaje||a.contado-b.contado)[0];
 return {masBarata:masBarata.aseguradora,mejorCobertura:mejorCobertura.aseguradora,recomendada:recomendada.aseguradora};
}

module.exports={RENGLONES,homologar,calificar,recomendar};
