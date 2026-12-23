// Lectura de Servicios asistidos en el portal de intermediarios de GNP (solo lectura).
// Ruta relevada el 22-nov-2026:
//   /home/servicios → pestaña (Vida | GMM) → INDIVIDUALES → (Vida | Gastos Médicos) → Consulta
//   La tabla carga en un iframe: wf-da-busqueda.gnp.com.mx (GMM) o wf-dasvida.gnp.com.mx (Vida).
//   En GMM, doble clic en la OT abre el detalle (wf-da.gnp.com.mx) con «Observaciones Portal».
// Nunca se pulsan Agregar, Turnar ni Salir.
const {chromium}=require('playwright');
const {iniciarSesion,cerrarOnboardingGnp}=require('../cotizador-gnp.cjs');
const {conTurnoGnp}=require('../gnp-lock.cjs');
const {ConsultaIncompleta}=require('./portal.cjs');
const {esAbierto,normalizar}=require('./reglas.cjs');

const PORTAL='https://portalintermediarios.gnp.com.mx';
const MARCOS={
  gmm:/^https:\/\/wf-da-busqueda\.gnp\.com\.mx\//,
  gmm_dinamica:/^https:\/\/solicituddigital-gmm\.gnp\.com\.mx\//,
  vida:/^https:\/\/wf-dasvida\.gnp\.com\.mx\//
};
const DETALLE=/^https:\/\/wf-da\.gnp\.com\.mx\//;
const MAX_DETALLES=30;

const pausa=ms=>new Promise(r=>setTimeout(r,ms));
async function esperar(leer,mensaje,ms=20000) {
  const fin=Date.now()+ms;
  do {
    const r=await leer().catch(error=>{if(error instanceof ConsultaIncompleta)throw error;return null;});
    if(r)return r;
    await pausa(300);
  } while(Date.now()<fin);
  throw new ConsultaIncompleta(mensaje);
}

// «12/10/2026 12:43:59 hrs.» · «2026/11/13» · «2026-11-13» → «2026-10-12»
function fechaIso(valor) {
  const v=String(valor || '').trim();
  let m=/^(\d{1,2})\/(\d{1,2})\/(\d{4})/.exec(v);
  if(m)return m[3]+'-'+m[2].padStart(2,'0')+'-'+m[1].padStart(2,'0');
  m=/^(\d{4})[/-](\d{1,2})[/-](\d{1,2})/.exec(v);
  if(m)return m[1]+'-'+m[2].padStart(2,'0')+'-'+m[3].padStart(2,'0');
  return '';
}
const limpio=v=>{const t=String(v ?? '').replace(/\s+/g,' ').trim();return t==='-'?'':t;};

// «11/12/2026» + «15:54:34 pm» (o «02:30:00 pm») → «2026-12-11 15:54:34»
function fechaHoraBitacora(fecha,hora) {
  const iso=fechaIso(fecha);
  if(!iso)return limpio(fecha);
  const h=limpio(hora);
  const m=/^(\d{1,2}):(\d{2})(?::(\d{2}))?\s*(a\.?\s*m\.?|p\.?\s*m\.?)?$/i.exec(h);
  if(!m)return iso;
  let hh=Number(m[1]);
  const mm=m[2];
  const ss=m[3] || '00';
  const ampm=(m[4] || '').replace(/[\s.]/g,'').toLowerCase();
  if(ampm==='pm' && hh>=1 && hh<12)hh+=12;
  else if(ampm==='am' && hh===12)hh=0;
  return iso+' '+String(hh).padStart(2,'0')+':'+mm+':'+ss;
}

// Convierte los datos extraídos del modal «Bitácora» de Solicitud Dinámica GMMI en observaciones ordenadas de más reciente a más antigua.
function leerBitacoraDinamica(datos={}) {
  const encabezados=(datos.encabezados || []).map(normalizar);
  const idx=(...nombres)=>{
    for(const n of nombres){
      const i=encabezados.indexOf(normalizar(n));
      if(i>=0)return i;
    }
    return -1;
  };
  const iEst=idx('estatus','estado');
  const iFec=idx('fecha');
  const iHor=idx('hora');
  const iNot=idx('notas','observaciones','observacion','comentarios','detalle');
  const etapaProceso=limpio(datos.etapaProceso);
  const filas=Array.isArray(datos.filas)?datos.filas:[];
  const lista=[];
  filas.forEach((celdas,pos)=>{
    if(!Array.isArray(celdas) || !celdas.length)return;
    const est=limpio(celdas[iEst>=0?iEst:0]);
    const fec=limpio(celdas[iFec>=0?iFec:1]);
    const hor=limpio(celdas[iHor>=0?iHor:2]);
    const nota=limpio(celdas[iNot>=0?iNot:3]);
    if(!nota && !est)return;
    lista.push({
      autor:'Bitácora GNP',
      estatus:est,
      fecha:fechaHoraBitacora(fec,hor),
      texto:nota || ('Estatus: '+est),
      _pos:pos
    });
  });
  lista.sort((a,b)=>{
    if(a.fecha!==b.fecha)return a.fecha<b.fecha?1:-1;
    return b._pos-a._pos;
  });
  const observaciones=lista.map(({_pos,...o})=>o);
  return {etapaProceso,observaciones};
}

function unirObservaciones(a=[],b=[]) {
  const mapa=new Map();
  for(const o of [...(a || []),...(b || [])]){
    if(!o || !String(o.texto || '').trim())continue;
    const clave=normalizar((o.fecha || '')+'|'+String(o.texto || '').slice(0,120));
    if(!mapa.has(clave))mapa.set(clave,o);
  }
  return [...mapa.values()].sort((x,y)=>{
    const fx=String(x.fecha || '');
    const fy=String(y.fecha || '');
    if(fx===fy)return 0;
    return fx<fy?1:-1;
  });
}

// Convierte una fila (encabezados + celdas) en un trámite con nombres estables.
function mapearFila(seccion,encabezados,celdas) {
  const c={};
  encabezados.forEach((h,i)=>{c[normalizar(h)]=celdas[i];});
  const col=(...nombres)=>{for(const n of nombres){const v=c[normalizar(n)];if(v!==undefined)return limpio(v);}return '';};
  if(seccion==='gmm_dinamica'){
    const numeroSolicitud=col('No. de solicitud');
    const estatusSolicitud=col('Estatus');
    const otTransaccion=col('Número de OT/Transacción','Numero de OT/Transaccion');
    const estatusOt=col('Estatus de OT/Transacción','Estatus de OT/Transaccion');
    return {
      ot:otTransaccion || numeroSolicitud,
      numeroSolicitud,
      estatusSolicitud,
      estatus:estatusOt || estatusSolicitud,
      estatusOt,
      fechaCompromiso:limpio(col('Fecha de expiración','Fecha de expiracion')),
      poliza:col('No. de póliza','No. de poliza'),
      agente:col('CUA de Agente'),
      nombreAgente:col('Agente'),
      contratante:col('Contratante y/o asegurado'),
      tipo:'Solicitud Dinámica GMMI',
      producto:'Gastos Médicos Mayores',
      fechaRegistro:fechaIso(col('Fecha')),
      primerIngreso:col('Fecha'),
      ultimoIngreso:col('Fecha'),
      origen:'gmm_dinamica'
    };
  }
  if(seccion==='gmm'){
    return {
      ot:col('OT'),usuarioCreador:col('Usuario Creador'),estatus:col('Estatus'),
      fechaCompromiso:col('Fecha Compromiso'),poliza:col('Póliza'),agente:col('Agente'),
      contratante:col('Contratante'),tipo:col('Tipo de Solicitud'),producto:col('Producto'),
      fechaRegistro:fechaIso(col('Fecha de registro')),primerIngreso:col('Primer Ingreso a GNP'),
      ultimoIngreso:col('Último Ingreso a GNP')
    };
  }
  return {
    ot:col('OT','No. OT','No. de OT','Folio','Número de OT','Numero de OT','Número de solicitud','Numero de solicitud','Solicitud'),
    numeroSolicitud:col('Número de solicitud','Numero de solicitud'),
    estatus:col('Estatus'),tipo:col('Tipo de solicitud'),fechaCompromiso:col('Fecha compromiso'),
    poliza:col('Póliza','Poliza'),agente:col('CUA'),nombreAgente:col('Nombre agente'),contratante:col('Nombre del contratante','Contratante'),
    area:col('Área','Area','Ramo'),producto:col('Producto'),
    fechaRegistro:fechaIso(col('Fecha y hora de primer ingreso','Fecha de ingreso','Fecha')),primerIngreso:col('Fecha y hora de primer ingreso','Fecha de ingreso','Fecha'),
    ultimoIngreso:col('Fecha y hora del último ingreso','Fecha y hora de emisión','Fecha y hora de emision')
  };
}

