/**
 * PR5 — Subida de documento privado con compensación.
 *
 * Storage (Supabase) y PostgreSQL NO comparten una transacción distribuida. Para minimizar
 * objetos huérfanos, este orquestador sube el objeto y, si la persistencia de metadatos en
 * DB falla, ELIMINA el objeto recién subido (compensación inmediata) y propaga el error
 * original. Deps inyectables (cliente de storage ya acotado a su bucket + callback `persist`)
 * → testeable sin Supabase ni Prisma reales.
 */

/** Error técnico de una operación de Storage (NO un conflicto de negocio). */
export class StorageOperationError extends Error {
  constructor(message = 'Error al operar con el almacenamiento.') {
    super(message)
    this.name = 'StorageOperationError'
  }
}

/** Cliente de storage ya acotado a un bucket (equivalente a `supabase.storage.from(bucket)`). */
export type BucketScopedStorage = {
  upload: (
    path: string,
    bytes: ArrayBuffer,
    opts: { contentType: string; upsert: boolean }
  ) => Promise<{ error: unknown }>
  remove: (paths: string[]) => Promise<{ error: unknown }>
}

/**
 * Sube `bytes` a `path` (upsert:false → nunca sobrescribe un objeto existente) y ejecuta
 * `persist()` para crear los metadatos. Si `persist` falla, compensa eliminando el objeto y
 * relanza el error original. Si el upload falla, lanza `StorageOperationError` y no persiste.
 */
export async function uploadPrivateDocumentWithCompensation(args: {
  storage: BucketScopedStorage
  path: string
  bytes: ArrayBuffer
  contentType: string
  persist: () => Promise<void>
  reconcile?: () => Promise<{ url: string } | null>
}): Promise<void> {
  const { error } = await args.storage.upload(args.path, args.bytes, {
    contentType: args.contentType,
    upsert: false,
  })
  if (error) throw new StorageOperationError('No se pudo subir el archivo.')

  try {
    await args.persist()
  } catch (err) {
    // Si la respuesta se perdió después del commit, conservar la copia ganadora.
    // Si la lectura falla tampoco se borra un objeto de estado desconocido.
    const saved = await args.reconcile?.()
    if (saved?.url === args.path) return
    const removed = await args.storage.remove([args.path]).catch(() => ({ error: true }))
    if (removed.error) console.warn('[DOC-25] compensation_pending')
    if (saved) return
    throw err
  }
}
