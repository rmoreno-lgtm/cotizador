// Lectura de cotizaciones de autos de GNP, Chubb, AXA y Quálitas (PDF con texto).
// Cada lector devuelve: aseguradora, vehículo, paquete, precios (contado y formas de pago) y
// la lista de coberturas tal como las nombra la aseguradora. La homologación va aparte.
const {PDFParse}=require('pdf-parse');
const crypto=require('node:crypto');

const ASEGURADORAS={
 gnp:{nombre:'GNP',color:'#ff6a13'},
 chubb:{nombre:'Chubb',color:'#1d1d1b'},
 axa:{nombre:'AXA',color:'#00008f'},
 qualitas:{nombre:'Quálitas',color:'#7a1f6e'}
};

const dinero=v=>{
 if(v===undefined||v===null)return null;
 const n=Number(String(v).replace(/[^\d.]/g,''));
 return Number.isFinite(n)&&/\d/.test(String(v))?Math.round(n*100):null; // centavos
};
const porcentaje=v=>{const m=/(\d+(?:\.\d+)?)\s*%/.exec(String(v||''));return m?Number(m[1]):null;};
const limpiar=t=>String(t||'').replace(/\s+/g,' ').trim();

function detectar(texto){
 if(/Cotizaci[oó]n Seguro de Autos GNP/i.test(texto))return 'gnp';
 if(/Chubb Seguros M[eé]xico/i.test(texto))return 'chubb';
 if(/AXA Seguros/i.test(texto))return 'axa';
 if(/Qu[aá]litas|COTIZACION DE SEGURO DE AUTOMOVILES/i.test(texto))return 'qualitas';
 return null;
}

// Separa cada renglón de cobertura en nombre, suma asegurada y deducible.
function cobertura(nombre,suma,deducible){
 const amparada=/AMPARAD/i.test(suma||'');
 const s=amparada?null:dinero(suma);
 let ded=null;
 if(deducible&&!/NO APLICA|POR EVENTO|^-$/i.test(deducible)){
  const p=porcentaje(deducible);
  ded=p!==null?{porcentaje:p}:(dinero(deducible)!==null?{monto:dinero(deducible)}:null);
 }
 if(ded?.monto&&s)ded.porcentaje=Math.round(ded.monto/s*1000)/10;
 return {nombre:limpiar(nombre).replace(/\s*\*$/,''),suma:s,amparada:amparada||s!==null,deducible:ded};
}

