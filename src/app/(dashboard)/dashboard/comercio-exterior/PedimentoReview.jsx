'use client';

const money = new Intl.NumberFormat('es-MX', { style: 'currency', currency: 'MXN' });
const format = (cents) => cents == null ? '—' : money.format(cents / 100);
const inputClass = 'w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-slate-900';

function Field({ label, value, onChange, step = '0.01' }) {
  return (
    <label className="block text-sm font-medium text-slate-700">
      {label}
      <input className={inputClass} type="number" min="0" step={step} value={value}
        onChange={(event) => onChange(event.target.value)} />
    </label>
  );
}

export default function PedimentoReview({ values, onChange, review }) {
  const setField = (field) => (value) => onChange({ ...values, [field]: value });
  function setRow(index, field, value) {
    onChange({ ...values, rows: values.rows.map((row, current) => current === index ? { ...row, [field]: value } : row) });
  }

  return (
    <section className="space-y-4 rounded-xl border border-slate-200 bg-white p-4 sm:p-6">
      <div className="flex flex-wrap justify-between gap-3">
        <h2 className="text-lg font-semibold">Cuadro de revisión del pedimento</h2>
        <p className="text-sm">Valor en aduana estimado <strong>{format(review.customsValue)}</strong></p>
      </div>
      <p className="text-sm text-slate-600">Mercancía USD {review.goodsUsd?.toFixed(2) ?? '—'} · Incrementables USD {Number.isFinite(review.incrementablesUsd) ? review.incrementablesUsd.toFixed(2) : '—'}</p>
      <div className="grid gap-3 sm:grid-cols-2">
        <Field label="Tipo de cambio aduanero" value={values.exchangeRate} onChange={setField('exchangeRate')} step="0.00001" />
        <Field label="Otros importes aplicables a la base de IVA (MXN)" value={values.additionalVatBase} onChange={setField('additionalVatBase')} />
      </div>
      <p className="text-sm text-slate-600">El IGI usa la tasa de cada SKU. Los incrementables se reparten por valor de mercancía. El IVA de importación toma el valor en aduana, IGI, DTA y otros importes aplicables.</p>
      <details className="text-sm">
        <summary className="cursor-pointer font-medium">Ajustar tasas y PRV</summary>
        <div className="mt-3 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          {values.rows.map((row, index) => {
            if (row.concept === 'IGI') return null;
            if (row.concept === 'PRV') {
              return <Field key={row.concept} label="PRV fijo MXN" value={row.fixed} onChange={(value) => setRow(index, 'fixed', value)} />;
            }
            return <Field key={row.concept} label={row.concept === 'DTA' ? 'Tasa DTA al millar (‰)' : `Tasa ${row.concept} %`}
              step="0.0001" value={row.rate} onChange={(value) => setRow(index, 'rate', value)} />;
          })}
        </div>
      </details>
      {review.items.length > 0 && <details className="text-sm">
        <summary className="cursor-pointer font-medium">Ver base de IGI por SKU</summary>
        <ul className="mt-2 space-y-1">{review.items.map(({ id, sku, base, tax }) => (
          <li key={id}>{sku} · Base {format(base)} · IGI {format(tax)}</li>
        ))}</ul>
      </details>}
      {values.rows.map((row, index) => {
        const compared = review.rows[index];
        const isFixed = row.concept === 'PRV';
        return (
          <div key={row.concept} className="grid items-end gap-3 border-t border-slate-200 pt-3 sm:grid-cols-3 lg:grid-cols-[9rem_1fr_1fr_1fr_8rem_8rem]">
            <p className="font-medium">{row.concept}</p>
            {isFixed
              ? <p className="text-sm">Cuota MXN <strong className="block">{format(compared?.expected)}</strong></p>
              : <p className="text-sm">Base automática MXN <strong className="block">{format(compared?.base)}</strong></p>}
            <p className="text-sm">Tasa <strong className="block">
              {isFixed ? '—' : row.concept === 'IGI' ? 'Por SKU' : row.rate ? `${row.rate} ${row.concept === 'DTA' ? '‰' : '%'}` : '—'}
            </strong></p>
            <Field label={`Proforma ${row.concept} MXN`} value={row.declared} onChange={(value) => setRow(index, 'declared', value)} />
            <p className="text-sm">Calculado <strong className="block">{format(compared?.expected)}</strong></p>
            <p className="text-sm">Diferencia <strong className={compared?.status === 'differs' ? 'block text-amber-800' : 'block'}>
              {format(compared?.difference)}
            </strong></p>
          </div>
        );
      })}
      {review.error && <p role="alert" className="text-sm text-amber-800">Revisa las bases, tasas e importes.</p>}
      <p className="border-t border-slate-200 pt-3 font-semibold">Total calculado {format(review.total)}</p>
      <label className="flex items-center gap-2 text-sm">
        <input type="checkbox" checked={values.include} onChange={(event) => setField('include')(event.target.checked)} />
        Sumar la liquidación al desembolso. Captura los gastos de agencia por separado.
      </label>
      {values.include && <>
        <label className="flex items-center gap-2 text-sm">
          <input type="checkbox" checked={values.recoverVat} onChange={(event) => setField('recoverVat')(event.target.checked)} />
          Tratar el IVA de importación y el IVA de PRV como acreditables
        </label>
        {review.total == null && <p className="text-sm text-amber-800">Completa la liquidación para actualizar el costo.</p>}
      </>}
    </section>
  );
}
