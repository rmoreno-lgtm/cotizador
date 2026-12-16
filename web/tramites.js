(()=>{
  const elemento=id=>document.getElementById('tramites-'+id);
  const boton=elemento('actualizar');
  const reporte=elemento('reporte');
  const mensaje=elemento('mensaje');
  const formato=new Intl.DateTimeFormat('es-MX',{dateStyle:'medium',timeStyle:'short'});
  let temporizador;
  let pendiente=false;

  function mostrar({configurado,enCurso,error,ultimaConsulta,exploracion,vistaPrevia}) {
    boton.disabled=!configurado || enCurso;
    reporte.disabled=!configurado || enCurso || !vistaPrevia;
    mostrarVista(vistaPrevia);
    mensaje.textContent=error || (enCurso?'Consultando GNP…':configurado
      ? (vistaPrevia || ultimaConsulta?'':'Abre la tabla de GNP antes de generar el reporte.')
      : 'La consulta requiere las credenciales de GNP en Railway.');
    const ruta=elemento('exploracion');
    ruta.hidden=!exploracion.length;
    if(error && exploracion.length)ruta.open=true;
    elemento('pasos').replaceChildren(...exploracion.map(texto=>{
      const li=document.createElement('li');
      li.textContent=texto;
      return li;
    }));
    if(!ultimaConsulta)return;
    const {consultadoEn,tramites,paginas}=ultimaConsulta;
    elemento('consulta').textContent='Última consulta exitosa: '+formato.format(new Date(consultadoEn))+
      ' · '+paginas+' '+(paginas===1?'página revisada':'páginas revisadas');
    elemento('resultados').hidden=false;
    const enProceso=tramites.filter(t=>t.estado==='En proceso').length;
    elemento('totales').textContent=enProceso+' en proceso · '+(tramites.length-enProceso)+' activados';
    elemento('filas').replaceChildren(...tramites.map(({folio,estado})=>{
      const fila=document.createElement('tr');
      fila.insertCell().textContent=folio;
      fila.insertCell().textContent=estado;
      return fila;
    }));
  }

  function mostrarVista(vista) {
    elemento('vista').hidden=!vista;
    if(!vista){
      elemento('vista-columnas').replaceChildren();
      elemento('vista-filas').replaceChildren();
      return;
    }
    const {columnas,filas,consultadoEn}=vista;
    elemento('vista-detalle').textContent=filas.length
      ? 'Primera página · '+filas.length+' filas · '+formato.format(new Date(consultadoEn))
      : 'GNP indicó que no hay trámites en esta consulta.';
    elemento('vista-columnas').replaceChildren(...columnas.map(nombre=>{
      const th=document.createElement('th');
      th.scope='col';
      th.textContent=nombre;
      return th;
    }));
    elemento('vista-filas').replaceChildren(...filas.map(celdas=>{
      const fila=document.createElement('tr');
      for(const valor of celdas)fila.insertCell().textContent=valor;
      return fila;
    }));
  }

  async function cargar() {
    if(pendiente || location.hash!=='#tramites')return;
    clearTimeout(temporizador);
    pendiente=true;
    try {
      const respuesta=await fetch('/api/tramites');
      if(!respuesta.ok)throw new Error();
      const datos=await respuesta.json();
      mostrar(datos);
      if(datos.enCurso)temporizador=setTimeout(cargar,2000);
    } catch {
      mensaje.textContent='No se pudo cargar el estado de la consulta.';
      temporizador=setTimeout(cargar,5000);
    } finally {pendiente=false;}
  }

  async function iniciar(ruta) {
    boton.disabled=true;
    reporte.disabled=true;
    mensaje.textContent='Iniciando consulta…';
    try {
      const respuesta=await fetch('/api/tramites/'+ruta,{method:'POST'});
      if(!respuesta.ok){
        const datos=await respuesta.json().catch(()=>({}));
        throw new Error(datos.error || 'No se pudo iniciar la consulta.');
      }
      await cargar();
    } catch(error) {
      await cargar();
      mensaje.textContent=error.message;
    }
  }
  boton.addEventListener('click',()=>iniciar('vista'));
  reporte.addEventListener('click',()=>iniciar('actualizar'));
  window.addEventListener('hashchange',cargar);
  void cargar();
})();

