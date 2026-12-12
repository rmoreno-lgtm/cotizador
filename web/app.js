const $=id=>document.getElementById(id);
function aviso(texto){$('aviso').className='notice';$('aviso').textContent=texto;}
async function api(url,options={}) {
  const controller=new AbortController(),timer=setTimeout(()=>controller.abort(),30000);
  try{
    let r;try{r=await fetch(url,{...options,signal:controller.signal});}catch(e){throw new Error(options.method==='POST'?'No se confirmó la respuesta del servidor. Revisa «Mis solicitudes» antes de reintentar.':'No se pudo conectar con el servidor. Comprueba tu conexión e intenta de nuevo.');}
    if(r.status===401){location.assign('/login');throw new Error('Inicia sesión.');}
    let data;try{data=await r.json();}catch{throw new Error('El servidor no devolvió una respuesta válida. Revisa «Mis solicitudes» antes de reintentar.');}
    if(!r.ok)throw new Error(data.error||'No se pudo completar la solicitud.');return data;
  }finally{clearTimeout(timer);}
}
function opciones(id,values,preferida) {
  $(id).replaceChildren(...values.map(v=>new Option(id==='deducible'?'$'+Number(v).toLocaleString('es-MX'):v,v)));
  if(values.includes(preferida))$(id).value=preferida;
}
function familiares() {
  const n=Number($('cantidad').value), previo=[...$('familiares').querySelectorAll('.familiar')].map(e=>({edad:e.querySelector('input').value,genero:e.querySelector('select').value}));
  $('familiares').replaceChildren();
  for(let i=0;i<n;i++) {
    const div=document.createElement('div');div.className='familiar';
    const titulo=document.createElement('h3');titulo.textContent='Familiar '+(i+1);div.append(titulo);
    const campos=document.createElement('div');campos.className='fields';
    const edad=document.createElement('input');edad.type='number';edad.min='0';edad.max='120';edad.step='1';edad.required=true;edad.value=previo[i]?.edad||'';
    const genero=document.createElement('select');genero.required=true;genero.append(new Option('Selecciona el género',''),new Option('Masculino'),new Option('Femenino'));genero.value=previo[i]?.genero||'';
    for(const [texto,control] of [['Edad',edad],['Género',genero]]){const l=document.createElement('label');l.textContent=texto;l.append(control);campos.append(l);}
    div.append(campos);$('familiares').append(div);
  }
  $('solidez').textContent=n>=3?'Solidez Familiar: se solicitará automáticamente para '+(n+1)+' asegurados. El descuento se comprobará en GNP.':'Solidez Familiar: no aplica con menos de cuatro asegurados.';
}
let configComparativo;
function opcionesComparativo() {
  if(!configComparativo)return;
  const prev=[...$('opciones-comparativo').children].map(e=>[...e.querySelectorAll('select')].map(s=>s.value));
  $('opciones-comparativo').replaceChildren();
  for(let i=0;i<Number($('cantidad-opciones').value);i++) {
    const div=document.createElement('div');div.className='fields';
    const h=document.createElement('h3');h.textContent='Opción '+(i+1);div.append(h);
    for(const [titulo,valores,valor] of [['Deducible',configComparativo.deducibles,prev[i]?.[0]||['32000','56000','87000'][i]],['Tabulador',configComparativo.tabuladores,prev[i]?.[1]||$('tabulador').value]]) {
      const l=document.createElement('label');l.textContent=titulo;const sel=document.createElement('select');
      valores.forEach(v=>sel.add(new Option(titulo==='Deducible'?'$'+Number(v).toLocaleString('es-MX'):v,v)));sel.value=valor;l.append(sel);div.append(l);
    }
    $('opciones-comparativo').append(div);
  }
}
$('modalidad').onchange=()=>{
  const modo=$('modalidad').value,comparar=modo!=='individual',alta=modo==='comparativo-alta';
  $('comparativo').hidden=modo!=='comparativo';$('gmm-alta-comparacion').hidden=!alta;
  $('deducible').disabled=modo==='comparativo';$('tabulador').disabled=modo==='comparativo';
  document.querySelector('[name=alta]').disabled=alta;
  if(comparar){$('metodo').value='gnp';$('metodo').onchange();if(!alta)opcionesComparativo();}
  $('metodo').disabled=comparar;
};
$('cantidad-opciones').onchange=opcionesComparativo;
function datos() {
  const f=new FormData($('cotizacion'));
  return {nombre:f.get('nombre'),edad:f.get('edad'),genero:f.get('genero'),cp:f.get('cp'),
    modalidad:$('modalidad').value==='comparativo-alta'?'comparativo':$('modalidad').value,...($('modalidad').value==='comparativo-alta'?{compararAlta:true}:{}),...($('modalidad').value==='comparativo'?{opciones:[...$('opciones-comparativo').children].map(e=>{const s=e.querySelectorAll('select');return {deducible:s[0].value,tabulador:s[1].value};})}:{}),tabulador:$('tabulador').value,deducible:$('deducible').value,acceso:f.get('acceso'),alta:$('modalidad').value==='comparativo-alta'?false:f.get('alta')==='true',
    familiares:[...$('familiares').querySelectorAll('.familiar')].map(e=>({edad:e.querySelector('input').value,genero:e.querySelector('select').value}))};
}
let paginaHistorial=1, paginasHistorial=1, versionHistorial=0;
const moneda=centavos=>Number.isSafeInteger(centavos)?(centavos/100).toLocaleString('es-MX',{style:'currency',currency:'MXN'}):null;
const fechaHistorial=valor=>valor?new Date(valor).toLocaleString('es-MX',{timeZone:'America/Monterrey'}):'—';
function parrafo(texto,clase) { const p=document.createElement('p');p.textContent=texto;if(clase)p.className=clase;return p; }
function detalleSolicitud(j,abierto) {
  const s=j.solicitud||{},r=j.resultado||{};
  const detalle=document.createElement('details');detalle.className='detalle';detalle.dataset.id=j.id;detalle.open=abierto;
  const summary=document.createElement('summary');summary.textContent='Ver detalle';detalle.append(summary);
  detalle.append(parrafo('Origen: '+(j.tipo==='pdf'?'PDF de GNP cargado':'Cotización en GNP')));
  detalle.append(parrafo('Titular: '+s.edad+' años · '+s.genero+' · CP '+s.cp));
  (s.familiares||[]).forEach((f,i)=>detalle.append(parrafo('Familiar '+(i+1)+': '+f.edad+' años · '+f.genero)));
  for(const [i,o] of (s.opciones||[]).entries())detalle.append(parrafo('Opción '+(i+1)+': deducible '+moneda(Number(o.deducible)*100)+' · tabulador '+o.tabulador+(s.compararAlta?' · '+(o.alta?'Con':'Sin')+' Alta Tecnología':'')));
  detalle.append(parrafo('Condiciones solicitadas: tabulador '+s.tabulador+' · deducible '+moneda(Number(s.deducible)*100)+' · acceso '+s.acceso));
  detalle.append(parrafo('Alta Tecnología: '+(s.compararAlta?'comparada con y sin cobertura':s.alta?'solicitada':'no solicitada')+' · Solidez Familiar: '+(s.solidez?'solicitada':'no solicitada')));
  if(moneda(r.descuentoFamiliar)!==null)detalle.append(parrafo('Descuento familiar en GNP: '+moneda(r.descuentoFamiliar)+(r.descuentoIncluidoEnNeta?' (ya aplicado en la prima neta)':'')));
  detalle.append(parrafo('Creada: '+fechaHistorial(j.creadaEn)));
  if(j.terminadaEn)detalle.append(parrafo('Terminada: '+fechaHistorial(j.terminadaEn)));
  if(Array.isArray(r.niveles) && r.niveles.length) {
    const titulo=document.createElement('h4');titulo.textContent='Participación por nivel hospitalario';detalle.append(titulo);
    const tabla=document.createElement('table');tabla.className='tabla-historial';
    const cabecera=document.createElement('tr');
    for(const texto of ['Nivel','Deducible','Coaseguro','Tope']) {const th=document.createElement('th');th.textContent=texto;cabecera.append(th);}tabla.append(cabecera);
    for(const n of r.niveles){const fila=document.createElement('tr');for(const texto of [n.nivel,moneda(n.deducible),n.porcentaje+'%',moneda(n.tope)]){const td=document.createElement('td');td.textContent=texto;fila.append(td);}tabla.append(fila);}
    detalle.append(tabla);
  }
  return detalle;
}
async function refrescar() {
  const version=++versionHistorial;
  try {
    const limit=Number($('por-pagina')?.value)||10;
    const query=new URLSearchParams({page:String(paginaHistorial),limit:String(limit),q:$('buscar').value,estado:$('estado').value});
    const resultado=await api('/api/jobs?'+query);
    if(version!==versionHistorial)return;
    if(paginaHistorial>resultado.pages){paginaHistorial=resultado.pages;return refrescar();}
    paginasHistorial=resultado.pages;
    const abiertos=new Set([...$('trabajos').querySelectorAll('details[open]')].map(d=>d.dataset.id));
    if(!resultado.items.length){
      $('trabajos').replaceChildren(parrafo($('buscar').value||$('estado').value?'No hay solicitudes que coincidan con tu búsqueda.':'Tus próximas solicitudes aparecerán aquí.'));
      $('historial-total').textContent='0 solicitudes';
      $('pagina').textContent='Página 1 de 1';
      $('anterior').disabled=true;$('siguiente').disabled=true;
      return;
    }
    const wrap=document.createElement('div');wrap.className='gmm-tabla-wrap';
    const tabla=document.createElement('table');tabla.className='gmm-tabla';
    const thead=document.createElement('thead');
    const trh=document.createElement('tr');
    for(const t of ['Cliente','Estatus','Prima anual','PDF','Acciones']){
      const th=document.createElement('th');th.textContent=t;trh.append(th);
    }
    thead.append(trh);tabla.append(thead);
    const tbody=document.createElement('tbody');
    const abrirDetalleModal=(j)=>{
      const modal=$('gmm-detalle-modal'), cuerpo=$('gmm-det-cuerpo'), tit=$('gmm-det-titulo');
      if(!modal || !cuerpo)return;
      if(tit)tit.textContent=j.nombre+(j.resultado?.folio?' · Folio '+j.resultado.folio:'');
      cuerpo.replaceChildren();
      if(j.error)cuerpo.append(parrafo(j.error,'error'));
      for(const a of j.resultado?.advertencias||[])cuerpo.append(parrafo(a,'hint'));
      if(j.estado==='completada' && j.resultado?.formasPago && j.solicitud?.modalidad!=='comparativo'){
        const fp=j.resultado.formasPago;
        const fpBox=document.createElement('div');fpBox.className='fp-selector-box';
        const fila=document.createElement('div');fila.style.cssText='display:flex;gap:10px;flex-wrap:wrap;align-items:center';
        const fpSel=document.createElement('select');fpSel.style.cssText='width:auto;padding:6px 10px;font-size:13px;margin:0';
        for(const [k,txt] of [
          ['anual','Anual: '+moneda(fp.anual.porPago)],
          ['semestral','Semestral (+4%): 2 × '+moneda(fp.semestral.porPago)+' (Total '+moneda(fp.semestral.totalAnual)+')'],
          ['trimestral','Trimestral (+6.3%): 4 × '+moneda(fp.trimestral.porPago)+' (Total '+moneda(fp.trimestral.totalAnual)+')'],
          ['mensual','Mensual (+8%): 12 × '+moneda(fp.mensual.porPago)+' (Total '+moneda(fp.mensual.totalAnual)+')']
        ]){const o=document.createElement('option');o.value=k;o.textContent=txt;fpSel.append(o);}
        const msiSel=document.createElement('select');msiSel.style.cssText='width:auto;padding:6px 10px;font-size:13px;margin:0';
        for(const [k,txt] of [['3','Nota naranja: 3 MSI (default)'],['3-6','Nota naranja: 3 y 6 MSI'],['6','Nota naranja: 6 MSI'],['','Sin nota de MSI']]){
          const o=document.createElement('option');o.value=k;o.textContent=txt;msiSel.append(o);
        }
        msiSel.value='3';
        const chkWrap=document.createElement('label');chkWrap.style.cssText='display:flex;align-items:center;gap:6px;margin:8px 0 0;font-size:12px;font-weight:600;color:#475569;cursor:pointer';
        const chk=document.createElement('input');chk.type='checkbox';chk.checked=false;chk.style.cssText='width:14px;height:14px;margin:0';
        const hospRow=document.createElement('div');hospRow.style.cssText='display:flex;gap:10px;flex-wrap:wrap;align-items:center;margin-top:8px;padding-top:8px;border-top:1px dashed #cbd5e1';
        const estHospSel=document.createElement('select');estHospSel.style.cssText='width:auto;padding:5px 8px;font-size:12px;margin:0';
        const estadosLista=estadosCatalogo.length?estadosCatalogo:[{clave:'19',nombre:'Nuevo León'},{clave:'5',nombre:'Coahuila'},{clave:'9',nombre:'Ciudad de México'},{clave:'14',nombre:'Jalisco'}];
        for(const e of estadosLista)estHospSel.append(new Option('Hospitales: '+e.nombre,e.clave));
        const nivChks=['A','B','C','D'].map(nv=>{
          const lb=document.createElement('label');lb.style.cssText='display:inline-flex;align-items:center;gap:4px;margin:0;font-size:12px;font-weight:600;color:#0a3052;cursor:pointer';
          const cb=document.createElement('input');cb.type='checkbox';cb.checked=true;cb.value=nv;cb.style.cssText='width:13px;height:13px;margin:0';
          lb.append(cb,'Nivel '+nv);
          return {lb,cb};
        });
        hospRow.append(estHospSel,...nivChks.map(x=>x.lb));
        const btnDesc=document.createElement('a');btnDesc.className='btn-pdf';btnDesc.style.cssText='display:inline-block;margin-top:10px;padding:8px 14px;border-radius:7px;background:#0a3052;color:#fff;text-decoration:none;font-weight:700;font-size:13px';
        btnDesc.textContent='📥 Descargar Propuesta QUILLUM';
        const syncLink=()=>{
          const qs=new URLSearchParams({diseno:'unificado',estadoHosp:estHospSel.value});
          const activos=nivChks.filter(x=>x.cb.checked).map(x=>x.cb.value);
          qs.set('nivelesHosp',activos.length?activos.join(','):'none');
          if(chk.checked)qs.set('formasPago','1');
          if(msiSel.value)qs.set('msi',msiSel.value);
          btnDesc.href='/api/jobs/'+j.id+'/files/propuesta?'+qs.toString();
        };
        chk.onchange=syncLink;msiSel.onchange=syncLink;estHospSel.onchange=syncLink;nivChks.forEach(x=>x.cb.onchange=syncLink);syncLink();
        chkWrap.append(chk,'Incluir formas de pago en el PDF');
        fila.append(fpSel,msiSel);
        fpBox.append(fila,chkWrap,hospRow,btnDesc);
        cuerpo.append(fpBox);
      }
      cuerpo.append(detalleSolicitud(j,true));
      if(j.estado==='completada'){
        const sendBox=document.createElement('div');sendBox.className='fp-selector-box';
        sendBox.style.marginTop='12px';
        const sh=document.createElement('div');sh.style.cssText='font-weight:700;font-size:13px;color:#0a3052;margin-bottom:8px';
        sh.textContent='📤 Enviar propuesta al cliente (usa tu machote de ⚙️)';
        const rowIn=document.createElement('div');rowIn.style.cssText='display:grid;grid-template-columns:1fr 1fr;gap:8px';
        const inEmail=document.createElement('input');inEmail.type='email';inEmail.placeholder='correo@cliente.com';inEmail.style.cssText='margin:0;padding:7px 9px;font-size:12px';
        const inWa=document.createElement('input');inWa.type='tel';inWa.placeholder='WhatsApp 10 dígitos (ej. 8180202414)';inWa.style.cssText='margin:0;padding:7px 9px;font-size:12px';
        rowIn.append(inEmail,inWa);
        const btnSend=document.createElement('button');btnSend.type='button';btnSend.textContent='✉️ / 📱 Enviar ahora';
        btnSend.style.cssText='margin-top:8px;padding:8px 14px;font-size:12px';
        const sendStatus=document.createElement('span');sendStatus.className='hint';sendStatus.style.marginLeft='8px';
        btnSend.onclick=async()=>{
          if(!inEmail.value.trim() && !inWa.value.trim()){sendStatus.textContent='Escribe un correo o WhatsApp.';return;}
          btnSend.disabled=true;sendStatus.textContent='Enviando…';
          try{
            const fpChk=cuerpo.querySelector('input[type=checkbox]')?.checked||false;
            const msiVal=cuerpo.querySelectorAll('select')[1]?.value??'3';
            const estVal=cuerpo.querySelectorAll('select')[2]?.value||'19';
            const nivVals=[...cuerpo.querySelectorAll('input[type=checkbox]')].slice(1).filter(c=>c.checked).map(c=>c.value);
            const r=await api('/api/jobs/'+j.id+'/enviar',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({
              email:inEmail.value.trim(),whatsapp:inWa.value.trim(),formasPago:fpChk,msi:msiVal,estadoHosp:estVal,
              nivelesHosp:nivVals.length?nivVals.join(','):'none'
            })});
            sendStatus.textContent='✅ Enviado'+(r.emails?.length?' por correo':'')+(r.whatsapp?' por WhatsApp':'')+'.';
          }catch(e){sendStatus.textContent='⚠️ '+e.message;}
          finally{btnSend.disabled=false;}
        };
        sendBox.append(sh,rowIn,btnSend,sendStatus);
        cuerpo.append(sendBox);
        const gnpWrap=document.createElement('div');gnpWrap.style.cssText='margin-top:12px;display:flex;gap:8px;flex-wrap:wrap';
        const gnpLinks=j.solicitud?.modalidad==='comparativo'
          ? j.solicitud.opciones.map((_,i)=>['gnp-'+(i+1),'📄 PDF Original GNP (Opción '+(i+1)+')'])
          : [['gnp','📄 PDF Original GNP']];
        for(const [tipo,txt] of gnpLinks){
          const a=document.createElement('a');a.href='/api/jobs/'+j.id+'/files/'+tipo;a.textContent=txt;
          a.style.cssText='display:inline-block;padding:7px 12px;border-radius:6px;background:#fff7ed;color:#9a3412;border:1px solid #fed7aa;text-decoration:none;font-weight:700;font-size:12px';
          gnpWrap.append(a);
        }
        cuerpo.append(gnpWrap);
      }
      if(!modal.open)modal.showModal();
    };
    if($('gmm-det-cerrar'))$('gmm-det-cerrar').onclick=()=>$('gmm-detalle-modal')?.close();
    for(const j of resultado.items) {
      const tr=document.createElement('tr');
      const tdCliente=document.createElement('td');
      const nom=document.createElement('span');nom.className='gmm-cli-nombre';nom.textContent=j.nombre;
      tdCliente.append(nom);
      if(j.error){
        const errDiv=document.createElement('div');errDiv.className='gmm-cli-sub';errDiv.style.color='#9a3412';
        errDiv.textContent='⚠️ '+j.error.slice(0,70);
        tdCliente.append(errDiv);
      }

      const tdEstatus=document.createElement('td');tdEstatus.style.cssText='white-space:nowrap;width:1%';
      const estSpan=document.createElement('span');estSpan.className='estado estado-'+j.estado;
      estSpan.textContent=({pendiente:'En cola',procesando:'Procesando',completada:'Completada',error:'Revisar'})[j.estado];
      const sub=document.createElement('div');sub.className='gmm-cli-sub';
      sub.textContent=fechaHistorial(j.creadaEn);
      tdEstatus.append(estSpan,sub);

      const tdPrima=document.createElement('td');tdPrima.style.cssText='white-space:nowrap;width:1%';
      if(moneda(j.resultado?.totalAnual)!==null){
        const p=document.createElement('span');p.className='prima-historial';p.style.fontSize='14px';p.textContent=moneda(j.resultado.totalAnual);tdPrima.append(p);
      }else if(Array.isArray(j.resultado?.opciones) && j.resultado.opciones.length){
        const montos=j.resultado.opciones.map(o=>Number(o.totalAnual)).filter(Number.isFinite);
        if(montos.length){
          const minM=Math.min(...montos), maxM=Math.max(...montos);
          const p=document.createElement('span');p.className='prima-historial';p.style.fontSize='13px';p.textContent='Desde '+moneda(minM);
          const subP=document.createElement('div');subP.className='gmm-cli-sub';
          subP.textContent=montos.length+' opc.'+(maxM>minM?' · hasta '+moneda(maxM):'');
          tdPrima.append(p,subP);
        }else{tdPrima.textContent='—';}
      }else{
        tdPrima.textContent='—';
      }

      const tdPdf=document.createElement('td');tdPdf.style.cssText='text-align:center;white-space:nowrap;width:1%';
      if(j.estado==='completada'){
        const esComp=j.solicitud?.modalidad==='comparativo';
        const btnDesc=document.createElement('a');btnDesc.className='btn-pdf';
        btnDesc.style.cssText='display:inline-flex;align-items:center;justify-content:center;padding:5px 8px;border-radius:6px;background:#0a3052;color:#fff;text-decoration:none;font-size:13px;line-height:1';
        btnDesc.textContent='📥';
        btnDesc.title=esComp?'Descargar Comparativo QUILLUM':'Descargar Propuesta QUILLUM';
        btnDesc.setAttribute('aria-label',btnDesc.title);
        btnDesc.href='/api/jobs/'+j.id+'/files/propuesta'+(esComp?'':'?diseno=unificado&msi=3');
        tdPdf.append(btnDesc);
      }else{
        tdPdf.textContent='—';
      }

      const tdAcc=document.createElement('td');tdAcc.style.cssText='white-space:nowrap;width:1%';
      const acciones=document.createElement('div');acciones.className='acciones';
      const btnDet=document.createElement('button');btnDet.type='button';btnDet.className='btn-det';btnDet.textContent='🔍 Detalle';btnDet.onclick=()=>abrirDetalleModal(j);
      acciones.append(btnDet);
      if(j.estado==='error'){
        const b=document.createElement('button');b.textContent='↻';b.title='Reintentar';b.className='secondary';
        b.onclick=async()=>{if(!confirm('¿Reintentar esta solicitud?'))return;b.disabled=true;try{await api('/api/jobs/'+j.id+'/retry',{method:'POST'});await refrescar();}catch(e){aviso(e.message);b.disabled=false;}};acciones.append(b);
      }
      if(['completada','error'].includes(j.estado)) {
        const borrar=document.createElement('button');borrar.className='danger';borrar.textContent='🗑️';borrar.title='Eliminar';
        borrar.onclick=async()=>{
          if(!confirm('¿Eliminar la solicitud de '+j.nombre+' y sus documentos?'))return;
          borrar.disabled=true;
          try{await api('/api/jobs/'+j.id,{method:'DELETE',headers:{'Content-Type':'application/json'},body:JSON.stringify({confirmar:true})});aviso('Solicitud y documentos eliminados.');await refrescar();}
          catch(e){aviso(e.message);borrar.disabled=false;}
        };
        acciones.append(borrar);
      }
      tdAcc.append(acciones);
      tr.append(tdCliente,tdEstatus,tdPrima,tdPdf,tdAcc);
      tbody.append(tr);
    }
    tabla.append(tbody);wrap.append(tabla);
    $('trabajos').replaceChildren(wrap);
    $('historial-total').textContent=resultado.total+' solicitud'+(resultado.total===1?'':'es');
    $('pagina').textContent='Página '+paginaHistorial+' de '+paginasHistorial;
    $('anterior').disabled=paginaHistorial<=1;$('siguiente').disabled=paginaHistorial>=paginasHistorial;
  }catch(e){if(version===versionHistorial)aviso(e.message);}
}
let busquedaPendiente;
$('buscar').oninput=()=>{clearTimeout(busquedaPendiente);busquedaPendiente=setTimeout(()=>{paginaHistorial=1;refrescar();},250);};
$('estado').onchange=()=>{paginaHistorial=1;refrescar();};
if($('por-pagina'))$('por-pagina').onchange=()=>{paginaHistorial=1;refrescar();};
$('anterior').onclick=()=>{if(paginaHistorial>1){paginaHistorial--;refrescar();}};
$('siguiente').onclick=()=>{if(paginaHistorial<paginasHistorial){paginaHistorial++;refrescar();}};
$('cantidad').onchange=familiares;
$('metodo').onchange=()=>{$('pdf-label').hidden=$('metodo').value!=='pdf';$('pdf').required=$('metodo').value==='pdf';};
$('logo-form').onsubmit=async e=>{e.preventDefault();const f=new FormData();f.append('logo',$('logo').files[0]);try{await api('/api/logo',{method:'POST',body:f});aviso('Logo guardado. Ya puedes generar propuestas.');await cargarConfig();}catch(e){aviso(e.message);}};
let enviando=false,revision;
const estadoEnvio=texto=>{$('gmm-envio-estado').textContent=texto;$('gmm-modal-estado').textContent=texto;};
function cerrarRevision(){revision=undefined;$('gmm-revision').close();document.body.classList.remove('gmm-modal-abierto');}
function revisarSolicitud(){
  const s=datos();
  const comparacion=s.compararAlta?'\nComparativo de Alta Tecnología:\nOpción 1: sin Alta Tecnología\nOpción 2: con Alta Tecnología\nMismo deducible y tabulador en ambas.':s.opciones?'\nComparativo:\n'+s.opciones.map((o,i)=>`Opción ${i+1}: deducible $${Number(o.deducible).toLocaleString('es-MX')}, tabulador ${o.tabulador}`).join('\n'):'';
  $('gmm-resumen').textContent=`${s.nombre}${comparacion}\nTitular: ${s.edad} años, ${s.genero}, CP ${s.cp}\nFamiliares: ${s.familiares.map(f=>f.edad+' años, '+f.genero).join('; ')||'ninguno'}\n${s.opciones?'Acceso '+s.acceso:'Tabulador '+s.tabulador+', deducible $'+Number(s.deducible).toLocaleString('es-MX')+', acceso '+s.acceso}\nAlta Tecnología: ${s.compararAlta?'comparar con y sin cobertura':s.alta?'sí':'no'}\nSolidez Familiar: ${s.familiares.length>=3?'solicitar':'no aplicar'}`;
  const clave=revision&&JSON.stringify(revision.solicitud)===JSON.stringify(s)&&revision.metodo===$('metodo').value&&revision.pdf===$('pdf').files[0]?revision.clave:undefined;
  revision={solicitud:s,metodo:$('metodo').value,pdf:$('pdf').files[0],clave};
  $('gmm-confirmar').textContent=revision.metodo==='pdf'?'Confirmar y generar propuesta':'Confirmar y cotizar';
  if(!$('gmm-revision').open)$('gmm-revision').showModal();document.body.classList.add('gmm-modal-abierto');estadoEnvio('Revisa los datos y pulsa «'+$('gmm-confirmar').textContent+'».');
  $('gmm-revision-titulo').focus();$('gmm-revision').scrollIntoView({block:'nearest',behavior:'smooth'});
}
$('cotizacion').addEventListener('invalid',e=>{estadoEnvio('Revisa el campo «'+(e.target.closest('label')?.firstChild?.textContent.trim()||'dato requerido')+'»: '+e.target.validationMessage);},true);
$('cotizacion').onsubmit=e=>{e.preventDefault();if(enviando)return;try{revisarSolicitud();}catch(e){estadoEnvio('No se pudo preparar la solicitud: '+e.message);}};
function cancelarRevision(){if(enviando)return;cerrarRevision();estadoEnvio('Puedes corregir los datos y volver a revisar la solicitud.');$('enviar').focus();}
$('gmm-cancelar').onclick=cancelarRevision;$('gmm-cerrar-modal').onclick=cancelarRevision;
$('gmm-revision').addEventListener('cancel',e=>{e.preventDefault();cancelarRevision();});
$('gmm-confirmar').onclick=async()=>{
  if(enviando||!revision)return;
  if(!$('cotizacion').reportValidity())return;
  if(JSON.stringify(datos())!==JSON.stringify(revision.solicitud)||$('metodo').value!==revision.metodo||$('pdf').files[0]!==revision.pdf){revisarSolicitud();estadoEnvio('Los datos cambiaron. Revisa y confirma la solicitud actualizada.');return;}
  enviando=true;$('enviar').disabled=true;$('gmm-confirmar').disabled=true;$('gmm-cancelar').disabled=true;$('gmm-cerrar-modal').disabled=true;$('gmm-revision').setAttribute('aria-busy','true');
  estadoEnvio('Enviando solicitud… Espera la confirmación antes de volver a enviarla.');
  try{
    const s=revision.solicitud,options={method:'POST',headers:{'Idempotency-Key':revision.clave||(revision.clave=crypto.randomUUID())}};
    let endpoint='/api/jobs';
    if(revision.metodo==='pdf'){const f=new FormData();f.append('solicitud',JSON.stringify(s));f.append('pdf',revision.pdf);options.body=f;endpoint='/api/pdf';}
    else{options.headers['Content-Type']='application/json';options.body=JSON.stringify(s);}
    await api(endpoint,options);cerrarRevision();paginaHistorial=1;$('buscar').value='';$('estado').value='';
    const mensaje='Solicitud recibida. Sigue su avance en «Mis solicitudes»; ahí aparecerán los documentos o el motivo de cualquier error.';estadoEnvio(mensaje);aviso(mensaje);await refrescar();
  }catch(e){estadoEnvio('No se pudo enviar: '+e.message);aviso(e.message);}finally{enviando=false;$('enviar').disabled=false;$('gmm-confirmar').disabled=false;$('gmm-cancelar').disabled=false;$('gmm-cerrar-modal').disabled=false;$('gmm-revision').removeAttribute('aria-busy');}
};
$('gmm-recargar').onclick=()=>iniciarGmm();
async function cargarConfig(){
  const c=await api('/api/config');configComparativo=c;opciones('deducible',c.deducibles,'32000');opciones('tabulador',c.tabuladores,'D');opciones('acceso',c.accesos,'Amplio');
  $('config-text').textContent=(c.logo?'Logo cargado. ':'Falta cargar el logo. ')+(c.gnpConfigurado?'Credenciales de GNP configuradas; el acceso se comprobará al cotizar.':'Faltan las credenciales de GNP; puedes probar con un PDF existente.')+' '+c.nota;
  if(!c.logo){$('configuracion').hidden=false;$('configuracion').open=true;}
  try{
    const m=await api('/api/gmm/machotes');
    if($('machote-asunto'))$('machote-asunto').value=m.correoAsunto||'';
    if($('machote-correo'))$('machote-correo').value=m.correoCuerpo||'';
    if($('machote-wa'))$('machote-wa').value=m.whatsappMensaje||'';
  }catch{}
}
if($('machotes-form'))$('machotes-form').onsubmit=async e=>{
  e.preventDefault();
  if($('machotes-estado'))$('machotes-estado').textContent='Guardando…';
  try{
    await api('/api/gmm/machotes',{method:'PUT',headers:{'Content-Type':'application/json'},body:JSON.stringify({
      correoAsunto:$('machote-asunto').value,correoCuerpo:$('machote-correo').value,whatsappMensaje:$('machote-wa').value
    })});
    if($('machotes-estado'))$('machotes-estado').textContent='✅ Machotes guardados.';
  }catch(err){if($('machotes-estado'))$('machotes-estado').textContent='⚠️ '+err.message;}
};
if($('btn-gmm-config'))$('btn-gmm-config').onclick=()=>{const d=$('configuracion');if(!d)return;d.hidden=!d.hidden;d.open=!d.hidden;};
let historialIniciado=false;
let estadosCatalogo=[];
async function cargarHospitales(refreshMode=false){
  const grid=$('hosp-grid'), est=$('hosp-estado'), sel=$('hosp-estado-sel'), pdfLink=$('hosp-pdf-link');
  if(!grid || !est)return;
  const estadoClave=sel?.value||'19';
  if(pdfLink)pdfLink.href='/api/hospitales-gnp/pdf?estado='+encodeURIComponent(estadoClave);
  est.textContent=refreshMode==='all'?'Actualizando todos los estados guardados en GNP…':refreshMode?'Consultando red actualizada en GNP…':'Cargando hospitales…';
  try{
    const qs=new URLSearchParams({estado:estadoClave});
    if(refreshMode==='all')qs.set('refresh','all');
    else if(refreshMode)qs.set('refresh','1');
    const cat=await api('/api/hospitales-gnp?'+qs.toString());
    if(Array.isArray(cat.estados))estadosCatalogo=cat.estados;
    if(sel && Array.isArray(cat.estados)){
      const guardados=new Set(cat.guardados||[]);
      sel.replaceChildren(...cat.estados.map(e=>new Option((guardados.has(e.clave)?'✓ ':'')+e.nombre,e.clave)));
      sel.value=cat.claveEstado||estadoClave;
      if(pdfLink)pdfLink.href='/api/hospitales-gnp/pdf?estado='+encodeURIComponent(sel.value);
    }
    const nivs=cat.niveles||{};
    const total=(nivs.A?.length||0)+(nivs.B?.length||0)+(nivs.C?.length||0)+(nivs.D?.length||0);
    est.textContent=(cat.estado||'Nuevo León')+' · '+total+' hospitales · Guardado: '+(cat.actualizado||'—')+(cat.aviso?' ('+cat.aviso+')':'');
    const titulos={A:'Nivel A · Alta Especialidad',B:'Nivel B · Gama Media-Alta',C:'Nivel C · Gama Media / Accesible',D:'Nivel D · Corta estancia y consultorios'};
    grid.replaceChildren(...['A','B','C','D'].map(k=>{
      const card=document.createElement('div');card.className='hosp-card';
      const h4=document.createElement('h4');h4.textContent=titulos[k]+' ('+(nivs[k]?.length||0)+')';card.append(h4);
      const lista=nivs[k]||[];
      if(!lista.length){
        card.append(parrafo(k==='D'?'Sin hospitales Nivel D en '+(cat.estado||'este estado')+' (aplica en clínicas de corta estancia/consultorios en otras plazas).':'Sin registros en '+(cat.estado||'este estado')+'.','hint'));
      }else{
        const ul=document.createElement('ul');
        for(const h of lista){
          const li=document.createElement('li');
          li.textContent=h.nombre+(h.municipio?' ('+h.municipio+')':'');
          ul.append(li);
        }
        card.append(ul);
      }
      return card;
    }));
  }catch(e){
    est.textContent='No se pudo cargar el catálogo: '+e.message;
  }
}
if($('hosp-estado-sel'))$('hosp-estado-sel').onchange=()=>cargarHospitales(false);
if($('hosp-actualizar'))$('hosp-actualizar').onclick=()=>cargarHospitales(true);
if($('hosp-actualizar-todos'))$('hosp-actualizar-todos').onclick=()=>cargarHospitales('all');
async function iniciarGmm(){ $('enviar').disabled=true;$('gmm-recargar').hidden=true;try{await cargarConfig();void cargarHospitales(false);familiares();if($('modalidad').value==='comparativo')opcionesComparativo();$('enviar').disabled=false;estadoEnvio('Completa los datos y pulsa «Revisar y enviar solicitud».');if(!historialIniciado){historialIniciado=true;await refrescar();setInterval(refrescar,5000);}}catch(e){estadoEnvio('No se pudieron cargar las opciones: '+e.message);$('gmm-recargar').hidden=false;aviso(e.message);}}
iniciarGmm();
