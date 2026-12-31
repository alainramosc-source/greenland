// Shared by form and server. Capture accepts digits or the exact CFDI form.
export function parseCustomsNumber(value) {
  if (typeof value !== 'string' || !/^(?:\d{15}|\d{2}  \d{2}  \d{4}  \d{7})$/.test(value))
    throw Error('Pedimento inválido. Se requieren 15 dígitos en grupos de 2, 2, 4 y 7.');
  const number = value.replaceAll(' ', '');
  const office = number.slice(2,4);
  const formatted = [number.slice(0,2),office,number.slice(4,8),number.slice(8)].join('  ');
  return {number,office,formatted};
}

export function validateCustomsOffice(value, office) {
  const parsed = parseCustomsNumber(value);
  if (typeof office !== 'string' || !/^\d{2}$/.test(office))
    throw Error('Confirma la clave de aduana de dos dígitos.');
  if (parsed.office !== office)
    throw Error(`El pedimento indica aduana ${parsed.office} y el registro indica ${office}. Coteja el documento original.`);
  return parsed;
}
