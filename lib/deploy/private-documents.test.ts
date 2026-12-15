import { expect, it } from 'vitest'
import { shouldApplyDocuments, bucketChange } from './private-documents'
const env = {
  VERCEL_ENV: 'production',
  VERCEL_GIT_COMMIT_REF: 'main',
  VERCEL_GIT_COMMIT_MESSAGE: 'fix\n\nApply-Storage: DOC-25',
  NEXT_PUBLIC_SUPABASE_URL: 'https://bbmglaatlyilxutzomxd.supabase.co',
}
it('solo producción main explícita con el proyecto activo correcto', () => {
  expect(shouldApplyDocuments(env)).toBe(true)
  for (const diff of [
    { VERCEL_ENV: 'preview' },
    { VERCEL_GIT_COMMIT_REF: 'test' },
    { VERCEL_GIT_COMMIT_MESSAGE: 'sin marcador' },
  ])
    expect(shouldApplyDocuments({ ...env, ...diff })).toBe(false)
  expect(() =>
    shouldApplyDocuments({ ...env, NEXT_PUBLIC_SUPABASE_URL: 'https://example.test' })
  ).toThrow()
})
it('preflight privado, aditivo e idempotente', () => {
  const original = {
    id: 'vehicle-documents',
    public: false,
    file_size_limit: 10485760,
    allowed_mime_types: ['application/pdf', 'image/jpeg'],
  }
  const options = bucketChange(original)!
  expect(options).toEqual({
    public: false,
    fileSizeLimit: 26214400,
    allowedMimeTypes: [...original.allowed_mime_types, 'image/heic', 'image/heif'],
  })
  expect(
    bucketChange({
      ...original,
      file_size_limit: options.fileSizeLimit,
      allowed_mime_types: options.allowedMimeTypes,
    })
  ).toBeNull()
  for (const diff of [
    { public: true },
    { id: 'vehicle-photos' },
    { file_size_limit: 0 },
    { allowed_mime_types: null },
  ])
    expect(() => bucketChange({ ...original, ...diff })).toThrow()
})