function leerGnp(texto){
 const bloque=limpiar((texto.split(/DETALLE DE COBERTURAS/i)[1]||'').split(/BENEFICIOS/i)[0]);
 const coberturas=[];
 const re=/([A-ZÁÉÍÓÚÑ][A-ZÁÉÍÓÚÑ ]+?)\s+(\$\s?[\d,]+(?:\.\d+)?|AMPARADA)\s+(\$\s?[\d,]+(?:\.\d+)?|\d+(?:\.\d+)?%|No aplica|-)/g;
 for(const m of bloque.matchAll(re))coberturas.push(cobertura(m[1],m[2],m[3]));
 // El certificado de RC en EUA y Canadá viene como beneficio (con espacios intercalados en el PDF).
 const plano=texto.replace(/\s+/g,'');
 if(/Responsabilidad?Civil?enEUAyCanad/i.test(plano)||/EUAyCanad/i.test(plano))
  coberturas.push({nombre:'Responsabilidad Civil en EUA y Canadá (beneficio GNP)',suma:null,amparada:true,deducible:null});
 const pagos=/(\d+)\s+pagos?\s+de\s+\$\s?([\d,]+(?:\.\d+)?)\s+\$\s?([\d,]+(?:\.\d+)?)/i.exec(texto);
 const forma=/Forma de pago\s+(\w+)/i.exec(texto)?.[1]||'Anual';
 const total=pagos?dinero(pagos[3]):null;
 const formas=[{nombre:forma==='Anual'?'Contado':forma,total,primerPago:pagos?dinero(pagos[2]):total,pagos:pagos?Number(pagos[1]):1}];
 // Descuentos de la tabla "Descuento Aplicado" (cliente integral, campañas, buen uso, etc.).
 const bloqueDesc=/Descuento Aplicado[^\n]*\n([\s\S]*?)(?:\n--|DATOS GENERALES|DETALLE DE COBERTURAS|$)/i.exec(texto)?.[1]||'';
 const descuentos=bloqueDesc.split('\n').map(l=>l.replace(/^\s*(Amplia|Limitada|B[aá]sica|Plus|Premium|Esencial)\s+/i,'').replace(/\s+\d+\s+pagos?\s+de[\s\S]*$/i,''))
  .map(l=>/^([A-Za-zÁÉÍÓÚÑáéíóúñ][^$\t\d]*?)\s+\$\s?([\d,]+(?:\.\d+)?)\s*$/.exec(l.trim()))
  .filter(m=>m&&!/prima|total|pago/i.test(m[1])).map(m=>({nombre:m[1].trim(),monto:dinero(m[2])}));
 const vehiculo=/Datos del veh[ií]culo\s*\n.*?\t\s*([^\n]+)/i.exec(texto)?.[1]||'';
 const modelo=/\n(?:SUV|[A-ZÁÉÍÓÚ][\wÁÉÍÓÚ ]*)\s*\t[^\n]*?\t\s*(\d{4})\s*\t/.exec(texto)?.[1]||'';
 const vigencia=/vigencia de (\d+) d[ií]as/i.exec(texto)?.[1];
 return {paquete:/\n\s*(Amplia|Limitada|B[aá]sica)\b/i.exec(texto)?.[1]||'Amplia',vehiculo:limpiar(vehiculo.replace(/^[^,]+,\s*/,'')),modelo,
  codigoPostal:/\n(\d{5})\s*\t/.exec(texto)?.[1]||'',folio:/Folio de cotizaci[oó]n:\s*(\S+)/i.exec(texto)?.[1]||'',
  contado:total,formas,descuentos,coberturas,vigenciaDias:vigencia?Number(vigencia):null};
}

function lineasCoberturas(texto,inicio,fin){
 const desde=texto.search(inicio);
 const resto=desde>=0?texto.slice(desde):texto;
 const hasta=resto.search(fin);
 return (hasta>0?resto.slice(0,hasta):resto).split('\n').map(l=>l.replace(/\t/g,' ').trim()).filter(Boolean);
}

function leerChubb(texto){
 const coberturas=[];
 const re=/^([A-ZÁÉÍÓÚÑ][A-ZÁÉÍÓÚÑ .*]+?)\s+(?:E\)\s*)?([\d,]+\.\d{2}|AMPARADA)\s*(?:A\)\s*)?(\d+(?:\.\d+)?\s?%|NO APLICA)?/;
 for(const linea of texto.split('\n').map(l=>l.replace(/\t/g,' ').trim())){
  const m=re.exec(linea);
  if(m&&!/^(PRIMA|I\.V\.A|GASTOS DE EXPEDICI)/i.test(m[1]))coberturas.push(cobertura(m[1],m[2],m[3]));
 }
 const totalPagina1=/([\d,]+\.\d{2})\s*\n\s*p[aá]gina 1 de 2/i.exec(texto)?.[1];
 const formas=[];
 const enc=/Contado \(Recargos[^\n]*\n\s*\$\s?([\d,]+\.\d{2})\s+\$\s?([\d,]+\.\d{2})\s+\$\s?([\d,]+\.\d{2})\s*\n\s*\$\s?([\d,]+\.\d{2})\s+\$\s?([\d,]+\.\d{2})\s*\n\s*\$\s?([\d,]+\.\d{2})\s+\$\s?([\d,]+\.\d{2})/i.exec(texto);
 const contado=dinero(totalPagina1)||(enc?dinero(enc[1]):null);
 formas.push({nombre:'Contado',total:contado,primerPago:contado,pagos:1});
 if(enc){
  formas.push({nombre:'Semestral',total:dinero(enc[2]),primerPago:dinero(enc[4]),subsecuente:dinero(enc[6]),pagos:2});
  formas.push({nombre:'Trimestral',total:dinero(enc[3]),primerPago:dinero(enc[5]),subsecuente:dinero(enc[7]),pagos:4});
 }
 const vigencia=/vigencia hasta el ([^,]+?), a partir/i.exec(texto)?.[1];
 return {paquete:/\n\s*(AMPLIA|LIMITADA|B[AÁ]SICA)\s+\d/i.exec(texto)?.[1]||'Amplia',
  vehiculo:limpiar((/\n(?!AMPLIA|LIMITADA|B[AÁ]SICA)([A-Z][A-Z-]+)\s*\t\s*\d{1,2}\s*\n/.exec(texto)?.[1]||'')+' '+(/\n(CX[^\n]+|[A-Z0-9-]+ [A-Z0-9 -]+AUT[^\n]*)\n/.exec(texto)?.[1]||'')),modelo:/\n(\d{4})\n/.exec(texto)?.[1]||'',
  folio:/Cotizaci[oó]n:\s*(\d+)/i.exec(texto)?.[1]||'',valor:/E\)\s*Valor Convenido/i.test(texto)?'Valor convenido':'',
  contado,formas,descuentos:[],coberturas,vigenciaTexto:vigencia||''};
}

