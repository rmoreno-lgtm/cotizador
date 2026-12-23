// Reglas de vigilancia de trámites: validación, filtros, comparación y textos de aviso.
// Todo es puro (sin red ni disco) para poder probarlo sin GNP.

const SECCIONES={
  ambas:{
    nombre:'Ambas (GMM + Vida Asistidos)',
    estatus:['En Proceso','Activada','Reprocesada','Terminada','Rechazada','Cancelada','En Registro']
  },
  gmm:{
    nombre:'Gastos Médicos · Servicios asistidos',
    estatus:['En Registro','En Proceso','Activada','Reprocesada','Rechazada','Cancelada','Terminada']
  },
  gmm_dinamica:{
    nombre:'Gastos Médicos · Solicitud Dinámica GMMI',
    estatus:['FIRMADA','EN PROCESO','ACTIVADA','TARIFICADA','EMITIDA','RECHAZADA','CANCELADA','CANCELADAS','TERMINADA','EN REGISTRO']
  },
  vida:{
    nombre:'Vida individual · Servicios asistidos',
    estatus:['EN REGISTRO','EN PROCESO','ACTIVADA','RECHAZADA','CANCELADA','TERMINADA','CANCELADA SIN ENVÍO','CANCELADA POR ACTIVACIÓN']
  }
};
const ABIERTOS={
  ambas:['En Proceso','Activada','Reprocesada'],
  gmm:['En Proceso','Activada','Reprocesada'],
  gmm_dinamica:['FIRMADA','EN PROCESO','ACTIVADA','TARIFICADA'],
  vida:['EN PROCESO','ACTIVADA']
};
const DIAS=[1,2,3,4,5,6,7]; // ISO: 1 = lunes … 7 = domingo
const MINIMO_MINUTOS=30;
const MAXIMO_MINUTOS=24*60;

class ReglaInvalida extends Error {}

const normalizar=texto=>String(texto ?? '').normalize('NFD').replace(/[̀-ͯ]/g,'').replace(/\s+/g,' ').trim().toLowerCase();
const canonEstatus=texto=>{
  const s=normalizar(texto);
  if(s==='rechazado')return 'rechazada';
  if(s==='cancelado')return 'cancelada';
  if(s==='terminado')return 'terminada';
  if(s==='emitido')return 'emitida';
  if(s==='activado')return 'activada';
  if(s==='tarificado')return 'tarificada';
  return s;
};
const esAbierto=(seccion,estatus)=>ABIERTOS[seccion].some(e=>canonEstatus(e)===canonEstatus(estatus));

function texto(valor,campo,max,{requerido=false}={}) {
  const limpio=String(valor ?? '').replace(/\s+/g,' ').trim();
  if(requerido && !limpio)throw new ReglaInvalida('Falta '+campo+'.');
  if(limpio.length>max)throw new ReglaInvalida(campo[0].toUpperCase()+campo.slice(1)+' admite hasta '+max+' caracteres.');
  return limpio;
}
function hora(valor,campo) {
  const limpio=String(valor ?? '').trim();
  const m=/^([01]\d|2[0-3]):([0-5]\d)$/.exec(limpio);
  if(!m)throw new ReglaInvalida('La hora '+campo+' debe tener formato HH:MM.');
  return limpio;
}
function lista(valor) {
  if(Array.isArray(valor))return valor;
  return String(valor ?? '').split(/[\s,;]+/).filter(Boolean);
}

