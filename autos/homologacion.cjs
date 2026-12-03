// Homologación de coberturas de autos: cada aseguradora nombra y agrupa distinto
// (GNP separa cristales; Chubb y Quálitas los incluyen en Daños materiales; Chubb divide la RC
// en varios renglones). Aquí se llevan a renglones comunes para comparar con justicia.

// importancia: peso en la calificación de cobertura (las básicas pesan más).
// visible:false = se califica, pero se muestra dentro de otra fila (RC o gastos médicos) para no
// multiplicar renglones en la hoja.
function tipoRc(n){
 if(/FAMILIAR|USA|EUA|CANAD|EXTRANJERO|EXTENSI/i.test(n))return null;
 if(/PERSONAS EN EXCESO|EXCESO|FALLECIMIENTO/i.test(n))return 'exceso';
 if(/OCUPANTES/i.test(n)&&/RESPONSABILIDAD CIVIL/i.test(n))return 'ocupantes';
 if(/^RESPONSABILIDAD CIVIL (BIENES|PERSONAS)$/i.test(n))return 'sublimite';
 if(/RESPONSABILIDAD CIVIL( POR)? DA[ÑN]OS A TERCEROS|^RESPONSABILIDAD CIVIL$/i.test(n))return 'terceros';
 return null;
}

const RENGLONES=[
 {id:'dm',nombre:'Daños materiales',ayuda:'Choque, volcadura, incendio, fenómenos naturales',importancia:3,
  coincide:n=>/DA[ÑN]OS MATERIALES/i.test(n)},
 {id:'cristales',nombre:'Cristales',ayuda:'Parabrisas, laterales y medallón',importancia:1,
  coincide:n=>/CRISTAL/i.test(n),
  // En sus condiciones generales, Chubb y Quálitas amparan la rotura de cristales dentro de Daños materiales;
  // el deducible de cristales es 20%, igual que en GNP y AXA.
  incluidoEn:{chubb:'dm',qualitas:'dm'}},
 {id:'rt',nombre:'Robo total',ayuda:'Robo del auto completo',importancia:3,coincide:n=>/ROBO TOTAL/i.test(n)},
 // Una sola fila de RC. En las condiciones generales:
 // - La RC por daños a terceros opera como suma única para bienes y personas (no incluye ocupantes).
 // - Chubb "RC Bienes" y "RC Personas" son sublímites de la RC obligatoria DENTRO de esa suma (no se suman).
 // - "RC por daños a ocupantes" es una suma aparte para quienes viajan en el auto.
 // - "RC personas en exceso" (AXA) y "RC por fallecimiento" (GNP) operan en exceso de la RC contratada.
 // - "RC familiar" (Chubb) es RC de la vida privada, no del auto: se lista como cobertura adicional.
 {id:'rc',nombre:'Responsabilidad civil',ayuda:'Terceros, ocupantes y límites en exceso',importancia:3,
  coincide:n=>tipoRc(n)!==null},
 {id:'rcExtranjero',nombre:'RC en EUA y Canadá',ayuda:'Responsabilidad civil al cruzar la frontera',importancia:1,
  coincide:n=>/USA|EUA|CANAD|EXTRANJERO/i.test(n)},
 {id:'extension',nombre:'Extensión de RC',ayuda:'Cuando el asegurado maneja otro auto',importancia:1,
  coincide:n=>/EXTENSI[ÓO]N DE (COBERTURA DE )?RESPONSABILIDAD/i.test(n)},
 {id:'gmo',nombre:'Gastos médicos ocupantes',ayuda:'Atención médica de quienes viajan en el auto',importancia:1,
  coincide:n=>/GASTOS M[ÉE]DICOS OCUPANTES/i.test(n)},
 // importancia 0: se muestra para informar, pero no todas lo cotizan y no cambia la calificación.
 {id:'conductor',nombre:'Accidentes al conductor',ayuda:'Pago fijo si el conductor fallece en un accidente',importancia:0,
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
  if(r.id==='rc'&&coincidencias.length){
   const de=t=>coincidencias.filter(c=>tipoRc(c.nombre)===t);
   const suma=t=>de(t).reduce((a,c)=>a+(c.suma||0),0);
   const terceros=Math.max(0,...de('terceros').map(c=>c.suma||0));
   celdas.rc={incluida:terceros>0||de('terceros').length>0,suma:terceros||null,ocupantes:suma('ocupantes')||null,
    exceso:suma('exceso')||null,obligatoria:de('sublimite').length>0,detalle:coincidencias.map(c=>c.nombre)};
   celdas.rc.total=(celdas.rc.suma||0)+(celdas.rc.ocupantes||0)+(celdas.rc.exceso||0);
  }else if(coincidencias.length){
   const sumas=coincidencias.map(c=>c.suma).filter(Boolean);
   const ded=coincidencias.map(c=>c.deducible).find(Boolean)||null;
   celdas[r.id]={incluida:true,suma:sumas.length?Math.max(...sumas):null,
    deducible:ded,detalle:coincidencias.map(c=>c.nombre)};
  }else if(r.incluidoEn?.[cotizacion.aseguradora]&&cotizacion.coberturas.some(c=>RENGLONES.find(x=>x.id===r.incluidoEn[cotizacion.aseguradora]).coincide(c.nombre))){
   celdas[r.id]={incluida:true,suma:null,deducible:{porcentaje:20},dentroDe:'dm'};
  }else celdas[r.id]={incluida:false};
 }
 const otras=cotizacion.coberturas.filter(c=>!usadas.has(c)).map(c=>c.nombre);
 return {celdas,otras};
}

// Calificación de cobertura (0 a 100): renglones incluidos ponderados 50%, suma asegurada del auto 20%,
// límite total de RC (terceros + ocupantes + exceso) 15%, deducible de daños materiales 10% y GMO 5%.
function calificar(cotizaciones){
 const homologadas=cotizaciones.map(c=>({...c,...homologar(c)}));
 const maxPeso=RENGLONES.reduce((a,r)=>a+r.importancia,0);
 const sa=h=>h.celdas.dm.suma||h.celdas.rt.suma||0;
 const maxSa=Math.max(...homologadas.map(sa),1);
 const dedDm=h=>h.celdas.dm.deducible?.porcentaje??null;
 const dedMin=Math.min(...homologadas.map(dedDm).filter(v=>v!==null));
 const maxGmo=Math.max(...homologadas.map(h=>h.celdas.gmo.suma||0),1);
 const maxRc=Math.max(...homologadas.map(h=>h.celdas.rc.total||0),1);
 for(const h of homologadas){
  const renglones=RENGLONES.reduce((a,r)=>a+(h.celdas[r.id].incluida?r.importancia:0),0)/maxPeso;
  const suma=sa(h)/maxSa;
  const deducible=dedDm(h)?dedMin/dedDm(h):0.5;
  const gmo=(h.celdas.gmo.suma||0)/maxGmo;
  const rc=(h.celdas.rc.total||0)/maxRc;
  h.puntosCobertura=Math.round((renglones*0.5+suma*0.2+rc*0.15+deducible*0.1+gmo*0.05)*100);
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

const VISIBLES=RENGLONES.filter(r=>r.visible!==false);

module.exports={tipoRc,RENGLONES,VISIBLES,homologar,calificar,recomendar};
