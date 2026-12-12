import type { ReactNode } from 'react'

import { ThemeScopeContext } from '@/components/ui/theme-scope-context'

/**
 * A theme scope is a class (e.g. `theme-academic`) that retunes the design tokens for one part of
 * the app. Dialogs and sheets render in a portal at the end of <body>, outside that subtree, so
 * they read the scope (useThemeScope) and put the class on their own content: a dialog opened from
 * the Studio looks like the Studio. Outside any scope nothing changes.
 */
export function ThemeScope({ className, children }: { className: string; children: ReactNode }) {
  return <ThemeScopeContext.Provider value={className}>{children}</ThemeScopeContext.Provider>
}
