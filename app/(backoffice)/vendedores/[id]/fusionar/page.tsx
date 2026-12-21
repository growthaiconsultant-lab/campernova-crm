import { notFound } from 'next/navigation'
import { requireAgente } from '@/lib/auth'
import { db } from '@/lib/db'
import { crmVehicleLabel } from '@/lib/display'
import { MergeWorkspace } from './workspace'

export default async function MergePage({ params }: { params: { id: string } }) {
  await requireAgente()
  const lead = await db.sellerLead.findUnique({
    where: { id: params.id, intakeStatus: 'ADMITIDO', archivedAt: null },
    select: {
      id: true,
      vehicle: { select: { brand: true, model: true, year: true, plate: true } },
    },
  })
  if (!lead?.vehicle) notFound()
  return <MergeWorkspace id={lead.id} label={crmVehicleLabel(lead.vehicle)} />
}
