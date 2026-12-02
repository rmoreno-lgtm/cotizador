const test=require('node:test');
const assert=require('node:assert/strict');
const {analizar}=require('../dotal/modelo.cjs');
const {vista}=require('../trasciende/vista.cjs');

function ejemplo(plazo,pago,exencion=''){
 const filas=Array.from({length:plazo},(_,i)=>{
  const n=i+1,aporte=n<=pago?100:0,total=Math.min(pago,n)*100,efectivo=n*200;
  return `${n} ${45+i} $${aporte} $${total} $${efectivo} ${Math.round(efectivo/total*100)}% $${n*1000}`;
 });
 return `Dotal
GNP
Apreciable: Cliente de prueba
Edad del solicitante: | 45 años
Plazo: ${plazo} años Plazo de pago: ${pago} años
Moneda: Nacional
Protección por Fallecimiento/Supervivencia $1,000 $${exencion?90:100}
${exencion}
Prima Anual Acumulada  Valor en Efectivo Proyectado
${filas.join('\n')}`;
}

test('Dotal valida los plazos completos y limitados sin confundirlos con la edad',()=>{
 for(const [plazo,pago] of [[10,10],[15,15],[20,20],[15,10],[20,10]]){
  const m=analizar(ejemplo(plazo,pago));
  assert.equal(m.tablaValida,true);
  assert.equal(m.campos.plazoPlan.valor,String(plazo));
  assert.equal(m.campos.edadVencimiento.valor,String(45+plazo));
  assert.equal(m.tabla.filter(f=>f.aportacion>0).length,pago);
  assert.equal(m.tabla.at(-1).efectivo,plazo*20000);
 }
 assert.equal(analizar(ejemplo(20,15)).tablaValida,false);
});

test('Dotal presenta el efectivo al vencimiento y solo incluye invalidez acreditada',()=>{
 const opciones={titulo:'Una meta para su familia',parrafo:'Ahorre a su ritmo.',frase:'Revisemos sus opciones.',retiro:20000};
 const html=vista(analizar(ejemplo(15,10)),{},opciones,'Dotal');
 assert.match(html,/Año 15 · Vencimiento/);
 assert.match(html,/\$3,000<\/strong><small>Valor en efectivo proyectado al vencimiento/);
 assert.match(html,/Del año 11 al 15 la ilustración muestra prima anual de \$0/);
 assert.match(html,/Revisemos sus opciones/);
 assert.equal(html.match(/Retiro hipotético/g).length,1);
 assert.doesNotMatch(html,/Año 20|invalidez/i);
 const con=analizar(ejemplo(15,10,'Exención de Pago de Primas por Invalidez Total y Permanente Amparada $10'));
 assert.equal(con.tablaValida,true);
 assert.match(vista(con,{},opciones,'Dotal'),/Exención de pago de primas por invalidez/);
});
