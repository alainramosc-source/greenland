export const series = ['SF43718', 'SF60653'];

export function validDay(day) {
  return typeof day === 'string' && /^\d{4}-\d\d-\d\d$/.test(day) &&
    Number.isFinite(Date.parse(day)) && new Date(day).toISOString().slice(0,10) === day;
}

export function dayOffset(day, delta) {
  return new Date(Date.parse(day) + delta * 86400000).toISOString().slice(0,10);
}

export async function downloadRates(from, to, token, request = fetch) {
  if (!token || !validDay(from) || !validDay(to) || from > to || to > dayOffset(from,365))
    throw Error('Configuración o rango SIE inválido');
  const url = 'https://www.banxico.org.mx/SieAPIRest/service/v1/series/' + series.join(',') +
    '/datos/' + from + '/' + to;
  const response = await request(url, {
    headers: { 'Bmx-Token': token, Accept: 'application/json' },
    signal: AbortSignal.timeout(15000), redirect:'error', cache:'no-store'
  });
  if (!response.ok) throw Error('SIE HTTP ' + response.status);
  const list = (await response.json())?.bmx?.series;
  if (!Array.isArray(list) || list.length !== series.length) throw Error('Respuesta SIE incompleta');
  const rows = [];
  for (const code of series) {
    const item = list.find(s => s.idSerie === code);
    // SIE omits datos for FIX when the range contains only non-business days.
    if (code === 'SF43718' && item?.titulo?.trim() && item.datos === undefined &&
        dayOffset(from, 7) > to) continue;
    if (!item?.titulo?.trim() || !Array.isArray(item.datos)) throw Error('Serie SIE ausente');
    const seen = new Set();
    for (const {fecha,dato} of item.datos) {
      const day = String(fecha).split('/').reverse().join('-');
      if (!validDay(day) || day < from || day > to || seen.has(day)) throw Error('Fecha SIE inválida');
      seen.add(day);
      if (dato === 'N/E' || dato === 'N/D') continue;
      if (!/^\d{1,4}(\.\d{1,8})?$/.test(String(dato)) || !(Number(dato)>0)) throw Error('Tasa SIE inválida');
      rows.push({series:code, day, rate:String(dato), title:item.titulo.trim()});
    }
    // The FIX may have no determinations in a weekend-only query.
    if (code === 'SF60653' && !rows.some(row=>row.series===code)) throw Error('Sin observaciones SIE');
  }
  return rows;
}
