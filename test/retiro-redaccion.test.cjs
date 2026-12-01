const test=require('node:test'),assert=require('node:assert/strict');
const {redactar,validarContexto}=require('../retiro/redaccion.cjs');
const modelo={campos:{cliente:{valor:'Luz Apellido Privado'},ahorro:{valor:'999999999'}},tabla:[{proteccion:123456789}],coberturas:[{tipo:'invalidez',suma:987654321}]};
const opciones={modelo,enfoque:'retiro',contexto:'Quiere viajar y mantener su independencia.',env:{OPENAI_API_KEY:'clave-simulada'}};
const respuesta=datos=>({ok:true,json:async()=>({status:'completed',output:[{type:'message',content:[{type:'output_text',text:JSON.stringify(datos)}]}]})});
const textos={titulo:'Luz, un retiro con espacio para tus proyectos.',parrafo:'Planear tus aportaciones puede ayudarte a dar espacio a los viajes que quieres hacer.',frase:'Demos forma a una propuesta que acompañe tus prioridades y tu manera de vivir.'};
test('Redacción envía únicamente primer nombre, enfoque y contexto; devuelve textos sin modificar el plan',async()=>{
 const antes=JSON.stringify(modelo);let peticion;
 const out=await redactar({...opciones,solicitar:async(url,opts)=>{peticion={url,opts,body:JSON.parse(opts.body)};return respuesta(textos);}});
 assert.deepEqual(out,textos);assert.equal(peticion.url,'https://api.openai.com/v1/responses');assert.equal(peticion.body.store,false);
 assert.deepEqual(JSON.parse(peticion.body.input),{nombre:'Luz',enfoque:'Retiro personal',contexto:opciones.contexto});assert.doesNotMatch(peticion.body.input,/Apellido|999999999|123456789|987654321/);assert.equal(JSON.stringify(modelo),antes);
});
test('Sin clave o con contexto inválido no llama al proveedor',async()=>{
 let llamadas=0;const solicitar=async()=>{llamadas++;return respuesta(textos);};
 await assert.rejects(redactar({...opciones,env:{},solicitar}),e=>e.status===503&&/OPENAI_API_KEY/.test(e.message));
 for(const contexto of ['',null,'x'.repeat(3001),'hola\x00mundo mundo'])await assert.rejects(redactar({...opciones,contexto,solicitar}),e=>e.status===400);
 await assert.rejects(redactar({...opciones,enfoque:'__proto__',solicitar}),e=>e.status===400);assert.equal(llamadas,0);assert.equal(validarContexto('  Quiere viajar.  '),'Quiere viajar.');
});
test('Rechaza cifras, promesas, HTML, exceso de longitud y salidas incompletas',async()=>{
 for(const datos of [{...textos,titulo:'Luz, obtén $500 garantizados'},{...textos,frase:'Un rendimiento garantizado para ti.'},{...textos,frase:'Recibirás indemnización por invalidez.'},{...textos,titulo:'<script>alert()</script>'},{...textos,frase:'x'.repeat(161)},{...textos,titulo:''},{...textos,parrafo:''},{...textos,parrafo:'x'.repeat(651)},{...textos,parrafo:'La cobertura garantiza $500.'},{...textos,ahorro:999}])await assert.rejects(redactar({...opciones,solicitar:async()=>respuesta(datos)}),e=>e.status===502);
 await assert.rejects(redactar({...opciones,solicitar:async()=>({ok:true,json:async()=>({status:'incomplete',output:[]})})}),e=>e.status===502);
});
test('Errores de proveedor, red y rechazos se comunican sin exponer la clave ni su respuesta interna',async()=>{
 for(const status of [401,403,429,500])await assert.rejects(redactar({...opciones,solicitar:async()=>({ok:false,status})}),e=>{assert.doesNotMatch(e.message,/clave-simulada/);return e.status===(status===429?429:502);});
 await assert.rejects(redactar({...opciones,solicitar:async()=>{throw Error('detalle-interno clave-simulada');}}),e=>e.status===502&&!/detalle-interno|clave-simulada/.test(e.message));
 await assert.rejects(redactar({...opciones,solicitar:async()=>({ok:true,json:async()=>({status:'completed',output:[{type:'message',content:[{type:'refusal',refusal:'motivo'}]}]})})}),e=>e.status===502);
});

