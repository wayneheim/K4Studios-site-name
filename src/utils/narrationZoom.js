// Browser-only motion. The media element owns the animation's playback state.
export function bindNarrationZoom(image, audio) {
  if (!image?.animate || !audio) return () => {};
  const view = image.ownerDocument.defaultView;
  const reducedMotion = view.matchMedia('(prefers-reduced-motion: reduce)');
  let animation = null;
  let brakingFrame = null;
  let source = '';
  const playbackRate = () => (audio.playbackRate || 1) / 6;

  const cancelBraking = () => {
    if (brakingFrame !== null) view.cancelAnimationFrame(brakingFrame);
    brakingFrame = null;
  };

  const play = () => {
    cancelBraking();
    if (reducedMotion.matches) {
      animation?.cancel();
      animation = null;
      return;
    }
    const nextSource = audio.currentSrc || audio.src;
    if (animation && source === nextSource && audio.currentTime > 0) {
      animation.playbackRate = playbackRate();
      animation.play();
      return;
    }
    // Keep a previously stopped image at its current scale when restarting.
    const initialTransform = view.getComputedStyle(image).transform;
    animation?.cancel();
    source = nextSource;
    const remaining = Number.isFinite(audio.duration) ? (audio.duration - audio.currentTime) * 1000 : 0;
    const duration = Math.max(27400, remaining);
    animation = image.animate([
      {transform: initialTransform, offset: 0, easing: 'ease-out'},
      {transform: 'scale(1.4)', offset: 8150 / duration, easing: 'ease-in-out'},
      {transform: 'scale(1)', offset: 1},
    ], {duration, fill: 'forwards'});
    animation.playbackRate = playbackRate();
  };

  const easeToStop = () => {
    if (!animation || animation.playState !== 'running' || brakingFrame !== null) return;
    const active = animation;
    const started = view.performance.now();
    const initialRate = active.playbackRate;
    const decelerate = (now) => {
      if (animation !== active) return;
      const progress = Math.min(1, (now - started) / 800);
      active.playbackRate = initialRate * (1 - progress);
      if (progress < 1) brakingFrame = view.requestAnimationFrame(decelerate);
      else {
        active.pause();
        active.playbackRate = playbackRate();
        brakingFrame = null;
      }
    };
    brakingFrame = view.requestAnimationFrame(decelerate);
  };

  const changeMotionPreference = () => {
    if (reducedMotion.matches) {
      cancelBraking();
      animation?.cancel();
      animation = null;
    } else if (!audio.paused && !audio.ended) play();
  };
  audio.addEventListener('playing', play);
  for (const event of ['pause', 'ended', 'waiting']) audio.addEventListener(event, easeToStop);
  reducedMotion.addEventListener('change', changeMotionPreference);
  if (!audio.paused && !audio.ended && audio.readyState >= 3) play();

  return () => {
    cancelBraking();
    animation?.cancel();
    audio.removeEventListener('playing', play);
    for (const event of ['pause', 'ended', 'waiting']) audio.removeEventListener(event, easeToStop);
    reducedMotion.removeEventListener('change', changeMotionPreference);
  };
}
