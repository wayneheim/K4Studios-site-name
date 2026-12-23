import { trackEvent } from './analytics';
import { describeArmatureClick } from './armatureEvents.mjs';

let installed = false;

export function initArmatureTracking() {
  if (typeof document === 'undefined' || installed || !document.querySelector('[data-armature-widget], .armature-page')) return;
  installed = true;

  const handleClick = (event: MouseEvent) => {
    if (event.defaultPrevented || (event.type === 'click' ? event.button !== 0 : event.button !== 1)) return;
    const link = event.target instanceof Element ? event.target.closest<HTMLAnchorElement>('a[href]') : null;
    if (!link || link.hasAttribute('download')) return;
    const widget = link.closest('[data-armature-widget]');
    const page = link.closest('.armature-page');
    if (!widget && !page) return;
    const placement = link.dataset.armaturePlacement || (
      link.closest('.artwork') ? 'artwork'
        : link.closest('.quote-box') ? 'conversation'
          : link.closest('.keep-going') ? 'keep_going'
            : link.closest('.doorway-grid') ? 'doorway'
              : link.closest('.drawer-mode') ? 'header' : 'article'
    );
    const action = describeArmatureClick({
      href: link.getAttribute('href'),
      sourcePath: window.location.pathname,
      origin: window.location.origin,
      widgetPart: widget ? link.dataset.armatureLink : undefined,
      placement,
    });
    if (!action) return;
    // Local reviews must not create production analytics records.
    if (['localhost', '127.0.0.1', '[::1]'].includes(window.location.hostname)) return;
    // One existing collector event per click; sendBeacon/keepalive preserves navigation.
    trackEvent(action.event, action.context);
  };
  document.addEventListener('click', handleClick, true);
  document.addEventListener('auxclick', handleClick, true);
}
