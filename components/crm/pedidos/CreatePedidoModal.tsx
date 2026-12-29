'use client'

import { useState, useRef, useEffect, useMemo } from 'react'
import { Plus, Minus, Trash2, CheckCircle, Package, Search, X, RotateCcw } from 'lucide-react'
import { cn } from '@/lib/utils'
import { nombreCompleto, nombrePrincipal, nombreSecundario } from '@/lib/clientes/nombre'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { useRouter } from 'next/navigation'
import { useSession } from 'next-auth/react'
import { todayStrAR, addDaysStrAR, formatFechaInstanteAR } from '@/lib/dates'
import RegistrarPagoModal from '@/components/crm/cuenta-corriente/RegistrarPagoModal'
import Stepper from '@/components/shared/Stepper'
import ProductSheet from '@/components/crm/pedidos/ProductSheet'
import WhatsappLinkButton from '@/components/shared/WhatsappLinkButton'
import { tieneFlujoMetodoEntrega } from '@/lib/authz/roles'
import MetodoEntregaStep from '@/components/crm/pedidos/MetodoEntregaStep'
import DictarPedido from '@/components/crm/pedidos/voz/DictarPedido'
import PreguntasVoz from '@/components/crm/pedidos/voz/PreguntasVoz'
import type {
  BorradorEntrada, BorradorPedido, CandidatoProducto, ClienteRef, ItemBorrador,
} from '@/lib/pedidos/voz/tipos'
import {
  ENTREGA_FORM_INICIAL,
  buildEntregaPayload,
  entregaCompleta,
  type EntregaFormState,
  type ExpresoGuardado,
} from '@/lib/pedidos/metodo-entrega'
import { ENVASES, ENVASE_LABEL, esMarcaConEnvase, type Envase } from '@/lib/validations/pedidos'

function comoEnvase(v: string | null | undefined): Envase | null {
  return (ENVASES as readonly string[]).includes(v ?? '') ? (v as Envase) : null
}

type Props = {
  clienteId?: string
  onClose: () => void
  /** Se llama una vez por pedido confirmado (p. ej. para marcar ganado el lead del chat) */
  onPedidoCreado?: (pedidoId: string) => void
}

type SelectedItem = {
  productoId: string
  productoNombre: string
  cantidad: number
  precioUnitario: string
}

type ClienteOption = {
  id: string
  nombre: string
  apellido: string
  empresa?: string | null
  saldo?: number
  estadoActividad?: string | null
}

type SuccessData = {
  estado?: string
  pedidoId: string
  total: string
}

function formatMoney(value: number) {
  return `$${value.toLocaleString('es-AR', { minimumFractionDigits: 2 })}`
}

