'use server'

import { z } from 'zod'
import { revalidatePath } from 'next/cache'
import { requireAgente } from '@/lib/auth'
import { db } from '@/lib/db'
import { searchQuery } from '@/lib/commercial-search'
import { isLockError } from '@/lib/locking'
import {
  findVehicleCandidates,
  readMergePair,
  VehicleMergeError,
} from '@/lib/vehicle-merge-preview'
import { mergeVehicles, planMerge } from '@/lib/vehicle-merge'

const id = z.string().regex(/^[A-Za-z0-9_-]{1,128}$/)
const pair = z.object({ targetId: id, sourceId: id }).strict()
const confirmation = pair.extend({
  version: z.string().regex(/^[0-9a-f]{64}$/),
  confirmed: z.literal(true),
})

export async function searchForMerge(exclude: string, query: string) {
  await requireAgente()
  const parsed = z.object({ exclude: id, query: searchQuery }).safeParse({ exclude, query })
  if (!parsed.success) return []
  return findVehicleCandidates(db, parsed.data.exclude, parsed.data.query)
}

export async function previewMerge(raw: unknown) {
  await requireAgente()
  const parsed = pair.safeParse(raw)
  if (!parsed.success) return { error: 'Elige dos fichas válidas.' } as const
  try {
    const { target, source } = await readMergePair(db, parsed.data.targetId, parsed.data.sourceId)
    return { plan: planMerge(target, source) } as const
  } catch (e) {
    if (e instanceof VehicleMergeError) return { error: e.message } as const
    throw e
  }
}

export async function confirmMerge(raw: unknown) {
  const actor = await requireAgente()
  const parsed = confirmation.safeParse(raw)
  if (!parsed.success) return { error: 'Revisa las fichas y confirma que son el mismo vehículo.' }
  try {
    const result = await mergeVehicles(parsed.data, actor.id)
    for (const path of [
      '/vendedores',
      '/vehiculos',
      '/captaciones',
      '/calendario',
      '/dashboard',
      '/taller',
      '/vendedores/' + result,
      '/vendedores/' + parsed.data.sourceId,
    ])
      revalidatePath(path)
    return { id: result }
  } catch (e) {
    if (e instanceof VehicleMergeError || isLockError(e)) return { error: e.message }
    return { error: 'No se pudo confirmar la fusión. Actualiza las fichas antes de reintentar.' }
  }
}
