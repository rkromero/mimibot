'use client'

import { useEffect, useRef } from 'react'
import { Search } from 'lucide-react'
import Avatar from '@/components/shared/Avatar'
import AsignadoChip from '@/components/shared/AsignadoChip'
import RecordatorioChip from '@/components/shared/RecordatorioChip'
import type { ItemInbox, PestanaInbox } from '@/lib/inbox/cache'
import { nombreLead } from '@/lib/clientes/nombre'
import { cn, relativeTime } from '@/lib/utils'

const PESTANAS: { clave: PestanaInbox; label: string }[] = [
  { clave: 'mine', label: 'Mías' },
  { clave: 'unassigned', label: 'Sin asignar' },
  { clave: 'all', label: 'Todas' },
]

type Props = {
  items: ItemInbox[]
  cargando: boolean
  hayMas: boolean
  cargandoMas: boolean
  onCargarMas: () => void
  pestana: PestanaInbox
  onPestana: (p: PestanaInbox) => void
  /** Ventas ve solo lo suyo: sin pestañas */
  soloMias: boolean
  conteos: Record<PestanaInbox, number> | undefined
  sinLeer: boolean
  onSinLeer: (v: boolean) => void
  cantSinLeer: number
  texto: string
  onTexto: (t: string) => void
  seleccionada: string | null
  onElegir: (id: string) => void
}

const cuenta = (n: number) => (n > 999 ? '999+' : String(n))

/** Columna izquierda del Inbox: buscador, pestañas y conversaciones, que se cargan al bajar. */
export default function ListaConversaciones(p: Props) {
  const fin = useRef<HTMLDivElement>(null)
  const { hayMas, cargandoMas, onCargarMas } = p
  useEffect(() => {
    const el = fin.current
    if (!el || !hayMas || cargandoMas) return
    const obs = new IntersectionObserver((e) => { if (e[0]?.isIntersecting) onCargarMas() }, { rootMargin: '300px' })
    obs.observe(el)
    return () => obs.disconnect()
  }, [hayMas, cargandoMas, onCargarMas])

  return (
    <>
      <div className="px-4 py-3 border-b border-border space-y-2">
        <div className="flex items-center justify-between gap-2">
          <h1 className="text-base font-semibold">Inbox</h1>
          <button
            type="button"
            onClick={() => p.onSinLeer(!p.sinLeer)}
            aria-pressed={p.sinLeer}
            className={cn(
              'flex items-center gap-1 px-3 min-h-[44px] md:min-h-[30px] text-sm rounded-full border transition-colors',
              p.sinLeer ? 'border-foreground bg-foreground text-background font-medium' : 'border-border text-muted-foreground hover:bg-accent/50',
            )}
          >
            No leídas
            {p.cantSinLeer > 0 && <span className="tabular-nums">({cuenta(p.cantSinLeer)})</span>}
          </button>
        </div>
        <div className="relative">
          <Search size={15} className="absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground" aria-hidden />
          <input
            type="search"
            value={p.texto}
            onChange={(e) => p.onTexto(e.target.value)}
            placeholder="Buscar en el Inbox..."
            aria-label="Buscar por nombre, marca, teléfono o algo escrito en la charla"
            className="w-full h-11 md:h-9 pl-9 pr-3 text-base md:text-sm rounded-md border border-border bg-background text-foreground placeholder:text-muted-foreground focus:outline-none focus:ring-1 focus:ring-ring"
          />
        </div>
        {!p.soloMias && (
          <div className="flex gap-1">
            {PESTANAS.map(({ clave, label }) => (
              <button
                key={clave}
                type="button"
                aria-pressed={p.pestana === clave}
                onClick={() => p.onPestana(clave)}
                className={cn(
                  'flex flex-1 items-center justify-center gap-1 px-2 min-h-[44px] md:min-h-[30px] text-sm rounded-md whitespace-nowrap transition-colors',
                  p.pestana === clave ? 'bg-accent text-foreground font-medium' : 'text-muted-foreground hover:bg-accent/50',
                )}
              >
                {label}
                {p.conteos && <span className="text-xs text-muted-foreground tabular-nums">{cuenta(p.conteos[clave])}</span>}
              </button>
            ))}
          </div>
        )}
      </div>

      <div className="flex-1 overflow-y-auto pb-20 md:pb-0">
        {p.cargando ? (
          <p className="py-8 text-center text-sm text-muted-foreground">Cargando...</p>
        ) : p.items.length === 0 ? (
          <p className="px-4 py-8 text-center text-sm text-muted-foreground">
            {p.texto.trim() ? `Nada con "${p.texto.trim()}".` : p.sinLeer ? 'No hay conversaciones sin leer.' : 'No hay conversaciones.'}
          </p>
        ) : (
          p.items.map((item) => <Conversacion key={item.conversationId} item={item} seleccionada={p.seleccionada} onElegir={p.onElegir} />)
        )}
        {hayMas && <div ref={fin} className="py-4 text-center text-sm text-muted-foreground">Cargando más...</div>}
      </div>
    </>
  )
}

