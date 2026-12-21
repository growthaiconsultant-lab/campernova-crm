import { test, expect } from '@playwright/test'
import path from 'node:path'
test.beforeEach(async ({ page }) => {
  await page.route('http://capture.test/**', (r) =>
    r.fulfill({
      contentType: 'text/html',
      body: '<meta name="viewport" content="width=device-width,initial-scale=1"><div id="root"></div>',
    })
  )
  await page.goto('http://capture.test/captaciones')
  await page.addStyleTag({ path: path.resolve('.artifacts/buyer-followup/style.css') })
  await page.addScriptTag({ path: path.resolve('.artifacts/buyer-followup/captures.js') })
})
test('separa los estados, filtra y muestra el siguiente paso correcto', async ({ page }) => {
  await expect(page.locator('header').getByText('Captaciones', { exact: true })).toBeVisible()
  await expect(page.getByRole('link', { name: /^Tablero/ })).toHaveAttribute('aria-current', 'page')
  const first = page.getByRole('article', { name: 'Ford prueba' })
  await expect(first.getByRole('link', { name: 'Abrir anuncio' })).toHaveAttribute(
    'href',
    'https://example.test/anuncio'
  )
  await page.getByRole('combobox', { name: 'Responsable', exact: true }).selectOption('sin-asignar')
  await expect(first).toHaveCount(0)
  await page.getByRole('combobox', { name: 'Portal', exact: true }).selectOption('COCHES_NET')
  const card = page.getByRole('article', { name: 'Camper en seguimiento' })
  await card.getByLabel('Cambiar etapa').selectOption('ENTRADA_AGENDADA')
  await card.getByLabel('Fecha y hora de la cita').fill('2027-01-15T12:00')
  await card.getByRole('button', { name: 'Guardar cita' }).click()
  const createSeller = card.getByRole('button', { name: 'Vincular o crear ficha' })
  await expect(createSeller).toBeVisible()
  // Una etiqueta partida en dos líneas superaría la altura compacta de la tarjeta.
  await createSeller.scrollIntoViewIfNeeded()
  await expect(createSeller).toHaveCSS('height', '32px')
  await page.getByRole('button', { name: 'Limpiar filtros' }).click()
  await page.getByRole('link', { name: 'Convertidas 1' }).click()
  await expect(page.getByRole('article')).toHaveCount(1)
  await expect(page.getByRole('link', { name: 'Ver ficha del vendedor' })).toHaveAttribute(
    'href',
    '/vendedores/seller-demo'
  )
  await page.getByRole('link', { name: 'Rechazadas 1' }).click()
  await expect(page.getByText('Sin acción pendiente.')).toBeVisible()
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true)
})
test('abre el alta bajo demanda y permite revisar una captación duplicada sin crear otra', async ({
  page,
}) => {
  await page.getByRole('link', { name: 'Rechazadas 1' }).click()
  await page.getByRole('button', { name: 'Nueva captación' }).click()
  const form = page.getByRole('dialog')
  await form.getByLabel('Teléfono').fill('600111111')
  await form.getByRole('button', { name: 'Guardar captación' }).click()
  await form.getByRole('button', { name: 'Ver captación', exact: true }).click()
  await expect(form).toHaveCount(0)
  await expect(page.getByRole('link', { name: /^Tablero/ })).toHaveAttribute('aria-current', 'page')
  await expect(page.getByRole('article', { name: 'Ford prueba' })).toBeVisible()
  await page.getByRole('button', { name: 'Nueva captación' }).click()
  await form.getByLabel('Modelo').fill('Alta de prueba')
  await form.getByRole('button', { name: 'Guardar captación' }).click()
  await expect(page.getByRole('article', { name: 'Alta de prueba' })).toBeVisible()
  await expect(page.getByRole('link', { name: /^Tablero/ })).toHaveAttribute('aria-current', 'page')
})

test('filtra las entradas por fecha real y comercial', async ({ page }) => {
  await page.getByRole('link', { name: /^En stock/ }).click()
  await page.getByRole('button', { name: 'Todo el histórico' }).click()
  await page.getByLabel('Hasta', { exact: true }).fill('2026-11-30')
  const card = page.getByRole('article', { name: 'Recepción de diciembre' })
  await expect(card).toHaveCount(0)
  await page.getByLabel('Hasta', { exact: true }).fill('2026-12-01')
  await expect(card).toBeVisible()
  await page.getByRole('combobox', { name: 'Responsable', exact: true }).selectOption('sin-asignar')
  await expect(card).toHaveCount(0)
})