// Vigilancias automáticas: reglas, frecuencia, horario y avisos.
(()=>{
  const $=id=>document.getElementById(id);
  if(!$('vig-lista'))return;
  if(!document.querySelector('link[href="/tramites.css"]')){
    const css=document.createElement('link');
    css.rel='stylesheet';css.href='/tramites.css';
    document.head.append(css);
  }
  const form=$('vig-form');
  const formato=new Intl.DateTimeFormat('es-MX',{dateStyle:'medium',timeStyle:'short'});
  const dias=['','Lun','Mar','Mié','Jue','Vie','Sáb','Dom'];
  const frecuencia=m=>m<60?m+' min':m%60===0?(m===1440?'1 vez al día':'cada '+m/60+' h'):'cada '+m+' min';
  const fechaHaceDias=(d=15)=>{
    const dt=new Date(Date.now()-Math.max(0,Number(d)||0)*86400000);
    return dt.getFullYear()+'-'+String(dt.getMonth()+1).padStart(2,'0')+'-'+String(dt.getDate()).padStart(2,'0');
  };
  const genDesdeEl=$('gen-desde');
  if(genDesdeEl && !genDesdeEl.value)genDesdeEl.value=fechaHaceDias(15);
  let estado=null;
  let snapshotEstado=null;
  let editando=null;
  let temporizador;
  let equipoContactos=[];
  let genPagina=1;
  const GEN_POR_PAGINA=10;

  const badgeEstatusColor=(est)=>{
    const s=norm(est);
    if(s.includes('activad') || s.includes('tarificad') || s.includes('reproces'))return 'vig-badge-bandera';
    if(s.includes('rechaz') || s.includes('cancel'))return 'vig-badge-cerrado';
    if(s.includes('terminad') || s.includes('emitid'))return 'vig-badge-ok';
    if(s.includes('proceso') || s.includes('firmad'))return 'vig-badge-proceso';
    if(s.includes('registro'))return 'vig-badge-registro';
    return 'vig-badge-pausa';
  };

  function formatoEstatusMayus(est){
    const s=norm(est);
    if(s==='rechazado')return 'RECHAZADA';
    if(s==='cancelado')return 'CANCELADA';
    return String(est || '—').trim().toUpperCase();
  }

  function obtenerTodosTramitesSnapshot(desde=''){
    const secs=snapshotEstado?.snapshot?.secciones || {};
    const lista=[];
    const vistos=new Set();
    for(const secKey of ['gmm','vida']){
      const sec=secs[secKey];
      if(!sec?.ok || !Array.isArray(sec.tramites))continue;
      for(const t of sec.tramites){
        // Cotizador #tramites muestra únicamente trámites asistidos/post-emisión (no Nuevo Negocio)
        const tp=norm(t.tipo);
        if(/(nuevo[\s_]+negocio|^emision$|emision nueva)/.test(tp))continue;
        if(desde && t.fechaRegistro && t.fechaRegistro<desde)continue;
        const k=secKey+':'+(t.ot || '');
        if(!t.ot || vistos.has(k))continue;
        vistos.add(k);
        lista.push({...t,_seccion:secKey});
      }
    }
    return lista;
  }

  function pintarBandejaGeneral(){
    const tbody=$('gen-filas');
    const pag=$('gen-paginacion');
    const estEl=$('gen-estado');
    if(!tbody)return;
    const desde=$('gen-desde')?.value || '';
    const todos=obtenerTodosTramitesSnapshot(desde);
    const ramo=$('gen-ramo')?.value || 'todos';
    const estFiltro=$('gen-estatus')?.value || 'abiertos';
    const btnReg=$('gen-toggle-registro');
    if(btnReg)btnReg.textContent=estFiltro==='registro'?'🔄 Volver a En Proceso':'📝 Ver En Registro';
    const q=norm($('gen-buscar')?.value || '');

    const filtrados=todos.filter(t=>{
      if(ramo!=='todos' && t._seccion!==ramo)return false;
      const es=norm(t.estatus);
      if(estFiltro==='abiertos' && !(es.includes('proceso') || es.includes('activad') || es.includes('tarificad') || es.includes('reproces') || es.includes('firmad')))return false;
      if(estFiltro==='registro' && !es.includes('registro'))return false;
      if(estFiltro==='rechazados' && !(es.includes('rechaz') || es.includes('cancel')))return false;
      if(estFiltro==='terminados' && !(es.includes('terminad') || es.includes('emitid')))return false;
      if(q){
        const txt=norm([t.ot,t.contratante,t.poliza,t.tipo,t.estatus].join(' '));
        if(!txt.includes(q))return false;
      }
      return true;
    }).sort((a,b)=>String(b.fechaRegistro || '').localeCompare(String(a.fechaRegistro || '')));

    if(estEl){
      const act=snapshotEstado?.snapshot?.consultadoEn?fecha(snapshotEstado.snapshot.consultadoEn):'Sin sincronizar aún';
      const msgCurso=snapshotEstado?.enCurso?' · 🔄 Actualizando desde GNP: '+(snapshotEstado.progreso?.at(-1) || 'iniciando...'):'';
      const secErrs=Object.entries(snapshotEstado?.snapshot?.secciones||{})
        .filter(([,s])=>s&&s.ok===false&&s.error)
        .map(([k,s])=>k+': '+s.error);
      const secAdvs=Object.entries(snapshotEstado?.snapshot?.secciones||{})
        .flatMap(([k,s])=>(Array.isArray(s?.advertencias)?s.advertencias:[]).slice(0,2).map(a=>k+': '+a));
      const errTexto=snapshotEstado?.error||(secErrs.length?secErrs.join(' | '):'');
      const errMsg=errTexto?' · ⚠️ '+errTexto:(secAdvs.length?' · ⚠️ '+secAdvs.join(' | '):'');
      let extraInfo='';
      if(!todos.length&&!errTexto&&snapshotEstado?.snapshot?.consultadoEn){
        const totalBruto=Object.values(snapshotEstado.snapshot.secciones||{}).reduce((acc,s)=>acc+((s&&Array.isArray(s.tramites))?s.tramites.length:0),0);
        if(totalBruto>0)extraInfo=' ('+totalBruto+' de Nuevo Negocio o anteriores a '+desde+')';
      }
      estEl.textContent='Última lectura de GNP: '+act+' · Mostrando '+filtrados.length+' de '+todos.length+' trámites'+(desde?' (desde '+desde+')':'')+extraInfo+msgCurso+errMsg;
    }

    const total=filtrados.length;
    const totalPaginas=Math.max(1,Math.ceil(total/GEN_POR_PAGINA));
    genPagina=Math.min(Math.max(1,genPagina),totalPaginas);
    const inicio=(genPagina-1)*GEN_POR_PAGINA;
    const pagina=filtrados.slice(inicio,inicio+GEN_POR_PAGINA);

    const etiquetaSec=k=>k==='vida'?'Vida · Asistidos':(k==='gmm_dinamica'?'GMM · Dinámica':'GMM · Asistidos');
    const secBadgeCls=k=>k==='vida'?'vig-badge-vida':(k==='gmm_dinamica'?'vig-badge-morado':'vig-badge-gmm');

    tbody.replaceChildren(...(pagina.length?pagina.map(t=>{
      const tr=document.createElement('tr');
      const estNorm=norm(t.estatus);
      if(estNorm.includes('activad') || estNorm.includes('tarificad') || estNorm.includes('reproces'))tr.className='vig-fila-bandera';
      else if(estNorm.includes('rechaz') || estNorm.includes('cancel'))tr.className='vig-fila-rechazada';
      const listaObs=(t.observaciones || []).filter(o=>o && String(o.texto || '').trim());
      const deGnp=listaObs.filter(o=>/empleado gnp|^observaciones portal$|^bit[aá]cora gnp/i.test(String(o.autor || '')));
      const fuenteObs=deGnp.length?deGnp:listaObs;
      const obs=[...fuenteObs].sort((a,b)=>String(b.fecha || '').localeCompare(String(a.fecha || '')))[0] || null;
      tr.insertCell().append(el('span',{className:'vig-badge '+secBadgeCls(t._seccion),textContent:etiquetaSec(t._seccion)}));
      tr.insertCell().textContent=t.ot || '—';
      tr.insertCell().textContent=t.contratante || '—';
      tr.insertCell().textContent=t.tipoMovimiento || t.tipo || '—';
      tr.insertCell().textContent=String(t.poliza || '').trim().replace(/^0+(?=\d)/,'') || '—';
      tr.insertCell().append(el('span',{className:'vig-badge '+badgeEstatusColor(t.estatus),textContent:formatoEstatusMayus(t.estatus)}));
      tr.insertCell().textContent=t.fechaRegistro || '—';
      tr.insertCell().textContent=t.fechaCompromiso || '—';
      tr.insertCell().textContent=obs?((obs.fecha?obs.fecha+': ':'')+obs.texto):'—';
      tr.insertCell().append(el('button',{
        type:'button',
        className:'secondary',
        textContent:'⭐ Seguir',
        title:'Crear alerta puntual para esta OT',
        onclick:()=>estado && abrirFormulario({
          puntual:true,
          nombre:'Seguimiento '+t.ot+' · '+(t.contratante || '').slice(0,40),
          seccion:t._seccion==='gmm_dinamica'?'gmm':t._seccion,
          estatus:estado.secciones[t._seccion==='gmm_dinamica'?'gmm':t._seccion]?.estatus || [],
          ots:[t.ot],
          cadaMinutos:60,
          autoPausarTerminados:true,
          avisar:{nuevos:false,estatus:true,observaciones:true,compromiso:true,salidas:true},
          correos:[],
          whatsapp:[]
        })
      }));
      return tr;
    }):[el('tr',{},el('td',{colSpan:10,textContent:todos.length?'No hay trámites que coincidan con los filtros.':'Presiona «🔄 Actualizar desde GNP» para cargar todos tus trámites.'}))]));

    if(!pag)return;
    if(!total || totalPaginas<=1){pag.replaceChildren();return;}
    const btns=el('div',{className:'vig-pag-botones'},
      el('button',{type:'button',className:'secondary',textContent:'← Anterior',disabled:genPagina<=1,onclick:()=>{genPagina=Math.max(1,genPagina-1);pintarBandejaGeneral();}}),
      el('span',{className:'hint',textContent:'Página '+genPagina+' de '+totalPaginas+' ('+total+' trámites)'}),
      el('button',{type:'button',className:'secondary',textContent:'Siguiente →',disabled:genPagina>=totalPaginas,onclick:()=>{genPagina=Math.min(totalPaginas,genPagina+1);pintarBandejaGeneral();}})
    );
    pag.replaceChildren(el('span',{}),btns);
  }

  async function cargarEquipo(){
    try{
      const r=await fetch('/api/equipo-contactos');
      if(!r.ok)return;
      const d=await r.json();
      equipoContactos=Array.isArray(d.contactos)?d.contactos:[];
      if(!form.hidden)pintarEquipoFormulario();
    }catch{}
  }

  function parseLista(val){
    return String(val || '').split(/[,\n;]+/).map(x=>x.trim()).filter(Boolean);
  }

  function toggleValorEnCampo(campo,valor,agregar){
    if(!valor)return;
    const actual=parseLista(campo.value);
    const existe=actual.some(x=>x.toLowerCase()===valor.toLowerCase());
    if(agregar && !existe)actual.push(valor);
    if(!agregar && existe){
      campo.value=actual.filter(x=>x.toLowerCase()!==valor.toLowerCase()).join(', ');
      return;
    }
    campo.value=actual.join(', ');
  }

  function pintarEquipoFormulario(){
    const wrap=$('vig-equipo-wrap');
    const lista=$('vig-equipo-lista');
    if(!wrap || !lista)return;
    if(!equipoContactos.length){
      wrap.hidden=false;
      lista.replaceChildren(el('span',{className:'hint',textContent:'Aún no hay usuarios con correo o WhatsApp guardados. Agrégalos en «+ Agregar / editar usuarios» para seleccionarlos aquí.'}));
      return;
    }
    wrap.hidden=false;
    const correosSet=new Set(parseLista(form.correos.value).map(x=>x.toLowerCase()));
    const waSet=new Set(parseLista(form.whatsapp.value).map(x=>x.replace(/[^\d]/g,'')));
    lista.replaceChildren(...equipoContactos.map(u=>{
      const tieneCorreo=u.correo && correosSet.has(u.correo.toLowerCase());
      const tieneWa=u.whatsapp && waSet.has(u.whatsapp.replace(/[^\d]/g,''));
      const cb=el('input',{type:'checkbox',checked:Boolean(tieneCorreo || tieneWa)});
      cb.addEventListener('change',()=>{
        toggleValorEnCampo(form.correos,u.correo,cb.checked);
        toggleValorEnCampo(form.whatsapp,u.whatsapp,cb.checked);
      });
      const detalle=[u.rol==='admin'?'Admin':'',u.empresa,u.whatsapp?'📱 '+u.whatsapp:'',u.correo?'✉️ '+u.correo:''].filter(Boolean).join(' · ');
      const items=[cb,el('span',{textContent:u.nombre+' '})];
      if(detalle)items.push(el('small',{textContent:'('+detalle+')'}));
      return el('label',{className:'vig-equipo-chip'},...items);
    }));
  }

  const el=(tag,props={},...hijos)=>{const e=document.createElement(tag);Object.assign(e,props);e.append(...hijos.filter(x=>x!==null && x!==undefined && x!==false));return e;};
  const fecha=v=>v?formato.format(new Date(v)):'—';
  const norm=s=>String(s || '').normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase().trim();
  const badgeEstatus=estatus=>{
    const s=norm(estatus);
    if(s.includes('activad'))return {cls:'vig-badge vig-badge-bandera',txt:'🚩 '+estatus};
    if(s.includes('reproces'))return {cls:'vig-badge vig-badge-bandera',txt:'⚠️ '+estatus};
    if(s.includes('terminad') || s.includes('emitid'))return {cls:'vig-badge vig-badge-ok',txt:'✅ '+estatus};
    if(s.includes('rechaz') || s.includes('cancel'))return {cls:'vig-badge vig-badge-cerrado',txt:'❌ '+estatus};
    if(s.includes('proceso') || s.includes('firmad'))return {cls:'vig-badge vig-badge-proceso',txt:'🔄 '+estatus};
    if(s.includes('registro'))return {cls:'vig-badge vig-badge-registro',txt:'📝 '+estatus};
    return {cls:'vig-badge vig-badge-pausa',txt:estatus || '—'};
  };

  function pintarEstatus(seccion,marcados) {
    const info=estado.secciones[seccion];
    const elegidos=new Set(marcados || info.abiertos);
    $('vig-estatus').replaceChildren(...info.estatus.map(e=>el('label',{},
      el('input',{type:'checkbox',name:'estatus',value:e,checked:elegidos.has(e)}),e)));
  }

  function abrirFormulario(regla) {
    editando=regla?.id || null;
    if(regla && !regla.id)regla={horario:{dias:[1,2,3,4,5],desde:'08:00',hasta:'20:00'},avisar:{nuevos:true,estatus:true,observaciones:true,compromiso:true,salidas:true},
      leerObservaciones:true,autoPausarTerminados:true,correos:[],whatsapp:[],claveAgente:'',activa:true,fechaDesde:'',...regla};
    form.reset();
    form.classList.toggle('vig-modo-puntual',Boolean(regla?.puntual));
    $('vig-form-titulo').textContent=editando?'Editar regla de vigilancia':(regla?.puntual?'⭐ Seguimiento puntual · '+(regla.ots?.[0] || ''):'Nueva regla de vigilancia');
    $('vig-seccion').replaceChildren(...Object.entries(estado.secciones)
      .filter(([k])=>k==='gmm' || k==='vida')
      .map(([k,v])=>el('option',{value:k,textContent:v.nombre})));
    if(regla){
      form.nombre.value=regla.nombre;
      form.seccion.value=regla.seccion==='gmm_dinamica'?'gmm':regla.seccion;
      form.fechaDesde.value=regla.fechaDesde || '';
      form.cadaMinutos.value=String(regla.cadaMinutos);
      if(form.cadaMinutos.value!==String(regla.cadaMinutos))
        form.cadaMinutos.append(el('option',{value:regla.cadaMinutos,textContent:frecuencia(regla.cadaMinutos),selected:true}));
      form.desde.value=regla.horario.desde;
      form.hasta.value=regla.horario.hasta;
      for(const c of form.querySelectorAll('[name=dias]'))c.checked=regla.horario.dias.includes(Number(c.value));
      for(const c of form.querySelectorAll('[name=avisar]'))c.checked=regla.avisar[c.value];
      form.leerObservaciones.checked=regla.leerObservaciones;
      if(form.autoPausarTerminados)form.autoPausarTerminados.checked=Boolean(regla.autoPausarTerminados);
      form.correos.value=regla.correos.join(', ');
      form.whatsapp.value=regla.whatsapp.join(', ');
      form.claveAgente.value=regla.claveAgente || '';
      form.ots.value=(regla.ots || []).join(', ');
      form.activa.checked=regla.activa;
    } else {
      form.fechaDesde.value=new Date(Date.now()-7*86400000).toLocaleDateString('en-CA');
      if(form.autoPausarTerminados)form.autoPausarTerminados.checked=true;
    }
    pintarEstatus(form.seccion.value,regla?.estatus);
    pintarEquipoFormulario();
    form.hidden=false;
    form.nombre.focus();
  }

  function leerFormulario() {
    const marcados=name=>[...form.querySelectorAll('[name='+name+']:checked')].map(c=>c.value);
    const avisar=Object.fromEntries([...form.querySelectorAll('[name=avisar]')].map(c=>[c.value,c.checked]));
    return {
      nombre:form.nombre.value,seccion:form.seccion.value,fechaDesde:form.fechaDesde.value,
      estatus:marcados('estatus'),cadaMinutos:Number(form.cadaMinutos.value),
      horario:{dias:marcados('dias').map(Number),desde:form.desde.value,hasta:form.hasta.value},
      avisar,leerObservaciones:form.leerObservaciones.checked,
      autoPausarTerminados:Boolean(form.autoPausarTerminados?.checked),
      correos:form.correos.value,whatsapp:form.whatsapp.value,claveAgente:form.claveAgente.value,ots:form.ots.value,
      activa:form.activa.checked
    };
  }

  async function pedir(url,opciones={}) {
    let r;
    try {
      r=await fetch(url,{...opciones,headers:{'Content-Type':'application/json'}});
    } catch {
      throw new Error('Sin conexión temporal con el servidor. Reintentando…');
    }
    if(!r.ok){
      const d=await r.json().catch(()=>({}));
      throw new Error(d.error || 'No se pudo completar la acción.');
    }
    return r.status===204||r.status===202?null:await r.json();
  }

  function resultado(r) {
    if(!r.ultimoResultado)return 'Aún no se ejecuta.';
    if(!r.ultimoResultado.ok)return 'Error: '+r.ultimoResultado.error;
    return r.ultimoResultado.inicial
      ? 'Línea base tomada · '+r.ultimoResultado.enVista+' trámites en la vista'
      : r.ultimoResultado.cambios+' cambios · '+r.ultimoResultado.enVista+' trámites en la vista';
  }

  function tarjeta(r) {
    const s=estado.secciones[r.seccion] || {nombre:r.seccion};
    const esGmm=r.seccion==='gmm' || r.seccion==='gmm_dinamica';
    const destinos=[
      ...r.correos.map(c=>{
        const m=equipoContactos.find(u=>u.correo && u.correo.toLowerCase()===c.toLowerCase());
        return el('span',{className:'vig-chip-destino vig-chip-mail',textContent:'✉️ '+(m?m.nombre+' ('+c+')':c)});
      }),
      ...r.whatsapp.map(w=>{
        const wd=w.replace(/[^\d]/g,'');
        const m=equipoContactos.find(u=>u.whatsapp && u.whatsapp.replace(/[^\d]/g,'')===wd);
        return el('span',{className:'vig-chip-destino vig-chip-wa',textContent:'📱 '+(m?m.nombre+' ('+w+')':w)});
      })
    ];
    const acciones=el('div',{className:'vig-acciones'},
      el('button',{type:'button',textContent:'▶ Revisar ahora',disabled:!estado.configurado || estado.ocupado,onclick:()=>accion(()=>pedir('/api/tramites/vigilancias/'+r.id+'/ejecutar',{method:'POST'}),'Revisando GNP…')}),
      el('button',{type:'button',className:'secondary',textContent:'📋 Ver trámites',onclick:()=>verTramites(r)}),
      el('button',{type:'button',className:'secondary',textContent:'✏️ Editar',onclick:()=>abrirFormulario(r)}),
      el('button',{type:'button',className:'secondary',textContent:r.activa?'⏸ Pausar':'▶ Activar',onclick:()=>accion(()=>pedir('/api/tramites/vigilancias/'+r.id,{method:'PUT',body:JSON.stringify({...r,activa:!r.activa})}))}),
      el('button',{type:'button',className:'secondary vig-btn-peligro',textContent:'🗑 Dar de baja',onclick:()=>{if(confirm('¿Dar de baja y eliminar la regla «'+r.nombre+'»?'))accion(()=>pedir('/api/tramites/vigilancias/'+r.id,{method:'DELETE'}));}}));

    const head=el('div',{className:'vig-regla-head'},
      el('h3',{},
        el('span',{className:'vig-badge '+(esGmm?'vig-badge-gmm':'vig-badge-vida'),textContent:esGmm?'GMM · Asistidos':'Vida · Asistidos'}),
        el('span',{textContent:r.nombre})
      ),
      el('div',{},
        el('span',{className:'vig-badge '+(r.activa?'vig-badge-activa':'vig-badge-pausa'),textContent:r.activa?'● Activa':'⏸ En pausa'+(r.ultimoResultado?.autoPausada?' (auto-baja al terminar)':'')})
      )
    );

    const conteoChips=(r.ultimoResultado?.conteo || []).map(c=>{
      const b=badgeEstatus(c.estatus);
      return el('span',{className:b.cls,textContent:b.txt+': '+c.total});
    });

    return el('article',{className:'vig-regla '+(esGmm?'vig-regla-gmm ':'vig-regla-vida ')+(r.activa?'':'vig-pausada')},
      head,
      el('p',{className:'hint',textContent:'Estatus vigilados: '+r.estatus.join(', ')+(r.fechaDesde?' · desde '+r.fechaDesde:'')+(r.claveAgente?' · clave '+r.claveAgente:'')+(r.autoPausarTerminados?' · Auto-baja al terminar':'')}),
      el('p',{textContent:'⏰ '+frecuencia(r.cadaMinutos)+' · '+r.horario.dias.map(d=>dias[d]).join(' ')+' · '+r.horario.desde+'–'+r.horario.hasta}),
      el('div',{className:'vig-destinos'},...(destinos.length?destinos:[el('span',{className:'vig-chip-destino',textContent:'Sin destinatarios configurados'})])),
      el('p',{className:'hint',textContent:'Última: '+fecha(r.ultimaEjecucion)+' · Próxima: '+(r.activa?fecha(r.proximaEjecucion):'—')+' · '+resultado(r)}),
      ...(conteoChips.length?[el('div',{className:'vig-conteo'},...conteoChips)]:[]),
      ...(r.ots?.length?[el('p',{className:'hint',textContent:'Seguimiento puntual (OTs): '+r.ots.join(', ')})]:[]),
      ...(r.ultimoResultado?.advertencias?.length?[el('p',{className:'hint',textContent:'Advertencias: '+r.ultimoResultado.advertencias.join(' · ')})]:[]),
      ...(r.ultimoResultado && !r.ultimoResultado.ok?[el('p',{className:'hint'},el('a',{href:'/api/tramites/vigilancias/captura-error?'+Date.now(),target:'_blank',rel:'noopener',textContent:'Ver captura de GNP al momento del error'}))]:[]),
      acciones);
  }

  let tramitesLista=[];
  let tramitesRegla=null;
  let tramitesPagina=1;
  let tramitesPorPagina=8;

  function pintarTablaTramites() {
    const r=tramitesRegla;
    if(!r)return;
    const total=tramitesLista.length;
    const totalPaginas=Math.max(1,Math.ceil(total/tramitesPorPagina));
    tramitesPagina=Math.min(Math.max(1,tramitesPagina),totalPaginas);
    const inicio=(tramitesPagina-1)*tramitesPorPagina;
    const pagina=tramitesLista.slice(inicio,inicio+tramitesPorPagina);

    $('vig-tramites-filas').replaceChildren(...(pagina.length?pagina.map(t=>{
      const fila=document.createElement('tr');
      const b=badgeEstatus(t.estatus);
      const esGmm=r.seccion==='gmm' || r.seccion==='gmm_dinamica';
      if(norm(t.estatus).includes('activad') || norm(t.estatus).includes('reproces'))fila.className='vig-fila-bandera';
      fila.insertCell().append(el('span',{className:'vig-badge '+(esGmm?'vig-badge-gmm':'vig-badge-vida'),textContent:esGmm?'GMM':'Vida'}));
      fila.insertCell().textContent=t.ot || '—';
      fila.insertCell().textContent=t.contratante || '—';
      fila.insertCell().textContent=t.tipoMovimiento || t.tipo || '—';
      fila.insertCell().textContent=String(t.poliza || '').trim().replace(/^0+(?=\d)/,'') || '—';
      fila.insertCell().append(el('span',{className:b.cls,textContent:b.txt}));
      fila.insertCell().textContent=t.fechaRegistro || '—';
      fila.insertCell().textContent=t.fechaCompromiso || '—';
      fila.insertCell().textContent=t.observacionGnp?((t.observacionGnp.fecha?t.observacionGnp.fecha+': ':'')+t.observacionGnp.texto):(t.observacionesLeidas?'Sin observaciones de GNP':'—');
      const botones=el('div',{style:'display:flex;gap:4px;justify-content:center'},
        el('button',{type:'button',className:'secondary',textContent:'⭐',title:'Seguir esta OT de cerca',ariaLabel:'Seguir esta OT',
          onclick:()=>abrirFormulario({puntual:true,nombre:'Seguimiento '+t.ot+' · '+(t.contratante || '').slice(0,40),seccion:r.seccion,
            estatus:estado.secciones[r.seccion].estatus,ots:[t.ot],cadaMinutos:60,autoPausarTerminados:true,
            avisar:{nuevos:false,estatus:true,observaciones:true,compromiso:true,salidas:true},correos:r.correos,whatsapp:r.whatsapp})})
      );
      if(r.ots?.includes(t.ot)){
        botones.append(el('button',{type:'button',className:'secondary vig-btn-peligro',textContent:'🔕',title:'Quitar OT de la regla',ariaLabel:'Quitar OT',
          onclick:()=>{
            const restantes=r.ots.filter(o=>o!==t.ot);
            const cuerpo=restantes.length?{...r,ots:restantes}:{...r,activa:false};
            void accion(()=>pedir('/api/tramites/vigilancias/'+r.id,{method:'PUT',body:JSON.stringify(cuerpo)}),'OT '+t.ot+' dada de baja de la regla.');
          }}));
      }
      fila.insertCell().append(botones);
      return fila;
    }):[el('tr',{},el('td',{colSpan:10,textContent:'No hay trámites que cumplan la regla.'}))]));

    const pag=$('vig-tramites-paginacion');
    if(!pag)return;
    if(!total){pag.replaceChildren();return;}
    const selector=el('select',{onchange:e=>{tramitesPorPagina=Number(e.target.value);tramitesPagina=1;pintarTablaTramites();}},
      ...[5,8,10,15].map(n=>el('option',{value:String(n),textContent:n+' por página',selected:n===tramitesPorPagina}))
    );
    const info=el('div',{className:'vig-pag-controles'},
      el('span',{textContent:'Mostrando '+(inicio+1)+'–'+Math.min(inicio+tramitesPorPagina,total)+' de '+total+' trámites'}),
      selector
    );
    const btns=el('div',{className:'vig-pag-botones'});
    if(totalPaginas>1){
      btns.append(el('button',{type:'button',className:'secondary',textContent:'← Anterior',disabled:tramitesPagina<=1,
        onclick:()=>{tramitesPagina=Math.max(1,tramitesPagina-1);pintarTablaTramites();}}));
      const paginas=Array.from({length:totalPaginas},(_,i)=>i+1).filter(p=>p===1 || p===totalPaginas || Math.abs(p-tramitesPagina)<=2);
      paginas.forEach((p,idx)=>{
        if(idx>0 && p-paginas[idx-1]>1)btns.append(el('span',{textContent:'…'}));
        btns.append(el('button',{type:'button',className:p===tramitesPagina?'vig-pag-activa':'secondary',textContent:String(p),
          onclick:()=>{tramitesPagina=p;pintarTablaTramites();}}));
      });
      btns.append(el('button',{type:'button',className:'secondary',textContent:'Siguiente →',disabled:tramitesPagina>=totalPaginas,
        onclick:()=>{tramitesPagina=Math.min(totalPaginas,tramitesPagina+1);pintarTablaTramites();}}));
    }
    pag.replaceChildren(info,btns);
  }

  async function verTramites(r) {
    const d=await pedir('/api/tramites/vigilancias/'+r.id+'/tramites');
    $('vig-tramites').hidden=false;
    $('vig-tramites').open=true;
    $('vig-tramites-titulo').textContent='Trámites en la vista · '+r.nombre+' · '+(d.actualizado?fecha(d.actualizado):'sin revisar');
    tramitesRegla=r;
    tramitesLista=d.tramites || [];
    tramitesPagina=1;
    pintarTablaTramites();
  }

  function pintar() {
    const c=estado.canales;
    const activas=estado.reglas.filter(r=>r.activa).length;
    const pausadas=estado.reglas.length-activas;
    const todosSnap=obtenerTodosTramitesSnapshot($('gen-desde')?.value || '');
    const sinRegistroSnap=todosSnap.filter(t=>!/registro/i.test(norm(t.estatus)));
    const enRegistroSnap=todosSnap.length-sinRegistroSnap.length;
    const enProcesoSnap=sinRegistroSnap.filter(t=>/proceso|activad|reproces/i.test(norm(t.estatus))).length;
    const rechazadosSnap=sinRegistroSnap.filter(t=>/rechaz|cancel/i.test(norm(t.estatus))).length;
    if($('vig-kpis')){
      $('vig-kpis').replaceChildren(
        el('div',{className:'vig-kpi vig-kpi-azul'},el('span',{className:'vig-kpi-label',textContent:'Post-emisión (sin Registro)'}),el('span',{className:'vig-kpi-val',textContent:String(sinRegistroSnap.length)}),el('span',{className:'vig-kpi-sub',textContent:enRegistroSnap?enRegistroSnap+' en registro ocultos':'GMM + Vida sin filtros de regla'})),
        el('div',{className:'vig-kpi vig-kpi-ambar'},el('span',{className:'vig-kpi-label',textContent:'En Proceso / Activada'}),el('span',{className:'vig-kpi-val',textContent:String(enProcesoSnap)}),el('span',{className:'vig-kpi-sub',textContent:'Requieren atención o seguimiento'})),
        el('div',{className:'vig-kpi vig-kpi-rojo'},el('span',{className:'vig-kpi-label',textContent:'Rechazadas / Canceladas'}),el('span',{className:'vig-kpi-val',textContent:String(rechazadosSnap)}),el('span',{className:'vig-kpi-sub',textContent:'Detectadas en el portal GNP'})),
        el('div',{className:'vig-kpi vig-kpi-verde'},el('span',{className:'vig-kpi-label',textContent:'Reglas activas'}),el('span',{className:'vig-kpi-val',textContent:activas+' / '+estado.reglas.length}),el('span',{className:'vig-kpi-sub',textContent:pausadas?pausadas+' en pausa':'Alertas al equipo '+((c.correo?'✉️':'')+' '+(c.whatsapp?'📱':'')).trim()}))
      );
    }
    $('vig-canales').textContent=(estado.configurado?'':'Faltan las credenciales de GNP en Railway. ')+
      'Canales: Correo '+(c.correo?'listo':'sin configurar')+' · WhatsApp '+(c.whatsapp?'listo':'sin configurar')+' · Horario: '+estado.zona+
      (estado.ocupado?' · Revisando reglas ahora: '+(estado.progreso.at(-1) || 'iniciando'):'');
    if($('vig-regla-gmm'))$('vig-regla-gmm').textContent=buscarReglaEquipo('gmm')?'✏️ Regla equipo GMM':'⚡ Regla equipo GMM';
    if($('vig-regla-vida'))$('vig-regla-vida').textContent=buscarReglaEquipo('vida')?'✏️ Regla equipo Vida':'⚡ Regla equipo Vida';
    $('vig-lista').replaceChildren(...(estado.reglas.length?estado.reglas.map(tarjeta):[el('p',{className:'hint',textContent:'No es obligatorio crear reglas para ver tus trámites arriba. Si quieres alertas automáticas al equipo, usa «⚡ Regla equipo GMM/Vida» o «+ Nueva regla».'})]));
    pintarBandejaGeneral();
    pintarAvisos();
  }

  let avisosPagina=1;
  const AVISOS_POR_PAGINA=5;
  function pintarAvisos() {
    const sel=$('vig-avisos-filtro');
    const filtroVal=sel?sel.value:'';
    if(sel){
      const nombres=[...new Set((estado.avisos || []).map(a=>a.nombre).filter(Boolean))];
      sel.replaceChildren(el('option',{value:'',textContent:'Todas las reglas'}),...nombres.map(n=>el('option',{value:n,textContent:n,selected:n===filtroVal})));
    }
    const filtrados=(estado.avisos || []).filter(a=>!filtroVal || a.nombre===filtroVal);
    const total=filtrados.length;
    const totalPaginas=Math.max(1,Math.ceil(total/AVISOS_POR_PAGINA));
    avisosPagina=Math.min(Math.max(1,avisosPagina),totalPaginas);
    const inicio=(avisosPagina-1)*AVISOS_POR_PAGINA;
    const pagina=filtrados.slice(inicio,inicio+AVISOS_POR_PAGINA);

    $('vig-avisos').replaceChildren(...(pagina.length?pagina.map(a=>{
      const topLineas=(a.lineas || []).slice(0,5);
      const extra=(a.lineas || []).length-topLineas.length;
      const chipsEnvio=[];
      if(a.envio?.correo){
        chipsEnvio.push(el('span',{
          className:'vig-chip-destino '+(a.envio.correo.ok?'vig-chip-mail':'vig-chip-err'),
          textContent:a.envio.correo.ok?'✉️ Correo enviado':'✉️ '+a.envio.correo.error
        }));
      }
      for(const w of (a.envio?.whatsapp || [])){
        const m=equipoContactos.find(u=>u.whatsapp && u.whatsapp.replace(/[^\d]/g,'')===String(w.numero).replace(/[^\d]/g,''));
        const nom=m?m.nombre:w.numero;
        chipsEnvio.push(el('span',{
          className:'vig-chip-destino '+(w.ok?'vig-chip-wa':'vig-chip-err'),
          textContent:w.ok?('📱 WhatsApp '+nom+' enviado'):('📱 '+nom+': '+w.error)
        }));
      }
      if(a.envio?.push){
        const p=a.envio.push;
        chipsEnvio.push(el('span',{
          className:'vig-chip-destino '+(p.ok?'vig-chip-mail':'vig-chip-err'),
          textContent:p.ok?('🔔 Push app enviado'+(p.enviados!==undefined?' ('+p.enviados+')':'')):('🔔 Push app: '+(p.error || 'error'))
        }));
      }
      return el('li',{className:'vig-aviso-card'},
        el('div',{className:'vig-aviso-head'},
          el('div',{className:'vig-aviso-titulo'},
            a.nombre?el('span',{className:'vig-badge vig-badge-proceso',textContent:a.nombre}):null,
            el('strong',{textContent:a.asunto})
          ),
          el('span',{className:'vig-aviso-fecha',textContent:fecha(a.fecha)})
        ),
        topLineas.length?el('ul',{className:'vig-aviso-lineas'},...topLineas.map(l=>el('li',{textContent:l})),...(extra>0?[el('li',{className:'hint',textContent:'… y '+extra+' cambios más.'})]:[])):null,
        chipsEnvio.length?el('div',{className:'vig-destinos',style:'margin-top:8px'},...chipsEnvio):null
      );
    }):[el('li',{className:'hint',textContent:'Sin avisos recientes todavía.'})]));

    const pag=$('vig-avisos-paginacion');
    if(!pag)return;
    if(!total || totalPaginas<=1){pag.replaceChildren();return;}
    const btns=el('div',{className:'vig-pag-botones'},
      el('button',{type:'button',className:'secondary',textContent:'← Anterior',disabled:avisosPagina<=1,onclick:()=>{avisosPagina=Math.max(1,avisosPagina-1);pintarAvisos();}}),
      el('span',{className:'hint',textContent:'Página '+avisosPagina+' de '+totalPaginas+' ('+total+' avisos)'}),
      el('button',{type:'button',className:'secondary',textContent:'Siguiente →',disabled:avisosPagina>=totalPaginas,onclick:()=>{avisosPagina=Math.min(totalPaginas,avisosPagina+1);pintarAvisos();}})
    );
    pag.replaceChildren(el('span',{}),btns);
  }
  $('vig-avisos-filtro')?.addEventListener('change',()=>{avisosPagina=1;pintarAvisos();});
  $('vig-avisos-limpiar')?.addEventListener('click',()=>{
    if(confirm('¿Limpiar el historial de avisos recientes?'))accion(()=>pedir('/api/tramites/vigilancias/avisos',{method:'DELETE'}),'Historial de avisos limpiado.');
  });

  async function cargar() {
    if(location.hash!=='#tramites')return;
    clearTimeout(temporizador);
    try {
      const [vig,snap]=await Promise.all([
        pedir('/api/tramites/vigilancias'),
        pedir('/api/tramites/snapshot').catch(()=>null)
      ]);
      estado=vig;
      if(snap)snapshotEstado=snap;
      if($('vig-mensaje').textContent.includes('Sin conexión'))$('vig-mensaje').textContent='';
      pintar();
      const ocupado=(estado.ocupado || snapshotEstado?.enCurso);
      temporizador=setTimeout(cargar,ocupado?3500:30000);
    } catch(error) {
      $('vig-mensaje').textContent=error.message;
      temporizador=setTimeout(cargar,10000);
    }
  }

  async function accion(fn,texto='') {
    $('vig-mensaje').textContent=texto;
    try {await fn();$('vig-mensaje').textContent=texto;}
    catch(error){$('vig-mensaje').textContent=error.message;}
    await cargar();
  }

  $('gen-sync')?.addEventListener('click',()=>{
    void accion(async()=>{
      await pedir('/api/tramites/sincronizar',{
        method:'POST',
        body:JSON.stringify({
          secciones:['gmm','vida'],
          fechaDesde:$('gen-desde')?.value || fechaHaceDias(15),
          observaciones:true
        })
      });
    },'Consultando Trámites Asistidos (GMM + Vida) en GNP…');
  });
  $('gen-ramo')?.addEventListener('change',()=>{genPagina=1;pintarBandejaGeneral();});
  $('gen-estatus')?.addEventListener('change',()=>{genPagina=1;pintarBandejaGeneral();});
  $('gen-toggle-registro')?.addEventListener('click',()=>{
    const sel=$('gen-estatus');
    if(!sel)return;
    sel.value=sel.value==='registro'?'abiertos':'registro';
    genPagina=1;
    pintarBandejaGeneral();
  });
  $('gen-desde')?.addEventListener('change',()=>{genPagina=1;pintarBandejaGeneral();});
  $('gen-buscar')?.addEventListener('input',()=>{genPagina=1;pintarBandejaGeneral();});

  const buscarReglaEquipo=(sec)=>
    (estado?.reglas || []).find(r=>r.seccion===sec && !(r.ots && r.ots.length) && /equipo|asistidos/i.test(r.nombre || ''))
    || (estado?.reglas || []).find(r=>r.seccion===sec && !(r.ots && r.ots.length));

  const abrirReglaAsistidos=(sec)=>{
    const existente=buscarReglaEquipo(sec);
    if(existente){
      abrirFormulario(existente);
      return;
    }
    abrirFormulario({
      nombre:sec==='vida'?'Alerta equipo · Vida Asistidos (cambios)':'Alerta equipo · GMM Asistidos (cambios)',
      seccion:sec,
      fechaDesde:$('gen-desde')?.value || fechaHaceDias(15),
      estatus:estado.secciones[sec]?.abiertos || estado.secciones[sec]?.estatus || [],
      cadaMinutos:120,
      horario:{dias:[1,2,3,4,5],desde:'08:00',hasta:'20:00'},
      avisar:{nuevos:true,estatus:true,observaciones:true,compromiso:true,salidas:true},
      leerObservaciones:true,
      autoPausarTerminados:false,
      correos:[],
      whatsapp:[],
      activa:true
    });
  };
  $('vig-regla-gmm')?.addEventListener('click',()=>estado && abrirReglaAsistidos('gmm'));
  $('vig-regla-vida')?.addEventListener('click',()=>estado && abrirReglaAsistidos('vida'));

  $('vig-equipo-todos')?.addEventListener('click',()=>{
    for(const cb of $('vig-equipo-lista')?.querySelectorAll('input[type=checkbox]') || []){
      if(!cb.checked){cb.checked=true;cb.dispatchEvent(new Event('change'));}
    }
  });
  $('vig-equipo-limpiar')?.addEventListener('click',()=>{
    for(const cb of $('vig-equipo-lista')?.querySelectorAll('input[type=checkbox]') || []){
      if(cb.checked){cb.checked=false;cb.dispatchEvent(new Event('change'));}
    }
  });

  $('vig-nueva').addEventListener('click',()=>estado && abrirFormulario(null));
  $('vig-cancelar').addEventListener('click',()=>{form.hidden=true;});
  $('vig-seccion').addEventListener('change',()=>pintarEstatus(form.seccion.value));
  $('vig-abiertos').addEventListener('click',()=>pintarEstatus(form.seccion.value));
  $('vig-todos-estatus')?.addEventListener('click',()=>pintarEstatus(form.seccion.value,estado.secciones[form.seccion.value].estatus));
  $('vig-solo-activada')?.addEventListener('click',()=>{
    const lista=estado.secciones[form.seccion.value].estatus.filter(e=>/activad|proceso/i.test(e));
    pintarEstatus(form.seccion.value,lista);
  });
  form.addEventListener('submit',event=>{
    event.preventDefault();
    const datos=leerFormulario();
    void accion(async()=>{
      await pedir('/api/tramites/vigilancias'+(editando?'/'+editando:''),{method:editando?'PUT':'POST',body:JSON.stringify(datos)});
      form.hidden=true;
    },editando?'Regla actualizada.':'Regla creada. Hará su primera revisión dentro del horario.');
  });
  window.addEventListener('hashchange',cargar);
  document.addEventListener('quillum:usuarios-actualizados',cargarEquipo);
  void cargarEquipo();
  void cargar();
})();
