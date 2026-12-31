'use client'

import { useState } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import { CheckCircle2, Circle } from 'lucide-react'
import { useToast } from '@/components/shared/ToastProvider'
import type { ConfigMails } from '@/lib/mails/config'
import { Campo, Interruptor, botonPrimario, inputClass, pedir, textoError } from './comun'

export type EstadoMails = Omit<ConfigMails, 'updatedAt'> & { falta: string[]; avisos: boolean; urlAvisos: string; enviadosHoy: number }

const HORAS = Array.from({ length: 25 }, (_, h) => h)

export default function ConfigTab({ cfg }: { cfg: EstadoMails }) {
  const toast = useToast()
  const qc = useQueryClient()
  const [d, setD] = useState({
    remitenteNombre: cfg.remitenteNombre, remitenteEmail: cfg.remitenteEmail, responderA: cfg.responderA,
    topeDiario: cfg.topeDiario, horaDesde: cfg.horaDesde, horaHasta: cfg.horaHasta, finDeSemana: cfg.finDeSemana,
  })
  const [guardando, setGuardando] = useState(false)

  async function guardar(cambios: object, ok: string) {
    setGuardando(true)
    try {
      qc.setQueryData(['mails-config'], await pedir('/api/admin/mails/config', 'PATCH', cambios))
      toast.success(ok)
    } catch (err) {
      toast.error(textoError(err), 8000)
    } finally {
      setGuardando(false)
    }
  }

  const caja = 'bg-card border border-border rounded-lg p-4 md:p-5'
  return (
    <div className="space-y-4">
      <section className={caja}>
        <div className="flex items-center justify-between gap-4">
          <div>
            <h2 className="text-sm font-semibold">Envío de mails</h2>
            <p className="text-xs text-muted-foreground mt-0.5">Es el interruptor general. Apagado, no sale ningún mail de cadenas ni de campañas.</p>
          </div>
          <Interruptor etiqueta="Envío de mails" activo={cfg.activo} disabled={guardando || (!cfg.activo && cfg.falta.length > 0)}
            onCambio={(v) => void guardar({ activo: v }, v ? 'Envíos activados' : 'Envíos apagados')} />
        </div>
        <ul className="mt-4 space-y-2 text-sm">
          {cfg.falta.map((f) => <li key={f} className="flex gap-2"><Circle size={16} className="shrink-0 mt-0.5 text-amber-600" />{f}</li>)}
          {cfg.falta.length === 0 && <li className="flex gap-2"><CheckCircle2 size={16} className="shrink-0 mt-0.5 text-green-600" />Está todo lo necesario para enviar</li>}
          <li className="flex gap-2">
            {cfg.avisos ? <CheckCircle2 size={16} className="shrink-0 mt-0.5 text-green-600" /> : <Circle size={16} className="shrink-0 mt-0.5 text-amber-600" />}
            <span className="min-w-0 break-words">
              {cfg.avisos ? 'Los avisos de entrega y rebote están conectados' : <>Conectar los avisos de entrega y rebote: en Resend, Webhooks, con esta dirección: <code className="text-xs break-all">{cfg.urlAvisos}</code>. La clave que da va en Railway como RESEND_WEBHOOK_SECRET.</>}
            </span>
          </li>
        </ul>
      </section>

      <form className={`${caja} space-y-4`} onSubmit={(e) => { e.preventDefault(); void guardar(d, 'Configuración guardada') }}>
        <div className="grid md:grid-cols-2 gap-4">
          <Campo label="Nombre de quien envía"><input className={inputClass} value={d.remitenteNombre} onChange={(e) => setD({ ...d, remitenteNombre: e.target.value })} /></Campo>
          <Campo label="Sale desde" ayuda="Tiene que ser del dominio verificado en Resend."><input type="email" className={inputClass} placeholder="nombre@alipro.com.ar" value={d.remitenteEmail} onChange={(e) => setD({ ...d, remitenteEmail: e.target.value })} /></Campo>
          <Campo label="Las respuestas llegan a" ayuda="Vacío: llegan a la misma dirección de arriba."><input type="email" className={inputClass} value={d.responderA} onChange={(e) => setD({ ...d, responderA: e.target.value })} /></Campo>
          <Campo label="Máximo de mails por día" ayuda="El plan gratis de Resend permite 100 por día. Lo que no entra sale al día siguiente."><input type="number" min={1} max={5000} className={inputClass} value={d.topeDiario} onChange={(e) => setD({ ...d, topeDiario: Number(e.target.value) })} /></Campo>
          <Campo label="Salen desde las">
            <select className={inputClass} value={d.horaDesde} onChange={(e) => setD({ ...d, horaDesde: Number(e.target.value) })}>{HORAS.slice(0, 24).map((h) => <option key={h} value={h}>{h}:00</option>)}</select>
          </Campo>
          <Campo label="Hasta las">
            <select className={inputClass} value={d.horaHasta} onChange={(e) => setD({ ...d, horaHasta: Number(e.target.value) })}>{HORAS.slice(1).map((h) => <option key={h} value={h}>{h}:00</option>)}</select>
          </Campo>
        </div>
        <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={d.finDeSemana} onChange={(e) => setD({ ...d, finDeSemana: e.target.checked })} /> Mandar también sábados y domingos</label>
        <button type="submit" disabled={guardando} className={botonPrimario}>Guardar</button>
      </form>

      <p className="text-xs text-muted-foreground">
        &quot;Abierto&quot; es una buena guía, no un dato exacto. Algunos correos, como el de Apple, abren los mails solos, y otros bloquean las imágenes y no avisan. El clic en un enlace es más confiable.
      </p>
    </div>
  )
}
