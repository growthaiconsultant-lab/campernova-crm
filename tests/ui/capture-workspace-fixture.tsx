import { createRoot } from 'react-dom/client'
import { CaptureWorkspace } from '@/app/(backoffice)/captaciones/capture-workspace'
import type { CaptureCardData } from '@/app/(backoffice)/captaciones/capture-card'
import { captureViewOf, type CaptureView } from '@/lib/captacion'
import { Topbar } from '@/components/layout/topbar'
import type { CaptureStatus } from '@prisma/client'

const root = createRoot(document.getElementById('root')!)
const base: CaptureCardData = {
  id: 'cap',
  title: 'Ford prueba',
  status: 'NO_CONTACTADO',
  portal: 'WALLAPOP',
  phone: null,
  listingUrl: 'https://example.test/anuncio',
  askingPrice: 42000,
  assignedToId: 'a',
  assignedToName: 'Ana',
  notes: 'Revisar detalles',
  rejectionReason: null,
  visitScheduledAt: null,
  arrivalAt: null,
  entradaScheduledAt: null,
  sellerLeadId: null,
}
const cards: CaptureCardData[] = [
  base,
  {
    ...base,
    id: 'sigue',
    title: 'Camper en seguimiento',
    status: 'EN_CURSO',
    portal: 'COCHES_NET',
    assignedToId: null,
    assignedToName: null,
  },
  {
    ...base,
    id: 'convertida',
    title: 'Vehículo convertido',
    status: 'CONVERTIDO',
    sellerLeadId: 'seller-demo',
  },
  {
    ...base,
    id: 'recibida',
    title: 'Recepción de diciembre',
    status: 'CONVERTIDO',
    sellerLeadId: 'seller-received',
    arrivalAt: '2026-11-30T23:15:00Z',
  },
  { ...base, id: 'rechazada', title: 'Vehículo rechazado', status: 'RECHAZADO' },
]
function render() {
  const params = new URLSearchParams(location.search)
  const focus = cards.find((c) => c.id === params.get('focus'))
  const view = focus ? captureViewOf(focus) : ((params.get('vista') || 'abiertas') as CaptureView)
  root.render(
    <main className="crm-theme p-3">
      <Topbar userName="Ana" userEmail="demo@example.test" userRole="Agente" />
      <CaptureWorkspace
        cards={cards}
        agents={[{ id: 'a', name: 'Ana' }]}
        view={view}
        portal={params.get('portal') ?? ''}
        owner={params.get('responsable') ?? ''}
        focusId={focus?.id ?? null}
        showCreate={params.get('nueva') === '1'}
      />
    </main>
  )
}
function navigate(url: string) {
  history.pushState(null, '', url)
  render()
}
document.addEventListener('click', (e) => {
  const a = (e.target as HTMLElement).closest('a')
  if (a?.pathname === '/captaciones') {
    e.preventDefault()
    navigate(a.href)
  }
})
window.addEventListener('popstate', render)
Object.assign(window, {
  inventoryNavigate: navigate,
  captureFixture: {
    create: (data: { title: string; phone: string }, force: boolean) => {
      if (data.phone === '600111111' && !force) return { duplicate: { kind: 'capture', id: 'cap' } }
      cards.unshift({ ...base, id: 'nueva', title: data.title })
      render()
      return { id: 'nueva' }
    },
    search: (q: string) =>
      q === 'sin ficha'
        ? []
        : [
            {
              id: 'van-demo',
              sellerLeadId: 'manual',
              vehicle: 'Ford Transit · 0000ABC',
              owner: 'Propietario de prueba',
              received: false,
              linked: false,
            },
          ],
    link: ({ captureId, arrival }: { captureId: string; arrival: boolean }) => {
      const index = cards.findIndex((c) => c.id === captureId)
      cards[index] = {
        ...cards[index],
        sellerLeadId: 'manual',
        plate: '0000ABC',
        status: 'CONVERTIDO',
        arrivalAt: arrival ? new Date().toISOString() : null,
      }
      render()
      return { sellerLeadId: 'manual' }
    },
    convert: (id: string, intent: string) => {
      if (intent !== 'create') throw Error('Falta decisión')
      const target = cards.find((c) => c.id === id)!
      target.sellerLeadId = 'created'
      return { sellerLeadId: 'created' }
    },
    arrive: (id: string) => {
      Object.assign(cards.find((card) => card.id === id)!, {
        arrivalAt: new Date().toISOString(),
        status: 'CONVERTIDO',
        sellerLeadId: cards.find((c) => c.id === id)!.sellerLeadId,
      })
      render()
      return {}
    },
    status: (id: string, status: CaptureStatus) => {
      cards.find((c) => c.id === id)!.status = status
      render()
      return {}
    },
    schedule: (id: string, at: string, stage: CaptureStatus = 'ENTRADA_AGENDADA') => {
      const index = cards.findIndex((card) => card.id === id)
      // Replacing the card mirrors a refreshed server response. Mutating it in place
      // can render the new actions in the previous column before the board moves it.
      cards[index] = {
        ...cards[index],
        status: stage,
        ...(stage === 'VISITA_CONFIRMADA' ? { visitScheduledAt: at } : { entradaScheduledAt: at }),
      }
      render()
      return {}
    },
  },
})
render()
