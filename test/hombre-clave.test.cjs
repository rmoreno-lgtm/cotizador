const test=require('node:test');
const assert=require('node:assert/strict');
const {analizar}=require('../hombre-clave/modelo.cjs');
const {vista}=require('../hombre-clave/vista.cjs');

function ejemplo(prima){
 const filas=Array.from({length:10},(_,i)=>{
  const n=i+1;
  return `${n} ${55+i} $${prima} $${prima*n} $${prima*i} ${Math.round(100*i/n)}% $${prima*10}`;
 });
 return `GNP
Dotal
Técnicos y Dirigentes
Apreciable: Cliente de prueba
Edad del solicitante: 55 años
Plazo: 10 años
Moneda: Nacional
Con Dotal, realizando una aportación de $${prima} pesos anuales, durante 10 años obtienes.
Prima Anual Acumulada  Valor en Efectivo Proyectado
${filas.join('\n')}`;
}
test('Reconoce el plazo narrado del estudio y compara dos opciones sin mezclar efectivo con seguro',()=>{
 const estudios=[analizar(ejemplo(200)),analizar(ejemplo(300))];
 for(const m of estudios){
  assert.equal(m.tablaValida,true);
  assert.equal(m.campos.plazoPago.valor,'10');
  assert.equal(m.campos.plazoPlan.valor,'10');
 }
 const html=vista({tema:'clave',enfoque:'salida',estudios});
 assert.match(html,/GNP · Opción A.*GNP · Opción B/);
 assert.match(html,/Primas acumuladas al final<\/th><td>\$2,000<\/td><td>\$3,000/);
 assert.match(html,/Efectivo proyectado al vencimiento<\/th><td>\$1,800<\/td><td>\$2,700/);
 assert.equal(html.match(/<polyline /g).length,4);
 assert.match(html,/prima nivelada/);
 assert.doesNotMatch(html,/cónyuge|invalidez/i);
});
test('Seguro de Socios usa una narrativa independiente y admite una presentación conceptual',()=>{
 const html=vista({tema:'socios',enfoque:'herencia',estudios:[]},{},{titulo:'Un acuerdo entre socios',frase:'Pongamos por escrito el siguiente paso.'});
 assert.match(html,/su familia hereda su participación/);
 assert.match(html,/HERENCIA Y PATRIMONIO/);
 assert.match(html,/Un acuerdo entre socios/);
 assert.match(html,/Pongamos por escrito el siguiente paso/);
 assert.doesNotMatch(html,/Compare los dos estudios|<polyline|prima nivelada/);
});

test('Selecciona la etapa sin atribuir cierres mexicanos al fallecimiento e identifica la deducción condicionada',async()=>{
 const {cargar}=require('../hombre-clave/modelo.cjs');
 const modelo=await cargar([],{tema:'clave',enfoque:'sucesion',etapa:'crecimiento'});
 const html=vista(modelo);
 assert.match(html,/2 · Grow-up/);
 assert.doesNotMatch(html,/1 · Start-up|3 · Scale-up|contador/);
 assert.match(html,/hasta el 100% si el plan cumple/);
 assert.match(html,/Daniel Marcos<\/b> es empresario[\s\S]*Esta es la etapa que corresponde/);
 assert.match(html,/Venta o sucesión/);
 assert.doesNotMatch(html,/Noruega|Becker|1\.4 millones|INEGI/);
 await assert.rejects(cargar([],{tema:'clave',enfoque:'sucesion',etapa:'desconocida'}),/Selecciona una etapa/);
});