// Lee el texto del detalle de una OT (GMM) y extrae observaciones, tipo de movimiento y documentos.
function leerDetalle(texto) {
  const lineas=String(texto).split('\n').map(l=>l.replace(/\t+/g,' ').trim());
  const i=lineas.findIndex(l=>/^tipo de movimiento$/i.test(l));
  let tipoMovimiento='';
  for(let j=i-1;i>0 && j>=0;j--){if(lineas[j]){tipoMovimiento=lineas[j];break;}}
  const inicio=texto.search(/Observaciones Portal/i);
  const fin=texto.search(/Expediente Digital/i);
  const bloque=inicio>=0?texto.slice(inicio+'Observaciones Portal'.length,fin>inicio?fin:undefined):'';
  const observaciones=[];
  const patron=/\(INTRODUCIDO POR (.+?) - (\d{4}-\d{2}-\d{2}|\d{1,2}\/\d{1,2}\/\d{4}) (\d{2}:\d{2})(?::\d{2})?\s*(?:hrs\.?)?\)/gi;
  const marcas=[...bloque.matchAll(patron)];
  marcas.forEach((m,k)=>{
    const desde=m.index+m[0].length;
    const hasta=k+1<marcas.length?marcas[k+1].index:bloque.length;
    const cuerpo=bloque.slice(desde,hasta).split('\n').map(l=>l.trim()).filter(Boolean).join('\n');
    const fec=/^\d{4}-/.test(m[2])?m[2]:fechaIso(m[2]);
    observaciones.push({autor:m[1].trim(),fecha:(fec?fec+' ':'')+m[3],texto:cuerpo});
  });
  if(!observaciones.length && bloque.trim()){
    const suelto=bloque.split('\n')
      .map(l=>l.trim())
      .filter(l=>l && !/^(agregar observaciones|agregar|sin observaciones|observaciones|turnar|salir)$/i.test(l))
      .join('\n');
    if(suelto)observaciones.push({autor:'Observaciones Portal',fecha:'',texto:suelto});
  }
  if(!observaciones.length){
    const mMot=/(?:motivo|causa|detalle)\s+de\s+(?:activaci[oó]n|rechazo|cancelaci[oó]n)\s*[:\n]\s*([^\n]+(?:\n[^\n]+){0,3})/i.exec(texto);
    const mot=(mMot?.[1] || '').split('\n').map(l=>l.trim()).filter(l=>l && !/^(expediente digital|documentos adjuntos|turnar|salir)$/i.test(l)).join(' ').trim();
    if(mot)observaciones.push({autor:'Observaciones Portal',fecha:'',texto:mot});
  }
  const docsInicio=lineas.findIndex(l=>/^documentos adjuntos$/i.test(l));
  const documentos=[];
  if(docsInicio>=0){
    for(const l of lineas.slice(docsInicio+1)){
      if(/^(turnar|salir|copyright)/i.test(l))break;
      const m=/^(.+?)\s+(\d{4}-\d{2}-\d{2} \d{2}:\d{2})$/.exec(l);
      if(m)documentos.push({nombre:m[1].trim(),fecha:m[2]});
    }
  }
  return {tipoMovimiento,observaciones:unirObservaciones(observaciones,[]),documentos};
}

// Detalle de Vida (wf-dasvida /detalle-*): los valores van en campos; las observaciones, entre
// «Observaciones Portal» y «¿Requiere Autorización Especial?».
function leerDetalleVida(texto) {
  const lineas=String(texto).split('\n').map(l=>l.replace(/\t+/g,' ').trim());
  const i=lineas.findIndex(l=>/^tipo de movimiento$/i.test(l));
  const siguiente=i>=0?lineas.slice(i+1).find(Boolean) || '':'';
  const tipoMovimiento=/^(producto|fecha|estatus|moneda)/i.test(siguiente)?'':siguiente;
  const inicioMatch=/Observaciones(?:\s+Portal)?/i.exec(texto);
  const inicio=inicioMatch?inicioMatch.index:-1;
  const inicioLen=inicioMatch?inicioMatch[0].length:0;
  const finRel=inicio>=0?texto.slice(inicio+inicioLen).search(/¿?\s*Requiere Autorizaci[oó]n Especial|\b(?:Expediente Digital|Documentos Adjuntos|Turnar|Salir)\b/i):-1;
  const fin=finRel>=0?inicio+inicioLen+finRel:-1;
  const bloque=inicio>=0?texto.slice(inicio+inicioLen,fin>inicio?fin:undefined).trim():'';
  const estructurado=leerDetalle('Observaciones Portal\n'+bloque+'\nExpediente Digital').observaciones;
  let observaciones=estructurado.length?estructurado:(bloque?[{autor:'Observaciones Portal',fecha:'',texto:bloque}]:[]);
  if(!observaciones.length){
    const mMot=/(?:motivo|causa|detalle)\s+de\s+(?:activaci[oó]n|rechazo|cancelaci[oó]n)\s*[:\n]\s*([^\n]+(?:\n[^\n]+){0,3})/i.exec(texto);
    const mot=(mMot?.[1] || '').split('\n').map(l=>l.trim()).filter(Boolean).join(' ').trim();
    if(mot)observaciones=[{autor:'Observaciones Portal',fecha:'',texto:mot}];
  }
  return {tipoMovimiento,observaciones:unirObservaciones(observaciones,[]),documentos:[]};
}

function marcoDe(page,seccion) {
  return page.frames().find(f=>MARCOS[seccion].test(f.url()));
}

