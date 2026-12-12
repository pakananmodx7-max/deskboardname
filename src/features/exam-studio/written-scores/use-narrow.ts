import { useSyncExternalStore } from 'react'

const QUERY = '(max-width: 767px)'

const subscribe = (onChange: () => void) => {
  if (typeof window === 'undefined' || !window.matchMedia) return () => {}
  const mq = window.matchMedia(QUERY)
  mq.addEventListener('change', onChange)
  return () => mq.removeEventListener('change', onChange)
}
const read = () => (typeof window !== 'undefined' && window.matchMedia ? window.matchMedia(QUERY).matches : false)

/** a phone-width screen: the score table becomes one card per student */
export const useNarrow = () => useSyncExternalStore(subscribe, read, () => false)
