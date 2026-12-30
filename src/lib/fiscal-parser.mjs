import { SaxesParser } from 'saxes';
import { createHash } from 'node:crypto';
import { crc32 } from 'node:zlib';
import { fromBufferPromise } from 'yauzl';
import { FISCAL_VAULT_LIMITS as limits } from './accounting-fiscal-vault.mjs';

const sat = 'http://www.sat.gob.mx/';
export const uuidPattern = /^[\da-f]{8}-(?:[\da-f]{4}-){3}[\da-f]{12}$/i;
const hash = buffer => createHash('sha256').update(buffer).digest('hex');
class Invalid extends Error {}
function check(ok, message='Estructura CFDI inválida') {
  if (!ok) throw new Invalid(message);
}
function uuid(value) {
  check(uuidPattern.test(value),'UUID inválido');
  return value.toUpperCase();
}
function decimal(v) {
  check(/^\d{1,18}(?:\.\d{1,10})?$/.test(v),'Importe inválido');
  return v;
}
function date(v) {
  check(/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d$/.test(v) && Number.isFinite(Date.parse(v+'Z')) &&
    new Date(v+'Z').toISOString().slice(0,19)===v,'Fecha inválida');
  return v;
}
function tree(buffer) {
  let root, count=0;
  const stack=[];
  const parser=new SaxesParser({xmlns:true});
  parser.on('doctype',()=>check(false,'DTD no permitido'));
  parser.on('opentag',tag=>{
    check(++count<=20000 && stack.length<48,'XML demasiado complejo');
    const node={name:tag.local,uri:tag.uri,a:Object.create(null),children:[]};
    for(const attr of Object.values(tag.attributes)) if(!attr.uri) node.a[attr.local]=attr.value;
    if(stack.length) stack.at(-1).children.push(node);
    else root=node;
    stack.push(node);
  });
  parser.on('closetag',()=>stack.pop());
  try { parser.write(new TextDecoder('utf-8',{fatal:true}).decode(buffer)).close(); }
  catch(e){ if(e instanceof Invalid) throw e; throw new Invalid('XML inválido o codificación distinta de UTF-8'); }
  return root;
}
const many=(n,name,uri=n?.uri)=>n?.children.filter(c=>c.name===name && c.uri===uri)??[];
function one(n,name,uri,required=true) {
  const found=many(n,name,uri);
  check(found.length===1 || (!required && found.length===0),'Nodo ausente o repetido: '+name);
  return found[0];
}
function taxes(node,s='') {
  return ['Traslado','Retencion'].flatMap((kind,i)=>
    many(one(node,(i?'Retenciones':'Traslados')+s,undefined,false),kind+s).map(({a})=>{
      const tax=a['Impuesto'+s];
      return {kind:i?'withheld':'transferred', tax:({'001':'ISR','002':'IVA','003':'IEPS'})[tax]??tax,
        base:a['Base'+s],rate:a['TasaOCuota'+s],factor:a['TipoFactor'+s],amount:a['Importe'+s]};
    }));
}
export function parseFiscalXml(buffer,company) {
  const root=tree(buffer);
  const a=root.a;
  check(root.name==='Comprobante' && (a.Version==='4.0' && root.uri===sat+'cfd/4' ||
    a.Version==='3.3' && root.uri===sat+'cfd/3'),'Se requiere CFDI 4.0 o 3.3');
  const issuer=one(root,'Emisor').a, receiver=one(root,'Receptor').a;
  check([issuer,receiver].every(x=>/^[A-ZÑ&]{3,4}\d{6}[A-Z0-9]{3}$/.test(x.Rfc)),'RFC inválido');
  check(company && [issuer.Rfc,receiver.Rfc].includes(company),'El RFC de la empresa no participa');
  const containers=many(root,'Complemento');
  check(containers.length>0,'Falta Complemento');
  check(a.Version==='3.3' || containers.length===1,'CFDI 4.0 con múltiples nodos Complemento');
  const complement={children:containers.flatMap(node=>node.children)};
  const stamp=one(complement,'TimbreFiscalDigital',sat+'TimbreFiscalDigital').a;
  const type=a.TipoDeComprobante;
  check(['I','E','T','N','P'].includes(type) && /^[A-Z]{3}$/.test(a.Moneda));
  const tax=one(root,'Impuestos',undefined,false);
  const header={uuid:uuid(stamp.UUID),version:a.Version,type,issued_at:date(a.Fecha),stamped_at:date(stamp.FechaTimbrado),
    direction:issuer.Rfc===company?'issued':'received',issuer_rfc:issuer.Rfc,receiver_rfc:receiver.Rfc,
    issuer_name:issuer.Nombre,receiver_name:receiver.Nombre,series:a.Serie,folio:a.Folio,
    payment_method:a.MetodoPago,payment_form:a.FormaPago,currency:a.Moneda,exchange_rate:a.TipoCambio,
    subtotal:decimal(a.SubTotal),total:decimal(a.Total),discount:decimal(a.Descuento??'0'),
    tax_transferred:decimal(tax?.a.TotalImpuestosTrasladados??'0'),tax_withheld:decimal(tax?.a.TotalImpuestosRetenidos??'0'),
    sat_status:'unverified',sha256:hash(buffer)};
  const concepts=many(one(root,'Conceptos'),'Concepto').map(c=>({
    sku:c.a.NoIdentificacion,product_key:c.a.ClaveProdServ,unit_key:c.a.ClaveUnidad,description:c.a.Descripcion,qty:decimal(c.a.Cantidad),
    unit_price:decimal(c.a.ValorUnitario),amount:decimal(c.a.Importe),taxes:taxes(one(c,'Impuestos',undefined,false)),
    pedimentos:[c,...many(c,'Parte')].flatMap(p=>many(p,'InformacionAduanera').map(x=>x.a.NumeroPedimento?.trim())).filter(Boolean)
  }));
  check(concepts.length>0,'Faltan conceptos');
  const related=many(root,'CfdiRelacionados').flatMap(g=>many(g,'CfdiRelacionado').map(c=>({type:g.a.TipoRelacion,uuid:uuid(c.a.UUID)})));
  const complements={};
  if(type==='P'){
    const payments=one(complement,'Pagos',sat+(a.Version==='4.0'?'Pagos20':'Pagos'));
    complements.payments=many(payments,'Pago').map(p=>({
      payment_date:date(p.a.FechaPago),payment_form:p.a.FormaDePagoP,currency:p.a.MonedaP,amount:decimal(p.a.Monto),
      exchange_rate:p.a.TipoCambioP,documents:many(p,'DoctoRelacionado').map(d=>({
        related_uuid:uuid(d.a.IdDocumento),currency:d.a.MonedaDR,installment:d.a.NumParcialidad,
        prev_balance:d.a.ImpSaldoAnt,paid_amount:d.a.ImpPagado,remaining_balance:d.a.ImpSaldoInsoluto,
        equivalence:d.a.EquivalenciaDR,taxes:taxes(one(d,'ImpuestosDR',undefined,false),'DR')
      }))
    }));
    check(complements.payments.length && complements.payments.every(p=>p.documents.length),'REP sin documentos');
  }
  if(type==='N') complements.payroll=one(complement,'Nomina',sat+'nomina12').a;
  return {header,concepts,taxes:taxes(tax),related,complements};
}

