/* ClassN: these course pages run in a sandbox with their own (opaque) origin, so a picture from this
   same site counts as cross-origin. Without crossOrigin, drawing it on a canvas or using it as a 3D
   texture fails. Ask for those pictures with CORS (the server allows it), and leave data:, blob: and
   other sites' pictures untouched. */
(() => {
  const d = Object.getOwnPropertyDescriptor(HTMLImageElement.prototype, 'src');
  if (!d || !d.set) return;
  Object.defineProperty(HTMLImageElement.prototype, 'src', {
    configurable: true, enumerable: d.enumerable, get: d.get,
    set(v) {
      try {
        const u = new URL(String(v), location.href);
        if (this.crossOrigin === null && u.host === location.host && /^https?:$/.test(u.protocol)) this.crossOrigin = 'anonymous';
      } catch (e) { /* keep the original behaviour */ }
      d.set.call(this, v);
    },
  });
})();
