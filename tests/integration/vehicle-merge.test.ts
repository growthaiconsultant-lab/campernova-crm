import { afterAll, afterEach, beforeEach, it, expect } from 'vitest'
import { mergeVehicles, planMerge } from '@/lib/vehicle-merge'
import { readVehicleInventory } from '@/lib/vehicle-inventory'
import { emptyCriteria } from '@/lib/vehicle-inventory-filters'
import { readCommercialSearch } from '@/lib/commercial-search'
import type { VehicleStatus } from '@prisma/client'

import { createGuardedTestPrisma, uniqueSuffix, withRollbackTransaction } from './db'
import { findVehicleCandidates, readMergePair, describePair } from '@/lib/vehicle-merge-preview'

const db = createGuardedTestPrisma()
afterAll(async () => {
  await db.$disconnect()
})
it('buscar, revisar e invertir las fichas no escribe ni expone documentos o datos técnicos de almacenamiento', async () => {
  await withRollbackTransaction(db, async (tx) => {
    const suffix = uniqueSuffix()
    const make = (plate: string) =>
      tx.sellerLead.create({
        data: {
          name: 'Prueba ' + suffix,
          phone: '600000000',
          gdprConsentIp: '192.0.2.1',
          vehicle: { create: { brand: 'Prueba', plate, year: 2022 } },
        },
        include: { vehicle: true },
      })
    const a = await make('0000 XXX'),
      b = await make('0000-XXX')
    await tx.vehicleDocument.create({
      data: {
        vehicleId: b.vehicle!.id,
        name: 'prueba',
        category: 'FICHA_TECNICA',
        url: 'ruta-privada',
      },
    })
    const results = await findVehicleCandidates(tx, a.id, '0000XXX ' + suffix)
    expect(results.map((x) => x.id)).toEqual([b.id])
    const pair = await readMergePair(tx, a.id, b.id)
    const p = describePair(pair.target, pair.source)
    const inverse = describePair(pair.source, pair.target)
    expect(inverse.version).not.toBe(p.version)
    expect(p.matches).toContain('Matrícula')
    expect(p.source.history['Documentos de vehículo y vendedor']).toBe(1)
    expect(JSON.stringify(p)).not.toMatch(/ruta-privada|192\.0\.2\.1/)
    expect(await readMergePair(tx, a.id, b.id)).toEqual(pair)
    await expect(readMergePair(tx, a.id, a.id)).rejects.toThrow('diferentes')
    await expect(readMergePair(tx, a.id, 'no-' + suffix)).rejects.toThrow('admitidas')
  })
})

let actorId: string
const sellers: string[] = []
const vehicles: string[] = []
beforeEach(async () => {
  actorId = (
    await db.user.create({ data: { name: 'Prueba', email: uniqueSuffix() + '@example.test' } })
  ).id
})
afterEach(async () => {
  await db.vehicleCapture.deleteMany({ where: { createdById: actorId } })
  await db.workOrder.deleteMany({ where: { vehicleId: { in: vehicles } } })
  await db.sellerLead.deleteMany({ where: { id: { in: sellers }, mergedIntoId: { not: null } } })
  await db.sellerLead.deleteMany({ where: { id: { in: sellers } } })
  await db.user.delete({ where: { id: actorId } })
  sellers.length = vehicles.length = 0
})

async function fixture(suffix: string, source = false, status: VehicleStatus = 'NUEVO') {
  const lead = await db.sellerLead.create({
    data: {
      name: source ? 'Origen ' + suffix : 'Principal ' + suffix,
      phone: '600000000',
      vehicle: {
        create: {
          status,
          brand: 'Marca ' + suffix,
          model: source ? 'Origen' : 'Principal',
          plate: source ? '0000 XXX' : '0000-XXX',
          km: source ? 100 : null,
          salePrice: source ? '1250.99' : null,
        },
      },
    },
    include: { vehicle: true },
  })
  sellers.push(lead.id)
  vehicles.push(lead.vehicle!.id)
  return { id: lead.id, v: lead.vehicle!.id }
}
async function request(targetId: string, sourceId: string) {
  const { target, source } = await readMergePair(db, targetId, sourceId)
  const plan = planMerge(target, source)
  return { targetId, sourceId, version: plan.version, confirmed: true as const }
}
async function reception(id: string, v: string) {
  const at = new Date('2026-01-03T11:00:00Z')
  await db.vehicle.update({
    where: { id: v },
    data: { physicalArrivalAt: at, physicalArrivalById: actorId },
  })
  const inspection = await db.workOrder.create({
    data: {
      vehicleId: v,
      kind: 'INSPECCION_ENTRADA',
      description: 'Revisión',
      assignedToId: actorId,
    },
  })
  const capture = await db.vehicleCapture.create({
    data: {
      sellerLeadId: id,
      status: 'CONVERTIDO',
      createdById: actorId,
      title: 'Captación ' + uniqueSuffix(),
      notes: 'Mantener',
    },
  })
  return { at, inspection, capture }
}