// Abre Servicios asistidos → ramo → INDIVIDUALES → Consulta y devuelve el iframe de la consulta.
// El portal usa pestañas de Angular Material solo con íconos (orden: Vida, GMM, Autos, Daños) y
// tarjetas con identificadores fijos: sera_gmm_ind_gm → sera_gmm_ind_consulta, sera_vid_ind_vida → sera_vid_ind_vidaconsulta.
const RUTAS={
  gmm:{pestana:1,tarjeta:'sera_gmm_ind_gm',consulta:'sera_gmm_ind_consulta',nombre:'Gastos Médicos'},
  vida:{pestana:0,tarjeta:'sera_vid_ind_vida',consulta:'sera_vid_ind_vidaconsulta',nombre:'Vida'}
};
async function abrirConsulta(page,seccion,informar) {
  if(seccion==='gmm_dinamica'){
    await page.goto(PORTAL+'/home/gestion-negocio/solicitud',{waitUntil:'domcontentloaded'});
    informar('Solicitudes Digitales');
    const tarjeta=page.locator('mat-card#gestneg_solidig_soldinamicagmmi')
      .or(page.locator('mat-card').filter({hasText:/Solicitud\s+Din[aá]mica\s+GMMI/i})).first();
    await esperar(async()=>await tarjeta.isVisible(),'No apareció la tarjeta Solicitud Dinámica GMMI.');
    await tarjeta.click();
    informar('Solicitud Dinámica GMMI');
    const marco=await esperar(async()=>{
      const f=marcoDe(page,'gmm_dinamica');
      if(!f)return null;
      if(await f.locator('table, [role="table"], [role="grid"]').count())return f;
      const btnOpciones=f.getByRole('button',{name:/^\s*opciones\s*$/i}).first();
      if(await btnOpciones.isVisible().catch(()=>false)){
        await btnOpciones.click().catch(()=>{});
      }
      return null;
    },'No cargó la bandeja de Solicitud Dinámica GMMI.',30000);
    return marco;
  }
  const ruta=RUTAS[seccion];
  await page.goto(PORTAL+'/home/servicios',{waitUntil:'domcontentloaded'});
  await cerrarOnboardingGnp(page);
  const pestanas=page.locator('.mat-mdc-tab-labels [role="tab"], .mat-mdc-tab-labels .mat-mdc-tab');
  await esperar(async()=>await pestanas.count()>=4,'No se encontraron las pestañas de Servicios asistidos.');
  informar('Servicios asistidos');
  const pestana=pestanas.nth(ruta.pestana);
  if(!/mdc-tab--active/.test(await pestana.getAttribute('class') || ''))await pestana.click();
  await esperar(async()=>/mdc-tab--active/.test(await pestana.getAttribute('class') || ''),'No se abrió la pestaña '+seccion.toUpperCase()+'.');
  informar(seccion==='gmm'?'GMM':'Vida');
  const tarjeta=page.locator('mat-card#'+ruta.tarjeta);
  await esperar(async()=>await tarjeta.isVisible(),'No apareció la tarjeta '+ruta.nombre+' de INDIVIDUALES.');
  await tarjeta.click();
  informar(ruta.nombre);
  // El menú se abre en una capa flotante; se busca por id y, si cambia, por el texto «Consulta» dentro del menú.
  const porId=page.locator('mat-list-item#'+ruta.consulta+', [id="'+ruta.consulta+'"]').filter({visible:true}).first();
  const enMenu=page.locator('.cdk-overlay-container .mat-mdc-menu-panel').getByText(/^\s*Consulta\s*$/).filter({visible:true}).first();
  const consulta=await esperar(async()=>{
    if(await porId.count())return porId;
    if(await enMenu.count())return enMenu;
  },'No apareció la opción Consulta de '+ruta.nombre+'.');
  await consulta.click();
  informar('Consulta');
  const marco=await esperar(async()=>{
    const f=marcoDe(page,seccion);
    if(f && await f.locator('table, [role="table"], [role="grid"]').count())return f;
  },'La consulta de GNP no cargó su tabla.',30000);
  return marco;
}

// Elige una opción de un mat-select de Angular Material dentro del iframe.
async function elegir(marco,etiqueta,opcion) {
  await marco.locator('mat-select').first().waitFor({timeout:4000}).catch(()=>{});
  // El selector correcto es el que está en el mismo bloque que la etiqueta (p. ej. «Estatus»),
  // descartando bloques que también tengan otras etiquetas (Vida tiene «Tipo de consulta» al lado).
  const indice=await marco.evaluate(nombre=>{
    const todos=[...document.querySelectorAll('mat-select')];
    for(let nivel=1;nivel<=5;nivel++){
      const encontrados=todos.map((s,i)=>{
        let n=s;for(let k=0;k<nivel && n.parentElement;k++)n=n.parentElement;
        const txt=n.innerText || '';
        return new RegExp(nombre,'i').test(txt) && n.querySelectorAll('mat-select').length===1?i:-1;
      }).filter(i=>i>=0);
      if(encontrados.length===1)return encontrados[0];
    }
    return todos.length===1?0:-1;
  },etiqueta);
  if(indice<0)throw new ConsultaIncompleta('No se encontró el filtro «'+etiqueta+'» en la consulta de GNP.');
  const selector=marco.locator('mat-select').nth(indice);
  const patron=opcion instanceof RegExp?opcion:new RegExp('^\\s*'+String(opcion).replace(/[.*+?^${}()|[\]\\]/g,'\\$&')+'\\s*$','i');
  const valorActual=await selector.innerText().catch(()=>'');
  if(patron.test(valorActual.trim()))return;
  await cerrarOnboardingGnp(marco.page()).catch(()=>{});
  const backdrop=marco.locator('.cdk-overlay-backdrop').first();
  if(await backdrop.count().catch(()=>0)){
    await backdrop.click({force:true,timeout:1000}).catch(()=>{});
    await backdrop.waitFor({state:'detached',timeout:2000}).catch(()=>{});
  }
  await selector.scrollIntoViewIfNeeded().catch(()=>{});
  await selector.click({timeout:8000}).catch(async()=>{
    await backdrop.click({force:true,timeout:1000}).catch(()=>{});
    await selector.click({force:true,timeout:8000});
  });
  const page=marco.page();
  const hayOpciones=async()=>await marco.locator('mat-option, [role="option"]').count().catch(()=>0)>0
    || await page.locator('mat-option, [role="option"]').count().catch(()=>0)>0;
  if(!await esperar(hayOpciones,'',2500).then(()=>true).catch(()=>false)){
    await selector.click({force:true,timeout:4000}).catch(()=>{});
  }
  const opMarco=marco.locator('mat-option').filter({hasText:patron}).or(marco.getByRole('option',{name:patron}));
  const opPage=page.locator('mat-option').filter({hasText:patron}).or(page.getByRole('option',{name:patron}));
  const targetOp=(await opMarco.count().catch(()=>0))>0?opMarco:opPage;
  await targetOp.first().click({timeout:8000}).catch(async()=>{
    await targetOp.first().click({force:true,timeout:8000});
  });
  await marco.locator('.cdk-overlay-backdrop').first().click({timeout:1000}).catch(()=>{});
}

async function filasVisibles(marco) {
  return await marco.evaluate(()=>{
    const tabla=document.querySelector('table, [role="table"], [role="grid"]');
    if(!tabla)return null;
    const encabezados=[...tabla.querySelectorAll('th, [role="columnheader"]')].map(e=>e.innerText.replace(/Use left or right key.*$/is,'').replace(/\s+/g,' ').trim());
    const filas=[...tabla.querySelectorAll('tr, [role="row"]')]
      .map(r=>[...r.querySelectorAll('td, [role="gridcell"], [role="cell"]')].map(c=>c.innerText.replace(/\s+/g,' ').trim()))
      .filter(c=>c.length>=5);
    return {encabezados,filas};
  });
}

async function siguientePagina(marco) {
  return await marco.evaluate(()=>{
    const b=[...document.querySelectorAll('button')].find(x=>/next page|p[aá]gina siguiente|siguiente/i.test(x.getAttribute('aria-label') || '') ||
      /^(chevron_right|navigate_next|keyboard_arrow_right)$/.test((x.innerText || '').trim()));
    if(!b || b.disabled || b.getAttribute('aria-disabled')==='true' || b.classList.contains('mat-button-disabled'))return false;
    b.click();return true;
  });
}

