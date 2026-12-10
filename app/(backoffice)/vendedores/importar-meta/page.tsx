import { createHash } from 'node:crypto'
import Link from 'next/link'
import { revalidatePath } from 'next/cache'
import { redirect } from 'next/navigation'
import { z } from 'zod'
import { Button } from '@/components/ui/button'
import { requireAdmin } from '@/lib/auth'
import { db } from '@/lib/db'
import {
  META_SELLER_SOURCE,
  metaSellerLeadId,
  metaSellerSchema,
  saveMetaSeller,
} from '@/lib/landing/seller-intake'

const PAGE = '/vendedores/importar-meta'
const ARCHIVE_SHA256 = 'df1c2c663706885ed825cadfd0088e3d0538d23c5a802b8906805718384cdc18'
const archiveSchema = z
  .array(z.object({ lead: metaSellerSchema, note: z.string().min(1).max(1_000) }).strict())
  .length(6)

async function importArchive(formData: FormData) {
  'use server'

  await requireAdmin()
  if (process.env.VERCEL_ENV !== 'production') redirect(`${PAGE}?estado=entorno`)

  const file = formData.get('archive')
  if (!file || typeof file === 'string' || file.size > 16 * 1024) {
    redirect(`${PAGE}?estado=archivo`)
  }

  const bytes = Buffer.from(await file.arrayBuffer())
  if (createHash('sha256').update(bytes).digest('hex') !== ARCHIVE_SHA256) {
    redirect(`${PAGE}?estado=archivo`)
  }

  const result = archiveSchema.safeParse(JSON.parse(bytes.toString('utf8')))
  if (!result.success) redirect(`${PAGE}?estado=archivo`)
  const records = result.data
  const ids = records.map(({ lead }) => metaSellerLeadId(lead))
  if (new Set(ids).size !== records.length) redirect(`${PAGE}?estado=archivo`)

  let verified = 0
  try {
    for (const { lead, note } of records) {
      await saveMetaSeller(db, lead, new Date(), note)
    }
    verified = await db.sellerLead.count({
      where: { id: { in: ids }, source: META_SELLER_SOURCE },
    })
  } catch {
    // No contact details, filenames or database errors in logs.
    console.error('[landing/seller] historical import incomplete')
  }

  revalidatePath('/vendedores')
  redirect(verified === records.length ? `${PAGE}?estado=confirmado` : `${PAGE}?estado=reintento`)
}

export default async function ImportarMeta({
  searchParams,
}: {
  searchParams: { estado?: string }
}) {
  await requireAdmin()

  return (
    <div className="max-w-2xl space-y-4">
      <h1 className="text-2xl font-bold">Importación de propietarios de Meta</h1>
      <p className="text-sm text-muted-foreground">
        Carga las seis solicitudes del formulario Vende tu camper del 22 y 23 de noviembre de 2026.
      </p>
      {searchParams.estado === 'confirmado' && (
        <p role="status">6 de 6 solicitudes confirmadas en el CRM.</p>
      )}
      {searchParams.estado === 'archivo' && <p role="alert">El archivo no coincide con el lote.</p>}
      {searchParams.estado === 'entorno' && (
        <p role="alert">La importación solo está disponible en producción.</p>
      )}
      {searchParams.estado === 'reintento' && (
        <p role="alert">Importación sin confirmar. Puedes volver a cargar el mismo archivo.</p>
      )}
      <form action={importArchive} className="flex flex-col items-start gap-3">
        <label htmlFor="archive">Archivo del lote</label>
        <input id="archive" name="archive" type="file" accept=".json,application/json" required />
        <Button type="submit">Importar seis solicitudes</Button>
      </form>
      <Link href="/vendedores?view=leads-web" className="text-sm underline">
        Ver solicitudes web
      </Link>
    </div>
  )
}
