import { pendingSellerCalendarEvents, sellerSteps } from '@/lib/seller-agenda'
import { SELLER_LEAD_STATUS_LABELS, VEHICLE_STATUS_LABELS } from '@/lib/state-machine'
import { crmVehicleLabel, personLabel, vehicleLabel } from '@/lib/display'
import Link from 'next/link'
import { VehicleGalleryButton } from '@/components/vehicle-gallery-button'
import { Plus } from 'lucide-react'
import { db } from '@/lib/db'
import { landingCaptureSelection } from '@/lib/landing/attribution'
import { LandingAttribution } from '@/components/landing-attribution'
import { requireAgente } from '@/lib/auth'
import { leadListView } from '@/lib/lead-list-view'
import { LeadsFilters } from './leads-filters'
import { SELLER_DEAL_TYPE_LABELS } from '@/lib/deal-terms'
import { isNextActionOverdue } from '@/lib/next-action'
import {
  Card,
  ActionableTable,
  HexPill,
  ButtonLink,
  EmptyState,
  type Column,
} from '@/components/redesign'
import { cn } from '@/lib/utils'
import { buildSellerIntakeViewConditions } from '@/lib/seller-intake'
import { SELLERS_PAGE_SIZE, sellerPagination } from '@/lib/seller-pagination'
import { SellerPagination } from './seller-pagination'
import type { Prisma, SellerLeadStatus, LeadCanal } from '@prisma/client'

// Color de estado (semáforo del handoff)
const STATUS_HEX: Record<string, string> = {
  NUEVO: '#3a6fd4',
  CONTACTADO: '#7c3aed',
  CUALIFICADO: '#0891b2',
  EN_NEGOCIACION: '#c9820a',
  CERRADO: '#1a9d5f',
  DESCARTADO: '#8b94a3',
}

const CANAL_LABELS: Record<LeadCanal, string> = {
  CN: 'Backoffice',
  PRO: 'Formulario web',
}

const EUR = (n: number) =>
  n.toLocaleString('es-ES', { style: 'currency', currency: 'EUR', maximumFractionDigits: 0 })

function relativeDays(date: Date): string {
  const days = Math.floor((Date.now() - date.getTime()) / 86400000)
  if (days === 0) return 'hoy'
  if (days === 1) return 'ayer'
  return `hace ${days}d`
}

// ── SearchParams / where ──────────────────────────────────────────────────────

type SearchParams = {
  q?: string
  status?: string
  agentId?: string
  canal?: string
  brand?: string
  priceMax?: string
  sort?: string
  dir?: string
  page?: string
  view?: string
}

function buildWhere(
  sp: SearchParams,
  viewConditions: Prisma.SellerLeadWhereInput
): Prisma.SellerLeadWhereInput {
  const conditions: Prisma.SellerLeadWhereInput[] = []

  if (sp.status !== 'DESCARTADO') {
    conditions.push({ status: { not: 'DESCARTADO' }, vehicle: { isNot: { status: 'DESCARTADO' } } })
  }
  if (sp.q) {
    const q = sp.q.trim()
    conditions.push({
      OR: [
        { name: { contains: q, mode: 'insensitive' } },
        { email: { contains: q, mode: 'insensitive' } },
        { phone: { contains: q, mode: 'insensitive' } },
        { vehicle: { plate: { contains: q, mode: 'insensitive' } } },
        { vehicle: { brand: { contains: q, mode: 'insensitive' } } },
        { vehicle: { model: { contains: q, mode: 'insensitive' } } },
      ],
    })
  }

  if (sp.status) {
    const valid: SellerLeadStatus[] = [
      'NUEVO',
      'CONTACTADO',
      'CUALIFICADO',
      'EN_NEGOCIACION',
      'CERRADO',
      'DESCARTADO',
    ]
    if (valid.includes(sp.status as SellerLeadStatus)) {
      conditions.push({ status: sp.status as SellerLeadStatus })
    }
  }

  if (sp.agentId) {
    if (sp.agentId === '__none__') conditions.push({ agentId: null })
    else conditions.push({ agentId: sp.agentId })
  }

  if (sp.canal) {
    const validCanals: LeadCanal[] = ['CN', 'PRO']
    if (validCanals.includes(sp.canal as LeadCanal)) {
      conditions.push({ canal: sp.canal as LeadCanal })
    }
  }

  if (sp.brand) {
    conditions.push({ vehicle: { brand: { contains: sp.brand, mode: 'insensitive' } } })
  }

  if (sp.priceMax) {
    const n = parseFloat(sp.priceMax)
    if (!isNaN(n)) conditions.push({ vehicle: { desiredPrice: { lte: n } } })
  }

  const all = [...(Object.keys(viewConditions).length > 0 ? [viewConditions] : []), ...conditions]
  return all.length > 0 ? { AND: all } : {}
}

