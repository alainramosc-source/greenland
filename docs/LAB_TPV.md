# Conciliación manual de tarjetas en Preview

Solo para greenland-test y cobros sintéticos en MXN. No interactúa con terminales, estados de cuenta, CFDI, caja ni inventario. La referencia de depósito identifica un único abono en el laboratorio, que modela una sola cuenta.

## Contrato para la interfaz

- lab_card_ticket_v2(p_id, p_method, p_qty, p_voucher) mantiene el simulador anterior. Envía la autorización como cadena opcional, nunca como número. Admite de 4 a 12 caracteres alfanuméricos. El servidor normaliza mayúsculas y conserva ceros iniciales.
- lab_card_reference(p_id, p_voucher) completa una autorización faltante por UUID de venta de tarjeta aún sin conciliar. Repetir la misma referencia es seguro. No permite reemplazarla.
- lab_card_page(p_after) lista hasta 50 ventas de tarjeta por cursor UUID con el depósito asociado. Los indicadores abarcan todas las páginas.
- lab_card_match(p_id, p_tickets, p_posted, p_ref, p_fee, p_tax, p_net) requiere aprobación. El importe bruto se obtiene en servidor. La suma del abono, comisión e IVA de la comisión debe ser igual al bruto. Se admite reintentar la misma referencia con idénticos valores y actor. El cierre no admite reversión desde la pantalla.

## Integración futura con caja

En el POS operativo, reservar voucher_reference como texto opcional en el payload de create_counter_sale_with_folio. No enviarlo hasta que se implemente la escritura atómica en ese entorno. Nunca guardar PAN, CVV, NIP o fotos del voucher. Antes de operar con bancos reales hacen falta cuentas y terminales identificadas, importación del estado de cuenta y gestión de devoluciones y correcciones.
