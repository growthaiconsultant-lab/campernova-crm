export function DocumentProgress({ value }: { value: number | null }) {
  return (
    <div role="status" className="space-y-1 text-xs text-muted-foreground">
      <div>
        {value === null
          ? 'Procesando archivo…'
          : value === 100
            ? 'Verificando y guardando…'
            : 'Subiendo ' + value + ' %'}
      </div>
      <progress
        className="block h-2 w-full"
        aria-label="Progreso de subida"
        max={100}
        value={value === null || value === 100 ? undefined : value}
      />
    </div>
  )
}
