const {TEMAS,ENFOQUES,ETAPAS}=require('./modelo.cjs');
const {calcularNeto}=require('./neto-fiscal.cjs');
const escapar=texto=>String(texto??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));

const diputado='https://www.diputados.gob.mx/LeyesBiblio';
const inegi='https://www.inegi.org.mx/contenidos/saladeprensa/boletines/2024/EDN/EDN2023.pdf';
const connelly='https://www.supremecourt.gov/opinions/23pdf/23-146_i42j.pdf';
const marcos='https://blog.growthinstitute.com/es/como-pasar-de-emprendedor-a-ceo';
const denue='https://www.inegi.org.mx/app/mapa/denue/';
const rpc='https://rpc.economia.gob.mx/';
const narrativa={
 clave:{
  titulo:'¿Quién sostiene el negocio si falta la persona clave?',
  texto:'Una ausencia puede dejar pedidos en pausa, clientes sin atención y decisiones sin dueño. El seguro de Hombre Clave puede aportar liquidez ante un siniestro cubierto para sostener la operación, contratar un reemplazo y darle tiempo al equipo para responder.',
  pasos:[
   ['Identifique la dependencia','¿Qué ventas, relaciones o decisiones se detendrían si esa persona faltara?'],
   ['Ponga un monto al riesgo','Estime el costo de mantener la operación, buscar reemplazo y transferir conocimiento.'],
   ['Prepare quién toma el relevo','Defina facultades, documente procesos y asigne un responsable para la transición.']
  ],
  fiscal:'Las primas pueden ser deducibles hasta el 100% si el plan cumple el artículo 27, fracción XII, de la LISR y el artículo 51 de su Reglamento. Entre otros requisitos, el contrato debe ser temporal, de hasta veinte años y de prima nivelada. La empresa debe ser contratante y beneficiaria irrevocable, y debe existir la relación laboral o societaria prevista por el Reglamento. Las indemnizaciones y el rescate pueden ser ingresos acumulables.'
 },
 socios:{
  titulo:'¿Con quién dirigiría la empresa si su socio faltara?',
  texto:'Si su socio fallece, ¿estaría preparado para tomar decisiones con su cónyuge o con otros herederos? Un seguro de socios puede aportar liquidez para financiar la compra de una participación si esa compra y sus condiciones quedaron previstas en un acuerdo.',
  pasos:[
   ['Acuerden cómo cambia la propiedad','Distingan entre el derecho de los herederos a recibir valor y quién tendrá voz en la operación.'],
   ['Definan el precio y quién compra','Acordar hoy la valuación, las condiciones de compra y el comprador reduce decisiones en plena transición.'],
   ['Alineen contrato y seguro','Revisen estatutos y convenio de socios, quién será titular y beneficiario, y cómo se usará la liquidez.']
  ],
  fiscal:'El tratamiento fiscal depende de quién contrata y quién recibe el pago, del convenio y de cómo se compre o transmita la participación. Una póliza para financiar una compra entre socios tiene un tratamiento propio. La deducción prevista para técnicos y dirigentes no se traslada automáticamente.'
 }
};

const preguntas={
 continuidad:'Si mañana usted se ausenta, ¿quién tiene la información y la autoridad para mantener el negocio en marcha?',
 sucesion:'¿A quién le está transfiriendo hoy las decisiones que sostienen el futuro de su empresa?',
 herencia:'¿Qué quiere dejar a su familia y qué reglas permitirán que la empresa siga operando?',
 salida:'¿Quiere seguir trabajando siempre en la empresa? Defina cuándo quiere salir, quién asumirá sus funciones y qué ingreso necesitará para el retiro.'
};

function textosSugeridos({tema,enfoque}){
 const base=narrativa[tema];
 return {
  titulo:{
   continuidad:base.titulo,
   sucesion:'Prepare el relevo de su empresa',
   herencia:'Proteja su patrimonio y la continuidad del negocio',
   salida:'Prepare su salida y el futuro de su empresa'
  }[enfoque],
  parrafo:base.texto,
  frase:tema==='socios'
   ?'Acordemos quién compraría la participación, cómo se valuaría y de dónde saldría el dinero.'
   :'Revisemos su plan de continuidad y definamos el primer paso.'
 };
}

