import { createContext, useContext, useEffect, useRef } from 'react'

export type PageSelection = Record<string, unknown>
export const SelectionContext = createContext<{ publish: (id: symbol, value: PageSelection | null) => void } | null>(null)

/** A page tells the assistant what is selected on it (ids only). Cleared when the page unmounts. */
export function useAssistantPageContext(selection: PageSelection): void {
  const registry = useContext(SelectionContext)
  const id = useRef(Symbol('page'))
  const serialized = JSON.stringify(selection)
  useEffect(() => {
    const key = id.current
    registry?.publish(key, JSON.parse(serialized) as PageSelection)
    return () => registry?.publish(key, null)
  }, [registry, serialized])
}
