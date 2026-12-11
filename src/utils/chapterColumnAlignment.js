// Expanded metadata grows downward without changing the closed-view alignment.
export function observeChapterColumnAlignment(frame) {
  const [imageColumn, storyColumn] = frame.children;
  if (!imageColumn || !storyColumn) return () => {};

  const desktop = window.matchMedia('(min-width: 768px)');
  const details = storyColumn.querySelector('.more-about-image');
  const content = details?.querySelector('.details-content');
  const reset = () => {
    frame.removeAttribute('data-chapter-aligned');
    frame.style.removeProperty('--chapter-image-top');
    frame.style.removeProperty('--chapter-story-top');
  };
  const update = () => {
    if (!desktop.matches) {
      reset();
      return;
    }
    const imageHeight = imageColumn.offsetHeight;
    const storyHeight = storyColumn.offsetHeight - (details?.open ? content?.offsetHeight || 0 : 0);
    if (!imageHeight || !storyHeight) return;

    frame.style.setProperty('--chapter-image-top', `${Math.max(0, (storyHeight - imageHeight) / 2)}px`);
    frame.style.setProperty('--chapter-story-top', `${Math.max(0, (imageHeight - storyHeight) / 2)}px`);
    frame.setAttribute('data-chapter-aligned', '');
  };

  const observer = new ResizeObserver(update);
  for (const element of [imageColumn, storyColumn, content]) {
    if (element) observer.observe(element);
  }
  desktop.addEventListener('change', update);
  details?.addEventListener('toggle', update);
  update();

  return () => {
    observer.disconnect();
    desktop.removeEventListener('change', update);
    details?.removeEventListener('toggle', update);
    reset();
  };
}
