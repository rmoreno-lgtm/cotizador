for(const {dataset:{pantalla}} of document.querySelectorAll('[data-propuesta-ahorro]')){
 const api='/api/'+pantalla;
 const empresa=pantalla==='hombre-clave';
 let producto=pantalla==='total'?'Dotal':'Trasciende';
 const $=nombre=>document.getElementById(pantalla+'-'+nombre);
 const aviso=texto=>{$('estado').textContent=texto;};
 const avisoAccion=texto=>{const estado=$('estado-accion')||$('estado');estado.textContent=texto;};
 let id;
 let iaDisponible=false;
 let ocupado=false;
 let textosBase={};
 let urlPdf;

 async function solicitar(url,opciones){
  const res=await fetch(url,opciones);
  if(res.status===401){location.assign('/login');throw Error('Inicia sesión.');}
  if(!res.ok){
   const datos=await res.json().catch(()=>({}));
   throw Error(datos.error||'No se pudo completar la operación.');
  }
  return res;
 }
 function json(method,body){
  return {method,headers:{'Content-Type':'application/json'},body:JSON.stringify(body)};
 }
 async function operar(accion,informar=aviso){
  if(ocupado)return;
  ocupado=true;
  const botones=[...$('cargar').querySelectorAll('button'),...$('editar').querySelectorAll('button')];
  botones.forEach(b=>{b.disabled=true;});
  try{await accion();}
  catch(error){informar(error.message);}
  finally{
   ocupado=false;
   botones.forEach(b=>{b.disabled=($('editar').contains(b)&&!id)||((b===$('sugerir')||b===$('redactar'))&&!iaDisponible);});
  }
 }
 function mostrar(){
  $('vista').src=api+'/'+id+'/vista?actualizar='+Date.now();
  $('vista').hidden=false;
  if($('abrir-vista')){
   $('abrir-vista').href=$('vista').src;
   $('enlaces-propuesta').hidden=false;
  }
 }
 function limpiarDescarga(){
  if(urlPdf)URL.revokeObjectURL(urlPdf);
  urlPdf=undefined;
  const enlace=$('guardar-pdf');
  if(enlace){enlace.hidden=true;enlace.removeAttribute('href');}
 }
 function leerPerfilFiscal(){
  const seccion=$('perfil-fiscal');
  if(!seccion||seccion.hidden)return null;
  const valor=nombre=>seccion.querySelector('[data-perfil-fiscal="'+nombre+'"]').valueAsNumber;
  const tasaIsr=valor('tasaIsr')||0,tasaPtu=valor('tasaPtu')||0;
  if(!tasaIsr&&!tasaPtu)return null;
  const baseIsr=tasaIsr?valor('baseIsr'):0,basePtu=tasaPtu?valor('basePtu'):0;
  if(Number.isNaN(baseIsr)||Number.isNaN(basePtu))throw Error('Indica qué porcentaje de la prima aplica a cada tasa capturada.');
  return {tasaIsr,tasaPtu,baseIsr,basePtu};
 }
 async function guardar(soloTextos=false){
  const importe=$('retiro')?.value;
  const perfilFiscal=soloTextos?null:leerPerfilFiscal();
  const seleccion=empresa?Object.fromEntries(['tema','enfoque','etapa'].map(k=>[k,$('cargar').elements[k].value])):{};
  await solicitar(api+'/'+id+'/textos',json('PATCH',{...seleccion,
   titulo:$('titulo').value,parrafo:$('parrafo')?.value||'',frase:$('frase').value,
   retiro:importe?Math.round(Number(importe)*100):null,perfilFiscal,comentarios:$('comentarios')?.value,
   portada:Number($('portadas')?.querySelector('input:checked')?.value||0)
  }));
 }

 // Llena títulos, textos de portada y frase con el catálogo del tema y enfoque elegidos,
 // sin pisar lo que el asesor ya escribió a mano.
 function aplicarTextos(textos){
  const titulosPrevios=textosBase.titulos||[];
  for(const campo of ['titulo','frase']){
   if(!$(campo).value||$(campo).value===textosBase[campo]||(campo==='titulo'&&titulosPrevios.includes($(campo).value)))$(campo).value=textos[campo];
  }
  textosBase=textos;
  const portadas=$('portadas');
  if(portadas){
   const actual=Number(portadas.querySelector('input:checked')?.value||0);
   portadas.replaceChildren(Object.assign(document.createElement('legend'),{textContent:'Texto de portada'}),
    ...textos.portadas.map((texto,i)=>{
     const etiqueta=document.createElement('label');
     const radio=Object.assign(document.createElement('input'),{type:'radio',name:pantalla+'-portada',value:String(i),checked:i===actual});
     etiqueta.append(radio,' ',Object.assign(document.createElement('span'),{textContent:texto}));
     return etiqueta;
    }));
  }
  const selector=$('titulos');
  if(selector){
   selector.replaceChildren(...textos.titulos.map(t=>new Option(t,t)),new Option('Escribir otro título','',false,false));
   selector.value=textos.titulos.includes($('titulo').value)?$('titulo').value:'';
  }
 }
 async function cargarCatalogo(){
  const elegir=$('cargar').elements;
  const res=await solicitar(api+'/textos?'+new URLSearchParams({tema:elegir.tema.value,enfoque:elegir.enfoque.value}));
  const datos=await res.json();
  iaDisponible=datos.iaDisponible;
  if($('redactar'))$('redactar').disabled=!iaDisponible||ocupado;
  aplicarTextos(datos.textos);
 }
 $('cargar').addEventListener('submit',evento=>{
  evento.preventDefault();
  void operar(async()=>{
   const anterior=id;
   if(!empresa){
    if(id)await solicitar(api+'/'+id,{method:'DELETE'});
    id=undefined;$('editar').hidden=true;$('vista').hidden=true;
   }
   const form=new FormData($('cargar'));
   if(evento.submitter?.hasAttribute('data-conceptual'))form.delete('pdf');
   form.delete(pantalla+'-portada');
   aviso('Preparando propuesta…');
   const res=await solicitar(api+'/preview',{method:'POST',body:form});
   const datos=await res.json();
   limpiarDescarga();
   avisoAccion('');
   id=datos.id;iaDisponible=datos.iaDisponible;
   if(datos.nombre)producto=datos.nombre.replaceAll(' ','-');
   if(empresa){
    if(anterior)void solicitar(api+'/'+anterior,{method:'DELETE'}).catch(()=>{});
    aplicarTextos(datos.textos);
   }else $('editar').reset();
   if($('perfil-fiscal'))$('perfil-fiscal').hidden=!datos.estudios||datos.moneda!=='MXN';
   if($('retiro-opciones'))$('retiro-opciones').hidden=Number(datos.plazoPlan)===10;
   if($('retiro-etiqueta'))$('retiro-etiqueta').textContent='Importe de retiro parcial para comparar (opcional) · '+datos.moneda;
   $('editar').hidden=false;
   try{if(empresa)await guardar(true);}finally{mostrar();}
   aviso(datos.logosListos?'Propuesta lista para revisar.':'Propuesta lista. Guarda los logos requeridos en Retiro para descargar.');
  });
 });
 if(empresa){
  void cargarCatalogo().catch(error=>aviso(error.message));
  for(const nombre of ['tema','enfoque','etapa'])$('cargar').elements[nombre].addEventListener('change',()=>operar(async()=>{
   if(nombre!=='etapa')await cargarCatalogo();
   if(id){limpiarDescarga();await guardar();mostrar();avisoAccion('Vista previa actualizada con el nuevo enfoque.');}
  },avisoAccion));
  $('cargar').addEventListener('input',evento=>{
   if(!id||['tema','enfoque','etapa','pdf'].includes(evento.target.name))return;
   limpiarDescarga();
   avisoAccion('Hay cambios en la propuesta. Actualiza la vista previa o descarga el PDF nuevamente.');
  });
 }
 $('titulos')?.addEventListener('change',()=>{
  if($('titulos').value)$('titulo').value=$('titulos').value;
  else $('titulo').focus();
  $('titulo').dispatchEvent(new Event('input',{bubbles:true}));
 });
 $('titulo')?.addEventListener('input',()=>{
  if($('titulos'))$('titulos').value=textosBase.titulos?.includes($('titulo').value)?$('titulo').value:'';
 });
 $('redactar')?.addEventListener('click',()=>operar(async()=>{
  avisoAccion('Redactando comentario…');
  const elegir=$('cargar').elements;
  const res=await solicitar(api+'/comentario',json('POST',{notas:$('comentarios').value,tema:elegir.tema.value,enfoque:elegir.enfoque.value}));
  const datos=await res.json();
  $('comentarios').value=datos.comentario;
  if(id){limpiarDescarga();await guardar();mostrar();}
  avisoAccion('Comentario redactado. Revísalo; puedes editarlo antes de descargar.');
 },avisoAccion));
 $('sugerir')?.addEventListener('click',()=>operar(async()=>{
  aviso('Redactando…');
  const res=await solicitar(api+'/'+id+'/sugerir',json('POST',{contexto:$('contexto').value}));
  const datos=await res.json();
  for(const campo of ['titulo','parrafo','frase'])$(campo).value=datos[campo];
  aviso('Revisa las sugerencias y actualiza la vista previa.');
 }));
 $('editar').addEventListener('submit',evento=>{
  evento.preventDefault();
  void operar(async()=>{
   limpiarDescarga();
   avisoAccion('Actualizando vista previa…');
   await guardar();
   mostrar();
   avisoAccion('Vista previa actualizada.');
  },avisoAccion);
 });
 $('editar').addEventListener('input',()=>{
  if(!urlPdf)return;
  limpiarDescarga();
  avisoAccion('Hay cambios en la propuesta. Actualiza la vista previa o descarga el PDF nuevamente.');
 });
 $('descargar').addEventListener('click',()=>operar(async()=>{
  if(!$('editar').reportValidity())return;
  limpiarDescarga();
  avisoAccion('Preparando PDF…');
  await guardar();
  mostrar();
  const respuesta=await solicitar(api+'/'+id+'/pdf');
  const pdf=await respuesta.blob();
  if(await pdf.slice(0,5).text()!=='%PDF-')throw Error('El servidor no devolvió un PDF válido.');
  const url=URL.createObjectURL(pdf);
  const enlaceGuardado=$('guardar-pdf');
  const enlace=enlaceGuardado||document.createElement('a');
  enlace.href=url;enlace.download='Propuesta-QUILLUM-'+producto+'.pdf';
  if(enlaceGuardado){
   urlPdf=url;enlace.hidden=false;enlace.click();
   avisoAccion('PDF listo. Si no se descargó, pulsa «Guardar PDF preparado».');
  }else{
   document.body.append(enlace);enlace.click();enlace.remove();
   setTimeout(()=>URL.revokeObjectURL(url),60000);
   avisoAccion('PDF preparado.');
  }
 },avisoAccion));
}
