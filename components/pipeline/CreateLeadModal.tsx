'use client'

import { refrescarPipeline } from '@/lib/leads/cache'
import { useState, useTransition } from 'react'
import { X } from 'lucide-react'
import { cn } from '@/lib/utils'
import { useSession } from 'next-auth/react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { useToast } from '@/components/shared/ToastProvider'
import type { PipelineStage, User } from '@/types/db'

type Props = {
  stages: PipelineStage[]
  onClose: () => void
}

type AgentOption = Pick<User, 'id' | 'name' | 'avatarColor'>

export default function CreateLeadModal({ stages, onClose }: Props) {
  const queryClient = useQueryClient()
  const { data: session } = useSession()
  const canAssign = session?.user?.role === 'admin' || session?.user?.role === 'gerente'
  const [isPending, startTransition] = useTransition()
  const [error, setError] = useState<string | null>(null)
  const toast = useToast()

  const [form, setForm] = useState({
    contactName: '',
    empresa: '',
    contactPhone: '',
    contactEmail: '',
    stageId: stages[0]?.id ?? '',
    assignedTo: '',
    budget: '',
    productInterest: '',
    notes: '',
    direccion: '',
    localidad: '',
    source: 'manual' as const,
    // Plantilla de apertura por WhatsApp al crearlo (solo si tiene teléfono)
    enviarApertura: true,
  })

  const { data: agents = [] } = useQuery<AgentOption[]>({
    queryKey: ['agents-list'],
    queryFn: async () => {
      // Agentes y también admins: un lead se puede asignar a un admin (p. ej. Teo)
      const res = await fetch('/api/users?role=agent,rtv,admin&active=true')
      if (!res.ok) return []
      const json = await res.json() as { data: AgentOption[] }
      return json.data
    },
    staleTime: 60_000,
    enabled: canAssign,
  })

  function set<K extends keyof typeof form>(key: K, value: (typeof form)[K]) {
    setForm((prev) => ({ ...prev, [key]: value }))
  }

  function handleSubmit(e: React.FormEvent) {
    e.preventDefault()
    setError(null)

    if (!form.contactName.trim()) {
      setError('El nombre del contacto es requerido')
      return
    }
    if (!form.stageId) {
      setError('Seleccioná una etapa')
      return
    }

    startTransition(async () => {
      const res = await fetch('/api/leads', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          contactName: form.contactName.trim(),
          empresa: form.empresa.trim() || undefined,
          contactPhone: form.contactPhone.trim() || undefined,
          contactEmail: form.contactEmail.trim() || undefined,
          stageId: form.stageId,
          assignedTo: form.assignedTo || undefined,
          budget: form.budget ? Number(form.budget) : undefined,
          productInterest: form.productInterest.trim() || undefined,
          notes: form.notes.trim() || undefined,
          direccion: form.direccion.trim() || undefined,
          localidad: form.localidad.trim() || undefined,
          source: form.source,
          enviarApertura: form.enviarApertura && !!form.contactPhone.trim(),
        }),
      })

      if (!res.ok) {
        const data = await res.json() as { error: string }
        setError(typeof data.error === 'string' ? data.error : 'Error al crear lead')
        return
      }

      const json = await res.json() as { apertura?: { enviada: boolean; motivo?: string } | null }
      if (json.apertura && !json.apertura.enviada) {
        toast.warning(`Lead creado, pero no se mandó la apertura: ${json.apertura.motivo ?? 'sin detalle'}`)
      }

      refrescarPipeline(queryClient)
      onClose()
    })
  }

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center">
      <button
        className="absolute inset-0 bg-black/20 dark:bg-black/40"
        onClick={onClose}
        aria-label="Cerrar"
      />
      <div className="relative z-10 w-full max-w-md bg-background border border-border rounded-lg shadow-lg">
        <div className="flex items-center justify-between px-5 py-3.5 border-b border-border">
          <h2 className="text-sm font-semibold text-foreground">Nuevo lead</h2>
          <button
            onClick={onClose}
            className="p-1 text-muted-foreground hover:text-foreground transition-colors"
          >
            <X size={15} />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="px-5 py-4 space-y-3">
          {/* Contacto */}
          <div>
            <label className="block text-xs text-muted-foreground mb-1">Nombre *</label>
            <input
              autoFocus
              required
              value={form.contactName}
              onChange={(e) => set('contactName', e.target.value)}
              placeholder="Nombre del contacto"
              className={inputClass}
            />
          </div>

          <div>
            <label className="block text-xs text-muted-foreground mb-1">Empresa / marca</label>
            <input
              value={form.empresa}
              onChange={(e) => set('empresa', e.target.value)}
              placeholder="Razón social o nombre de fantasía"
              maxLength={200}
              className={inputClass}
            />
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block text-xs text-muted-foreground mb-1">Teléfono</label>
              <input
                type="tel"
                value={form.contactPhone}
                onChange={(e) => set('contactPhone', e.target.value)}
                placeholder="+549..."
                className={inputClass}
              />
            </div>
            <div>
              <label className="block text-xs text-muted-foreground mb-1">Email</label>
              <input
                type="email"
                value={form.contactEmail}
                onChange={(e) => set('contactEmail', e.target.value)}
                placeholder="email@ejemplo.com"
                className={inputClass}
              />
            </div>
          </div>

          <label className="flex items-center gap-2 text-xs text-muted-foreground">
            <input
              type="checkbox"
              checked={form.enviarApertura}
              disabled={!form.contactPhone.trim()}
              onChange={(e) => set('enviarApertura', e.target.checked)}
              className="h-3.5 w-3.5 rounded border-border"
            />
            Mandarle la plantilla de apertura por WhatsApp al crearlo
          </label>

          <div className={canAssign ? 'grid grid-cols-2 gap-3' : ''}>
            <div>
              <label className="block text-xs text-muted-foreground mb-1">Etapa *</label>
              <select
                value={form.stageId}
                onChange={(e) => set('stageId', e.target.value)}
                className={inputClass}
              >
                {stages.filter((s) => !s.isTerminal).map((s) => (
                  <option key={s.id} value={s.id}>{s.name}</option>
                ))}
              </select>
            </div>
            {canAssign && (
              <div>
                <label className="block text-xs text-muted-foreground mb-1">Asignar a</label>
                <select
                  value={form.assignedTo}
                  onChange={(e) => set('assignedTo', e.target.value)}
                  className={inputClass}
                >
                  <option value="">Sin asignar</option>
                  {agents.map((a) => (
                    <option key={a.id} value={a.id}>{a.name ?? a.id}</option>
                  ))}
                </select>
              </div>
            )}
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block text-xs text-muted-foreground mb-1">Presupuesto</label>
              <input
                type="number"
                min="0"
                value={form.budget}
                onChange={(e) => set('budget', e.target.value)}
                placeholder="0"
                className={inputClass}
              />
            </div>
            <div>
              <label className="block text-xs text-muted-foreground mb-1">Producto / Interés</label>
              <input
                value={form.productInterest}
                onChange={(e) => set('productInterest', e.target.value)}
                placeholder="Ej: Plan Pro"
                className={inputClass}
              />
            </div>
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block text-xs text-muted-foreground mb-1">Dirección</label>
              <input
                value={form.direccion}
                onChange={(e) => set('direccion', e.target.value)}
                placeholder="Calle y nº"
                className={inputClass}
              />
            </div>
            <div>
              <label className="block text-xs text-muted-foreground mb-1">Localidad</label>
              <input
                value={form.localidad}
                onChange={(e) => set('localidad', e.target.value)}
                placeholder="Ciudad / localidad"
                className={inputClass}
              />
            </div>
          </div>

          <div>
            <label className="block text-xs text-muted-foreground mb-1">Notas</label>
            <textarea
              rows={2}
              value={form.notes}
              onChange={(e) => set('notes', e.target.value)}
              placeholder="Observaciones iniciales..."
              className={cn(inputClass, 'resize-none')}
            />
          </div>

          {error && <p className="text-xs text-destructive">{error}</p>}

          <div className="flex gap-2 pt-1">
            <button
              type="submit"
              disabled={isPending}
              className="px-4 py-1.5 text-sm font-medium rounded-md bg-primary text-primary-foreground hover:bg-primary/90 transition-colors disabled:opacity-50"
            >
              {isPending ? 'Creando...' : 'Crear lead'}
            </button>
            <button
              type="button"
              onClick={onClose}
              className="px-4 py-1.5 text-sm text-muted-foreground hover:text-foreground transition-colors"
            >
              Cancelar
            </button>
          </div>
        </form>
      </div>
    </div>
  )
}

const inputClass = cn(
  'w-full px-3 py-2.5 md:py-1.5 text-[16px] md:text-sm rounded-md border',
  'border-border bg-background text-foreground',
  'focus:outline-none focus:ring-1 focus:ring-ring',
  'transition-colors duration-100',
)