function formato(moneda){
 if(moneda==='UDIS')return n=>new Intl.NumberFormat('es-MX',{maximumFractionDigits:2}).format(n/100)+' UDIS';
 return n=>new Intl.NumberFormat('es-MX',{style:'currency',currency:moneda,maximumFractionDigits:n%100?2:0}).format(n/100);
}

function grafica(estudios,importe){
 const ultimo=Math.max(...estudios.map(m=>m.tabla.at(-1).anio));
 const max=Math.max(1,...estudios.flatMap(m=>m.tabla.flatMap(f=>[f.acumulado,f.efectivo])));
 const x=anio=>82+anio/ultimo*574,y=valor=>164-valor/max*131;
 const colores=['#103a62','#dc650e'];
 const lineas=estudios.map((m,i)=>['efectivo','acumulado'].map(campo=>{
  const puntos=[[0,0],...m.tabla.map(f=>[f.anio,f[campo]])].map(([a,v])=>x(a).toFixed(1)+','+y(v).toFixed(1)).join(' ');
  return `<polyline points="${puntos}" stroke="${colores[i]}" stroke-width="3" fill="none"${campo==='acumulado'?' stroke-dasharray="6 4"':''}/>`;
 }).join('')).join('');
 return `<svg viewBox="0 0 680 193" role="img" aria-label="Gráfica anual de primas acumuladas y valor en efectivo proyectado">
 ${[0,0.5,1].map(f=>`<line x1="82" x2="656" y1="${y(max*f)}" y2="${y(max*f)}" stroke="#cbd8e2"/><text x="78" y="${y(max*f)+4}" text-anchor="end" font-size="10">${escapar(importe(Math.round(max*f)))}</text>`).join('')}
 ${lineas}<text x="82" y="182" font-size="11">Inicio</text><text x="656" y="182" font-size="11" text-anchor="end">Año ${ultimo}</text></svg>
 <p class="nota">${estudios.length===2?'Azul: estudio A · Naranja: estudio B. ':''}Línea continua: efectivo proyectado · Línea punteada: primas acumuladas.</p>`;
}

function hojasFiscales(estudios,perfil){
 if(!perfil)return [];
 const hojas=[];
 for(const [i,estudio] of estudios.entries()){
  const {filas,total}=calcularNeto(estudio.tabla,perfil);
  const importe=formato('MXN');
  const nombre=estudios.length===1?'Estudio GNP':'Estudio '+(i?'B':'A');
  for(let inicio=0;inicio<filas.length;inicio+=18){
   const grupo=filas.slice(inicio,inicio+18);
   hojas.push(`<div class="marca">EJERCICIO FISCAL ILUSTRATIVO · ${nombre} · MXN</div>
   <h2>Desembolso neto estimado${inicio?' · Continuación':''}</h2>
   <p class="nota">Supuestos del perfil: base ISR ${perfil.baseIsr}% de la prima y tasa marginal ${perfil.tasaIsr}%. Base PTU ${perfil.basePtu}% de la prima y reducción efectiva ${perfil.tasaPtu}%.</p>
   <div class="totales-fiscales">
    <div>Primas pagadas a GNP<strong>${importe(total.prima)}</strong></div>
    <div>Efecto estimado en ISR<strong>${importe(total.isr)}</strong></div>
    <div>Reducción estimada de PTU<strong>${importe(total.ptu)}</strong></div>
    <div>Desembolso neto del plan<strong>${importe(total.neto)}</strong></div>
   </div>
   <table class="tabla-fiscal" aria-label="Desembolso neto por año"><thead><tr>
    <th>Año</th><th>Prima GNP</th><th>Efecto ISR</th><th>Reducción PTU</th><th>Desembolso neto</th>
   </tr></thead><tbody>
   ${grupo.map(f=>`<tr><th scope="row">${f.anio}</th><td>${importe(f.prima)}</td><td>${importe(f.isr)}</td><td>${importe(f.ptu)}</td><td class="neto">${importe(f.neto)}</td></tr>`).join('')}
   </tbody></table>
   <p class="nota">La empresa paga a GNP la prima completa. El neto resta el efecto estimado de ISR y de PTU. Una PTU menor también reduce el monto que se resta para determinar el ISR. Por eso el efecto en ISR se calcula sobre la deducción supuesta de la prima menos la reducción estimada de PTU.</p>
   <p class="nota">El ejercicio aproxima ambos efectos en el mismo periodo. El resultado real depende del régimen, la utilidad, el reparto aplicable y cuándo se paga la PTU. Las cifras suman las primas anuales visibles de GNP y pueden diferir del acumulado impreso por redondeo.</p>
   <p class="nota fuentes"><a href="${diputado}/pdf/LISR.pdf">LISR, art. 9</a> · <a href="${diputado}/pdf/LFT.pdf">Ley Federal del Trabajo, arts. 117 a 127</a></p>`);
  }
 }
 return hojas;
}

