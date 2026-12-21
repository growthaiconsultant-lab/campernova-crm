'use server'

import { z } from 'zod'
import { revalidatePath } from 'next/cache'
import { requireAgente } from '@/lib/auth'
import { db } from '@/lib/db'
import { findCaptureVehicles, linkCaptureTx } from '@/lib/capture-link'
import { searchQuery } from '@/lib/commercial-search'
import { ConversionConflictError } from '@/lib/capture-conversion'
import { buildEntryRoots, isEntryError } from '@/lib/entry'
import { withLockedRoots, isLockError } from '@/lib/locking'

export async function searchCaptureVehicles(query: string) {
  await requireAgente()
  const parsed = searchQuery.safeParse(query)
  return parsed.success ? findCaptureVehicles(db, parsed.data) : []
}

const id = z
  .string()
  .trim()
  .min(1)
  .max(128)
  .regex(/^[a-zA-Z0-9_-]+$/)
const linkSchema = z
  .object({ captureId: id, vehicleId: id, sellerLeadId: id, arrival: z.boolean() })
  .strict()

export async function linkCaptureVehicle(
  raw: unknown
): Promise<{ sellerLeadId?: string; error?: string }> {
  const actor = await requireAgente()
  const parsed = linkSchema.safeParse(raw)
  if (!parsed.success) return { error: 'Selecciona una ficha válida.' }
  const input = parsed.data
  try {
    await withLockedRoots(buildEntryRoots(input), (tx) => linkCaptureTx(tx, input, actor.id))
  } catch (error) {
    if (error instanceof ConversionConflictError || isEntryError(error) || isLockError(error)) {
      return { error: error.message }
    }
    throw error
  }
  for (const path of [
    '/captaciones',
    '/calendario',
    '/vendedores',
    '/vehiculos',
    '/dashboard',
    '/vendedores/' + input.sellerLeadId,
  ])
    revalidatePath(path)
  if (input.arrival) revalidatePath('/taller')
  return { sellerLeadId: input.sellerLeadId }
}
