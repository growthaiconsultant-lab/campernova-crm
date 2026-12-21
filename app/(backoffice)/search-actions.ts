'use server'
import { readCommercialSearch, searchQuery } from '@/lib/commercial-search'

import { db } from '@/lib/db'
import { requireAuth } from '@/lib/auth'
import { crmVehicleLabel, personLabel, vehicleLabel } from '@/lib/display'

/**
 * Búsqueda global (⌘K): compradores, vendedores, vehículos y captaciones por
 * nombre/email/teléfono/marca/modelo/matrícula. Respeta el RBAC del sidebar:
 * leads, captaciones y vehículos solo ADMIN+AGENTE, porque todos los destinos
 * pertenecen al módulo comercial protegido por requireAgente.
 */
export type SearchHit = {
  id: string
  label: string
  sub: string
  href: string
}

export type SearchResults = {
  compradores: SearchHit[]
  vendedores: SearchHit[]
  vehiculos: SearchHit[]
  captaciones: SearchHit[]
}

const EMPTY: SearchResults = { compradores: [], vendedores: [], vehiculos: [], captaciones: [] }

export async function globalSearch(query: string): Promise<SearchResults> {
  const user = await requireAuth()
  if (user.role !== 'ADMIN' && user.role !== 'AGENTE') return EMPTY
  const parsed = searchQuery.safeParse(query)
  if (!parsed.success) return EMPTY

  const { buyers, sellers, vehicles, captures } = await readCommercialSearch(db, parsed.data)

  return {
    compradores: buyers.map((b) => ({
      id: b.id,
      label: personLabel(b.name, { role: 'Comprador sin identificar', id: b.id }),
      sub: b.phone ?? '',
      href: `/compradores/${b.id}`,
    })),
    vendedores: sellers.map((s) => ({
      id: s.id,
      label: personLabel(s.name, { role: 'Vendedor sin identificar', id: s.id }),
      sub: s.vehicleId ? crmVehicleLabel(s) : 'Sin vehículo',
      href: `/vendedores/${s.id}`,
    })),
    vehiculos: vehicles.map((v) => ({
      id: v.id,
      label: vehicleLabel(v),
      sub: v.plate ?? v.status,
      href: `/vendedores/${v.sellerLeadId}`,
    })),
    captaciones: captures.map((c) => ({
      id: c.id,
      label: c.title ?? 'Captación sin título',
      sub: c.phone ?? '',
      href: c.sellerLeadId ? `/vendedores/${c.sellerLeadId}` : `/captaciones?focus=${c.id}`,
    })),
  }
}