it('doble envío conserva datos, archivos, importes, autor, captura, llegada y orden. Solo hay una principal y se localiza por la referencia antigua', async () => {
  const suffix = uniqueSuffix(),
    a = await fixture(suffix),
    b = await fixture(suffix, true)
  const { at, inspection, capture } = await reception(b.id, b.v)
  const doc = await db.vehicleDocument.create({
    data: { vehicleId: b.v, name: 'Prueba', url: 'ruta-privada', category: 'FICHA_TECNICA' },
  })
  const photo = await db.vehiclePhoto.create({
    data: { vehicleId: b.v, url: 'foto-prueba', order: 0 },
  })
  const cost = await db.vehicleCost.create({
    data: {
      vehicleId: b.v,
      category: 'OTRO',
      amount: '245.17',
      description: 'Taller',
      createdById: actorId,
    },
  })
  const note = await db.activity.create({
    data: { type: 'NOTA', content: 'Original', sellerLeadId: b.id },
  })
  const original = await db.vehicle.findUnique({ where: { id: b.v } })
  const input = await request(a.id, b.id)
  const results = await Promise.all([
    mergeVehicles(input, actorId, db),
    mergeVehicles(input, actorId, db),
  ])
  expect(results).toEqual([a.id, a.id])
  expect(await db.vehicle.findUnique({ where: { id: a.v } })).toMatchObject({
    km: 100,
    model: 'Principal',
    plate: '0000-XXX',
    salePrice: null,
    physicalArrivalAt: at,
    physicalArrivalById: actorId,
    entryValidatedAt: null,
  })
  expect(await db.vehicle.findUnique({ where: { id: b.v } })).toEqual(original)
  expect(await db.sellerLead.findUnique({ where: { id: b.id } })).toMatchObject({
    mergedIntoId: a.id,
    archivedById: actorId,
    mergeDetails: { inspectionId: inspection.id, captureId: capture.id },
  })
  expect(await db.workOrder.findUnique({ where: { id: inspection.id } })).toMatchObject({
    vehicleId: a.v,
    assignedToId: actorId,
  })
  expect(await db.vehicleCapture.findUnique({ where: { id: capture.id } })).toMatchObject({
    sellerLeadId: a.id,
    notes: 'Mantener',
  })
  expect(await db.vehicleDocument.findUnique({ where: { id: doc.id } })).toEqual(doc)
  expect(await db.vehiclePhoto.findUnique({ where: { id: photo.id } })).toEqual(photo)
  expect(await db.vehicleCost.findUnique({ where: { id: cost.id } })).toEqual(cost)
  expect(await db.activity.findUnique({ where: { id: note.id } })).toEqual(note)
  expect(await db.activity.count({ where: { sellerLeadId: { in: [a.id, b.id] } } })).toBe(3)
  expect((await readCommercialSearch(db, b.v)).vehicles.map((v) => v.id)).toEqual([a.v])
  expect(
    (
      await readVehicleInventory(db, { ...emptyCriteria, brand: suffix }, 'createdAt:desc', 1)
    ).vehicles.map((v) => v.id)
  ).toEqual([a.v])
  await expect(
    db.vehicle.update({ where: { id: b.v }, data: { status: 'PUBLICADO' } })
  ).rejects.toThrow()
  await expect(
    db.sellerLead.update({ where: { id: b.id }, data: { archivedAt: null } })
  ).rejects.toThrow()
})
it('impide dos fusiones inversas y no encadena una principal ya fusionada', async () => {
  const suffix = uniqueSuffix(),
    a = await fixture(suffix),
    b = await fixture(suffix, true),
    c = await fixture(suffix)
  const input = await request(a.id, b.id),
    reverse = await request(b.id, a.id)
  const result = await Promise.allSettled([
    mergeVehicles(input, actorId, db),
    mergeVehicles(reverse, actorId, db),
  ])
  expect(result.filter((x) => x.status === 'fulfilled')).toHaveLength(1)
  const parent = result[0].status === 'fulfilled' ? a : b
  await expect(mergeVehicles(await request(c.id, parent.id), actorId, db)).rejects.toThrow(/agrupa/)
})
it('rechaza una previsualización obsoleta incluso si solo cambia la actividad', async () => {
  const suffix = uniqueSuffix(),
    a = await fixture(suffix),
    b = await fixture(suffix, true)
  const input = await request(a.id, b.id)
  await db.activity.create({ data: { type: 'NOTA', sellerLeadId: b.id } })
  await expect(mergeVehicles(input, actorId, db)).rejects.toThrow(/han cambiado/)
})
it('un fallo de integridad revierte la copia de campos y el traslado de inspección y captación', async () => {
  const suffix = uniqueSuffix(),
    a = await fixture(suffix),
    b = await fixture(suffix, true)
  const { inspection, capture } = await reception(b.id, b.v)
  await expect(
    mergeVehicles(await request(a.id, b.id), 'inexistente-' + suffix, db)
  ).rejects.toThrow()
  expect(await db.workOrder.findUnique({ where: { id: inspection.id } })).toEqual(inspection)
  expect(await db.vehicleCapture.findUnique({ where: { id: capture.id } })).toEqual(capture)
  expect(await db.vehicle.findUnique({ where: { id: a.v } })).toMatchObject({
    physicalArrivalAt: null,
    km: null,
  })
  expect(await db.sellerLead.findUnique({ where: { id: b.id } })).toMatchObject({
    archivedAt: null,
    mergedIntoId: null,
  })
})
it.each(['PUBLICADO', 'VENDIDO', 'RESERVADO', 'DESCARTADO'] as const)(
  'protege la secundaria con estado %s',
  async (status) => {
    const suffix = uniqueSuffix(),
      a = await fixture(suffix),
      b = await fixture(suffix, true, status)
    await expect(mergeVehicles(await request(a.id, b.id), actorId, db)).rejects.toThrow()
  }
)
it('bloquea matrículas, bastidores, captaciones e inspecciones incompatibles sin escribir', async () => {
  const suffix = uniqueSuffix(),
    a = await fixture(suffix),
    b = await fixture(suffix, true)
  await reception(a.id, a.v)
  await reception(b.id, b.v)
  await db.vehicle.update({ where: { id: a.v }, data: { vin: 'AA', plate: 'AAA' } })
  await db.vehicle.update({ where: { id: b.v }, data: { vin: 'BB', plate: 'BBB' } })
  const { target, source } = await readMergePair(db, a.id, b.id)
  const p = planMerge(target, source)
  for (const reason of ['Matrícula', 'Bastidor', 'captación', 'inspecciones'])
    expect(p.blockers.join(' ')).toContain(reason)
  await expect(mergeVehicles(await request(a.id, b.id), actorId, db)).rejects.toThrow(
    /incompatibles/
  )
  expect(await readMergePair(db, a.id, b.id)).toEqual({ target, source })
})

