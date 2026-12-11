/** Tests and scripts only (Node): the app loads OpenCV through cv-loader.ts in a Web Worker. */
import { createRequire } from 'node:module'
import type { CV } from './engine'

let box: Promise<{ cv: CV }> | null = null
export function nodeCv(): Promise<{ cv: CV }> {
  box ??= (async () => {
    let cv = createRequire(import.meta.url)('@techstark/opencv-js') as CV | Promise<CV>
    if (cv instanceof Promise) cv = await cv
    const ready = cv as CV & { onRuntimeInitialized?: () => void; then?: unknown }
    if (!ready.Mat) await new Promise<void>((done) => { ready.onRuntimeInitialized = done })
    if (typeof ready.then === 'function') delete ready.then
    return { cv: ready }
  })()
  return box
}
