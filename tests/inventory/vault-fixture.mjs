export const firm='TST250101AAA';
export const uuid='12345678-1234-4123-8123-000000000001';
export const xml=(type='I',extra='',id=uuid)=>Buffer.from(`<c:Comprobante xmlns:c="http://www.sat.gob.mx/cfd/4" Version="4.0" Fecha="2026-10-04T09:10:00" TipoDeComprobante="${type}" Moneda="MXN" SubTotal="100.10" Total="116.12">
<c:Emisor Rfc="${firm}"/><c:Receptor Rfc="XAXX010101000"/>
<c:Conceptos><c:Concepto Cantidad="1" ValorUnitario="100.10" Importe="100.10"><c:InformacionAduanera NumeroPedimento="26  16  3904  6000001"/></c:Concepto></c:Conceptos>
<c:Impuestos TotalImpuestosTrasladados="16.02"><c:Traslados><c:Traslado Impuesto="002" Base="100.10" Importe="16.02" TasaOCuota="0.16"/></c:Traslados></c:Impuestos>
<c:Complemento>${extra}<t:TimbreFiscalDigital xmlns:t="http://www.sat.gob.mx/TimbreFiscalDigital" UUID="${id}" FechaTimbrado="2026-10-04T09:10:03"/></c:Complemento></c:Comprobante>`);
