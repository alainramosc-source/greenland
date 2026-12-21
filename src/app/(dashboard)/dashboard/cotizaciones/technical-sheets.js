// =============================================================================
// Structured Technical Sheets for Quotation PDFs (Greenland Spaces, etc.)
// =============================================================================

export const TECHNICAL_SHEETS = {
  cabina_plegable: {
    key: 'cabina_plegable',
    brand: 'spaces',
    label: 'Cabina Plegable Modular 20 ft',
    documentTitle: 'FICHA TÉCNICA — CABINA PLEGABLE MODULAR 20 FT',
    generalData: {
      title: 'DATOS GENERALES DEL PRODUCTO',
      columns: ['Concepto', 'Detalle'],
      rows: [
        ['Modelo', 'Cabina Plegable Modular 20 ft'],
        ['Dimensiones exteriores', '5.80 m x 2.48 m x 2.56 m'],
        ['Instalación', 'Desplegable en 5 minutos, sin herramientas especiales'],
        ['Vida útil estimada', '10 años'],
        ['Garantía', '3 años en estructura'],
        ['Usos', 'Oficina, dormitorio, almacén, caseta, módulo de venta, habitación temporal'],
      ],
    },
    technicalSpecs: {
      title: 'ESPECIFICACIONES TÉCNICAS',
      items: [
        { label: 'Estructura', value: 'Vigas de acero tipo roller beam de 2.3 mm' },
        { label: 'Paneles de pared', value: 'Sándwich de lana de roca de 50 mm' },
        { label: 'Techo', value: 'Panel EPS de 50 mm + lámina de acero T=0.3 mm' },
        { label: 'Piso', value: 'Tablero MGO de 18 mm' },
        { label: 'Ventana', value: 'Vidrio sencillo con marco plástico (950x1100 mm)' },
        { label: 'Puerta', value: 'Metálica con cerradura y llaves' },
        { label: 'Aislamiento', value: 'Algodón de fibra de vidrio 50 mm' },
        { label: 'Viento', value: 'Categoría 10 / Sismo: Categoría 7' },
        { label: 'Fuego', value: 'Clasificación A / Drenaje directo' },
        { label: 'Espesor del bastidor', value: '2.0 mm / Montaje: Solo terreno plano y firme' },
      ],
    },
    electricalAccessories: {
      title: 'ACCESORIOS ELÉCTRICOS INCLUIDOS',
      columns: ['Accesorio', 'Descripción'],
      rows: [
        ['Lámpara LED', 'Tipo plafón redondo para techo'],
        ['Interruptor sencillo', 'Encendido/apagado de luminaria'],
        ['Contactos dobles (x2)', '4 entradas tipo americano'],
        ['Interruptor termomagnético', 'Con caja de protección (pastilla)'],
        ['Juego de llaves', 'Para cerradura de puerta principal'],
        ['Cableado interno', 'Preinstalado y listo para conexión'],
      ],
    },
    highlights: {
      title: 'BENEFICIOS DESTACADOS',
      items: [
        'Instalación rápida: lista en minutos',
        'Ecológica: sin residuos, materiales reciclables',
        'Alto desempeño térmico y acústico',
        'Versátil: usos múltiples sin obra civil',
      ],
    },
  },
};

const normalize = (str) =>
  String(str || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .trim();

export function getTechnicalSheetByKey(key) {
  if (!key) return null;
  return TECHNICAL_SHEETS[key] || null;
}

export function listTechnicalSheetsForBrand(brand) {
  const b = normalize(brand);
  return Object.values(TECHNICAL_SHEETS).filter((sheet) => sheet.brand === b);
}

/**
 * Matches a quotation_templates record (or template name + brand) to its
 * corresponding structured technical sheet key, if one exists.
 */
export function matchTechnicalSheetForTemplate(template) {
  if (!template) return '';
  const brand = normalize(template.brand);
  const name = normalize(template.name);
  if (brand && brand !== 'spaces') return '';
  if (name.includes('plegable') && (name.includes('cabina') || name.includes('modulo') || name.includes('contenedor') || name.includes('casa'))) {
    return 'cabina_plegable';
  }
  if (name === 'cabina plegable' || name.includes('cabina plegable') || name.includes('plegable')) {
    return 'cabina_plegable';
  }
  return '';
}
