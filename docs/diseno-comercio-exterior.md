# Diseño del módulo de comercio exterior

Propuesta para Greenland App · 23 de noviembre de 2026

Cada orden de compra de importación abre un espacio de trabajo donde Compras, el fabricante y Comercio Exterior aportan información desde la emisión de la orden hasta la recepción. El espacio muestra costos, embarques, documentos, cartas y glosa, con responsables y pendientes visibles según el acceso de cada persona.

## Flujo operativo

1. **Alta del fabricante.** Un administrador autorizado invita a un contacto desde el portal existente. El fabricante captura razón social, identificación fiscal local, país, domicilios, plantas, contactos y representante. Carga documentos de empresa y evidencia de representación según el país, envía a revisión, atiende observaciones y firma el contrato aprobado por Greenland. Estados propuestos: invitado → borrador → en revisión → observado o aprobado → activo tras firma. Puede quedar suspendido, conservando su historial. Proveedor comercial y fabricante se vinculan, pues pueden ser empresas distintas.
2. **Cotización de importación.** Compras puede cotizar antes de crear la orden, elegir una versión y asociarla al emitirla. Una orden de importación emitida crea una sola operación en el mismo proceso, con las partidas y las partes comerciales registradas. La edición posterior de la orden genera una revisión visible si cambia cantidades, precios o proveedor. La cancelación conserva historial y exige revisar embarques o pedimentos ya asociados.
3. **Preparación y embarque.** El fabricante ve sus órdenes y requerimientos con fecha y estado. Sube factura comercial, lista de empaque, pruebas de origen y otros respaldos que le correspondan. Greenland incorpora o valida el BL, documentación aduanera, pagos y cargos. Cada observación identifica archivo, responsable y acción pendiente. La operación puede tener varios embarques y contenedores y mostrar pendientes documentales mientras avanza la logística.
4. **Glosa y despacho.** Comercio Exterior revisa el borrador de cada pedimento, resuelve diferencias con la agencia y registra la versión aprobada. Al concluir el despacho incorpora el pedimento transmitido, anexos y acuses, y deja evidencia de cualquier diferencia con el borrador revisado.
5. **Recepción y cierre.** Recepciones confirma las cantidades por partida y bodega mediante su flujo actual. El módulo deriva avance por partida y contenedor de las recepciones confirmadas. La recepción parcial mantiene saldo abierto. La recepción final, o un faltante autorizado con motivo y responsable, completa la etapa física. La recepción completa sella el cierre operativo. El cierre documental tiene su propio estado e índice de evidencias. Una rectificación o cargo tardío abre una revisión con motivo, autor e historial.

Al emitir la OC, el fabricante ya puede verla y empieza a trabajar. Las cantidades solicitadas parten del empaque estándar por SKU. Al producir y embarcar, normalmente uno o dos meses después, el fabricante carga factura, packing y detalle de lo realmente embarcado. Cada partida muestra por separado lo pedido, embarcado, despachado y recibido. Los cambios de cantidades, precios y SKUs se gestionan en los flujos existentes de Orden de Compra y Recepciones. Comercio Exterior consulta sus datos y coteja la factura, el packing y la proforma con los registros correspondientes. La glosa conserva la referencia a la evidencia y a los datos utilizados al revisar. La visibilidad de la OC empieza en la emisión. El requerimiento de documentos de embarque se activa cuando se confirma el embarque.

La vista interna incluye bandejas de operaciones con filtros por etapa y pendientes, y una ficha con resumen, embarques y recepciones, expediente, cartas, glosa, costos e historial. El portal del fabricante presenta su alta, contratos y tareas por orden.

El cierre operativo ocurre con la última recepción confirmada que completa los contenedores previstos y deja registrado el ingreso a inventario. El cierre documental se controla por separado. Se completa cuando el responsable confirma que el expediente tiene los documentos aduaneros aplicables y que la cuenta de gastos recibida incluye el CFDI de la agencia y los comprobantes de terceros que correspondan a la operación. La ficha puede mostrar «Operación recibida · Expediente pendiente». La conciliación de cargos se muestra como seguimiento y no retrasa el cierre operativo.

## Cotización y costo real

La pantalla interna **Nueva cotización de importación** es una herramienta privada de trabajo. Se puede crear, guardar, recalcular y duplicar una cotización sin fabricante, proveedor, orden ni operación. Parte de un selector de SKU y muestra descripción, moneda, clasificación arancelaria y tasa aplicable según el catálogo validado y el contexto capturado. Si se selecciona un proveedor, se puede sugerir su precio histórico. También se puede capturar el precio directamente. La vinculación con una orden u operación es opcional, al igual que usar una versión de la cotización como referencia para glosa. La cotización y sus márgenes son internos.

