/* ClassN: a QR code or a printed link can open a page of GeoLab with ?go=<page>, for example
   index.html?go=sheet%2F3%3Fp%3D2 for teaching sheet 3, page 2. Some ways of opening a link, such as
   the iPhone camera, can drop the part after #, which is where GeoLab keeps the page; a query string
   survives. Move ?go= into the hash before GeoLab reads it, and leave every other address as it is. */
(() => {
  try {
    const go = new URLSearchParams(location.search).get('go');
    if (!go) return;
    const page = go.replace(/^#?\/?/, '');
    if (!/^[\w\-/?=&.%]*$/.test(page)) return;
    history.replaceState(null, '', location.pathname + '#/' + page);
  } catch (e) { /* keep the original address */ }
})();
