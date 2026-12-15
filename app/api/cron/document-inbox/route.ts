import { isCronRequestAuthorized } from '@/lib/cron/auth'
import { getSupabaseAdminClient } from '@/lib/supabase/admin'
import { VEHICLE_DOCUMENTS_BUCKET } from '@/lib/supabase/storage'
import { TEMP_FOLDER } from '@/lib/storage/document-transfer'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

export async function GET(request: Request) {
  if (!isCronRequestAuthorized(request))
    return Response.json({ error: 'Unauthorized' }, { status: 401 })
  try {
    const bucket = getSupabaseAdminClient({ timeoutMs: 15000 }).storage.from(
      VEHICLE_DOCUMENTS_BUCKET
    )
    const { data, error } = await bucket.list(TEMP_FOLDER, {
      limit: 500,
      sortBy: { column: 'created_at', order: 'asc' },
    })
    if (error) throw new Error()
    const cutoff = Date.now() - 86400000
    const paths = data
      .filter(
        (x) =>
          x.id &&
          /^[a-f0-9]{64}\.(pdf|jpg|webp|png|heic|heif|docx?|xlsx?)$/.test(x.name) &&
          Date.parse(x.created_at ?? '') < cutoff
      )
      .map((x) => TEMP_FOLDER + '/' + x.name)
    if (paths.length && (await bucket.remove(paths)).error) throw new Error()
    return Response.json({ removed: paths.length })
  } catch {
    console.warn('[DOC-25] cleanup_failed')
    return Response.json({ error: 'cleanup_failed' }, { status: 500 })
  }
}
