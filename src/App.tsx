import { AppRouter } from '@/app/router'
import { ToastProvider } from '@/components/ui/toast'
import { DemoClassroomProvider } from '@/demo/demo-context'
import { EnvironmentBanner } from '@/features/environment/environment-banner'
import { OfflineBanner } from '@/features/pwa/offline-banner'
import { PwaUpdatePrompt } from '@/features/pwa/pwa-update-prompt'

function App() {
  return (
    <DemoClassroomProvider>
      <ToastProvider>
        <AppRouter />
        <OfflineBanner />
        <PwaUpdatePrompt />
        <EnvironmentBanner />
      </ToastProvider>
    </DemoClassroomProvider>
  )
}

export default App