function buildOrderBy(sp: SearchParams): Prisma.SellerLeadOrderByWithRelationInput {
  const dir = sp.dir === 'asc' ? 'asc' : 'desc'
  if (sp.sort === 'updatedAt') return { updatedAt: dir }
  if (sp.sort === 'desiredPrice') return { vehicle: { desiredPrice: dir } }
  return { createdAt: dir }
}

const VIEWS = [
  { key: 'mis-leads', label: 'Mis leads' },
  { key: 'todos', label: 'En gestión' },
  { key: 'stock', label: 'Stock' },
  { key: 'leads-web', label: 'Solicitudes web' },
  { key: 'web-rechazadas', label: 'Rechazadas web' },
  { key: 'sin-tasar', label: 'Sin tasar' },
  { key: 'sin-asignar', label: 'Sin asignar' },
  { key: 'necesitan-accion', label: 'Necesitan acción' },
]

// ── Page ──────────────────────────────────────────────────────────────────────

export default async function VendedoresPage({ searchParams }: { searchParams: SearchParams }) {
  const currentUser = await requireAgente()
  const view =
    searchParams.status === 'DESCARTADO'
      ? 'todos'
      : leadListView(searchParams.view, 'mis-leads', searchParams.agentId)

  const twoDaysAgo = new Date()
  twoDaysAgo.setDate(twoDaysAgo.getDate() - 2)
  const startOfWeek = new Date()
  startOfWeek.setDate(startOfWeek.getDate() - 7)

  const viewConditions = buildSellerIntakeViewConditions(
    view,
    currentUser.id,
    twoDaysAgo,
    startOfWeek
  )
  const where = buildWhere(searchParams, viewConditions)
  const orderBy = buildOrderBy(searchParams)

  const [total, agents] = await Promise.all([
    db.sellerLead.count({ where }),
    db.user.findMany({
      where: { active: true },
      select: { id: true, name: true },
      orderBy: { name: 'asc' },
    }),
  ])
  const pagination = sellerPagination(searchParams.page, total)
  const leads = await db.sellerLead.findMany({
    where,
    orderBy: [orderBy, { id: 'asc' }],
    skip: pagination.skip,
    take: SELLERS_PAGE_SIZE,
    include: {
      activities: landingCaptureSelection,
      calendarEvents: { ...pendingSellerCalendarEvents, take: 1 },
      agent: { select: { id: true, name: true } },
      vehicle: {
        select: {
          id: true,
          photos: {
            take: 1,
            orderBy: [{ order: 'asc' }, { id: 'asc' }],
            select: { url: true, altText: true },
          },
          _count: { select: { photos: true } },
          plate: true,
          brand: true,
          model: true,
          year: true,
          type: true,
          desiredPrice: true,
          valuationRecommended: true,
          valuationMax: true,
          status: true,
        },
      },
    },
  })

  function viewUrl(v: string) {
    const sp = new URLSearchParams()
    if (searchParams.q) sp.set('q', searchParams.q)
    if (searchParams.status && searchParams.status !== 'DESCARTADO')
      sp.set('status', searchParams.status)
    if (searchParams.agentId && v !== 'mis-leads') sp.set('agentId', searchParams.agentId)
    sp.set('view', v)
    const qs = sp.toString()
    return `/vendedores${qs ? `?${qs}` : ''}`
  }

  type Lead = (typeof leads)[number]

  function nextStep(l: Lead) {
    const step = sellerSteps(
      l.calendarEvents,
      l.nextActionType,
      l.nextActionDueAt,
      l.agent?.name ?? null
    )[0]
    if (!step) return <span className="text-sm text-ink3">Sin próxima acción</span>
    return (
      <span className="inline-grid text-sm">
        <strong className="font-medium">{step.title}</strong>
        <span
          className={cn(
            'text-xs',
            step.due && isNextActionOverdue(step.due) ? 'text-bad' : 'text-ink2'
          )}
        >
          {step.due
            ? (isNextActionOverdue(step.due) ? 'Vencida · ' : '') +
              step.due.toLocaleString('es-ES', {
                timeZone: 'Europe/Madrid',
                dateStyle: 'short',
                timeStyle: 'short',
              })
            : 'Sin fecha'}
        </span>
      </span>
    )
  }
  function vehicleGallery({ vehicle }: Lead) {
    if (!vehicle) return null
    const cover = vehicle.photos[0]
    return (
      <VehicleGalleryButton
        compact
        vehicleId={vehicle.id}
        title={vehicleLabel(vehicle)}
        cover={cover?.url ?? null}
        coverAlt={cover?.altText}
        count={vehicle._count.photos}
      />
    )
  }

  const columns: Column<Lead>[] = [
    {
      key: 'gallery',
      header: <span className="sr-only">Fotos del vehículo</span>,
      className: 'w-px !pl-3 !pr-0',
      headerClassName: '!px-0',
      rowLink: false,
      cell: vehicleGallery,
    },
    {
      key: 'seller',
      header: 'Vendedor',
      cell: (l) => (
        <div>
          <div className="text-ink">
            {personLabel(l.name, { role: 'Vendedor sin identificar', id: l.id })}
          </div>
          <div className="mt-0.5 text-[11px] font-medium text-ink3">
            {CANAL_LABELS[l.canal]} · {relativeDays(l.createdAt)}
          </div>
          <LandingAttribution activities={l.activities} compact />
        </div>
      ),
    },
    {
      key: 'vehicle',
      header: 'Vehículo',
      cell: (l) =>
        l.vehicle ? (
          <div>
            <div className="text-[12.5px] text-ink">{crmVehicleLabel(l.vehicle)}</div>
            <div className="mt-0.5 text-[11px] font-medium text-ink3">
              {[
                l.vehicle.type === 'CAMPER'
                  ? 'Camper'
                  : l.vehicle.type === 'AUTOCARAVANA'
                    ? 'Autocaravana'
                    : null,
                VEHICLE_STATUS_LABELS[l.vehicle.status],
              ]
                .filter(Boolean)
                .join(' · ')}
            </div>
          </div>
        ) : (
          <span className="text-ink3">Sin vehículo</span>
        ),
    },
    {
      key: 'status',
      header: 'Estado del contacto',
      cell: (l) => (
        <HexPill hex={STATUS_HEX[l.status]}>{SELLER_LEAD_STATUS_LABELS[l.status]}</HexPill>
      ),
    },
    {
      key: 'valuation',
      header: 'Tasación',
      align: 'right',
      cell: (l) => {
        const rec = l.vehicle?.valuationRecommended
        if (!rec) return <span className="font-mono text-ink3">Sin tasar</span>
        const recN = Number(rec)
        const desired = l.vehicle?.desiredPrice ? Number(l.vehicle.desiredPrice) : null
        const max = l.vehicle?.valuationMax ? Number(l.vehicle.valuationMax) : null
        const over = desired && max && desired > max * 1.15
        return (
          <div>
            <div className="font-mono text-[12px] font-semibold text-ink">{EUR(recN)}</div>
            {over && <div className="text-[9.5px] font-medium text-warn">⚠ sobreprecio</div>}
          </div>
        )
      },
    },
    {
      key: 'deal',
      header: 'Acuerdo',
      cell: (l) =>
        l.dealType ? (
          <span className="font-medium text-ink2">{SELLER_DEAL_TYPE_LABELS[l.dealType]}</span>
        ) : (
          <span className="text-ink3">—</span>
        ),
    },
    {
      key: 'next',
      header: 'Próxima acción',
      cell: nextStep,
    },
    {
      key: 'agent',
      header: 'Responsable',
      cell: (l) => <span className="font-medium text-ink2">{l.agent?.name ?? 'Sin asignar'}</span>,
    },
  ]

  return (
    <div>
      <header className="mb-5 flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-3xl font-bold tracking-tight text-ink">Vendedores</h1>
          <p className="mt-1 font-hanken text-[13.5px] text-ink2">
            <b className="text-ink">{total}</b> vendedor{total === 1 ? '' : 'es'}
          </p>
        </div>
        <ButtonLink href="/vendedores/nuevo" variant="primary">
          <Plus size={15} strokeWidth={2.2} className="mr-1.5" />
          Nuevo vendedor
        </ButtonLink>
      </header>

      <nav aria-label="Vistas de vendedores" className="mb-3 flex flex-wrap items-center gap-1.5">
        {VIEWS.map((v) => {
          const active = view === v.key
          return (
            <Link
              key={v.key}
              href={viewUrl(v.key)}
              aria-current={active ? 'page' : undefined}
              className={cn(
                'inline-flex items-center rounded-[9px] border px-3 py-1.5 font-hanken text-[12.5px] font-semibold transition-colors',
                active
                  ? 'border-brand bg-brand-tint text-brand'
                  : 'border-line bg-card text-ink2 hover:bg-canvas'
              )}
            >
              {v.label}
            </Link>
          )
        })}
      </nav>

      <div className="mb-4">
        <LeadsFilters agents={agents} />
      </div>

      <SellerPagination {...pagination} total={total} params={searchParams} position="superior" />
      <Card pad={false}>
        <ActionableTable
          columns={columns}
          rows={leads}
          rowKey={(l) => l.id}
          rowHref={(l) => `/vendedores/${l.id}`}
          mobileCardLeading={vehicleGallery}
          mobileCard={(l) => (
            <>
              <div className="flex items-center justify-between gap-2">
                <span className="truncate font-hanken text-[13.5px] font-semibold text-ink">
                  {personLabel(l.name, { role: 'Vendedor sin identificar', id: l.id })}
                </span>
                <HexPill hex={STATUS_HEX[l.status]} className="shrink-0">
                  {SELLER_LEAD_STATUS_LABELS[l.status]}
                </HexPill>
              </div>
              <div className="mt-0.5 font-hanken text-[11.5px] font-medium text-ink3">
                {l.vehicle
                  ? [crmVehicleLabel(l.vehicle), VEHICLE_STATUS_LABELS[l.vehicle.status]].join(
                      ' · '
                    )
                  : 'Sin vehículo'}{' '}
                · {CANAL_LABELS[l.canal]}
              </div>
              <LandingAttribution activities={l.activities} compact />
              <div className="mt-2 flex items-center justify-between gap-2">
                {nextStep(l)}
                <span className="shrink-0 font-mono text-[12px] font-semibold text-ink">
                  {l.vehicle?.valuationRecommended
                    ? EUR(Number(l.vehicle.valuationRecommended))
                    : 'Sin tasar'}
                </span>
              </div>
              <p className="mt-2 text-xs text-ink2">
                Responsable · {l.agent?.name ?? 'Sin asignar'}
              </p>
            </>
          )}
          empty={
            <EmptyState
              title="Sin vendedores que mostrar"
              description="Aquí verás los vehículos a captar y en stock: origen, estado, tasación y tipo de acuerdo. Da de alta un vendedor o convierte una captación."
              cta={{ label: 'Nuevo vendedor', href: '/vendedores/nuevo' }}
            />
          }
        />
      </Card>

      {pagination.totalPages > 1 && (
        <SellerPagination {...pagination} total={total} params={searchParams} position="inferior" />
      )}
    </div>
  )
}
