'use client'

import { useEffect, useRef, useState } from 'react'
import { useRouter } from 'next/navigation'
import Link from 'next/link'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'
import type { CaptureVehicle } from '@/lib/capture-link'
import type { CaptureCardData } from './capture-card'
import { linkCaptureVehicle, searchCaptureVehicles } from './link-actions'
import { convertCaptureToSellerLead, registerCaptureArrival } from './actions'

type Props = { card: CaptureCardData; linkOnly: boolean; close: () => void }

export function CaptureLinkDialog({ card, linkOnly, close }: Props) {
  const router = useRouter()
  const [query, setQuery] = useState(() => (card.phone?.trim() || card.title || '').slice(0, 200))
  const [matches, setMatches] = useState<CaptureVehicle[]>([])
  const [loading, setLoading] = useState(query.trim().length >= 2)
  const [failed, setFailed] = useState(false)
  const [retry, setRetry] = useState(0)
  const [choice, setChoice] = useState<CaptureVehicle | 'create' | null>(null)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')
  const submitting = useRef(false)
  const [sellerId, setSellerId] = useState(card.sellerLeadId)
  const choosing = !sellerId && !choice

  useEffect(() => {
    if (!choosing || query.trim().length < 2) return
    let current = true
    setLoading(true)
    setFailed(false)
    const timer = setTimeout(async () => {
      try {
        const items = await searchCaptureVehicles(query)
        if (current) setMatches(items)
      } catch {
        if (current) setFailed(true)
      } finally {
        if (current) setLoading(false)
      }
    }, 250)
    return () => {
      current = false
      clearTimeout(timer)
    }
  }, [choosing, query, retry])

  async function confirm() {
    if (submitting.current || choosing) return
    submitting.current = true
    setSaving(true)
    setError('')
    try {
      let target = sellerId
      if (!target && choice === 'create') {
        const result = await convertCaptureToSellerLead(card.id, 'create')
        if (!result.sellerLeadId || result.error) {
          setError(result.error || 'No se pudo crear la ficha.')
          return
        }
        target = result.sellerLeadId
        setSellerId(target)
        if (result.existing) {
          setError('Esta captación ya se ha vinculado. Comprueba la ficha antes de continuar.')
          router.refresh()
          return
        }
      }
      if (!target && choice && choice !== 'create') {
        const result = await linkCaptureVehicle({
          captureId: card.id,
          vehicleId: choice.id,
          sellerLeadId: choice.sellerLeadId,
          arrival: !linkOnly,
        })
        if (result.error || !result.sellerLeadId) {
          setError(result.error || 'No se pudo vincular la ficha.')
          return
        }
        target = result.sellerLeadId
      } else if (target && !linkOnly) {
        const result = await registerCaptureArrival(card.id)
        if (result.error) {
          setError(result.error)
          return
        }
      }
      close()
      if (linkOnly && target) router.push('/vendedores/' + target)
      else router.refresh()
    } catch {
      setError('No se pudo confirmar la operación. Revisa la captación antes de reintentar.')
      router.refresh()
    } finally {
      submitting.current = false
      setSaving(false)
    }
  }

  const existing = choice && choice !== 'create' ? choice : null
  const confirmLabel = sellerId
    ? linkOnly
      ? 'Abrir ficha'
      : 'Confirmar llegada'
    : existing
      ? linkOnly || existing.received
        ? 'Vincular ficha'
        : 'Vincular y confirmar llegada'
      : linkOnly
        ? 'Crear ficha nueva'
        : 'Crear ficha y confirmar llegada'

  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open && !submitting.current) close()
      }}
    >
      <DialogContent className="max-h-[90dvh] max-w-[calc(100vw-1rem)] overflow-y-auto rounded-xl p-4 sm:max-w-lg sm:p-6">
        <DialogHeader>
          <DialogTitle>
            {linkOnly ? 'Elegir ficha del vehículo' : 'Registrar llegada a la nave'}
          </DialogTitle>
          <DialogDescription className="break-words">
            {card.title || 'Captación sin título'}
            {card.plate && ' · ' + card.plate}
            {choosing
              ? '. Busca primero si ya tiene ficha para evitar duplicados.'
              : !linkOnly && !existing?.received
                ? '. Confirma solo si el vehículo ya está en la nave.'
                : ''}
          </DialogDescription>
        </DialogHeader>
        {choosing ? (
          <>
            <label className="grid gap-1 text-sm font-medium">
              Buscar ficha existente
              <Input
                type="search"
                autoComplete="off"
                maxLength={200}
                value={query}
                placeholder="Matrícula, propietario, teléfono, marca o modelo"
                onChange={(e) => {
                  setQuery(e.target.value)
                  setMatches([])
                  setFailed(false)
                  setLoading(e.target.value.trim().length >= 2)
                }}
              />
            </label>
            <div aria-live="polite" className="space-y-2 text-sm">
              {query.trim().length < 2 ? (
                <p>Escribe al menos dos caracteres.</p>
              ) : loading ? (
                <p>Buscando fichas…</p>
              ) : failed ? (
                <p role="alert">
                  No se pudo buscar.{' '}
                  <button className="underline" onClick={() => setRetry((r) => r + 1)}>
                    Reintentar
                  </button>
                </p>
              ) : !matches.length ? (
                <p>No hay coincidencias. Prueba con la matrícula o el nombre del propietario.</p>
              ) : (
                matches.map((item) => (
                  <button
                    type="button"
                    className="block w-full rounded-lg border p-3 text-left hover:bg-muted disabled:opacity-60"
                    key={item.id}
                    disabled={item.linked}
                    onClick={() => setChoice(item)}
                  >
                    <strong className="block break-words">{item.vehicle}</strong>
                    <span className="block break-words">
                      {item.owner} · #{item.id.slice(-8)}
                    </span>
                    {item.linked ? (
                      <span>Ya vinculada a otra captación</span>
                    ) : (
                      item.received && <span>Llegada registrada</span>
                    )}
                  </button>
                ))
              )}
              {matches.length === 10 && !loading && (
                <p>Se muestran 10 resultados. Afina la búsqueda para encontrar más.</p>
              )}
            </div>
            <Button
              type="button"
              variant="outline"
              disabled={loading || failed}
              onClick={() => setChoice('create')}
            >
              No existe la ficha, crear una nueva
            </Button>
          </>
        ) : (
          <>
            {!sellerId &&
              (existing ? (
                <div className="space-y-1 rounded-lg border p-3 text-sm">
                  <strong className="block break-words">{existing.vehicle}</strong>
                  <p>
                    {existing.owner} · #{existing.id.slice(-8)}
                  </p>
                  <p>
                    Se vinculará esta ficha sin sustituir sus datos.
                    {existing.received && ' Ya tiene llegada registrada. Se conservará su fecha.'}
                  </p>
                  <a
                    className="text-brand underline"
                    href={'/vendedores/' + existing.sellerLeadId}
                    target="_blank"
                    rel="noopener noreferrer"
                  >
                    Revisar ficha
                  </a>
                </div>
              ) : (
                <p className="text-sm">
                  Se crearán un vendedor y un vehículo nuevos. Si ya hay una ficha manual, vuelve a
                  buscarla para evitar duplicados.
                </p>
              ))}
            {sellerId && (
              <Link className="text-sm underline" href={'/vendedores/' + sellerId}>
                Abrir ficha del vendedor
              </Link>
            )}
            {!sellerId && (
              <button
                type="button"
                className="text-left text-sm text-brand underline"
                disabled={saving}
                onClick={() => {
                  setLoading(query.trim().length >= 2)
                  setChoice(null)
                  setMatches([])
                  setError('')
                }}
              >
                Volver a buscar
              </button>
            )}
          </>
        )}
        {error && (
          <p role="alert" className="text-sm text-destructive">
            {error}
          </p>
        )}
        <div className="flex flex-wrap justify-end gap-2">
          <Button variant="outline" disabled={saving} onClick={close}>
            Cancelar
          </Button>
          {!choosing && (
            <Button disabled={saving} onClick={confirm}>
              {saving ? 'Guardando…' : confirmLabel}
            </Button>
          )}
        </div>
      </DialogContent>
    </Dialog>
  )
}
