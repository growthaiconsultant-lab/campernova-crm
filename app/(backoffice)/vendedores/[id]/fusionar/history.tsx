import Link from 'next/link'
import { notFound } from 'next/navigation'
import { requireAgente } from '@/lib/auth'
import { db } from '@/lib/db'
import { crmVehicleLabel } from '@/lib/display'
import { formatEur } from '@/lib/format/currency'
import { comparable } from '@/lib/vehicle-merge-preview'
import { comparisonFields, comparisonLabels } from '@/lib/vehicle-comparison'
import { HistoryDocument } from './history-document'

export async function MergedHistory({ id }: { id: string }) {
  const actor = await requireAgente()
  const s = await db.sellerLead.findUnique({
    where: { id },
    include: {
      mergedInto: {
        select: {
          id: true,
          vehicle: { select: { brand: true, model: true, year: true, plate: true } },
        },
      },
      archivedBy: { select: { name: true } },
      activities: {
        orderBy: { createdAt: 'desc' },
        include: { agent: { select: { name: true } } },
      },
      operationalDocuments: { select: { id: true, name: true } },
      documents: { select: { id: true, name: true, type: true } },
      vehicle: {
        include: {
          photos: { orderBy: { order: 'asc' } },
          documents: { select: { id: true, name: true, category: true } },
          costs: actor.role === 'ADMIN',
          workOrders: true,
        },
      },
    },
  })
  if (!s?.mergedInto || !s.vehicle) notFound()
  const v = s.vehicle
  const fields = comparable({ ...s, vehicle: v })
  const main = s.mergedInto
  const date = (d: Date | null) => d?.toLocaleString('es-ES', { timeZone: 'Europe/Madrid' }) || '—'
  const money = (val: unknown) => (val == null ? '—' : formatEur(Number(val), 'cents'))
  return (
    <div
      className="ph-mask ph-no-capture mx-auto max-w-4xl space-y-5 break-words pb-12"
      data-sentry-mask
    >
      <Link className="text-brand underline" href={'/vendedores/' + main.id}>
        Abrir ficha principal · {main.vehicle && crmVehicleLabel(main.vehicle)} →
      </Link>
      <h1 className="text-2xl font-bold">Historial de {crmVehicleLabel(v)}</h1>
      <p className="rounded-xl bg-muted p-4">
        Ficha fusionada por {s.archivedBy?.name || 'el equipo'} el {date(s.archivedAt)}. Solo
        lectura. Consulta la captación y las inspecciones trasladadas en la ficha principal.
      </p>
      <dl className="grid gap-3 rounded-xl border bg-card p-4 sm:grid-cols-3">
        {comparisonFields.map((k) => (
          <div key={k}>
            <dt className="text-sm text-muted-foreground">{comparisonLabels[k]}</dt>
            <dd>{fields[k] ?? '—'}</dd>
          </div>
        ))}
        <div>
          <dt>Precio deseado</dt>
          <dd>{money(v.desiredPrice)}</dd>
        </div>
        <div>
          <dt>Precio de venta</dt>
          <dd>{money(v.salePrice)}</dd>
        </div>
        <div>
          <dt>Llegada</dt>
          <dd>{date(v.physicalArrivalAt)}</dd>
        </div>
        <div>
          <dt>Entrada validada</dt>
          <dd>{date(v.entryValidatedAt)}</dd>
        </div>
        <div>
          <dt>Próxima acción original</dt>
          <dd>
            {s.nextActionType} · {date(s.nextActionDueAt)}
          </dd>
        </div>
      </dl>
      <section className="space-y-2">
        <h2 className="font-bold">Documentos y fotografías</h2>
        {v.documents.map((d) => (
          <HistoryDocument
            key={d.id}
            id={d.id}
            name={d.name}
            operational={
              ['PRESUPUESTO', 'OPERATIVO'].includes(d.category)
                ? { type: 'vehicle', id: v.id }
                : undefined
            }
          />
        ))}
        {s.operationalDocuments.map((d) => (
          <HistoryDocument
            key={d.id}
            id={d.id}
            name={d.name}
            operational={{ type: 'sellerLead', id }}
          />
        ))}
        {s.documents.map((d) => (
          <p key={d.id}>{d.name || d.type} · Archivo histórico</p>
        ))}
        <div className="grid grid-cols-3 gap-2 sm:grid-cols-5">
          {v.photos.map((p, i) => (
            <a key={p.id} href={p.url} target="_blank" rel="noopener noreferrer">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img
                src={p.url}
                loading="lazy"
                alt={p.altText || 'Foto ' + (i + 1)}
                className="aspect-video w-full rounded-lg object-cover"
              />
            </a>
          ))}
        </div>
      </section>
      <section>
        <h2 className="font-bold">Taller</h2>
        {v.workOrders.map((w) => (
          <Link className="block text-brand underline" key={w.id} href={'/taller/' + w.id}>
            {w.description} · {w.status}
          </Link>
        ))}
        {actor.role === 'ADMIN' &&
          v.costs.map((c) => (
            <p key={c.id}>
              {c.description} · {money(c.amount)}
            </p>
          ))}
      </section>
      <section>
        <h2 className="font-bold">Actividad original</h2>
        {s.activities.map((a) => (
          <div key={a.id} className="border-b py-2">
            <p>{a.content || a.type}</p>
            <small>
              {date(a.createdAt)} · {a.agent?.name}
            </small>
          </div>
        ))}
      </section>
    </div>
  )
}
