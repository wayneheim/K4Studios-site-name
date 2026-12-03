import { useLayoutEffect, useRef } from 'react';

// Each panel owns its pending form values. Register its current save callback
// so navigation can await those values without duplicating the write logic.
export function useNavigationSave(registry, details, pending, save) {
  const token = useRef(Symbol('navigation-save'));
  useLayoutEffect(() => {
    if (!registry || !pending) return;
    const id = token.current;
    registry.current.set(id, { ...details, save });
    return () => registry.current.delete(id);
  });
}