function leerQualitas(texto){
 const coberturas=[];
 const lineas=lineasCoberturas(texto,/RIESGO\s+SUMA ASEGURADA/i,/Para RC en el extranjero|FORMA DE PAGO/i).slice(1);
 const re=/^(.+?)\s+(\$\s?[\d,]+\.\d{2}|AMPARADO)\s*(\d+(?:\.\d+)?\s?%|POR EVENTO)?/i;
 for(const l of lineas){const m=re.exec(l);if(m)coberturas.push(cobertura(m[1],m[2],m[3]));}
 if(/RC en el extranjero/i.test(texto))coberturas.push({nombre:'Responsabilidad Civil en el extranjero (certificado Quálitas)',suma:null,amparada:true,deducible:null});
 const contado=dinero(/\bCONTADO\s+([\d,]+\.\d{2})/.exec(texto)?.[1]);
 const formas=[{nombre:'Contado',total:contado,primerPago:contado,pagos:1}];
 const sem=/SEMESTRAL\s+([\d,]+\.\d{2})\s+([\d,]+\.\d{2})/.exec(texto);
 if(sem)formas.push({nombre:'Semestral',total:dinero(sem[1])+dinero(sem[2]),primerPago:dinero(sem[1]),subsecuente:dinero(sem[2]),pagos:2});
 const tri=/TRIMESTRAL\s+([\d,]+\.\d{2})\s+([\d,]+\.\d{2})/.exec(texto);
 if(tri)formas.push({nombre:'Trimestral',total:dinero(tri[1])+3*dinero(tri[2]),primerPago:dinero(tri[1]),subsecuente:dinero(tri[2]),pagos:4});
 const vig=/validez de (\d+) d[ií]as/i.exec(texto)?.[1];
 return {paquete:/\d{6,}\s+(AMPLIA|LIMITADA|B[AÁ]SICA)/i.exec(texto)?.[1]||'Amplia',
  vehiculo:limpiar(/\n\d{4,6}[ \t]+([^\n]+)\n/.exec(texto)?.[1]||'').replace(/,\s*\d+\s*OCUP$/i,''),modelo:/IMPORTADOS?\s+(\d{4})|\s(20\d{2})\s+\d\s*\n/.exec(texto)?.slice(1).find(Boolean)||'',
  folio:/\n(\d{8,})\s+(?:AMPLIA|LIMITADA)/i.exec(texto)?.[1]||'',contado,formas,descuentos:[],coberturas,vigenciaDias:vig?Number(vig):null};
}

