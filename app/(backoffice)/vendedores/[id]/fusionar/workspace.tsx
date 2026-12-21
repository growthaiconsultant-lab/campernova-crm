'use client'

import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { useRef, useState } from 'react'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { VehicleComparison } from './comparison'
import { searchForMerge, previewMerge, confirmMerge } from './actions'
import type { planMerge } from '@/lib/vehicle-merge'

type Plan = ReturnType<typeof planMerge>
type Candidates = Awaited<ReturnType<typeof searchForMerge>>

export function MergeWorkspace({ id, label }: { id: string; label: string }) {
  const router = useRouter()
  const [query, setQuery] = useState('')
  const [items, setItems] = useState<Candidates | null>(null)
  const [plan, setPlan] = useState<Plan | null>(null)
  const [confirmed, setConfirmed] = useState(false)
  const [pending, setPending] = useState('')
  const [error, setError] = useState('')
  const [done, setDone] = useState(false)
  const running = useRef(false)
  async function run(message: string, fn: () => Promise<void>) {
    if (running.current || done) return
    running.current = true
    setError('')
    setPending(message)
    setConfirmed(false)
    try {
      await fn()
    } catch {
      setError('No se pudo completar la petición. Revisa las fichas antes de reintentar.')
    } finally {
      running.current = false
      setPending('')
    }
  }
  function compare(targetId: string, sourceId: string) {
    return run('Comparando…', async () => {
      const result = await previewMerge({ targetId, sourceId })
      if (!result.plan) {
        setError(result.error)
        setPlan(null)
        return
      }
      setPlan(result.plan)
    })
  }
  function confirm() {
    if (!plan || !confirmed || plan.blockers.length) return
    void run('Guardando…', async () => {
      const result = await confirmMerge({
        targetId: plan.target.id,
        sourceId: plan.source.id,
        version: plan.version,
        confirmed: true,
      })
      if (!result.id) {
        setError(result.error || 'Revisa las fichas.')
        return
      }
      setDone(true)
      router.replace('/vendedores/' + result.id)
      router.refresh()
    })
  }
  const back = '/vendedores/' + id
  return (
    <div className="ph-no-capture ph-mask mx-auto max-w-4xl space-y-5 pb-12" data-sentry-mask>
      <Link className="text-sm text-brand underline" href={back}>
        ← Volver a la ficha
      </Link>
      <h1 className="text-2xl font-bold">Fusionar fichas</h1>
      {done ? (
        <p role="status">Fusión guardada. Abriendo la ficha principal…</p>
      ) : !plan ? (
        <>
          <div className="rounded-xl border bg-card p-4">
            <span className="text-sm text-muted-foreground">Ficha de partida</span>
            <p className="break-words font-bold">
              {label} · #{id.slice(-8)}
            </p>
          </div>
          <form
            onSubmit={(e) => {
              e.preventDefault()
              if (query.trim().length < 2) return
              void run('Buscando…', async () => {
                setItems(null)
                setItems(await searchForMerge(id, query))
              })
            }}
            className="space-y-3"
          >
            <label className="grid gap-2 font-semibold">
              Buscar la otra ficha
              <Input
                disabled={!!pending}
                autoComplete="off"
                type="search"
                maxLength={200}
                value={query}
                placeholder="Matrícula, bastidor, propietario, teléfono o modelo"
                onChange={(e) => {
                  setQuery(e.target.value)
                  setItems(null)
                  setError('')
                }}
              />
            </label>
            <Button disabled={!!pending || query.trim().length < 2}>Buscar</Button>
          </form>
          {items && (
            <div className="space-y-2" aria-live="polite">
              {!items.length && <p>No hay resultados. Prueba con otra referencia.</p>}
              {items.map((item) => (
                <button
                  type="button"
                  className="block min-h-12 w-full break-words rounded-xl border bg-card p-4 text-left hover:border-brand"
                  key={item.id}
                  disabled={!!pending}
                  onClick={() => compare(id, item.id)}
                >
                  <strong>{item.label}</strong> · #{item.id.slice(-8)}
                  <br />
                  {item.name || 'Propietario sin identificar'} ·{' '}
                  <span className="text-brand underline">Comparar</span>
                </button>
              ))}
              {items.length === 15 && (
                <p>Se muestran 15 fichas. Afina la búsqueda si hace falta.</p>
              )}
            </div>
          )}
        </>
      ) : (
        <>
          <div className="flex flex-wrap gap-2">
            <Button
              variant="outline"
              disabled={!!pending}
              onClick={() => {
                setPlan(null)
                setConfirmed(false)
                setError('')
              }}
            >
              Cambiar ficha
            </Button>
            <Button
              variant="outline"
              disabled={!!pending}
              onClick={() => compare(plan.source.id, plan.target.id)}
            >
              Intercambiar principal
            </Button>
          </div>
          {plan.blockers.length > 0 && (
            <div
              role="alert"
              className="rounded-xl border border-red-300 bg-red-50 p-4 text-red-950"
            >
              <h2 className="font-bold">Fusión bloqueada</h2>
              {plan.blockers.map((x) => (
                <p key={x}>{x}</p>
              ))}
            </div>
          )}
          <VehicleComparison pair={plan} />
          {!plan.blockers.length && (
            <section className="space-y-3 rounded-xl border bg-card p-4">
              <h2 className="font-semibold">Cambios al confirmar</h2>
              <ul className="list-disc space-y-1 pl-5">
                {plan.effects.map((x) => (
                  <li key={x}>{x}</li>
                ))}
              </ul>
              {plan.warning.map((x) => (
                <p key={x} className="rounded-lg bg-amber-50 p-3 text-amber-950">
                  {x}
                </p>
              ))}
              <label className="flex items-start gap-3">
                <input
                  className="mt-1 h-5 w-5 shrink-0"
                  type="checkbox"
                  checked={confirmed}
                  disabled={!!pending}
                  onChange={(e) => setConfirmed(e.target.checked)}
                />
                <span>
                  He comprobado que es el mismo vehículo y quiero conservar{' '}
                  <strong>
                    {plan.target.label} · #{plan.target.id.slice(-8)}
                  </strong>{' '}
                  como principal.
                </span>
              </label>
            </section>
          )}
          <div className="flex flex-wrap items-center gap-3">
            {!pending && (
              <Link className="underline" href={back}>
                Cancelar
              </Link>
            )}
            {!plan.blockers.length && (
              <Button disabled={!!pending || !confirmed || !!error} onClick={confirm}>
                Confirmar fusión
              </Button>
            )}
            <Button
              variant="outline"
              disabled={!!pending}
              onClick={() => compare(plan.target.id, plan.source.id)}
            >
              Actualizar comparación
            </Button>
          </div>
        </>
      )}
      {pending && <p role="status">{pending}</p>}
      {error && (
        <p role="alert" className="text-destructive">
          {error}
        </p>
      )}
    </div>
  )
}
