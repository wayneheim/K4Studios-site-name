import { useEffect, useLayoutEffect, useState } from 'react';
import { resolvePrintSelection } from '../../lib/commerce/sharedProductGroup.mjs';

const useClientLayoutEffect = typeof window === 'undefined' ? useEffect : useLayoutEffect;
export function useSharedPrintSelection(group, currentImageId) {
  const [selection, setSelection] = useState({ status: 'pending' });
  useClientLayoutEffect(() => {
    if (!group) return;
    const update = () => setSelection(String(currentImageId).toLowerCase() === String(group.imageId).toLowerCase()
      ? resolvePrintSelection(window.location.href, group) : { status: 'ordinary' });
    update();
    window.addEventListener('popstate', update);
    window.addEventListener('k4:print-selection', update);
    return () => { window.removeEventListener('popstate', update); window.removeEventListener('k4:print-selection', update); };
  }, [group, currentImageId]);
  return selection;
}

export default function SharedPrintSelection({ selection }) {
  if (selection.status === 'ordinary') return null;
  if (selection.status === 'pending') return <div data-k4-print-pending>Loading selected print…</div>;
  return <aside data-k4-selected-print data-selection-status={selection.status} aria-live="polite"
    style={{ border: '1px solid #b6a58c', padding: '12px', margin: '12px auto', maxWidth: '900px', background: '#fbf8f1' }}>
    {selection.offer ? <>
      <strong>Selected print: {selection.offer.seriesLabel} · {selection.offer.size} · {selection.offer.finish}</strong>
      <div data-k4-selected-price>{new Intl.NumberFormat('en-US', { style: 'currency', currency: selection.offer.currency }).format(selection.offer.price)}</div>
      {selection.status === 'sold-out' && <p>This print option is sold out. No other option has been selected.</p>}
    </> : selection.status === 'released' ? <p>This photograph has graduated. <a href={selection.href}>Explore its named collection.</a></p>
      : <p>This print option is no longer available. No other product has been selected.</p>}
  </aside>;
}
