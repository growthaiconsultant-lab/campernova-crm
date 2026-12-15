'use client'

import { LEGAL_CATEGORIES as ALL_CATEGORIES } from '@/lib/vehicle-legal/requirements'
import { documentBody, transferError } from '@/lib/storage/document-client'
import { OFFICE_ACCEPT } from '@/lib/storage/private-documents'
import { DocumentProgress } from '@/components/document-progress'
import { useRef, useState, useTransition } from 'react'
import { toast } from 'sonner'
import { FileText, Upload, Trash2, ExternalLink, AlertCircle } from 'lucide-react'
import { Button } from '@/components/ui/button'
import {
  uploadVehicleDocument,
  deleteVehicleDocument,
  getVehicleDocumentSignedUrl,
} from '@/app/(backoffice)/vendedores/[id]/legal-actions'
import { DOC_LABELS, PUBLICADO_REQUIRED_DOCS } from '@/lib/vehicle-legal'
import type { VehicleDocumentCategory } from '@prisma/client'

export interface VehicleDocumentItem {
  id: string
  category: VehicleDocumentCategory
  name: string
  url: string
  fileSize: number | null
  mimeType: string | null
  createdAt: Date
  uploadedBy: { name: string } | null
}

const REQUIRED = new Set<VehicleDocumentCategory>(PUBLICADO_REQUIRED_DOCS)

interface Props {
  vehicleId: string
  documents: VehicleDocumentItem[]
  isAdmin: boolean
  canUpload: boolean
}

function formatBytes(bytes: number | null): string {
  if (!bytes) return ''
  if (bytes < 1024) return `${bytes} B`
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(0)} KB`
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`
}

function UploadInline({
  vehicleId,
  category,
}: {
  vehicleId: string
  category: VehicleDocumentCategory
}) {
  const [isPending, setPending] = useState(false)
  const [progress, setProgress] = useState<number | null>(null)
  const [error, setError] = useState('')
  const inputRef = useRef<HTMLInputElement>(null)
  const attempt = useRef<{ file: File; id: string }>()
  const lock = useRef(false)

  async function send(file: File) {
    if (lock.current) return
    lock.current = true
    setPending(true)
    setProgress(null)
    setError('')
    try {
      if (attempt.current?.file !== file) attempt.current = { file, id: crypto.randomUUID() }
      const fd = await documentBody(
        file,
        { kind: 'legal', id: vehicleId },
        attempt.current.id,
        setProgress
      )
      fd.set('category', category)
      fd.set('name', DOC_LABELS[category])
      const res = await uploadVehicleDocument(vehicleId, fd)
      if (!res.ok) {
        setError(res.error)
        return
      }
      attempt.current = undefined
      toast.success('Documento subido')
    } catch (error) {
      setError(transferError(error))
    } finally {
      lock.current = false
      setPending(false)
    }
  }

  return (
    <div>
      <input
        ref={inputRef}
        type="file"
        accept={OFFICE_ACCEPT}
        className="hidden"
        id={`upload-${category}`}
        onChange={(e) => {
          const file = e.target.files?.[0]
          e.target.value = ''
          if (file) void send(file)
        }}
        disabled={isPending}
      />
      <button
        type="button"
        onClick={() => inputRef.current?.click()}
        disabled={isPending}
        className="inline-flex cursor-pointer items-center gap-1.5 rounded-md border border-dashed px-3 py-1.5 text-xs text-muted-foreground transition-colors hover:border-foreground hover:text-foreground"
      >
        <Upload className="h-3 w-3" />
        {isPending ? 'Subiendo…' : 'Subir documento'}
      </button>
      {isPending && <DocumentProgress value={progress} />}
      {error && (
        <div role="alert" className="mt-1 max-w-xs text-xs text-red-700">
          {error}
          {attempt.current && (
            <button
              type="button"
              className="ml-2 underline"
              onClick={() => {
                if (attempt.current) void send(attempt.current.file)
              }}
            >
              Reintentar
            </button>
          )}
        </div>
      )}
    </div>
  )
}

