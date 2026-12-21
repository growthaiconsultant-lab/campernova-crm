import { Prisma } from '@prisma/client'
import { ACTIVE_WORKORDER_STATUSES } from './entry/inspection-template'
import { ACTIVE_OFFER_STATUSES } from './lead-archiving/domain'
import { withLockedRoots, type LockCapableClient } from './locking'
import { vehicleIdentifier, type ComparisonField } from './vehicle-comparison'
import {
  comparable,
  describePair,
  readMergePair,
  VehicleMergeError,
  type MergeRecord,
} from './vehicle-merge-preview'

export type MergeIds = { targetId: string; sourceId: string }
export type MergeRequest = MergeIds & { version: string; confirmed: true }
const changed = 'Las fichas han cambiado. Vuelve a compararlas antes de confirmar.'

function active(order: MergeRecord['vehicle']['workOrders'][number]) {
  return ACTIVE_WORKORDER_STATUSES.some((status) => status === order.status)
}

export function planMerge(target: MergeRecord, source: MergeRecord) {
  const a = target.vehicle,
    b = source.vehicle
  const preview = describePair(target, source)
  const blockers: string[] = []
  const effects: string[] = []
  const warning: string[] = []
  const both = [target, source]
  if (
    target.id === source.id ||
    both.some(
      (r) =>
        r.archivedAt ||
        r.mergedIntoId ||
        r.status === 'CERRADO' ||
        r.status === 'DESCARTADO' ||
        r.vehicle.status === 'DESCARTADO' ||
        r.vehicle.entryAnnulledAt
    )
  )
    blockers.push('Se necesitan dos fichas activas, sin archivar, cerrar, descartar ni anular.')
  if (source._count.mergedSources)
    blockers.push('La secundaria ya agrupa otros expedientes. Elígela como principal.')
  if (preview.conflicts.length)
    blockers.push('Identificadores incompatibles. Revisa ' + preview.conflicts.join(' y ') + '.')
  const sameIdentifier = preview.rows.some(
    (r) =>
      !r.different &&
      !!r.second &&
      ((r.field === 'plate' && /^(?=.*[0-9])[A-Z0-9]{5,12}$/.test(vehicleIdentifier(r.first))) ||
        (r.field === 'vin' && /^[A-HJ-NPR-Z0-9]{17}$/.test(vehicleIdentifier(r.first))))
  )
  const sameContact = preview.rows.some(
    (r) =>
      !r.different &&
      !!r.second &&
      (r.field === 'phone'
        ? r.first.replace(/\D/g, '').length >= 9
        : r.field === 'email' && r.first.includes('@'))
  )
  if (!sameIdentifier && !sameContact)
    blockers.push(
      'Se necesita matrícula, bastidor, teléfono o correo coincidente. Verifica los datos en origen.'
    )
  if (!sameIdentifier)
    warning.push(
      'No hay un identificador común del vehículo. Verifica físicamente que sea la misma unidad.'
    )
  if (
    both.some(
      (r) =>
        r.tradeInBuyer ||
        r.vehicle.warranty ||
        r.vehicle.soldAt ||
        ['VENDIDO', 'RESERVADO'].includes(r.vehicle.status) ||
        r._count.receivedDeliveries ||
        r.vehicle._count.deliveries ||
        r.vehicle.offers.some(
          (o) => ACTIVE_OFFER_STATUSES.includes(o.status) || o.status === 'CONVERTIDA'
        )
    )
  )
    blockers.push(
      'Hay una oferta activa, reserva, venta, entrega, garantía o parte de pago que requiere revisión.'
    )
  if (b.status === 'PUBLICADO' || b.publishedAt || b._count.portalListings)
    blockers.push('La ficha publicada debe ser la principal. Revisa también los portales activos.')
  if (source.capture && target.capture)
    blockers.push('Cada ficha tiene una captación distinta. No se puede sustituir ninguna.')
  if (source.capture) effects.push('Vincular la captación con su historial a la principal.')
  if (b.keysReceivedAt || b.keysCount || b.keysLocation || b.keysNotes)
    blockers.push(
      'La secundaria tiene datos de custodia de llaves. Revisa la custodia antes de continuar.'
    )
  if (b.entryValidatedAt)
    warning.push(
      'La validación de entrada de la secundaria permanecerá en su expediente. No valida automáticamente la principal.'
    )
  const transferFollowUp =
    !!source.nextActionType && !target.nextActionType && !target.nextActionDueAt
  if (transferFollowUp)
    effects.push('Completar la próxima acción con la de la secundaria y su fecha original.')
  else if (source.nextActionType || source.nextActionDueAt)
    warning.push(
      'La próxima acción de la secundaria quedará solo en el historial. Revisa el seguimiento de la principal.'
    )
  if (source._count.calendarEvents || b._count.calendarEvents)
    warning.push('Las citas del calendario conservarán el enlace al expediente original.')
  const transferArrival = !!b.physicalArrivalAt && !a.physicalArrivalAt
  if (transferArrival)
    effects.push('Completar la llegada física con la fecha y responsable originales.')
  if (b.physicalArrivalAt && a.physicalArrivalAt)
    warning.push('Se mantiene la llegada de la principal y la otra queda en el historial.')
  const open = b.workOrders.filter(active)
  const inspection = open.find((o) => o.kind === 'INSPECCION_ENTRADA')
  if (open.some((o) => o.kind !== 'INSPECCION_ENTRADA' || o._count.ownerQuotes || o._count.costs))
    blockers.push(
      'La secundaria tiene trabajos abiertos, costes o presupuestos vinculados a una orden activa.'
    )
  if (inspection && a.workOrders.some((o) => active(o) && o.kind === 'INSPECCION_ENTRADA'))
    blockers.push(
      'Hay dos inspecciones de entrada activas. Taller debe revisarlas antes de fusionar.'
    )
  if (inspection)
    effects.push(
      'Trasladar la inspección de entrada activa con su equipo y lista de comprobaciones.'
    )
  if (b.costs.length)
    warning.push(
      'Los costes anteriores seguirán en el historial de la secundaria, sin sumarse al margen de la principal.'
    )
  const published = a.status === 'PUBLICADO' || !!a.publishedAt || !!a._count.portalListings
  const fields = preview.rows
    .filter((r) => r.missing)
    .map((r) => r.field)
    .filter((key) => {
      if (key === 'name' && source.capture) return false
      if (key === 'phone' || key === 'email' || key === 'name') return sameContact
      if (key === 'vin' && !/^[A-HJ-NPR-Z0-9]{17}$/.test(vehicleIdentifier(b.vin))) return false
      if (published && !['plate', 'vin'].includes(key)) return false
      return true
    })
  const labels = preview.rows.filter((r) => fields.includes(r.field)).map((r) => r.label)
  if (labels.length)
    effects.unshift(
      'Completar los campos vacíos de la principal con ' + labels.join(', ').toLowerCase() + '.'
    )
  effects.push(
    'Archivar la secundaria y enlazar su expediente original, con fotos, documentos, actividad y costes. Los datos distintos se conservan en origen.'
  )
  return {
    ...preview,
    blockers,
    effects,
    warning,
    fields,
    transferArrival,
    transferFollowUp,
    inspectionId: inspection?.id ?? null,
  }
}

