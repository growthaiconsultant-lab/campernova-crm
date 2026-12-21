'use server'

import { z } from 'zod'
import { revalidatePath } from 'next/cache'
import { db } from '@/lib/db'
import { registerPhysicalArrival } from '../vendedores/[id]/entry-actions'
import { requireAgente } from '@/lib/auth'
import { phonesMatch } from '@/lib/phone'
import {
  findDuplicateCaptureByPhone,
  isValidCaptureStatus,
  isValidPortal,
  splitCaptureTitle,
  PORTAL_LABELS,
} from '@/lib/captacion'
import { isValidLostReason } from '@/lib/lost-reason'
import { defaultNextActionData } from '@/lib/next-action'
import { runAndSavePreliminaryValuation } from '@/lib/valuation/save'
import { recalculateMatchesForVehicle } from '@/lib/matching'
import { convertCaptureTx, ConversionConflictError } from '@/lib/capture-conversion'
import type { CaptureStatus, LostReason } from '@prisma/client'

type Duplicate = { kind: 'capture'; id: string } | { kind: 'seller'; id: string; name: string }

type CreateInput = {
  listingUrl: string
  phone: string
  portal: string
  title?: string | null
  askingPrice?: number | null
  assignedToId?: string | null
}

/** F1: crea una captación de portal. Avisa de duplicados por teléfono. */
export async function createCapture(
  data: CreateInput,
  allowDuplicate = false
): Promise<{ error?: string; id?: string; duplicate?: Duplicate }> {
  const actor = await requireAgente()

  // CAP-1: captación progresiva — enlace y teléfono opcionales. Ausencia → null (nunca placeholder).
  const listingUrl = data.listingUrl?.trim() || null
  const phone = data.phone?.trim() || null
  if (!isValidPortal(data.portal)) return { error: 'Portal no válido' }

  // El aviso de duplicado por teléfono solo tiene sentido si se ha informado el teléfono.
  if (!allowDuplicate && phone) {
    const [captures, sellers] = await Promise.all([
      db.vehicleCapture.findMany({
        where: { sellerLeadId: null },
        select: { id: true, phone: true, status: true },
      }),
      db.sellerLead.findMany({
        where: { mergedIntoId: null },
        select: { id: true, name: true, phone: true },
      }),
    ])
    const dupCap = findDuplicateCaptureByPhone(phone, captures)
    if (dupCap) return { duplicate: { kind: 'capture', id: dupCap.id } }
    const dupSeller = sellers.find((s) => phonesMatch(s.phone, phone))
    if (dupSeller)
      return {
        duplicate: {
          kind: 'seller',
          id: dupSeller.id,
          name: dupSeller.name ?? 'Vendedor sin identificar',
        },
      }
  }

  const capture = await db.vehicleCapture.create({
    data: {
      listingUrl,
      phone,
      portal: data.portal,
      title: data.title?.trim() || null,
      askingPrice: data.askingPrice ?? null,
      assignedToId: data.assignedToId || actor.id,
      createdById: actor.id,
    },
  })

  revalidatePath('/captaciones')
  return { id: capture.id }
}

/**
 * F1: cambia el estado de una captación. RECHAZADO admite motivo.
 * (ENTRADA_AGENDADA con fecha se maneja en F2.)
 */
export async function updateCaptureStatus(
  id: string,
  status: string,
  rejectionReason?: string
): Promise<{ error?: string }> {
  await requireAgente()
  if (!isValidCaptureStatus(status)) return { error: 'Estado no válido' }

  if (status === 'CONVERTIDO')
    return { error: 'Vincula o crea la ficha de vendedor para convertir la captación.' }
  if (status === 'ENTRADA_AGENDADA' || status === 'VISITA_CONFIRMADA')
    return { error: 'Indica la fecha y hora para agendar la entrada.' }

  let reason: LostReason | null = null
  if (status === 'RECHAZADO' && rejectionReason) {
    if (!isValidLostReason(rejectionReason)) return { error: 'Motivo no válido' }
    reason = rejectionReason
  }

  const changed = await db.vehicleCapture.updateMany({
    where: { id, sellerLeadId: null },
    data: {
      status: status as CaptureStatus,
      ...(status === 'RECHAZADO' ? { rejectionReason: reason } : {}),
    },
  })

  if (!changed.count)
    return {
      error: 'La captación ya está vinculada a un vendedor o ha dejado de estar disponible.',
    }
  revalidatePath('/calendario')
  revalidatePath('/captaciones')
  return {}
}

