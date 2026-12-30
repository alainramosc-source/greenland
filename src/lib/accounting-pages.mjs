// Scalar JSON RPCs apply the requested limit internally. Table queries may
// have a lower server cap, so seek by primary key until an empty result.
function incomplete(message) {
  return { data: [], error: { message: 'Consulta incompleta. ' + message } };
}

export async function collectAccountingRows(read, pageSize, table = false) {
  const limit = Math.min(Math.max(Math.trunc(Number(pageSize) || 100), 1), 250);
  const rows = [];
  const seen = new Set();
  let cursor = null;
  for (;;) {
    const { data, error } = await read(limit, rows.length, cursor);
    if (error) return {data: [], error};
    if (!Array.isArray(data) || data.length > limit) return incomplete('Página inválida.');
    if (!data.length) break;
    for (const row of data) {
      if (!row || typeof row !== 'object') return incomplete('Fila inválida.');
      const key = table ? row.id : JSON.stringify([
        row.id, row.request_id, row.bank, row.product_id, row.warehouse_id,
        row.payment_id, row.invoice_id, row.code, row.valid_from,
        row.month_start, row.agency, row.case_ref, row.company
      ]);
      if (key == null || seen.has(key)) return incomplete('Se repitieron registros. Actualiza para volver a consultar.');
      seen.add(key);
    }
    rows.push(...data);
    if (!table && data.length < limit) break;
    cursor = data[data.length - 1].id;
  }
  return {data: rows, error: null};
}

export function fetchAccountingDirectory(query) {
  return collectAccountingRows((limit, offset, cursor) => {
    const page = query().order('id').limit(limit);
    return cursor == null ? page : page.gt('id', cursor);
  }, 250, true);
}
