import { EXPECTED_BUCKETS } from '../documents/reconciliation-core'
import { VEHICLE_DOCUMENTS_BUCKET } from '../supabase/storage'

export function shouldApplyDocuments(env: Record<string, string | undefined>) {
  if (
    env.VERCEL_ENV !== 'production' ||
    env.VERCEL_GIT_COMMIT_REF !== 'main' ||
    !env.VERCEL_GIT_COMMIT_MESSAGE?.split(/\r?\n/).includes('Apply-Storage: DOC-25')
  )
    return false
  if (
    env.NEXT_PUBLIC_SUPABASE_URL?.replace(/\/$/, '') !== 'https://bbmglaatlyilxutzomxd.supabase.co'
  )
    throw new Error('PROJECT_MISMATCH')
  return true
}

export function bucketChange(bucket: {
  id: string
  public: boolean
  file_size_limit?: number | null
  allowed_mime_types?: string[] | null
}) {
  const expected = EXPECTED_BUCKETS[VEHICLE_DOCUMENTS_BUCKET]
  const types = bucket.allowed_mime_types
  if (
    bucket.id !== VEHICLE_DOCUMENTS_BUCKET ||
    bucket.public !== false ||
    ![10485760, expected.fileSizeLimit].includes(bucket.file_size_limit ?? 0) ||
    !types?.includes('application/pdf') ||
    !types.includes('image/jpeg') ||
    types.some((m) => !expected.allowedMimeTypes.includes(m) && m !== 'image/gif')
  )
    throw new Error('UNEXPECTED_STORAGE')
  const allowedMimeTypes = Array.from(new Set([...types, 'image/heic', 'image/heif']))
  if (bucket.file_size_limit === expected.fileSizeLimit && allowedMimeTypes.length === types.length)
    return null
  return { public: false, fileSizeLimit: expected.fileSizeLimit, allowedMimeTypes }
}
