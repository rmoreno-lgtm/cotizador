const test=require('node:test');
const assert=require('node:assert/strict');
const textos=require('./autos-cotizaciones.json');
const {analizar}=require('../autos/modelo.cjs');
const {calificar,recomendar,RENGLONES}=require('../autos/homologacion.cjs');
const {vista}=require('../autos/vista.cjs');

const cot=Object.fromEntries(Object.entries(textos).map(([k,t])=>[k,analizar(t)]));

test('Lee precio, formas de pago y coberturas de GNP, Chubb, AXA y Quálitas',()=>{
 assert.equal(cot.gnp.aseguradora,'gnp');assert.equal(cot.gnp.contado,1383400);
 assert.equal(cot.chubb.contado,1990908);
 assert.deepEqual(cot.chubb.formas.map(f=>[f.nombre,f.total]),[['Contado',1990908],['Semestral',2075306],['Trimestral',2119590]]);
 assert.equal(cot.qualitas.contado,2297580);
 assert.equal(cot.qualitas.formas.find(f=>f.nombre==='Trimestral').total,671192+3*593473);
 assert.equal(cot.axa.contado,1695190);
 assert.equal(cot.axa.formas.find(f=>f.nombre==='Semestral').total,1869623);
 assert.equal(cot.gnp.coberturas.find(c=>/ROBO/.test(c.nombre)).suma,59331000);
 assert.equal(cot.gnp.coberturas.find(c=>/ROBO/.test(c.nombre)).deducible.porcentaje,10);
 assert.equal(cot.qualitas.coberturas.find(c=>/Daños/.test(c.nombre)).deducible.porcentaje,3);
 assert.equal(cot.axa.coberturas.find(c=>/^Daños/.test(c.nombre)).deducible.porcentaje,5);
 assert.match(cot.qualitas.vehiculo,/MAZDA CX5/);
 for(const c of Object.values(cot))assert.equal(c.valida,true,c.nombre+' '+c.incidencias);
 assert.throws(()=>analizar('Cotización de otra compañía sin formato conocido'),/No se reconoció la aseguradora/);
});

test('Homologa coberturas: cristales incluidos en DM para Chubb y Quálitas, RC dividida de Chubb en un renglón',()=>{
 const h=Object.fromEntries(calificar(Object.values(cot)).map(x=>[x.aseguradora,x]));
 assert.equal(h.chubb.celdas.cristales.dentroDe,'dm');
 assert.equal(h.qualitas.celdas.cristales.deducible.porcentaje,20);
 assert.equal(h.gnp.celdas.cristales.dentroDe,undefined);
 // RC Bienes y Personas de Chubb son sublímites dentro de los 3 millones: no se suman.
 assert.deepEqual([h.chubb.celdas.rc.suma,h.chubb.celdas.rc.ocupantes,h.chubb.celdas.rc.total],[300000000,100000000,400000000]);
 assert.equal(h.chubb.celdas.rc.obligatoria,true);
 assert.deepEqual([h.axa.celdas.rc.exceso,h.axa.celdas.rc.total],[300000000,700000000]);
 assert.deepEqual([h.gnp.celdas.rc.total,h.qualitas.celdas.rc.total],[300000000,300000000]);
 assert.equal(h.gnp.celdas.rcExtranjero.incluida,true);
 assert.equal(h.qualitas.celdas.rcExtranjero.incluida,true);
 assert.equal(h.gnp.celdas.conductor.incluida,false);
 assert.equal(h.axa.celdas.conductor.incluida,true);
 assert.equal(h.chubb.renglonesIncluidos,RENGLONES.length);
 assert.deepEqual(h.chubb.otras,['RESPONSABILIDAD CIVIL FAMILIAR']);
 const r=recomendar(Object.values(h),{});
 assert.equal(r.masBarata,'gnp');
 assert.equal(r.mejorCobertura,'axa');
 assert.equal(recomendar(Object.values(h),{gnp:1,axa:5}).recomendada,'axa');
});

test('La presentación pone a GNP primero, marca estrellas y cabe en una hoja de texto acotado',()=>{
 const html=vista({cotizaciones:[cot.qualitas,cot.axa,cot.chubb,cot.gnp]},{},{cliente:'Cliente <prueba>',msi:{gnp:12},servicio:{}});
 const orden=[...html.matchAll(/<th(?: class="reco")?>(GNP|AXA|Chubb|Quálitas)<\/th>/g)].map(m=>m[1]);
 assert.deepEqual(orden,['GNP','AXA','Chubb','Quálitas']);
 assert.match(html,/★ Más barata/);assert.match(html,/★ Mejor cobertura/);
 assert.match(html,/Hasta 12 meses sin intereses/);
 assert.match(html,/Descuentos aplicados:<\/b> <b>GNP<\/b> Cliente integral \$1,512 · Campañas \$1,769/);
 assert.match(html,/Cliente &lt;prueba&gt;/);
 assert.match(html,/Recomendación QUILLUM: GNP/);
 assert.doesNotMatch(html,/Incluido en Daños materiales/);
 assert.doesNotMatch(html,/correo@|AGENTE DE PRUEBA/);
 const una=vista({cotizaciones:[cot.gnp]},{},{});
 assert.match(una,/1 cotización/);
});

test('La estrella de mejor cobertura se puede quitar o asignar',()=>{
 const m={cotizaciones:Object.values(cot)};
 const con=o=>(vista(m,{},{mejorCobertura:o}).match(/★ Mejor cobertura/g)||[]).length;
 assert.equal(con(''),1);
 assert.equal(con('ninguna'),0);
 assert.match(vista(m,{},{mejorCobertura:'gnp'}),/GNP<\/b><\/div>\s*<div class="sellos"><span class="sello barata">★ Más barata<\/span><span class="sello cobertura">★ Mejor cobertura/);
});

test('El archivo se llama con el auto y termina con el nombre del cliente',()=>{
 const {nombreArchivo}=require('../autos/rutas.cjs');
 const m={cotizaciones:Object.values(cot)};
 assert.equal(nombreArchivo(m,'Juan Pérez Núñez'),'Comparativo-QUILLUM-Mazda-CX-5-2025-Juan-Perez-Nunez.pdf');
 assert.equal(nombreArchivo(m,''),'Comparativo-QUILLUM-Mazda-CX-5-2025.pdf');
});
