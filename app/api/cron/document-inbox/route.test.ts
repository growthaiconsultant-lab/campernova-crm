import { afterEach, expect, it, vi } from 'vitest'
import { GET } from './route'
const bucket = vi.hoisted(() => ({ list: vi.fn(), remove: vi.fn() }))
vi.mock('@/lib/supabase/admin', () => ({
  getSupabaseAdminClient: () => ({ storage: { from: () => bucket } }),
}))
afterEach(() => {
  vi.unstubAllEnvs()
  vi.clearAllMocks()
})
it('exige secreto y solo elimina temporales reconocibles de más de 24 horas', async () => {
  vi.stubEnv('CRON_SECRET', 'qa')
  expect((await GET(new Request('https://example.test'))).status).toBe(401)
  expect(bucket.list).not.toHaveBeenCalled()
  const item = {
    id: 'qa',
    name: 'a'.repeat(64) + '.pdf',
    created_at: new Date(Date.now() - 90000000).toISOString(),
  }
  bucket.list.mockResolvedValue({
    data: [
      item,
      { ...item, name: '../qa.pdf' },
      { ...item, name: 'b'.repeat(64) + '.pdf', created_at: new Date().toISOString() },
    ],
  })
  bucket.remove.mockResolvedValue({ error: null })
  const response = await GET(
    new Request('https://example.test', { headers: { authorization: 'Bearer qa' } })
  )
  expect(response.status).toBe(200)
  expect(bucket.remove).toHaveBeenCalledWith(['crm-document-inbox/' + item.name])
})
