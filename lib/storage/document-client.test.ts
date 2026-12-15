import { afterEach, expect, it, vi } from 'vitest'
import { randomUUID } from 'node:crypto'
import { documentBody } from './document-client'
const prepare = vi.hoisted(() => vi.fn())
vi.mock('@/app/(backoffice)/operaciones/documentos/transfer-actions', () => ({
  prepareDocumentTransfer: prepare,
}))
afterEach(() => {
  vi.unstubAllGlobals()
  vi.resetAllMocks()
})
const target = { kind: 'legal' as const, id: 'sample' }
it('normaliza el MIME ausente y usa la vía pequeña sin firma', async () => {
  const fd = await documentBody(new File(['%PDF-'], 'qa.PDF'), target, randomUUID(), vi.fn())
  expect((fd.get('file') as File).type).toBe('application/pdf')
  expect(prepare).not.toHaveBeenCalled()
})
it('para 5 MiB reintenta una interrupción, informa del progreso y solo devuelve el recibo', async () => {
  const statuses = [0, 200]
  vi.stubGlobal(
    'Worker',
    class {
      onmessage!: (e: { data: unknown }) => void
      postMessage() {
        this.onmessage({ data: { progress: 45 } })
        this.onmessage({ data: { status: statuses.shift() } })
      }
      terminate() {}
    }
  )
  prepare.mockResolvedValue({ ok: true, url: 'https://example.test/qa', ticket: { nonce: 'qa' } })
  const progress = vi.fn()
  const operation = randomUUID()
  const fd = await documentBody(
    new File(['%PDF-', new Uint8Array(5 * 1024 * 1024)], 'qa.pdf', { type: 'application/pdf' }),
    target,
    operation,
    progress
  )
  expect(prepare).toHaveBeenCalledTimes(2)
  expect(progress).toHaveBeenCalledWith(45)
  expect(fd.has('file')).toBe(false)
  expect(fd.get('operationId')).toBe(operation)
  expect(fd.get('receipt')).toBe('{"nonce":"qa"}')
})