| Se precarga | Se confirma o captura al cotizar |
| --- | --- |
| Fracción y NICO, unidad, país de origen por fabricante o suministro y parámetros arancelarios con fuente y vigencia. | Origen efectivo, régimen y trato aplicable cuando cambien. Una clasificación o tasa faltante deja la cotización pendiente de validación. |
| Último precio de compra por SKU y proveedor, moneda y precio de venta de referencia si está disponible. | Cantidad y precio confirmado de compra. Precio de venta editable para simular utilidad. |
| Rutas y tarifas de flete nacional por punto de retiro, destino, modalidad y vigencia. Conceptos frecuentes de transporte, agencia y maniobras. | Puerto, ruta, bodega de destino, contenedores, flete marítimo puro, seguro, cargos locales del transporte, tarifa nacional y gastos que cambien en esa operación. Cada ajuste queda guardado en la cotización. |

- Mantener dos vistas sincronizadas. **Costo aterrizado y rentabilidad** suma mercancía, flete marítimo, cargos asociados como release fee, protección del contenedor e ISPS, flete nacional y demás gastos de la operación. Muestra costo unitario, venta esperada, utilidad por unidad y margen sobre ventas. **Revisión del pedimento** muestra el flete marítimo puro en su renglón, el seguro por separado como incrementable, y las bases, tasas y cálculos de DTA, IGI, IVA y demás contribuciones aplicables.
- Capturar cada cargo una vez, con moneda, fuente y clasificación para cada vista. El subtotal de transporte marítimo del costo aterrizado agrupa el flete puro y sus cargos asociados. La revisión del pedimento toma el componente de flete puro, el seguro y los demás conceptos cuya inclusión se valide para esa operación. Las contribuciones calculadas alimentan el desembolso una sola vez. Capturar el tipo de cambio de compra y el aplicable al pedimento por separado y permitir tipos de cambio por concepto cuando corresponda.
- Registrar por escenario moneda y tipo de cambio con fecha y fuente, Incoterm y lugar pactado, cantidades, precio por partida, origen, fracción/NICO validado, flete, seguro, incrementables, contribuciones y gastos locales. Las tasas y reglas llevan vigencia y fuente. Una tarifa pendiente deja el escenario marcado como incompleto.
- Mostrar valor comercial, valor en aduana estimado, desembolso, impuestos recuperables según Contabilidad y costo estimado total y por SKU. Identificar costos incluidos en el Incoterm para evitar doble conteo. Guardar la base de reparto por rubro, como valor, volumen, peso o unidades, y reconciliar redondeos con el total del cargo.
- Comparar el escenario aprobado con pedimento, facturas, cargos y costos de recepción. La recepción atómica existente registra inventario y costo efectivo. El comparativo enlaza esos registros y hace visibles las diferencias por flete, tipo de cambio, contribuciones, cantidades y demás cargos.

### Mejoras para probar con Compras

- **Captura rápida con detalle a demanda.** Mostrar primero los SKU, cantidades, precios, ruta, fletes y tipos de cambio que se necesitan para cotizar. Abrir el desglose de cargos, prorrateos y contribuciones desde cada subtotal. Identificar los valores precargados, los confirmados y los que quedan pendientes.
- **Comparación de escenarios.** Duplicar una cotización para probar otro flete, tipo de cambio o destino y ver el efecto en desembolso, costo por SKU y margen. Guardar el escenario elegido como presupuesto de la operación y usarlo para explicar las diferencias contra el pedimento y los gastos efectivos.
- **Desembolso, costo y rentabilidad.** Mostrar cuánto efectivo requiere la importación y cuánto se incorpora al costo del inventario. Una contribución recuperable puede formar parte del desembolso, con su tratamiento en costo sujeto a validación de Contabilidad. Mantener visible el cálculo que usa Compras para comparar ambos resultados con su ejercicio.
- **Prueba con una operación conocida.** Usar la hoja como referencia de importes y decisiones. Probar primero una cotización equivalente y luego cambiar un flete o una ruta. Evaluar cuánto tarda la captura, qué campos hubo que corregir y si cada diferencia se puede explicar desde el cargo y su criterio de reparto. Adoptar la presentación y los cálculos que resulten más útiles para Compras, Comercio Exterior y Contabilidad.

### Ejercicio de referencia compartido

