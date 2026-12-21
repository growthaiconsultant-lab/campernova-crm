import { Prisma } from '@prisma/client'
import { notDiscardedSql, vehicleSearchSql } from './commercial-search'
import { ConversionConflictError } from './capture-conversion'
import { registerPhysicalArrivalTx } from './entry'
import { crmVehicleLabel, personLabel } from './display'

// Mismos criterios para las sugerencias y la relectura bajo los bloqueos de Entrada.
const eligible = Prisma.sql`
  FROM vehicles v JOIN seller_leads s ON s.id = v.seller_lead_id
  LEFT JOIN vehicle_captures linked ON linked.seller_lead_id = s.id
  WHERE ${notDiscardedSql} AND s.intake_status = 'ADMITIDO' AND s.archived_at IS NULL
    AND s.status <> 'CERRADO' AND v.status <> 'VENDIDO' AND v.entry_annulled_at IS NULL`

export async function findCaptureVehicles(db: Prisma.TransactionClient, query: string) {
  const rows = await db.$queryRaw<
    {
      id: string
      sellerLeadId: string
      name: string | null
      plate: string | null
      brand: string | null
      model: string | null
      year: number | null
      received: boolean
      linked: boolean
    }[]
  >`
    SELECT v.id, s.id AS "sellerLeadId", s.name, v.plate, v.brand, v.model, v.year,
      v.physical_arrival_at IS NOT NULL AS received, linked.id IS NOT NULL AS linked
    ${eligible} AND ${vehicleSearchSql(query)}
    ORDER BY linked.id IS NOT NULL, v.updated_at DESC, v.id LIMIT 10`
  return rows.map((v) => ({
    id: v.id,
    sellerLeadId: v.sellerLeadId,
    vehicle: crmVehicleLabel(v),
    owner: personLabel(v.name, { role: 'Sin nombre', id: v.sellerLeadId }),
    received: v.received,
    linked: v.linked,
  }))
}

export type CaptureVehicle = Awaited<ReturnType<typeof findCaptureVehicles>>[number]

export type CaptureLink = {
  captureId: string
  vehicleId: string
  sellerLeadId: string
  arrival: boolean
}

// Dentro de withLockedRoots(buildEntryRoots(input)). La unicidad de seller_lead_id
// y el CAS de la captación protegen también frente a una creación simultánea.
export async function linkCaptureTx(
  tx: Prisma.TransactionClient,
  input: CaptureLink,
  actorId: string
) {
  const { captureId, vehicleId, sellerLeadId, arrival } = input
  const [target] = await tx.$queryRaw<{ linkedId: string | null; received: boolean }[]>`
    SELECT linked.id AS "linkedId", v.physical_arrival_at IS NOT NULL AS received
    ${eligible} AND v.id = ${vehicleId} AND s.id = ${sellerLeadId}`
  if (!target || (target.linkedId && target.linkedId !== captureId)) {
    throw new ConversionConflictError(
      'capture',
      'La ficha ya está vinculada o no está disponible. Actualiza la búsqueda.'
    )
  }
  if (!target.linkedId) {
    const changed = await tx.vehicleCapture.updateMany({
      where: {
        id: captureId,
        sellerLeadId: null,
        status: { notIn: ['RECHAZADO', 'CONVERTIDO', 'SIN_INTERES'] },
      },
      data: { sellerLeadId, status: 'CONVERTIDO' },
    })
    if (!changed.count) throw new ConversionConflictError('capture')
    await tx.activity.create({
      data: {
        type: 'NOTA',
        agentId: actorId,
        sellerLeadId,
        content: 'Captación vinculada a esta ficha existente. Referencia #' + captureId.slice(-8),
      },
    })
  }
  if (arrival && !target.received) {
    await registerPhysicalArrivalTx(tx, { vehicleId, resolvedSellerLeadId: sellerLeadId, actorId })
  }
}
