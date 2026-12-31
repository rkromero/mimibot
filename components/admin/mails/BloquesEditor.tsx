'use client'

import { useRef, useState } from 'react'
import { ArrowDown, ArrowUp, ImagePlus, Plus, Trash2 } from 'lucide-react'
import { useToast } from '@/components/shared/ToastProvider'
import { ICONOS, type Bloque } from '@/lib/mails/contenido'
import { Campo, botonSecundario, inputClass, pedir, textoError } from './comun'

const NOMBRES: Record<Bloque['tipo'], string> = {
  parrafo: 'Párrafo', puntos: 'Puntos con ícono', imagen: 'Imagen', tabla: 'Tabla', lista: 'Lista para tildar',
  resumen: 'Recuadro "En resumen"', cita: 'Texto para copiar', nota: 'Nota chica',
}
const NOMBRE_ICONO: Partial<Record<(typeof ICONOS)[number], string>> = {
  cal: 'calendario', cafe: 'café', camara: 'cámara', camion: 'camión', doc: 'documento', fabrica: 'fábrica', insta: 'Instagram',
  lapiz: 'lápiz', tag: 'etiqueta', tel: 'teléfono', x: 'cruz', check: 'tilde',
}

const nuevo = (tipo: Bloque['tipo']): Bloque => {
  switch (tipo) {
    case 'puntos': return { tipo, items: [{ icono: 'check', titulo: '', texto: '' }] }
    case 'tabla': return { tipo, titulo: '', filas: [['', ''], ['', '']] }
    case 'lista': return { tipo, titulo: '', items: [''] }
    case 'imagen': return { tipo, src: '', alt: '' }
    default: return { tipo, texto: '' }
  }
}

const icono = 'p-1.5 rounded-md text-muted-foreground hover:bg-accent disabled:opacity-30'
const cambiar = <T,>(xs: T[], i: number, x: T) => xs.map((y, j) => (j === i ? x : y))
const sacar = <T,>(xs: T[], i: number) => xs.filter((_, j) => j !== i)

/** El cuerpo del mail, bloque por bloque. */
export default function BloquesEditor({ bloques, onCambio }: { bloques: Bloque[]; onCambio: (b: Bloque[]) => void }) {
  function mover(i: number, d: -1 | 1) {
    const b = [...bloques]
    ;[b[i], b[i + d]] = [b[i + d]!, b[i]!]
    onCambio(b)
  }
  return (
    <div className="space-y-2">
      <p className="text-xs font-medium text-muted-foreground">Contenido</p>
      {bloques.map((b, i) => (
        <div key={i} className="border border-border rounded-lg p-3">
          <div className="flex items-center gap-0.5 mb-2">
            <span className="text-xs font-medium flex-1">{NOMBRES[b.tipo]}</span>
            <button type="button" aria-label="Subir" disabled={i === 0} className={icono} onClick={() => mover(i, -1)}><ArrowUp size={14} /></button>
            <button type="button" aria-label="Bajar" disabled={i === bloques.length - 1} className={icono} onClick={() => mover(i, 1)}><ArrowDown size={14} /></button>
            <button type="button" aria-label="Borrar bloque" className={icono} onClick={() => onCambio(sacar(bloques, i))}><Trash2 size={14} /></button>
          </div>
          <CamposBloque b={b} onCambio={(x) => onCambio(cambiar(bloques, i, x))} />
        </div>
      ))}
      <select aria-label="Sumar un bloque" value="" className={inputClass} onChange={(e) => { if (e.target.value) onCambio([...bloques, nuevo(e.target.value as Bloque['tipo'])]) }}>
        <option value="">Sumar un bloque…</option>
        {Object.entries(NOMBRES).map(([v, l]) => <option key={v} value={v}>{l}</option>)}
      </select>
    </div>
  )
}

