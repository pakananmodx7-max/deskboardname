import { downloadExamAsset } from '@/services/exam-written-service'

import type { WrittenDoc } from './model'

export interface LoadedImage { bytes: Uint8Array; type: 'png' | 'jpg'; url: string }
/** downloads the pictures a document uses (once each) from the teacher's private folder */
export async function loadDocImages(doc: WrittenDoc, cache: Map<string, LoadedImage>): Promise<Map<string, LoadedImage>> {
  const paths = [...new Set(doc.blocks.flatMap((b) => ((b.type === 'image' || b.type === 'map') && b.path ? [b.path] : [])))].filter((p) => !cache.has(p))
  await Promise.all(paths.map(async (p) => {
    const got = await downloadExamAsset(p)
    if (got) cache.set(p, { ...got, url: URL.createObjectURL(new Blob([got.bytes as BlobPart], { type: got.type === 'png' ? 'image/png' : 'image/jpeg' })) })
  }))
  return cache
}
