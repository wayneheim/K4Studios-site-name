import readiness from '../data/imageDeliveryReady.json';
const enabled = import.meta.env?.PUBLIC_IMAGE_R2_ENABLED === 'true' && readiness.enabled === true && readiness.acquisitionEnabled === true;
const sent = new Set();
export function chapterAcquisitionEligible({ imageId, gallery, mode, slideshow, entered, pathname }) {
  const named = String(gallery || '').replace(/^\/+|\/+$/g, '');
  return /^i-[A-Za-z0-9]+$/.test(imageId || '') &&
    (named.startsWith('Galleries/') || named === 'Other/K4-Select-Series/Engrained/Engrained-Series') &&
    mode === 'flip' && !slideshow && (entered || pathname?.replace(/\/$/, '').endsWith('/' + imageId));
}
export function observeChapterAcquisition(image, details, options = {}) {
  const doc = options.document || globalThis.document;
  const win = options.window || globalThis.window;
  if (!(options.enabled ?? enabled) || !image || !doc || !win || !chapterAcquisitionEligible(details)) return () => {};
  const Observer = options.IntersectionObserver || win.IntersectionObserver;
  if (!Observer || doc.prerendering) return () => {};
  let timer, visible = false, disposed = false;
  const clear = () => { win.clearTimeout(timer); timer = null; };
  const qualifies = () => {
    if (!visible || disposed || doc.visibilityState !== 'visible' || doc.prerendering || !image.complete || image.naturalWidth < 1) return false;
    try {
      const url = new URL(image.currentSrc || image.src, win.location.href);
      const route = url.pathname.match(/^\/img\/(i-[A-Za-z0-9]+)\/(.+)$/);
      return url.origin === win.location.origin && route?.[1] === details.imageId && /\.(?:jpe?g|webp)$/i.test(route[2]) &&
        !/^(?:s|m|xl|src|x2)(?:\/|\.)/i.test(route[2]);
    } catch { return false; }
  };
  const arm = () => {
    clear();
    if (sent.has(details.imageId) || !qualifies()) return;
    timer = win.setTimeout(async () => {
      if (!qualifies() || sent.has(details.imageId)) return;
      sent.add(details.imageId);
      try {
        const response = await (options.fetch || win.fetch.bind(win))('/__k4img/view', {
          method: 'POST', credentials: 'same-origin', headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ imageId: details.imageId, gallery: details.gallery, surface: 'chapter', size: 'l', visible: true, loaded: true }),
          keepalive: true,
        });
        if (!response.ok) sent.delete(details.imageId);
      } catch { sent.delete(details.imageId); }
    }, options.delay ?? 1000);
  };
  const observer = new Observer(entries => {
    visible = entries.some(e => e.target === image && e.isIntersecting && e.intersectionRatio >= .5);
    arm();
  }, { threshold: [.5] });
  observer.observe(image);
  image.addEventListener('load', arm);
  doc.addEventListener('visibilitychange', arm);
  return () => { disposed = true; clear(); observer.disconnect(); image.removeEventListener('load', arm); doc.removeEventListener('visibilitychange', arm); };
}
