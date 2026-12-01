// Approved Expedition revision checks. No SmugMug API or function calls here.
const marker = document.querySelector('meta[name="k4-expedition-revision"]');
if (marker) {
  let pendingRevision = '';
  let requestPending = false;
  const activeDialog = () => document.querySelector('dialog[open], [role="dialog"][aria-modal="true"]');
  const apply = () => {
    if (pendingRevision && !activeDialog() && document.visibilityState === 'visible') window.location.reload();
  };
  const check = async () => {
    if (document.visibilityState !== 'visible' || requestPending) return;
    requestPending = true;
    try {
      const response = await fetch('/Other/Expeditions/revision.json');
      if (response.ok) {
        const data = await response.json();
        const slug = window.location.pathname.match(/^\/Other\/Expeditions\/([^/]+)/)?.[1];
        const revision = slug ? data.galleries?.[slug] || data.revision : data.revision;
        if (typeof revision === 'string' && revision !== marker.content) pendingRevision = revision;
      }
    } catch { /* Retain the displayed complete gallery on network failure. */ }
    finally { requestPending = false; }
    apply();
  };
  window.setInterval(check, 60_000);
  document.addEventListener('visibilitychange', check);
  document.addEventListener('close', apply, true);
  new MutationObserver(apply).observe(document.body, {childList:true, subtree:true});
}
