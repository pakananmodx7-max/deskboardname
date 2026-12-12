import { createContext, useContext } from 'react'

/** the theme scope class (e.g. `theme-academic`) of the subtree; see ThemeScope */
export const ThemeScopeContext = createContext<string | undefined>(undefined)

export function useThemeScope(): string | undefined {
  return useContext(ThemeScopeContext)
}