async function volverAPrimeraPagina(marco) {
  const antes=await filasVisibles(marco).catch(()=>null);
  const firmaAntes=JSON.stringify(antes?.filas?.[0] || []);
  const fuePrimera=await marco.evaluate(()=>{
    const b=[...document.querySelectorAll('button')].find(x=>/first page|primera p[aá]gina/i.test(x.getAttribute('aria-label') || '') ||
      /^(first_page|skip_previous)$/.test((x.innerText || '').trim()));
    if(!b || b.disabled || b.getAttribute('aria-disabled')==='true' || b.classList.contains('mat-button-disabled'))return false;
    b.click();return true;
  }).catch(()=>false);
  if(fuePrimera){
    await esperar(async()=>{
      const n=await filasVisibles(marco);
      return n && n.filas.length>0 && JSON.stringify(n.filas[0] || [])!==firmaAntes;
    },'La tabla no volvió a la primera página.',6000).catch(()=>null);
    await pausa(250);
    return;
  }
  for(let i=0;i<15;i++){
    const antesPag=await filasVisibles(marco).catch(()=>null);
    const firmaPag=JSON.stringify(antesPag?.filas?.[0] || []);
    const retro=await marco.evaluate(()=>{
      const b=[...document.querySelectorAll('button')].find(x=>/previous page|p[aá]gina anterior|anterior/i.test(x.getAttribute('aria-label') || '') ||
        /^(chevron_left|navigate_before|keyboard_arrow_left)$/.test((x.innerText || '').trim()));
      if(!b || b.disabled || b.getAttribute('aria-disabled')==='true' || b.classList.contains('mat-button-disabled'))return false;
      b.click();return true;
    }).catch(()=>false);
    if(!retro)break;
    await esperar(async()=>{
      const n=await filasVisibles(marco);
      return n && n.filas.length>0 && JSON.stringify(n.filas[0] || [])!==firmaPag;
    },'La tabla no retrocedió de página.',4000).catch(()=>null);
  }
}

// Ejecuta la búsqueda y lee todas las páginas.
async function buscarYLeer(marco,seccion,fechaDesde,informar,estatus='Todas',tipoConsulta=null) {
  if(seccion==='gmm'){
    await elegir(marco,'Estatus',estatus);
    if(fechaDesde){
      const [a,m,d]=fechaDesde.split('-');
      const campo=marco.getByLabel(/^Fecha Inicial$/); // la «Consulta avanzada» tiene otro «Fecha inicial *»
      // En GNP este campo suele ser de solo lectura (se elige con el calendario). Si no se puede escribir,
      // se deja el rango por defecto (1 de enero a hoy) y el filtro «desde» se aplica al leer los trámites.
      if(await campo.count()===1 && await campo.isEditable({timeout:1000}).catch(()=>false)){
        await campo.fill(Number(d)+'/'+Number(m)+'/'+a,{timeout:5000}).catch(()=>{});
        await campo.press('Tab',{timeout:2000}).catch(()=>{});
      }
    }
  } else if(seccion==='vida') {
    if(tipoConsulta){
      informar('Filtro Tipo de consulta');
      await elegir(marco,'Tipo de consulta',tipoConsulta);
      await pausa(400);
    } else {
      informar('Filtro Estatus Vida');
      await elegir(marco,'Estatus',estatus==='Todas'?/^\s*(todas|todos)\s*$/i:estatus);
    }
  }
  if(seccion==='gmm' || seccion==='vida'){
    informar('Botón Buscar');
    const btnBuscar=marco.getByRole('button',{name:/^\s*buscar\s*$/i}).first();
    await btnBuscar.click({timeout:10000}).catch(async()=>{
      await cerrarOnboardingGnp(marco.page()).catch(()=>{});
      await marco.locator('.cdk-overlay-backdrop').first().click({force:true,timeout:1000}).catch(()=>{});
      await btnBuscar.click({force:true,timeout:10000});
    });
    informar('Búsqueda');
    if(tipoConsulta)await pausa(2500);
  } else {
    informar('Bandeja GMMI');
  }
  // Esperar a que la tabla se estabilice.
  let previo='';
  const t0Tabla=Date.now();
  await esperar(async()=>{
    const d=await filasVisibles(marco);
    if(tipoConsulta && d && !d.filas.length && Date.now()-t0Tabla<8000){await pausa(700);return null;}
    const firma=JSON.stringify(d);
    const listo=firma===previo && d;
    previo=firma;
    await pausa(700);
    return listo;
  },'La tabla de GNP no terminó de cargar.',30000);
  const vistos=new Map();
  const leidosEnTabla=new Set();
  const corteFecha=/^\d{4}-\d{2}-\d{2}$/.test(String(fechaDesde || '').trim())?String(fechaDesde).trim():'';
  let ultimaFechaMax='';
  let ordenDescendenteConfirmado=false;
  let vioEnRango=false;
  let paginasViejas=0;
  let encabezados=[];
  for(let pagina=0;pagina<60;pagina++){
    const d=await filasVisibles(marco);
    encabezados=d.encabezados;
    let nuevosEnTabla=0;
    const fechasPagina=[];
    for(const celdas of d.filas){
      const t=mapearFila(seccion,encabezados,celdas);
      if(!t.ot)continue;
      const otKey=String(t.ot).trim().toUpperCase().replace(/^0+(?=\d)/,'');
      if(!leidosEnTabla.has(otKey)){
        leidosEnTabla.add(otKey);
        nuevosEnTabla++;
      }
      if(/^\d{4}-\d{2}-\d{2}$/.test(t.fechaRegistro || '')){
        fechasPagina.push(t.fechaRegistro);
        if(corteFecha && t.fechaRegistro>=corteFecha)vioEnRango=true;
      }
      if(corteFecha && t.fechaRegistro && t.fechaRegistro<corteFecha && !esAbierto(seccion,t.estatus))continue;
      if(!vistos.has(otKey)){
        vistos.set(otKey,t);
      } else {
        const prev=vistos.get(otKey);
        const puntaje=x=>{
          const e=normalizar(x?.estatus);
          const p=String(x?.poliza || '').trim();
          return (/emitid|terminad/.test(e)?30:/activad|tarificad|proceso|firmad/.test(e)?20:10)+(p && !/^9900\d{6,}$/.test(p)?5:0);
        };
        if(puntaje(t)>puntaje(prev))vistos.set(otKey,t);
      }
    }
    if(corteFecha && fechasPagina.length>0){
      const maxPag=fechasPagina.reduce((a,b)=>(a>b?a:b));
      if(ultimaFechaMax && maxPag<=ultimaFechaMax)ordenDescendenteConfirmado=true;
      ultimaFechaMax=maxPag;
      if(vioEnRango && maxPag<corteFecha){
        paginasViejas++;
        if(ordenDescendenteConfirmado && paginasViejas>=2)break;
      } else {
        paginasViejas=0;
      }
    }
    if(!nuevosEnTabla && pagina>0)break;
    const firma=JSON.stringify(d.filas[0] || []);
    if(!await siguientePagina(marco))break;
    await esperar(async()=>{const n=await filasVisibles(marco);return n && JSON.stringify(n.filas[0] || [])!==firma;},'La tabla no avanzó de página.',15000)
      .catch(()=>null);
  }
  informar(vistos.size+' trámites leídos'+(tipoConsulta && !vistos.size?' ['+encabezados.join('|')+']':''));
  return [...vistos.values()];
}