test('El neto por estudio ajusta el ISR por la reducción estimada de PTU y conserva las primas',()=>{
 const {validarPerfil,calcularNeto}=require('../hombre-clave/neto-fiscal.cjs');
 const perfil=validarPerfil({baseIsr:100,tasaIsr:30,basePtu:100,tasaPtu:10});
 const tabla=[{anio:1,aportacion:20612000},{anio:2,aportacion:0}];
 const {filas,total}=calcularNeto(tabla,perfil);
 assert.deepEqual(filas,[{anio:1,prima:20612000,isr:5565240,ptu:2061200,neto:12985560},
  {anio:2,prima:0,isr:0,ptu:0,neto:0}]);
 assert.equal(total.neto,12985560);
 assert.equal(calcularNeto(tabla,{...perfil,tasaPtu:0}).total.neto,14428400);
 assert.equal(tabla[0].aportacion,20612000);
 assert.throws(()=>validarPerfil({...perfil,tasaPtu:null}),/cuatro porcentajes/);
 assert.throws(()=>validarPerfil({...perfil,tasaPtu:100.01}),/cuatro porcentajes/);
 const estudios=[analizar(ejemplo(200)),analizar(ejemplo(300))];
 const html=vista({tema:'clave',enfoque:'salida',estudios},{},{perfilFiscal:perfil});
 assert.equal(html.match(/aria-label="Desembolso neto por año"/g).length,2);
 assert.match(html,/Desembolso neto del plan<strong>\$1,260/);
 assert.match(html,/Desembolso neto del plan<strong>\$1,890/);
 assert.equal(html.match(/aria-label="Gráfica de la prima y el desembolso neto por año de aportación"/g).length,2);
 assert.match(html,/Beneficio fiscal estimado<strong>\$740/);
 assert.doesNotMatch(vista({tema:'clave',enfoque:'salida',estudios}),/aria-label="Desembolso neto por año"/);
});

test('Acepta Dotal general y aplica textos variables con comentarios escapados',()=>{
 const {textosSugeridos}=require('../hombre-clave/vista.cjs');
 const dotal=ejemplo(200).replace('Técnicos y Dirigentes','Plazo de pago: 10 años');
 const m=analizar(dotal);
 assert.equal(m.tablaValida,true);
 assert.equal(m.tipoEstudio,'Dotal de GNP');
 const modelo={tema:'clave',enfoque:'herencia',estudios:[m]};
 assert.match(textosSugeridos(modelo).titulo,/patrimonio/);
 assert.notEqual(textosSugeridos(modelo).titulo,textosSugeridos({...modelo,enfoque:'sucesion'}).titulo);
 const html=vista(modelo,{}, {titulo:'Título editable',parrafo:'Texto de portada editable',frase:'Cierre editable',comentarios:'Comentario <privado>'});
 for(const texto of ['Título editable','Cierre editable','Comentarios del asesor','Comentario &lt;privado&gt;'])assert.ok(html.includes(texto));
 // El cuerpo de la portada es fijo: un párrafo propio ya no reemplaza el texto curado.
 assert.ok(!html.includes('Texto de portada editable'));
 assert.match(html,/no acredita una póliza de Técnicos y Dirigentes/);
 assert.match(html,/<th>GNP<\/th>/);
 assert.match(html,/<th scope="row">Plan<\/th><td>Dotal<\/td>/);
 assert.doesNotMatch(html,/ILUSTRACIONES GNP|Edad inicial|Tipo de estudio/);
 assert.throws(()=>analizar('GNP\nTrasciende'),/Dotal GNP/);
});

