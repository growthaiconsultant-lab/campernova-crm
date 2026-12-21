import { test, expect, type Page } from '@playwright/test'
import path from 'node:path'

async function open(page: Page, blocked = false) {
  await page.route('http://fusion.test/**', (r) =>
    r.fulfill({
      contentType: 'text/html',
      body: '<meta name="viewport" content="width=device-width,initial-scale=1"><title>Comparar</title><div id="root"></div>',
    })
  )
  await page.goto('http://fusion.test/fusionar' + (blocked ? '?blocked' : ''))
  await page.addStyleTag({ path: path.resolve('.artifacts/buyer-followup/style.css') })
  await page.addScriptTag({ path: path.resolve('.artifacts/buyer-followup/vehicleMerge.js') })
  const search = page.getByRole('searchbox')
  await search.fill('nada')
  await page.getByRole('button', { name: 'Buscar', exact: true }).click()
  await expect(page.getByText(/No hay resultados/)).toBeVisible()
  await search.fill('Ducato')
  await page.getByRole('button', { name: 'Buscar', exact: true }).click()
  await page.getByRole('button', { name: /Comparar/ }).click()
}
test('elegir principal obliga a revisar de nuevo y confirmar explícitamente', async ({ page }) => {
  await open(page)
  await expect(page.getByRole('link', { name: 'Cancelar' })).toHaveAttribute(
    'href',
    '/vendedores/manual'
  )
  const confirm = page.getByRole('button', { name: 'Confirmar fusión' })
  await expect(confirm).toBeDisabled()
  await page.getByRole('checkbox').check()
  await page.getByRole('button', { name: 'Intercambiar principal' }).click()
  await expect(confirm).toBeDisabled()
  await expect(page).toHaveTitle('Comparar')
  await expect(page.getByRole('link', { name: /Ducato camper/ })).toHaveAttribute(
    'href',
    '/vendedores/captura'
  )
  await page.getByRole('checkbox').check()
  await confirm.click()
  await expect(page).toHaveTitle('Guardado captura')
})
test('un conflicto crítico impide confirmar y permite volver sin cambios', async ({ page }) => {
  await open(page, true)
  await expect(page.getByRole('alert')).toContainText('Dos inspecciones activas')
  await expect(page.getByRole('button', { name: 'Confirmar fusión' })).toHaveCount(0)
  await page.getByRole('button', { name: 'Cambiar ficha' }).click()
  await expect(page.getByRole('searchbox')).toBeVisible()
  await expect(page).toHaveTitle('Comparar')
})