// Busca la celda de una OT avanzando páginas si no está en la primera página.
async function encontrarCeldaOt(marco,ot,maxPaginas=15) {
  await volverAPrimeraPagina(marco);
  await esperar(async()=>{
    const d=await filasVisibles(marco);
    return d && d.filas.length>0;
  },'La tabla no tiene filas visibles.',5000).catch(()=>null);
  const rx=new RegExp('^\\s*'+String(ot).replace(/[.*+?^${}()|[\]\\]/g,'\\$&')+'\\s*$','i');
  for(let p=0;p<maxPaginas;p++){
    const celda=marco.getByRole('gridcell',{name:ot,exact:true})
      .or(marco.locator('td, [role="gridcell"], [role="cell"]').filter({hasText:rx})).first();
    if(await celda.isVisible().catch(()=>false))return celda;
    const d=await filasVisibles(marco).catch(()=>null);
    const firma=JSON.stringify(d?.filas?.[0] || []);
    if(!await siguientePagina(marco).catch(()=>false))break;
    await esperar(async()=>{
      const n=await filasVisibles(marco);
      return n && JSON.stringify(n.filas[0] || [])!==firma;
    },'La tabla no avanzó de página buscando OT '+ot+'.',12000).catch(()=>null);
  }
  throw new ConsultaIncompleta('La OT '+ot+' no aparece en la tabla.');
}

// Abre el detalle de una OT (doble clic) y lo lee. El detalle puede abrirse dentro del iframe o en
// una ventana nueva. GMM: wf-da.gnp.com.mx (?orden_id=OT). Vida: wf-dasvida.gnp.com.mx/detalle-* (OT en un campo).
const DETALLE_VIDA=/^https:\/\/wf-dasvida\.gnp\.com\.mx\/detalle/;
async function leerObservaciones(page,marco,ot,seccion='gmm') {
  const contexto=page.context();
  const ventanasAntes=new Set(contexto.pages());
  const celda=await encontrarCeldaOt(marco,ot);
  await celda.scrollIntoViewIfNeeded().catch(()=>{});
  await celda.dblclick();
  // Se espera a que el detalle termine de cargar y su texto quede estable (las observaciones llegan al final).
  let previo='';
  const inicio=Date.now();
  const encontrado=await esperar(async()=>{
    for(const p of contexto.pages()){
      for(const f of p.frames()){
        let ok=false;
        if(seccion==='gmm')ok=DETALLE.test(f.url()) && f.url().includes('orden_id='+ot);
        else ok=DETALLE_VIDA.test(f.url()) && await f.evaluate(o=>[...document.querySelectorAll('input')].some(i=>i.value===o) || (document.body.innerText||'').includes(o),ot).catch(()=>false);
        if(!ok)continue;
        const lectura=await f.evaluate(()=>{
          const texto=document.body.innerText || '';
          const textareas=[...document.querySelectorAll('textarea')]
            .map(ta=>String(ta.value || '').trim())
            .filter(Boolean);
          return {texto,textareas};
        }).catch(()=>({texto:'',textareas:[]}));
        const texto=lectura.texto;
        const base=seccion==='gmm'
          ? (/Observaciones Portal/i.test(texto) && texto.includes(ot) && /Expediente Digital/i.test(texto))
          : ((/Observaciones/i.test(texto) || lectura.textareas.length>0) && (/Requiere Autorizaci/i.test(texto) || lectura.textareas.length>0 || (Date.now()-inicio>5000 && /Estatus|Movimiento|P[oó]liza|Rechaz/i.test(texto))));
        const listo=base && (/INTRODUCIDO POR/.test(texto) || lectura.textareas.some(t=>/INTRODUCIDO POR/.test(t)) || Date.now()-inicio>(seccion==='gmm'?20000:8000));
        if(listo && texto===previo)return {f,p,texto,textareas:lectura.textareas};
        previo=listo?texto:'';
        await pausa(1500);
        return null;
      }
    }
  },'No se abrió el detalle de la OT '+ot+'.',60000);
  if(!ventanasAntes.has(encontrado.p))await encontrado.p.close();
  const res=seccion==='gmm'?leerDetalle(encontrado.texto):leerDetalleVida(encontrado.texto);
  if(encontrado.textareas?.length){
    const combinadas=encontrado.textareas.join('\n').trim();
    const desdeTa=seccion==='gmm'
      ? leerDetalle('Observaciones Portal\n'+combinadas+'\nExpediente Digital').observaciones
      : leerDetalleVida('Observaciones Portal\n'+combinadas+'\n¿Requiere Autorización Especial?').observaciones;
    if(desdeTa.length)res.observaciones=unirObservaciones(desdeTa,res.observaciones);
  }
  return res;
}

// Localiza el botón «Bitácora» de una fila hovered en Solicitud Dinámica GMMI sin arriesgarse a pulsar otro botón (ej. Copiar).
async function encontrarBotonBitacora(page,marco,fila) {
  await fila.scrollIntoViewIfNeeded().catch(()=>{});
  await fila.evaluate(tr=>{
    let el=tr.parentElement;
    while(el){
      if(el.scrollWidth>el.clientWidth+4)el.scrollLeft=el.scrollWidth;
      el=el.parentElement;
    }
  }).catch(()=>{});
  const ultimaCelda=fila.locator('td, [role="gridcell"], [role="cell"]').last();
  await ultimaCelda.scrollIntoViewIfNeeded().catch(()=>{});
  await fila.hover({timeout:5000}).catch(()=>{});
  await ultimaCelda.hover({timeout:3000}).catch(()=>{});
  await pausa(400);

  const directo=fila.locator(
    '[aria-label*="Bitácora" i], [aria-label*="Bitacora" i], '+
    '[title*="Bitácora" i], [title*="Bitacora" i], '+
    '[mattooltip*="Bitácora" i], [mattooltip*="Bitacora" i], '+
    '[ng-reflect-message*="Bitácora" i], [ng-reflect-message*="Bitacora" i]'
  ).or(fila.locator('button, a, [role="button"]').filter({hasText:/bit[aá]cora/i})).first();
  if(await directo.isVisible().catch(()=>false))return {btn:directo};

  const revisarLista=async(loc,omitirCopia=true)=>{
    const total=await loc.count().catch(()=>0);
    for(let i=total-1;i>=0;i--){
      const btn=loc.nth(i);
      await btn.scrollIntoViewIfNeeded().catch(()=>{});
      if(!await btn.isVisible().catch(()=>false))continue;
      const pista=await btn.evaluate(el=>{
        const attrs=[el.getAttribute('aria-label'),el.getAttribute('title'),el.getAttribute('mattooltip'),
          el.getAttribute('ng-reflect-message'),el.getAttribute('data-original-title'),el.getAttribute('data-bs-original-title'),
          el.className?.baseVal || el.className,el.innerText].filter(Boolean).join(' ');
        const iconos=[...el.querySelectorAll('mat-icon, i, svg, img')].map(x=>
          [x.getAttribute('aria-label'),x.getAttribute('alt'),x.getAttribute('src'),x.className?.baseVal || x.className,x.textContent].filter(Boolean).join(' ')
        ).join(' ');
        return (attrs+' '+iconos).trim();
      }).catch(()=>'');
      if(omitirCopia && /copiar|copy|editar|edit|eliminar|delete|descargar|download/i.test(pista))continue;
      if(/bit[aá]cora|assignment|clipboard|event_note|history|list_alt|description|fact_check|receipt_long|article|speaker_notes|feed|timeline|toc|subject/i.test(pista))return btn;
      await btn.hover({timeout:3000}).catch(()=>{});
      await pausa(250);
      const tieneTooltip=await marco.evaluate(()=>{
        const tips=[...document.querySelectorAll('.mat-mdc-tooltip, .mat-tooltip, [role="tooltip"], .tooltip, .cdk-overlay-container *')];
        return tips.some(el=>{
          const txt=(el.textContent || '').trim();
          return /bit[aá]cora/i.test(txt) && el.getClientRects().length>0;
        });
      }).catch(()=>false) || await page.evaluate(()=>{
        const tips=[...document.querySelectorAll('.mat-mdc-tooltip, .mat-tooltip, [role="tooltip"], .tooltip, .cdk-overlay-container *')];
        return tips.some(el=>{
          const txt=(el.textContent || '').trim();
          return /bit[aá]cora/i.test(txt) && el.getClientRects().length>0;
        });
      }).catch(()=>false);
      if(tieneTooltip)return btn;
    }
    return null;
  };

  const enFila=await revisarLista(fila.locator('button, a, [role="button"], mat-icon, [mattooltip], [ng-reflect-message]'));
  if(enFila)return {btn:enFila};

  const enUltima=await revisarLista(ultimaCelda.locator('button, a, [role="button"], mat-icon, i, svg, img, span'));
  if(enUltima)return {btn:enUltima};

  const totalCeldas=await fila.locator('td, [role="gridcell"], [role="cell"]').count().catch(()=>0);
  for(let c=totalCeldas-2;c>=Math.max(0,totalCeldas-3);c--){
    const celda=fila.locator('td, [role="gridcell"], [role="cell"]').nth(c);
    const hallado=await revisarLista(celda.locator('button, a, [role="button"], mat-icon, i, svg, img, span'));
    if(hallado)return {btn:hallado};
  }

  const diag=await fila.evaluate(tr=>{
    const tds=[...tr.querySelectorAll('td, [role="gridcell"], [role="cell"]')];
    const btns=tr.querySelectorAll('button, a, [role="button"], mat-icon').length;
    const noVacios=tds.map((td,idx)=>({idx,html:(td.innerHTML || '').replace(/\s+/g,' ').trim()})).filter(x=>x.html);
    const ult=noVacios.slice(-2).map(x=>x.idx+':'+x.html.slice(0,90)).join(' | ');
    return 'c='+tds.length+',b='+btns+(ult?', '+ult:'');
  }).catch(e=>'err:'+String(e?.message || e).slice(0,60));
  return {btn:null,diag};
}

