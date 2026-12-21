import { beforeEach, expect, it, vi } from 'vitest'

const mocks = vi.hoisted(() => ({
  guard: vi.fn(),
  merge: vi.fn(),
  preview: vi.fn(),
  search: vi.fn(),
  refresh: vi.fn(),
}))
vi.mock('@/lib/auth', () => ({ requireAgente: mocks.guard }))
vi.mock('@/lib/db', () => ({ db: {} }))
vi.mock('@/lib/vehicle-merge', () => ({ mergeVehicles: mocks.merge }))
vi.mock('@/lib/vehicle-merge-preview', () => ({
  readMergePair: mocks.preview,
  findVehicleCandidates: mocks.search,
}))
vi.mock('next/cache', () => ({ revalidatePath: mocks.refresh }))
import { searchForMerge, previewMerge, confirmMerge } from './actions'

const input = { targetId: 'a', sourceId: 'b', confirmed: true, version: 'a'.repeat(64) }
beforeEach(() => {
  vi.resetAllMocks()
})
it('exige acceso comercial antes de buscar, comparar y confirmar', async () => {
  mocks.guard.mockRejectedValue(new Error('sin acceso'))
  for (const call of [
    () => searchForMerge('a', 'ABC'),
    () => previewMerge(input),
    () => confirmMerge(input),
  ])
    await expect(call()).rejects.toThrow('sin acceso')
  for (const fn of [mocks.search, mocks.preview, mocks.merge]) expect(fn).not.toHaveBeenCalled()
})
it.each(['ADMIN', 'AGENTE'])(
  'el actor %s se obtiene del servidor y no del cliente',
  async (role) => {
    mocks.guard.mockResolvedValue({ role, id: 'actor' })
    mocks.merge.mockResolvedValue('a')
    expect(await confirmMerge(input)).toEqual({ id: 'a' })
    expect(mocks.merge).toHaveBeenCalledWith(input, 'actor')
    expect(mocks.refresh).toHaveBeenCalledWith('/vendedores/b')
  }
)
it('rechaza confirmaciones ausentes, versiones inválidas y datos sustituidos', async () => {
  for (const patch of [{ confirmed: false }, { version: '' }, { actorId: 'otro' }, { km: 5 }]) {
    expect(await confirmMerge({ ...input, ...patch })).toHaveProperty('error')
  }
  expect(mocks.merge).not.toHaveBeenCalled()
})
