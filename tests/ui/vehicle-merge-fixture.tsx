import { createRoot } from 'react-dom/client'
import { MergeWorkspace } from '@/app/(backoffice)/vendedores/[id]/fusionar/workspace'

const first = {
  label: 'Fiat Ducato · 0000XXX',
  id: 'manual',
  name: 'Ejemplo',
  history: { Fotos: 14 },
}
const second = { label: 'Ducato camper', id: 'captura', name: 'Ejemplo', history: { Fotos: 0 } }
const blocked = location.search.includes('blocked')
Object.assign(window, {
  mergeFixture: {
    search: (_: string, q: string) => (q === 'nada' ? [] : [second]),
    preview: ({ targetId }: { targetId: string }) => ({
      plan: {
        target: targetId === first.id ? first : second,
        source: targetId === first.id ? second : first,
        rows: [{ field: 'km', label: 'Kilómetros', first: '10', second: '20', different: true }],
        matches: ['Teléfono'],
        effects: ['Conservar expediente'],
        warning: [],
        blockers: blocked ? ['Dos inspecciones activas'] : [],
        version: targetId,
      },
    }),
    confirm: ({
      targetId,
      version,
      confirmed,
    }: {
      targetId: string
      version: string
      confirmed: boolean
    }) => {
      if (!confirmed || targetId !== version) throw Error('Datos incoherentes')
      document.title = 'Guardado ' + targetId
      return { id: targetId }
    },
  },
})
createRoot(document.getElementById('root')!).render(
  <MergeWorkspace id={first.id} label={first.label} />
)
