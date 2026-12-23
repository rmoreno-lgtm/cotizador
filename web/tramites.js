// Trámites GNP Asistidos (Post-emisión) · Cotizador QUILLUM.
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
  const fechaHaceDias=(d=25)=>{
    const dt=new Date(Date.now()-Math.max(0,Number(d)||0)*86400000);
    return dt.getFullYear()+'-'+String(dt.getMonth()+1).padStart(2,'0')+'-'+String(dt.getDate()).padStart(2,'0');
  };
  const genDesdeEl=$('gen-desde');
  if(genDesdeEl && !genDesdeEl.value)genDesdeEl.value=fechaHaceDias(25);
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
        // Cotizador #tramites muestra únicamente trámites asistidos/post-emisión (no Nuevo Negocio ni Emisión Automática)
        const tp=norm(t.tipo);
        if(t.esEmisionAutomatica || /(nuevo[\s_]+negocio|^emision$|emision nueva)/.test(tp))continue;
        if(norm(t.estatus).includes('registro'))continue;
        if(desde && t.fechaRegistro && t.fechaRegistro<desde)continue;
        const k=secKey+':'+(t.ot || '');
        if(!t.ot || vistos.has(k))continue;
        vistos.add(k);
        lista.push({...t,_seccion:secKey});
      }
    }
    return lista;
  }

  function abrirModalObservaciones(t){
    const modal=$('gen-obs-modal');
    if(!modal)return;
    $('gen-obs-sub').textContent=(t._seccion==='vida'?'Vida · Asistidos':'GMM · Asistidos')+' · OT '+(t.ot || '—');
    $('gen-obs-title').textContent='Bitácora — '+(t.contratante || 'Trámite GNP');
    const obs=[...(t.observaciones || [])]
      .filter(o=>o && String(o.texto || '').trim())
      .sort((a,b)=>{
        const fa=String(a.fecha || '');
        const fb=String(b.fecha || '');
        if(fa!==fb)return fa<fb?1:-1;
        return 0;
      });
    const body=$('gen-obs-body');
    if(!obs.length){
      body.replaceChildren(el('div',{style:'padding:20px;text-align:center;color:#64748b;font-size:0.84rem',textContent:'No hay notas registradas todavía para este trámite.'}));
    } else {
      const tbl=el('table',{style:'width:100%;table-layout:fixed;border-collapse:collapse;font-size:0.8rem;background:#fff;border-radius:8px;overflow:hidden;border:1px solid #e2e8f0'});
      tbl.append(el('thead',{},el('tr',{style:'background:#f1f5f9;text-align:left;color:#006ea8'},
        el('th',{style:'padding:8px 10px;width:118px',textContent:'Fecha'}),
        el('th',{style:'padding:8px 10px;width:140px',textContent:'Autor / Estatus'}),
        el('th',{style:'padding:8px 10px',textContent:'Nota / Observación'})
      )));
      tbl.append(el('tbody',{},...obs.map(o=>el('tr',{style:'border-top:1px solid #e2e8f0;vertical-align:top'},
        el('td',{style:'padding:8px 10px;color:#64748b;font-family:monospace;font-size:0.73rem;word-break:break-word',textContent:o.fecha || '—'}),
        el('td',{style:'padding:8px 10px;word-break:break-word'},
          el('div',{style:'font-weight:700;color:#006ea8;font-size:0.76rem;line-height:1.3',textContent:o.autor || 'GNP'}),
          o.estatus?el('div',{style:'font-size:0.7rem;color:#92400e;margin-top:2px',textContent:o.estatus}):null
        ),
        el('td',{style:'padding:8px 10px;color:#1e293b;white-space:pre-wrap;word-break:break-word;line-height:1.4',textContent:o.texto})
      ))));
      body.replaceChildren(tbl);
    }
    modal.hidden=false;
  }
  const obsModal=$('gen-obs-modal');
  if(obsModal){
    const cerrarModal=()=>{obsModal.hidden=true;};
    $('gen-obs-close')?.addEventListener('click',cerrarModal);
    obsModal.addEventListener('click',e=>{if(e.target===obsModal)cerrarModal();});
    document.addEventListener('keydown',e=>{if(e.key==='Escape' && !obsModal.hidden)cerrarModal();});
  }

  function pintarBandejaGeneral(){
    const tbody=$('gen-filas');
    const pag=$('gen-paginacion');
    const estEl=$('gen-estado');
    if(!tbody)return;
    const autoEl=$('gen-auto-status');
    if(autoEl && snapshotEstado?.autoSync){
      const as=snapshotEstado.autoSync;
      const lastIso=snapshotEstado?.snapshot?.consultadoEn;
      const lastTxt=lastIso?fecha(lastIso):'Sin lectura aún';
      let nextTxt='Detenida (sin En Proceso)';
      if(as.shouldSync){
        const sched=snapshotEstado?.config?.schedule || {};
        const tz='America/Monterrey';
        const baseMs=lastIso?Date.parse(lastIso):Date.now();
        const rawNext=new Date(baseMs+(as.intervalMinutes||120)*60000);
        const cand=rawNext.getTime()>Date.now()?rawNext:new Date();
        const partsOf=dt=>{
          const p=Object.fromEntries(new Intl.DateTimeFormat('en-US',{timeZone:tz,weekday:'short',year:'numeric',month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit',hour12:false}).formatToParts(dt).map(x=>[x.type,x.value]));
          const wMap={Sun:0,Mon:1,Tue:2,Wed:3,Thu:4,Fri:5,Sat:6};
          return {dow:wMap[p.weekday]??1,ymd:`${p.year}-${p.month}-${p.day}`,hm:`${p.hour==='24'?'00':p.hour}:${p.minute}`};
        };
        const winFor=dow=>{
          if(dow>=1 && dow<=5)return {ok:true,desde:sched.lv_desde||'08:00',hasta:sched.lv_hasta||'20:00'};
          if(dow===6 && sched.sabado!==false)return {ok:true,desde:sched.sab_desde||'08:00',hasta:sched.sab_hasta||'14:00'};
          return {ok:false,desde:'',hasta:''};
        };
        const cp=partsOf(cand); const wc=winFor(cp.dow);
        if(wc.ok && cp.hm>=wc.desde && cp.hm<wc.hasta){
          nextTxt=rawNext.getTime()<=Date.now()?'En breve (ciclo activo)':cand.toLocaleTimeString('es-MX',{hour:'2-digit',minute:'2-digit',timeZone:tz});
        } else if(wc.ok && cp.hm<wc.desde && cp.ymd===partsOf(new Date()).ymd){
          nextTxt='Hoy '+wc.desde;
        } else {
          const diasNom=['Dom','Lun','Mar','Mié','Jue','Vie','Sáb'];
          for(let off=1;off<=7;off++){
            const dn=new Date(cand.getTime()+off*86400000);
            const pn=partsOf(dn); const wn=winFor(pn.dow);
            if(wn.ok){nextTxt=(off===1?'Mañana ':diasNom[pn.dow]+' ')+wn.desde;break;}
          }
        }
      }
      autoEl.textContent=`Última actualización: ${lastTxt} · Próxima revisión: ${nextTxt} (${as.modeLabel})`;
    }
    const hiddenSet=new Set((snapshotEstado?.config?.hiddenOts || []).map(x=>String(x).toUpperCase().trim()));
    const desde=$('gen-desde')?.value || '';
    const todos=obtenerTodosTramitesSnapshot(desde).filter(t=>!hiddenSet.has(String(t.ot || '').toUpperCase().trim()));
    const clientCounts={};
    for(const item of todos){
      const ck=norm(item.contratante);
      if(ck)clientCounts[ck]=(clientCounts[ck]||0)+1;
    }
    const ramo=$('gen-ramo')?.value || 'todos';
    const estFiltro=$('gen-estatus')?.value || 'todos';
    const q=norm($('gen-buscar')?.value || '');

    const pesoEstatus=t=>{
      const e=norm(t.estatus);
      if(e.includes('activad'))return 0;
      if(e.includes('proceso') || e.includes('investig') || e.includes('reproces'))return 1;
      if(e.includes('terminad') || e.includes('emitid'))return 3;
      if(e.includes('rechaz') || e.includes('cancel'))return 4;
      return 2;
    };

    const filtrados=todos.filter(t=>{
      if(ramo!=='todos' && t._seccion!==ramo)return false;
      const es=norm(t.estatus);
      if(estFiltro==='abiertos' && (es.includes('terminad') || es.includes('emitid') || es.includes('rechaz') || es.includes('cancel')))return false;
      if(estFiltro==='rechazados' && !(es.includes('rechaz') || es.includes('cancel')))return false;
      if(estFiltro==='terminados' && !(es.includes('terminad') || es.includes('emitid')))return false;
      if(q){
        const txt=norm([t.ot,t.contratante,t.poliza,t.tipo,t.estatus].join(' '));
        if(!txt.includes(q))return false;
      }
      return true;
    }).sort((a,b)=>{
      const pa=pesoEstatus(a), pb=pesoEstatus(b);
      if(pa!==pb)return pa-pb;
      return String(b.fechaRegistro || '').localeCompare(String(a.fechaRegistro || ''));
    });

    if(estEl){
      const msgCurso=snapshotEstado?.enCurso?' · 🔄 Actualizando desde GNP: '+(snapshotEstado.progreso?.at(-1) || 'iniciando...'):'';
      const secErrs=['gmm','vida']
        .map(k=>[k,snapshotEstado?.snapshot?.secciones?.[k]])
        .filter(([,s])=>s&&s.ok===false&&s.error)
        .map(([k,s])=>k.toUpperCase()+': '+s.error);
      const secAdvs=['gmm','vida']
        .map(k=>[k,snapshotEstado?.snapshot?.secciones?.[k]])
        .flatMap(([k,s])=>(Array.isArray(s?.advertencias)?s.advertencias:[]).slice(0,2).map(a=>k.toUpperCase()+': '+a));
      const errTexto=snapshotEstado?.error||(secErrs.length?secErrs.join(' | '):'');
      const errMsg=errTexto?' · ⚠️ '+errTexto:(secAdvs.length?' · ⚠️ '+secAdvs.join(' | '):'');
      estEl.textContent='Mostrando '+filtrados.length+' de '+todos.length+' trámites'+(desde?' (desde '+desde+')':'')+msgCurso+errMsg;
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
      const esAct=estNorm.includes('activad');
      const esRech=estNorm.includes('rechaz') || estNorm.includes('cancel');
      const tieneNotas=esAct || esRech;
      tr.insertCell().append(el('span',{className:'vig-badge '+secBadgeCls(t._seccion),textContent:etiquetaSec(t._seccion)}));
      tr.insertCell().textContent=t.ot || '—';
      tr.insertCell().textContent=t.contratante || '—';
      tr.insertCell().textContent=t.tipoMovimiento || t.tipo || '—';
      tr.insertCell().textContent=String(t.poliza || '').trim().replace(/^0+(?=\d)/,'') || '—';
      const tdEst=tr.insertCell();
      const wrapEst=el('div',{style:'display:inline-flex;align-items:center;gap:6px'},
        el('span',{className:'vig-badge '+badgeEstatusColor(t.estatus),textContent:formatoEstatusMayus(t.estatus)})
      );
      if(tieneNotas){
        wrapEst.append(el('button',{
          type:'button',
          textContent:'?',
          title:esRech?'Ver motivo de rechazo y observaciones':'Ver notas de activación y observaciones',
          style:'width:20px;height:20px;border-radius:999px;padding:0;font-weight:800;font-size:0.72rem;line-height:1;cursor:pointer;display:inline-flex;align-items:center;justify-content:center;'+(esRech?'border:1px solid #dc2626;background:#fee2e2;color:#991b1b;':'border:1px solid #d97706;background:#fef3c7;color:#92400e;'),
          onclick:()=>abrirModalObservaciones(t)
        }));
      }
      tdEst.append(wrapEst);
      tr.insertCell().textContent=t.fechaRegistro || '—';
      tr.insertCell().textContent=t.fechaCompromiso || '—';
      const tdAcc=tr.insertCell();
      const btnSeg=el('button',{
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
      });
      const accWrap=el('div',{style:'display:inline-flex;gap:6px'},btnSeg);
      if((clientCounts[norm(t.contratante)]||0)>1){
        accWrap.append(el('button',{
          type:'button',
          className:'secondary',
          textContent:'Ocultar',
          title:'Ocultar OT repetida',
          onclick:()=>accion(()=>pedir('/api/tramites/ocultar',{method:'POST',body:JSON.stringify({ot:t.ot,ocultar:true})}),'OT ocultada.')
        }));
      }
      tdAcc.append(accWrap);
      return tr;
    }):[el('tr',{},el('td',{colSpan:9,textContent:todos.length?'No hay trámites que coincidan con los filtros.':'Presiona «🔄 Actualizar desde GNP» para cargar todos tus trámites.'}))]));

    if(!pag)return;
    if(!total || totalPaginas<=1){pag.replaceChildren();return;}
    const btns=el('div',{className:'vig-pag-botones'},
      el('button',{type:'button',className:'secondary',textContent:'← Anterior',disabled:genPagina<=1,onclick:()=>{genPagina=Math.max(1,genPagina-1);pintarBandejaGeneral();}}),
      el('span',{className:'hint',textContent:'Página '+genPagina+' de '+totalPaginas+' ('+total+' trámites)'}),
      el('button',{type:'button',className:'secondary',textContent:'Siguiente →',disabled:genPagina>=totalPaginas,onclick:()=>{genPagina=Math.min(totalPaginas,genPagina+1);pintarBandejaGeneral();}})
    );
    pag.replaceChildren(el('span',{}),btns);
  }

  function pintarSelectResponsables(){
    const sched=snapshotEstado?.config?.schedule;
    if(sched && $('gen-sched-freq')){
      if($('gen-sched-modo'))$('gen-sched-modo').value=sched.modo || 'auto';
      $('gen-sched-freq').value=String(sched.freq_min || 120);
      $('gen-sched-ramos').value=sched.ramos || 'ambos';
      $('gen-sched-lv-desde').value=sched.lv_desde || '08:00';
      $('gen-sched-lv-hasta').value=sched.lv_hasta || '20:00';
      $('gen-sched-sabado').checked=sched.sabado!==false;
      $('gen-sched-sab-desde').value=sched.sab_desde || '08:00';
      $('gen-sched-sab-hasta').value=sched.sab_hasta || '14:00';
    }
  }

  async function cargarEquipo(){
    try{
      let lista=[];
      const r=await fetch('/api/tramites/destinatarios');
      if(r.ok){
        const d=await r.json();
        if(Array.isArray(d.usuarios))lista=d.usuarios;
      }
      if(!lista.length){
        const r2=await fetch('/api/equipo-contactos');
        if(r2.ok){
          const d2=await r2.json();
          if(Array.isArray(d2.contactos))lista=d2.contactos;
        }
      }
      equipoContactos=lista;
      pintarSelectResponsables();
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
      .filter(([k])=>k==='ambas' || k==='gmm' || k==='vida')
      .map(([k,v])=>el('option',{value:k,textContent:v.nombre})));
    if(regla){
      form.nombre.value=regla.nombre;
      form.seccion.value=regla.seccion==='gmm_dinamica'?'gmm':(regla.seccion || 'ambas');
      form.fechaDesde.value=regla.fechaDesde || '';
      if(form.cadaMinutos){
        form.cadaMinutos.value=String(regla.cadaMinutos);
      }
      if(form.desde)form.desde.value=regla.horario?.desde || '08:00';
      if(form.hasta)form.hasta.value=regla.horario?.hasta || '20:00';
      for(const c of form.querySelectorAll('[name=dias]'))c.checked=regla.horario.dias.includes(Number(c.value));
      for(const c of form.querySelectorAll('[name=avisar]'))c.checked=regla.avisar[c.value];
      if(form.leerObservaciones)form.leerObservaciones.checked=regla.leerObservaciones;
      if(form.autoPausarTerminados)form.autoPausarTerminados.checked=Boolean(regla.autoPausarTerminados);
      form.correos.value=(regla.correos || []).join(', ');
      form.whatsapp.value=(regla.whatsapp || []).join(', ');
      form.claveAgente.value=regla.claveAgente || '';
      form.ots.value=(regla.ots || []).join(', ');
      form.activa.checked=regla.activa;
    } else {
      form.seccion.value='ambas';
      form.fechaDesde.value='';
      if(form.autoPausarTerminados)form.autoPausarTerminados.checked=false;
    }
    pintarEstatus(form.seccion.value,regla?.estatus);
    pintarEquipoFormulario();
    form.hidden=false;
    form.nombre.focus();
  }

  function leerFormulario() {
    const marcados=name=>[...form.querySelectorAll('[name='+name+']:checked')].map(c=>c.value);
    const avisarCbs=[...form.querySelectorAll('[name=avisar]')];
    const avisar=avisarCbs.length
      ? Object.fromEntries(avisarCbs.map(c=>[c.value,c.checked]))
      : {nuevos:true,estatus:true,observaciones:true,compromiso:true,salidas:true};
    const diasMarcados=marcados('dias').map(Number);
    return {
      nombre:form.nombre.value,seccion:form.seccion.value,fechaDesde:form.fechaDesde.value,
      estatus:marcados('estatus'),cadaMinutos:Number(form.cadaMinutos?.value || 120),
      horario:{dias:diasMarcados.length?diasMarcados:[1,2,3,4,5,6],desde:form.desde?.value||'08:00',hasta:form.hasta?.value||'20:00'},
      avisar,leerObservaciones:form.leerObservaciones?form.leerObservaciones.checked:true,
      autoPausarTerminados:Boolean(form.autoPausarTerminados?.checked),
      responsable:true,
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
    const esAmbas=r.seccion==='ambas';
    const esGmm=r.seccion==='gmm' || r.seccion==='gmm_dinamica';
    const badgeTxt=esAmbas?'GMM + Vida':(esGmm?'GMM':'Vida');
    const acciones=el('div',{style:'display:flex;gap:6px;flex-wrap:wrap;align-items:center'},
      el('button',{type:'button',className:'secondary',textContent:r.activa?'Activa':'Pausada',onclick:()=>accion(()=>pedir('/api/tramites/vigilancias/'+r.id,{method:'PUT',body:JSON.stringify({...r,activa:!r.activa})}))}),
      el('button',{type:'button',className:'secondary',textContent:'Probar',onclick:()=>accion(async()=>{
        const res=await pedir('/api/tramites/vigilancias/'+r.id+'/probar',{method:'POST'});
        const c=res?.correos?.length||0, w=res?.whatsapp?.length||0;
        if(!c && !w)throw new Error('Selecciona usuarios o un Responsable de Área para probar.');
      },'Prueba de aviso enviada.')}),
      el('button',{type:'button',className:'secondary',textContent:'✏️ Editar',onclick:()=>abrirFormulario(r)}),
      el('button',{type:'button',className:'secondary vig-btn-peligro',textContent:'🗑',title:'Eliminar regla',onclick:()=>{if(confirm('¿Eliminar la regla «'+r.nombre+'»?'))accion(()=>pedir('/api/tramites/vigilancias/'+r.id,{method:'DELETE'}));}})
    );
    return el('div',{style:'display:flex;justify-content:space-between;align-items:center;gap:10px;flex-wrap:wrap;padding:10px 12px;border-radius:8px;border:1px solid #e2e8f0;background:'+(r.activa?'#fff':'#f8fafc')+';margin-bottom:8px'},
      el('div',{},
        el('span',{className:'vig-badge '+(esGmm?'vig-badge-gmm':'vig-badge-vida'),style:'margin-right:8px',textContent:badgeTxt}),
        el('strong',{textContent:r.nombre}),
        el('span',{className:'hint',style:'margin-left:8px',textContent:'('+(r.estatus || []).join(', ')+')'})
      ),
      acciones
    );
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
    const todosSnap=obtenerTodosTramitesSnapshot($('gen-desde')?.value || '');
    const gmmCount=todosSnap.filter(t=>t._seccion==='gmm').length;
    const vidaCount=todosSnap.filter(t=>t._seccion==='vida').length;
    const actCount=todosSnap.filter(t=>norm(t.estatus).includes('activad')).length;
    const procCount=todosSnap.filter(t=>norm(t.estatus).includes('proceso')).length;
    if($('vig-kpis')){
      $('vig-kpis').replaceChildren(
        el('div',{className:'vig-kpi vig-kpi-azul'},el('span',{className:'vig-kpi-label',textContent:'GMM · Asistidos'}),el('span',{className:'vig-kpi-val',textContent:String(gmmCount)}),el('span',{className:'vig-kpi-sub',textContent:'Cambios, endosos y movimientos'})),
        el('div',{className:'vig-kpi vig-kpi-verde'},el('span',{className:'vig-kpi-label',textContent:'Vida · Asistidos'}),el('span',{className:'vig-kpi-val',textContent:String(vidaCount)}),el('span',{className:'vig-kpi-sub',textContent:'Movimientos post-emisión'})),
        el('div',{className:'vig-kpi vig-kpi-ambar'},el('span',{className:'vig-kpi-label',textContent:'ACTIVADA (En espera info)'}),el('span',{className:'vig-kpi-val',textContent:String(actCount)}),el('span',{className:'vig-kpi-sub',textContent:'En Proceso: '+procCount}))
      );
    }
    if($('vig-canales'))$('vig-canales').textContent='';
    $('vig-lista').replaceChildren(...(estado.reglas.length?estado.reglas.map(tarjeta):[el('p',{className:'hint',textContent:'Sin reglas configuradas. Haz clic en «+ Nueva regla» para crear una.'})]));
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
      pintarSelectResponsables();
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

  $('gen-sched-btn')?.addEventListener('click',()=>{
    const p=$('gen-sched-panel');
    if(p){p.hidden=!p.hidden;pintarSelectResponsables();}
  });
  $('gen-sched-cancel')?.addEventListener('click',()=>{
    const p=$('gen-sched-panel');
    if(p)p.hidden=true;
  });
  $('gen-sched-panel')?.addEventListener('submit',e=>{
    e.preventDefault();
    void accion(async()=>{
      await pedir('/api/tramites/schedule',{method:'POST',body:JSON.stringify({
        modo:$('gen-sched-modo')?.value||'auto',
        freq_min:Number($('gen-sched-freq')?.value||120),
        ramos:$('gen-sched-ramos')?.value||'ambos',
        lv_desde:$('gen-sched-lv-desde')?.value||'08:00',
        lv_hasta:$('gen-sched-lv-hasta')?.value||'20:00',
        sabado:Boolean($('gen-sched-sabado')?.checked),
        sab_desde:$('gen-sched-sab-desde')?.value||'08:00',
        sab_hasta:$('gen-sched-sab-hasta')?.value||'14:00'
      })});
      $('gen-sched-panel').hidden=true;
    },'Horario de vigilancia guardado.');
  });

  $('gen-sync')?.addEventListener('click',()=>{
    void accion(async()=>{
      await pedir('/api/tramites/sincronizar',{
        method:'POST',
        body:JSON.stringify({
          secciones:['gmm','vida'],
          fechaDesde:$('gen-desde')?.value || fechaHaceDias(25),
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

  $('vig-nueva')?.addEventListener('click',()=>estado && abrirFormulario(null));
  $('vig-cancelar')?.addEventListener('click',()=>{form.hidden=true;});
  $('vig-seccion')?.addEventListener('change',()=>pintarEstatus(form.seccion.value));
  $('vig-abiertos')?.addEventListener('click',()=>pintarEstatus(form.seccion.value));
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
