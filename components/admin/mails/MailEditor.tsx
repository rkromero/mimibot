'use client'

import { useEffect, useRef, useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { FileCode2, ImagePlus, Monitor, Send, Smartphone, Trash2 } from 'lucide-react'
import { useToast } from '@/components/shared/ToastProvider'
import { cn } from '@/lib/utils'
import type { MailInput } from '@/lib/mails/contenido'
import { avisosHtml } from '@/lib/mails/render'
import { Campo, Cargando, Confirmar, Modal, VistaMail, botonPrimario, botonSecundario, inputClass, pedir, textoError } from './comun'

const MAIL_VACIO: MailInput = { nombre: '', asunto: '', previo: '', html: '' }

type Props = { id: string | null; copiarDe?: string; onClose: () => void; onGuardado: () => void }

/** Trae el mail (o el que se copia) y abre el editor. */
export default function MailEditor(props: Props) {
  const origen = props.id ?? props.copiarDe
  const { data, error } = useQuery<MailInput>({
    queryKey: ['mails-plantilla', origen],
    queryFn: async () => {
      const m = await pedir<MailInput>(`/api/admin/mails/plantillas/${origen}`)
      return { nombre: props.id ? m.nombre : `${m.nombre} (copia)`, asunto: m.asunto, previo: m.previo, html: m.html }
    },
    enabled: !!origen,
    gcTime: 0,
    refetchOnWindowFocus: false,
  })
  const inicial = origen ? data : MAIL_VACIO
  if (!inicial) return <Modal titulo="Mail" onClose={props.onClose}>{error ? <p className="text-sm text-destructive">{error.message}</p> : <Cargando />}</Modal>
  return <Editor {...props} inicial={inicial} />
}

/** Los archivos viejos pueden no venir en UTF-8: sin esto las tildes salen rotas. */
async function leerArchivo(file: File): Promise<string> {
  const datos = await file.arrayBuffer()
  const texto = new TextDecoder().decode(datos)
  return texto.includes('\uFFFD') ? new TextDecoder('windows-1252').decode(datos) : texto
}

function Editor({ id, inicial, onClose, onGuardado }: Props & { inicial: MailInput }) {
  const toast = useToast()
  const [m, setM] = useState(inicial)
  const [vistaHtml, setVistaHtml] = useState('')
  const [error, setError] = useState('')
  const [vista, setVista] = useState<'editar' | 'ver'>('editar')
  const [celular, setCelular] = useState(false)
  const [ocupado, setOcupado] = useState(false)
  const [borrar, setBorrar] = useState(false)
  const [salir, setSalir] = useState(false)
  const [prueba, setPrueba] = useState<string | null>(null)
  const codigo = useRef<HTMLTextAreaElement>(null)
  const archivo = useRef<HTMLInputElement>(null)
  const imagen = useRef<HTMLInputElement>(null)
  const poner = (x: Partial<MailInput>) => setM((antes) => ({ ...antes, ...x }))
  const cerrar = () => (JSON.stringify(m) === JSON.stringify(inicial) ? onClose() : setSalir(true))
  const avisos = avisosHtml(m.html)

  // La vista se arma con lo mismo que arma el mail real, medio segundo después de escribir
  useEffect(() => {
    let vigente = true
    if (!m.html.trim()) {
      setVistaHtml('')
      setError('')
      return
    }
    const t = setTimeout(async () => {
      try {
        const r = await pedir<{ html: string }>('/api/admin/mails/plantillas/vista-previa', 'POST', { nombre: 'x', asunto: 'x', previo: '', html: m.html })
        if (vigente) { setVistaHtml(r.html); setError('') }
      } catch (err) {
        if (vigente) setError(textoError(err))
      }
    }, 500)
    return () => { vigente = false; clearTimeout(t) }
  }, [m.html])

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

  /** Escribe donde está el cursor, sin perder el Ctrl+Z del navegador. */
  function escribir(texto: string, todo = false) {
    const t = codigo.current
    if (!t) return
    t.focus()
    if (todo) t.select()
    if (!document.execCommand('insertText', false, texto)) {
      t.setRangeText(texto, t.selectionStart, t.selectionEnd, 'end')
      poner({ html: t.value })
    }
  }

  async function subirImagen(file: File) {
    const form = new FormData()
    form.append('file', file)
    const { src } = await pedir<{ src: string }>('/api/admin/mails/imagen', 'POST', form)
    escribir(`<img src="${src}" width="560" alt="" style="display:block;width:100%;max-width:560px;height:auto;border:0;">`)
  }

  return (
    <>
      <Modal titulo={id ? inicial.nombre : 'Nuevo mail'} onClose={cerrar} ancho="md:max-w-6xl xl:max-w-[1400px]" pie={
        <>
          {id && <button type="button" className={cn(botonSecundario, 'mr-auto text-destructive')} onClick={() => setBorrar(true)}><Trash2 size={14} /> Borrar</button>}
          {prueba === null ? (
            <button type="button" className={botonSecundario} onClick={() => setPrueba('')}><Send size={14} /> Mandar una prueba</button>
          ) : (
            <form className="flex gap-2 flex-wrap justify-end" onSubmit={(e) => { e.preventDefault(); void hacer(() => pedir('/api/admin/mails/plantillas/prueba', 'POST', { para: prueba, mail: { ...m, nombre: m.nombre || 'Prueba' } }), 'Prueba enviada', () => setPrueba(null)) }}>
              <input type="email" required autoFocus placeholder="A qué mail" className={cn(inputClass, '!w-52')} value={prueba} onChange={(e) => setPrueba(e.target.value)} />
              <button type="submit" disabled={ocupado} className={botonPrimario}>Mandar prueba</button>
              <button type="button" className={botonSecundario} onClick={() => setPrueba(null)}>Cancelar</button>
            </form>
          )}
          {/* Con la prueba abierta no se muestra: al lado de la dirección se confundía con mandar */}
          {prueba === null && <button type="button" className={botonPrimario} disabled={ocupado} onClick={() => void hacer(() => pedir(`/api/admin/mails/plantillas${id ? `/${id}` : ''}`, id ? 'PUT' : 'POST', m), 'Mail guardado', onGuardado)}>Guardar</button>}
        </>
      }>
        <div className="flex gap-1 mb-3 lg:hidden">
          {(['editar', 'ver'] as const).map((v) => <button key={v} type="button" onClick={() => setVista(v)} className={cn('px-3 py-1.5 rounded-md text-sm', vista === v ? 'bg-accent font-medium' : 'text-muted-foreground')}>{v === 'editar' ? 'Código' : 'Cómo queda'}</button>)}
        </div>
        <div className="grid lg:grid-cols-2 xl:grid-cols-[minmax(0,1fr)_680px] gap-5">
          <div className={cn('space-y-3 min-w-0 lg:block', vista === 'ver' && 'hidden')}>
            <Campo label="Nombre, solo para ustedes"><input className={inputClass} value={m.nombre} onChange={(e) => poner({ nombre: e.target.value })} /></Campo>
            <Campo label={`Asunto (${m.asunto.length} letras, mejor hasta 50)`}><input className={inputClass} value={m.asunto} onChange={(e) => poner({ asunto: e.target.value })} /></Campo>
            <Campo label="Texto que se ve al lado del asunto" ayuda="Vacío: el correo muestra el comienzo del mail."><input className={inputClass} value={m.previo} onChange={(e) => poner({ previo: e.target.value })} /></Campo>
            <div className="flex items-center gap-2 flex-wrap">
              <span className="text-xs font-medium text-muted-foreground mr-auto">Código HTML</span>
              <input ref={archivo} type="file" accept=".html,.htm,text/html" className="hidden" onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ''; if (f) void leerArchivo(f).then((t) => escribir(t, true)) }} />
              <button type="button" className={`${botonSecundario} !py-1 text-xs`} onClick={() => archivo.current?.click()}><FileCode2 size={14} /> Abrir archivo .html</button>
              <input ref={imagen} type="file" accept="image/jpeg,image/png,image/webp" className="hidden" onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ''; if (f) void hacer(() => subirImagen(f), 'Imagen agregada donde estaba el cursor') }} />
              <button type="button" className={`${botonSecundario} !py-1 text-xs`} disabled={ocupado} onClick={() => imagen.current?.click()}><ImagePlus size={14} /> Subir imagen</button>
            </div>
            {avisos.length > 0 && <ul className="text-xs text-amber-700 dark:text-amber-400 space-y-1">{avisos.map((a) => <li key={a}>{a}</li>)}</ul>}
            <textarea
              ref={codigo} aria-label="Código HTML" placeholder="Pegá acá el código HTML del mail" spellCheck={false} autoCapitalize="off" autoCorrect="off"
              className={cn(inputClass, 'h-[46vh] font-mono !text-xs leading-relaxed resize-y')}
              value={m.html} onChange={(e) => poner({ html: e.target.value })}
            />
            <p className="text-xs text-muted-foreground">Se completan solos con los datos de cada lead: [nombre], [empresa] y [link_baja], que va como dirección del enlace de baja. Los clics se cuentan solos.</p>
          </div>
          <div className={cn('lg:block lg:sticky lg:top-0 self-start w-full min-w-0', vista === 'editar' && 'hidden')}>
            <div className="hidden lg:flex justify-end gap-1 mb-2">
              {[false, true].map((c) => <button key={String(c)} type="button" aria-pressed={celular === c} onClick={() => setCelular(c)} className={cn('inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md text-xs', celular === c ? 'bg-accent font-medium' : 'text-muted-foreground')}>{c ? <Smartphone size={14} /> : <Monitor size={14} />} {c ? 'Celular' : 'Computadora'}</button>)}
            </div>
            {error && <p className="text-xs text-destructive mb-2">{error}</p>}
            {m.html.trim()
              ? <VistaMail html={vistaHtml} className={cn('h-[70vh]', celular && 'lg:w-[390px] lg:mx-auto lg:block')} />
              : <div className="h-[70vh] border border-dashed border-border rounded-md flex items-center justify-center text-sm text-muted-foreground">Acá se ve cómo queda</div>}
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
