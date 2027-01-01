'use client'

import { useCallback, useState, useEffect } from 'react'
import { usePathname } from 'next/navigation'
import { Menu as IconoMenu, Search } from 'lucide-react'
import type { Session } from 'next-auth'
import Sidebar from '@/components/shared/Sidebar'
import { MenuCelular } from '@/components/shared/Menu'
import BrandLogo from '@/components/shared/BrandLogo'
import BottomNav from '@/components/shared/BottomNav'
import GlobalSearch from '@/components/shared/GlobalSearch'
import RecompraPopup from '@/components/shared/RecompraPopup'
import NotificacionesBell from '@/components/notificaciones/NotificacionesBell'
import NotificacionesProvider from '@/components/notificaciones/NotificacionesProvider'
import CreatePedidoModal from '@/components/crm/pedidos/CreatePedidoModal'
import { esRolReparto, ROLES_CON_HOY } from '@/lib/authz/roles'
import { useHoyEnVivo } from '@/lib/hoy/use-hoy'
import { useAvisoMuestraDespachada } from '@/lib/leads/use-aviso-muestra'

type Props = {
  user: Session['user']
  children: React.ReactNode
}

const botonCabecera = 'inline-flex h-11 w-10 items-center justify-center text-muted-foreground hover:text-foreground transition-colors'

export default function AppShell({ user, children }: Props) {
  const [searchOpen, setSearchOpen] = useState(false)
  const [menuOpen, setMenuOpen] = useState(false)
  const [newPedidoOpen, setNewPedidoOpen] = useState(false)
  const pathname = usePathname()
  const esFabrica = user.role === 'fabrica'
  const vendeOManda = ROLES_CON_HOY.has(user.role)

  useHoyEnVivo(vendeOManda)
  useAvisoMuestraDespachada(vendeOManda)

  useEffect(() => { setMenuOpen(false) }, [pathname])
  const cerrarMenu = useCallback(() => setMenuOpen(false), [])

  // Ctrl+K abre el buscador
  useEffect(() => {
    if (!vendeOManda) return
    function onKey(e: KeyboardEvent) {
      if ((e.ctrlKey || e.metaKey) && e.key === 'k') {
        e.preventDefault()
        setSearchOpen((o) => !o)
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [vendeOManda])

  if (esRolReparto(user.role)) {
    return <div className="h-dvh bg-background overflow-hidden">{children}</div>
  }

  return (
    <>
      <div className="flex h-screen bg-background overflow-hidden">
        <Sidebar user={user} onSearchOpen={vendeOManda ? () => setSearchOpen(true) : undefined} />

        <div className="flex flex-1 flex-col min-w-0 overflow-hidden">
          {/* Cabecera del celular: los dos costados miden lo mismo para que el logo quede centrado */}
          <header className="md:hidden flex items-center h-12 px-2 border-b border-border bg-card shrink-0">
            <span className="w-20">
              <button type="button" onClick={() => setMenuOpen(true)} className={botonCabecera} aria-label="Abrir menú">
                <IconoMenu size={20} />
              </button>
            </span>
            <span className="flex-1 flex justify-center">
              <BrandLogo className="h-4 w-auto text-primary dark:text-white" />
            </span>
            <span className="w-20 flex items-center justify-end">
              {vendeOManda && (
                <>
                  <button type="button" onClick={() => setSearchOpen(true)} className={botonCabecera} aria-label="Buscar">
                    <Search size={19} />
                  </button>
                  <span className="w-10 flex justify-center"><NotificacionesBell /></span>
                </>
              )}
            </span>
          </header>

          <main className={esFabrica ? 'flex-1 min-w-0 overflow-hidden' : 'flex-1 min-w-0 overflow-y-auto'}>{children}</main>
        </div>

        {vendeOManda && <BottomNav user={user} onMas={() => setMenuOpen(true)} onNewPedido={() => setNewPedidoOpen(true)} />}
      </div>

      {menuOpen && <MenuCelular user={user} onCerrar={cerrarMenu} />}

      {vendeOManda && (
        <>
          <GlobalSearch open={searchOpen} onClose={() => setSearchOpen(false)} />
          {/* "A este cliente le toca volver a pedir": una vez por día, al vendedor asignado */}
          <RecompraPopup user={user} />
          {/* Mensajes nuevos del inbox: tarjeta + sonido + título de la pestaña + click en push */}
          <NotificacionesProvider user={user} />
          {newPedidoOpen && <CreatePedidoModal onClose={() => setNewPedidoOpen(false)} />}
        </>
      )}
    </>
  )
}
