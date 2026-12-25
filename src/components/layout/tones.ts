import type { NavTone } from '@/components/layout/nav-items'

/** Pastel tones in a pleasant order, for lists of cards (decoration only). */
export const CARD_TONES: NavTone[] = ['peach', 'mint', 'lavender', 'sky', 'butter', 'pink']

export function toneAt(index: number): NavTone {
  return CARD_TONES[((index % CARD_TONES.length) + CARD_TONES.length) % CARD_TONES.length]
}