/**
 * F2: agenda la Entrada (recepción del vehículo en la nave) con fecha/hora.
 * Pone el estado en ENTRADA_AGENDADA. La entrada aparece en el calendario.
 */
export async function scheduleEntrada(
  id: string,
  dateTimeIso: string,
  stage: 'ENTRADA_AGENDADA' | 'VISITA_CONFIRMADA' = 'ENTRADA_AGENDADA'
): Promise<{ error?: string }> {
  await requireAgente()
  if (stage !== 'ENTRADA_AGENDADA' && stage !== 'VISITA_CONFIRMADA')
    return { error: 'Etapa no válida' }
  const date = new Date(dateTimeIso)
  if (isNaN(date.getTime())) return { error: 'Fecha no válida' }

  const changed = await db.vehicleCapture.updateMany({
    where: { id, sellerLeadId: null },
    data:
      stage === 'VISITA_CONFIRMADA'
        ? { status: stage, visitScheduledAt: date }
        : { status: stage, entradaScheduledAt: date },
  })
  if (!changed.count)
    return {
      error: 'La captación ya está vinculada a un vendedor o ha dejado de estar disponible.',
    }

  revalidatePath('/captaciones')
  revalidatePath('/calendario')
  return {}
}

/**
 * F3: convierte una captación en un lead de vendedor (canal CN) + Vehicle
 * prellenado. Marca la captación CONVERTIDO y la vincula. Idempotente: si ya
 * está convertida, devuelve el lead existente. El comercial completa la ficha.
 */
export async function convertCaptureToSellerLead(
  id: string,
  intent: 'create'
): Promise<{ error?: string; sellerLeadId?: string; existing?: boolean }> {
  const actor = await requireAgente()
  if (
    !z
      .object({ id: z.string().trim().min(1).max(128), intent: z.literal('create') })
      .safeParse({ id, intent }).success
  ) {
    return { error: 'Elige expresamente si quieres vincular una ficha o crear una nueva.' }
  }

  const capture = await db.vehicleCapture.findUnique({
    where: { id },
    select: {
      id: true,
      listingUrl: true,
      phone: true,
      title: true,
      portal: true,
      askingPrice: true,
      notes: true,
      status: true,
      assignedToId: true,
      sellerLeadId: true,
    },
  })
  if (!capture) return { error: 'Captación no encontrada' }
  if (capture.sellerLeadId) {
    // Ya convertida → idempotente, devuelve el lead existente
    return { sellerLeadId: capture.sellerLeadId, existing: true }
  }

  const { brand, model } = splitCaptureTitle(capture.title)
  const originParts = [
    `Origen: captación de ${PORTAL_LABELS[capture.portal]} (${capture.listingUrl ?? ''}).`.trim(),
    capture.askingPrice ? `Pide ${Number(capture.askingPrice).toLocaleString('es-ES')} €.` : '',
    capture.notes ? `Observaciones: ${capture.notes}` : '',
  ].filter(Boolean)
  const originNote = originParts.join(' ')

  // Conversión ATÓMICA: reclamo de la captación (CAS) + vendedor + vehículo + vínculo +
  // trazas en una única transacción. Evita vendedores/vehículos huérfanos y dobles conversiones.
  let result: { sellerLeadId: string; vehicleId: string }
  try {
    result = await db.$transaction((tx) =>
      convertCaptureTx(tx, {
        captureId: id,
        sellerData: {
          // CAP-1: sin placeholders. El nombre se deja en null si el título no aporta uno; la
          // captación no trae email (→ null). El comercial completa la ficha luego.
          name: capture.title?.trim() || null,
          email: null,
          phone: capture.phone,
          canal: 'CN',
          intakeStatus: 'ADMITIDO',
          status: 'NUEVO',
          agentId: capture.assignedToId ?? actor.id,
          ...defaultNextActionData(),
          vehicle: {
            // CAP-1: la captación de portal NO conoce tipo/año/km/plazas → se dejan en null (nunca
            // placeholders como km:0); el comercial los completa luego en la ficha. Marca/modelo se
            // derivan del título si existe.
            create: {
              type: null,
              brand: brand || null,
              model: model || null,
              year: null,
              km: null,
              seats: null,
              conservationState: 'NORMAL',
              equipment: {},
              desiredPrice: capture.askingPrice ?? null,
              status: 'NUEVO',
            },
          },
          activities: {
            create: { type: 'NOTA', content: originNote },
          },
        },
        linkingNotePrefix: `Convertida a lead de vendedor desde captación (${PORTAL_LABELS[capture.portal]}).`,
      })
    )
  } catch (err) {
    // Conflicto de negocio esperado (ya convertida / carrera) → mensaje claro.
    if (err instanceof ConversionConflictError) return { error: err.message }
    // Error técnico inesperado → propágalo (no ocultarlo como conflicto).
    throw err
  }

  // Enriquecimiento derivado, tras el commit (no bloqueante, recomputable). A3: valoración
  // PRELIMINAR — no transiciona ni escribe denormalizados oficiales.
  await runAndSavePreliminaryValuation(
    result.vehicleId,
    {
      brand: brand || null,
      model: model || null,
      type: null,
      year: null,
      km: null,
      conservationState: 'NORMAL',
      equipment: {},
    },
    actor.id
  )
  await recalculateMatchesForVehicle(result.vehicleId, db)

  revalidatePath('/captaciones')
  revalidatePath('/vendedores')
  revalidatePath('/vehiculos')
  revalidatePath('/calendario')
  return { sellerLeadId: result.sellerLeadId }
}

