import { describe, it, expect, vi, beforeEach } from 'vitest'

vi.mock('next/cache', () => ({ revalidatePath: vi.fn() }))
vi.mock('@/lib/auth', () => ({ requireAgente: vi.fn() }))
vi.mock('@/lib/valuation/save', () => ({
  runAndSavePreliminaryValuation: vi.fn(() => Promise.resolve()),
}))
vi.mock('@/lib/matching', () => ({ recalculateMatchesForVehicle: vi.fn(() => Promise.resolve()) }))

// El servicio atómico se mockea; ConversionConflictError se mantiene REAL (importOriginal).
vi.mock('@/lib/capture-conversion', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/lib/capture-conversion')>()
  return { ...actual, convertCaptureTx: vi.fn() }
})

const { mockDb } = vi.hoisted(() => ({
  mockDb: {
    vehicleCapture: { findUnique: vi.fn(), updateMany: vi.fn() },
    $transaction: vi.fn(),
  },
}))
vi.mock('@/lib/db', () => ({ db: mockDb }))

import { requireAgente } from '@/lib/auth'
import { revalidatePath } from 'next/cache'
import { runAndSavePreliminaryValuation } from '@/lib/valuation/save'
import { convertCaptureTx, ConversionConflictError } from '@/lib/capture-conversion'
import { convertCaptureToSellerLead, updateCaptureStatus, scheduleEntrada } from './actions'

const capture = {
  id: 'cap-1',
  listingUrl: 'https://coches.net/x',
  phone: '600111222',
  title: 'Adria Coral',
  portal: 'COCHES_NET',
  askingPrice: 30000,
  notes: 'impecable',
  status: 'ENTRADA_AGENDADA',
  assignedToId: 'agent-1',
  sellerLeadId: null as string | null,
}

beforeEach(() => {
  vi.clearAllMocks()
  vi.mocked(requireAgente).mockResolvedValue({ id: 'agent-1', role: 'AGENTE' } as never)
  mockDb.$transaction.mockImplementation(async (fn: (tx: unknown) => Promise<unknown>) =>
    fn(mockDb)
  )
  vi.mocked(convertCaptureTx).mockResolvedValue({ sellerLeadId: 's1', vehicleId: 'v1' })
})

describe('convertCaptureToSellerLead · validaciones e idempotencia', () => {
  it('impide la conversión automática desde una pestaña antigua', async () => {
    // @ts-expect-error simulamos el cliente anterior sin decisión explícita
    expect(await convertCaptureToSellerLead('cap-1')).toHaveProperty('error')
    expect(mockDb.vehicleCapture.findUnique).not.toHaveBeenCalled()
  })

  it('error si la captación no existe', async () => {
    mockDb.vehicleCapture.findUnique.mockResolvedValue(null)
    const res = await convertCaptureToSellerLead('nope', 'create')
    expect(res).toEqual({ error: 'Captación no encontrada' })
    expect(convertCaptureTx).not.toHaveBeenCalled()
  })

  it('idempotente: si ya está convertida devuelve el lead existente sin tocar el servicio', async () => {
    mockDb.vehicleCapture.findUnique.mockResolvedValue({ ...capture, sellerLeadId: 's-existing' })
    const res = await convertCaptureToSellerLead('cap-1', 'create')
    expect(res).toEqual({ sellerLeadId: 's-existing', existing: true })
    expect(convertCaptureTx).not.toHaveBeenCalled()
  })
})

describe('convertCaptureToSellerLead · conversión atómica', () => {
  it('invoca el servicio y ejecuta tasación/matching/revalidación tras el commit', async () => {
    mockDb.vehicleCapture.findUnique.mockResolvedValue({ ...capture })
    const res = await convertCaptureToSellerLead('cap-1', 'create')
    expect(res).toEqual({ sellerLeadId: 's1' })

    const [, params] = vi.mocked(convertCaptureTx).mock.calls[0]
    expect(params.captureId).toBe('cap-1')
    expect(params.sellerData.canal).toBe('CN')
    expect(params.sellerData.intakeStatus).toBe('ADMITIDO')
    expect((params.sellerData.vehicle as { create: { brand: string } }).create.brand).toBe('Adria')

    expect(runAndSavePreliminaryValuation).toHaveBeenCalledWith(
      'v1',
      expect.any(Object),
      expect.any(String)
    )
    expect(revalidatePath).toHaveBeenCalledWith('/captaciones')
    expect(revalidatePath).toHaveBeenCalledWith('/vendedores')
  })

  it('traduce ConversionConflictError a { error } y NO ejecuta tasación ni revalida', async () => {
    mockDb.vehicleCapture.findUnique.mockResolvedValue({ ...capture })
    vi.mocked(convertCaptureTx).mockRejectedValue(new ConversionConflictError('capture'))

    const res = await convertCaptureToSellerLead('cap-1', 'create')
    expect(res).toEqual({ error: 'La captación ya ha sido convertida o su estado ha cambiado.' })
    expect(runAndSavePreliminaryValuation).not.toHaveBeenCalled()
    expect(revalidatePath).not.toHaveBeenCalled()
  })

  it('propaga un error técnico inesperado (no lo oculta) y NO ejecuta efectos', async () => {
    mockDb.vehicleCapture.findUnique.mockResolvedValue({ ...capture })
    vi.mocked(convertCaptureTx).mockRejectedValue(new Error('DB caída'))

    await expect(convertCaptureToSellerLead('cap-1', 'create')).rejects.toThrow('DB caída')
    expect(runAndSavePreliminaryValuation).not.toHaveBeenCalled()
    expect(revalidatePath).not.toHaveBeenCalled()
  })
})

describe('etapas del tablero', () => {
  it('pide la operación de conversión y una fecha para agendar', async () => {
    expect(await updateCaptureStatus('cap', 'CONVERTIDO')).toHaveProperty('error')
    expect(await updateCaptureStatus('cap', 'ENTRADA_AGENDADA')).toHaveProperty('error')
    expect(mockDb.vehicleCapture.updateMany).not.toHaveBeenCalled()
  })
  it('exige y guarda una fecha de visita independiente de la entrega', async () => {
    expect(await updateCaptureStatus('cap', 'VISITA_CONFIRMADA')).toHaveProperty('error')
    expect(await scheduleEntrada('cap', 'inválida', 'VISITA_CONFIRMADA')).toHaveProperty('error')
    mockDb.vehicleCapture.updateMany.mockResolvedValue({ count: 1 })
    const iso = '2026-11-19T14:00:00Z'
    expect(await scheduleEntrada('cap', iso, 'VISITA_CONFIRMADA')).toEqual({})
    expect(mockDb.vehicleCapture.updateMany).toHaveBeenCalledWith({
      where: { id: 'cap', sellerLeadId: null },
      data: { status: 'VISITA_CONFIRMADA', visitScheduledAt: new Date(iso) },
    })
  })
  it('un cambio de etapa o fecha desactualizado respeta la ficha ya vinculada', async () => {
    mockDb.vehicleCapture.updateMany.mockResolvedValue({ count: 0 })
    expect(await updateCaptureStatus('cap', 'EN_CURSO')).toHaveProperty('error')
    expect(await scheduleEntrada('cap', '2027-01-15T11:00:00Z')).toHaveProperty('error')
    for (const [query] of mockDb.vehicleCapture.updateMany.mock.calls)
      expect(query.where).toEqual({ id: 'cap', sellerLeadId: null })
  })
})
