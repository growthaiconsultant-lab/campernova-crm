import {
  Prisma,
  type PrismaClient,
  type Vehicle,
  type BuyerLead,
  type VehicleCapture,
} from '@prisma/client'
import { z } from 'zod'

export const searchQuery = z
  .string()
  .trim()
  .min(2)
  .max(200)
  .refine((q) => !q.includes('\0'))

// Un término puede coincidir con cualquier campo de la misma ficha. Los símbolos
// % y _ son literales. No interpolar nombres de columna procedentes del cliente.
function searchTerms(query: string) {
  const text = query
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .trim()
  // No compactar dos referencias numéricas independientes (p. ej. año y matrícula).
  const digits = text.replace(/\D/g, '')
  if (/^\+?[\d ().-]+$/.test(text) && digits.length >= 9 && digits.length <= 15) {
    return [digits.replace(/^(?:0034|34)(?=\d{9}$)/, '')]
  }
  return Array.from(new Set(text.split(/\s+/).filter(Boolean)))
}

function matches(query: string, fields: Prisma.Sql, ids: Prisma.Sql[], plate?: Prisma.Sql) {
  const terms = searchTerms(query)
  if (!terms.length) return Prisma.sql`FALSE`
  const text = Prisma.sql`regexp_replace(lower(normalize(concat_ws(' ', ${fields}), NFD)), ${'[\u0300-\u036f]'}, '', 'g')`
  const conditions = terms.map((term) => {
    const choices = [Prisma.sql`strpos(${text}, ${term}) > 0`]
    const ref = term.replace(/^#/, '')
    if (ref.length >= 4) {
      for (const id of ids)
        choices.push(Prisma.sql`right(lower(${id}), ${ref.length}::int) = ${ref}`)
    }
    const compact = term.replace(/-/g, '')
    if (plate && compact && compact !== term) {
      choices.push(Prisma.sql`strpos(${plate}, ${compact}) > 0`)
    }
    return Prisma.sql`(${Prisma.join(choices, ' OR ')})`
  })
  return Prisma.join(conditions, ' AND ')
}

// Alias v = vehicles, s = seller_leads. La barra global admite vendedores sin vehículo.
export function vehicleSearchSql(query: string) {
  const plate = Prisma.sql`regexp_replace(lower(v.plate), '[[:space:]-]+', '', 'g')`
  return matches(
    query,
    Prisma.sql`
    v.brand, v.model, v.year, v.plate, ${plate}, v.vin, s.name, s.email, s.phone,
    regexp_replace(s.phone, '[^0-9]', '', 'g')`,
    [Prisma.sql`v.id`, Prisma.sql`s.id`],
    plate
  )
}

// LEFT JOIN para vendedores sin vehículo y captaciones aún sin vendedor.
export const notDiscardedSql = Prisma.sql`s.merged_into_id IS NULL AND s.status IS DISTINCT FROM 'DESCARTADO' AND v.status IS DISTINCT FROM 'DESCARTADO'`

type BuyerHit = Pick<BuyerLead, 'id' | 'name' | 'phone'>
type CaptureHit = Pick<VehicleCapture, 'id' | 'title' | 'phone' | 'sellerLeadId'>
type VehicleHit = Pick<
  Vehicle,
  'id' | 'brand' | 'model' | 'year' | 'plate' | 'status' | 'sellerLeadId'
>
type SellerHit = Pick<Vehicle, 'brand' | 'model' | 'year' | 'plate'> & {
  id: string
  name: string | null
  vehicleId: string | null
}

export async function readCommercialSearch(db: PrismaClient, query: string) {
  // Una referencia antigua sigue llevando al expediente principal.
  const vehicleMatch = Prisma.sql`(${vehicleSearchSql(query)} OR s.id IN (
    SELECT s.merged_into_id FROM seller_leads s JOIN vehicles v ON v.seller_lead_id=s.id
    WHERE s.merged_into_id IS NOT NULL AND ${vehicleSearchSql(query)}
  ))`
  const buyerMatch = matches(
    query,
    Prisma.sql`
    contact.name, contact.email, contact.phone, regexp_replace(contact.phone, '[^0-9]', '', 'g'),
    contact.followup_title, contact.use_zone, contact.vehicle_type, contact.trade_in_brand, contact.trade_in_model`,
    [Prisma.sql`contact.id`]
  )
  const captureMatch = matches(
    query,
    Prisma.sql`c.title, c.phone, regexp_replace(c.phone, '[^0-9]', '', 'g')`,
    [Prisma.sql`c.id`]
  )
  const [buyers, sellers, vehicles, captures] = await Promise.all([
    db.$queryRaw<BuyerHit[]>`
      SELECT b.id, b.name, b.phone FROM buyer_leads b
      WHERE b.merged_into_id IS NULL AND b.id IN (
        SELECT coalesce(contact.merged_into_id, contact.id)
        FROM buyer_leads contact WHERE ${buyerMatch}
      )
      ORDER BY b.updated_at DESC, b.id LIMIT 5`,
    db.$queryRaw<SellerHit[]>`
      SELECT s.id, s.name, v.id AS "vehicleId", v.brand, v.model, v.year, v.plate
      FROM seller_leads s LEFT JOIN vehicles v ON v.seller_lead_id = s.id
      WHERE ${notDiscardedSql} AND ${vehicleMatch} ORDER BY s.updated_at DESC, s.id LIMIT 5`,
    db.$queryRaw<VehicleHit[]>`
      SELECT v.id, v.brand, v.model, v.year, v.plate, v.status, v.seller_lead_id AS "sellerLeadId"
      FROM vehicles v JOIN seller_leads s ON s.id = v.seller_lead_id
      WHERE ${notDiscardedSql} AND ${vehicleMatch} ORDER BY v.updated_at DESC, v.id LIMIT 5`,
    db.$queryRaw<CaptureHit[]>`
      SELECT c.id, c.title, c.phone, c.seller_lead_id AS "sellerLeadId"
      FROM vehicle_captures c
      LEFT JOIN seller_leads s ON s.id = c.seller_lead_id
      LEFT JOIN vehicles v ON v.seller_lead_id = s.id
      WHERE ${notDiscardedSql} AND ${captureMatch} ORDER BY c.updated_at DESC, c.id LIMIT 3`,
  ])
  return { buyers, sellers, vehicles, captures }
}
