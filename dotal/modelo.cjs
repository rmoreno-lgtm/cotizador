const {leer:leerIlustracion}=require('../retiro/modelo.cjs');
const {ilustracion}=require('../retiro/ilustracion.cjs');

function analizar(texto){
 if(!/^\s*Dotal\s*$/mi.test(texto)||!/\bGNP\b/i.test(texto))throw Error('Adjunta una ilustración de Dotal GNP.');
 const modelo=ilustracion(texto,{dotal:true});
 if(!modelo)return {tabla:[],tablaValida:false,campos:{},incidencias:['No se reconoció la tabla de Dotal.']};
 const plazo=Number(modelo.campos.plazoPlan?.valor),pago=Number(modelo.campos.plazoPago?.valor);
 if(![10,15,20].includes(plazo)||(pago!==plazo&&pago!==10)){
  modelo.tablaValida=false;
  modelo.incidencias.push('Dotal admite plazos de 10, 15 o 20 años, con aportaciones durante el plazo completo o durante 10 años.');
 }
 return modelo;
}

const leer=buffer=>leerIlustracion(buffer,analizar);
module.exports={analizar,leer};
