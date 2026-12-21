import type { Prisma } from '@prisma/client'
import { createHash } from 'node:crypto'
import { crmVehicleLabel } from './display'
import { compareVehicles, type ComparableVehicle } from './vehicle-comparison'
import { formatEur } from './format/currency'
import { vehicleSearchSql, notDiscardedSql } from './commercial-search'

export class VehicleMergeError extends Error {}

export async function findVehicleCandidates(
  tx: Prisma.TransactionClient,
  exclude: string,
  query: string
) {
  const rows = await tx.$queryRaw<
    {
      id: string
      name: string | null
      brand: string | null
      model: string | null
      year: number | null
      plate: string | null
    }[]
  >`
 SELECT s.id,s.name,v.brand,v.model,v.year,v.plate
 FROM vehicles v JOIN seller_leads s ON s.id=v.seller_lead_id
 WHERE s.id<>${exclude} AND s.archived_at IS NULL AND s.intake_status='ADMITIDO'
 AND ${notDiscardedSql} AND ${vehicleSearchSql(query)}
 ORDER BY v.updated_at DESC, v.id LIMIT 15`
  return rows.map((r) => ({ id: r.id, name: r.name, label: crmVehicleLabel(r) }))
}

const include = {
  capture: { select: { id: true, title: true, updatedAt: true } },
  tradeInBuyer: { select: { id: true } },
  _count: {
    select: {
      mergedSources: true,
      activities: true,
      documents: true,
      operationalDocuments: true,
      calendarEvents: true,
      receivedDeliveries: true,
    },
  },
  vehicle: {
    include: {
      warranty: { select: { id: true } },
      workOrders: {
        orderBy: { id: 'asc' },
        select: {
          id: true,
          kind: true,
          status: true,
          updatedAt: true,
          _count: { select: { ownerQuotes: true, costs: true } },
        },
      },
      offers: { orderBy: { id: 'asc' }, select: { id: true, status: true, updatedAt: true } },
      costs: {
        orderBy: { id: 'asc' },
        select: { id: true, amount: true, workOrderId: true, postventaTicketId: true },
      },
      documents: {
        orderBy: { id: 'asc' },
        select: { id: true, category: true, currentVersionId: true, versionSequence: true },
      },
      _count: {
        select: {
          photos: true,
          deliveries: true,
          calendarEvents: true,
          valuations: true,
          matches: true,
          portalListings: { where: { withdrawnAt: null } },
        },
      },
    },
  },
} satisfies Prisma.SellerLeadInclude

type Lead = Prisma.SellerLeadGetPayload<{ include: typeof include }>
export type MergeRecord = Lead & { vehicle: NonNullable<Lead['vehicle']> }
export async function readMergePair(
  tx: Prisma.TransactionClient,
  targetId: string,
  sourceId: string
) {
  if (targetId === sourceId) throw new VehicleMergeError('Elige dos fichas diferentes.')
  const leads = await tx.sellerLead.findMany({
    where: { id: { in: [targetId, sourceId] } },
    include,
  })
  function record(id: string): MergeRecord {
    const row = leads.find((l) => l.id === id)
    if (!row?.vehicle || row.intakeStatus !== 'ADMITIDO')
      throw new VehicleMergeError('Solo puedes comparar fichas admitidas con vehículo.')
    return { ...row, vehicle: row.vehicle }
  }
  return { target: record(targetId), source: record(sourceId) }
}

export function comparable(
  r: Pick<MergeRecord, 'name' | 'email' | 'phone'> & {
    vehicle: Pick<
      MergeRecord['vehicle'],
      Exclude<keyof ComparableVehicle, 'name' | 'email' | 'phone'>
    >
  }
): ComparableVehicle {
  const { plate, vin, brand, model, year, km, type, seats, length, sleepingPlaces, location } =
    r.vehicle
  return {
    plate,
    vin,
    brand,
    model,
    year,
    km,
    type,
    seats,
    length,
    sleepingPlaces,
    location,
    name: r.name,
    phone: r.phone,
    email: r.email,
  }
}

const date = (v: Date | null) =>
  v?.toLocaleDateString('es-ES', { timeZone: 'Europe/Madrid' }) ?? '—'
function summary(r: MergeRecord) {
  const v = r.vehicle

  return {
    id: r.id,
    vehicleId: v.id,
    label: crmVehicleLabel(v),
    owner: r.name,
    history: {
      'Estado del vehículo': v.status,
      'Precio de venta': v.salePrice == null ? '—' : formatEur(Number(v.salePrice), 'cents'),
      'Precio deseado': v.desiredPrice == null ? '—' : formatEur(Number(v.desiredPrice), 'cents'),
      Captación: r.capture ? r.capture.title || 'Vinculada' : '—',
      'Llegada física': date(v.physicalArrivalAt),
      'Entrada validada': date(v.entryValidatedAt),
      Fotos: v._count.photos,
      'Documentos de vehículo y vendedor':
        v.documents.length + r._count.documents + r._count.operationalDocuments,
      Actividades: r._count.activities,
      'Órdenes de taller': v.workOrders.length,
      'Apuntes de costes': v.costs.length,
      Ofertas: v.offers.length,
      Entregas: v._count.deliveries + r._count.receivedDeliveries,
      Tasaciones: v._count.valuations,
    },
  }
}

export function describePair(target: MergeRecord, source: MergeRecord) {
  return {
    target: summary(target),
    source: summary(source),
    ...compareVehicles(comparable(target), comparable(source)),
    version: createHash('sha256')
      .update(JSON.stringify([target, source]))
      .digest('hex'),
  }
}