export async function prepareFiscalBatch(files,company) {
  const rows=[];
  let remaining=limits.maxUncompressedBytes;
  const append=(filename,bytes)=>{
    check(rows.length<limits.maxFilesPerBatch,'Máximo 500 documentos');
    check(bytes.length<=limits.maxSingleFileBytes && bytes.length<=remaining,'Límite descomprimido excedido');
    remaining-=bytes.length;
    check(filename.length<=255 && !/[\x00-\x1f]/.test(filename),'Nombre inválido');
    try{
      check(/\.xml$/i.test(filename),'Solo se admite XML dentro del ZIP');
      const detail=parseFiscalXml(bytes,company);
      rows.push({filename,detail,xml:bytes.toString('base64')});
    }catch(e){
      if(!(e instanceof Invalid)) throw e;
      rows.push({filename,reason:e.message});
    }
  };
  const manifest=[];
  for(const f of files){
    const raw=Buffer.from(await f.arrayBuffer());
    manifest.push([f.name,hash(raw)]);
    if(!/\.zip$/i.test(f.name)){ append(f.name,raw); continue; }
    const zip=await fromBufferPromise(raw,{strictFileNames:true,validateEntrySizes:true});
    try{
      check(zip.entryCount<=1000,'Demasiadas entradas ZIP');
      for await(const entry of zip.eachEntry()){
        if(entry.fileName.endsWith('/')) continue;
        check(!entry.isEncrypted() && !/\.zip$/i.test(entry.fileName),'ZIP cifrado o anidado');
        check(entry.uncompressedSize<=Math.min(remaining,limits.maxSingleFileBytes),'XML o lote demasiado grande');
        const stream=await zip.openReadStreamPromise(entry);
        const chunks=[];
        let size=0;
        for await(const chunk of stream){
          size+=chunk.length;
          check(size<=Math.min(entry.uncompressedSize,remaining,limits.maxSingleFileBytes),'Tamaño inválido');
          chunks.push(chunk);
        }
        const bytes=Buffer.concat(chunks);
        check(size===entry.uncompressedSize && crc32(bytes)===entry.crc32,'ZIP dañado');
        append(f.name+'/'+entry.fileName,bytes);
      }
    }finally{zip.close();}
  }
  check(rows.length,'Sin documentos');
  return {rows,manifest:hash(JSON.stringify(manifest))};
}
