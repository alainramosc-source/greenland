// Server only. One "Disponible" per stock block, never one per movement.
import {createHash} from 'node:crypto';
import * as XLSX from 'xlsx';
import {parseCustomsNumber} from './customs-number.mjs';

export function customsNumber(raw){
  // Historic Excel uses apostrophes and single or double spaces.
  const key=String(raw).trim().replace(/^'/,'').trim();
  return parseCustomsNumber(key.replace(/^(\d{2}) {1,2}(\d{2}) {1,2}(\d{4}) {1,2}(\d{7})$/,'$1$2$3$4')).number;
}

export function parseCustomsReport(bytes,officeCodes=new Map()){
  const book=XLSX.read(bytes,{type:'buffer',cellFormula:true});
  if(book.SheetNames.length!==1 || book.SheetNames[0]!=='Pedimentos')
    throw Error('Se requiere el reporte Pedimentos sin formato');
  const sheet=book.Sheets.Pedimentos;
  const range=XLSX.utils.decode_range(sheet['!ref']||'A1');
  if(range.e.r>=65536||range.e.c>=64)throw Error('Dimensiones fuera de rango');
  if(Object.values(sheet).some(cell=>cell?.f)) throw Error('No se admiten fórmulas');
  const rows=XLSX.utils.sheet_to_json(sheet,{header:1,blankrows:false});
  const pairs=new Map(),blocks=[],officeIssues=[];
  let sku,rawCode,block;
  function finish(){
    if(!block)return;
    const {number,code,qty,net,warehouse,unit}=block;
    if(!warehouse||!unit||qty!==net||!Number.isSafeInteger(qty)||qty<0)
      throw Error('Saldo o almacén sin conciliar en bloque '+(blocks.length+1));
    block.office=number.slice(2,4);
    const label=block.officeLabel??'';
    const reported=/^\d{2}$/.test(label)?label:officeCodes.get(label);
    if(reported!==block.office)officeIssues.push({number,code,warehouse,label,expected:block.office,
      reported:reported??null,reason:reported?'office_mismatch':'office_unverified'});
    blocks.push(block);
    const key=JSON.stringify([number,code]);
    const pair=pairs.get(key)??{number,code,qty:0,unit,purchased:0};
    pair.purchased+=block.purchased;
    if(pair.unit!==unit)throw Error('Unidades incompatibles');
    pair.qty+=qty;
    if(!Number.isSafeInteger(pair.qty))throw Error('Cantidad fuera de rango');
    pairs.set(key,pair);
    block=null;
  }
  for(const r of rows){
    if(r[0]==='Producto:'){finish();rawCode=String(r[1]??'');sku=rawCode.trim().toUpperCase();continue}
    if(r[0]==='Pedimento:'){
      finish();
      if(!sku)throw Error('Producto ausente');
      block={number:customsNumber(r[1]),raw:String(r[1]),code:sku,rawCode,net:0,purchased:0};
      continue;
    }
    if(String(r[0]).trim()==='Agencia aduanal:'&&block){
      block.officeLabel=String(r[1]??'').trim();continue;
    }
    if(r[2]==='Disponible:'){
      if(!block||Object.hasOwn(block,'qty'))throw Error('Disponible sin bloque único');
      block.qty=r[3];continue;
    }
    for(const [i,sign] of [[6,1],[15,-1]]){
      if(r[i]==null||r[i]===''||r[i]==='Fecha')continue;
      if(!block||!Number.isSafeInteger(r[i])||r[i]<0)throw Error('Movimiento no reconocido');
      const warehouse=String(r[i-1]??'').trim(),unit=String(r[i+2]??'').trim();
      if(!warehouse||!unit||(block.warehouse&&block.warehouse!==warehouse)||(block.unit&&block.unit!==unit))
        throw Error('Revisar almacén y unidad');
      Object.assign(block,{warehouse,unit,net:block.net+sign*r[i]});
      if(sign===1 && String(r[i-2]).trim()==='Compras Inventario')block.purchased+=r[i];
    }
  }
  finish();
  if(!blocks.length)throw Error('Reporte vacío');
  return {companyLabel:rows[0]?.[8],sha256:createHash('sha256').update(bytes).digest('hex'),blocks,pairs:[...pairs.values()],officeIssues};
}
