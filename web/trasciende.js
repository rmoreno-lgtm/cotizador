for(const {dataset:{pantalla}} of document.querySelectorAll('[data-propuesta-ahorro]')){
 const api='/api/'+pantalla;
 const empresa=pantalla==='hombre-clave';
 let producto=pantalla==='total'?'Dotal':'Trasciende';
 const $=nombre=>document.getElementById(pantalla+'-'+nombre);
 const aviso=texto=>{$('estado').textContent=texto;};
 let id;
 let iaDisponible=false;
 let ocupado=false;
 let textosBase={};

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
 async function operar(accion){
  if(ocupado)return;
  ocupado=true;
  const botones=[...$('cargar').querySelectorAll('button'),...$('editar').querySelectorAll('button')];
  botones.forEach(b=>{b.disabled=true;});
  try{await accion();}
  catch(error){aviso(error.message);}
  finally{
   ocupado=false;
   botones.forEach(b=>{b.disabled=($('editar').contains(b)&&!id)||(b===$('sugerir')&&!iaDisponible);});
  }
 }
 function mostrar(){
  $('vista').src=api+'/'+id+'/vista?actualizar='+Date.now();
  $('vista').hidden=false;
 }
 async function guardar(soloTextos=false){
  const importe=$('retiro')?.value;
  const seccionFiscal=$('perfil-fiscal');
  const camposFiscales=seccionFiscal&&!seccionFiscal.hidden?[...seccionFiscal.querySelectorAll('[data-perfil-fiscal]')]:[];
  const perfilFiscal=!soloTextos&&camposFiscales.some(campo=>campo.value!=='')
   ?Object.fromEntries(camposFiscales.map(campo=>[campo.dataset.perfilFiscal,campo.value===''?null:campo.valueAsNumber]))
   :null;
  await solicitar(api+'/'+id+'/textos',json('PATCH',{
   titulo:$('titulo').value,parrafo:$('parrafo').value,frase:$('frase').value,
   retiro:importe?Math.round(Number(importe)*100):null,perfilFiscal,comentarios:$('comentarios')?.value
  }));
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
   aviso('Preparando propuesta…');
   const res=await solicitar(api+'/preview',{method:'POST',body:form});
   const datos=await res.json();
   id=datos.id;iaDisponible=datos.iaDisponible;
   if(datos.nombre)producto=datos.nombre.replaceAll(' ','-');
   if(empresa){
    if(anterior)void solicitar(api+'/'+anterior,{method:'DELETE'}).catch(()=>{});
    for(const campo of ['titulo','parrafo','frase']){
     if(!$(campo).value||$(campo).value===textosBase[campo])$(campo).value=datos.textos[campo];
    }
    textosBase=datos.textos;
   }else $('editar').reset();
   if($('perfil-fiscal'))$('perfil-fiscal').hidden=!datos.estudios||datos.moneda!=='MXN';
   if($('retiro-opciones'))$('retiro-opciones').hidden=Number(datos.plazoPlan)===10;
   if($('retiro-etiqueta'))$('retiro-etiqueta').textContent='Importe de retiro parcial para comparar (opcional) · '+datos.moneda;
   $('editar').hidden=false;
   try{if(empresa)await guardar(true);}finally{mostrar();}
   aviso(datos.logosListos?'Propuesta lista para revisar.':'Propuesta lista. Guarda los logos requeridos en Retiro para descargar.');
  });
 });
 $('sugerir').addEventListener('click',()=>operar(async()=>{
  aviso('Redactando…');
  const res=await solicitar(api+'/'+id+'/sugerir',json('POST',{contexto:$('contexto').value}));
  const datos=await res.json();
  for(const campo of ['titulo','parrafo','frase'])$(campo).value=datos[campo];
  aviso('Revisa las sugerencias y actualiza la vista previa.');
 }));
 $('editar').addEventListener('submit',evento=>{
  evento.preventDefault();
  void operar(async()=>{await guardar();mostrar();aviso('Vista previa actualizada.');});
 });
 $('descargar').addEventListener('click',()=>operar(async()=>{
  if(!$('editar').reportValidity())return;
  aviso('Preparando PDF…');
  await guardar();
  const pdf=await solicitar(api+'/'+id+'/pdf');
  const url=URL.createObjectURL(await pdf.blob()),enlace=document.createElement('a');
  enlace.href=url;enlace.download='Propuesta-QUILLUM-'+producto+'.pdf';
  document.body.append(enlace);enlace.click();enlace.remove();
  setTimeout(()=>URL.revokeObjectURL(url),60000);
  aviso('PDF preparado.');
 }));
}
