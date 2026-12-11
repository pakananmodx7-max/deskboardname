import cvModule from '@techstark/opencv-js'
import type { CV } from './engine'

/**
 * Starts OpenCV's WebAssembly runtime. The result is boxed: depending on the build the OpenCV
 * object is itself "thenable", and a promise must never be resolved with it directly.
 */
export async function initCv(): Promise<{ cv: CV }> {
  let cv = cvModule as unknown as CV | Promise<CV>
  if (cv instanceof Promise) cv = await cv
  const ready = cv as CV & { onRuntimeInitialized?: () => void; then?: unknown }
  if (!ready.Mat) await new Promise<void>((done) => { ready.onRuntimeInitialized = done })
  if (typeof ready.then === 'function') delete ready.then
  return { cv: ready }
}
