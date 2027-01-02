# Greenland · Facturación TEST · 1 de enero de 2027

Alain y Codex · Evidencia de las pruebas en Preview, comprobantes y registros de greenland-test.

## Decisión operativa de Alain

En Mostrador individual, tomar el pago del ticket. En Pedidos, el distribuidor, quien paga y el receptor fiscal pueden ser distintos. Hay depósitos en ventanilla, efectivo recibido directamente y transferencias propias o de terceros. Cualquier modalidad puede corresponder a una venta sin solicitud individual. Cobrar no dispara la emisión. Conservar el cobro original y seleccionar explícitamente el receptor en Contabilidad sin modificar el pedido.

Propuesta pendiente de implementación para distribuidores. Separar solicitud individual, cobranza y saldo facturable. Mostrar evidencia de cobros y advertir discrepancias. Registrar motivo y responsable de aclaraciones, sin inventar datos de pago. Mantener identificables las ventas sin solicitud para revisar su tratamiento al cierre. No asignar automáticamente público general ni el RFC del depositante.

## Ensayos

- LAB1 y LAB2 por $11,600 cada uno. Ambos con reparto de 13 y 87 piezas entre dos pedimentos distintos por CFDI.
- LAB3 por $1,450 consolidó LAB-003 ($580) y LAB-004 ($870).
- LAB4 y LAB5 por $580 cada uno completaron las 20 piezas de LAB-005, ya pagado.
- LAB6 por $116 corresponde a POS-001. El usuario eligió efectivo manualmente. La corrección posterior bloquea el método y la forma en POS individual y rechaza divergencias antes del envío. POS-002 por $232 queda disponible.

## Alcance

Solo Preview y greenland-test. El historial de prueba está limitado por usuario y empresa. Revisar la ficha de las cinco remisiones con sesión. La consulta de referencias distingue lo aplicado a cada pedido del importe completo del CFDI. Conservar paginación en servidor y totales completos. Pendientes de prueba o desarrollo la factura global con periodo correcto, autofactura, cancelaciones y complementos. Sin activación LIVE.
## Terminal de Mostrador · decisión de Alain

Banorte ya está contratada y Greenland tiene cuenta en ese banco. Pendiente confirmar modelo, modalidad de conexión y esquema de liquidación con el banco. Separar crédito (04) y débito (28) desde el cobro y conservar la referencia de autorización de la terminal. El banco de liquidación no convierte el cobro en transferencia. Conciliar importe bruto, comisiones y depósito por corte. No almacenar PAN completo, CVV ni NIP. No modificar POS de producción ni suponer conexión automática. Mantener separadas las reglas de distribuidores.
