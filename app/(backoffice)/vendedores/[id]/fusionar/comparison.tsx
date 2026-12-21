import Link from 'next/link'
import type { describePair } from '@/lib/vehicle-merge-preview'

type Pair = ReturnType<typeof describePair>
function RecordLink({ record }: { record: Pair['target'] }) {
  return (
    <Link
      href={'/vendedores/' + record.id}
      target="_blank"
      rel="noopener noreferrer"
      className="block break-words text-sm text-brand underline"
    >
      {record.label} · #{record.id.slice(-8)} ↗
    </Link>
  )
}

export function VehicleComparison({ pair }: { pair: Pair }) {
  const { target, source, rows, matches } = pair
  return (
    <section aria-label="Comparación de las fichas" className="space-y-4">
      <div className="grid grid-cols-2 gap-3">
        {[target, source].map((r, i) => (
          <div
            key={r.id}
            className={
              'min-w-0 rounded-xl border p-3 ' + (i === 0 ? 'bg-brand/5 border-brand' : 'bg-card')
            }
          >
            <h2 className="mb-1 font-bold">{i === 0 ? 'Principal' : 'Secundaria'}</h2>
            <RecordLink record={r} />
            <p className="mt-1 break-words text-sm">{r.owner || 'Sin propietario identificado'}</p>
          </div>
        ))}
      </div>
      <p className="text-sm">
        {matches.length
          ? 'Coinciden en ' + matches.join(', ').toLowerCase() + '.'
          : 'No se han encontrado datos coincidentes.'}{' '}
        Comprueba la identidad del vehículo. Un propietario puede tener varias unidades.
      </p>
      <div className="overflow-hidden rounded-xl border bg-card">
        <table className="w-full table-fixed text-left text-xs sm:text-sm">
          <caption className="sr-only">Datos de ambas fichas y diferencias</caption>
          <thead className="bg-muted">
            <tr>
              {['Campo', 'Principal', 'Secundaria'].map((x) => (
                <th key={x} scope="col" className="p-2 sm:p-3">
                  {x}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {rows.map((r) => (
              <tr
                key={r.field}
                className={r.different ? 'border-t bg-amber-50 text-amber-950' : 'border-t'}
              >
                <th scope="row" className="break-words p-2 font-medium sm:p-3">
                  {r.label}
                  {r.different && <span className="block text-xs font-semibold">Distinto</span>}
                </th>
                <td className="break-words p-2 sm:p-3">{r.first || '—'}</td>
                <td className="break-words p-2 sm:p-3">{r.second || '—'}</td>
              </tr>
            ))}
          </tbody>
          <tbody>
            <tr className="border-t bg-muted">
              <th colSpan={3} className="p-2 sm:p-3">
                Expediente e historial
              </th>
            </tr>
            {(Object.keys(target.history) as (keyof typeof target.history)[]).map((label) => (
              <tr key={label} className="border-t">
                <th scope="row" className="break-words p-2 font-medium sm:p-3">
                  {label}
                </th>
                <td className="break-words p-2 sm:p-3">{target.history[label]}</td>
                <td className="break-words p-2 sm:p-3">{source.history[label]}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </section>
  )
}
