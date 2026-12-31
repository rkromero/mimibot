'use client'

import { useEffect, useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { Send, Trash2 } from 'lucide-react'
import { useToast } from '@/components/shared/ToastProvider'
import { cn } from '@/lib/utils'
import { MAIL_VACIO, type ContenidoMail, type MailInput } from '@/lib/mails/contenido'
import BloquesEditor, { SubirImagen } from './BloquesEditor'
import { Campo, Cargando, Confirmar, Modal, VistaMail, botonPrimario, botonSecundario, inputClass, pedir, textoError } from './comun'

const FONDOS = { rojo: 'Rojo', carbon: 'Carbón', claro: 'Gris claro', blanco: 'Blanco' }

type Props = { id: string | null; copiarDe?: string; onClose: () => void; onGuardado: () => void }

/** Trae el mail (o el que se copia) y abre el editor. */
export default function MailEditor(props: Props) {
  const origen = props.id ?? props.copiarDe
  const { data, error } = useQuery<MailInput>({
    queryKey: ['mails-plantilla', origen],
    queryFn: async () => {
      const m = await pedir<MailInput>(`/api/admin/mails/plantillas/${origen}`)
      return { nombre: props.id ? m.nombre : `${m.nombre} (copia)`, asunto: m.asunto, previo: m.previo, contenido: m.contenido }
    },
    enabled: !!origen,
    gcTime: 0,
    refetchOnWindowFocus: false,
  })
  const inicial = origen ? data : MAIL_VACIO
  if (!inicial) return <Modal titulo="Mail" onClose={props.onClose}>{error ? <p className="text-sm text-destructive">{error.message}</p> : <Cargando />}</Modal>
  return <Editor {...props} inicial={inicial} />
}

function Editor({ id, inicial, onClose, onGuardado }: Props & { inicial: MailInput }) {
  const toast = useToast()
  const [m, setM] = useState(inicial)
  const [html, setHtml] = useState('')
  const [aviso, setAviso] = useState('')
  const [vista, setVista] = useState<'editar' | 'ver'>('editar')
  const [ocupado, setOcupado] = useState(false)
  const [borrar, setBorrar] = useState(false)
  const [salir, setSalir] = useState(false)
  const [prueba, setPrueba] = useState<string | null>(null)
  const c = m.contenido
  const poner = (x: Partial<ContenidoMail>) => setM({ ...m, contenido: { ...c, ...x } })
  const cerrar = () => (m === inicial ? onClose() : setSalir(true))

  // La vista se arma con lo mismo que arma el mail real, medio segundo después de escribir
  useEffect(() => {
    let vigente = true
    const t = setTimeout(async () => {
      try {
        const completo = { ...m, nombre: m.nombre || 'x', asunto: m.asunto || 'x', contenido: { ...m.contenido, titulo: m.contenido.titulo || 'Título' } }
        const r = await pedir<{ html: string }>('/api/admin/mails/plantillas/vista-previa', 'POST', completo)
        if (vigente) { setHtml(r.html); setAviso('') }
      } catch (err) {
        if (vigente) setAviso(textoError(err))
      }
    }, 500)
    return () => { vigente = false; clearTimeout(t) }
  }, [m])

  async function hacer(fn: () => Promise<unknown>, ok: string, luego?: () => void) {
    setOcupado(true)
    try {
      await fn()
      toast.success(ok)
      luego?.()
    } catch (err) {
      toast.error(textoError(err), 8000)
    } finally {
      setOcupado(false)
    }
  }

  return (
    <>
      <Modal titulo={id ? inicial.nombre : 'Nuevo mail'} onClose={cerrar} ancho="md:max-w-6xl" pie={
        <>
          {id && <button type="button" className={cn(botonSecundario, 'mr-auto text-destructive')} onClick={() => setBorrar(true)}><Trash2 size={14} /> Borrar</button>}
          {prueba === null ? (
            <button type="button" className={botonSecundario} onClick={() => setPrueba('')}><Send size={14} /> Mandar una prueba</button>
          ) : (
            <form className="flex gap-2" onSubmit={(e) => { e.preventDefault(); void hacer(() => pedir('/api/admin/mails/plantillas/prueba', 'POST', { para: prueba, mail: m }), 'Prueba enviada', () => setPrueba(null)) }}>
              <input type="email" required autoFocus placeholder="A qué mail" className={cn(inputClass, '!w-52')} value={prueba} onChange={(e) => setPrueba(e.target.value)} />
              <button type="submit" disabled={ocupado} className={botonSecundario}>Mandar</button>
            </form>
          )}
          <button type="button" className={botonPrimario} disabled={ocupado} onClick={() => void hacer(() => pedir(`/api/admin/mails/plantillas${id ? `/${id}` : ''}`, id ? 'PUT' : 'POST', m), 'Mail guardado', onGuardado)}>Guardar</button>
        </>
      }>
        <div className="flex gap-1 mb-3 lg:hidden">
          {(['editar', 'ver'] as const).map((v) => <button key={v} type="button" onClick={() => setVista(v)} className={cn('px-3 py-1.5 rounded-md text-sm', vista === v ? 'bg-accent font-medium' : 'text-muted-foreground')}>{v === 'editar' ? 'Editar' : 'Cómo queda'}</button>)}
        </div>
        <div className="grid lg:grid-cols-2 gap-5">
          <div className={cn('space-y-4 lg:block', vista === 'ver' && 'hidden')}>
            <Campo label="Nombre, solo para ustedes"><input className={inputClass} value={m.nombre} onChange={(e) => setM({ ...m, nombre: e.target.value })} /></Campo>
            <Campo label={`Asunto (${m.asunto.length} letras, mejor hasta 50)`}><input className={inputClass} value={m.asunto} onChange={(e) => setM({ ...m, asunto: e.target.value })} /></Campo>
            <Campo label="Texto que se ve al lado del asunto"><input className={inputClass} value={m.previo} onChange={(e) => setM({ ...m, previo: e.target.value })} /></Campo>
            <p className="text-xs text-muted-foreground">Podés escribir [nombre] o [empresa] en cualquier texto y se completa con los datos de cada lead.</p>
            <Campo label="Título grande"><textarea rows={2} className={inputClass} value={c.titulo} onChange={(e) => poner({ titulo: e.target.value })} /></Campo>
            <div className="grid grid-cols-3 gap-3">
              <Campo label="Fondo del título"><select className={inputClass} value={c.fondo} onChange={(e) => poner({ fondo: e.target.value as ContenidoMail['fondo'] })}>{Object.entries(FONDOS).map(([v, l]) => <option key={v} value={v}>{l}</option>)}</select></Campo>
              <Campo label="Arriba, línea 1"><input className={inputClass} value={c.etiqueta} onChange={(e) => poner({ etiqueta: e.target.value })} /></Campo>
              <Campo label="Arriba, línea 2"><input className={inputClass} value={c.detalle} onChange={(e) => poner({ detalle: e.target.value })} /></Campo>
            </div>
            <SubirImagen label="Imagen de portada" valor={c.portada} onCambio={(portada) => poner({ portada })} quitable />
            <BloquesEditor bloques={c.bloques} onCambio={(bloques) => poner({ bloques })} />
            <fieldset className="border border-border rounded-lg p-3 space-y-3">
              <legend className="px-1 text-xs font-medium text-muted-foreground">Cierre con botón de WhatsApp</legend>
              <Campo label="Texto"><textarea rows={2} className={inputClass} value={c.proximo} onChange={(e) => poner({ proximo: e.target.value })} /></Campo>
              <Campo label="Botón" ayuda="Vacío: el mail sale sin este cierre."><input className={inputClass} value={c.boton} onChange={(e) => poner({ boton: e.target.value })} /></Campo>
              <Campo label="Mensaje que queda escrito en WhatsApp"><input className={inputClass} value={c.whatsapp} onChange={(e) => poner({ whatsapp: e.target.value })} /></Campo>
              <Campo label="Por qué lo recibe, al pie"><input className={inputClass} value={c.motivo} onChange={(e) => poner({ motivo: e.target.value })} /></Campo>
            </fieldset>
          </div>
          <div className={cn('lg:block lg:sticky lg:top-0 self-start w-full', vista === 'editar' && 'hidden')}>
            {aviso && <p className="text-xs text-destructive mb-2">{aviso}</p>}
            <VistaMail html={html} className="h-[72vh]" />
          </div>
        </div>
      </Modal>
      {borrar && id && (
        <Confirmar titulo="Borrar mail" boton="Borrar mail" ocupado={ocupado} texto={`Se borra "${inicial.nombre}". Lo que ya se mandó sigue en el registro.`}
          onNo={() => setBorrar(false)} onSi={() => void hacer(() => pedir(`/api/admin/mails/plantillas/${id}`, 'DELETE'), 'Mail borrado', onGuardado)} />
      )}
      {salir && <Confirmar titulo="Salir sin guardar" boton="Salir sin guardar" texto="Los cambios que hiciste en este mail se pierden." onNo={() => setSalir(false)} onSi={onClose} />}
    </>
  )
}
