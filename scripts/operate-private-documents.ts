// Operación única DOC-25. Builds normales, CI, previews y ramas no hacen llamadas.
import { bucketChange, shouldApplyDocuments } from '../lib/deploy/private-documents'
import { getSupabaseAdminClient } from '../lib/supabase/admin'
import { VEHICLE_DOCUMENTS_BUCKET } from '../lib/supabase/storage'

async function run() {
  if (!shouldApplyDocuments(process.env)) return
  const { storage } = getSupabaseAdminClient({ timeoutMs: 15000 })
  const read = async () => {
    const { data, error } = await storage.getBucket(VEHICLE_DOCUMENTS_BUCKET)
    if (error || !data) throw new Error('READ_FAILED')
    return data
  }
  const options = bucketChange(await read())
  if (options) {
    const { error } = await storage.updateBucket(VEHICLE_DOCUMENTS_BUCKET, options)
    if (error) throw new Error('UPDATE_FAILED')
  }
  const verified = await read()
  if (
    bucketChange(verified) ||
    options?.allowedMimeTypes.some((m) => !verified.allowed_mime_types?.includes(m))
  )
    throw new Error('POSTFLIGHT_FAILED')
  console.log('DOC-25 private storage verified')
}
run().catch(() => {
  console.error('DOC-25 storage verification failed')
  process.exitCode = 1
})