function Conversacion({ item, seleccionada, onElegir }: { item: ItemInbox; seleccionada: string | null; onElegir: (id: string) => void }) {
  const nombre = nombreLead(item.nombre, item.empresa)
  return (
    // role="button" sobre un <div> (no <button>) porque adentro hay
    // <div>/<p>: anidar bloques dentro de <button> es HTML inválido y
    // rompe la hidratación (React #418).
    <div
      key={item.conversationId}
      role="button"
      tabIndex={0}
      onClick={() => {
        onElegir(item.conversationId)
      }}
      onKeyDown={(e) => {
        if (e.key === 'Enter' || e.key === ' ') {
          e.preventDefault()
          onElegir(item.conversationId)
        }
      }}
      className={cn(
        'w-full flex items-start gap-3 px-4 py-3 text-left border-b border-border cursor-pointer',
        'hover:bg-accent/50 transition-colors duration-100',
        'min-h-[72px]',
        seleccionada === item.conversationId && 'bg-accent',
        item.unreadCount > 0 && 'border-l-2 border-l-primary',
      )}
    >
      <Avatar
        name={nombre.principal}
        color={item.assignedUserColor ?? '#6b7280'}
        size="md"
      />
      <div className="flex-1 min-w-0">
        <div className="flex items-center justify-between gap-1">
          <div className="flex items-center gap-1.5 min-w-0 flex-1">
            <span className={cn(
              'text-sm truncate',
              item.unreadCount > 0 ? 'font-semibold text-foreground' : 'font-medium text-foreground',
            )}>
              {nombre.principal}
            </span>
            <span className={cn(
              'shrink-0 text-[11.5px] font-medium px-1.5 py-0.5 rounded-full',
              item.tipo === 'cliente'
                ? 'bg-green-100 text-green-700 dark:bg-green-900/30 dark:text-green-400'
                : 'bg-blue-100 text-blue-700 dark:bg-blue-900/30 dark:text-blue-400',
            )}>
              {item.tipo === 'cliente' ? 'Cliente' : 'Lead'}
            </span>
            {item.recordatorioAt && (
              <RecordatorioChip fecha={item.recordatorioAt} nota={item.recordatorioNota} className="shrink-0" />
            )}
          </div>
          <div className="flex items-center gap-1.5 shrink-0">
            {item.unreadCount > 0 && (
              <span className="text-xs font-medium text-primary-foreground bg-primary rounded-full px-1.5 min-w-[18px] text-center tabular-nums">
                {item.unreadCount}
              </span>
            )}
            {item.lastMessageAt && (
              <span className="text-xs text-muted-foreground">
                {relativeTime(item.lastMessageAt)}
              </span>
            )}
          </div>
        </div>
        {nombre.secundario && (
          <p className="text-xs text-muted-foreground truncate">
            {nombre.secundario}
          </p>
        )}
        <div className="flex items-center gap-1.5 mt-0.5 min-w-0">
          <p className="text-xs text-muted-foreground truncate flex-1 min-w-0">
            {previewMessage(item)}
          </p>
          <AsignadoChip nombre={item.assignedUserName} color={item.assignedUserColor} />
        </div>
      </div>
    </div>
  )
}

function previewMessage(item: ItemInbox): string {
  if (!item.lastMessageBody && !item.lastMessageType) return 'Sin mensajes'
  const type = item.lastMessageType
  if (type === 'image') return 'Imagen'
  if (type === 'audio') return 'Audio'
  if (type === 'video') return 'Video'
  if (type === 'document') return 'Documento'
  return item.lastMessageBody?.slice(0, 60) ?? ''
}
