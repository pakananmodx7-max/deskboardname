import { useCallback, useEffect, useState } from 'react'

import { toFriendlyErrorMessage } from '@/lib/errors'

/**
 * One data source of a page, loaded on its own: its own loading, error and retry. A page made of
 * several sources never blanks entirely because one of them failed.
 */
export function useLoad<T>(load: () => Promise<T>, deps: unknown[] = []) {
  const [state, setState] = useState<{ data: T | null; error: string | null; loading: boolean }>({ data: null, error: null, loading: true })
  const [nonce, setNonce] = useState(0)
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const run = useCallback(load, deps)
  useEffect(() => {
    let alive = true
    setState((s) => ({ ...s, loading: true, error: null }))
    run().then(
      (data) => alive && setState({ data, error: null, loading: false }),
      (err: unknown) => alive && setState({ data: null, error: toFriendlyErrorMessage(err), loading: false }),
    )
    return () => {
      alive = false
    }
  }, [run, nonce])
  return { ...state, reload: () => setNonce((n) => n + 1) }
}