test('mantiene las siete columnas en el orden comercial incluso vacías', async ({ page }) => {
  const headings = page.getByLabel('Tablero de captaciones').getByRole('heading', { level: 2 })
  const stages = [
    'Por contactar',
    'No interés',
    'No contesta',
    'Seguimiento',
    'Visita confirmada',
    'Entrega agendada',
    'En stock',
  ]
  await expect(headings).toHaveText(stages)
  await page.getByRole('combobox', { name: 'Portal', exact: true }).selectOption('MILANUNCIOS')
  await expect(headings).toHaveText(stages)
  await expect(page.getByText('Sin tarjetas', { exact: true })).toHaveCount(7)
})

test('confirma la recepción de una ficha vinculada antes de pasarla a stock', async ({ page }) => {
  await page.getByRole('link', { name: 'Convertidas 1' }).click()
  await page.getByRole('button', { name: 'Registrar llegada' }).click()
  await page.getByRole('button', { name: 'Cancelar' }).click()
  await expect(page.getByRole('article', { name: 'Vehículo convertido' })).toBeVisible()
  await page.getByRole('button', { name: 'Registrar llegada' }).click()
  await page.getByRole('button', { name: 'Confirmar llegada' }).click()
  await page.getByRole('link', { name: /^En stock/ }).click()
  await expect(page.getByRole('article', { name: 'Vehículo convertido' })).toBeVisible()
})

test('soltar en stock permite vincular una ficha manual antes de confirmar la llegada', async ({
  page,
}, testInfo) => {
  test.skip(testInfo.project.name !== 'chrome', 'En móvil se usa el botón de recepción.')
  const card = page.getByRole('article', { name: 'Camper en seguimiento' })
  const stock = page.getByRole('heading', { name: 'En stock', exact: true })
  await card.dragTo(stock)
  const dialog = page.getByRole('dialog', { name: 'Registrar llegada a la nave' })
  await expect(dialog).toBeVisible()
  await expect(dialog.getByRole('button', { name: 'Crear ficha y confirmar llegada' })).toHaveCount(
    0
  )
  await dialog.getByRole('button', { name: /Ford Transit/ }).click()
  await expect(dialog.getByRole('link', { name: 'Revisar ficha' })).toHaveAttribute(
    'href',
    '/vendedores/manual'
  )
  await dialog.getByRole('button', { name: 'Vincular y confirmar llegada' }).click()
  await expect(dialog).toHaveCount(0)
  await expect(card.getByText(/Recepción/)).toBeVisible()
})

test('cancelar no convierte y crear exige una segunda confirmación', async ({ page }) => {
  const card = page.getByRole('article', { name: 'Camper en seguimiento' })
  await card.getByLabel('Cambiar etapa').selectOption('ENTRADA_AGENDADA')
  await card.getByLabel('Fecha y hora de la cita').fill('2027-01-15T12:00')
  await card.getByRole('button', { name: 'Guardar cita' }).click()
  await card.getByRole('button', { name: 'Vincular o crear ficha' }).click()
  const dialog = page.getByRole('dialog')
  await dialog.getByRole('button', { name: /Ford Transit/ }).click()
  await expect(dialog.getByRole('button', { name: 'Vincular ficha' })).toBeVisible()
  await dialog.getByRole('button', { name: 'Cancelar' }).click()
  await card.getByRole('button', { name: 'Registrar llegada' }).click()
  await dialog.getByRole('searchbox').fill('sin ficha')
  await expect(dialog.getByText(/No hay coincidencias/)).toBeVisible()
  await dialog.getByRole('button', { name: /No existe la ficha/ }).click()
  await expect(card.getByText(/Recepción/)).toHaveCount(0)
  await dialog.getByRole('button', { name: 'Crear ficha y confirmar llegada' }).click()
  await expect(dialog).toHaveCount(0)
  await expect(card.getByRole('link', { name: 'Ver ficha del vendedor' })).toHaveAttribute(
    'href',
    '/vendedores/created'
  )
})
