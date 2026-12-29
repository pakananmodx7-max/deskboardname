/* ClassN: the ม.6 chapter page links straight to one lesson of this map (index.html#lesson-1 … #lesson-5).
   Open that lesson's reader the way its own chapter buttons do, then leave the address on #lessons. */
(() => {
  const m = /^#lesson-([1-5])$/.exec(location.hash)
  if (!m || typeof chapter !== 'function') return
  try { chapter(+m[1] - 1) } catch (e) { return }
  try { history.replaceState(null, '', location.pathname + location.search + '#lessons') } catch (e) { /* keep the address */ }
})()
