const {TEMAS,ENFOQUES,ETAPAS}=require('./modelo.cjs');
const {calcularNeto}=require('./neto-fiscal.cjs');
const escapar=texto=>String(texto??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));

const diputado='https://www.diputados.gob.mx/LeyesBiblio';
const connelly='https://www.supremecourt.gov/opinions/23pdf/23-146_i42j.pdf';
const marcos='https://blog.growthinstitute.com/es/como-pasar-de-emprendedor-a-ceo';
const venta='https://www.sba.gov/business-guide/manage-your-business/close-or-sell-your-business';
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

// Títulos probados: cuatro por tema y enfoque, cada uno con un objetivo distinto
// (pregunta de riesgo, consecuencia, beneficio y llamado a planear).
const TITULOS={
 clave:{
  continuidad:['¿Quién sostiene el negocio si falta la persona clave?','¿Qué pasa con sus clientes el día que usted no conteste?','Su empresa no debería detenerse si usted falta','Liquidez para que la operación siga, pase lo que pase'],
  sucesion:['Prepare el relevo de su empresa','¿Quién tomaría hoy sus decisiones si usted no pudiera?','Un relevo ordenado empieza antes de necesitarlo','Forme a su sucesor con tiempo y respaldo'],
  herencia:['Proteja su patrimonio y la continuidad del negocio','Que su familia reciba una empresa en marcha, no un problema','Lo que construyó debe seguir generando valor para los suyos','Su empresa también es parte de su herencia'],
  salida:['Prepare su salida y el futuro de su empresa','Una empresa que funciona sin usted vale más','¿Cuándo quiere dejar de operar su empresa?','Planee su retiro sin poner en riesgo el negocio']
 },
 socios:{
  continuidad:['¿Con quién dirigiría la empresa si su socio faltara?','Que la sociedad siga en marcha si falta uno de ustedes','Un acuerdo hoy evita una negociación difícil mañana','Proteja la sociedad que construyeron juntos'],
  sucesion:['Acuerden hoy cómo cambia la propiedad de la empresa','¿Quién se queda con la participación de cada socio?','Un relevo entre socios sin conflictos','Definan el precio y el comprador antes de necesitarlos'],
  herencia:['Que su familia reciba valor y la empresa siga operando','Proteja a la familia de cada socio y a la sociedad','La herencia de un socio no tiene que detener la empresa','Valor justo para los herederos, continuidad para la empresa'],
  salida:['Planeen la salida de cada socio con reglas claras','¿Con qué dinero se compraría la parte de un socio?','Una salida ordenada protege a todos los socios','Que el retiro de un socio no frene a la empresa']
 }
};