function DocumentCard({ doc, isAdmin }: { doc: VehicleDocumentItem; isAdmin: boolean }) {
  const [isDeleting, startDeleteTransition] = useTransition()
  const [isOpening, startOpenTransition] = useTransition()

  function handleOpen() {
    startOpenTransition(async () => {
      const res = await getVehicleDocumentSignedUrl(doc.id)
      if (res.ok) {
        window.open(res.url, '_blank')
      } else {
        toast.error(res.error)
      }
    })
  }

  function handleDelete() {
    if (!confirm(`¿Eliminar "${doc.name}"? Esta acción no se puede deshacer.`)) return
    startDeleteTransition(async () => {
      const res = await deleteVehicleDocument(doc.id)
      if (res.ok) {
        toast.success('Documento eliminado')
      } else {
        toast.error(res.error)
      }
    })
  }

  return (
    <div className="flex items-center justify-between gap-2 rounded-md border bg-muted/30 px-3 py-2">
      <div className="flex min-w-0 items-center gap-2">
        <FileText className="h-4 w-4 shrink-0 text-muted-foreground" />
        <div className="min-w-0">
          <p className="truncate text-sm font-medium">{doc.name}</p>
          <p className="text-xs text-muted-foreground">
            {doc.createdAt.toLocaleDateString('es-ES', { timeZone: 'Europe/Madrid' })}
            {doc.uploadedBy ? ` · ${doc.uploadedBy.name}` : ''}
            {doc.fileSize ? ` · ${formatBytes(doc.fileSize)}` : ''}
          </p>
        </div>
      </div>
      <div className="flex shrink-0 gap-1">
        <Button
          variant="ghost"
          size="icon"
          className="h-7 w-7"
          onClick={handleOpen}
          disabled={isOpening}
          title="Ver documento"
        >
          <ExternalLink className="h-3.5 w-3.5" />
        </Button>
        {isAdmin && (
          <Button
            variant="ghost"
            size="icon"
            className="h-7 w-7 text-destructive hover:text-destructive"
            onClick={handleDelete}
            disabled={isDeleting}
            title="Eliminar documento"
          >
            <Trash2 className="h-3.5 w-3.5" />
          </Button>
        )}
      </div>
    </div>
  )
}

export function VehicleDocumentsList({ vehicleId, documents, isAdmin, canUpload }: Props) {
  const byCategory = new Map<VehicleDocumentCategory, VehicleDocumentItem[]>()
  for (const doc of documents) {
    const existing = byCategory.get(doc.category) ?? []
    byCategory.set(doc.category, [...existing, doc])
  }

  function categoryRow(cat: VehicleDocumentCategory) {
    const docs = byCategory.get(cat) ?? []
    const isRequired = REQUIRED.has(cat)
    const hasDocs = docs.length > 0

    return (
      <div key={cat} id={`prep-doc-${cat}`} tabIndex={-1} className="scroll-mt-24 space-y-1.5">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-1.5">
            <p className="text-xs font-medium">{DOC_LABELS[cat]}</p>
            {isRequired && !hasDocs && (
              <span className="inline-flex items-center gap-0.5 rounded-full bg-amber-50 px-1.5 py-0.5 text-[10px] font-medium text-amber-700">
                <AlertCircle className="h-2.5 w-2.5" />
                Pendiente
              </span>
            )}
            {!isRequired && !hasDocs && (
              <span className="text-[10px] text-muted-foreground">Opcional</span>
            )}
          </div>
          {canUpload && !hasDocs && <UploadInline vehicleId={vehicleId} category={cat} />}
        </div>
        {hasDocs && (
          <div className="space-y-1">
            {docs.map((d) => (
              <DocumentCard key={d.id} doc={d} isAdmin={isAdmin} />
            ))}
            {canUpload && <UploadInline vehicleId={vehicleId} category={cat} />}
          </div>
        )}
      </div>
    )
  }
  const received = ALL_CATEGORIES.filter((cat) => byCategory.has(cat))
  const empty = ALL_CATEGORIES.filter((cat) => !byCategory.has(cat))
  return (
    <div className="ph-no-capture ph-mask space-y-4" data-sentry-mask>
      <p className="text-xs text-muted-foreground">
        PDF, JPG, PNG, WebP, HEIC, HEIF, Word o Excel · Máximo 25 MiB por archivo.
      </p>
      {received.length ? (
        received.map(categoryRow)
      ) : (
        <p className="text-sm text-muted-foreground">
          Todavía no hay archivos en el expediente legal.
        </p>
      )}
      {empty.length > 0 && canUpload && (
        <details>
          <summary className="cursor-pointer py-2 text-sm font-medium">
            Adjuntar otro tipo de documento
          </summary>
          <div className="space-y-3">{empty.map(categoryRow)}</div>
        </details>
      )}
    </div>
  )
}