function CamposBloque({ b, onCambio }: { b: Bloque; onCambio: (b: Bloque) => void }) {
  const sumar = (texto: string, fn: () => void) => <button type="button" className={`${botonSecundario} !py-1 text-xs`} onClick={fn}><Plus size={12} /> {texto}</button>
  switch (b.tipo) {
    case 'imagen':
      return <SubirImagen label="Imagen" valor={b.src ? { src: b.src, alt: b.alt } : null} onCambio={(v) => onCambio({ tipo: 'imagen', src: v?.src ?? '', alt: v?.alt ?? '' })} />
    case 'puntos':
      return (
        <div className="space-y-3">
          {b.items.map((it, i) => (
            <div key={i} className="flex gap-2">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src={`/mails/icono_${it.icono}.png`} alt="" width={36} height={36} className="w-9 h-9 shrink-0" />
              <div className="flex-1 min-w-0 space-y-1.5">
                <div className="flex gap-2">
                  <select aria-label="Ícono" className={`${inputClass} !w-32`} value={it.icono} onChange={(e) => onCambio({ ...b, items: cambiar(b.items, i, { ...it, icono: e.target.value as typeof it.icono }) })}>
                    {ICONOS.map((x) => <option key={x} value={x}>{NOMBRE_ICONO[x] ?? x}</option>)}
                  </select>
                  <input aria-label="Título del punto" placeholder="Título" className={inputClass} value={it.titulo} onChange={(e) => onCambio({ ...b, items: cambiar(b.items, i, { ...it, titulo: e.target.value }) })} />
                  <button type="button" aria-label="Sacar punto" disabled={b.items.length === 1} className={icono} onClick={() => onCambio({ ...b, items: sacar(b.items, i) })}><Trash2 size={14} /></button>
                </div>
                <textarea aria-label="Texto del punto" rows={3} className={inputClass} value={it.texto} onChange={(e) => onCambio({ ...b, items: cambiar(b.items, i, { ...it, texto: e.target.value }) })} />
              </div>
            </div>
          ))}
          {b.items.length < 12 && sumar('Punto', () => onCambio({ ...b, items: [...b.items, { icono: 'check', titulo: '', texto: '' }] }))}
        </div>
      )
    case 'lista':
      return (
        <div className="space-y-1.5">
          <input aria-label="Título de la lista" placeholder="Título" className={inputClass} value={b.titulo} onChange={(e) => onCambio({ ...b, titulo: e.target.value })} />
          {b.items.map((it, i) => (
            <div key={i} className="flex gap-1">
              <input aria-label={`Ítem ${i + 1}`} className={inputClass} value={it} onChange={(e) => onCambio({ ...b, items: cambiar(b.items, i, e.target.value) })} />
              <button type="button" aria-label="Sacar ítem" disabled={b.items.length === 1} className={icono} onClick={() => onCambio({ ...b, items: sacar(b.items, i) })}><Trash2 size={14} /></button>
            </div>
          ))}
          {sumar('Ítem', () => onCambio({ ...b, items: [...b.items, ''] }))}
        </div>
      )
    case 'tabla': {
      const columnas = b.filas[0]!.length
      return (
        <div className="space-y-1.5">
          <input aria-label="Título de la tabla" placeholder="Título" className={inputClass} value={b.titulo} onChange={(e) => onCambio({ ...b, titulo: e.target.value })} />
          {b.filas.map((f, i) => (
            <div key={i} className="flex gap-1">
              {f.map((c, j) => <input key={j} aria-label={i === 0 ? `Encabezado ${j + 1}` : `Fila ${i}, columna ${j + 1}`} className={`${inputClass} ${i === 0 ? 'font-semibold' : ''}`} value={c} onChange={(e) => onCambio({ ...b, filas: cambiar(b.filas, i, cambiar(f, j, e.target.value)) })} />)}
              <button type="button" aria-label="Sacar fila" disabled={i === 0 || b.filas.length <= 2} className={icono} onClick={() => onCambio({ ...b, filas: sacar(b.filas, i) })}><Trash2 size={14} /></button>
            </div>
          ))}
          <div className="flex gap-2 flex-wrap">
            {sumar('Fila', () => onCambio({ ...b, filas: [...b.filas, Array<string>(columnas).fill('')] }))}
            {columnas < 4 && sumar('Columna', () => onCambio({ ...b, filas: b.filas.map((f) => [...f, '']) }))}
            {columnas > 2 && <button type="button" className={`${botonSecundario} !py-1 text-xs`} onClick={() => onCambio({ ...b, filas: b.filas.map((f) => f.slice(0, -1)) })}>Sacar columna</button>}
          </div>
        </div>
      )
    }
    default:
      return <textarea aria-label="Texto" rows={b.tipo === 'nota' ? 2 : 4} className={inputClass} value={b.texto} onChange={(e) => onCambio({ ...b, texto: e.target.value })} />
  }
}

type Imagen = { src: string; alt: string }

export function SubirImagen({ label, valor, onCambio, quitable }: { label: string; valor: Imagen | null; onCambio: (v: Imagen | null) => void; quitable?: boolean }) {
  const toast = useToast()
  const input = useRef<HTMLInputElement>(null)
  const [subiendo, setSubiendo] = useState(false)

  async function subir(file: File) {
    setSubiendo(true)
    try {
      const form = new FormData()
      form.append('file', file)
      const { src } = await pedir<{ src: string }>('/api/admin/mails/imagen', 'POST', form)
      onCambio({ src, alt: valor?.alt ?? '' })
    } catch (err) {
      toast.error(textoError(err))
    } finally {
      setSubiendo(false)
    }
  }

  return (
    <div className="space-y-2">
      <div className="flex items-center gap-3">
        {/* eslint-disable-next-line @next/next/no-img-element */}
        {valor && <img src={valor.src} alt="" className="h-14 w-24 object-cover rounded border border-border" />}
        <input ref={input} type="file" accept="image/jpeg,image/png,image/webp" className="hidden" onChange={(e) => { const f = e.target.files?.[0]; if (f) void subir(f); e.target.value = '' }} />
        <button type="button" className={botonSecundario} disabled={subiendo} onClick={() => input.current?.click()}><ImagePlus size={14} /> {subiendo ? 'Subiendo…' : valor ? `Cambiar ${label.toLowerCase()}` : `Subir ${label.toLowerCase()}`}</button>
        {quitable && valor && <button type="button" className="text-xs text-muted-foreground hover:underline" onClick={() => onCambio(null)}>Sacar</button>}
      </div>
      {valor && <Campo label="Qué muestra (se lee si la imagen no carga)"><input className={inputClass} value={valor.alt} onChange={(e) => onCambio({ ...valor, alt: e.target.value })} /></Campo>}
    </div>
  )
}
