'use client'

import { useState } from 'react'
import { getVehicleDocumentSignedUrl } from '../legal-actions'
import { openOperationalDocument } from '@/app/(backoffice)/operaciones/documentos/actions'
import type { OperationalTarget } from '@/lib/operations-input'

export function HistoryDocument({
  id,
  name,
  operational,
}: {
  id: string
  name: string
  operational?: OperationalTarget
}) {
  const [pending, setPending] = useState(false)
  const [error, setError] = useState('')
  async function open() {
    setPending(true)
    setError('')
    try {
      const result = operational
        ? await openOperationalDocument(id, operational)
        : await getVehicleDocumentSignedUrl(id)
      if (!result.ok) setError(result.error)
      else window.open(result.url, '_blank', 'noopener,noreferrer')
    } catch {
      setError('No se pudo abrir el documento.')
    } finally {
      setPending(false)
    }
  }
  return (
    <div>
      <button className="text-left text-brand underline" disabled={pending} onClick={open}>
        {pending ? 'Preparando…' : name}
      </button>
      {error && <p role="alert">{error}</p>}
    </div>
  )
}
