import { prepareDocumentTransfer } from '@/app/(backoffice)/operaciones/documentos/transfer-actions'
import type { TransferTarget } from './document-transfer'
import {
  ALLOWED_PRIVATE_DOCUMENT_TYPES,
  DocumentValidationError,
  INLINE_DOCUMENT_BYTES,
  validateDocumentFile,
} from './private-documents'

type Progress = (progress: number) => void
export const retryMessage =
  'No se pudo confirmar la subida. Comprueba la conexión y reintenta con el mismo archivo.'
class UploadError extends Error {}
export function transferError(error: unknown) {
  return error instanceof DocumentValidationError || error instanceof UploadError
    ? error.message
    : retryMessage
}

function upload(file: File, url: string, progress: Progress) {
  return new Promise<number>((resolve) => {
    const worker = new Worker('/document-transfer.js')
    function finish(status: number) {
      clearTimeout(timer)
      worker.terminate()
      resolve(status)
    }
    const timer = setTimeout(() => finish(0), 160000)
    worker.onmessage = ({ data }) => {
      if (typeof data.progress === 'number') progress(data.progress)
      else finish(data.status)
    }
    worker.onerror = () => finish(0)
    worker.postMessage({ file, url, key: process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY })
  })
}

export async function documentBody(
  original: File,
  target: TransferTarget,
  operationId: string,
  progress: Progress
) {
  const ext = original.name.split('.').pop()?.toLowerCase() ?? ''
  const inferred = ALLOWED_PRIVATE_DOCUMENT_TYPES.find((t) => t.ext.includes(ext))?.mime
  const file =
    (!original.type || original.type === 'application/octet-stream') && inferred
      ? new File([original], original.name, { type: inferred })
      : original
  const metadata = { fileName: file.name, mimeType: file.type, size: file.size }
  validateDocumentFile(metadata)
  const fd = new FormData()
  fd.set('operationId', operationId)
  if (file.size <= INLINE_DOCUMENT_BYTES) {
    fd.set('file', file)
    return fd
  }
  const bytes = await crypto.subtle.digest('SHA-256', await file.arrayBuffer())
  const checksum = Array.from(new Uint8Array(bytes), (b) => b.toString(16).padStart(2, '0')).join(
    ''
  )
  for (let attempt = 0; attempt < 2; attempt++) {
    progress(0)
    const result = await prepareDocumentTransfer(target, { ...metadata, checksum })
    if (!result.ok) throw new UploadError(result.error)
    const status = await upload(file, result.url, progress)
    if (status >= 200 && status < 300) {
      fd.set('receipt', JSON.stringify(result.ticket))
      progress(100)
      return fd
    }
    if (status === 413)
      throw new UploadError('El almacenamiento rechazó el tamaño del archivo. Máximo 25 MiB.')
    if (status === 400 || status === 415)
      throw new UploadError(
        'El almacenamiento rechazó el archivo. Comprueba el formato y el tamaño.'
      )
    if (status > 0 && status < 500 && status !== 408 && status !== 429) break
  }
  throw new UploadError(retryMessage)
}
