import type { SellerLead, Vehicle } from '@prisma/client'
import { phonesMatch } from './phone'

type Contact = Pick<SellerLead, 'name' | 'phone' | 'email'>
type Details = Pick<
  Vehicle,
  | 'plate'
  | 'vin'
  | 'brand'
  | 'model'
  | 'year'
  | 'km'
  | 'type'
  | 'seats'
  | 'length'
  | 'sleepingPlaces'
  | 'location'
>
export type ComparableVehicle = Contact & Details

export const comparisonLabels = {
  plate: 'Matrícula',
  vin: 'Bastidor',
  brand: 'Marca',
  model: 'Modelo',
  year: 'Año',
  km: 'Kilómetros',
  type: 'Tipo',
  seats: 'Plazas',
  length: 'Longitud (m)',
  sleepingPlaces: 'Plazas de noche',
  location: 'Ubicación',
  name: 'Propietario',
  phone: 'Teléfono',
  email: 'Correo',
} satisfies Record<keyof ComparableVehicle, string>

export type ComparisonField = keyof ComparableVehicle
export const comparisonFields = Object.keys(comparisonLabels) as ComparisonField[]
export function vehicleIdentifier(value: string | null) {
  return (value ?? '').toUpperCase().replace(/[\s-]/g, '')
}

export function compareVehicles(a: ComparableVehicle, b: ComparableVehicle) {
  const rows = comparisonFields.map((field) => {
    const left = a[field],
      right = b[field]
    const first = String(left ?? '').trim(),
      second = String(right ?? '').trim()
    const identifier = field === 'plate' || field === 'vin'
    const equal = identifier
      ? vehicleIdentifier(first) === vehicleIdentifier(second)
      : field === 'phone'
        ? phonesMatch(first, second)
        : first.toLowerCase() === second.toLowerCase()
    return {
      field,
      label: comparisonLabels[field],
      first,
      second,
      different: !!(first && second && !equal),
      missing: !first && !!second,
    }
  })
  const matches = rows.filter((r) => r.first && r.second && !r.different)
  return {
    rows,
    matches: matches.map((r) => r.label),
    conflicts: rows
      .filter((r) => r.different && (r.field === 'plate' || r.field === 'vin'))
      .map((r) => r.label),
  }
}
