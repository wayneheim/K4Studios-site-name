export function resolvePictureShowMode({ showMode, presentationMode = false } = {}) {
  if (['standard', 'booth', 'commercial-narration'].includes(showMode)) return showMode;
  return presentationMode === true ? 'booth' : 'standard';
}
