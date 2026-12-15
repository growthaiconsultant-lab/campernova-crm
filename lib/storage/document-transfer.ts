import { createHash, randomUUID } from 'node:crypto'
import { z } from 'zod'
import { getSupabaseAdminClient } from '../supabase/admin'
import { VEHICLE_DOCUMENTS_BUCKET } from '../supabase/storage'
import {
  DocumentValidationError,
  INLINE_DOCUMENT_BYTES,
  MAX_PRIVATE_DOCUMENT_BYTES,
  validateDocumentFile,
  isHeifImage,
} from './private-documents'

export const transferTarget = z
  .object({
    kind: z.enum(['legal', 'delivery', 'vehicle', 'buyerLead', 'sellerLead']),
    id: z.string().regex(/^[a-zA-Z0-9_-]{1,100}$/),
  })
  .strict()
export type TransferTarget = z.infer<typeof transferTarget>
export const transferFile = z
  .object({
    fileName: z.string().min(1).max(255),
    mimeType: z.string().max(120),
    size: z.number().int().gt(INLINE_DOCUMENT_BYTES).max(MAX_PRIVATE_DOCUMENT_BYTES),
    checksum: z.string().regex(/^[a-f0-9]{64}$/),
  })
  .strict()
const receipt = transferFile.extend({ nonce: z.uuid() })
export const TEMP_FOLDER = 'crm-document-inbox'
export const uploadUnavailable =
  'No se pudo confirmar la subida. Comprueba la conexión y vuelve a intentarlo con el mismo archivo.'
const digest = (data: string | Buffer) => createHash('sha256').update(data).digest('hex')

/** El navegador nunca proporciona la ruta. El servidor firma solo este objeto de entrada. */
function inboxPath(actorId: string, target: TransferTarget, file: z.infer<typeof receipt>) {
  const { ext } = validateDocumentFile(file)
  const key = digest(
    JSON.stringify([
      actorId,
      target.kind,
      target.id,
      file.nonce,
      file.fileName,
      file.mimeType,
      file.size,
      file.checksum,
    ])
  )
  return TEMP_FOLDER + '/' + key + '.' + ext
}
export function newTransfer(
  actorId: string,
  target: TransferTarget,
  file: z.infer<typeof transferFile>
) {
  const ticket = { ...file, nonce: randomUUID() }
  return { ticket, path: inboxPath(actorId, target, ticket) }
}

export function documentRootId(
  fd: FormData,
  actorId: string,
  target: TransferTarget,
  bytes: ArrayBuffer
) {
  const value = fd.get('operationId')
  if (value === null) return undefined // compatibilidad con los formularios anteriores
  const operation = z.uuid().parse(value)
  return (
    'doc_' +
    digest(
      JSON.stringify([
        actorId,
        target.kind,
        target.id,
        operation,
        fd.get('category'),
        fd.get('name'),
        digest(Buffer.from(bytes)),
      ])
    )
  )
}

function checkHeader(file: File, bytes: Uint8Array) {
  const starts = (...b: number[]) => b.every((v, i) => bytes[i] === v)
  switch (file.type) {
    case 'application/pdf':
      return starts(37, 80, 68, 70, 45)
    case 'image/png':
      return starts(137, 80, 78, 71, 13, 10, 26, 10)
    case 'image/jpeg':
      return starts(255, 216, 255)
    case 'image/webp':
      return (
        starts(82, 73, 70, 70) &&
        String.fromCharCode(...Array.from(bytes.subarray(8, 12))) === 'WEBP'
      )
    case 'image/heic':
    case 'image/heif':
      return isHeifImage(bytes)
    case 'application/msword':
    case 'application/vnd.ms-excel':
      return starts(208, 207, 17, 224, 161, 177, 26, 225)
    default:
      return starts(80, 75, 3, 4)
  }
}
async function resolveDocumentFile(fd: FormData, actorId: string, target: TransferTarget) {
  const encoded = fd.get('receipt')
  if (encoded === null) {
    const inline = fd.get('file')
    if (!inline || typeof inline === 'string') return null
    validateDocumentFile({ fileName: inline.name, mimeType: inline.type, size: inline.size })
    if (inline.size > INLINE_DOCUMENT_BYTES) throw new Error('transfer_required')
    return inline
  }
  if (typeof encoded !== 'string' || encoded.length > 2048 || fd.has('file'))
    throw new Error('invalid_transfer')
  const ticket = receipt.parse(JSON.parse(encoded))
  const path = inboxPath(actorId, target, ticket)
  const bucket = getSupabaseAdminClient({ timeoutMs: 45000 }).storage.from(VEHICLE_DOCUMENTS_BUCKET)
  const { data, error } = await bucket.download(path)
  if (error || !data) throw new Error('unavailable')
  try {
    if (data.size !== ticket.size || data.type.split(';')[0] !== ticket.mimeType)
      throw new Error('metadata_mismatch')
    const bytes = await data.arrayBuffer()
    if (digest(Buffer.from(bytes)) !== ticket.checksum) throw new Error('checksum_mismatch')
    return new File([bytes], ticket.fileName, { type: ticket.mimeType })
  } finally {
    try {
      const removed = await bucket.remove([path])
      if (removed.error) console.warn('[DOC-25] cleanup_pending')
    } catch {
      console.warn('[DOC-25] cleanup_pending')
    }
  }
}

export async function receiveDocument(fd: FormData, actorId: string, target: TransferTarget) {
  try {
    const file = await resolveDocumentFile(fd, actorId, target)
    if (!file) return { ok: false as const, error: 'Archivo requerido' }
    if (fd.has('operationId') && !z.uuid().safeParse(fd.get('operationId')).success)
      return { ok: false as const, error: 'Solicitud inválida. Selecciona de nuevo el archivo.' }
    if (!checkHeader(file, new Uint8Array(await file.slice(0, 12).arrayBuffer())))
      return {
        ok: false as const,
        error:
          'El contenido del archivo no coincide con su formato. Exporta el documento de nuevo.',
      }
    return { ok: true as const, file }
  } catch (e) {
    if (e instanceof DocumentValidationError) return { ok: false as const, error: e.message }
    console.warn('[DOC-25] transfer_unconfirmed')
    return { ok: false as const, error: uploadUnavailable }
  }
}