// Valida lo que llega del formulario y devuelve una regla limpia (sin id ni estado).
function validarRegla(entrada={}) {
  const seccion=String(entrada.seccion || '');
  if(!SECCIONES[seccion])throw new ReglaInvalida('Elige la sección de GNP a vigilar.');
  const nombre=texto(entrada.nombre,'el nombre',80,{requerido:true});
  const permitidos=SECCIONES[seccion].estatus;
  const estatus=[...new Set(lista(entrada.estatus).map(e=>permitidos.find(p=>normalizar(p)===normalizar(e))))];
  if(estatus.includes(undefined))throw new ReglaInvalida('Hay un estatus que no existe en esa sección.');
  if(!estatus.length)throw new ReglaInvalida('Selecciona al menos un estatus.');
  let fechaDesde='';
  if(entrada.fechaDesde){
    fechaDesde=String(entrada.fechaDesde);
    const fecha=new Date(fechaDesde+'T00:00:00Z');
    if(!/^\d{4}-\d{2}-\d{2}$/.test(fechaDesde) || Number.isNaN(fecha.getTime()) || fecha.toISOString().slice(0,10)!==fechaDesde)
      throw new ReglaInvalida('La fecha “desde” no es válida.');
  }
  const cadaMinutos=Number(entrada.cadaMinutos || 120);
  if(!Number.isInteger(cadaMinutos) || cadaMinutos<MINIMO_MINUTOS || cadaMinutos>MAXIMO_MINUTOS)
    throw new ReglaInvalida('La frecuencia debe ser entre '+MINIMO_MINUTOS+' minutos y 24 horas.');
  const h=entrada.horario || {};
  const diasRaw=lista(h.dias);
  const dias=(diasRaw.length?diasRaw:[1,2,3,4,5,6]).map(Number);
  const diasUnicos=[...new Set(dias)].sort();
  if(!diasUnicos.length || diasUnicos.some(d=>!DIAS.includes(d)))throw new ReglaInvalida('Selecciona los días en que se revisa.');
  const desde=hora(h.desde ?? '08:00','de inicio');
  const hasta=hora(h.hasta ?? '20:00','de término');
  if(desde>=hasta)throw new ReglaInvalida('La hora de inicio debe ser anterior a la de término.');
  const correos=[...new Set(lista(entrada.correos).map(c=>c.toLowerCase()))];
  if(correos.length>10)throw new ReglaInvalida('Máximo 10 correos por regla.');
  for(const c of correos)if(!/^[^\s@<>()",;]{1,64}@[a-z0-9.-]{1,253}\.[a-z]{2,}$/.test(c))throw new ReglaInvalida('Correo no válido: '+c);
  const whatsapp=[...new Set(lista(entrada.whatsapp).map(n=>n.replace(/[^\d]/g,'')))].filter(Boolean);
  if(whatsapp.length>5)throw new ReglaInvalida('Máximo 5 números de WhatsApp por regla.');
  for(const n of whatsapp)if(!/^\d{10,15}$/.test(n))throw new ReglaInvalida('WhatsApp no válido: '+n+' (usa lada de país, p. ej. 5218112345678).');
  const claveAgente=texto(entrada.claveAgente,'la clave de agente',10);
  if(claveAgente && !/^\d{10}$/.test(claveAgente))throw new ReglaInvalida('La clave de agente tiene 10 dígitos.');
  const ots=[...new Set(lista(entrada.ots).map(o=>o.toUpperCase()))];
  if(ots.length>20)throw new ReglaInvalida('Máximo 20 OT por regla.');
  for(const o of ots)if(!/^[0-9A-Z]{8,14}$/.test(o))throw new ReglaInvalida('OT no válida: '+o);
  const a=entrada.avisar || {};
  const avisar={
    nuevos:a.nuevos!==false,
    estatus:a.estatus!==false,
    observaciones:a.observaciones!==false,
    compromiso:a.compromiso!==false,
    salidas:a.salidas!==false
  };
  const usuarios=[...new Set(lista(entrada.usuarios).map(u=>String(u).trim()).filter(Boolean))];
  if(usuarios.length>20)throw new ReglaInvalida('Máximo 20 usuarios por regla.');
  const responsable=entrada.responsable!==false;
  return {
    nombre,seccion,estatus,fechaDesde,cadaMinutos,
    horario:{dias:diasUnicos,desde,hasta},
    correos,whatsapp,usuarios,responsable,claveAgente,ots,avisar,
    leerObservaciones:entrada.leerObservaciones!==false,
    autoPausarTerminados:Boolean(entrada.autoPausarTerminados),
    activa:entrada.activa!==false
  };
}

// Partes de la fecha en la zona horaria del despacho.
function partesLocales(fecha,zona) {
  const p=Object.fromEntries(new Intl.DateTimeFormat('en-GB',{timeZone:zona,weekday:'short',hour:'2-digit',minute:'2-digit',hourCycle:'h23',year:'numeric',month:'2-digit',day:'2-digit'})
    .formatToParts(fecha).map(x=>[x.type,x.value]));
  const dia={Mon:1,Tue:2,Wed:3,Thu:4,Fri:5,Sat:6,Sun:7}[p.weekday];
  return {dia,hora:p.hour+':'+p.minute,fecha:p.year+'-'+p.month+'-'+p.day};
}
function enHorario(regla,fecha,zona) {
  const {dia,hora}=partesLocales(fecha,zona);
  return regla.horario.dias.includes(dia) && hora>=regla.horario.desde && hora<regla.horario.hasta;
}

// Aplica los filtros de la regla a los trámites leídos de su sección.
// En el cotizador se excluye «Nuevo Negocio» (se atiende en el Portal) y por defecto se consultan los últimos 15 días.
const DIAS_CORTE_DEFECTO=15;
function fechaHaceDias(dias=DIAS_CORTE_DEFECTO,zona='America/Monterrey',referencia=new Date()) {
  const ms=referencia.getTime()-Math.max(0,Number(dias)||0)*86400000;
  return partesLocales(new Date(ms),zona).fecha;
}
const esNuevoNegocio=t=>/(nuevo[\s_]+negocio|^emision$|emision nueva)/.test(normalizar(t.tipo));
function filtrar(regla,tramites) {
  const estatus=new Set(regla.estatus.map(canonEstatus));
  const ots=new Set(regla.ots || []);
  const desde=regla.fechaDesde || (!ots.size?fechaHaceDias(DIAS_CORTE_DEFECTO):'');
  return tramites.filter(t=>(!ots.size || ots.has(String(t.ot).toUpperCase())) && estatus.has(canonEstatus(t.estatus)) &&
    (regla.seccion==='gmm_dinamica' || ots.size>0 || !esNuevoNegocio(t)) &&
    (!desde || !t.fechaRegistro || t.fechaRegistro>=desde) &&
    (!regla.claveAgente || !t.agente || t.agente===regla.claveAgente));
}

const ultimaObservacionGnp=t=>{
  const lista=(t?.observaciones || []).filter(o=>o && String(o.texto || '').trim() && /empleado gnp|^observaciones portal$|^bit[aá]cora gnp/i.test(String(o.autor || '')));
  if(!lista.length)return null;
  return [...lista].sort((a,b)=>{
    const fa=String(a.fecha || '');
    const fb=String(b.fecha || '');
    if(fa===fb)return 0;
    return fa<fb?1:-1;
  })[0] || null;
};

// Resume solo lo que se compara, para guardar el estado entre corridas.
function instantanea(t) {
  const obs=ultimaObservacionGnp(t);
  return {
    ot:t.ot,estatus:t.estatus,contratante:t.contratante || '',tipo:t.tipo || '',poliza:t.poliza || '',
    agente:t.agente || '',fechaRegistro:t.fechaRegistro || '',fechaCompromiso:t.fechaCompromiso || '',
    ultimoIngreso:t.ultimoIngreso || '',tipoMovimiento:t.tipoMovimiento || '',
    observacionGnp:obs?{fecha:obs.fecha,texto:obs.texto.slice(0,1200)}:null,
    observacionesLeidas:Array.isArray(t.observaciones)
  };
}

// Cuenta los trámites de la vista por estatus, en el orden de la sección.
function conteo(seccion,vista) {
  const cuenta={};
  for(const t of Object.values(vista))cuenta[t.estatus]=(cuenta[t.estatus] || 0)+1;
  const orden=SECCIONES[seccion].estatus.map(normalizar);
  return Object.entries(cuenta).sort((a,b)=>orden.indexOf(normalizar(a[0]))-orden.indexOf(normalizar(b[0]))).map(([estatus,total])=>({estatus,total}));
}
const textoConteo=c=>c.length?c.map(x=>x.estatus+': '+x.total).join(' · '):'sin trámites';

// Devuelve los cambios entre la corrida anterior y la actual, ya filtradas por la regla.
function comparar(regla,anterior,actual,todosPorOt={}) {
  const cambios=[];
  const previos=anterior || {};
  for(const t of Object.values(actual)) {
    const antes=previos[t.ot];
    if(!antes){
      if(regla.avisar.nuevos)cambios.push({tipo:'nuevo',tramite:t});
      continue;
    }
    if(regla.avisar.estatus && canonEstatus(antes.estatus)!==canonEstatus(t.estatus))
      cambios.push({tipo:'estatus',tramite:t,antes:antes.estatus});
    if(regla.avisar.compromiso && (antes.fechaCompromiso || '-')!==(t.fechaCompromiso || '-') && t.fechaCompromiso && t.fechaCompromiso!=='-')
      cambios.push({tipo:'compromiso',tramite:t,antes:antes.fechaCompromiso});
    // Solo se compara la observación si ambas corridas la leyeron, para no avisar por un detalle no consultado.
    if(regla.avisar.observaciones && t.observacionesLeidas && antes.observacionesLeidas && t.observacionGnp &&
      (!antes.observacionGnp || antes.observacionGnp.fecha!==t.observacionGnp.fecha || antes.observacionGnp.texto!==t.observacionGnp.texto))
      cambios.push({tipo:'observacion',tramite:t});
  }
  for(const antes of Object.values(previos)){
    if(actual[antes.ot])continue;
    const enSeccion=todosPorOt[antes.ot];
    if(enSeccion && canonEstatus(enSeccion.estatus)!==canonEstatus(antes.estatus)){
      if(regla.avisar.estatus)cambios.push({tipo:'estatus',tramite:instantanea(enSeccion),antes:antes.estatus});
    } else if(regla.avisar.salidas){
      cambios.push({tipo:'salida',tramite:antes});
    }
  }
  return cambios;
}

function etiqueta(t){return t.ot+' · '+(t.contratante || 'sin contratante')+(t.tipo?' · '+t.tipo:'');}
function recortar(txt,max){txt=String(txt).replace(/\s+/g,' ').trim();return txt.length>max?txt.slice(0,max-1)+'…':txt;}

function describirCambio(c) {
  const t=c.tramite;
  const obsTexto=t.observacionGnp?(' · Obs. GNP'+(t.observacionGnp.fecha?' ('+t.observacionGnp.fecha+')':'')+': '+recortar(t.observacionGnp.texto,400)):'';
  switch(c.tipo){
    case 'nuevo':return 'Nuevo: '+etiqueta(t)+' · '+t.estatus+obsTexto;
    case 'estatus':return 'Cambio de estatus: '+etiqueta(t)+' · '+c.antes+' → '+t.estatus+obsTexto;
    case 'compromiso':return 'Fecha compromiso: '+etiqueta(t)+' · '+(c.antes && c.antes!=='-'?c.antes:'sin fecha')+' → '+t.fechaCompromiso;
    case 'observacion':return 'Observación de GNP: '+etiqueta(t)+(t.observacionGnp.fecha?' ('+t.observacionGnp.fecha+')':'')+': '+recortar(t.observacionGnp.texto,400);
    case 'salida':return 'Ya no está en la vista: '+etiqueta(t)+' (último estatus: '+t.estatus+'; pudo cambiar a un estatus que no vigilas o terminarse)';
    default:return etiqueta(t);
  }
}

function describirCambioWhatsapp(c,seccion) {
  const t=c.tramite;
  const poliza=(t.poliza || '').replace(/^0+(?=\d)/,'');
  const partes=[
    '👤 Cliente: '+(t.contratante || 'Sin contratante'),
    '📋 Área: '+seccion+(t.tipo?' ('+t.tipo+')':''),
    '🆔 OT: '+t.ot+(poliza?' · Póliza: '+poliza:'')
  ];
  switch(c.tipo){
    case 'nuevo':
      partes.push('🔄 Estatus: *'+t.estatus+'* (Nuevo)');
      if(t.observacionGnp)partes.push('📝 Obs. GNP: '+recortar(t.observacionGnp.texto,220));
      break;
    case 'estatus':
      partes.push('🔄 Estatus: '+c.antes+' → *'+t.estatus+'*');
      if(t.observacionGnp)partes.push('📝 Obs. GNP: '+recortar(t.observacionGnp.texto,220));
      break;
    case 'compromiso': partes.push('📅 Compromiso: '+(c.antes && c.antes!=='-'?c.antes:'—')+' → *'+t.fechaCompromiso+'*'); break;
    case 'observacion': partes.push('📝 Detalle'+(t.observacionGnp.fecha?' ('+t.observacionGnp.fecha+')':'')+': '+recortar(t.observacionGnp.texto,220)); break;
    case 'salida': partes.push('📤 Salió de vista (último estatus: '+t.estatus+')'); break;
    default: partes.push('🔄 Estatus: '+t.estatus);
  }
  return partes.join(' · ');
}

function tarjetaCambioHtml(c,seccion,esc) {
  const t=c.tramite;
  const poliza=(t.poliza || '').replace(/^0+(?=\d)/,'');
  const tituloEvento={
    nuevo:'Nuevo trámite detectado',
    estatus:'Cambio de estatus',
    compromiso:'Cambio en fecha compromiso',
    observacion:'Nueva observación de GNP',
    salida:'Trámite salió de la vista'
  }[c.tipo] || 'Actualización';
  let estadoHtml='<strong style="color:#0f766e;">'+esc(t.estatus)+'</strong>';
  if(c.tipo==='estatus')estadoHtml=esc(c.antes || '—')+' &rarr; <strong style="color:#0f766e;">'+esc(t.estatus)+'</strong>';
  else if(c.tipo==='compromiso')estadoHtml=esc(c.antes && c.antes!=='-'?c.antes:'—')+' &rarr; <strong style="color:#0f766e;">'+esc(t.fechaCompromiso)+'</strong>';
  const obsDetalle=t.observacionGnp
    ? (t.observacionGnp.fecha?'('+t.observacionGnp.fecha+') ':'')+t.observacionGnp.texto
    : '';
  const detalle=c.tipo==='observacion' && obsDetalle
    ? obsDetalle
    : ((c.tipo==='estatus' || c.tipo==='nuevo') && obsDetalle
      ? 'Observación GNP: '+obsDetalle
      : (c.tipo==='salida'?'Último estatus registrado: '+t.estatus:''));
  return '<div style="border:1px solid #e2e8f0;border-radius:8px;padding:12px 14px;margin-bottom:10px;background:#ffffff;">'+
    '<div style="font-size:12px;font-weight:700;color:#0d233a;text-transform:uppercase;letter-spacing:0.4px;margin-bottom:6px;">'+esc(tituloEvento)+'</div>'+
    '<p style="margin:0;font-size:14px;line-height:1.5;">'+
      '<strong>Cliente:</strong> '+esc(t.contratante || 'Sin contratante')+'<br>'+
      '<strong>Área:</strong> '+esc(seccion)+(t.tipo?' ('+esc(t.tipo)+')':'')+'<br>'+
      '<strong>OT:</strong> '+esc(t.ot)+(poliza?' &nbsp;|&nbsp; <strong>Póliza:</strong> '+esc(poliza):'')+'<br>'+
      '<strong>Estatus:</strong> '+estadoHtml+
    '</p>'+
    (detalle?'<p style="margin:8px 0 0;background:#f8fafc;padding:8px 10px;border-left:3px solid #c5a059;font-size:13px;">'+esc(detalle)+'</p>':'')+
  '</div>';
}

// Arma el aviso de una corrida. inicial=true en la primera corrida de la regla.
function armarAviso(regla,{cambios,vista,inicial,fecha,zona}) {
  const cuando=new Intl.DateTimeFormat('es-MX',{timeZone:zona,dateStyle:'medium',timeStyle:'short'}).format(fecha);
  const lista=Object.values(vista);
  const seccion=SECCIONES[regla.seccion].nombre;
  const asunto=inicial
    ? 'GNP · '+regla.nombre+': vigilancia iniciada ('+lista.length+' trámites)'
    : 'Actualización Trámite GNP · '+regla.nombre+' ('+cambios.length+(cambios.length===1?' cambio':' cambios')+')';
  const lineas=inicial
    ? lista.slice(0,30).map(t=>etiqueta(t)+' · '+t.estatus+(t.observacionGnp?' · GNP: '+recortar(t.observacionGnp.texto,160):''))
    : cambios.map(describirCambio);
  if(inicial && lista.length>30)lineas.push('… y '+(lista.length-30)+' más.');
  if(inicial && !lista.length)lineas.push('Por ahora no hay trámites que cumplan la regla. Te avisaremos cuando aparezcan.');
  const encabezado=seccion+' · '+cuando+' · '+lista.length+' trámites en la vista ('+textoConteo(conteo(regla.seccion,vista))+')';
  const textoPlano=[asunto,encabezado,'',...lineas.map(l=>'• '+l)].join('\n');
  const esc=s=>String(s).replace(/[&<>"']/g,ch=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[ch]));
  const cuerpoHtml=inicial
    ? '<ul style="margin:0;padding-left:18px;">'+lineas.map(l=>'<li style="margin:0 0 6px;font-size:14px;">'+esc(l)+'</li>').join('')+'</ul>'
    : cambios.map(c=>tarjetaCambioHtml(c,seccion,esc)).join('');
  const html='<div style="font-family:Arial,sans-serif;max-width:600px;margin:0 auto;border:1px solid #e2e8f0;border-radius:10px;overflow:hidden;color:#1e293b;">'+
    '<div style="background:#0d233a;color:#ffffff;padding:16px 20px;">'+
      '<h2 style="margin:0;font-size:18px;">🔔 Actualización Trámite GNP</h2>'+
      '<p style="margin:4px 0 0;font-size:13px;color:#cbd5e1;">'+esc(regla.nombre)+' · '+esc(encabezado)+'</p>'+
    '</div>'+
    '<div style="padding:18px 20px;background:#f8fafc;">'+cuerpoHtml+
      '<p style="color:#64748b;font-size:12px;margin:12px 0 0;">Aviso automático · QUILLUM Seguros y Fianzas (solo lectura en GNP).</p>'+
    '</div></div>';
  // WhatsApp: los parámetros de plantilla no admiten saltos de línea ni más de 1024 caracteres.
  const whatsapp=inicial
    ? recortar('🔔 Vigilancia Trámite GNP ('+regla.nombre+') · 📋 Área: '+seccion+' · 📊 '+lista.length+' trámites en seguimiento ('+textoConteo(conteo(regla.seccion,vista))+')',1000)
    : recortar('🔔 *Actualización Trámite GNP* ('+regla.nombre+') · '+cambios.map(c=>describirCambioWhatsapp(c,seccion)).join(' | '),1000);
  const whatsappMultiline=inicial
    ? '🔔 *Vigilancia Trámite GNP* ('+regla.nombre+')\n📋 *Área:* '+seccion+'\n📊 '+lista.length+' trámites en seguimiento ('+textoConteo(conteo(regla.seccion,vista))+')'
    : '🔔 *Actualización Trámite GNP* ('+regla.nombre+')\n\n'+cambios.map(c=>describirCambioWhatsapp(c,seccion).split(' · ').join('\n')).join('\n\n──────────\n\n')+'\n\n📌 Revisar en Cotizador · Quillum';
  return {asunto,texto:textoPlano,html,whatsapp,whatsappMultiline};
}

const esTerminado=estatus=>['terminada','cancelada','rechazada','cancelada sin envio','cancelada por activacion'].includes(canonEstatus(estatus));

module.exports={conteo,textoConteo,SECCIONES,ABIERTOS,MINIMO_MINUTOS,DIAS_CORTE_DEFECTO,fechaHaceDias,ReglaInvalida,validarRegla,enHorario,partesLocales,filtrar,instantanea,comparar,armarAviso,describirCambio,esAbierto,esTerminado,normalizar,ultimaObservacionGnp};