type EditInput = {
  phone?: string | null
  notes?: string | null
  assignedToId?: string | null
  askingPrice?: number | null
  title?: string | null
  portal?: string | null
}

/** F1: edita campos de una captación (notas, responsable, precio, título, portal). */
export async function updateCapture(id: string, data: EditInput): Promise<{ error?: string }> {
  await requireAgente()

  if (data.portal != null && !isValidPortal(data.portal)) return { error: 'Portal no válido' }

  const capture = await db.vehicleCapture.findUnique({ where: { id }, select: { id: true } })
  if (!capture) return { error: 'Captación no encontrada' }

  await db.vehicleCapture.update({
    where: { id },
    data: {
      ...(data.phone !== undefined ? { phone: data.phone?.trim() || null } : {}),
      ...(data.notes !== undefined ? { notes: data.notes?.trim().slice(0, 1000) || null } : {}),
      ...(data.assignedToId !== undefined ? { assignedToId: data.assignedToId || null } : {}),
      ...(data.askingPrice !== undefined ? { askingPrice: data.askingPrice } : {}),
      ...(data.title !== undefined ? { title: data.title?.trim() || null } : {}),
      ...(data.portal != null ? { portal: data.portal as never } : {}),
    },
  })

  revalidatePath('/captaciones')
  return {}
}

/** La recepción usa el mismo vehículo, actor y registro idempotente que la ficha de entrada. */
export async function registerCaptureArrival(id: string): Promise<{ error?: string }> {
  await requireAgente()
  const capture = await db.vehicleCapture.findUnique({
    where: { id },
    select: { sellerLead: { select: { vehicle: { select: { id: true } } } } },
  })
  const vehicle = capture?.sellerLead?.vehicle
  if (!vehicle) return { error: 'Completa la ficha del vehículo antes de registrar su llegada.' }
  const result = await registerPhysicalArrival({ vehicleId: vehicle.id })
  if (!result.ok) return { error: result.error }
  revalidatePath('/captaciones')
  return {}
}
