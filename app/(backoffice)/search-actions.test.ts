import { beforeEach, describe, expect, it, vi } from 'vitest'

vi.mock('@/lib/auth', () => ({ requireAuth: vi.fn() }))
vi.mock('@/lib/db', () => ({
  db: { $queryRaw: vi.fn() },
}))

import { requireAuth } from '@/lib/auth'
import { db } from '@/lib/db'
import { globalSearch } from './search-actions'

const authMock = vi.mocked(requireAuth)
const query = vi.mocked(db.$queryRaw)

function mockRole(role: 'ADMIN' | 'AGENTE' | 'TALLER' | 'ENTREGAS' | 'MARKETING') {
  authMock.mockResolvedValue({ role } as never)
}

describe('globalSearch', () => {
  beforeEach(() => {
    vi.resetAllMocks()
    query.mockResolvedValue([])
  })

  it('no consulta entidades con una búsqueda de menos de dos caracteres', async () => {
    mockRole('ADMIN')

    await expect(globalSearch(' a ')).resolves.toEqual({
      compradores: [],
      vendedores: [],
      vehiculos: [],
      captaciones: [],
    })
    expect(query).not.toHaveBeenCalled()
  })

  it.each(['a'.repeat(201), 'f\0ord', null, { q: 'ford' }])(
    'rechaza la entrada inválida antes de consultar',
    async (value) => {
      mockRole('AGENTE')
      await globalSearch(value as string)
      expect(query).not.toHaveBeenCalled()
    }
  )

  it('construye destinos exactos para un usuario comercial autorizado', async () => {
    mockRole('ADMIN')
    query.mockResolvedValueOnce([
      { id: 'buyer-1', name: 'Comprador Test', phone: '600000000', status: 'NUEVO' },
    ])
    query.mockResolvedValueOnce([
      {
        id: 'seller-1',
        name: 'Vendedor Test',
        vehicleId: 'vehicle-1',
        brand: 'Ford',
        model: 'Transit',
        year: 2020,
      },
    ])
    query.mockResolvedValueOnce([
      {
        id: 'vehicle-1',
        brand: 'Ford',
        model: 'Transit',
        year: 2020,
        plate: '0000AAA',
        status: 'PUBLICADO',
        sellerLeadId: 'seller-1',
      },
    ])
    query.mockResolvedValueOnce([
      {
        id: 'capture-active',
        title: 'Captación activa',
        phone: null,
        status: 'EN_CURSO',
        sellerLeadId: null,
      },
      {
        id: 'capture-converted',
        title: 'Captación convertida',
        phone: null,
        status: 'CONVERTIDO',
        sellerLeadId: 'seller-2',
      },
    ])

    const results = await globalSearch('ford')

    expect(results.compradores[0]?.href).toBe('/compradores/buyer-1')
    expect(results.vendedores[0]?.href).toBe('/vendedores/seller-1')
    expect(results.vendedores[0]?.sub).toBe('Ford Transit (2020)')
    expect(results.vehiculos[0]?.href).toBe('/vendedores/seller-1')
    expect(results.captaciones.map((hit) => hit.href)).toEqual([
      '/captaciones?focus=capture-active',
      '/vendedores/seller-2',
    ])
  })

  it.each(['TALLER', 'ENTREGAS', 'MARKETING'] as const)(
    'no consulta ni devuelve resultados comerciales al rol %s',
    async (role) => {
      mockRole(role)

      await expect(globalSearch('ford')).resolves.toEqual({
        compradores: [],
        vendedores: [],
        vehiculos: [],
        captaciones: [],
      })
      expect(query).not.toHaveBeenCalled()
    }
  )

  it('permite las mismas queries al rol AGENTE', async () => {
    mockRole('AGENTE')

    await globalSearch('ford')

    expect(query).toHaveBeenCalledTimes(4)
  })

  it('propaga la ausencia de sesión antes de consultar datos', async () => {
    authMock.mockRejectedValue(new Error('NEXT_REDIRECT'))

    await expect(globalSearch('ford')).rejects.toThrow('NEXT_REDIRECT')
    expect(query).not.toHaveBeenCalled()
  })

  it('devuelve grupos vacíos cuando no existe ninguna entidad coincidente', async () => {
    mockRole('ADMIN')

    await expect(globalSearch('inexistente')).resolves.toEqual({
      compradores: [],
      vendedores: [],
      vehiculos: [],
      captaciones: [],
    })
  })
})
