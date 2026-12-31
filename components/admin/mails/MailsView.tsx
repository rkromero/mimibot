'use client'

import { useState } from 'react'
import type { Session } from 'next-auth'
import { useQuery } from '@tanstack/react-query'
import { AlertTriangle } from 'lucide-react'
import LeadPanel from '@/components/lead/LeadPanel'
import { cn } from '@/lib/utils'
import CadenasTab from './CadenasTab'
import CampanasTab from './CampanasTab'
import ConfigTab, { type EstadoMails } from './ConfigTab'
import PlantillasTab from './PlantillasTab'
import RegistroTab from './RegistroTab'
import { pedir } from './comun'

const TABS = [
  ['cadenas', 'Cadenas'], ['mails', 'Mails'], ['campanas', 'Campañas'], ['registro', 'Registro'], ['config', 'Configuración'],
] as const
type Tab = (typeof TABS)[number][0]

/** Operación → Mails: cadenas automáticas, mails, campañas puntuales y registro de lo enviado. */
export default function MailsView({ user }: { user: Session['user'] }) {
  const [lead, setLead] = useState<string | null>(null)
  const [tab, setTab] = useState<Tab>('cadenas')
  const { data: cfg } = useQuery<EstadoMails>({
    queryKey: ['mails-config'],
    queryFn: () => pedir('/api/admin/mails/config'),
    refetchInterval: 60_000,
  })

  return (
    <div className="w-full h-full overflow-y-auto">
      <div className="p-4 md:p-6 pb-24 md:pb-6 max-w-5xl mx-auto">
        <div className="flex items-start justify-between gap-3 flex-wrap">
          <div>
            <h1 className="text-xl font-semibold text-foreground">Mails</h1>
            <p className="text-xs text-muted-foreground mt-0.5">Cadenas automáticas, campañas puntuales y el registro de cada mail enviado.</p>
          </div>
          {cfg && (
            <span className={cn('px-2.5 py-1 rounded-full text-xs font-medium', cfg.activo ? 'bg-green-100 text-green-700 dark:bg-green-900/30 dark:text-green-300' : 'bg-muted text-muted-foreground')}>
              {cfg.activo ? `Envíos activos · ${cfg.enviadosHoy} de ${cfg.topeDiario} hoy` : 'Envíos apagados'}
            </span>
          )}
        </div>

        {cfg && (!cfg.activo || cfg.falta.length > 0 || cfg.ultimoError) && (
          <div className="mt-4 flex gap-3 rounded-lg border border-amber-300 bg-amber-50 text-amber-900 dark:bg-amber-950/30 dark:border-amber-800 dark:text-amber-200 p-3 text-sm">
            <AlertTriangle size={18} className="shrink-0 mt-0.5" />
            <div>
              {cfg.activo && cfg.ultimoError
                ? <p>Los mails no están saliendo. Resend respondió: {cfg.ultimoError}</p>
                : <p>No sale ningún mail todavía. Podés armar y revisar todo tranquilo.</p>}
              <button type="button" onClick={() => setTab('config')} className="mt-1 font-medium underline underline-offset-2">
                {cfg.falta.length > 0 ? `Ver lo que falta (${cfg.falta.length})` : 'Ir a Configuración'}
              </button>
            </div>
          </div>
        )}

        <div role="tablist" className="flex gap-1 border-b border-border mt-4 mb-4 overflow-x-auto">
          {TABS.map(([id, label]) => (
            <button
              key={id} type="button" role="tab" aria-selected={tab === id} onClick={() => setTab(id)}
              className={cn('px-3 py-2.5 text-sm whitespace-nowrap border-b-2 -mb-px', tab === id ? 'border-primary text-foreground font-medium' : 'border-transparent text-muted-foreground hover:text-foreground')}
            >
              {label}
            </button>
          ))}
        </div>

        {tab === 'cadenas' && <CadenasTab />}
        {tab === 'mails' && <PlantillasTab />}
        {tab === 'campanas' && <CampanasTab cfg={cfg} onLead={setLead} />}
        {tab === 'registro' && <RegistroTab onLead={setLead} />}
        {tab === 'config' && cfg && <ConfigTab cfg={cfg} />}
      </div>
      {lead && <LeadPanel leadId={lead} user={user} onClose={() => setLead(null)} />}
    </div>
  )
}
