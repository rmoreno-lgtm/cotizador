(()=>{
 const titulos={inicio:'Inicio','gastos-medicos':'Gastos Médicos',tramites:'Trámites',usuarios:'Usuarios y Equipo',retiro:'Retiro',ppr:'PPR',educacion:'Educación',trasciende:'Ahorro e inversión · Trasciende',total:'Dotal','hombre-clave':'Hombre Clave',autos:'Autos'};
 let permisosActivos=null;
 function tienePermiso(clave){
  if(!permisosActivos || clave==='inicio')return true;
  return permisosActivos.includes(clave);
 }
 function navegar(foco=false){
  const hash=location.hash.slice(1);const clave=hash==='vida'?'retiro':hash;
  let seccion=Object.hasOwn(titulos,clave)?clave:'inicio';
  if(!tienePermiso(seccion))seccion='inicio';
  for(const panel of document.querySelectorAll('[data-pantalla]'))panel.hidden=panel.dataset.pantalla!==seccion;
  for(const enlace of document.querySelectorAll('[data-seccion]')){
   if(enlace.dataset.seccion===seccion)enlace.setAttribute('aria-current','page');else enlace.removeAttribute('aria-current');
  }
  document.getElementById('ubicacion').textContent=titulos[seccion];document.title=titulos[seccion]+' · QUILLUM';
  if(['retiro','ppr','educacion','trasciende','total','hombre-clave'].includes(seccion))document.getElementById('menu-vida-ahorro').open=true;
  if(foco){window.scrollTo(0,0);document.getElementById('titulo-'+seccion).focus({preventScroll:true});}
 }
 async function cargarSesion(){
  try{
   const res=await fetch('/api/sesion');
   if(!res.ok)return;
   const s=await res.json();
   permisosActivos=Array.isArray(s.permisos)?s.permisos:Object.keys(titulos);
   for(const enlace of document.querySelectorAll('[data-seccion]')){
    const sec=enlace.dataset.seccion;
    enlace.hidden=!permisosActivos.includes(sec);
   }
   const menuVida=document.getElementById('menu-vida-ahorro');
   if(menuVida){
    const hijos=['retiro','ppr','educacion','trasciende','total','hombre-clave'];
    menuVida.hidden=!hijos.some(h=>permisosActivos.includes(h));
   }
   const pie=document.getElementById('sesion-usuario');
   if(pie && s.usuario){
    pie.textContent=(s.nombre || s.usuario)+(s.empresa?' · '+s.empresa:'');
   }
   navegar(false);
  }catch{}
 }
 window.addEventListener('hashchange',()=>navegar(true));
 navegar();
 cargarSesion();
})();
