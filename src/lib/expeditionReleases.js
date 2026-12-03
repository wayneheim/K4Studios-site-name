import {createExpeditionReleaseIndex, releasedImage} from '../utils/expeditionRelease.mjs';

const releaseIndexes = new Map();
export function loadExpeditionReleases(slug) {
  if(!/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(slug || ''))return Promise.reject(new Error('Unknown Expedition.'));
  if (!releaseIndexes.has(slug)) {
    // A physical file generated at build time and served by the CDN. No lookup
    // function, global image-home scan, polling, or request-time SmugMug call.
    const pending=fetch(`/expedition-graduations/${slug}.json`).then(async response => {
      if (!response.ok) throw new Error('Graduation list unavailable.');
      const list=await response.json();
      return createExpeditionReleaseIndex(list.graduated,list.href);
    }).catch(error => {releaseIndexes.delete(slug); throw error;});
    releaseIndexes.set(slug,pending);
  }
  return releaseIndexes.get(slug);
}

export async function initializeExpeditionReleases(grid) {
  if (!grid) return;
  const buttons = [...grid.querySelectorAll('[data-lightbox-open]')];
  const status = document.querySelector('[data-expedition-release-status]');
  for (const button of buttons) button.disabled = true;
  try {
    const index = await loadExpeditionReleases(grid.dataset.expeditionSlug);
    for (const button of buttons) {
      const release = releasedImage(index, button.dataset.imageId);
      if (!release) {button.disabled = false; continue;}
      button.dataset.releasedUrl = release.href;
      const card = button.closest('.image-card');
      if (card) card.dataset.released = 'true';
      const link = document.createElement('a');
      for (const attribute of button.attributes) {
        if (!['type','disabled','data-lightbox-open'].includes(attribute.name)) link.setAttribute(attribute.name, attribute.value);
      }
      link.href = release.href;
      link.setAttribute('aria-label', 'This image has been released as part of the named collections. Click here to explore the collections.');
      link.append(...button.childNodes);
      const badge = document.createElement('span');
      badge.className = 'expedition-released-badge'; badge.textContent = 'Released';
      link.querySelector('.image-frame')?.append(badge);
      const overlay = document.createElement('span');
      overlay.className = 'expedition-released-overlay';
      overlay.setAttribute('aria-hidden', 'true');
      const message = document.createElement('span');
      message.textContent = 'This image has been released as part of the named collections.';
      const action = document.createElement('strong');
      action.append('Click here to explore', document.createElement('br'), 'the collections.');
      overlay.append(message, action);
      link.querySelector('.image-frame')?.append(overlay);
      button.replaceWith(link);
    }
    if (status) status.replaceChildren();
    grid.dataset.releaseStatus = 'ready';
  } catch {
    grid.dataset.releaseStatus = 'unavailable';
    if (status) {
      status.textContent = 'Print availability could not be checked. ';
      const retry = document.createElement('button');
      retry.type = 'button'; retry.textContent = 'Try again';
      retry.addEventListener('click', () => initializeExpeditionReleases(grid), {once:true});
      status.append(retry);
    }
  }
}
