import { useState } from 'react'
import { Outlet } from 'react-router-dom'

import { Header } from '@/components/layout/header'
import { MobileTabBar } from '@/components/layout/mobile-tab-bar'
import { Sidebar } from '@/components/layout/sidebar'
import { HermesAssistantProvider } from '@/features/hermes-assistant/hermes-assistant'
import { SemesterProvider } from '@/features/semester/semester-context'

export function TeacherLayout() {
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false)

  return (
    <SemesterProvider>
      {/* the floating Hermes assistant: rendered only where it can work (see hermes-assistant.tsx) */}
      <HermesAssistantProvider>
      <div className="kc-safe-area flex h-screen overflow-hidden bg-background">
        <Sidebar mobileOpen={mobileMenuOpen} onCloseMobile={() => setMobileMenuOpen(false)} />

        <div className="flex min-w-0 flex-1 flex-col">
          <Header onOpenMobileMenu={() => setMobileMenuOpen(true)} />

          {/* phones: extra room at the bottom so the tab bar never covers content */}
          <main className="flex-1 overflow-y-auto p-4 pb-[calc(5.5rem+env(safe-area-inset-bottom))] sm:px-6 sm:pt-6 md:p-6">
            <Outlet />
          </main>
        </div>
        <MobileTabBar onOpenMenu={() => setMobileMenuOpen(true)} />
      </div>
      </HermesAssistantProvider>
    </SemesterProvider>
  )
}
