'use server'
import { requireAgente, requireCanEditEntregas, requireRole } from '@/lib/auth'
import { db } from '@/lib/db'
import { OPERATIONAL_DOCUMENT_ROLES } from '@/lib/operations-policy'
import { operationalWritesPaused, OPS1_PAUSED_MESSAGE } from '@/lib/operations-control'
import { OPERATIONAL_MIMES } from '@/lib/operational-documents'
import { getSupabaseAdminClient } from '@/lib/supabase/admin'
import { VEHICLE_DOCUMENTS_BUCKET } from '@/lib/supabase/storage'
import {
  newTransfer,
  transferFile,
  transferTarget,
  uploadUnavailable,
} from '@/lib/storage/document-transfer'
import { DocumentValidationError } from '@/lib/storage/private-documents'

export async function prepareDocumentTransfer(destination: unknown, metadata: unknown) {
  const target = transferTarget.safeParse(destination)
  const file = transferFile.safeParse(metadata)
  if (!target.success || !file.success)
    return { ok: false as const, error: 'Archivo o destino no válido. Máximo 25 MiB.' }
  const { kind, id } = target.data
  const actor = await (kind === 'legal'
    ? requireAgente()
    : kind === 'delivery'
      ? requireCanEditEntregas()
      : requireRole(OPERATIONAL_DOCUMENT_ROLES))
  const operational = kind !== 'legal' && kind !== 'delivery'
  if (operational && operationalWritesPaused())
    return { ok: false as const, error: OPS1_PAUSED_MESSAGE }
  if (operational && !OPERATIONAL_MIMES.includes(file.data.mimeType))
    return { ok: false as const, error: 'Adjunta un PDF o una imagen compatible.' }
  try {
    const { path, ticket } = newTransfer(actor.id, target.data, file.data)
    const exists =
      kind === 'delivery'
        ? await db.delivery.count({
            where: {
              id,
              kind: 'VENTA',
              offerId: { not: null },
              buyerLeadId: { not: null },
              status: { notIn: ['COMPLETADA', 'CANCELADA'] },
            },
          })
        : kind === 'buyerLead'
          ? await db.buyerLead.count({ where: { id } })
          : kind === 'sellerLead'
            ? await db.sellerLead.count({ where: { id, mergedIntoId: null } })
            : await db.vehicle.count({ where: { id, sellerLead: { mergedIntoId: null } } })
    if (!exists)
      return {
        ok: false as const,
        error: 'No se puede adjuntar a este destino. Verifica la ficha y su estado.',
      }
    const storage = getSupabaseAdminClient({ timeoutMs: 15000 }).storage.from(
      VEHICLE_DOCUMENTS_BUCKET
    )
    const { data, error } = await storage.createSignedUploadUrl(path, { upsert: false })
    if (error || !data) throw new Error('unavailable')
    return { ok: true as const, url: data.signedUrl, ticket }
  } catch (e) {
    if (e instanceof DocumentValidationError) return { ok: false as const, error: e.message }
    console.warn('[DOC-25] prepare_failed')
    return { ok: false as const, error: uploadUnavailable }
  }
}
