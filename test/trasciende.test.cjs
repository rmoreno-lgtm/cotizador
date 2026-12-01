const test=require('node:test');
const assert=require('node:assert/strict');
const {analizar,hitos}=require('../trasciende/modelo.cjs');
const {vista}=require('../trasciende/vista.cjs');

function ejemplo(plazo,anios=21){
 const filas=Array.from({length:anios},(_,i)=>{
  const n=i+1,aporte=n<=plazo?100:0,total=Math.min(plazo,n)*100,efectivo=n*50;
  return `${n} ${100-anios+i} $${aporte} $${total} $${efectivo} ${Math.round(efectivo/total*100)}% $${n*1000}`;
 });
 return `Trasciende GNP
Apreciable: Cliente de prueba
Edad del solicitante: ${100-anios} años
Plazo: 100 años  Plazo de pago: ${plazo} años
Moneda: Nacional
Prima Anual Acumulada  Valor en Efectivo Proyectado
${filas.join('\n')}`;
}

test('Trasciende conserva las primas originales de los cuatro plazos y separa efectivo y protección',()=>{
 for(const plazo of [5,10,15,20]){
  const m=analizar(ejemplo(plazo));
  assert.equal(m.tablaValida,true);
  assert.equal(m.tabla.filter(f=>f.aportacion>0).length,plazo);
  assert.deepEqual(hitos(m).map(({fila})=>fila.efectivo),[50000,75000,100000]);
  assert.deepEqual(hitos(m).map(({fila})=>fila.proteccion),[1000000,1500000,2000000]);
 }
 const m=analizar(ejemplo(5).replace('$800 160%','$800 16T%'));
 assert.equal(m.tablaValida,true);
 assert.equal(m.tabla[15].recuperacion,null);
 assert.equal(m.tabla[15].recuperacionLeida,'16T%');
});

test('Escenarios de retiro son independientes, omiten invalidez sin cobertura y manejan años ausentes',()=>{
 const m=analizar(ejemplo(5,16));
 assert.equal(m.tablaValida,true);
 const html=vista(m,{}, {titulo:'Mi <proyecto>',frase:'Revisemos su meta.',retiro:60000});
 assert.match(html,/Mi &lt;proyecto&gt;/);
 assert.match(html,/Retiro hipotético/);
 assert.match(html,/supera el efectivo proyectado/);
 assert.match(html,/Este año queda fuera de la ilustración/);
 assert.match(html,/alternativas independientes/);
 assert.doesNotMatch(html,/invalidez/i);
});