function patchFor(source: MergeRecord, fields: ComparisonField[]) {
  const values = comparable(source)
  const seller: Prisma.SellerLeadUpdateInput = {}
  const vehicle: Prisma.VehicleUpdateInput = {}
  for (const key of fields) {
    if (key === 'name' || key === 'phone' || key === 'email') seller[key] = values[key]
    else Object.assign(vehicle, { [key]: values[key] })
  }
  return { seller, vehicle }
}

export async function mergeVehicles(
  input: MergeRequest,
  actorId: string,
  client?: LockCapableClient
) {
  if (input.confirmed !== true || input.targetId === input.sourceId)
    throw new VehicleMergeError('Confirma dos fichas diferentes.')
  const { targetId, sourceId } = input
  const reader = client ?? (await import('./db')).db
  // Solo resolver los IDs para tomar locks. El plan se calcula de nuevo dentro.
  const ids = await reader.$transaction((tx) =>
    tx.vehicle.findMany({
      where: { sellerLeadId: { in: [targetId, sourceId] } },
      select: { id: true },
    })
  )
  if (ids.length !== 2) throw new VehicleMergeError(changed)
  return withLockedRoots(
    [
      ...ids.map(({ id }) => ({ type: 'vehicle' as const, id })),
      { type: 'sellerLead', id: targetId },
      { type: 'sellerLead', id: sourceId },
    ],
    async (tx) => {
      const vehicleIds = Prisma.join(ids.map((v) => v.id))
      await tx.$queryRaw`SELECT id FROM work_orders WHERE vehicle_id IN (${vehicleIds}) ORDER BY id FOR UPDATE`
      await tx.$queryRaw`SELECT id FROM offers WHERE vehicle_id IN (${vehicleIds}) ORDER BY id FOR UPDATE`
      await tx.$queryRaw`SELECT id FROM vehicle_captures WHERE seller_lead_id IN (${targetId},${sourceId}) ORDER BY id FOR UPDATE`
      const { target, source } = await readMergePair(tx, targetId, sourceId)
      if (source.mergedIntoId === targetId) return targetId
      const a = target.vehicle,
        b = source.vehicle
      if (![a, b].every((v) => ids.some((x) => x.id === v.id))) throw new VehicleMergeError(changed)
      const plan = planMerge(target, source)
      if (plan.version !== input.version) throw new VehicleMergeError(changed)
      if (plan.blockers.length) throw new VehicleMergeError(plan.blockers[0])
      const patch = patchFor(source, plan.fields)
      if (plan.transferFollowUp) {
        patch.seller.nextActionType = source.nextActionType
        patch.seller.nextActionDueAt = source.nextActionDueAt
      }
      if (plan.transferArrival) {
        patch.vehicle.physicalArrivalAt = b.physicalArrivalAt
        if (b.physicalArrivalById)
          patch.vehicle.physicalArrivalBy = { connect: { id: b.physicalArrivalById } }
      }
      if (Object.keys(patch.vehicle).length)
        await tx.vehicle.update({ where: { id: a.id }, data: patch.vehicle })
      if (source.capture)
        await tx.vehicleCapture.update({
          where: { id: source.capture.id, sellerLeadId: sourceId },
          data: { sellerLeadId: targetId },
        })
      if (plan.inspectionId)
        await tx.workOrder.update({
          where: { id: plan.inspectionId, vehicleId: b.id },
          data: { vehicleId: a.id },
        })
      const now = new Date()
      await tx.sellerLead.update({
        where: { id: targetId },
        data: { ...patch.seller, updatedAt: now },
      })
      const write = await tx.sellerLead.updateMany({
        where: { id: sourceId, mergedIntoId: null, archivedAt: null },
        data: {
          mergedIntoId: targetId,
          archivedAt: now,
          archivedById: actorId,
          archiveReason: 'POSIBLE_DUPLICADO',
          mergeDetails: {
            actorId,
            targetVehicleId: a.id,
            sourceVehicleId: b.id,
            filled: plan.fields,
            arrival: plan.transferArrival,
            followUp: plan.transferFollowUp,
            inspectionId: plan.inspectionId,
            captureId: source.capture?.id ?? null,
          },
        },
      })
      if (write.count !== 1) throw new VehicleMergeError(changed)
      await tx.activity.createMany({
        data: [
          {
            type: 'NOTA',
            agentId: actorId,
            sellerLeadId: targetId,
            content: 'Ficha fusionada. Expediente de origen #' + sourceId.slice(-8),
          },
          {
            type: 'NOTA',
            agentId: actorId,
            sellerLeadId: sourceId,
            content: 'Ficha conservada como historial de #' + targetId.slice(-8),
          },
        ],
      })
      return targetId
    },
    { client }
  )
}