test('Muestra primas, fin de pagos y comparación del neto con el efectivo proyectado',()=>{
 const m=analizar(ejemplo(100));
 m.tabla=[
  {anio:1,edad:55,aportacion:10000,acumulado:10000,efectivo:0,proteccion:100000},
  {anio:2,edad:56,aportacion:11000,acumulado:21000,efectivo:22000,proteccion:100000},
  {anio:3,edad:57,aportacion:0,acumulado:21000,efectivo:30000,proteccion:100000}
 ];
 const modelo={tema:'clave',enfoque:'continuidad',estudios:[m]};
 const normal=vista(modelo);
 assert.match(normal,/aria-label="Primas año por año"/);
 assert.match(normal,/<td>\$110<\/td>\s*<td>\$220<\/td>/);
 assert.match(normal,/class="sin-prima"><th scope="row">3<\/th>\s*<td>\$0<\/td>\s*<td>\$300<\/td>/);
 const fiscal=vista(modelo,{}, {perfilFiscal:{baseIsr:100,tasaIsr:30,basePtu:0,tasaPtu:0}});
 assert.match(fiscal,/aria-label="Desembolso neto por año"/);
 assert.match(fiscal,/<td>\$110<\/td>\s*<td>\$33<\/td><td>\$0<\/td><td>\$33<\/td><td class="neto">\$77<\/td>/);
 assert.match(fiscal,/class="sin-prima"><th scope="row">3<\/th>/);
 assert.doesNotMatch(fiscal,/<th>Variación anual|<th>Prima acumulada/);
 assert.match(fiscal,/Última aportación · Año 2.*En el año 3 la prima es de/);
 assert.match(fiscal,/Efectivo proyectado al vencimiento<strong>\$300/);
 assert.match(fiscal,/Diferencia entre el efectivo y el neto <strong>\$153/);
 assert.match(fiscal,/2\.04 veces.*\+104\.1% sobre el neto/);
 const sinNeto=vista(modelo,{}, {perfilFiscal:{baseIsr:100,tasaIsr:100,basePtu:0,tasaPtu:0}});
 assert.doesNotMatch(sinNeto,/veces<\/strong> el desembolso neto/);
});

test('El calendario anual va en la página 2 y el resumen del plan al final',()=>{
 const {validarPerfil}=require('../hombre-clave/neto-fiscal.cjs');
 const perfil=validarPerfil({baseIsr:100,tasaIsr:30,basePtu:100,tasaPtu:10});
 const html=vista({tema:'clave',enfoque:'salida',estudios:[analizar(ejemplo(200))]},{},{perfilFiscal:perfil});
 const hojas=html.split('<section class="hoja').slice(1);
 assert.match(hojas[1],/Primas y desembolso neto[\s\S]*<b>2\/3<\/b>/);
 assert.match(hojas[2],/Resumen del plan[\s\S]*<b>3\/3<\/b>/);
});

test('La tabla anual muestra el seguro de vida de cada año',()=>{
 const {validarPerfil}=require('../hombre-clave/neto-fiscal.cjs');
 const perfil=validarPerfil({baseIsr:100,tasaIsr:30,basePtu:100,tasaPtu:10});
 const estudio=analizar(ejemplo(200));
 for(const opciones of [{perfilFiscal:perfil},{}]){
  const html=vista({tema:'clave',enfoque:'salida',estudios:[estudio]},{},opciones);
  assert.match(html,/<th>Seguro de vida<\/th>/);
 }
 const html=vista({tema:'clave',enfoque:'salida',estudios:[estudio]},{},{perfilFiscal:perfil});
 const inicio=html.indexOf('class="tabla-fiscal"'),tabla=html.slice(inicio,html.indexOf('</table>',inicio));
 assert.equal((tabla.match(/<tr[^>]*><th scope="row">/g)||[]).length,estudio.tabla.length);
});

test('La portada incluye datos de por qué contar con el seguro y se reduce con textos largos',()=>{
 const corta=vista({tema:'clave',enfoque:'continuidad',estudios:[]});
 assert.match(corta,/¿Por qué es una decisión de negocio y no un gasto\?/);
 assert.match(corta,/84%[\s\S]*16%[\s\S]*81%/);
 assert.doesNotMatch(corta,/New York/);
 assert.match(corta,/no sustituye el plan de sucesión/);
 const larga=vista({tema:'socios',enfoque:'continuidad',estudios:[]},{},{comentarios:'c'.repeat(320)});
 assert.match(larga,/¿Por qué es una decisión de negocio/);
 assert.doesNotMatch(larga,/no sustituye el convenio/);

});