// Textos de portada fijos: tres por tema y enfoque (el primero es el texto base). Se eligen en la
// plataforma; tienen una extensión similar para no mover el resto de la hoja.
const PORTADAS={
 clave:{
  continuidad:[null,
   'Hay empresas que no cierran por falta de clientes, sino por la falta de una persona. Si quien vende, negocia o decide ya no está, los ingresos se detienen y los gastos siguen. El seguro de Hombre Clave aporta liquidez para que la empresa resista ese golpe.',
   'Su empresa tiene seguro para el edificio, el inventario y los vehículos. ¿Y para la persona que hace que todo eso produzca? El seguro de Hombre Clave protege el activo más difícil de reemplazar: el talento que sostiene las ventas y las decisiones.'],
  sucesion:['Toda empresa tendrá un relevo; la pregunta es si será planeado o forzado. Si quien dirige falta antes de tiempo, el sucesor hereda decisiones sin preparación y sin recursos. El seguro de Hombre Clave aporta liquidez para que la transición no ponga en riesgo la operación.',
   'Un relevo no se improvisa. Formar a quien tomará las decisiones lleva años, y una ausencia inesperada puede adelantarlo de golpe. El seguro de Hombre Clave da a la empresa recursos y tiempo para completar la transición, aunque llegue antes de lo planeado.',
   'El día que usted falte, alguien tendrá que firmar, decidir y responder a clientes y bancos. Si esa persona no está lista, la empresa lo resentirá. El seguro de Hombre Clave aporta liquidez para sostener la operación mientras el relevo toma el mando.'],
  herencia:['Para su familia, la empresa es patrimonio solo si sigue funcionando. Si usted falta, alguien tendrá que pagar nómina, atender clientes y tomar decisiones mientras se resuelve la sucesión. El seguro de Hombre Clave aporta la liquidez para cuidar ese patrimonio.',
   'Una empresa sin rumbo puede pasar de patrimonio a problema para su familia. Deudas, nómina y clientes no esperan a que se resuelva la sucesión. El seguro de Hombre Clave aporta liquidez para que la empresa siga operando y conserve su valor para los suyos.',
   'Lo que construyó durante años puede perder gran parte de su valor en pocos meses si nadie lo dirige. El seguro de Hombre Clave protege la continuidad de la empresa para que su familia herede un negocio en marcha y no una carga.'],
  salida:['Su retiro depende de que la empresa siga generando valor sin usted. Si falta antes de completar la transición, ese plan puede venirse abajo. El seguro de Hombre Clave protege a la empresa mientras usted prepara su salida y transfiere el mando.',
   'Una empresa que depende de su dueño vale menos y es más difícil de vender. Prepararla para operar sin usted es la mejor forma de proteger su retiro. El seguro de Hombre Clave cubre el riesgo de una ausencia mientras ese plan se completa.',
   '¿Su empresa puede funcionar un mes sin usted? Si la respuesta es no, su retiro depende de que nada le pase antes. El seguro de Hombre Clave da a la empresa liquidez para sostenerse mientras usted prepara su salida.']
 },
 socios:{
  continuidad:[null,
   'Hoy toman las decisiones entre socios. Mañana podría sentarse a la mesa alguien que nunca eligieron: el cónyuge o los herederos de su socio. Un acuerdo de compra respaldado por un seguro de socios evita que la empresa quede detenida en una negociación.',
   'Una sociedad se construye con confianza, pero se protege con acuerdos. Si uno de los socios falta, la empresa necesita reglas claras y dinero disponible para comprar su parte. El seguro de socios aporta esa liquidez ante un siniestro cubierto.'],
  sucesion:['El relevo entre socios no se resuelve con buena voluntad, sino con reglas y dinero disponible. Si uno de ustedes falta, la empresa necesita saber quién compra su parte y con qué recursos. El seguro de socios aporta la liquidez para cumplir ese acuerdo.',
   'Si no deciden hoy cómo cambia la propiedad, lo decidirán otros después y en el peor momento. Acordar precio, comprador y plazos mientras todos pueden opinar, y respaldarlo con un seguro de socios, convierte una crisis en un proceso ordenado.',
   '¿Quién se queda con la participación de cada socio cuando llegue el relevo? Sin una respuesta por escrito, la sucesión puede dividir a la empresa. El seguro de socios aporta la liquidez para que el acuerdo se cumpla.'],
  herencia:['Si su socio fallece, su familia hereda su participación, pero no necesariamente su lugar en la empresa. Un acuerdo de compra respaldado por un seguro de socios permite pagarles un valor justo y que la sociedad siga operando sin conflictos.',
   'La familia de su socio merece recibir un valor justo, y la empresa merece seguir operando. Sin un acuerdo financiado, ambos objetivos chocan. El seguro de socios permite pagar la participación a los herederos sin descapitalizar a la empresa.',
   'Heredar acciones no es lo mismo que saber dirigir una empresa. Un seguro de socios puede financiar la compra de la participación para que la familia reciba su valor en efectivo y la sociedad conserve el control.'],
  salida:['Toda sociedad cambia algún día por el retiro o el fallecimiento de un socio. Lo que define el resultado es si existe un precio pactado y dinero para pagarlo. El seguro de socios cubre el escenario más difícil: que uno de ustedes falte antes de tiempo.',
   'Cuando un socio quiere salir o falta, la pregunta no es si la empresa puede comprar su parte, sino con qué dinero. Pactar el precio hoy y respaldarlo con un seguro de socios evita que esa compra descapitalice a la sociedad.',
   'Una salida sin reglas puede terminar en una disputa que frene a la empresa. Definir desde ahora precio, plazos y financiamiento protege a quien se va y a quienes se quedan; el seguro de socios respalda el caso de fallecimiento.']
 }
};
for(const tema of Object.keys(PORTADAS))for(const lista of Object.values(PORTADAS[tema]))lista[0]??=narrativa[tema].texto;
const portadaElegida=(tema,enfoque,indice)=>{const lista=PORTADAS[tema][enfoque];return lista[Number.isInteger(indice)&&indice>=0&&indice<lista.length?indice:0];};

