const {hitos}=require('./modelo.cjs');
const h=valor=>String(valor??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const dinero=(centavos,moneda)=>{
 const maximumFractionDigits=centavos%100?2:0;
 if(moneda==='UDIS')return new Intl.NumberFormat('es-MX',{maximumFractionDigits}).format(centavos/100)+' UDIS';
 return new Intl.NumberFormat('es-MX',{style:'currency',currency:moneda,maximumFractionDigits}).format(centavos/100);
};

function vista(modelo,logos={},opciones={},producto='Trasciende'){
 if(!modelo.tablaValida)throw Error('Revisa la lectura de la ilustración antes de generar la propuesta.');
 const dotal=producto==='Dotal';
 const vencimiento=modelo.tabla.at(-1);
 const periodos=dotal?hitos(modelo).filter(({anio})=>anio<vencimiento.anio):hitos(modelo);
 if(dotal)periodos.push({anio:vencimiento.anio,fila:vencimiento,esVencimiento:true});
 const {titulo='Construya su próximo proyecto',parrafo='',frase='',retiro}=opciones;
 const codigo=modelo.campos.moneda?.valor;
 const moneda={MXN:'MXN',USD:'USD',DOLARES:'USD',UDIS:'UDIS'}[codigo];
 if(!moneda)throw Error('La moneda de la ilustración requiere revisión.');
 const importe=n=>dinero(n,moneda);
 const invalidez=modelo.coberturas.filter(c=>['invalidez','exencion'].includes(c.tipo));
 const tarjeta=({anio,fila,esVencimiento})=>`<article><h3>Año ${anio}${esVencimiento?' · Vencimiento':fila&&!dotal?' · '+fila.edad+' años':''}</h3>${fila?`
 <strong>${importe(fila.efectivo)}</strong><small>${esVencimiento?'Valor en efectivo proyectado al vencimiento':'Valor en efectivo proyectado'}</small>
 <p>Prima acumulada: ${importe(fila.acumulado)}</p>
 ${!esVencimiento?`<p>Protección por fallecimiento: ${importe(fila.proteccion)}</p>`:''}
 ${esVencimiento?'':retiro&&retiro<=fila.efectivo?`<p class="ejemplo">Retiro hipotético: ${importe(retiro)}</p>`:retiro?'<p class="ejemplo">El retiro ilustrativo supera el efectivo proyectado de este año.</p>':''}
 `:'<p>Este año queda fuera de la ilustración.</p>'}</article>`;
 return `<!doctype html><html lang="es"><head><meta charset="utf-8"><title>QUILLUM · ${h(producto)}</title><style>
 *{box-sizing:border-box}body{margin:0;background:#e8eff4;color:#092e50;font:15px Arial,sans-serif}
 .hoja{position:relative;width:794px;min-height:1123px;margin:0 auto;background:white;padding:32px 37px 65px}
 header{display:flex;justify-content:space-between;align-items:center;height:65px;margin-bottom:20px}
 header img{width:175px;height:58px;object-fit:contain}h1,h2{font-family:Georgia,serif;margin:10px 0;overflow-wrap:anywhere}h1{font-size:34px}h2{font-size:24px}
 .marca,small,footer{color:#50697f}.marca{font-size:11px;letter-spacing:.13em}p{line-height:1.4;overflow-wrap:anywhere}
 .resumen,.nota,.cierre,.ejemplo{padding:10px 12px;background:#edf5fa;border-radius:8px}
 .portada{border-left:3px solid #eb6e10;padding-left:12px;font-size:14px}
 .hitos{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:10px}
 article{border-top:3px solid #eb6e10;background:#f2f7fa;padding:12px;border-radius:8px}
 article h3{font-size:15px;margin:0 0 10px}article strong{display:block;font-size:23px;overflow-wrap:anywhere}article p{font-size:12px;margin:9px 0 0}
 small{font-size:11px}.nota{font-size:12px}.ejemplo{background:#fff0df}.cierre{background:#092e50;color:white}
 footer{position:absolute;bottom:25px;left:37px;right:37px;font-size:10px}
 @media screen and (max-width:793px){.hoja{width:100%;min-height:100vh}.hitos{grid-template-columns:1fr}}
 @media print{.hoja{width:210mm;height:297mm;min-height:0}@page{size:A4;margin:0}}
 </style></head><body><main class="hoja">
 <header>${logos.quillum?`<img src="${h(logos.quillum)}" alt="QUILLUM">`:'<b>QUILLUM</b>'}${logos.gnp?`<img src="${h(logos.gnp)}" alt="GNP">`:'<b>GNP</b>'}</header>
 <div class="marca">${dotal?'SEGURO DOTAL · GNP':'AHORRO E INVERSIÓN · TRASCIENDE GNP'}</div><h1>${h(titulo)}</h1>
 ${parrafo?`<p class="portada">${h(parrafo)}</p>`:''}
 <p class="resumen"><b>${h(modelo.campos.plazoPago.valor)} años de aportación</b>${dotal?' · Vencimiento en el año '+h(vencimiento.anio):''} · Prima inicial ${importe(modelo.tabla[0].aportacion)} · Total de primas ${importe(modelo.tabla.at(-1).acumulado)} · ${h(moneda)}</p>
 ${dotal&&Number(modelo.campos.plazoPago.valor)<vencimiento.anio?`<p class="nota">Del año ${Number(modelo.campos.plazoPago.valor)+1} al ${vencimiento.anio} la ilustración muestra prima anual de ${importe(0)}.</p>`:''}
 <h2>Valor en efectivo en distintos años</h2>
 <div class="hitos">${periodos.map(tarjeta).join('')}</div>
 <p class="nota">${dotal?'El valor antes del vencimiento y el valor al vencimiento son escenarios independientes. Antes del vencimiento, la protección por fallecimiento corresponde a los beneficiarios.':'Los años son alternativas independientes de la ilustración original. La protección por fallecimiento corresponde a los beneficiarios.'} ${retiro?'El importe de retiro es un ejemplo. La ilustración no confirma disponibilidad, requisitos ni el efecto sobre el valor futuro o el seguro de vida. Solicite a GNP una proyección que incluya el retiro antes de decidir.':'Para evaluar un retiro parcial, solicite a GNP una proyección con las condiciones y el efecto sobre el plan.'} Los importes proyectados están sujetos a condiciones y retenciones aplicables.</p>
 ${invalidez.length?`<p class="nota">Coberturas por invalidez indicadas en la ilustración: ${invalidez.map(c=>h(c.nombre)).join(' · ')}.</p>`:''}
 ${frase?`<p class="cierre">${h(frase)}</p>`:''}<footer>PROPUESTA ILUSTRATIVA · QUILLUM SEGUROS Y FIANZAS</footer>
 </main></body></html>`;
}
module.exports={vista};