// Abre el modal «Bitácora» de una fila de Solicitud Dinámica GMMI, extrae su tabla completa (sin truncado visual) y lo cierra.
async function leerBitacoraFila(page,marco,fila,tramite) {
  const {btn,diag}=await encontrarBotonBitacora(page,marco,fila);
  if(!btn)throw new ConsultaIncompleta('No se encontró el botón Bitácora para '+tramite.ot+(diag?' ['+diag+']':'')+'.');
  await btn.click({timeout:8000});

  const extraerModal=async ambito=>await ambito.evaluate(otBuscada=>{
    const contenedores=[...document.querySelectorAll('mat-dialog-container, [role="dialog"], .modal.show, .modal, .cdk-overlay-pane')];
    const modal=contenedores.find(el=>{
      if(!el.getClientRects().length)return false;
      const txt=el.textContent || '';
      return /bit[aá]cora/i.test(txt) && (/etapa del proceso/i.test(txt) || Boolean(el.querySelector('table, [role="table"], [role="grid"]')));
    });
    if(!modal)return null;
    const titulo=(modal.querySelector('h1, h2, h3, h4, .modal-title, [mat-dialog-title]')?.textContent || modal.textContent || '').trim();
    if(otBuscada && /bit[aá]cora\s+[A-Z0-9]{6,}/i.test(titulo) && !titulo.toUpperCase().includes(otBuscada.toUpperCase())){
      return null;
    }
    let etapaProceso='';
    const labels=[...modal.querySelectorAll('label, span, div, p')];
    const lblEtapa=labels.find(el=>/^\s*etapa del proceso\s*$/i.test(el.textContent || ''));
    if(lblEtapa){
      const cont=lblEtapa.parentElement;
      const inp=cont?.querySelector('input, textarea');
      if(inp && inp.value)etapaProceso=inp.value.trim();
      else if(lblEtapa.nextElementSibling)etapaProceso=(lblEtapa.nextElementSibling.textContent || '').trim();
    }
    const tabla=modal.querySelector('table, [role="table"], [role="grid"]');
    if(!tabla)return {etapaProceso,encabezados:[],filas:[]};
    const encabezados=[...tabla.querySelectorAll('th, [role="columnheader"]')].map(e=>(e.textContent || '').replace(/\s+/g,' ').trim());
    const filas=[...tabla.querySelectorAll('tbody tr, tr, [role="row"]')]
      .map(r=>[...r.querySelectorAll('td, [role="gridcell"], [role="cell"]')].map(c=>(c.textContent || '').replace(/\s+/g,' ').trim()))
      .filter(c=>c.length>=3);
    return {etapaProceso,encabezados,filas};
  },tramite.ot || '').catch(()=>null);

  let previo='';
  const datos=await esperar(async()=>{
    const d=(await extraerModal(marco)) || (await extraerModal(page));
    if(!d)return null;
    const firma=JSON.stringify(d);
    if(d.filas.length && firma===previo)return d;
    previo=firma;
    await pausa(500);
    return null;
  },'No cargó el modal Bitácora de '+tramite.ot+'.',15000).catch(async()=>{
    return (await extraerModal(marco)) || (await extraerModal(page));
  });

  // Cerrar el modal Bitácora (botón Cerrar, ícono × o Escape).
  for(const ambito of [marco,page]){
    const btnCerrar=ambito.getByRole('button',{name:/^\s*cerrar\s*$/i}).first();
    if(await btnCerrar.isVisible().catch(()=>false)){
      await btnCerrar.click({timeout:4000}).catch(()=>{});
      break;
    }
    const btnX=ambito.locator('mat-dialog-container button[aria-label*="close" i], mat-dialog-container button:has-text("×"), [role="dialog"] button.close').first();
    if(await btnX.isVisible().catch(()=>false)){
      await btnX.click({timeout:4000}).catch(()=>{});
      break;
    }
  }
  await page.keyboard.press('Escape').catch(()=>{});
  await esperar(async()=>!(await extraerModal(marco)) && !(await extraerModal(page)),'El modal Bitácora no se cerró.',5000).catch(()=>{});
  if(!datos)throw new ConsultaIncompleta('No se pudo leer el contenido de Bitácora de '+tramite.ot+'.');
  return leerBitacoraDinamica(datos);
}

// Prioriza trámites ACTIVADA y TARIFICADA sobre EN PROCESO/FIRMADA para leer observaciones primero.
function prioridadObservacion(seccion,t,prioridadSet,soloPortal=false) {
  const est=normalizar(t?.estatus);
  let score=0;
  if(est.includes('activad'))score+=100;
  else if(est.includes('rechaz'))score+=95;
  else if(est.includes('tarificad'))score+=85;
  else if(prioridadSet.has(t?.ot))score+=60;
  else score+=20;
  if(soloPortal){
    const tipo=normalizar(t?.tipo).replace(/_/g,' ');
    if(seccion==='gmm_dinamica' || tipo.includes('nuevo negocio') || tipo.includes('emision'))score+=15;
  }
  return score;
}

