// Comparativo de seguro de autos: carga de cotizaciones, opciones y descarga.
(()=>{
 const $=id=>document.getElementById('autos-'+id);
 if(!$('cargar'))return;
 const api='/api/autos';
 let id,aseguradoras=[],ocupado=false,urlPdf;
 const pesos=c=>'$'+new Intl.NumberFormat('es-MX',{maximumFractionDigits:0}).format(Math.round(c/100));
 async function solicitar(url,opciones){
  const res=await fetch(url,opciones);
  if(res.status===401){location.assign('/login');throw Error('Inicia sesión.');}
  if(!res.ok){const d=await res.json().catch(()=>({}));throw Error(d.error||'No se pudo completar la operación.');}
  return res;
 }
 async function operar(fn,avisar){
  if(ocupado)return;ocupado=true;
  const botones=[...document.querySelectorAll('[data-pantalla="autos"] button')];botones.forEach(b=>{b.disabled=true;});
  try{await fn();}catch(e){avisar(e.message);}finally{ocupado=false;botones.forEach(b=>{b.disabled=false;});}
 }
 const aviso=t=>{$('estado').textContent=t;};
 const avisoAccion=t=>{$('estado-accion').textContent=t;};
 function limpiarDescarga(){if(urlPdf)URL.revokeObjectURL(urlPdf);urlPdf=undefined;$('guardar-pdf').hidden=true;}
 async function estadoLogos(){
  try{
   const l=await (await solicitar(api+'/logos')).json();
   const nombres={quillum:'QUILLUM',gnp:'GNP',chubb:'Chubb',axa:'AXA',qualitas:'Quálitas'};
   $('logos-estado').textContent='Logos guardados: '+Object.entries(nombres).map(([k,n])=>n+(l[k]?' ✓':' —')).join(' · ');
  }catch(e){$('logos-estado').textContent=e.message;}
 }
 function opciones(){
  const leer=(campo,clave)=>document.querySelector(`[data-autos="${campo}"][data-clave="${clave}"]`)?.value;
  return {cliente:$('cliente').value,recomendada:$('recomendada').value,mejorCobertura:$('mejor-cobertura').value,
   msi:Object.fromEntries(aseguradoras.map(a=>[a.clave,Number(leer('msi',a.clave)||0)])),
   servicio:Object.fromEntries(aseguradoras.map(a=>[a.clave,Number(leer('servicio',a.clave)||4)]))};
 }
 async function guardar(){await solicitar(api+'/'+id+'/opciones',{method:'PATCH',headers:{'Content-Type':'application/json'},body:JSON.stringify(opciones())});}
 function mostrar(){$('vista').src=api+'/'+id+'/vista?actualizar='+Date.now();$('vista').hidden=false;}
 function pintarAseguradoras(){
  const filas=aseguradoras.map(a=>{
   const tr=document.createElement('tr');
   const msi=document.createElement('select');msi.dataset.autos='msi';msi.dataset.clave=a.clave;msi.setAttribute('aria-label','Meses sin intereses de '+a.nombre);
   for(const [v,t] of [[0,'Sin MSI'],[3,'3 MSI'],[6,'6 MSI'],[9,'9 MSI'],[12,'12 MSI']])msi.append(new Option(t,v));
   const serv=document.createElement('select');serv.dataset.autos='servicio';serv.dataset.clave=a.clave;serv.setAttribute('aria-label','Servicio de '+a.nombre);
   for(let v=5;v>=1;v--)serv.append(new Option('★'.repeat(v)+' '+v,v,v===4,v===4));
   tr.append(Object.assign(document.createElement('th'),{scope:'row',textContent:a.nombre}),
    Object.assign(document.createElement('td'),{textContent:pesos(a.contado)}));
   for(const control of [msi,serv]){const td=document.createElement('td');td.append(control);tr.append(td);}
   return tr;
  });
  $('aseguradoras').replaceChildren(...filas);
  $('mejor-cobertura').replaceChildren(new Option('Automática',''),new Option('No mostrar','ninguna'),...aseguradoras.map(a=>new Option(a.nombre,a.clave)));
  $('recomendada').replaceChildren(new Option('Automática (precio, cobertura y servicio)',''),...aseguradoras.map(a=>new Option(a.nombre,a.clave)));
 }
 $('logos-form').addEventListener('submit',e=>{e.preventDefault();void operar(async()=>{
  await solicitar(api+'/logos',{method:'POST',body:new FormData($('logos-form'))});
  $('logos-form').reset();await estadoLogos();if(id)mostrar();
 },t=>{$('logos-estado').textContent=t;});});
 $('cargar').addEventListener('submit',e=>{e.preventDefault();void operar(async()=>{
  aviso('Leyendo cotizaciones…');limpiarDescarga();
  if(id)void solicitar(api+'/'+id,{method:'DELETE'}).catch(()=>{});
  const datos=await (await solicitar(api+'/preview',{method:'POST',body:new FormData($('cargar'))})).json();
  id=datos.id;aseguradoras=datos.aseguradoras;pintarAseguradoras();
  $('opciones').hidden=false;await guardar();mostrar();
  const avisos=aseguradoras.flatMap(a=>a.incidencias.map(i=>a.nombre+': '+i));
  aviso('Leídas: '+aseguradoras.map(a=>a.nombre).join(', ')+'. '+(avisos.length?'Revisa: '+avisos.join(' '):'Revisa la vista previa.'));
 },aviso);});
 $('opciones').addEventListener('submit',e=>{e.preventDefault();void operar(async()=>{
  limpiarDescarga();avisoAccion('Actualizando vista previa…');await guardar();mostrar();avisoAccion('Vista previa actualizada.');
 },avisoAccion);});
 $('opciones').addEventListener('change',()=>{if(!id)return;void operar(async()=>{limpiarDescarga();await guardar();mostrar();},avisoAccion);});
 $('descargar').addEventListener('click',()=>void operar(async()=>{
  limpiarDescarga();avisoAccion('Preparando PDF…');await guardar();
  const respuesta=await solicitar(api+'/'+id+'/pdf');
  const disposicion=respuesta.headers.get('Content-Disposition')||'';
  const archivo=decodeURIComponent((/filename\*=UTF-8''([^;]+)/i.exec(disposicion)||/filename="?([^";]+)"?/i.exec(disposicion)||[,'Comparativo-QUILLUM.pdf'])[1]);
  const pdf=await respuesta.blob();
  if(await pdf.slice(0,5).text()!=='%PDF-')throw Error('El servidor no devolvió un PDF válido.');
  urlPdf=URL.createObjectURL(pdf);
  const enlace=$('guardar-pdf');enlace.href=urlPdf;enlace.download=archivo;enlace.hidden=false;enlace.click();
  avisoAccion('PDF listo. Si no se descargó, pulsa «Guardar PDF preparado».');
 },avisoAccion));
 void estadoLogos();
})();