function vista(modelo,logos={},opciones={}){
 const {tema,enfoque,estudios,etapa='general'}=modelo;
 const etapas=Object.hasOwn(ETAPAS,etapa)?[ETAPAS[etapa]]:Object.values(ETAPAS);
 const metrica=narrativa[tema],nombre=TEMAS[tema];
 const sugeridos=textosSugeridos(modelo);
 const titulo=opciones.titulo||sugeridos.titulo,cierre=opciones.frase||sugeridos.frase;
 const detalleFiscal=hojasFiscales(estudios,opciones.perfilFiscal);
 const cabecera=`<header>${logos.quillum?`<img src="${escapar(logos.quillum)}" alt="QUILLUM">`:'<b>QUILLUM</b>'}${logos.gnp&&estudios.length?`<img src="${escapar(logos.gnp)}" alt="GNP">`:''}</header>`;
 const pie=n=>`<footer>QUILLUM SEGUROS Y FIANZAS · PROPUESTA ILUSTRATIVA <b>${n}/${2+detalleFiscal.length}</b></footer>`;
 const referencias=`<p class="nota fuentes">Fuentes: <a href="${inegi}">INEGI · EDN 2023</a> · <a href="${diputado}/pdf/LISR.pdf">LISR, arts. 18 y 27</a> · <a href="${diputado}/regley/Reg_LISR_060516.pdf">Reglamento de la LISR, art. 51</a> · <a href="${marcos}">Daniel Marcos · Cómo pasar de emprendedor a CEO</a> · <a href="${denue}">DENUE</a> · <a href="${rpc}">Registro Público de Comercio</a>${tema==='socios'?` · <a href="${connelly}">Corte Suprema de EE. UU. · Connelly (2024)</a>`:''}</p>`;
 const fiscalHtml=`<section class="fiscal"><h3>Implicaciones fiscales en México</h3><p>${metrica.fiscal}</p>${estudios.length?'<p>Las cifras del estudio se presentan antes de efectos fiscales.</p>':''}</section>`;
 const fin=`<p class="cierre">${escapar(cierre)}</p>`;
 const acciones=`<h3>Acuerdos que puede preparar desde hoy</h3>
 <div class="pasos">${metrica.pasos.map(([t,p])=>`<article class="paso"><h3>${t}</h3><p>${p}</p></article>`).join('')}</div>`;
 let cifras=`<section class="hoja hoja-datos">${cabecera}<div class="marca">${escapar(nombre.toUpperCase())}</div>
 <h2>De la planificación a los acuerdos</h2>${acciones}${fiscalHtml}${fin}${referencias}${pie(2)}</section>`;
 if(estudios.length){
  const moneda=estudios[0].campos.moneda.valor.replace(/^DOLARES$/,'USD'),importe=formato(moneda);
  const filas=[
   ['Tipo de estudio',m=>m.tipoEstudio||'Dotal de GNP'],
   ['Edad inicial ilustrada',m=>m.tabla[0].edad+' años'],
   ['Plazo del plan',m=>m.campos.plazoPlan.valor+' años'],
   ['Plazo de aportaciones',m=>m.campos.plazoPago.valor+' años'],
   ['Prima anual inicial',m=>importe(m.tabla[0].aportacion)],
   ['Protección inicial por fallecimiento',m=>importe(m.tabla[0].proteccion)],
   ['Primas acumuladas al final',m=>importe(m.tabla.at(-1).acumulado)],
   ['Efectivo proyectado al vencimiento',m=>importe(m.tabla.at(-1).efectivo)]
  ];
  const cobertura=estudios.map((m,i)=>{
   const acreditadas=m.coberturas.filter(c=>['invalidez','exencion'].includes(c.tipo));
   return acreditadas.length?`<p class="nota"><b>${estudios.length===2?'Estudio '+(i?'B':'A')+' · ':''}Invalidez acreditada</b> · ${acreditadas.map(c=>escapar(c.nombre)+(c.suma?' · suma inicial '+importe(c.suma):'')).join(' · ')}.</p>`:'';
  }).join('');
  cifras=`<section class="hoja hoja-datos">${cabecera}<div class="marca">ILUSTRACIONES GNP · ${escapar(moneda)}</div>
  <h2>${estudios.length===2?'Compare los dos estudios':'Qué muestra el estudio'}</h2>
  ${tema==='socios'?'<p class="nota">Los estudios Dotal ilustran las primas y la protección. El convenio de socios define la compra de participaciones.</p>':''}
  ${estudios.some(m=>m.tipoEstudio==='Dotal de GNP')?'<p class="nota">Los importes del Dotal se usan como referencia. La ilustración por sí sola no acredita una póliza de Técnicos y Dirigentes ni su tratamiento fiscal.</p>':''}
  <table aria-label="Datos del estudio"><thead><tr><th>Concepto</th>${estudios.map((_,i)=>`<th>${estudios.length===1?'Estudio GNP':i?'Estudio B':'Estudio A'}</th>`).join('')}</tr></thead><tbody>
  ${filas.map(([etiqueta,leer])=>`<tr><th scope="row">${etiqueta}</th>${estudios.map(m=>`<td>${escapar(leer(m))}</td>`).join('')}</tr>`).join('')}</tbody></table>
  <h3>Cómo evolucionan las primas y el efectivo</h3>${grafica(estudios,importe)}
  <p class="nota">La gráfica usa cada horizonte original. El valor en efectivo es proyectado. La protección por fallecimiento es una cobertura separada.</p>
  ${cobertura}${acciones}${fiscalHtml}${fin}${referencias}${pie(2)}</section>`;
 }
 return `<!doctype html><html lang="es"><head><meta charset="utf-8"><title>QUILLUM · ${escapar(nombre)}</title>
 <style>
 *{box-sizing:border-box}body{margin:0;background:#e8eff4;color:#092e50;font:14px Arial,sans-serif}.hoja{position:relative;width:794px;min-height:1123px;margin:12px auto;background:#fff;padding:27px 35px 60px}
 header{display:flex;justify-content:space-between;align-items:center;height:52px;margin-bottom:13px}header img{width:170px;height:50px;object-fit:contain}
 h1,h2{font-family:Georgia,serif;margin:10px 0;overflow-wrap:anywhere}h1{font-size:37px;line-height:1.07}h2{font-size:27px}h3{font-size:16px;margin:8px 0}
 p{line-height:1.4;margin:8px 0;overflow-wrap:anywhere}.marca{color:#49677e;font-size:10px;letter-spacing:.13em}.proposito{font-size:16px}
 .pregunta,.dato,.paso,.fiscal,.cierre{padding:10px 12px;border-radius:8px}.pregunta{font-weight:bold;background:#fff1e5;border-left:4px solid #ec700e;margin:16px 0}
 .pasos{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:10px;margin:15px 0}.paso{background:#edf5fa}.paso p{font-size:13px}.hoja-datos .pasos{margin:6px 0}.hoja-datos .paso{padding:6px 8px}.hoja-datos .paso h3{font-size:12px;margin:4px 0}.hoja-datos .paso p{font-size:11px;margin:3px 0}
 .etapas{margin:10px 0}.etapas>p{margin:3px 0 6px}.niveles{display:flex;gap:8px}.niveles article{flex:1;background:#f1f6fa;padding:8px;border-radius:7px;font-size:11px}.niveles p{margin:4px 0 0}.dato{background:#edf5fa;font-size:12px}.dato p{margin:4px 0}.dato h3{color:#9c4909}.fiscal{background:#fff4e9;margin:10px 0}.fiscal h3{margin:0 0 6px}.fiscal p{font-size:11px;margin:5px 0}
 .totales-fiscales{display:grid;grid-template-columns:repeat(4,minmax(0,1fr));gap:7px;margin:12px 0}
 .totales-fiscales>div{padding:9px 7px;background:#edf5fa;border-radius:8px;font-size:10px}
 .totales-fiscales strong{display:block;font-size:16px;margin-top:5px;overflow-wrap:anywhere}
 .totales-fiscales>div:last-child{background:#103a62;color:white}.tabla-fiscal td,.tabla-fiscal th{padding:5px 6px}
 .tabla-fiscal .neto{font-weight:bold;background:#fff2e5}
 .comentarios{padding:9px 12px;margin:10px 0;background:#f1f6fa;border-left:3px solid #ec700e}.comentarios h3{margin:0}.comentarios p{margin:4px 0 0;font-size:12px}.cierre{background:#092e50;color:white}.nota{font-size:10.5px;color:#465e71}.fuentes a{color:#103a62}footer{position:absolute;bottom:22px;left:35px;right:35px;font-size:10px;color:#456278}footer b{float:right}
 table{border-collapse:collapse;width:100%;font-variant-numeric:tabular-nums;font-size:12px}tr:nth-child(even){background:#f1f6fa}th,td{text-align:left;padding:7px;border-bottom:1px solid #d3dfe6}thead th{color:white;background:#103a62}svg{width:100%;height:176px;display:block}
 @media screen and (max-width:793px){.hoja{width:100%;min-height:100vh}.pasos{grid-template-columns:1fr}}
 @media print{.hoja{width:210mm;height:297mm;min-height:0;margin:0;break-after:page}.hoja:last-child{break-after:auto}@page{size:A4;margin:0}}
 </style></head><body><main>
 <section class="hoja">${cabecera}<div class="marca">${escapar(nombre.toUpperCase())} · ${escapar(ENFOQUES[enfoque].toUpperCase())}</div>
 <h1>${escapar(titulo)}</h1><p class="proposito">${escapar(opciones.parrafo||metrica.texto)}</p>
 ${opciones.parrafo&&opciones.parrafo!==sugeridos.parrafo?`<p>${metrica.texto}</p>`:''}
 <p class="pregunta">${preguntas[enfoque]}</p>
 ${tema==='socios'?'<p class="nota">Un ejemplo documentado en Estados Unidos es el caso Connelly, donde una empresa contrató seguros de vida para financiar la recompra de acciones. En México, el mecanismo debe diseñarse conforme a los estatutos y al tratamiento fiscal local.</p>':''}
 <section class="etapas"><h3>¿En qué etapa está su empresa?</h3>
 <p class="nota">Primeras tres etapas del modelo de Daniel Marcos sobre cómo evoluciona el liderazgo.</p>
 <div class="niveles">${etapas.map(({titulo,texto})=>`<article><b>${titulo}</b><p>${texto}</p></article>`).join('')}</div></section>
 <aside class="dato"><h3>Qué muestran los datos</h3>
 <p><b>México.</b> INEGI estima que cerraron <b>1.4 millones de establecimientos</b> micro, pequeños y medianos entre mayo de 2019 y mayo de 2023 en manufactura, comercio y servicios privados no financieros. El estudio no permite saber cuántos cierres ocurrieron por la muerte del dueño o de una persona clave.</p>
 <p>Para estudiar ese riesgo en México, se puede dar seguimiento a casos documentados y contrastar la operación de los establecimientos en DENUE con los cambios societarios inscritos en el Registro Público de Comercio.</p></aside>
 ${opciones.comentarios?`<aside class="comentarios"><h3>Comentarios del asesor</h3><p>${escapar(opciones.comentarios)}</p></aside>`:''}
 ${pie(1)}</section>${cifras}
 ${detalleFiscal.map((html,i)=>`<section class="hoja">${cabecera}${html}${pie(3+i)}</section>`).join('')}
 </main></body></html>`;
}
module.exports={vista,textosSugeridos};
