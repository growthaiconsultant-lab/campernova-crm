import { afterAll, beforeAll, expect, it, vi } from 'vitest'
import { uniqueSuffix } from './db'
import { db } from '@/lib/db'
import { globalSearch } from '@/app/(backoffice)/search-actions'
import { readVehicleInventory } from '@/lib/vehicle-inventory'
import { emptyCriteria } from '@/lib/vehicle-inventory-filters'

vi.mock('@/lib/auth', () => ({ requireAuth: async () => ({ role: 'AGENTE' }) }))
vi.mock('@/lib/db', async () => ({ db: (await import('./db')).createGuardedTestPrisma() }))

const key = uniqueSuffix()
const seller = 'owner-' + key
const vehicle = 'van-' + uniqueSuffix()
const buyer = 'buyer-' + uniqueSuffix()

beforeAll(async () => {
  await db.sellerLead.create({
    data: {
      id: seller,
      name: 'Álvaro Núñez',
      phone: '+34 600 111 222',
      email: 'demo_1@example.test',
      vehicle: {
        create: {
          id: vehicle,
          brand: 'Citroën',
          model: 'Jumper XL',
          year: 2020,
          plate: '1234-XYZ',
          vin: 'VF7TEST0000123456',
        },
      },
    },
  })
  await db.buyerLead.create({
    data: {
      id: buyer,
      name: 'María Díaz',
      phone: '600123456',
      followupTitle: 'Busca Ford Transit',
    },
  })
  await db.buyerLead.create({
    data: {
      name: 'Alias Gómez',
      phone: '611000000',
      mergedIntoId: buyer,
      mergedAt: new Date(),
      archivedAt: new Date(),
    },
  })
})
afterAll(async () => {
  await db.buyerLead.deleteMany({ where: { mergedIntoId: buyer } })
  await db.buyerLead.deleteMany({ where: { id: buyer } })
  await db.vehicle.deleteMany({ where: { id: vehicle } })
  await db.sellerLead.deleteMany({ where: { id: seller } })
  await db.$disconnect()
})

it.each([
  'Citroën',
  'jumper',
  '1234-XYZ',
  '1234 xyz',
  '1234xyz',
  'CITROEN Jumper',
  'xl   nunez citroen',
  'álvaro',
  'VF7TEST',
  '2020 jumper',
  '2020 1234',
  '#' + seller.slice(-8).toUpperCase(),
  '#' + vehicle.slice(-8),
  '600111222',
  'demo_1@example.test',
])('localiza vehículo y vendedor por %s', async (query) => {
  const result = await globalSearch(query)
  expect(result.vehiculos.map((v) => v.id)).toContain(vehicle)
  expect(result.vendedores.map((s) => s.id)).toContain(seller)
})
it.each(['nunez jumper', '1234xyz', 'VF7TEST', 'citroen 2020', '#' + vehicle.slice(-8)])(
  'encuentra en inventario por %s',
  async (brand) => {
    const result = await readVehicleInventory(db, { ...emptyCriteria, brand }, 'createdAt:desc', 1)
    expect(result.vehicles.map((v) => v.id)).toContain(vehicle)
  }
)
it.each([
  'diaz maria',
  '600 123 456',
  'alias gomez',
  'Transit Ford',
  '#' + buyer.slice(-8),
  '+34 600 123 456',
])('devuelve el comprador canónico por %s', async (query) => {
  const result = await globalSearch(query)
  expect(result.compradores.map((b) => b.id)).toEqual([buyer])
})
it.each(['Jumper inexistente', '%%', 'demo%1', '___'])(
  'exige todos los términos literales de %s',
  async (query) => {
    const result = await globalSearch(query)
    expect(result.vehiculos.map((v) => v.id)).not.toContain(vehicle)
    expect(result.vendedores.map((s) => s.id)).not.toContain(seller)
  }
)

it('no expone bastidor ni correo en las sugerencias y respeta los filtros del inventario', async () => {
  const result = await globalSearch('VF7TEST')
  expect(JSON.stringify(result)).not.toMatch(/VF7TEST|demo_1@example/)
  const inventory = await readVehicleInventory(
    db,
    { ...emptyCriteria, brand: 'nunez', yearMin: '2021' },
    'createdAt:desc',
    1
  )
  expect(inventory.vehicles.map((v) => v.id)).not.toContain(vehicle)
})
