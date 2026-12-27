/* ClassN: a clear "ออก" button that leaves this course site and goes back to the ClassN media library.
   The page is opened in its own tab from the library, so first try to close that tab; if the browser
   keeps it open (many phones do), go to the library page for this subject instead. */
(() => {
  const me = document.currentScript;
  const into = me && document.querySelector(me.dataset.into || 'header');
  if (!into || document.querySelector('.classn-exit')) return;
  const track = (me.dataset.track || '').replace(/[^a-z0-9_]/g, '');
  const href = '/visit' + (track ? '?subject=' + track : '');
  const st = document.createElement('style');
  st.textContent = '.classn-exit{flex:none;display:inline-flex;align-items:center;gap:6px;min-height:40px;padding:0 14px;margin-left:6px;border:0;border-radius:12px;background:#fff;color:#1c2430;font:inherit;font-weight:700;font-size:15px;line-height:1;text-decoration:none;cursor:pointer;white-space:nowrap}'
    + '.classn-exit:hover{background:#ffe066}.classn-exit:focus-visible{outline:3px solid #ffd43b;outline-offset:2px}'
    + '.classn-exit svg{width:18px;height:18px;fill:none;stroke:currentColor;stroke-width:2.4;stroke-linecap:round;stroke-linejoin:round}';
  document.head.append(st);
  const a = document.createElement('a');
  a.className = 'classn-exit';
  a.href = href;
  a.setAttribute('aria-label', 'ออกจากเว็บนี้ กลับไปคลังสื่อ ClassN');
  a.innerHTML = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M15 4h4v16h-4M10 8l-4 4 4 4M6 12h10"/></svg><span>ออก</span>';
  a.addEventListener('click', e => {
    e.preventDefault();
    try { window.close(); } catch (err) { /* keep going */ }
    setTimeout(() => { location.href = href; }, 300);
  });
  into.append(a);
})();