it('solo una principal puede recibir la misma secundaria y conserva el seguimiento sin trasladar consentimientos', async () => {
  const suffix = uniqueSuffix()
  const a = await fixture(suffix),
    b = await fixture(suffix, true),
    c = await fixture(suffix)
  const due = new Date('2027-01-19T13:00:00Z')
  await db.sellerLead.update({
    where: { id: b.id },
    data: {
      nextActionType: 'LLAMAR',
      nextActionDueAt: due,
      gdprConsentIp: '192.0.2.1',
      gdprConsentAt: new Date(),
    },
  })
  const requests = await Promise.all([request(a.id, b.id), request(c.id, b.id)])
  const results = await Promise.allSettled(
    requests.map((input) => mergeVehicles(input, actorId, db))
  )
  expect(results.filter((x) => x.status === 'fulfilled')).toHaveLength(1)
  const source = await db.sellerLead.findUniqueOrThrow({ where: { id: b.id } })
  expect(source.gdprConsentIp).toBe('192.0.2.1')
  expect(await db.sellerLead.findUnique({ where: { id: source.mergedIntoId! } })).toMatchObject({
    nextActionType: 'LLAMAR',
    nextActionDueAt: due,
    gdprConsentAt: null,
    gdprConsentIp: null,
  })
})
it('no toma una matrícula provisional como prueba ni cambia la descripción de una principal publicada', async () => {
  const suffix = uniqueSuffix(),
    a = await fixture(suffix, false, 'PUBLICADO'),
    b = await fixture(suffix, true)
  await db.vehicle.updateMany({ where: { id: { in: [a.v, b.v] } }, data: { plate: 'PENDIENTE' } })
  await db.sellerLead.update({ where: { id: a.id }, data: { phone: null } })
  await expect(mergeVehicles(await request(a.id, b.id), actorId, db)).rejects.toThrow(/coincidente/)
  await db.vehicle.updateMany({ where: { id: { in: [a.v, b.v] } }, data: { plate: '0000XXX' } })
  await mergeVehicles(await request(a.id, b.id), actorId, db)
  expect(await db.vehicle.findUnique({ where: { id: a.v } })).toMatchObject({
    km: null,
    model: 'Principal',
    status: 'PUBLICADO',
  })
})
