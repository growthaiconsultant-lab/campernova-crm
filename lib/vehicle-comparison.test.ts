import { expect, it } from 'vitest'
import { compareVehicles, type ComparableVehicle } from './vehicle-comparison'
const blank: ComparableVehicle = {
  plate: null,
  vin: null,
  brand: null,
  model: null,
  year: null,
  km: null,
  type: null,
  seats: null,
  length: null,
  sleepingPlaces: null,
  location: null,
  name: null,
  phone: null,
  email: null,
}

it('normaliza el formato sin cambiar los valores originales', () => {
  const a = { ...blank, plate: '1234-XXX', vin: 'WXYZ abc', phone: '600 000 000' }
  const b = { ...blank, plate: '1234 xxx', vin: 'wxyzabc', phone: '+34 600000000' }
  const data = compareVehicles(a, b)
  expect(data.matches).toEqual(['Matrícula', 'Bastidor', 'Teléfono'])
  expect(data.conflicts).toEqual([])
  expect(data.rows[0].first).toBe(a.plate)
})
it('distingue ceros y huecos sin tratar vacíos como coincidencias', () => {
  const { rows, matches } = compareVehicles({ ...blank, km: 0 }, { ...blank, km: 1250, year: 2022 })
  expect(matches).toEqual([])
  expect(rows.find((r) => r.field === 'km')).toMatchObject({
    different: true,
    missing: false,
    first: '0',
  })
  expect(rows.find((r) => r.field === 'year')?.missing).toBe(true)
})
it('detecta identificadores incompatibles incluso si el contacto coincide', () => {
  const a = { ...blank, phone: '600000000', plate: '1234ABC', vin: 'VIN1' }
  expect(compareVehicles(a, { ...a, plate: '1235ABC', vin: 'VIN2' }).conflicts).toEqual([
    'Matrícula',
    'Bastidor',
  ])
})
