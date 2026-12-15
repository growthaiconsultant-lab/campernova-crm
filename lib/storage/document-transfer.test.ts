import { it, expect, vi, beforeEach } from 'vitest'
import { createHash, randomUUID } from 'node:crypto'
import { documentRootId, newTransfer, receiveDocument, transferFile } from './document-transfer'
const storage = vi.hoisted(() => ({ download: vi.fn(), remove: vi.fn() }))
vi.mock('../supabase/admin', () => ({
  getSupabaseAdminClient: () => ({ storage: { from: () => storage } }),
}))
const bytes = Buffer.alloc(5 * 1024 * 1024)
bytes.write('%PDF-1.7')
const target = { kind: 'legal' as const, id: 'sample' }
const metadata = {
  fileName: 'qa.pdf',
  mimeType: 'application/pdf',
  size: bytes.length,
  checksum: createHash('sha256').update(bytes).digest('hex'),
}
const { ticket, path } = newTransfer('actor', target, metadata)
function form() {
  const fd = new FormData()
  fd.set('receipt', JSON.stringify(ticket))
  return fd
}
beforeEach(() => {
  vi.resetAllMocks()
  storage.download.mockImplementation(async (key) =>
    key === path ? { data: new Blob([bytes], { type: metadata.mimeType }) } : { error: true }
  )
  storage.remove.mockResolvedValue({ error: null })
})
it('acepta los 25 MiB exactos y rechaza el exceso', () => {
  expect(transferFile.safeParse({ ...metadata, size: 26214400 }).success).toBe(true)
  expect(transferFile.safeParse({ ...metadata, size: 26214401 }).success).toBe(false)
})
it('confirma 5 MiB sin enviar el archivo en la acción y limpia solo el temporal', async () => {
  const result = await receiveDocument(form(), 'actor', target)
  expect(result.ok && result.file.size).toBe(bytes.length)
  expect(storage.remove).toHaveBeenCalledWith([path])
  expect(path).toMatch(/^crm-document-inbox\/[0-9a-f]{64}\.pdf$/)
})
it('aísla usuario, destino y tipo de ficha', async () => {
  for (const [actor, dest] of [
    ['otro', target],
    ['actor', { ...target, id: 'otro' }],
    ['actor', { ...target, kind: 'delivery' }],
  ] as const)
    expect((await receiveDocument(form(), actor, dest)).ok).toBe(false)
  expect(storage.remove).not.toHaveBeenCalled()
})
it('impide ruta inyectada y detecta contenido alterado', async () => {
  const fd = form()
  fd.set('receipt', JSON.stringify({ ...ticket, path: 'otro' }))
  expect((await receiveDocument(fd, 'actor', target)).ok).toBe(false)
  expect(storage.download).not.toHaveBeenCalled()
  storage.download.mockResolvedValue({
    data: new Blob([new Uint8Array(bytes.length)], { type: metadata.mimeType }),
  })
  expect((await receiveDocument(form(), 'actor', target)).ok).toBe(false)
  expect(storage.remove).toHaveBeenCalledWith([path])
})
it('HEIC real por cabecera y PDF falso', async () => {
  const fd = new FormData()
  fd.set(
    'file',
    new File([new Uint8Array([0, 0, 0, 24]), 'ftypheic'], 'camper.heic', { type: 'image/heic' })
  )
  expect((await receiveDocument(fd, 'actor', target)).ok).toBe(true)
  fd.set('file', new File(['texto'], 'qa.pdf', { type: 'application/pdf' }))
  expect((await receiveDocument(fd, 'actor', target)).ok).toBe(false)
})
it('reintento con la misma operación conserva identidad sin cruzar actores ni contenido', () => {
  const fd = new FormData()
  fd.set('operationId', randomUUID())
  const data = new ArrayBuffer(16)
  const id = documentRootId(fd, 'actor', target, data)
  expect(documentRootId(fd, 'actor', target, data)).toBe(id)
  expect(documentRootId(fd, 'otro', target, data)).not.toBe(id)
  expect(documentRootId(fd, 'actor', target, new ArrayBuffer(1))).not.toBe(id)
})
