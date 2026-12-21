import { afterAll, beforeAll, expect, it, vi } from 'vitest'
import { db } from '@/lib/db'
import { uniqueSuffix } from './db'
import { globalSearch } from '@/app/(backoffice)/search-actions'
import {
  linkCaptureVehicle,
  searchCaptureVehicles,
} from '@/app/(backoffice)/captaciones/link-actions'

const actor = vi.hoisted(() => ({ id: '', role: 'AGENTE' }))
vi.mock('@/lib/auth', () => ({ requireAgente: async () => actor, requireAuth: async () => actor }))
vi.mock('next/cache', () => ({ revalidatePath: vi.fn() }))
vi.mock('@/lib/db', async () => ({ db: (await import('./db')).createGuardedTestPrisma() }))

const marker = 'Captura' + uniqueSuffix()
const sellers: string[] = []
const captures: string[] = []
beforeAll(async () => {
  actor.id = (
    await db.user.create({
      data: { email: marker + '@example.test', name: marker, role: 'AGENTE' },
    })
  ).id
})
afterAll(async () => {
  await db.vehicleCapture.deleteMany({ where: { id: { in: captures } } })
  await db.workOrder.deleteMany({ where: { vehicle: { sellerLeadId: { in: sellers } } } })
  await db.sellerLead.deleteMany({ where: { id: { in: sellers } } })
  await db.user.delete({ where: { id: actor.id } })
  await db.$disconnect()
})
async function capture() {
  const item = await db.vehicleCapture.create({
    data: { createdById: actor.id, status: 'ENTRADA_AGENDADA', title: marker },
  })
  captures.push(item.id)
  return item.id
}
async function fixture() {
  const s = await db.sellerLead.create({
    data: {
      name: 'Prueba ' + marker,
      vehicle: {
        create: { brand: 'Citroën', model: 'Jumper ' + marker, plate: 'DEMO' + uniqueSuffix() },
      },
    },
    include: { vehicle: true },
  })
  sellers.push(s.id)
  return {
    captureId: await capture(),
    vehicleId: s.vehicle!.id,
    sellerLeadId: s.id,
    arrival: false,
  }
}
it('busca por matrícula, conserva la ficha manual y no registra una llegada sin confirmación', async () => {
  const input = await fixture()
  const before = await db.vehicle.findUniqueOrThrow({ where: { id: input.vehicleId } })
  const results = await searchCaptureVehicles(before.plate!)
  expect(results[0]).toMatchObject({ id: input.vehicleId, linked: false, received: false })
  expect(results[0].vehicle).toContain(before.plate)
  const n = await db.vehicle.count()
  expect(await linkCaptureVehicle(input)).toEqual({ sellerLeadId: input.sellerLeadId })
  expect(await db.vehicle.count()).toBe(n)
  expect(await db.vehicle.findUnique({ where: { id: input.vehicleId } })).toEqual(before)
  expect(await db.vehicleCapture.findUnique({ where: { id: input.captureId } })).toMatchObject({
    status: 'CONVERTIDO',
    sellerLeadId: input.sellerLeadId,
  })
  expect((await searchCaptureVehicles(before.plate!))[0].linked).toBe(true)
  expect((await globalSearch(before.plate!)).vendedores[0].sub).toContain(before.plate)
})
it('doble confirmación no duplica el vínculo, la llegada ni la inspección', async () => {
  const input = { ...(await fixture()), arrival: true }
  const twice = await Promise.all([linkCaptureVehicle(input), linkCaptureVehicle(input)])
  for (const result of twice) expect(result.sellerLeadId).toBe(input.sellerLeadId)
  const linked = await db.vehicle.findUniqueOrThrow({ where: { id: input.vehicleId } })
  expect(linked.physicalArrivalAt).not.toBeNull()
  expect(await db.workOrder.count({ where: { vehicleId: input.vehicleId } })).toBe(1)
  for (const type of ['NOTA', 'LLEGADA_REGISTRADA'] as const)
    expect(await db.activity.count({ where: { sellerLeadId: input.sellerLeadId, type } })).toBe(1)
})
it('dos captaciones compiten por una ficha y solo una queda vinculada', async () => {
  const input = await fixture()
  const other = await capture()
  const attempts = await Promise.all([
    linkCaptureVehicle(input),
    linkCaptureVehicle({ ...input, captureId: other }),
  ])
  expect(attempts.filter((x) => x.error)).toHaveLength(1)
  expect(await db.vehicleCapture.count({ where: { sellerLeadId: input.sellerLeadId } })).toBe(1)
})
it('dos fichas para la misma captación dejan solo una llegada y ninguna nota en la perdedora', async () => {
  const a = await fixture(),
    b = await fixture()
  const results = await Promise.all(
    [a, b].map((x) => linkCaptureVehicle({ ...x, captureId: a.captureId, arrival: true }))
  )
  expect(results.filter((x) => x.error)).toHaveLength(1)
  const loser = results[0].error ? a : b
  expect(await db.activity.count({ where: { sellerLeadId: loser.sellerLeadId } })).toBe(0)
  expect(await db.workOrder.count({ where: { vehicleId: loser.vehicleId } })).toBe(0)
})
it('un fallo al registrar la llegada revierte el vínculo y las notas', async () => {
  const input = await fixture()
  const id = actor.id
  try {
    actor.id = 'inexistente-' + uniqueSuffix()
    await expect(linkCaptureVehicle({ ...input, arrival: true })).rejects.toThrow()
    expect(await db.vehicleCapture.findUnique({ where: { id: input.captureId } })).toMatchObject({
      sellerLeadId: null,
      status: 'ENTRADA_AGENDADA',
    })
    expect(await db.activity.count({ where: { sellerLeadId: input.sellerLeadId } })).toBe(0)
  } finally {
    actor.id = id
  }
})
it('rechaza una ficha cambiada o descartada tras buscar, y no enlaza una captación rechazada', async () => {
  const input = await fixture(),
    other = await fixture()
  expect(await linkCaptureVehicle({ ...input, sellerLeadId: other.sellerLeadId })).toHaveProperty(
    'error'
  )
  await db.vehicleCapture.update({ where: { id: input.captureId }, data: { status: 'RECHAZADO' } })
  expect(await linkCaptureVehicle(input)).toHaveProperty('error')
  await db.sellerLead.update({ where: { id: other.sellerLeadId }, data: { status: 'DESCARTADO' } })
  expect(await linkCaptureVehicle(other)).toHaveProperty('error')
  expect(await searchCaptureVehicles(other.vehicleId)).toEqual([])
})
it('oculta de la barra global el descarte de cualquiera de las dos fichas, incluso por captación', async () => {
  const input = await fixture()
  const { sellerLeadId, vehicleId, captureId } = input
  await linkCaptureVehicle(input)
  expect((await globalSearch(captureId)).captaciones[0].id).toBe(captureId)
  for (const byOwner of [true, false]) {
    await db.sellerLead.update({
      where: { id: sellerLeadId },
      data: { status: byOwner ? 'DESCARTADO' : 'NUEVO' },
    })
    await db.vehicle.update({
      where: { id: vehicleId },
      data: { status: byOwner ? 'NUEVO' : 'DESCARTADO' },
    })
    expect(await globalSearch(vehicleId)).toMatchObject({ vendedores: [], vehiculos: [] })
    expect((await globalSearch(captureId)).captaciones).toEqual([])
    expect(await searchCaptureVehicles(vehicleId)).toEqual([])
  }
})