function leerAxa(texto){
 const coberturas=[];
 const lineas=lineasCoberturas(texto,/Coberturas\s+Suma asegurada/i,/Observaciones/i).slice(1);
 const re=/^(.+?)\s+([\d,]+\.\d{2}|Amparada)\s*(\d+(?:\.\d+)?\s?%|[\d,]+\.\d{2})?\s*$/i;
 for(const l of lineas){const m=re.exec(l);if(m)coberturas.push(cobertura(m[1],m[2],m[3]));}
 const contado=dinero(/Prima total anual:\s*([\d,]+\.\d{2})/i.exec(texto)?.[1]);
 const formas=[{nombre:'Contado',total:contado,primerPago:contado,pagos:1}];
 const sem=/Semestral:\s*([\d,]+\.\d{2})\s+1er\s*Pago:\s*([\d,]+\.\d{2})\s+Pago semestral:\s*([\d,]+\.\d{2})/i.exec(texto);
 if(sem)formas.push({nombre:'Semestral',total:dinero(sem[1]),primerPago:dinero(sem[2]),subsecuente:dinero(sem[3]),pagos:2});
 const tri=/Trimestral:\s*([\d,]+\.\d{2})\s+1er\s*Pago:\s*([\d,]+\.\d{2})\s+Pago trimestral:\s*([\d,]+\.\d{2})/i.exec(texto);
 if(tri)formas.push({nombre:'Trimestral',total:dinero(tri[1]),primerPago:dinero(tri[2]),subsecuente:dinero(tri[3]),pagos:4});
 const marca=/Marca:\s*(\S+)/i.exec(texto)?.[1]||'';
 const vig=/vigencia de (\d+) d[ií]as/i.exec(texto)?.[1];
 return {paquete:/Tipo de plan:\s*(\w+)/i.exec(texto)?.[1]||'Amplia',vehiculo:limpiar((marca?marca+' ':'')+(/Descripci[oó]n:\s*([^\n]+)/i.exec(texto)?.[1]||'')),
  modelo:/Modelo:\s*(\d{4})/i.exec(texto)?.[1]||'',folio:/Folio de cotizaci[oó]n:\s*(\S+)/i.exec(texto)?.[1]||'',
  contado,formas,descuentos:[],coberturas,vigenciaDias:vig?Number(vig):null};
}

const LECTORES={gnp:leerGnp,chubb:leerChubb,axa:leerAxa,qualitas:leerQualitas};

function analizar(texto){
 const clave=detectar(texto);
 if(!clave)throw Error('No se reconoció la aseguradora. Por ahora se leen cotizaciones de GNP, Chubb, AXA y Quálitas.');
 const datos=LECTORES[clave](texto);
 const incidencias=[];
 if(!datos.contado)incidencias.push('No se encontró la prima total de contado.');
 if(!datos.coberturas.length)incidencias.push('No se encontraron coberturas.');
 if(!datos.coberturas.some(c=>/DA[ÑN]OS MATERIALES/i.test(c.nombre)))incidencias.push('No se encontró Daños materiales: revisa que el paquete sea Amplia.');
 return {aseguradora:clave,...ASEGURADORAS[clave],...datos,incidencias,valida:!!datos.contado&&datos.coberturas.length>0};
}

async function leer(buffer){
 if(!Buffer.isBuffer(buffer)||buffer.subarray(0,5).toString()!=='%PDF-')throw Error('Carga cotizaciones en PDF.');
 const parser=new PDFParse({data:buffer});
 try{
  const info=await parser.getInfo();
  if(info.total>8)throw Error('Cada cotización admite hasta 8 páginas.');
  const {text}=await parser.getText();
  if(text.replace(/\s/g,'').length<200)throw Error('La cotización no tiene texto legible (¿es un escaneo?).');
  return {...analizar(text),sha256:crypto.createHash('sha256').update(buffer).digest('hex')};
 }finally{await parser.destroy();}
}

module.exports={ASEGURADORAS,analizar,leer,detectar,dinero};
