// Presentación QUILLUM del comparativo de seguro de auto (A4, una hoja; dos si hay 5 aseguradoras).
const {RENGLONES,VISIBLES,calificar,recomendar}=require('./homologacion.cjs');

const escapar=t=>String(t??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const pesos=c=>c===null||c===undefined?'—':'$'+new Intl.NumberFormat('es-MX',{maximumFractionDigits:0}).format(Math.round(c/100));
const MSI_VALIDOS=[3,6,9,12];

function ordenar(homologadas){
 // GNP primero; después de menor a mayor precio.
 return [...homologadas].sort((a,b)=>(b.aseguradora==='gnp')-(a.aseguradora==='gnp')||a.contado-b.contado);
}

const sub=(ok,txt)=>`<small class="${ok?'':'falta'}">${ok?'':'Sin '}${escapar(txt)}</small>`;

function celda(h,r){
 const c=h.celdas[r.id];
 if(!c.incluida)return '<td class="no"><span class="tache" aria-label="No incluida">—</span></td>';
 const l=[];
 if(r.id==='rc'){
  if(c.suma)l.push(`<small>Terceros ${pesos(c.suma)}</small>`);
  if(c.ocupantes)l.push(`<small>+ Ocupantes ${pesos(c.ocupantes)}</small>`);
  if(c.exceso)l.push(`<small>+ Exceso personas ${pesos(c.exceso)}</small>`);
  if(c.ocupantes||c.exceso)l.push(`<small><b>Total ${pesos(c.total)}</b></small>`);
 }else{
  if(c.suma&&r.id!=='dm'&&r.id!=='rt')l.push(`<small>${pesos(c.suma)}</small>`);
  if(c.deducible?.porcentaje!==undefined&&c.deducible?.porcentaje!==null)l.push(`<small>Deducible ${c.deducible.porcentaje}%</small>`);
  if(c.nota)l.push(`<small>${escapar(c.nota)}</small>`);
 }
 return `<td class="si"><span class="palomita" aria-label="Incluida">✓</span>${l.join('')}</td>`;
}

function razones(rec,h,lista,masBarata,mejorCobertura){
 const otras=lista.filter(x=>x!==h);
 const r=[];
 const siguiente=[...otras].sort((a,b)=>a.contado-b.contado)[0];
 if(h===masBarata&&siguiente)r.push(`Es la opción de menor precio: ${pesos(siguiente.contado-h.contado)} menos que ${siguiente.nombre}.`);
 else if(masBarata!==h)r.push(`Cuesta ${pesos(h.contado-masBarata.contado)} más que ${masBarata.nombre}.`);
 const sa=h.celdas.dm.suma||0;
 if(sa&&otras.every(o=>(o.celdas.dm.suma||0)<=sa))r.push(`Asegura el auto por la mayor suma (${pesos(sa)}): recibe más en pérdida total o robo.`);
 if(h===mejorCobertura)r.push(`Tiene la cobertura más completa al comparar coberturas, límites de responsabilidad civil y deducibles.`);
 const faltan=RENGLONES.filter(x=>x.importancia>0&&!h.celdas[x.id].incluida).map(x=>x.id==='extension'?'extensión de RC a otro auto':x.id==='rcExtranjero'?'RC en EUA y Canadá':x.nombre[0].toLowerCase()+x.nombre.slice(1));
 if(faltan.length)r.push(`No incluye ${faltan.join(', ').replace(/, ([^,]*)$/,' ni $1')}; puede valorarse agregarlo.`);
 r.push(`Servicio calificado por su asesor: ${h.servicio} de 5.`);
 return r;
}

function vista(modelo,logos={},opciones={}){
 const lista=ordenar(calificar(modelo.cotizaciones));
 const servicio=opciones.servicio||{};
 const {masBarata:idBarata,mejorCobertura:idCobertura,recomendada:idAuto}=recomendar(lista,servicio);
 const idRecomendada=opciones.recomendada&&lista.some(h=>h.aseguradora===opciones.recomendada)?opciones.recomendada:idAuto;
 const por=id=>lista.find(h=>h.aseguradora===id);
 const elegida=opciones.mejorCobertura;
 const masBarata=por(idBarata),recomendada=por(idRecomendada);
 const mejorCobertura=elegida==='ninguna'?null:(elegida&&por(elegida))||por(idCobertura);
 const base=por('gnp')||lista[0];
 const vehiculo=[base.vehiculo,base.modelo].filter(Boolean).join(' ');
 const fecha=new Intl.DateTimeFormat('es-MX',{dateStyle:'long',timeZone:'America/Monterrey'}).format(new Date());
 const msi=opciones.msi||{};
 const marca=h=>logos[h.aseguradora]
  ?`<img src="${escapar(logos[h.aseguradora])}" alt="${escapar(h.nombre)}">`
  :`<b class="nombre" style="color:${h.color}">${escapar(h.nombre)}</b>`;
 const sa=h=>h.celdas.dm.suma||h.celdas.rt.suma||0;
 const maxSa=Math.max(...lista.map(sa));
 const hayMsi=lista.some(h=>MSI_VALIDOS.includes(Number(msi[h.aseguradora])));
 const tarjeta=h=>{
  const formas=h.formas.filter(f=>f.nombre!=='Contado'&&f.total).map(f=>`${f.nombre} ${pesos(f.total)}`).join(' · ');
  const meses=MSI_VALIDOS.includes(Number(msi[h.aseguradora]))?Number(msi[h.aseguradora]):0;
  const sellos=[h===masBarata?'<span class="sello barata">★ Más barata</span>':'',h===mejorCobertura?'<span class="sello cobertura">★ Mejor cobertura</span>':''].join('');
  return `<article class="tarjeta${h===recomendada?' recomendada':''}">
   ${h===recomendada?'<div class="cinta">Recomendación QUILLUM</div>':''}
   <div class="logo">${marca(h)}</div>
   <div class="sellos">${sellos||'&nbsp;'}</div>
   <p class="precio">${pesos(h.contado)}<span>pago de contado · IVA incluido</span></p>
   <p class="formas">${formas||'Pago anual'}</p>
   ${meses?`<p class="msi">Hasta ${meses} meses sin intereses</p>`:hayMsi?'<p class="msi vacio" aria-hidden="true">&nbsp;</p>':''}
   <div class="suma${sa(h)===maxSa?' mayor':''}"><span>Suma asegurada</span><b>${pesos(sa(h))}</b></div>
   <dl><dt>Deducible DM · Robo</dt><dd>${h.celdas.dm.deducible?.porcentaje??'—'}% · ${h.celdas.rt.deducible?.porcentaje??'—'}%</dd>
   <dt>Servicio</dt><dd class="estrellas" aria-label="${h.servicio} de 5">${'★'.repeat(h.servicio)}<i>${'★'.repeat(5-h.servicio)}</i></dd></dl>
  </article>`;
 };
 const sumas=lista.map(h=>h.celdas.dm.suma||0).filter(Boolean);
 const difSuma=sumas.length>1?Math.max(...sumas)-Math.min(...sumas):0;
 const otras=lista.filter(h=>h.otras.length).map(h=>`<b>${escapar(h.nombre)}:</b> ${escapar(h.otras.map(o=>o.replace(/\s+x\s+aa$/i,'').toLowerCase()).join(', '))}`).join(' · ');
 const descuentos=lista.filter(h=>h.descuentos?.length).map(h=>`<b>${escapar(h.nombre)}</b> ${h.descuentos.map(d=>escapar(d.nombre.toLowerCase().replace(/^\w/,c=>c.toUpperCase()))+' '+pesos(d.monto)).join(' · ')}`).join(' · ');
 const motivos=razones(idRecomendada,recomendada,lista,masBarata,elegida?null:mejorCobertura);
 const vigencias=lista.map(h=>h.vigenciaDias?`${h.nombre} ${h.vigenciaDias} días`:h.vigenciaTexto?`${h.nombre} hasta el ${h.vigenciaTexto.toLowerCase()}`:'').filter(Boolean).join(' · ');
 const cols=lista.length;
 return `<!doctype html><html lang="es"><head><meta charset="utf-8"><title>QUILLUM · Comparativo de seguro de auto</title><style>
 *{box-sizing:border-box}body{margin:0;background:#e8eff4;color:#092e50;font:12px Arial,sans-serif}
 .hoja{position:relative;width:794px;min-height:1123px;margin:12px auto;background:#fff;padding:26px 30px 56px}
 header{display:flex;justify-content:space-between;align-items:center;height:46px}header img{height:42px;width:160px;object-fit:contain;object-position:left}
 header .fecha{font-size:10px;color:#49677e;text-align:right}
 .marca{color:#49677e;font-size:9.5px;letter-spacing:.14em;margin-top:8px}
 h1{font-family:Georgia,serif;font-size:24px;margin:3px 0 2px}.sub{margin:0 0 8px;color:#30506a;font-size:12px}
 .tarjetas{display:grid;grid-template-columns:repeat(${cols},minmax(0,1fr));gap:8px;margin:4px 0 8px}
 .tarjeta{position:relative;border:1px solid #d3dfe6;border-radius:10px;padding:20px 10px 8px;background:#fbfdfe}
 .tarjeta.recomendada{border:2px solid #ec700e;background:#fff8f1;padding-top:20px}
 .cinta{position:absolute;top:-1px;left:-1px;right:-1px;background:#ec700e;color:#fff;font-size:9.5px;font-weight:bold;letter-spacing:.06em;text-align:center;padding:3px;border-radius:9px 9px 0 0;text-transform:uppercase}
 .logo{height:34px;display:flex;align-items:center}.logo img{max-height:32px;max-width:120px;object-fit:contain}.logo .nombre{font-size:20px;letter-spacing:.02em}
 .sellos{min-height:18px;margin:4px 0 2px;display:flex;gap:4px;flex-wrap:wrap}
 .sello{font-size:9px;font-weight:bold;border-radius:999px;padding:2px 7px}.sello.barata{background:#e3f6ea;color:#11743a}.sello.cobertura{background:#e8effa;color:#1d4f91}
 .precio{font-size:22px;font-weight:bold;margin:2px 0 0;color:#092e50}.precio span{display:block;font-size:9px;font-weight:normal;color:#5b6f80}
 .formas{font-size:9.5px;color:#30506a;margin:4px 0 0;min-height:24px}
 .msi.vacio{visibility:hidden}
 .msi{display:inline-block;margin:5px 0 0;background:#1f9d55;color:#fff;border-radius:6px;font-size:9.5px;font-weight:bold;padding:2px 7px;height:18px;line-height:14px}
 .suma{margin:7px 0 0;padding:5px 7px;border-radius:7px;background:#eef4f8;border:1px solid #d3dfe6}.suma span{display:block;font-size:8.5px;color:#49677e;text-transform:uppercase;letter-spacing:.06em}.suma b{font-size:15px}.suma i{display:block;font-style:normal;font-size:8.5px;color:#5b6f80}.suma.mayor{background:#e3f6ea;border-color:#9fd8b4}
 td small.falta{color:#b3392f}
 dl{margin:6px 0 0;display:grid;grid-template-columns:1fr auto;gap:3px 6px;font-size:9.5px}dt{color:#5b6f80}dd{margin:0;font-weight:bold;text-align:right}
 .estrellas{color:#ec9b0e;letter-spacing:1px}.estrellas i{color:#d3dfe6;font-style:normal}
 h2{font-size:13px;margin:6px 0 4px}
 table{width:100%;border-collapse:collapse;font-size:10px}th,td{padding:3px 6px;border-bottom:1px solid #e1e9ef;vertical-align:middle}
 thead th{background:#092e50;color:#fff;font-size:10.5px;text-align:center}thead th:first-child{text-align:left;border-radius:6px 0 0 0}thead th:last-child{border-radius:0 6px 0 0}
 thead th.reco{background:#ec700e}
 tbody th{text-align:left;font-weight:bold}tbody th small{display:block;font-weight:normal;color:#5b6f80;font-size:8.5px}
 tbody tr:nth-child(even){background:#f6f9fb}tr.sa td b{font-size:11.5px}tr.sa{background:#eef4f8!important}td{text-align:center}
 .palomita{display:inline-flex;width:15px;height:15px;border-radius:50%;background:#1f9d55;color:#fff;font-size:11px;align-items:center;justify-content:center;font-weight:bold}
 .tache{display:inline-block;color:#d23c3c;font-weight:bold;font-size:15px}
 td small{display:block;color:#30506a;font-size:8.5px;margin-top:1px}
 .recomendacion{margin:8px 0 6px;padding:8px 12px;border-radius:10px;background:#092e50;color:#fff}
 .recomendacion h3{margin:0 0 4px;font-size:13px}.recomendacion ul{margin:4px 0 0;padding-left:16px}.recomendacion li{margin:1px 0;font-size:10px}
 .nota{font-size:8.5px;color:#465e71;line-height:1.3;margin:3px 0}
 footer{position:absolute;bottom:20px;left:30px;right:30px;font-size:9px;color:#456278}footer b{float:right}
 @media print{.hoja{width:210mm;height:297mm;min-height:0;margin:0;break-after:page}.hoja:last-child{break-after:auto}@page{size:A4;margin:0}}
 </style></head><body><main><section class="hoja">
 <header>${logos.quillum?`<img src="${escapar(logos.quillum)}" alt="QUILLUM">`:'<b>QUILLUM</b>'}<div class="fecha">${escapar(fecha)}${opciones.cliente?`<br><b>${escapar(opciones.cliente)}</b>`:''}</div></header>
 <div class="marca">COMPARATIVO DE SEGURO DE AUTO · PAQUETE ${escapar(String(base.paquete||'Amplia').toUpperCase())}</div>
 <h1>${escapar(vehiculo||'Su auto')}</h1>
 <p class="sub">${cols} ${cols===1?'cotización':'aseguradoras comparadas'} con coberturas comparadas en igualdad. Precios de contado con IVA.${base.codigoPostal?' · C.P. '+escapar(base.codigoPostal):''}</p>
 <div class="tarjetas">${lista.map(tarjeta).join('')}</div>
 <section class="recomendacion"><h3>Recomendación QUILLUM: ${escapar(recomendada.nombre)}</h3><ul>${motivos.map(m=>`<li>${escapar(m)}</li>`).join('')}</ul></section>
 <h2>Coberturas</h2>
 <table aria-label="Coberturas por aseguradora"><thead><tr><th>Cobertura</th>${lista.map(h=>`<th${h===recomendada?' class="reco"':''}>${escapar(h.nombre)}</th>`).join('')}</tr></thead>
 <tbody><tr class="sa"><th>Suma asegurada<small>Valor por el que se asegura el auto</small></th>${lista.map(h=>`<td><b>${pesos(sa(h))}</b></td>`).join('')}</tr>${VISIBLES.map(r=>`<tr><th>${escapar(r.nombre)}<small>${escapar(r.ayuda)}</small></th>${lista.map(h=>celda(h,r)).join('')}</tr>`).join('')}</tbody></table>
 ${descuentos?`<p class="nota"><b>Descuentos aplicados:</b> ${descuentos}. Ya están incluidos en el precio mostrado.</p>`:''}
 ${otras?`<p class="nota"><b>Coberturas adicionales:</b> ${otras}.</p>`:''}
 ${difSuma?`<p class="nota"><b>Suma asegurada:</b> cada aseguradora valúa el auto distinto (diferencia de ${pesos(difSuma)}). A mayor suma asegurada, mayor indemnización en pérdida total o robo.</p>`:''}
 <p class="nota"><b>Extensión de RC:</b> la responsabilidad civil del asegurado lo acompaña cuando maneja otro auto particular que no es el suyo. <b>Accidentes al conductor:</b> indemnización fija para los beneficiarios si el conductor fallece en un accidente con el auto asegurado (según la compañía, también paga una parte por pérdida de miembros o de la vista). Es distinta de Gastos médicos ocupantes, que paga la atención médica de todos los que viajan en el auto.</p>
 <p class="nota"><b>Homologación:</b> las coberturas se agrupan por lo que protegen, no por su nombre. Chubb y Quálitas incluyen cristales dentro de Daños materiales. La responsabilidad civil se muestra en una sola fila: la suma a terceros (bienes y personas; en Chubb, la RC Bienes y Personas son sublímites de la RC obligatoria dentro de esa misma suma), más los límites aparte para ocupantes y en exceso para personas cuando la póliza los trae. ✓ incluida · — no incluida en la cotización (puede agregarse con costo).</p>
 <p class="nota">Comparativo ilustrativo elaborado con las cotizaciones de cada aseguradora${vigencias?' (vigencia: '+escapar(vigencias)+')':''}. No es una póliza; aplican las condiciones generales, exclusiones y deducibles de cada compañía. Las promociones de meses sin intereses dependen del banco y de la vigencia de cada campaña.</p>
 <footer>QUILLUM SEGUROS Y FIANZAS · COMPARATIVO ILUSTRATIVO <b>1/1</b></footer>
 </section></main></body></html>`;
}

module.exports={vista,MSI_VALIDOS};