El Excel actualizado confirma el tratamiento para el cotizador. En las dos hojas de costeo, C17 usa `=N27-N16-N13`: toma el total del bloque de importación y resta el IVA de importación y el IVA de PRV. En el portal, ambos importes siguen visibles en el desembolso y en el cotejo del pedimento. La parte acreditable queda fuera del costo aterrizado y del reparto por SKU. Contabilidad determina el acreditamiento aplicable con sus soportes. Conservar los importes completos de liquidación aunque solo una parte de un impuesto resulte acreditable. [Ley del IVA, artículos 4 y 5](https://www.diputados.gob.mx/LeyesBiblio/pdf/LIVA.pdf)

Para el primer despacho, la hoja actualizada muestra C17 de MXN 256,871.12 y costo aterrizado C18 de MXN 1,172,962.67. Los costos unitarios son MXN 543.00, 801.75 y 247.81. El Excel prorratea el costo total por la participación de cada SKU en el valor de compra en MXN. La utilidad estimada del ejercicio actualizado es MXN 364,817.33. El cálculo guardado todavía usa el PRV histórico de la hoja. Registrar por separado el escenario con los valores confirmados de la proforma.

Para el segundo despacho, C17 excluye ambos IVA. El costo aterrizado de referencia es C18, por MXN 1,300,811.79, y de ahí parte el prorrateo por SKU.

El ejemplo incluye 1,209 mesas 1.80 a USD 14.90, 26 mesas 2.44 a USD 22.00 y 2,000 sillas blancas a USD 6.80. La mercancía suma USD 32,186.10. En el resumen se muestran MXN 611,751.55 de producto, MXN 196,840.00 de flete marítimo, MXN 107,500.00 de flete nacional y MXN 414,883.11 de importación. Esos renglones suman MXN 1,330,974.66. Contra ventas esperadas de MXN 1,537,780.00, la utilidad del ejercicio es MXN 206,805.34.

Los USD 10,360.00 del costo aterrizado agrupan USD 10,200.00 de flete marítimo puro y USD 160.00 de cargos asociados al transporte. La revisión del pedimento muestra los USD 10,200.00 en el renglón de flete y el seguro por separado entre los incrementables. La diferencia responde a los componentes incluidos en cada vista. La hoja también usa un tipo de cambio aduanero distinto de los comerciales. Validar con el archivo original las fórmulas de prorrateo y redondeo, y el tratamiento contable del IVA, antes de exigir coincidencia por SKU. Las partidas con cantidad cero quedan sin costo unitario ni margen y se excluyen del reparto. Las tasas de la hoja son datos del ejemplo.

## Expediente electrónico y documentos

La operación agrupa el trabajo. Cada pedimento, aviso consolidado o documento aduanero aplicable tiene su expediente identificable, con originales en el formato transmitido, anexos, acuses y los demás soportes aplicables. El expediente referencia también contratos, órdenes y evidencia de valor, incrementables y descuentos conforme corresponda. El control interno documenta quién obtiene, revisa, conserva y proporciona cada evidencia. El acceso a la autoridad se atiende con un procedimiento autorizado y una exportación indexada de originales. La retención se configura con el plazo aplicable del Código Fiscal de la Federación y bloqueo de disposición ante requerimientos. [Ley Aduanera, art. 59](https://www.diputados.gob.mx/LeyesBiblio/pdf/LAdua.pdf) · [Reforma al Reglamento, arts. 81 y 81-A](https://www.dof.gob.mx/abrirPDF.php?anio=2026&archivo=23022026-MAT.pdf&repo=)

- **Una carga, varias vistas.** Factura, BL o lista de empaque se registran una vez y se enlazan a las operaciones, embarques, recepciones y pedimentos que correspondan. Los adjuntos actuales en `reception_documents` y `reception-docs` se incorporan inicialmente por referencia al archivo existente. Los nuevos documentos de una recepción vinculada se cargan desde el mismo formulario actual o desde el expediente mediante un flujo compartido. Una foto de daño o acta de almacén conserva su contexto de recepción.
- Cada versión registra tipo, emisor, fecha, origen, huella, visibilidad, estado de revisión y relaciones. Una corrección conserva la versión sustituida. Cada expediente apunta a una versión concreta. Antes de incorporar adjuntos históricos hay que verificar que su ciclo de borrado y sus permisos protejan los objetos vinculados y que puedan exportarse sus originales.
- La lista de requisitos depende de régimen, mercancía, origen y operación. Puede incluir factura o documento equivalente, transportes, pedimento, acuses COVE y e-documents cuando correspondan, manifestación de valor y soportes, autorizaciones y documentos de origen. Guardar la versión de la lista, los responsables y el motivo de cada «No aplica».

## Cartas y glosa

- **Carta 3.1.8.** Generar un borrador para los supuestos aplicables de datos faltantes o alterados del documento equivalente, con referencia al documento, datos respaldados y revisión del firmante y de la agencia. [RGCE 2026, regla 3.1.8](https://sat.gob.mx/minisitio/NormatividadRMFyRGCE/documentos2026/rgce/rgce/ReglasGeneralesComercioExteriorpara2026.pdf) · [Compilaciones y modificaciones del SAT](https://www.sat.gob.mx/minisitio/NormatividadRMFyRGCE/normatividad_rmf_rgce2026.html)
- **Aclaratoria y no previo.** Configurar las plantillas con los formatos reales de la agencia, su destinatario, supuesto de uso, datos obligatorios y quién está facultado para firmar. La solicitud de no previo queda como decisión expresa autorizada, con motivo y evidencia. Las tres cartas comparten el flujo borrador → revisada → firmada → archivada. Registrar versión de plantilla, datos utilizados, firmas y constancia de envío cuando exista.
- **Formatos de Greenland.** Conservar el texto fijo y la estructura de cada formato entregado. Al incorporar una plantilla, mapear sus campos variables a datos de la operación, como número y fecha de factura, importador, fabricante, productos y firmante según el formato. Si hay varias facturas, pedir cuál respalda la carta. Mostrar una vista previa y señalar campos faltantes antes de emitir. Guardar junto a la carta los valores usados y la versión de la plantilla para mantener reproducible el documento emitido.
- **Glosa previa y posterior.** Comparar encabezado y partidas del pedimento con orden, factura, empaque, BL, acuses y soportes. Revisar importador, agencia/patente, régimen, fechas, moneda, valores, cantidades y unidades, fracción/NICO, origen, identificadores, regulaciones y contribuciones según el caso. Mostrar por hallazgo dato declarado, esperado, evidencia, severidad y responsable. Revisar manualmente reglas que requieran criterio de la agencia. Una nueva versión invalida la aprobación previa de los campos afectados. Vincular rectificaciones al pedimento anterior con nueva revisión.

### Revisión de la proforma que envía la agencia

1. Cargar el PDF como borrador y conservarlo por versión. La pantalla de glosa muestra el PDF junto a los campos extraídos, con página y renglón de origen. Un campo ilegible, incompleto o ambiguo queda para confirmación manual. La glosa admite una versión del cotizador como referencia económica opcional.
2. Cotejar **datos logísticos y comerciales** contra BL, lista de empaque y factura. Incluir peso bruto, bultos, referencia del BL, números de contenedor, factura, cantidades y unidades. Guardar los vínculos entre SKU y partidas del pedimento, incluso cuando varias partidas tengan la misma descripción o cuando un BL o factura se subdividan entre pedimentos.
3. Cotejar **valor y contribuciones** con la versión de cálculo seleccionada. Comparar tipo de cambio, valor comercial, flete, seguro, valor en aduana, DTA, IGI, IVA y los demás conceptos del cuadro de liquidación. Mostrar por dato declarado, esperado, diferencia, fuente y criterio de redondeo. Conciliar partidas con encabezado y liquidación. Un campo sin respaldo queda «Por verificar», y un concepto de agencia se identifica por separado de las contribuciones declaradas.
4. Reunir las diferencias confirmadas en una respuesta editable para la agencia, con campo, valor declarado, corrección solicitada e instrucción de pasar a glosa final y proceder con el pago cuando el usuario así lo indique. El usuario comunica los comentarios por su canal habitual. Guardar autor, fecha, versión revisada e instrucción. Una proforma corregida es opcional. Si llega, mostrar qué cambió. Si llega directamente el pedimento final, cotejarlo contra los valores esperados y comprobar la corrección de cada observación. Mantener visibles las observaciones pendientes hasta verificar su resolución. El expediente conserva el pedimento transmitido y sus acuses.

La proforma compartida tiene dos páginas y tres partidas. Las cantidades coinciden con el ejercicio y el valor en aduana declarado es MXN 784,805, frente a MXN 784,805.23 en el cálculo. El seguro está declarado por USD 110. El cuadro de liquidación arroja MXN 360,827. Para este caso, Greenland confirmó como correctos los importes de PRV de MXN 330 e IVA de PRV de MXN 53. La ficha conserva los valores históricos del Excel y registra que estaban desactualizados. Estos importes confirmados son datos del caso. En futuras operaciones, guardar fuente y vigencia del parámetro.

### Ficha de glosa y fuentes de referencia

Reproducir el flujo de la segunda pestaña como una ficha con dato esperado, dato de la proforma, fuente, diferencia y resolución. Precargar valores, tipo de cambio y contribuciones desde la versión elegida del cotizador. Completar importador desde su ficha fiscal, factura, COVE, proveedor e Incoterm desde sus evidencias, y BL, contenedores, peso y bultos desde los documentos de transporte. Permitir capturar referencias manuales con su fuente. Cuando falte soporte o el alcance sea ambiguo, mostrar «Por verificar». Usar reglas de comparación por campo según unidad y redondeo. Los pesos, cantidades, tasas y referencias requieren su propia validación.

**Caso de prueba de subdivisión.** El BL ONEYNB6BI3968900 ampara cuatro contenedores y 52,438.450 kg. La proforma revisada incluye ONEU4822727 y TCNU6894371. En el BL, esos dos contenedores pesan 15,888 kg y 9,823 kg y suman **25,711 kg y 1,735 bultos**. La proforma declara los 1,735 bultos y solo 9,823 kg de peso bruto. La ficha debe marcar el peso como corrección solicitada y citar los dos renglones del BL. También debe distinguir al embarcador del BL del proveedor de la factura y conservar cada rol por separado.

La hoja de revisión y la proforma tienen diferencias de MXN 1 en valor comercial e IVA. La hoja también muestra anotaciones «IGI 15» e «IGI 10» y la proforma declara 25 % en las tres partidas. Registrar esas anotaciones como pendientes de interpretación y verificar tasas con la clasificación y su fuente vigente antes de convertirlas en reglas.

### Mapeo de los formatos entregados

| Formato | Campos variables y nivel de aplicación |
| --- | --- |
| Carta 3.1.8 | Perfil del importador y firmante, fecha, aduana y destinatario, factura y fecha, proveedor y Tax ID, domicilio, origen, Incoterm, marca, UMC, flete y seguro. La carta de ejemplo trae USD 20,400 y USD 220. El borrador de pedimento trae USD 10,200 y USD 110. Registrar el alcance seleccionado y validar la asignación exacta antes de emitir. |
| Carta aclaratoria | Aduana y destinatario, representante y datos de su poder, factura, proveedor y partidas afectadas. Para cada partida, enlazar fracción/NICO, descripción, NOM, motivo documentado de la aclaración y uso declarado del producto. El supuesto se confirma por partida. |
| Carta de no previo | Agencia, patente, aduana, importador y representante, BL, contenedores autorizados y tabla de factura, descripción, importe y total. El ejemplo incluye cuatro contenedores y USD 69,748.80, mientras que la proforma cubre dos contenedores y USD 32,186.10 de valor comercial en moneda de factura. Seleccionar y confirmar explícitamente el alcance y la autorización antes de emitir. |

La plantilla conserva el texto fijo y su versión. La vista previa indica si cada dato procede del embarque completo, de una factura, de una partida o de la porción asignada a un pedimento. Si los importes o contenedores no concuerdan con ese alcance, el borrador queda pendiente de confirmación.

### Packing list y despachos por contenedor

El packing list puede traer totales generales con el detalle por contenedor en un anexo, como en Op47, o incluir ambos en el mismo documento. La ficha solicita el detalle y su fuente, admite los dos formatos y pide un anexo solo si falta información. Cada renglón registra contenedor, sello, SKU del fabricante vinculado al SKU interno, piezas, bultos, peso bruto, peso neto y volumen según disponibilidad. Conservar la referencia al documento y renglón de origen. Conciliar el detalle por SKU contra el packing general y los totales físicos por contenedor contra el BL. Una diferencia queda visible para revisión.

La carta de no previo se prepara para toda la factura y sus contenedores. Al arribar a puerto, Greenland arma cada despacho según destino y modalidad, con un contenedor en sencillo o dos en full. Contenedores del mismo BL pueden ir a destinos diferentes. El alcance del despacho se registra antes de cotejar su proforma. El peso y los bultos esperados se suman de los contenedores asignados. Las cantidades por partida se toman de sus renglones de empaque. Greenland instruye a la agencia dividir los totales de flete marítimo y seguro entre los contenedores. Cada despacho suma las cuotas de sus contenedores y la glosa verifica que todas las cuotas reconcilien con los cargos fuente, incluso con redondeos. Cada despacho tiene su propia revisión y mantiene el vínculo con la factura, el BL y la carta de alcance general. Detectar contenedores duplicados o pendientes de asignar.

| Alcance en Op47 | Contenedores | Peso bruto | Bultos | Piezas |
| --- | --- | ---: | ---: | ---: |
| Primer full, según la proforma | ONEU4822727 y TCNU6894371 | 25,711 kg | 1,735 | 3,235 |
| Segundo full, confirmado contra su proforma | GCXU5508548 y ONEU4822218 | 26,727.450 kg | 1,869 | 3,959 |
| Total del embarque según BL y packing list | Cuatro contenedores | 52,438.450 kg | 3,604 | 7,194 |

En el primer full, ONEU4822727 lleva 1,209 mesas SN-F180-6 y 9 mesas SN-F244. TCNU6894371 lleva 17 mesas SN-F244 y 2,000 sillas SN-C04 en 500 cajas. La glosa consolida las mesas SN-F244 en 26 piezas para cotejar la partida de la proforma, con vínculo a ambos contenedores. Las 18 mesas SN-F180-6 restantes quedan en GCXU5508548 para el segundo despacho. El mismo SKU puede aparecer en varios contenedores o despachos, y piezas y bultos se cotejan por separado.

La factura SN-26J133-1 identifica la OC PO-20260812-09. Las dos proformas distribuyen las 7,194 piezas y los USD 69,748.80 de la factura en 3,235 piezas por USD 32,186.10 y 3,959 piezas por USD 37,562.70. Cada contenedor recibe USD 5,100 de flete y USD 55 de seguro. Los dos fulles declaran USD 10,200 y USD 110 cada uno. La segunda proforma coincide con el BL en peso y bultos y referencia el primer pedimento con la fecha provisional «XX/11/2026». Verificar esa fecha en el pedimento final. La extracción del PDF muestra MXN 683,697 en el campo «Val. seguros» y MXN 693,697 en valor comercial. Registrar el campo por verificar contra el PDF y su soporte antes de solicitar una corrección.

## Datos y permisos

| Entidad | Relación y alcance |
| --- | --- |
| Empresa, planta y miembros | Referencia al proveedor existente cuando coincidan. Identidad del fabricante, contactos, documentos corporativos y contrato versionado con facultades del firmante. |
| Operación y partidas | Una operación por orden de importación emitida. Partidas referenciadas a la orden y al catálogo. Revisiones de orden, importador y partes comerciales trazables. |
| Embarque, contenedor y recepción | Relaciones por partida y cantidad. Un contenedor puede incluir varias órdenes y una orden puede distribuirse en varios contenedores. La recepción confirmada es la fuente del avance físico. |
| Pedimento y expediente | Identidad aduanera propia. Enlaces a partidas de una o más operaciones cuando corresponda. Anexos, acuses, versiones, glosa y rectificaciones vinculados. |
| Cotización, costos, documentos y cartas | Versiones aprobadas, referencias a originales y evidencia de decisiones. Los documentos se relacionan con entidades mediante enlaces autorizados. |

| Actor | Acceso propuesto |
| --- | --- |
| Fabricante | Ve el estado de su alta, sus órdenes asignadas y los documentos compartidos con su empresa. Carga versiones, contesta observaciones y firma si su usuario es el representante autorizado. |
| Compras | Administra órdenes, prepara cotizaciones y revisa los datos comerciales del fabricante. |
| Comercio Exterior | Administra embarques, requisitos, documentos aduaneros y cartas. El visto bueno de glosa y el cierre documental corresponden al titular de Greenland y a los usuarios autorizados de Contabilidad. |
| Almacén | Consulta información logística necesaria y confirma recepciones correspondientes a su bodega. |
| Contabilidad | Accede a costos y evidencias fiscales, identifica impuestos recuperables y concilia los costos efectivos. Los usuarios autorizados pueden dar el visto bueno de glosa y cerrar el expediente. |
| Administración | Gestiona invitaciones, accesos y suspensión con los controles vigentes de alta de proveedores. La agencia puede intercambiar documentos vía Greenland inicialmente y, si se habilita su acceso, solo para los pedimentos asignados. |

Aplicar autorización por empresa, operación, documento y acción tanto al consultar como al descargar o exportar. Un pedimento consolidado nunca concede automáticamente visibilidad de documentos de otros fabricantes. Registrar cambios de acceso, revisiones, firmas, cierres y exportaciones. Suspender la membresía revoca el acceso futuro y conserva evidencias.

## Integración y orden de entrega

### Paquetes de cierre de la agencia

Op37 muestra dos entregas para un mismo despacho. El ZIP de facturación contiene el CFDI de la agencia en PDF y XML, más cuatro CFDI de terceros con sus dos formatos. El ZIP del expediente incluye pedimento completo y simplificado, DODA, manifestación de valor, hoja de cálculo, factura comercial, packing, BL, cartas, COVE, acuses y archivos de intercambio. También repite los ocho PDF y XML de terceros. La comparación por huella confirmó que esos ocho archivos son idénticos en ambos ZIP.

Incorporar ambos paquetes desde la ficha del despacho y mostrar una vista previa agrupada por pedimento, acuses y soportes, factura de la agencia, gastos de terceros y archivos para revisar. Conservar la procedencia y ruta de cada entrada y enlazar los originales ya registrados en Recepciones o en el expediente cuando coincidan. La misma huella dentro del ámbito autorizado reutiliza el archivo. PDF y XML del mismo CFDI son dos representaciones vinculadas al mismo comprobante. Dos CFDI por el mismo monto conservan su identidad según UUID.

Tomar del XML fiscal UUID, moneda, conceptos, impuestos y total. Vincular cada cargo con su comprobante y con pedimento o contenedor cuando el respaldo lo indique. Mantener la factura por servicios de agencia, los gastos de terceros, las contribuciones del pedimento y la comprobación de pagos como registros identificables. En Op37, la factura de agencia es por MXN 16,530.00 y los cuatro comprobantes de terceros suman MXN 34,513.28. Greenland confirmó que el CFDI de la agencia junto con esos comprobantes constituye la cuenta de gastos completa. Si se recibe un resumen de liquidación, se puede incorporar como respaldo adicional.

La cuenta de gastos admite cualquier número de comprobantes de terceros. Los conceptos pueden variar por puerto, prestador y operación. Demoras, lavado de contenedor y otros cargos eventuales aparecen como pendientes solo cuando se identifica un cargo cuyo respaldo falta. El responsable registra que revisó la cuenta de gastos y los documentos aplicables, con fecha y evidencia. Los comprobantes tardíos se agregan con historial y se revisan en el expediente.

En la pestaña **Expediente**, el responsable autorizado pulsa **Cerrar expediente**. La confirmación muestra los documentos y pendientes concretos por despacho. Al confirmar, el portal registra usuario, fecha y hora e índice de los documentos y versiones revisados. La última recepción confirmada completa automáticamente el cierre operativo. Ambos estados se muestran juntos en la ficha.

El portal propone relaciones por referencia de agencia, pedimento, BL y UUID. El usuario confirma las ambiguas. El índice distingue versiones del pedimento, solicitudes, respuestas y acuses. Los archivos de intercambio se conservan en su formato original y se marcan pendientes de clasificación si corresponde. Verificar la integridad y aplicabilidad de los documentos por despacho antes de cerrar el expediente. Una carga repetida agrega procedencia sin repetir cargos ni documentos.

1. **Base operativa.** Reusar portal de proveedores y autenticación, órdenes, catálogo y Recepciones. Validar esquema y permisos desplegados en un entorno aislado antes de decidir ajustes. Incorporar alta, contratos, emisión idempotente, embarques y bandeja de documentos. Definir el mecanismo de firma verificable con el equipo legal. Puede comenzar con registro de contrato firmado y evidencia de identidad y facultades.
2. **Costeo.** Incorporar escenarios versionados, conciliación con costos reales y exportación para revisión. Usar parámetros validados y rastreables. Consultas automáticas a catálogos arancelarios y tipos de cambio dependen de fuentes y vigencias acordadas.
3. **Aduana y cierre.** Incorporar cartas, glosa, expediente por pedimento, exportación y controles de cierre. Primera entrega con intercambio documental a través de la agencia y registro de acuses. La transmisión directa a VUCEM/SEA, en caso de adoptarse, requiere definir con la agencia el alcance, las credenciales y el manejo de acuses.

El trabajo de implementación seguirá la coordinación del [cierre de auditoría](audit-closure-2026-11-23.md), con un responsable por bloque y revisión consolidada del otro equipo. Se conservan los cambios locales y las integraciones de Antigravity. Los pendientes de auditoría conservan el tratamiento documentado.

## Estructura del código

- Organizar Comercio Exterior por responsabilidad. El cotizador, la glosa, las cartas y el expediente deben poder evolucionar cada uno en su área. Mantener las pantallas enfocadas en captura, revisión y presentación.
- Mantener los cálculos de dinero, prorrateo y contribuciones en funciones verificables por separado de la interfaz, la lectura de PDF y la persistencia. La glosa compara datos normalizados y conserva la fuente de cada valor. La lectura de un formato de agencia traduce el documento a esos datos.
- Reutilizar Orden de Compra, Recepciones, inventario, permisos y documentos mediante los servicios y puntos de entrada del portal. Mantener en esos flujos la escritura que les corresponde. Comercio Exterior usa sus referencias y resultados.
- Mantener versionados los parámetros que cambian con el tiempo y las plantillas que afectan una revisión o un documento emitido. Cada cálculo, cotejo y carta debe poder rastrearse a los datos y la versión utilizados.
- Acordar con Antigravity dónde encaja el primer bloque en la estructura actual. Crear las piezas que ese bloque use y extraer lógica común cuando haya un uso compartido concreto. Verificar el costeo y el cotejo con Op47, incluyendo redondeos y reparto por contenedor.

## Alcance propuesto para el primer bloque tras la revisión técnica

Codex queda propuesto como implementador del piloto y Antigravity como revisor de una entrega consolidada. La revisión se realiza sobre el mismo alcance y con los casos de Op47. El primer bloque se trabaja en tres entregas verificables:

1. **Cálculo.** Entrada por SKU, cantidades, precios, tipos de cambio, flete, seguro y cargos. Probar por separado el desembolso, el valor en aduana y el cuadro de liquidación. Mantener el ejercicio histórico y la versión con PRV actualizado como casos distintos.
2. **Pantalla del cotizador.** Seleccionar SKU, modificar datos, guardar una versión y ver el efecto en costo por SKU y margen. Una cotización puede existir sin OC, fabricante ni despacho.
3. **Pantalla de glosa.** Registrar la proforma y sus campos confirmados, elegir opcionalmente un escenario, cotejar contra el BL y preparar comentarios. En Op47, la pantalla debe explicar que los dos contenedores del primer full suman 25,711 kg y mostrar los 9,823 kg declarados en el borrador. La revisión usa la proforma en curso como evidencia de glosa previa.

- **Cotizador privado y glosa previa.** Implementar el cálculo versionado y la comparación por campo con una versión de cotización opcional. Para el piloto, admitir captura confirmada de los campos de la proforma y referencias a su PDF. Generar comentarios editables para la agencia. Añadir extracción automática cuando el formato esté validado con ejemplos.
- **Prueba con Op47.** Reproducir la liquidación de referencia con PRV e IVA de PRV confirmados. Detectar la diferencia de peso del primer full de 9,823 a 25,711 kg y conservar el respaldo de ambos contenedores. Verificar por separado los importes históricos de la hoja y el escenario actualizado. Validar las fórmulas de rentabilidad y prorrateo por SKU con el Excel original si está disponible.
- **Integración posterior con las OC.** Al incorporar creación automática de operaciones, verificar atomicidad e idempotencia desde la emisión y preservar el flujo actual. Distinguir el identificador interno de la etiqueta visible OpXX. Usar referencias por orden, partidas y contenedor para validar enlaces históricos y los casos donde una recepción incluye varias órdenes.
- **Integración posterior con Recepciones y expediente.** Revisar en el bloque correspondiente la lectura compartida de cantidades recibidas, incluidos registros históricos, y proteger el archivo original antes de enlazar adjuntos al expediente. Un documento referenciado debe seguir disponible aunque se retire el vínculo de Recepciones. Integrar onboarding, cartas y paquetes ZIP en sus bloques respectivos.

## Criterios de aceptación del módulo

- Dos intentos de emitir la misma orden crean una operación. Una orden con dos contenedores y un contenedor mixto pueden recibirse parcialmente y conciliados por partida.
- Una factura cargada una vez se encuentra en expediente y recepción. Un adjunto antiguo se abre desde el nuevo expediente usando el original existente. Un fabricante ajeno, incluso con la URL o el identificador, carece de acceso.
- La cotización conserva parámetros, tasas y reparto. El comparativo concilia con las recepciones y concuerda al centavo con los cargos que distribuye.
- Se puede guardar y duplicar una cotización privada sin fabricante, proveedor, orden ni operación y usar una versión elegida en glosa. La proforma de dos páginas produce cotejos de encabezado, logística, partidas y liquidación, con referencia a la evidencia y diferencias visibles por campo.
- Un packing integrado y un packing general con anexo alimentan los mismos cotejos por SKU y contenedor. Agrupar dos contenedores en un full reproduce el peso, los bultos y las cantidades del despacho. La carta de no previo conserva el alcance de la factura completa.
- El cierre documental admite cuentas de gastos con distintos números y tipos de comprobantes. Una operación sin demoras ni lavado puede cerrar tras la revisión. Si se identifica un cargo por demora sin comprobante, se muestra específicamente el respaldo pendiente.
- Una diferencia de glosa conserva evidencia, responsable y resolución. Una carta firmada y una rectificación posterior mantienen sus versiones y relaciones.
- Una recepción final con acuse faltante queda operativamente cerrada y documentalmente pendiente. El cierre exporta el índice y los originales por pedimento. Los reintentos de recepción preservan stock, costos y cargos.

## Decisiones para validar antes de implementar

- **Integración con la OC y Recepciones.** Verificar con una operación de prueba que los cambios de cantidades o precios y las altas o bajas de SKUs gestionadas en el flujo actual se reflejen en Comercio Exterior. La glosa coteja lo embarcado y despachado con la evidencia disponible. Recepciones aporta lo recibido.
- **Responsables del piloto.** El titular de Greenland y los usuarios autorizados de Contabilidad pueden dar el visto bueno de glosa y pulsar **Cerrar expediente**. Se propone que cada acción registre a quien la ejecutó y que cualquiera de las personas autorizadas pueda completarla.

- Confirmar el alcance del piloto con una orden histórica representativa anonimizada y un embarque parcial. Precisar regímenes, países, Incoterms y qué costos compara hoy Compras.
- Acordar con la agencia los formatos de pedimento disponibles para glosa, las tres cartas reales y su aplicabilidad, el checklist y el momento de aprobación previo al despacho.
- Confirmar responsables de alta y firma, así como los documentos corporativos por país y la política de conservación y entrega a la autoridad.