const preguntasSocios={
 continuidad:'Si mañana falta uno de los socios, ¿quién decide en la empresa y quién se queda con su participación?',
 sucesion:'¿Ya acordaron qué pasa con la participación de cada socio cuando llegue el relevo?',
 herencia:'Si alguno de ustedes falta, ¿qué recibirá su familia y quién tendrá voz en la empresa?',
 salida:'Si un socio quiere retirarse o falta, ¿a qué precio y con qué dinero se compraría su parte?'
};

const preguntas={
 continuidad:'Si mañana usted se ausenta, ¿quién tiene la información y la autoridad para mantener el negocio en marcha?',
 sucesion:'¿A quién le está transfiriendo hoy las decisiones que sostienen el futuro de su empresa?',
 herencia:'¿Qué quiere dejar a su familia y qué reglas permitirán que la empresa siga operando?',
 salida:'¿Quiere seguir trabajando siempre en la empresa? Defina cuándo quiere salir, quién asumirá sus funciones y qué ingreso necesitará para el retiro.'
};

function textosSugeridos({tema,enfoque}){
 const base=narrativa[tema];
 const titulos=TITULOS[tema][enfoque];
 return {
  titulo:titulos[0],titulos,
  parrafo:base.texto,portadas:PORTADAS[tema][enfoque],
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
 <p class="nota">${estudios.length===2?'Azul: opción A · Naranja: opción B. ':''}Línea continua: efectivo proyectado · Línea punteada: primas acumuladas.</p>`;
}

function graficaFiscal(filas,importe){
 const max=Math.max(1,...filas.map(f=>f.prima));
 const x=i=>85+i/Math.max(1,filas.length-1)*555;
 const y=valor=>110-valor/max*84;
 const puntos=campo=>filas.map((f,i)=>`${x(i).toFixed(1)},${y(f[campo]).toFixed(1)}`).join(' ');
 const ultimo=filas.at(-1);
 return `<figure class="grafica-fiscal">
 <figcaption><b>Prima anual y desembolso neto</b><span><i></i> Prima GNP <i></i> Neto estimado</span></figcaption>
 <svg viewBox="0 0 666 137" role="img" aria-label="Gráfica de la prima y el desembolso neto por año de aportación">
 ${[0,0.5,1].map(f=>`<path d="M85 ${y(max*f)}H640" stroke="#d3dfe6"/>
 <text x="80" y="${y(max*f)+4}" text-anchor="end" font-size="10">${escapar(importe(Math.round(max*f)))}</text>`).join('')}
 <polyline points="${puntos('prima')}" fill="none" stroke="#dc650e" stroke-width="3"/>
 <polyline points="${puntos('neto')}" fill="none" stroke="#103a62" stroke-width="3"/>
 <text x="85" y="128" font-size="10">Año ${filas[0].anio}</text>
 ${filas.length>1?`<text x="640" y="128" font-size="10" text-anchor="end">Año ${ultimo.anio}</text>`:''}</svg>
 </figure>`;
}

function hojasAnuales(estudios,perfil){
 const hojas=[];
 const porcentaje=new Intl.NumberFormat('es-MX',{style:'percent',signDisplay:'exceptZero',maximumFractionDigits:1});
 const multiple=new Intl.NumberFormat('es-MX',{maximumFractionDigits:2});
 for(const [i,estudio] of estudios.entries()){
  const ejercicio=perfil?calcularNeto(estudio.tabla,perfil):null;
  const moneda=estudio.campos.moneda.valor.replace(/^DOLARES$/,'USD'),importe=formato(moneda);
  const nombre=estudios.length===1?'GNP':'GNP · Opción '+(i?'B':'A');
  const filas=estudio.tabla.map((f,j)=>({...f,...ejercicio?.filas[j]}));
  const final=filas.at(-1), ultimoPago=filas.findLast(f=>f.aportacion>0);
  const sinPago=ultimoPago.anio+1===final.anio?'En el año '+final.anio:'Del año '+(ultimoPago.anio+1)+' al '+final.anio;
  const total=ejercicio?.total;
  const diferencia=perfil?final.efectivo-total.neto:0;
  const resumen=perfil?`
   <p class="nota">Supuestos del perfil · Base ISR ${perfil.baseIsr}% de la prima y tasa marginal ${perfil.tasaIsr}%. Base PTU ${perfil.basePtu}% de la prima y reducción efectiva ${perfil.tasaPtu}%.</p>
   <div class="totales-fiscales">
    <div>Primas pagadas a GNP<strong>${importe(total.prima)}</strong></div>
    <div>Beneficio fiscal estimado<strong>${importe(total.prima-total.neto)}</strong></div>
    <div class="total-neto">Desembolso neto del plan<strong>${importe(total.neto)}</strong></div>
    <div class="total-efectivo">Efectivo proyectado al vencimiento<strong>${importe(final.efectivo)}</strong></div>
   </div>
   <div class="diferencia-fiscal">
    <span>Diferencia entre el efectivo y el neto <strong>${importe(diferencia)}</strong></span>
    ${total.neto>0?`<span><strong>${multiple.format(final.efectivo/total.neto)} veces</strong> el desembolso neto · ${porcentaje.format(diferencia/total.neto)} sobre el neto</span>`:''}
   </div>
   <p class="nota">Comparación de importes de todo el plazo antes de impuestos al cobrar. El porcentaje expresa la diferencia sobre el neto. La comparación abarca todo el plazo del plan.</p>`:'';
  for(let inicio=0;inicio<filas.length;){
   const grupo=filas.slice(inicio,inicio+(perfil&&!inicio?15:18));
   hojas.push(`<div class="marca">${perfil?'EJERCICIO FISCAL ILUSTRATIVO':'CALENDARIO DEL PLAN'} · ${nombre} · ${moneda}</div>
   <h2>${perfil?'Primas y desembolso neto':'Primas año por año'}${inicio?' · Continuación':''}</h2>
   ${inicio?'':resumen}
   ${perfil&&!inicio?graficaFiscal(ejercicio.filas.filter(f=>f.prima>0),importe):''}
   <table class="tabla-fiscal" aria-label="${perfil?'Desembolso neto por año':'Primas año por año'}"><thead><tr>
    <th>Año</th><th>Prima GNP</th>
    ${perfil?'<th>Efecto ISR</th><th>Reducción PTU</th><th>Beneficio fiscal total</th><th>Desembolso neto</th>':'<th>Efectivo proyectado</th>'}
    <th>Seguro de vida</th>
   </tr></thead><tbody>
   ${grupo.map(f=>`<tr${f.anio===ultimoPago.anio?' class="ultimo-pago"':f.aportacion?'':' class="sin-prima"'}><th scope="row">${f.anio}</th>
    <td>${importe(f.aportacion)}</td>
    ${perfil?`<td>${importe(f.isr)}</td><td>${importe(f.ptu)}</td><td>${importe(f.prima-f.neto)}</td><td class="neto">${importe(f.neto)}</td>`:`<td>${importe(f.efectivo)}</td>`}
    <td>${importe(f.proteccion)}</td></tr>`).join('')}
   </tbody></table>
   ${inicio+grupo.length===filas.length?`<p class="calendario-cierre"><b>Última aportación · Año ${ultimoPago.anio}.</b> ${ultimoPago.anio<final.anio?`${sinPago} la prima es de ${importe(0)}. `:''}Al vencimiento, GNP proyecta ${importe(final.efectivo)} en efectivo.</p>`:''}
   ${perfil?`<p class="nota">La empresa paga a GNP la prima completa. Una PTU menor también reduce el monto que se resta para determinar el ISR. El efecto en ISR usa la deducción supuesta de la prima menos la reducción estimada de PTU.</p>
   <p class="nota">El ejercicio aproxima ambos efectos en el mismo periodo. El resultado depende del régimen, la utilidad, el reparto y cuándo se paga la PTU. El total de primas para el ejercicio suma las cuotas anuales y puede diferir del acumulado de GNP por redondeo.</p>
   <p class="nota fuentes"><a href="${diputado}/pdf/LISR.pdf">LISR, art. 9</a> · <a href="${diputado}/pdf/LFT.pdf">Ley Federal del Trabajo, arts. 117 a 127</a></p>`:''}`);
   inicio+=grupo.length;
  }
 }
 return hojas;
}

const CARGA_COMPLETA=420,CARGA_MAXIMA=860;
function vista(modelo,logos={},opciones={}){
 const {tema,enfoque,estudios,etapa='general'}=modelo;
 const etapas=Object.hasOwn(ETAPAS,etapa)?[ETAPAS[etapa]]:Object.values(ETAPAS);
 const metrica=narrativa[tema],nombre=TEMAS[tema];
 const sugeridos=textosSugeridos(modelo);
 const titulo=opciones.titulo||sugeridos.titulo,cierre=opciones.frase||sugeridos.frase;
 const detalleAnual=hojasAnuales(estudios,opciones.perfilFiscal);
 // Texto variable de la portada: si los comentarios del asesor son largos, el bloque de datos se reduce para no desbordar la hoja.
 const carga=(opciones.comentarios||'').length+(tema==='socios'?260:0)+Math.max(0,titulo.length-60)*4;
 const cabecera=`<header>${logos.quillum?`<img src="${escapar(logos.quillum)}" alt="QUILLUM">`:'<b>QUILLUM</b>'}${logos.gnp&&estudios.length?`<img src="${escapar(logos.gnp)}" alt="GNP">`:''}</header>`;
 const pie=n=>`<footer>QUILLUM SEGUROS Y FIANZAS · PROPUESTA ILUSTRATIVA <b>${n}/${2+detalleAnual.length}</b></footer>`;
 const referencias=`<p class="nota fuentes">Fuentes · <a href="${diputado}/pdf/LISR.pdf">LISR, arts. 18 y 27</a> · <a href="${diputado}/regley/Reg_LISR_060516.pdf">Reglamento de la LISR, art. 51</a> · <a href="${marcos}">Daniel Marcos · Cómo pasar de emprendedor a CEO</a> · <a href="${venta}">SBA · Preparar la venta de una empresa</a>${tema==='socios'?` · <a href="${connelly}">Corte Suprema de EE. UU. · Connelly (2024)</a>`:''}</p>`;
 const fiscalHtml=`<section class="fiscal"><h3>Implicaciones fiscales en México</h3><p>${metrica.fiscal}</p>${estudios.length?'<p>Las cifras del estudio se presentan antes de efectos fiscales.</p>':''}</section>`;
 const fin=`<p class="cierre">${escapar(cierre)}</p>`;
 const acciones=`<h3>Acuerdos que puede preparar desde hoy</h3>
 <div class="pasos">${metrica.pasos.map(([t,p])=>`<article class="paso"><h3>${t}</h3><p>${p}</p></article>`).join('')}</div>`;
 let cifras=`<section class="hoja hoja-datos">${cabecera}<div class="marca">${escapar(nombre.toUpperCase())}</div>
 <h2>De la planificación a los acuerdos</h2>${acciones}${fiscalHtml}${fin}${referencias}${pie(2+detalleAnual.length)}</section>`;
 if(estudios.length){
  const moneda=estudios[0].campos.moneda.valor.replace(/^DOLARES$/,'USD'),importe=formato(moneda);
  const filas=[
   ['Plan',m=>m.tipoEstudio?.replace(/^Dotal de GNP$/,'Dotal')||'Dotal'],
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
  cifras=`<section class="hoja hoja-datos">${cabecera}<h2>${estudios.length===2?'Comparativo de planes':'Resumen del plan'}</h2>
  <p class="nota">Importes en ${escapar(moneda)}.</p>
  ${tema==='socios'?'<p class="nota">Los estudios Dotal ilustran las primas y la protección. El convenio de socios define la compra de participaciones.</p>':''}
  ${estudios.some(m=>m.tipoEstudio==='Dotal de GNP')?'<p class="nota">Los importes del Dotal se usan como referencia. La ilustración por sí sola no acredita una póliza de Técnicos y Dirigentes ni su tratamiento fiscal.</p>':''}
  <table aria-label="Datos del estudio"><thead><tr><th>Concepto</th>${estudios.map((_,i)=>`<th>${estudios.length===1?'GNP':i?'GNP · Opción B':'GNP · Opción A'}</th>`).join('')}</tr></thead><tbody>
  ${filas.map(([etiqueta,leer])=>`<tr><th scope="row">${etiqueta}</th>${estudios.map(m=>`<td>${escapar(leer(m))}</td>`).join('')}</tr>`).join('')}</tbody></table>
  <h3>Cómo evolucionan las primas y el efectivo</h3>${grafica(estudios,importe)}
  <p class="nota">La gráfica usa cada horizonte original. El valor en efectivo es proyectado. La protección por fallecimiento es una cobertura separada.</p>
  ${cobertura}${acciones}${fiscalHtml}${fin}${referencias}${pie(2+detalleAnual.length)}</section>`;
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
 .totales-fiscales{display:grid;grid-template-columns:repeat(4,minmax(0,1fr));gap:7px;margin:10px 0}
 .totales-fiscales>div{padding:9px 7px;background:#edf5fa;border-radius:8px;font-size:10px}
 .totales-fiscales strong{display:block;font-size:16px;margin-top:5px;overflow-wrap:anywhere}
 .totales-fiscales .total-neto{background:#103a62;color:white}.totales-fiscales .total-efectivo{background:#fff2e5;color:#8d430c}
 .diferencia-fiscal{display:flex;flex-wrap:wrap;gap:4px 12px;justify-content:space-between;padding:7px 10px;background:#edf5fa;border-left:3px solid #ed780b;font-size:12px}
 .calendario-cierre{font-size:11px;padding:7px 9px;background:#edf5fa}.ultimo-pago th,.ultimo-pago td{border-bottom:2px solid #dc650e}.tabla-fiscal td,.tabla-fiscal th{padding:5px 6px}
 .grafica-fiscal{margin:10px 0;padding:9px 10px;background:#f1f6fa;border-radius:8px}
 .grafica-fiscal figcaption{display:flex;gap:8px 16px;flex-wrap:wrap;align-items:center;justify-content:space-between;font-size:12px}
 .grafica-fiscal figcaption span{font-size:10px}.grafica-fiscal i{display:inline-block;width:10px;height:3px;background:#dc650e;vertical-align:middle;margin:0 4px 0 7px}.grafica-fiscal i:nth-of-type(2){background:#103a62}
 .grafica-fiscal svg{height:126px}
 .dato ul{margin:5px 0;padding-left:18px}.dato li{margin:4px 0;line-height:1.35}
 .tabla-fiscal{font-size:11px}.tabla-fiscal .sin-prima{color:#516679;background:#f7f9fb}
 .tabla-fiscal .neto{font-weight:bold;background:#fff2e5}
 .por-que{margin:12px 0 0}.por-que h3{margin:0 0 7px}.por-que>p{font-size:12px;margin:7px 0}
 .cifras-clave{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:8px}
 .cifras-clave>div{background:#fff2e5;border-radius:8px;padding:9px 10px;font-size:11px;line-height:1.35;color:#092e50}
 .cifras-clave strong{display:block;font-family:Georgia,serif;font-size:26px;color:#c2570c;margin-bottom:3px}
 .cifras-clave span{display:block;margin-top:5px;font-size:9.5px;color:#5b6f80}
 .comentarios{padding:9px 12px;margin:10px 0;background:#f1f6fa;border-left:3px solid #ec700e}.comentarios h3{margin:0}.comentarios p{margin:4px 0 0;font-size:12px}.cierre{background:#092e50;color:white}.nota{font-size:10.5px;color:#465e71}.fuentes a{color:#103a62}footer{position:absolute;bottom:22px;left:35px;right:35px;font-size:10px;color:#456278}footer b{float:right}
 table{border-collapse:collapse;width:100%;font-variant-numeric:tabular-nums;font-size:12px}tr:nth-child(even){background:#f1f6fa}th,td{text-align:left;padding:7px;border-bottom:1px solid #d3dfe6}thead th{color:white;background:#103a62}svg{width:100%;height:176px;display:block}
 @media screen and (max-width:793px){.hoja{width:100%;min-height:100vh}.pasos{grid-template-columns:1fr}}
 @media print{.hoja{width:210mm;height:297mm;min-height:0;margin:0;break-after:page}.hoja:last-child{break-after:auto}@page{size:A4;margin:0}}
 </style></head><body><main>
 <section class="hoja">${cabecera}<div class="marca">${escapar(nombre.toUpperCase())} · ${escapar(ENFOQUES[enfoque].toUpperCase())}</div>
 <h1>${escapar(titulo)}</h1><p class="proposito">${portadaElegida(tema,enfoque,opciones.portada)}</p>
 <p class="pregunta">${tema==='socios'?preguntasSocios[enfoque]:preguntas[enfoque]}</p>
 ${tema==='socios'?'<p class="nota">Un ejemplo documentado en Estados Unidos es el caso Connelly, donde una empresa contrató seguros de vida para financiar la recompra de acciones. En México, el mecanismo debe diseñarse conforme a los estatutos y al tratamiento fiscal local.</p>':''}
 ${tema==='socios'?`<aside class="dato"><h3>¿Qué pasaría con la sociedad si uno de ustedes faltara?</h3>
 <p>Sin un acuerdo previo, la participación del socio forma parte de su herencia. Conviene resolver tres frentes mientras todos pueden decidir:</p>
 <ul><li><b>Control.</b> Definan si los herederos entrarían como socios o recibirían el valor de la participación, y cómo lo prevén los estatutos y el convenio.</li>
 <li><b>Valuación.</b> Acuerden desde hoy cómo se calcula el precio de cada participación, para no negociarlo en plena transición.</li>
 <li><b>Liquidez.</b> Definan quién compra y con qué recursos. Un seguro sobre la vida de cada socio puede aportar el dinero para la compra ante un siniestro cubierto.</li></ul>
 </aside>`:`<aside class="dato"><h3>¿Podría seguir operando la empresa si usted faltara?</h3>
 <p>La respuesta depende de tres frentes que conviene resolver antes de que haga falta:</p>
 <ul><li><b>Operación.</b> Defina quién atiende clientes, conserva proveedores y puede autorizar compras, nómina y pagos.</li>
 <li><b>Liquidez.</b> Estime el impacto de perder ventas, pagar gastos fijos y formar un relevo. El seguro puede aportar recursos a la empresa ante un siniestro cubierto.</li>
 <li><b>Venta o sucesión.</b> Antes de negociar, documente procesos, contratos y estados financieros. Acuerde quién toma el mando o compra la participación y con qué recursos.</li></ul>
 </aside>`}
 ${carga<=CARGA_MAXIMA?`<section class="por-que"><h3>¿Por qué es una decisión de negocio y no un gasto?</h3>
 <div class="cifras-clave">
  <div><strong>84%</strong>de las empresas familiares en México no tiene plan de sucesión y 64% no cuenta con planes de emergencia.<span>IFEM · Tecnológico de Monterrey</span></div>
  <div><strong>16%</strong>tiene un plan de sucesión, aunque más de 90% lo considera vital para la continuidad del negocio.<span>PwC · Empresas Familiares en México 2014</span></div>
  <div><strong>81%</strong>de las empresas familiares en México no tiene procesos para preparar a la siguiente generación.<span>IFEM · Tecnológico de Monterrey</span></div>
 </div>
 ${carga<=CARGA_COMPLETA?(tema==='socios'
  ?'<p>Una sociedad cuida sus contratos con clientes, proveedores y bancos, pero pocas veces deja por escrito qué pasa si uno de los socios falta. El Seguro de Socios no sustituye el convenio: le da a la sociedad la liquidez para cumplirlo.</p>'
  :'<p>La empresa asegura su edificio, su inventario y sus vehículos, pero muchas veces no asegura a la persona que genera las ventas, sostiene las relaciones con clientes y bancos o toma las decisiones. El seguro de Hombre Clave no sustituye el plan de sucesión: le da a la empresa liquidez y tiempo para ejecutarlo si esa persona falta antes de lo previsto.</p>'):''}
 <p class="nota fuentes">Fuentes · <a href="https://amp.milenio.com/negocios/84-empresas-familiares-carecen-plan-sucesion">IFEM, Tec de Monterrey (vía Milenio)</a> · <a href="https://forbes.com.mx/?p=146279">PwC, Encuesta a Empresas Familiares en México 2014 (vía Forbes México)</a></p>
 </section>`:''}
 <section class="etapas"><h3>¿En qué etapa está su empresa?</h3>
 <p class="nota"><b>Daniel Marcos</b> es empresario formado en el Tec de Monterrey y cofundador de Growth Institute, escuela de negocios en línea para directores de empresas en crecimiento con más de 70 mil miembros en más de 70 países. Su modelo plantea que, al crecer, el dueño pasa de ejecutar a delegar y luego a dirigir líderes: la prueba es si el equipo puede decidir sin depender de usted. ${etapas.length>1?'Estas son sus primeras tres etapas.':'Esta es la etapa que corresponde a su empresa.'}</p>
 <div class="niveles">${etapas.map(({titulo,texto})=>`<article><b>${titulo}</b><p>${texto}</p></article>`).join('')}</div></section>
 ${opciones.comentarios?`<aside class="comentarios"><h3>Comentarios del asesor</h3><p>${escapar(opciones.comentarios)}</p></aside>`:''}
 ${pie(1)}</section>
 ${detalleAnual.map((html,i)=>`<section class="hoja">${cabecera}${html}${pie(2+i)}</section>`).join('')}
 ${cifras}
 </main></body></html>`;
}
module.exports={vista,textosSugeridos,TITULOS,PORTADAS};