test('Distingue el rechazo de la clave, permisos, región y cuota sin revelar la respuesta original',async()=>{
 for(const [status,code,mensaje] of [
  [401,'invalid_api_key',/HTTP 401, clave inválida/],
  [403,'missing_scope',/denegó el acceso \(HTTP 403\)/],
  [403,'unsupported_country_region_territory',/rechazó la región/],
  [429,'insufficient_quota',/alcanzó su cuota/]
 ]){
  const solicitar=async()=>({ok:false,status,json:async()=>({error:{code,message:'contenido-interno clave-simulada'}})});
  await assert.rejects(redactar({...opciones,solicitar}),e=>{
   assert.match(e.message,mensaje);
   assert.doesNotMatch(e.message,/contenido-interno|clave-simulada|missing_scope/);
   return true;
  });
 }
});

test('Redacción usa el contexto completo y admite una portada extensa con trato formal',async()=>{
 const contexto='Trátela de usted. '+('Quiere viajar con su hermana y conservar su independencia. '.repeat(25)).trim();
 const parrafo='Luz, conservar su independencia le permite seguir haciendo espacio para los viajes que quiere compartir con su hermana. Aproveche la oportunidad de darle un lugar a ese proyecto dentro de sus prioridades. Aportar con constancia y revisar el plan conforme cambien sus necesidades puede ayudarle a organizar sus decisiones con calma.';
 const sugerencia={titulo:'Luz, un plan para seguir viajando a su ritmo',parrafo,frase:'Revisemos qué ritmo de aportación encaja con sus planes de viajar con su hermana.'};
 assert.ok(contexto.length>1000 && parrafo.length>260);
 const salida=await redactar({...opciones,contexto,solicitar:async(url,opts)=>{
  const peticion=JSON.parse(opts.body);
  assert.equal(JSON.parse(peticion.input).contexto,contexto);
  assert.match(peticion.instructions,/trato de tú o de usted/);
  assert.equal(peticion.text.format.schema.properties.parrafo.maxLength,650);
  return respuesta(sugerencia);
 }});
 assert.deepEqual(salida,sugerencia);
});

test('Reintenta una sugerencia con cifras y conserva el proyecto, trato y llamada a la acción', async()=>{
 const contexto='Sra. Verónica quiere hacer una obra para su retiro, aportar 10 años y recibir su dinero a los 70. Con entusiasmo y llamada a la acción.';
 const sugerencia={
  titulo:'Sra. Verónica, haga espacio para el proyecto que imagina para su retiro',
  parrafo:'Sra. Verónica, su proyecto merece un lugar en sus planes de retiro. Aportar con constancia durante la etapa de ahorro puede ayudarle a avanzar con claridad y revisar sus opciones conforme se acerque el momento de ponerlo en marcha.',
  frase:'Demos el primer paso. Revisemos qué ritmo de aportación le permite avanzar hacia ese proyecto.'
 };
 const peticiones=[];
 const salida=await redactar({...opciones,contexto,solicitar:async(url,opts)=>{
  const datos=JSON.parse(opts.body);
  peticiones.push(datos);
  return respuesta(peticiones.length===1?{...sugerencia,parrafo:'Aporte durante 10 años y cumpla su meta a los 70.'}:sugerencia);
 }});
 assert.deepEqual(salida,sugerencia);
 assert.equal(peticiones.length,2);
 assert.equal(peticiones[0].input,peticiones[1].input);
 assert.match(peticiones[0].instructions,/«Sra\.»/);
 assert.match(peticiones[1].instructions,/Redacta una nueva versión/);
});

test('PPR comparte la redacción personalizada y reintenta si recibe una promesa fiscal',async()=>{
 const {redactarPlan}=require('../retiro/redaccion.cjs');
 let intentos=0;
 const salida=await redactarPlan({...opciones,esPpr:true,nombreEnfoque:'Patrimonio',solicitar:async(url,opts)=>{
  const body=JSON.parse(opts.body);
  assert.equal(JSON.parse(body.input).enfoque,'Patrimonio');
  assert.match(body.instructions,/ejercicio fiscal por separado/);
  return respuesta(++intentos===1?{...textos,frase:'Con este plan tendrá una devolución de impuestos.'}:textos);
 }});
 assert.equal(intentos,2);
 assert.deepEqual(salida,textos);
});
