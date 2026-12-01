const {leer:leerIlustracion}=require('../retiro/modelo.cjs');
const {ilustracion}=require('../retiro/ilustracion.cjs');

function analizar(texto){
 if(!/\bTrasciende\s+GNP\b/i.test(texto))throw Error('Adjunta una ilustración de Trasciende GNP.');
 const modelo=ilustracion(texto,{trasciende:true});
 if(!modelo)return {tabla:[],tablaValida:false,campos:{},incidencias:['No se reconoció la tabla de Trasciende.']};
 if(![5,10,15,20].includes(Number(modelo.campos.plazoPago?.valor))){
  modelo.tablaValida=false;
  modelo.incidencias.push('El plazo de aportación debe ser de 5, 10, 15 o 20 años.');
 }
 return modelo;
}

const leer=buffer=>leerIlustracion(buffer,analizar);
const hitos=modelo=>[10,15,20].map(anio=>({anio,fila:modelo.tabla.find(f=>f.anio===anio)}));
module.exports={leer,analizar,hitos};
