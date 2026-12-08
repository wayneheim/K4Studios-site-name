// Accept nominal one-pixel API rounding only after an authenticated refresh
// and a second byte-identical download. Never resize to match API metadata.
export function confirmedNominalDisplaySize(previous,fresh,actual,beforeHash,afterHash) {
 return fresh?.Watermarked===false && previous?.Url===fresh.Url &&
  previous.Width===fresh.Width && previous.Height===fresh.Height &&
  /^[a-f0-9]{64}$/.test(beforeHash||'') && beforeHash===afterHash &&
  [fresh.Width,fresh.Height,actual?.width,actual?.height].every(n=>Number.isInteger(n)&&n>0) &&
  Math.abs(actual.width-fresh.Width)<=1 && Math.abs(actual.height-fresh.Height)<=1;
}
