const CAMPOS=['baseIsr','tasaIsr','basePtu','tasaPtu'];

function validarPerfil(perfil){
 if(perfil==null)return null;
 if(typeof perfil!=='object'||Array.isArray(perfil))throw Error('El perfil fiscal no es válido.');
 const perfilValidado={};
 for(const campo of CAMPOS){
  const valor=perfil[campo];
  if(typeof valor!=='number'||!Number.isFinite(valor)||valor<0||valor>100||
     Math.abs(valor*100-Math.round(valor*100))>1e-8){
   throw Error('Completa los cuatro porcentajes del ejercicio fiscal con un valor de 0 a 100 y hasta dos decimales.');
  }
  perfilValidado[campo]=valor;
 }
 return perfilValidado;
}

function proporcion(centavos,porcentaje){
 const monto=BigInt(Math.abs(centavos));
 const tasa=BigInt(Math.round(porcentaje*100));
 return Math.sign(centavos)*Number((monto*tasa+5000n)/10000n);
}

function calcularNeto(tabla,perfil){
 const filas=tabla.map(({anio,aportacion:prima})=>{
  const deduccionIsr=proporcion(prima,perfil.baseIsr);
  const deduccionPtu=proporcion(prima,perfil.basePtu);
  const ptu=proporcion(deduccionPtu,perfil.tasaPtu);
  // Al bajar la PTU pagada, disminuye la cantidad de PTU que reduce el resultado fiscal.
  // El ejercicio aproxima ambos efectos en el mismo periodo.
  const isr=proporcion(deduccionIsr-ptu,perfil.tasaIsr);
  return {anio,prima,ptu,isr,neto:prima-isr-ptu};
 });
 const total=filas.reduce((a,f)=>({
  prima:a.prima+f.prima,isr:a.isr+f.isr,ptu:a.ptu+f.ptu,neto:a.neto+f.neto
 }),{prima:0,isr:0,ptu:0,neto:0});
 return {filas,total};
}
module.exports={validarPerfil,calcularNeto};
