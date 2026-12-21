import { beforeEach, expect, it, vi } from 'vitest'

vi.mock('next/cache', () => ({ revalidatePath: vi.fn() }))
vi.mock('@/lib/auth', () => ({ requireAgente: vi.fn() }))
vi.mock('@/lib/db', () => ({ db: { $queryRaw: vi.fn(), $transaction: vi.fn() } }))

import { requireAgente } from '@/lib/auth'
import { db } from '@/lib/db'
import { linkCaptureVehicle, searchCaptureVehicles } from './link-actions'

beforeEach(() => {
  vi.resetAllMocks()
})

it('comprueba permisos antes de sugerir o vincular', async () => {
  vi.mocked(requireAgente).mockRejectedValue(new Error('denegado'))
  await expect(searchCaptureVehicles('Ford')).rejects.toThrow('denegado')
  await expect(
    linkCaptureVehicle({ captureId: 'c', vehicleId: 'v', sellerLeadId: 's', arrival: true })
  ).rejects.toThrow('denegado')
  expect(db.$queryRaw).not.toHaveBeenCalled()
  expect(db.$transaction).not.toHaveBeenCalled()
})
it('rechaza búsquedas vacías y vínculos sin decisión de llegada', async () => {
  expect(await searchCaptureVehicles('  ')).toEqual([])
  expect(
    await linkCaptureVehicle({ captureId: 'c', vehicleId: 'v', sellerLeadId: 's' })
  ).toHaveProperty('error')
  expect(db.$queryRaw).not.toHaveBeenCalled()
  expect(db.$transaction).not.toHaveBeenCalled()
})