function esUrgenteObservacion(t) {
  const est=normalizar(t?.estatus);
  return est.includes('activad') || est.includes('tarificad') || est.includes('rechaz');
}
function esRechazada(estatus) {
  return normalizar(estatus).includes('rechaz');
}
function esActivadaORechazada(estatus) {
  const est=normalizar(estatus);
  return est.includes('activad') || est.includes('rechaz');
}

// Lee las secciones pedidas. pedidos: {gmm:{fechaDesde,observaciones:boolean}, vida:{fechaDesde}}
const primeraLinea=error=>{
  const raw=String(error?.message || error || '').replace(/https?:\/\/\S+/g,'[url]');
  const lines=raw.split('\n').map(l=>l.trim()).filter(Boolean);
  const head=lines[0] || '';
  const waitLine=lines.find(l=>/^-\s*waiting for /i.test(l) || /intercepts pointer events/i.test(l));
  return (waitLine?head+' ('+waitLine.replace(/^-\s*/,'')+')':head).slice(0,220);
};

// Lee las secciones pedidas. pedidos: {gmm:{fechaDesde,observaciones:boolean}, vida:{fechaDesde}}
// opciones.captura: ruta donde guardar una captura de pantalla si algo falla.
async function leerSecciones(env,pedidos,informarFuera=()=>{},opciones={}) {
  return await conTurnoGnp(async()=>{
    const browser=await chromium.launch({headless:true,...(env.CHROMIUM_EXECUTABLE_PATH?{executablePath:env.CHROMIUM_EXECUTABLE_PATH}:{})});
    const resultado={};
    let paso='inicio';
    const informar=texto=>{paso=texto;informarFuera(texto);};
    let page;
    const capturar=async()=>{
      if(!opciones.captura || !page)return;
      await page.screenshot({path:opciones.captura,fullPage:true,timeout:10000}).catch(()=>{});
    };
    try {
      const contexto=await browser.newContext({viewport:{width:1440,height:1000},acceptDownloads:false,locale:'es-MX',timezoneId:'America/Monterrey'});
      page=await contexto.newPage();
      page.setDefaultTimeout(30000);
      try {await iniciarSesion(page,env);await cerrarOnboardingGnp(page);}
      catch (error) {
        await capturar();
        const detalle=String(error?.message || '').trim();
        console.warn('Login GNP falló en lector:',detalle || 'sin detalle');
        throw new ConsultaIncompleta(detalle || 'No se pudo iniciar sesión en GNP (credenciales, reCAPTCHA o cambio en la pantalla de acceso).');
      }
      informar('Sesión iniciada');
      for(const [seccion,pedido] of Object.entries(pedidos)){
        try {
          await cerrarOnboardingGnp(page);
          let marco=await abrirConsulta(page,seccion,informar);
          let tramites=await buscarYLeer(marco,seccion,pedido.fechaDesde,informar);
          let filtroActual=seccion==='vida'?'TODAS':'TODAS';
          const avisosLectura=[];
          const otsAutoVida=new Set();
          if(seccion==='vida'){
            try {
              const autoVida=await buscarYLeer(marco,'vida',pedido.fechaDesde,informar,'Todas',/emisi[oó]n\s*autom[aá]tic/i);
              filtroActual='AUTO_VIDA';
              const porOt=new Map(tramites.map(t=>[t.ot,t]));
              for(const t of autoVida){
                t.esEmisionAutomatica=true;
                if(!porOt.has(t.ot)){
                  otsAutoVida.add(t.ot);
                  tramites.push(t);
                  porOt.set(t.ot,t);
                } else {
                  porOt.get(t.ot).esEmisionAutomatica=true;
                }
              }
            } catch(error) {
              avisosLectura.push('No se pudieron leer Emisiones Automáticas de Vida: '+primeraLinea(error));
            }
          }
          if(seccion==='vida' && pedido.soloNuevoNegocio){
            tramites=tramites.filter(t=>!/en registro/i.test(t.estatus || '') && (t.esEmisionAutomatica || /(nuevo[\s_]+negocio|emision)/.test(normalizar(t.tipo))));
          } else if(seccion==='vida' && pedido.excluirNuevoNegocio){
            tramites=tramites.filter(t=>!t.esEmisionAutomatica && !/(nuevo[\s_]+negocio|^emision$|emision nueva)/.test(normalizar(t.tipo)));
          }
          if(seccion==='gmm'){
            if(pedido.soloEmision){
              tramites=tramites.filter(t=>normalizar(t.tipo).includes('emision') || normalizar(t.tipo).includes('nuevo negocio'));
            }
          }
          const limitDetalles=pedido.soloPortal?20:MAX_DETALLES;
          if(pedido.observaciones && seccion==='gmm_dinamica'){
            const prioridad=new Set(pedido.ots || []);
            const elegibles=tramites
              .filter(t=>normalizar(t.estatusSolicitud)==='firmada' && esAbierto('gmm_dinamica',t.estatus))
              .filter(t=>prioridad.has(t.ot) || esUrgenteObservacion(t) || !pedido.fechaDesde || !t.fechaRegistro || t.fechaRegistro>=pedido.fechaDesde)
              .sort((x,y)=>{
                const px=prioridadObservacion('gmm_dinamica',x,prioridad,pedido.soloPortal);
                const py=prioridadObservacion('gmm_dinamica',y,prioridad,pedido.soloPortal);
                if(px!==py)return py-px;
                return String(y.fechaRegistro || '').localeCompare(String(x.fechaRegistro || ''));
              });
            // Leer SIEMPRE todas las ACTIVADA / TARIFICADA / prioritarias recientes, y limitar EN PROCESO para mantener el barrido rápido.
            const urgentes=elegibles.filter(t=>esUrgenteObservacion(t) || prioridad.has(t.ot));
            const resto=elegibles.filter(t=>!esUrgenteObservacion(t) && !prioridad.has(t.ot)).slice(0,Math.max(0,Math.min(12,limitDetalles-urgentes.length)));
            const candidatos=[...urgentes,...resto].slice(0,limitDetalles);
            if(candidatos.length){
              const pendientes=new Map(candidatos.map(t=>[String(t.ot).trim().toUpperCase(),t]));
              // Volver a la primera página de Solicitud Dinámica GMMI para recorrer fila por fila sin recargar por cada OT.
              marco=await abrirConsulta(page,'gmm_dinamica',()=>{});
              await esperar(async()=>Boolean((await filasVisibles(marco))?.filas?.length),'La tabla de GMMI no cargó para Bitácora.',20000).catch(()=>{});
              let fallasConsecutivas=0;
              const corteBitacora=prioridad.size===0 && !urgentes.some(u=>u.fechaRegistro && u.fechaRegistro<pedido.fechaDesde) && /^\d{4}-\d{2}-\d{2}$/.test(String(pedido.fechaDesde || '').trim())?String(pedido.fechaDesde).trim():'';
              let bitUltimaMax='';
              let bitDesc=false;
              let bitVioEnRango=false;
              let bitPagViejas=0;
              for(let pag=0;pag<60 && pendientes.size>0;pag++){
                const d=await filasVisibles(marco).catch(()=>null);
                if(!d || !d.filas.length)break;
                const filasLoc=marco.locator('tbody tr, table tr, [role="row"]').filter({has:marco.locator('td, [role="gridcell"], [role="cell"]')});
                const totalFilas=await filasLoc.count().catch(()=>0);
                for(let idx=0;idx<totalFilas && pendientes.size>0;idx++){
                  const filaLoc=filasLoc.nth(idx);
                  const txtFila=await filaLoc.innerText().catch(()=>'');
                  const matchEntry=[...pendientes.entries()].find(([otKey,tr])=>
                    txtFila.toUpperCase().includes(otKey) || (tr.numeroSolicitud && txtFila.toUpperCase().includes(String(tr.numeroSolicitud).toUpperCase()))
                  );
                  if(!matchEntry)continue;
                  const [otKey,t]=matchEntry;
                  if(fallasConsecutivas>=3 && !esUrgenteObservacion(t))continue;
                  try {
                    informar('Bitácora GMMI de '+t.ot);
                    const bit=await leerBitacoraFila(page,marco,filaLoc,t);
                    if(bit.observaciones.length)t.observaciones=bit.observaciones;
                    if(bit.etapaProceso)t.etapaProceso=bit.etapaProceso;
                    fallasConsecutivas=0;
                  } catch(error) {
                    fallasConsecutivas++;
                    if(fallasConsecutivas===1)await capturar();
                    avisosLectura.push('No se leyó la Bitácora de '+t.ot+': '+primeraLinea(error));
                  }
                  pendientes.delete(otKey);
                }
                if(!pendientes.size)break;
                if(corteBitacora){
                  const fechasBit=d.filas.map(c=>mapearFila('gmm_dinamica',d.encabezados,c).fechaRegistro).filter(f=>/^\d{4}-\d{2}-\d{2}$/.test(f));
                  if(fechasBit.length){
                    if(fechasBit.some(f=>f>=corteBitacora))bitVioEnRango=true;
                    const maxB=fechasBit.reduce((a,b)=>(a>b?a:b));
                    if(bitUltimaMax && maxB<=bitUltimaMax)bitDesc=true;
                    bitUltimaMax=maxB;
                    if(bitVioEnRango && maxB<corteBitacora){
                      bitPagViejas++;
                      if(bitDesc && bitPagViejas>=2)break;
                    } else {
                      bitPagViejas=0;
                    }
                  }
                }
                const firma=JSON.stringify(d.filas[0] || []);
                if(!await siguientePagina(marco).catch(()=>false))break;
                await esperar(async()=>{const n=await filasVisibles(marco);return n && JSON.stringify(n.filas[0] || [])!==firma;},'La tabla de GMMI no avanzó de página.',15000).catch(()=>null);
              }
              informar('Bitácoras GMMI leídas');
            }
          }
          if(pedido.observaciones && (seccion==='gmm' || seccion==='vida')){
            // Solo trámites en ACTIVADA o RECHAZADA (sin saturar leyendo EN PROCESO).
            const prioridad=new Set(pedido.ots || []);
            const candidatos=tramites
              .filter(t=>esActivadaORechazada(t.estatus) && !/registro/i.test(t.estatus))
              .filter(t=>prioridad.has(t.ot) || esUrgenteObservacion(t) || !pedido.fechaDesde || !t.fechaRegistro || t.fechaRegistro>=pedido.fechaDesde)
              .sort((x,y)=>{
                const px=prioridadObservacion(seccion,x,prioridad,pedido.soloPortal);
                const py=prioridadObservacion(seccion,y,prioridad,pedido.soloPortal);
                if(px!==py)return py-px;
                return String(y.fechaRegistro || '').localeCompare(String(x.fechaRegistro || ''));
              })
              .slice(0,limitDetalles);
            // Agrupar los ya elegidos por filtro para reutilizar la tabla sin reabrir /home/servicios en cada OT.
            const claveFiltro=t=>(seccion==='vida' && otsAutoVida.has(t.ot))?'AUTO_VIDA':('EST:'+String(t.estatus || '').trim().toUpperCase());
            candidatos.sort((a,b)=>claveFiltro(a).localeCompare(claveFiltro(b)));
            let fallasConsecutivas=0;
            for(const t of candidatos){
              if(fallasConsecutivas>=3 && !esUrgenteObservacion(t)){
                avisosLectura.push('Se omitieron observaciones restantes tras 3 fallas consecutivas.');
                break;
              }
              try {
                informar('Observaciones de '+t.ot);
                const filtroDeseado=claveFiltro(t);
                const marcoOk=marco && await marco.locator('mat-select').count().catch(()=>0)>0
                  && await marco.locator('table, [role="table"], [role="grid"]').count().catch(()=>0)>0;
                if(!marcoOk){
                  marco=await abrirConsulta(page,seccion,()=>{});
                  filtroActual=null;
                }
                const aplicarFiltro=async()=>{
                  if(filtroDeseado==='AUTO_VIDA'){
                    await buscarYLeer(marco,'vida',pedido.fechaDesde,()=>{},'Todas',/emisi[oó]n\s*autom[aá]tic/i);
                  } else {
                    await buscarYLeer(marco,seccion,pedido.fechaDesde,()=>{},t.estatus);
                  }
                };
                let filtroRecienAplicado=false;
                if(filtroActual!==filtroDeseado){
                  try { await aplicarFiltro(); }
                  catch {
                    marco=await abrirConsulta(page,seccion,()=>{});
                    await aplicarFiltro();
                  }
                  filtroActual=filtroDeseado;
                  filtroRecienAplicado=true;
                }
                try {
                  Object.assign(t,await leerObservaciones(page,marco,t.ot,seccion));
                } catch(errObs) {
                  if(!filtroRecienAplicado && errObs instanceof ConsultaIncompleta){
                    marco=await abrirConsulta(page,seccion,()=>{});
                    await aplicarFiltro();
                    filtroActual=filtroDeseado;
                    Object.assign(t,await leerObservaciones(page,marco,t.ot,seccion));
                  } else {
                    throw errObs;
                  }
                }
                fallasConsecutivas=0;
              } catch(error) {
                fallasConsecutivas++;
                if(fallasConsecutivas===1)await capturar();
                filtroActual=null;
                avisosLectura.push('No se leyeron las observaciones de '+t.ot+': '+primeraLinea(error));
              }
            }
            informar('Observaciones leídas');
          }
          resultado[seccion]={ok:true,tramites,advertencias:avisosLectura};
        } catch(error) {
          await capturar();
          const base=error instanceof ConsultaIncompleta?error.message:'No se pudo leer '+seccion.toUpperCase()+' en GNP.';
          resultado[seccion]={ok:false,error:base+' Último paso: '+paso+'.'+(error instanceof ConsultaIncompleta?'':' Detalle: '+primeraLinea(error))};
        }
      }
      // Cruzar observaciones entre Solicitud Dinámica GMMI y Servicios Asistidos GMM cuando comparten la misma OT.
      if(resultado.gmm_dinamica?.ok && resultado.gmm?.ok){
        const porOtGmm=new Map();
        for(const g of resultado.gmm.tramites || []){
          const k=String(g.ot || '').trim().toUpperCase().replace(/^0+(?=\d)/,'');
          if(k)porOtGmm.set(k,g);
        }
        for(const d of resultado.gmm_dinamica.tramites || []){
          const k=String(d.ot || '').trim().toUpperCase().replace(/^0+(?=\d)/,'');
          const g=k?porOtGmm.get(k):null;
          if(!g)continue;
          const combinadas=unirObservaciones(d.observaciones,g.observaciones);
          if(combinadas.length){
            d.observaciones=combinadas;
            g.observaciones=combinadas;
          }
        }
      }
      return resultado;
    } finally {await browser.close();}
  });
}

module.exports={leerSecciones,leerDetalle,leerDetalleVida,leerBitacoraDinamica,fechaHoraBitacora,unirObservaciones,mapearFila,fechaIso};