export default function CreatePedidoModal({ clienteId, onClose, onPedidoCreado }: Props) {
  const queryClient = useQueryClient()
  const router = useRouter()
  const todayStr = todayStrAR()

  const [step, setStep] = useState(clienteId ? 1 : 0)
  const [selectedClienteId, setSelectedClienteId] = useState(clienteId ?? '')
  const [items, setItems] = useState<SelectedItem[]>([])
  const [showProductSheet, setShowProductSheet] = useState(false)
  const [clienteQuery, setClienteQuery] = useState('')
  const [showSuccess, setShowSuccess] = useState(false)
  const [successData, setSuccessData] = useState<SuccessData | null>(null)
  const [showCobrar, setShowCobrar] = useState(false)
  const [isPending, setIsPending] = useState(false)
  const [error, setError] = useState<string | null>(null)

  // Confirm step fields
  const [descuento, setDescuento] = useState(0)
  const [condicionPago, setCondicionPago] = useState<'contado' | '7dias' | '14dias' | '30dias'>('contado')
  const [fechaEntrega, setFechaEntrega] = useState(addDaysStrAR(2))
  const [costoEnvio, setCostoEnvio] = useState('')
  const [observaciones, setObservaciones] = useState('')

  // Método de entrega (paso compartido con el modal de muestra del lead)
  const [entregaForm, setEntregaForm] = useState<EntregaFormState>(ENTREGA_FORM_INICIAL)

  // Envase (cristal / negro): obligatorio; se propone el del último pedido del cliente
  const [envase, setEnvase] = useState<Envase | null>(null)

  // Pedido por voz: lo que el dictado no dejó claro (se resuelve en PreguntasVoz)
  const [vozPendientes, setVozPendientes] = useState<ItemBorrador[]>([])
  const [vozClienteCandidatos, setVozClienteCandidatos] = useState<ClienteRef[]>([])
  const [vozDudas, setVozDudas] = useState<string[]>([])

  // Debounce the client search input (250 ms) for server-side search
  const [debouncedQuery, setDebouncedQuery] = useState(clienteQuery)
  useEffect(() => {
    const t = setTimeout(() => setDebouncedQuery(clienteQuery), 250)
    return () => clearTimeout(t)
  }, [clienteQuery])

  const { data: clientes = [], isLoading: clientesLoading } = useQuery<ClienteOption[]>({
    queryKey: ['clientes-search', debouncedQuery],
    queryFn: async () => {
      const params = new URLSearchParams()
      params.set('limit', '20')
      params.set('sortBy', 'nombre')
      params.set('sortDir', 'asc')
      if (debouncedQuery.trim()) params.set('search', debouncedQuery.trim())
      const res = await fetch(`/api/clientes?${params.toString()}`)
      if (!res.ok) return []
      const json = await res.json() as { data: ClienteOption[] }
      return json.data
    },
    staleTime: 30_000,
    enabled: !clienteId,
  })

  // Nombre del vendedor logueado para firmar el mensaje de WhatsApp.
  const { data: session } = useSession()
  const vendedorName = session?.user?.name ?? null
  // Paso "Entrega" (retiro / expreso): agentes, admin y gerente. 'vendedor' queda congelado.
  const conEntrega = tieneFlujoMetodoEntrega(session?.user?.role)

  // El paso "Envase" (cristal / negro) aparece solo si el pedido lleva
  // productos CDA: las demás marcas tienen su propio packaging. Misma query
  // (y caché) que ProductSheet, que trae la marca de cada producto.
  const { data: productosActivos } = useQuery<Array<{ id: string; marcaNombre: string | null }>>({
    queryKey: ['productos-activos'],
    queryFn: async () => {
      const res = await fetch('/api/productos?activo=true&limit=200')
      if (!res.ok) return []
      const json = await res.json() as { data: Array<{ id: string; marcaNombre: string | null }> }
      return json.data
    },
    staleTime: 60_000,
  })
  const idsConEnvase = useMemo(
    () => new Set((productosActivos ?? []).filter(p => esMarcaConEnvase(p.marcaNombre)).map(p => p.id)),
    [productosActivos],
  )
  // Mientras no se sabe la marca de los productos, se pregunta por las dudas
  // (el server igual valida).
  const requiereEnvase = !productosActivos || items.some(i => idsConEnvase.has(i.productoId))

  // Paso que sigue a la entrega (o a productos si no hay paso de entrega)
  const pasoTrasEntrega = conEntrega ? 3 : 2
  const envaseStep = requiereEnvase ? pasoTrasEntrega : -1
  const confirmStep = pasoTrasEntrega + (requiereEnvase ? 1 : 0)
  const stepLabels = [
    'Cliente', 'Productos',
    ...(conEntrega ? ['Entrega'] : []),
    ...(requiereEnvase ? ['Envase'] : []),
    'Confirmar',
  ]

  // Get selected cliente details + productos habituales (top compras del cliente)
  type ProductoHabitual = { id: string; nombre: string; precio: string; sku: string | null; totalCantidad: number }
  const { data: clienteData } = useQuery({
    queryKey: ['cliente', selectedClienteId],
    queryFn: async () => {
      const res = await fetch(`/api/clientes/${selectedClienteId}`)
      if (!res.ok) return null
      const json = await res.json() as {
        data: {
          nombre: string
          apellido: string
          empresa?: string | null
          telefono?: string | null
          saldo?: number
          productosHabituales?: ProductoHabitual[]
          /** Expreso default guardado en la ficha del cliente */
          expresoNombre?: string | null
          expresoDireccion?: string | null
          /** Envase del último pedido del cliente */
          envase?: string | null
        }
      }
      return json.data
    },
    enabled: !!selectedClienteId,
    staleTime: 60_000,
  })

  // Al elegir (o cambiar) el cliente, se propone el envase de su último pedido
  const envaseCliente = comoEnvase(clienteData?.envase)
  useEffect(() => {
    setEnvase(envaseCliente)
  }, [selectedClienteId, envaseCliente])

  // Expreso guardado en la ficha del cliente (para "¿despachar por el mismo?")
  const expresoGuardado: ExpresoGuardado = clienteData?.expresoNombre
    ? { nombre: clienteData.expresoNombre, direccion: clienteData.expresoDireccion ?? null }
    : null

  // Habituales that are not already in the cart — so the chip count stays useful
  const habitualesDisponibles: ProductoHabitual[] = (clienteData?.productosHabituales ?? [])
    .filter(p => !items.some(i => i.productoId === p.id))

  // Último pedido no cancelado del cliente — para "Repetir último pedido".
  // Los ítems se cargan con el precio de lista ACTUAL del producto (igual que
  // los habituales); los productos dados de baja se omiten.
  const { data: ultimoPedido } = useQuery({
    queryKey: ['ultimo-pedido', selectedClienteId],
    queryFn: async () => {
      const res = await fetch(`/api/pedidos?clienteId=${selectedClienteId}&limit=5`)
      if (!res.ok) return null
      const json = await res.json() as { data: Array<{ id: string; estado: string }> }
      const ultimo = json.data.find(p => p.estado !== 'cancelado')
      if (!ultimo) return null

      const detRes = await fetch(`/api/pedidos/${ultimo.id}`)
      if (!detRes.ok) return null
      const det = await detRes.json() as {
        data: {
          id: string
          fecha: string
          items: Array<{
            productoId: string
            cantidad: number
            producto: { nombre: string; precio: string; deletedAt: string | null } | null
          }>
        }
      }
      const itemsUltimo: SelectedItem[] = det.data.items
        .filter(i => i.producto && !i.producto.deletedAt)
        .map(i => ({
          productoId: i.productoId,
          productoNombre: i.producto!.nombre,
          cantidad: i.cantidad,
          precioUnitario: i.producto!.precio,
        }))
      return itemsUltimo.length > 0 ? { fecha: det.data.fecha, items: itemsUltimo } : null
    },
    enabled: !!selectedClienteId,
    staleTime: 60_000,
  })

  // Solo los ítems del último pedido que todavía no están en el carrito
  const itemsUltimoFaltantes = (ultimoPedido?.items ?? [])
    .filter(i => !items.some(x => x.productoId === i.productoId))

  function repetirUltimoPedido() {
    if (itemsUltimoFaltantes.length === 0) return
    setItems(prev => [
      ...prev,
      ...itemsUltimoFaltantes.filter(i => !prev.some(x => x.productoId === i.productoId)),
    ])
  }

  // Computed values
  const subtotal = items.reduce((sum, i) => sum + i.cantidad * (parseFloat(i.precioUnitario) || 0), 0)
  const descuentoMonto = subtotal * (descuento / 100)
  const envioMonto = Math.max(0, parseFloat(costoEnvio) || 0)
  const total = subtotal - descuentoMonto + envioMonto
  const clienteNombre = clienteData ? nombreCompleto(clienteData) : ''

  function changeQty(idx: number, delta: number) {
    setItems(prev =>
      prev.map((item, i) => {
        if (i !== idx) return item
        return { ...item, cantidad: Math.max(1, item.cantidad + delta) }
      }),
    )
  }

  // Edición directa de cantidad: permite vaciar el campo mientras se tipea
  // (cantidad 0 se muestra vacío y se normaliza a 1 al salir del campo).
  function changeQtyDirect(idx: number, raw: string) {
    const parsed = parseInt(raw, 10)
    const next = Number.isFinite(parsed) && parsed > 0 ? parsed : 0
    setItems(prev => prev.map((item, i) => (i === idx ? { ...item, cantidad: next } : item)))
  }

  function changePrice(idx: number, value: string) {
    setItems(prev => prev.map((item, i) => (i === idx ? { ...item, precioUnitario: value } : item)))
  }

  function removeItem(idx: number) {
    setItems(prev => prev.filter((_, i) => i !== idx))
  }

  // ── Pedido por voz ─────────────────────────────────────────────────────
  // admin y agentes (rtv es su clon); el resto no ve el botón
  const puedeDictar = ['admin', 'agent', 'rtv'].includes(session?.user?.role ?? '')

  // Lo que hay armado en el formulario, para que el dictado lo corrija
  const borradorActual: BorradorEntrada = {
    cliente: selectedClienteId ? { id: selectedClienteId, nombre: clienteNombre } : null,
    items: [
      ...items.map(i => ({
        productoId: i.productoId,
        nombre: i.productoNombre,
        cantidad: i.cantidad,
        precioUnitario: Number.isFinite(parseFloat(i.precioUnitario)) ? parseFloat(i.precioUnitario) : null,
        textoOriginal: '',
      })),
      ...vozPendientes.map(p => ({
        productoId: null,
        nombre: null,
        cantidad: p.cantidad,
        precioUnitario: p.precioDictado ? p.precioUnitario : null,
        textoOriginal: p.textoOriginal,
      })),
    ],
    descuento,
    costoEnvio: envioMonto,
    observaciones: observaciones.trim() || null,
  }

  function itemDesdeVoz(productoId: string, nombre: string, cantidad: number, precio: number | null): SelectedItem {
    return {
      productoId,
      productoNombre: nombre,
      cantidad: Math.max(1, cantidad),
      precioUnitario: precio != null ? String(precio) : '',
    }
  }

  // Suma cantidades si el mismo producto quedó dos veces
  function unirItems(lista: SelectedItem[]): SelectedItem[] {
    const porId = new Map<string, SelectedItem>()
    for (const it of lista) {
      const previo = porId.get(it.productoId)
      porId.set(it.productoId, previo ? { ...previo, cantidad: previo.cantidad + it.cantidad } : it)
    }
    return [...porId.values()]
  }

  function aplicarBorradorVoz(b: BorradorPedido) {
    // El dictado (o la corrección) trae el pedido completo: reemplaza lo armado
    const resueltos = b.items.filter(i => i.productoId && i.nombre)
    setItems(unirItems(resueltos.map(i => itemDesdeVoz(i.productoId!, i.nombre!, i.cantidad, i.precioUnitario))))
    setVozPendientes(b.items.filter(i => !i.productoId))
    setDescuento(b.descuento)
    setCostoEnvio(b.costoEnvio > 0 ? String(b.costoEnvio) : '')
    setObservaciones(b.observaciones ?? '')

    const dudas = [...b.dudas]
    const sinCantidad = resueltos.filter(i => i.cantidad < 1)
    if (sinCantidad.length > 0) dudas.push(`Revisá la cantidad de: ${sinCantidad.map(i => i.nombre).join(', ')}`)

    // Abierto desde la ficha de un cliente: el cliente no cambia
    if (clienteId) {
      if (b.cliente && b.cliente.id !== clienteId) dudas.push(`Dictaste otro cliente (${b.cliente.nombre}); el pedido queda para el de esta ficha`)
      setVozClienteCandidatos([])
    } else if (b.cliente) {
      if (b.cliente.id !== selectedClienteId) setEntregaForm(ENTREGA_FORM_INICIAL)
      setSelectedClienteId(b.cliente.id)
      setVozClienteCandidatos([])
    } else {
      setVozClienteCandidatos(b.clienteCandidatos)
      if (!selectedClienteId && b.clienteCandidatos.length === 0 && !b.clienteTexto) dudas.push('No dijiste el cliente: elegilo de la lista')
    }
    setVozDudas(dudas)

    const hayCliente = !!clienteId || !!b.cliente || !!selectedClienteId
    setStep(hayCliente ? 1 : 0)
  }

  function elegirClienteVoz(c: ClienteRef) {
    if (c.id !== selectedClienteId) setEntregaForm(ENTREGA_FORM_INICIAL)
    setSelectedClienteId(c.id)
    setVozClienteCandidatos([])
    setStep(1)
  }

  function elegirProductoVoz(idx: number, p: CandidatoProducto) {
    const pendiente = vozPendientes[idx]
    if (!pendiente) return
    const precio = pendiente.precioDictado ? pendiente.precioUnitario : p.precio
    setItems(prev => unirItems([...prev, itemDesdeVoz(p.id, p.nombre, pendiente.cantidad, precio)]))
    setVozPendientes(prev => prev.filter((_, i) => i !== idx))
  }

  function descartarPendienteVoz(idx: number) {
    setVozPendientes(prev => prev.filter((_, i) => i !== idx))
  }

  async function handleSubmit() {
    if (!selectedClienteId || items.length === 0) return
    if (vozPendientes.length > 0) {
      setError('Quedan productos dictados sin resolver: elegí cuál es o descartalos (arriba, en amarillo)')
      return
    }
    if (requiereEnvase && !envase) {
      setError('Elegí el envase del pedido: cristal o negro')
      setStep(envaseStep)
      return
    }
    setIsPending(true)
    setError(null)
    try {
      // Payload de entrega. Solo manda nombre/dirección si se cargó un expreso
      // nuevo; con el guardado, el server usa la ficha del cliente.
      const deliveryPayload = conEntrega ? (buildEntregaPayload(entregaForm, expresoGuardado) ?? {}) : {}

      const res = await fetch('/api/pedidos', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          clienteId: selectedClienteId,
          fecha: todayStr,
          observaciones: observaciones.trim() || undefined,
          descuento,
          condicionPago,
          fechaEntrega,
          costoEnvio: envioMonto,
          envase: requiereEnvase ? envase : null,
          items: items.map(i => {
            const precio = parseFloat(i.precioUnitario)
            return {
              productoId: i.productoId,
              cantidad: i.cantidad,
              // Si el precio quedó vacío/ inválido, se omite y el backend usa el del producto
              ...(Number.isFinite(precio) && precio >= 0 ? { precioUnitario: precio } : {}),
            }
          }),
          ...deliveryPayload,
        }),
      })
      if (!res.ok) {
        const data = await res.json() as { error: string }
        setError(data.error ?? 'Error al crear pedido')
        return
      }
      const json = await res.json() as { data: { id: string; total: string; estado?: string } }
      void queryClient.invalidateQueries({ queryKey: ['pedidos'] })
      void queryClient.invalidateQueries({ queryKey: ['clientes', selectedClienteId] })
      setSuccessData({ pedidoId: json.data.id, total: json.data.total ?? String(total), estado: json.data.estado })
      setShowSuccess(true)
      onPedidoCreado?.(json.data.id)
    } catch {
      setError('Error de conexión. Intenta de nuevo.')
    } finally {
      setIsPending(false)
    }
  }

  // ----------------------------------------------------------------
  // SUCCESS SCREEN
  // ----------------------------------------------------------------
  if (showSuccess && successData) {
    return (
      <>
        <div className="fixed inset-0 z-50 flex flex-col bg-card md:bg-black/50 md:items-center md:justify-center">
          <div className="flex flex-col h-full w-full bg-card md:h-auto md:max-h-[90vh] md:rounded-lg md:border md:border-border md:shadow-xl md:max-w-2xl">
            <div className="flex-1 flex flex-col items-center justify-center p-6 gap-4">
              <div className="w-20 h-20 rounded-full bg-green-100 dark:bg-green-900/30 flex items-center justify-center">
                <CheckCircle className="text-green-600" size={40} />
              </div>
              <h2 className="text-2xl font-bold text-center">
                {successData.estado === 'pendiente_aprobacion' ? '¡Pedido cargado!' : '¡Pedido confirmado!'}
              </h2>
              {successData.estado === 'pendiente_aprobacion' && (
                <p className="text-sm text-muted-foreground text-center -mt-2">
                  Queda pendiente de aprobación. Se aprueba desde el detalle del pedido.
                </p>
              )}
              <p className="text-3xl font-bold text-primary">{formatMoney(parseFloat(successData.total))}</p>
              <p className="text-sm text-muted-foreground">#{successData.pedidoId.slice(-8).toUpperCase()}</p>
            </div>
            <div className="p-4 space-y-3 border-t border-border">
              <button
                onClick={() => setShowCobrar(true)}
                className="w-full py-4 bg-primary text-primary-foreground rounded-xl text-base font-semibold"
              >
                Cobrar ahora
              </button>
              {/* Enviar comprobante por WhatsApp — el vendedor entrega el resumen
                  apenas confirmado el pedido. Si el cliente no tiene teléfono,
                  el componente muestra el botón en estado deshabilitado. */}
              <WhatsappLinkButton
                clienteId={clienteId}
                phone={clienteData?.telefono ?? null}
                label="Enviar comprobante por WhatsApp"
                variant="subtle"
                className="w-full"
              />
              <button
                onClick={() => { router.push(`/crm/pedidos/${successData.pedidoId}`); onClose() }}
                className="w-full py-3.5 border border-border rounded-xl text-base font-medium text-foreground bg-card active:bg-accent"
              >
                Ver pedido
              </button>
              <button
                onClick={() => {
                  setShowSuccess(false)
                  setSuccessData(null)
                  setItems([])
                  setStep(clienteId ? 1 : 0)
                  setDescuento(0)
                  setObservaciones('')
                  setCondicionPago('contado')
                  setCostoEnvio('')
                  setEntregaForm(ENTREGA_FORM_INICIAL)
                  setEnvase(envaseCliente)
                  setVozPendientes([])
                  setVozClienteCandidatos([])
                  setVozDudas([])
                }}
                className="w-full py-2 text-sm text-muted-foreground"
              >
                Nuevo pedido
              </button>
            </div>
          </div>
        </div>

        {showCobrar && (
          <RegistrarPagoModal
            clienteId={selectedClienteId}
            clienteNombre={clienteNombre}
            clienteTelefono={clienteData?.telefono ?? null}
            saldo={parseFloat(successData.total)}
            pedidosPendientes={[{
              id: successData.pedidoId,
              fecha: todayStr,
              saldoPendiente: successData.total,
              estadoPago: 'impago' as const,
            }]}
            onClose={() => setShowCobrar(false)}
            onSuccess={() => { setShowCobrar(false); onClose() }}
          />
        )}
      </>
    )
  }

  // ----------------------------------------------------------------
  // STEPPER FLOW
  // ----------------------------------------------------------------
  return (
    <>
      <div className="fixed inset-0 z-50 flex flex-col bg-card md:bg-black/50 md:items-center md:justify-center">
        <div className="flex flex-col h-full w-full bg-card md:h-auto md:max-h-[90vh] md:rounded-lg md:border md:border-border md:shadow-xl md:max-w-2xl">

          {/* Stepper header */}
          <Stepper
            steps={stepLabels}
            currentStep={step}
            onBack={() => step > 0 ? setStep(s => s - 1) : onClose()}
            onClose={onClose}
          />

          {/* Pedido por voz: dictar arma el formulario; con pedido cargado, corrige */}
          {puedeDictar && (
            <>
              <DictarPedido actual={borradorActual} onResultado={(b) => aplicarBorradorVoz(b)} />
              <PreguntasVoz
                clienteCandidatos={vozClienteCandidatos}
                onElegirCliente={elegirClienteVoz}
                pendientes={vozPendientes}
                onElegirProducto={elegirProductoVoz}
                onDescartar={descartarPendienteVoz}
                dudas={vozDudas}
                onCerrarDudas={() => setVozDudas([])}
              />
            </>
          )}

          {/* ---- STEP 0: Cliente ---- */}
          {step === 0 && (
            <div className="flex-1 flex flex-col min-h-0">
              {/* Search input */}
              <div className="px-4 pt-3 pb-2 shrink-0">
                <div className="flex items-center gap-2 border border-border rounded-xl px-3 py-2.5 bg-muted">
                  <Search size={16} className="text-muted-foreground shrink-0" />
                  <input
                    autoFocus
                    value={clienteQuery}
                    onChange={(e) => setClienteQuery(e.target.value)}
                    placeholder="Buscar cliente..."
                    className="flex-1 text-[16px] bg-transparent outline-none text-foreground placeholder:text-muted-foreground"
                    inputMode="search"
                  />
                  {clienteQuery && (
                    <button
                      onClick={() => setClienteQuery('')}
                      className="p-1 text-muted-foreground"
                      aria-label="Limpiar búsqueda"
                    >
                      <X size={14} />
                    </button>
                  )}
                </div>
              </div>

              {/* Client list — results come from server-side search */}
              <div className="flex-1 overflow-y-auto px-4 pb-4">
                {clientesLoading ? (
                  <div className="space-y-2 pt-2">
                    {Array.from({ length: 5 }).map((_, i) => (
                      <div key={i} className="animate-pulse bg-muted h-14 rounded-xl" />
                    ))}
                  </div>
                ) : clientes.length === 0 ? (
                  <p className="text-sm text-muted-foreground text-center py-8">
                    {debouncedQuery.trim()
                      ? 'Sin resultados para la búsqueda'
                      : 'Empezá a escribir para buscar un cliente'}
                  </p>
                ) : (
                  <div className="space-y-0.5 pt-1">
                    {clientes.map((c) => (
                      <button
                        key={c.id}
                        onClick={() => {
                          setSelectedClienteId(c.id)
                          // Reset delivery state when selecting a new client
                          setEntregaForm(ENTREGA_FORM_INICIAL)
                          setStep(1)
                        }}
                        className="w-full flex items-center gap-3 p-4 rounded-xl hover:bg-accent active:bg-accent transition-colors min-h-[56px] text-left"
                      >
                        <span className="flex flex-col min-w-0">
                          <span className="text-base font-medium text-foreground truncate">{nombrePrincipal(c)}</span>
                          {nombreSecundario(c) && (
                            <span className="text-sm text-muted-foreground truncate">{nombreSecundario(c)}</span>
                          )}
                        </span>
                      </button>
                    ))}
                  </div>
                )}
              </div>
            </div>
          )}

          {/* ---- STEP 1: Productos ---- */}
          {step === 1 && (
            <>
              <div className="flex-1 overflow-y-auto p-4 space-y-4">
                {/* Repetir último pedido — 1 toque carga productos y cantidades */}
                {itemsUltimoFaltantes.length > 0 && ultimoPedido && (
                  <button
                    onClick={repetirUltimoPedido}
                    className="w-full flex items-center justify-center gap-2 py-3.5 rounded-xl border border-primary/30 bg-primary/5 text-primary font-semibold text-sm active:bg-primary/15 transition-colors"
                  >
                    <RotateCcw size={16} />
                    Repetir último pedido
                    <span className="font-normal text-muted-foreground">
                      ({itemsUltimoFaltantes.length} {itemsUltimoFaltantes.length === 1 ? 'producto' : 'productos'} · {formatFechaInstanteAR(ultimoPedido.fecha)})
                    </span>
                  </button>
                )}

                {/* Productos habituales del cliente — 1 toque para sumar */}
                {habitualesDisponibles.length > 0 && (
                  <div className="space-y-2">
                    <p className="text-[12.65px] uppercase tracking-wide font-medium text-muted-foreground px-1">
                      Habituales de este cliente
                    </p>
                    <div className="flex gap-2 overflow-x-auto pb-1 -mx-1 px-1 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
                      {habitualesDisponibles.map(p => (
                        <button
                          key={p.id}
                          onClick={() => setItems(prev => [
                            ...prev,
                            { productoId: p.id, productoNombre: p.nombre, cantidad: 1, precioUnitario: p.precio },
                          ])}
                          className="shrink-0 flex flex-col items-start gap-0.5 px-3 py-2 rounded-xl border border-primary/30 bg-primary/5 active:bg-primary/15 transition-colors min-w-[120px] max-w-[180px]"
                        >
                          <span className="text-sm font-semibold text-foreground truncate w-full text-left">
                            {p.nombre}
                          </span>
                          <span className="text-xs text-primary font-medium">
                            + {formatMoney(parseFloat(p.precio))}
                          </span>
                        </button>
                      ))}
                    </div>
                  </div>
                )}

                {items.length === 0 ? (
                  <div className="py-12 flex flex-col items-center justify-center text-center gap-3">
                    <Package size={40} className="opacity-30 text-muted-foreground" />
                    <p className="text-sm text-muted-foreground">
                      {habitualesDisponibles.length > 0
                        ? 'Tocá un habitual o agregá un producto'
                        : 'Aún no agregaste productos'}
                    </p>
                  </div>
                ) : (
                  <div className="space-y-3">
                    {items.map((item, idx) => {
                      const qty = item.cantidad
                      const price = parseFloat(item.precioUnitario)
                      const itemSubtotal = qty * price
                      return (
                        <div key={item.productoId} className="bg-card border border-border rounded-xl p-4">
                          <div className="flex items-start justify-between gap-2 mb-3">
                            <div className="flex-1 min-w-0">
                              <p className="font-semibold text-foreground">{item.productoNombre}</p>
                              <div className="flex items-center gap-1.5 mt-0.5">
                                <span className="text-sm text-muted-foreground">$</span>
                                <input
                                  type="number"
                                  inputMode="decimal"
                                  min={0}
                                  step="0.01"
                                  value={item.precioUnitario}
                                  onChange={e => changePrice(idx, e.target.value)}
                                  aria-label="Precio unitario"
                                  className="w-24 text-sm rounded-md border border-border px-2 py-1 bg-background text-foreground focus:outline-none focus:ring-1 focus:ring-ring"
                                />
                                <span className="text-sm text-muted-foreground">c/u</span>
                              </div>
                            </div>
                            <button
                              onClick={() => removeItem(idx)}
                              className="p-2 text-muted-foreground hover:text-destructive active:text-destructive transition-colors -mt-1 -mr-1"
                            >
                              <Trash2 size={18} />
                            </button>
                          </div>
                          <div className="flex items-center justify-between">
                            <div className="flex items-center gap-3">
                              <button
                                onClick={() => changeQty(idx, -1)}
                                disabled={qty <= 1}
                                className="w-11 h-11 rounded-full border border-border flex items-center justify-center text-foreground active:bg-accent transition-colors disabled:opacity-40"
                              >
                                <Minus size={18} />
                              </button>
                              <input
                                type="number"
                                inputMode="numeric"
                                min={1}
                                value={qty === 0 ? '' : qty}
                                onChange={(e) => changeQtyDirect(idx, e.target.value)}
                                onFocus={(e) => e.target.select()}
                                onBlur={() => { if (qty < 1) changeQtyDirect(idx, '1') }}
                                aria-label="Cantidad"
                                className="w-16 text-center text-lg font-bold text-foreground rounded-lg border border-border bg-background px-1 py-1.5 focus:outline-none focus:ring-1 focus:ring-ring [appearance:textfield] [&::-webkit-outer-spin-button]:appearance-none [&::-webkit-inner-spin-button]:appearance-none"
                              />
                              <button
                                onClick={() => changeQty(idx, 1)}
                                className="w-11 h-11 rounded-full bg-primary text-primary-foreground flex items-center justify-center active:bg-primary/80 transition-colors"
                              >
                                <Plus size={18} />
                              </button>
                            </div>
                            <p className="text-lg font-bold text-foreground">{formatMoney(itemSubtotal)}</p>
                          </div>
                        </div>
                      )
                    })}
                  </div>
                )}

                <button
                  onClick={() => setShowProductSheet(true)}
                  className="w-full py-4 border-2 border-dashed border-border rounded-xl text-primary font-medium text-base flex items-center justify-center gap-2 active:bg-accent/40 transition-colors"
                >
                  <Plus size={20} />
                  Agregar producto
                </button>
              </div>

              {/* Footer step 1 */}
              <div className="p-4 border-t border-border bg-card shrink-0">
                <div className="flex items-center justify-between mb-3">
                  <span className="text-sm text-muted-foreground">Total</span>
                  <span className="text-2xl font-bold text-foreground">{formatMoney(subtotal)}</span>
                </div>
                <button
                  onClick={() => setStep(2)}
                  disabled={items.length === 0}
                  className="w-full py-4 bg-primary text-primary-foreground rounded-xl text-base font-semibold disabled:opacity-50"
                >
                  Siguiente
                </button>
              </div>

              <ProductSheet
                open={showProductSheet}
                onClose={() => setShowProductSheet(false)}
                clienteId={selectedClienteId}
                existingItems={items}
                onConfirm={(newItems) => {
                  setItems(newItems)
                  setShowProductSheet(false)
                }}
              />
            </>
          )}

          {/* ---- STEP 2 (roles con entrega): Entrega ---- */}
          {conEntrega && step === 2 && (
            <>
              <div className="flex-1 overflow-y-auto p-4">
                <MetodoEntregaStep form={entregaForm} onChange={setEntregaForm} expresoGuardado={expresoGuardado} />
              </div>

              {/* Footer step 2 (entrega) */}
              <div className="p-4 border-t border-border bg-card shrink-0">
                <button
                  onClick={() => setStep(pasoTrasEntrega)}
                  disabled={!entregaCompleta(entregaForm, expresoGuardado)}
                  className="w-full py-4 bg-primary text-primary-foreground rounded-xl text-base font-semibold disabled:opacity-50"
                >
                  Siguiente
                </button>
              </div>
            </>
          )}

          {/* ---- Envase: después de la entrega (o de productos si no hay paso de entrega) ---- */}
          {step === envaseStep && (
            <>
              <div className="flex-1 overflow-y-auto p-4 space-y-4">
                <div>
                  <p className="text-base font-semibold text-foreground">¿Con qué envase va el pedido?</p>
                  <p className="text-sm text-muted-foreground mt-1">
                    {envaseCliente
                      ? `El último pedido de este cliente fue con envase ${ENVASE_LABEL[envaseCliente].toLowerCase()}.`
                      : 'Es el primer pedido con envase para este cliente: queda guardado para los próximos.'}
                  </p>
                </div>
                <div className="grid grid-cols-2 gap-3">
                  {ENVASES.map(e => (
                    <button
                      key={e}
                      onClick={() => setEnvase(e)}
                      aria-pressed={envase === e}
                      className={cn(
                        'py-6 rounded-xl border-2 text-lg font-semibold transition-colors',
                        envase === e
                          ? 'border-primary bg-primary/10 text-primary'
                          : 'border-border bg-card text-foreground active:bg-accent',
                      )}
                    >
                      {ENVASE_LABEL[e]}
                    </button>
                  ))}
                </div>
              </div>

              <div className="p-4 border-t border-border bg-card shrink-0">
                <button
                  onClick={() => setStep(confirmStep)}
                  disabled={!envase}
                  className="w-full py-4 bg-primary text-primary-foreground rounded-xl text-base font-semibold disabled:opacity-50"
                >
                  Siguiente
                </button>
              </div>
            </>
          )}

          {/* ---- CONFIRM STEP: último paso ---- */}
          {step === confirmStep && (
            <>
              <div className="flex-1 overflow-y-auto p-4 space-y-5">

                {/* Resumen */}
                <div className="rounded-xl border border-border p-4 space-y-2">
                  <div className="flex justify-between items-center">
                    <p className="text-sm font-semibold">Resumen</p>
                    <button onClick={() => setStep(1)} className="text-xs text-primary underline">Editar</button>
                  </div>
                  {items.map((i, idx) => (
                    <div key={i.productoId} className="flex justify-between items-center gap-2 text-sm">
                      <span className="text-muted-foreground truncate flex-1 min-w-0">{i.productoNombre} ×{i.cantidad}</span>
                      <div className="flex items-center gap-1 shrink-0">
                        <span className="text-muted-foreground text-xs">$</span>
                        <input
                          type="number"
                          inputMode="decimal"
                          min={0}
                          step="0.01"
                          value={i.precioUnitario}
                          onChange={e => changePrice(idx, e.target.value)}
                          aria-label={`Precio unitario de ${i.productoNombre}`}
                          className="w-20 text-right text-sm rounded-md border border-border px-1.5 py-0.5 bg-background text-foreground focus:outline-none focus:ring-1 focus:ring-ring"
                        />
                        <span className="w-20 text-right tabular-nums">{formatMoney(i.cantidad * (parseFloat(i.precioUnitario) || 0))}</span>
                      </div>
                    </div>
                  ))}
                  {requiereEnvase && (
                    <div className="flex justify-between items-center text-sm pt-2 border-t border-border">
                      <span className="text-muted-foreground">Envase</span>
                      <button onClick={() => setStep(envaseStep)} className="font-semibold text-foreground underline decoration-dotted">
                        {envase ? ENVASE_LABEL[envase] : 'Sin elegir'}
                      </button>
                    </div>
                  )}
                </div>

                {/* Descuento */}
                <div className="flex items-center gap-3">
                  <label className="text-sm font-medium text-foreground w-28 shrink-0">Descuento</label>
                  <div className="flex items-center gap-2">
                    <input
                      type="number"
                      inputMode="numeric"
                      min="0"
                      max="100"
                      value={descuento === 0 ? '' : descuento}
                      onChange={e => setDescuento(Math.min(100, Math.max(0, Number(e.target.value))))}
                      placeholder="0"
                      className="w-16 text-center text-[16px] border border-border rounded-lg px-2 py-2.5 bg-background"
                    />
                    <span className="text-sm text-muted-foreground">%</span>
                    {descuento > 0 && (
                      <span className="text-sm text-destructive">-{formatMoney(descuentoMonto)}</span>
                    )}
                  </div>
                </div>

                {/* Condición de pago */}
                <div>
                  <p className="text-sm font-medium text-foreground mb-2">Condición de pago</p>
                  <div className="flex gap-2 flex-wrap">
                    {(['contado', '7dias', '14dias', '30dias'] as const).map(c => (
                      <button
                        key={c}
                        onClick={() => setCondicionPago(c)}
                        className={cn(
                          'px-4 py-2.5 rounded-xl text-sm font-medium border transition-colors min-h-[44px]',
                          condicionPago === c
                            ? 'bg-primary text-primary-foreground border-primary'
                            : 'bg-card border-border text-foreground',
                        )}
                      >
                        {c === 'contado' ? 'Contado' : c === '7dias' ? '7 días' : c === '14dias' ? '14 días' : '30 días'}
                      </button>
                    ))}
                  </div>
                </div>

                {/* Fecha de entrega */}
                <div>
                  <p className="text-sm font-medium text-foreground mb-2">Fecha de entrega</p>
                  <div className="flex gap-2 flex-wrap">
                    {[
                      { label: 'Hoy', days: 0 },
                      { label: 'Mañana', days: 1 },
                      { label: '+2 días', days: 2 },
                    ].map(opt => (
                      <button
                        key={opt.days}
                        onClick={() => setFechaEntrega(addDaysStrAR(opt.days))}
                        className={cn(
                          'px-4 py-2.5 rounded-xl text-sm font-medium border min-h-[44px] transition-colors',
                          fechaEntrega === addDaysStrAR(opt.days)
                            ? 'bg-primary text-primary-foreground border-primary'
                            : 'bg-card border-border text-foreground',
                        )}
                      >
                        {opt.label}
                      </button>
                    ))}
                    <input
                      type="date"
                      value={fechaEntrega}
                      onChange={e => setFechaEntrega(e.target.value)}
                      className="px-3 py-2.5 rounded-xl border border-border bg-card text-sm min-h-[44px]"
                    />
                  </div>
                </div>

                {/* Envío — concepto que se suma al total y aparece en la proforma */}
                <div className="flex items-center gap-3">
                  <label className="text-sm font-medium text-foreground w-28 shrink-0">Envío</label>
                  <div className="flex items-center gap-2">
                    <span className="text-sm text-muted-foreground">$</span>
                    <input
                      type="number"
                      inputMode="decimal"
                      min={0}
                      step="0.01"
                      value={costoEnvio}
                      onChange={e => setCostoEnvio(e.target.value)}
                      placeholder="0"
                      aria-label="Costo de envío"
                      className="w-28 text-[16px] border border-border rounded-lg px-2 py-2.5 bg-background text-foreground focus:outline-none focus:ring-1 focus:ring-ring"
                    />
                    {envioMonto > 0 && (
                      <span className="text-sm text-muted-foreground">+{formatMoney(envioMonto)}</span>
                    )}
                  </div>
                </div>

                {/* Observaciones */}
                <textarea
                  rows={2}
                  value={observaciones}
                  onChange={e => setObservaciones(e.target.value)}
                  placeholder="Notas adicionales (opcional)..."
                  className="w-full px-3 py-2.5 text-[16px] rounded-xl border border-border bg-background text-foreground resize-none focus:outline-none focus:ring-1 focus:ring-ring"
                />
              </div>

              {/* Sticky footer step 2 */}
              <div className="p-4 border-t border-border bg-card shrink-0">
                {error && <p className="text-sm text-destructive mb-3">{error}</p>}
                <div className="flex items-center justify-between mb-3">
                  <span className="text-sm text-muted-foreground">Total</span>
                  <span className="text-2xl font-bold text-foreground">{formatMoney(total)}</span>
                </div>
                <button
                  onClick={handleSubmit}
                  disabled={isPending || items.length === 0}
                  className="w-full py-4 bg-primary text-primary-foreground rounded-xl text-base font-semibold disabled:opacity-50"
                >
                  {isPending ? 'Creando pedido...' : 'Confirmar pedido'}
                </button>
              </div>
            </>
          )}

        </div>
      </div>

      {showCobrar && successData && (
        <RegistrarPagoModal
          clienteId={selectedClienteId}
          clienteNombre={clienteNombre}
          clienteTelefono={clienteData?.telefono ?? null}
          saldo={parseFloat(successData.total)}
          pedidosPendientes={[{
            id: successData.pedidoId,
            fecha: todayStr,
            saldoPendiente: successData.total,
            estadoPago: 'impago' as const,
          }]}
          onClose={() => setShowCobrar(false)}
          onSuccess={() => { setShowCobrar(false); onClose() }}
        />
      )}
    </>
  )
}
