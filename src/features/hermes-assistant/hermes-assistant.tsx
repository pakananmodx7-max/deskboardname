import { useCallback, useEffect, useMemo, useState, type ReactNode } from 'react'
import { useLocation, useNavigate } from 'react-router-dom'

import { useAuth } from '@/lib/auth-context'
import { dataMode } from '@/lib/data-mode'
import { supabase } from '@/lib/supabase'

import { defaultBackend, type AssistantBackend } from './assistant-backend'
import { useAssistantController } from './assistant-controller'
import { ChatPanel } from './chat-panel'
import { OPEN_ASSISTANT_EVENT } from './document-proposals'
import type { ButtonPosition } from './button-position'
import { FloatingButton } from './floating-button'
import { derivePageContext, mergePageContext } from './page-context'
import { SelectionContext, type PageSelection } from './page-selection'
import { routeFor, type UiAction } from './ui-actions'

/**
 * The floating assistant of the teacher area (called เมนเนม in the interface): one button on every
 * page, one conversation that survives moving between pages.
 *
 * It is shown only where it can work: in the demo build (canned answers,
 * nothing leaves the browser) and, on a real project, once the gateway
 * says the assistant is on AND a Hermes worker is registered for this
 * teacher. Until then nothing is rendered — the page is exactly as before.
 */

export function HermesAssistantProvider({ children, backend }: { children: ReactNode; backend?: AssistantBackend }) {
  const [selections, setSelections] = useState<ReadonlyMap<symbol, PageSelection>>(() => new Map())
  const publish = useCallback((id: symbol, value: PageSelection | null) => {
    setSelections((current) => {
      const next = new Map(current)
      if (value) next.set(id, value)
      else next.delete(id)
      return next
    })
  }, [])
  const registry = useMemo(() => ({ publish }), [publish])
  const resolved = useMemo(() => backend ?? defaultBackend(), [backend])
  return (
    <SelectionContext.Provider value={registry}>
      {children}
      <AssistantShell backend={resolved} selections={selections} />
    </SelectionContext.Provider>
  )
}

function AssistantShell({ backend, selections }: { backend: AssistantBackend; selections: ReadonlyMap<symbol, PageSelection> }) {
  const { user } = useAuth()
  const location = useLocation()
  const owner = user?.id ?? 'demo'
  const navigate = useNavigate()
  /**
   * The one place a UI Action becomes a page: the route comes from the allowlist (ui-actions.ts), a
   * document is first read with the teacher's own session (Row Level Security decides), and the app's
   * router does the move — the chat panel stays open, the conversation and any running job go on.
   */
  const open = useCallback(
    async (action: UiAction): Promise<string | null> => {
      const route = routeFor(action)
      if (!route) return 'เปิดหน้านี้ไม่ได้'
      if (action.target === 'document' && action.documentId) {
        try {
          const { getStudioServices } = await import('@/features/smart-documents/studio-services')
          await getStudioServices(dataMode === 'demo' || !supabase ? null : supabase).api.load(action.documentId)
        } catch {
          return 'ไม่พบเอกสารนี้ หรือบัญชีนี้ไม่มีสิทธิ์เปิด'
        }
      }
      navigate(route)
      return null
    },
    [navigate],
  )
  const controller = useAssistantController(backend, `classn.hermes.chat.${owner}`, { onAction: open })
  const [panelOpen, setOpen] = useState(false)
  const [anchor, setAnchor] = useState<ButtonPosition>({ side: 'right', bottom: 24 })

  const context = useMemo(() => {
    let merged = derivePageContext(location.pathname, location.search)
    for (const selection of selections.values()) merged = mergePageContext(merged, selection)
    return merged
  }, [location.pathname, location.search, selections])

  const { refresh } = controller
  const toggle = useCallback(() => {
    setOpen((was) => {
      if (!was) refresh()
      return !was
    })
  }, [refresh])
  const close = useCallback(() => {
    setOpen(false)
    document.querySelector<HTMLElement>('[data-testid="hermes-fab"]')?.focus()
  }, [])

  // a page may ask for the panel (the Studio: "proposals are waiting")
  useEffect(() => {
    const show = () => {
      refresh()
      setOpen(true)
    }
    window.addEventListener(OPEN_ASSISTANT_EVENT, show)
    return () => window.removeEventListener(OPEN_ASSISTANT_EVENT, show)
  }, [refresh])

  if (!controller.status?.offered) return null
  const phone = typeof window !== 'undefined' && window.matchMedia('(max-width: 639px)').matches
  return (
    <>
      <FloatingButton storageKey={`classn.hermes.fab.${owner}`} open={panelOpen} working={controller.phase !== null} hidden={panelOpen && phone} onToggle={toggle} onPosition={setAnchor} />
      {panelOpen && <ChatPanel controller={controller} context={context} anchor={anchor} storageKey={`classn.hermes.panel.${owner}`} onClose={close} />}
    </>
  )
}
