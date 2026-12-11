import { useEffect, useState } from "react";
import { createPortal } from "react-dom";
import { Play, X } from "lucide-react";
import "../styles/video-modal-cta.css";
import { emitActionPixel, trackEvent } from "../utils/analytics";

export default function VideoModalCta({
  youtubeId,
  label = "60 Seconds... Beyond the Frame",
  title = "Only Path Forward",
  kicker = "Final frame",
  compact = false,
}) {
  const [isOpen, setIsOpen] = useState(false);
  const [canUsePortal, setCanUsePortal] = useState(false);

  useEffect(() => {
    setCanUsePortal(true);
  }, []);

  useEffect(() => {
    if (!isOpen) return undefined;

    const handleKeyDown = (event) => {
      if (event.key === "Escape") setIsOpen(false);
    };

    document.body.style.overflow = "hidden";
    window.addEventListener("keydown", handleKeyDown);

    return () => {
      document.body.style.overflow = "";
      window.removeEventListener("keydown", handleKeyDown);
    };
  }, [isOpen]);

  if (!youtubeId) return null;

  const embedSrc = `https://www.youtube-nocookie.com/embed/${youtubeId}?autoplay=1&rel=0&modestbranding=1`;
  const labelParts = compact ? label.split(":") : [];
  const handleOpen = () => {
    const pageType = window.location.pathname === "/" ? "landing" : "other";
    const context = {
      galleryId: "frontier-story-widget",
      pageType,
      trigger: compact ? "compact_video_cta_open" : "video_cta_open",
      sourceLayer: "frontier_story_video_widget_click_pixel_v1",
    };

    trackEvent("frontier_story_video_widget_click", context);
    emitActionPixel("frontier_story_video_widget_click", null, context);
    setIsOpen(true);
  };

  return (
    <div className={`narrative-video-cta-shell${compact ? " narrative-video-cta-shell--compact" : ""}`}>
      {!compact && <span className="narrative-video-cta-kicker narrative-video-cta-kicker--outer">{kicker}</span>}
      <button type="button" className="narrative-video-cta" onClick={handleOpen}>
        {compact && <span className="narrative-video-cta-kicker narrative-video-cta-kicker--inset">{kicker}</span>}
        <span className="narrative-video-cta-title-row">
          <span className="narrative-video-cta-icon" aria-hidden="true">
            <Play />
          </span>
          <span className="narrative-video-cta-copy">
            <span className="narrative-video-cta-title">
              {compact && labelParts.length > 1 ? (
                <>
                  {labelParts[0]}:
                  <br />
                  {labelParts.slice(1).join(":").trim()}
                </>
              ) : label}
            </span>
          </span>
        </span>
      </button>

      {isOpen && canUsePortal && createPortal(
        <div className="narrative-video-modal" role="dialog" aria-modal="true" aria-label={title}>
          <button
            type="button"
            className="narrative-video-backdrop"
            aria-label="Close video"
            onClick={() => setIsOpen(false)}
          />
          <div className="narrative-video-window">
            <button
              type="button"
              className="narrative-video-close"
              aria-label="Close video"
              onClick={() => setIsOpen(false)}
            >
              <X aria-hidden="true" />
            </button>
            <iframe
              src={embedSrc}
              title={title}
              allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture; web-share"
              allowFullScreen
            />
          </div>
        </div>,
        document.body
      )}
    </div>
  );
}