test('Cada tema y enfoque tiene cuatro títulos probados y Socios usa su propia portada',()=>{
 const {TITULOS,textosSugeridos}=require('../hombre-clave/vista.cjs');
 for(const tema of ['clave','socios'])for(const enfoque of ['continuidad','sucesion','herencia','salida']){
  const t=TITULOS[tema][enfoque];
  assert.equal(t.length,4);
  assert.equal(new Set(t).size,4);
  for(const x of t)assert.ok(x.length<=70,x);
  assert.equal(textosSugeridos({tema,enfoque}).titulo,t[0]);
 }
 const socios=vista({tema:'socios',enfoque:'salida',estudios:[]});
 assert.match(socios,/¿Qué pasaría con la sociedad si uno de ustedes faltara\?/);
 assert.match(socios,/a qué precio y con qué dinero se compraría su parte/);
 assert.match(socios,/no sustituye el convenio/);
 assert.doesNotMatch(socios,/¿Podría seguir operando la empresa si usted faltara/);
 const clave=vista({tema:'clave',enfoque:'salida',estudios:[]});
 assert.match(clave,/¿Podría seguir operando la empresa si usted faltara/);
 assert.doesNotMatch(clave,/¿Qué pasaría con la sociedad/);
});

test('Redacta el comentario del asesor con IA a partir de sus notas, dentro de 320 caracteres',async()=>{
 const {redactarComentario}=require('../retiro/redaccion.cjs');
 const env={OPENAI_API_KEY:'k'};
 let pedido;
 const responder=texto=>async(url,op)=>{pedido=JSON.parse(op.body);return {ok:true,json:async()=>({status:'completed',output:[{type:'message',content:[{type:'output_text',text:JSON.stringify({comentario:texto})}]}]})};};
 const r=await redactarComentario({modelo:{},nombreEnfoque:'Hombre Clave · Continuidad de la empresa',notas:'Trátelo de usted. Don Rafael atiende a sus tres clientes principales.',env,solicitar:responder('Don Rafael, hoy sus tres clientes principales dependen de usted. Preparemos quién los atendería y con qué recursos.')});
 assert.match(r.comentario,/Don Rafael/);
 assert.match(pedido.instructions,/máximo 320 caracteres/);
 await assert.rejects(redactarComentario({modelo:{},nombreEnfoque:'x',notas:'Notas suficientes',env,solicitar:responder('Le garantizamos rendimientos')}),/no cumplió/);
 await assert.rejects(redactarComentario({modelo:{},nombreEnfoque:'x',notas:'corto',env,solicitar:responder('x')}),/entre 10 y 3000/);
 await assert.rejects(redactarComentario({modelo:{},nombreEnfoque:'x',notas:'Notas suficientes',env:{},solicitar:responder('x')}),/OPENAI_API_KEY/);
});

test('Cada enfoque ofrece tres textos de portada fijos y se respeta la opción elegida',()=>{
 const {PORTADAS,textosSugeridos}=require('../hombre-clave/vista.cjs');
 for(const tema of ['clave','socios'])for(const enfoque of ['continuidad','sucesion','herencia','salida']){
  const lista=PORTADAS[tema][enfoque];
  assert.equal(lista.length,3);
  assert.equal(new Set(lista).size,3);
  for(const t of lista)assert.ok(t.length>=180&&t.length<=300,tema+' '+enfoque+' '+t.length);
  assert.deepEqual(textosSugeridos({tema,enfoque}).portadas,lista);
  for(const [i,t] of lista.entries())assert.ok(vista({tema,enfoque,estudios:[]},{},{portada:i}).includes(escaparHtml(t)));
 }
 assert.ok(vista({tema:'clave',enfoque:'continuidad',estudios:[]},{},{portada:9}).includes('Una ausencia puede dejar pedidos en pausa'));
});
function escaparHtml(t){return t.replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));}
