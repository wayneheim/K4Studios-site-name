import { useState, useEffect, useCallback, useRef } from "react";
import { motion } from "framer-motion";
import "../styles/galleryinfo.css";
import ThemeBlock from "./ThemeBlock.jsx";
import { themes } from "@/data/themes/themes.mjs";
import { getThemeWidgetThemes } from "../utils/themeLinks.mjs";
import { getSemanticImageUrl } from "../utils/imageProxy";
import { trackEvent, emitActionPixel } from "../utils/analytics";
import { getGalleryDoorwayLink } from "../data/galleryDoorwayLinks.js";

/* ---------------------------------------------------------
   Check if gallery has matching themes
--------------------------------------------------------- */
function hasThemesForGallery(galleryKey) {
  return getThemeWidgetThemes(themes, galleryKey, {includeGalleryThemes: true}).length > 0;
}

/* ---------------------------------------------------------
   Pick first valid image
--------------------------------------------------------- */
export function pickGalleryIntroImages(arr) {
  const visible = (arr || [])
    .filter(
      (img) =>
        img &&
        img.id &&
        img.id !== "i-k4studios" &&
        ['show', 'normal'].includes(String(img.visibility ?? '').trim().toLowerCase())
    );
  const first = visible
    .filter((img) => img.sortOrder !== -1)
    .sort(
      (a, b) =>
        (a.sortOrder ?? Infinity) - (b.sortOrder ?? Infinity)
    )[0];
  const hero = first || visible[0];
  return {
    lowestSortImage: first ? { id: first.id, story: first.story } : null,
    heroImage: hero ? { id: hero.id, title: hero.title, alt: hero.alt, filenameSlug: hero.filenameSlug } : null,
  };
}

/* ---------------------------------------------------------
   Component
--------------------------------------------------------- */
export default function GalleryInfo({
  entranceData,
  introImages,
  galleryKey = "",
  path = "",
  isLandingPage = false,
}) {
  // Use state for browser-only values to avoid hydration mismatch
  const [clientPath, setClientPath] = useState("");
  
  useEffect(() => {
    if (!path && !entranceData?.galleryPath && !galleryKey) {
      setClientPath(window.location.pathname);
    }
  }, [path, entranceData?.galleryPath, galleryKey]);
  
  // galleryKey takes precedence (new architecture - passed as serializable string)
  // Then explicit path, then entranceData.galleryPath, then URL fallback (legacy)
  const baseHref = galleryKey || path || entranceData?.galleryPath || clientPath;
  const trimmedBase = baseHref.replace(/\/$/, "");
  const galleryDoorwayLink = getGalleryDoorwayLink(trimmedBase);

  const { lowestSortImage, heroImage } = introImages || {};
  const heroCaption = heroImage?.title || entranceData?.image?.caption || "";
  const heroFallbackSrc = heroImage?.id ? getSemanticImageUrl(heroImage, { galleryPath: trimmedBase }) : "";

  // "Explore the Gallery" always goes to first image in gallery
  const exploreHref =
    lowestSortImage?.id && trimmedBase
      ? `${trimmedBase}/${lowestSortImage.id}`
      : "#";
  
  // Hero image click goes to that specific image
  const heroImageHref =
    heroImage?.id && trimmedBase
      ? `${trimmedBase}/${heroImage.id}`
      : exploreHref;

  const handleHeroImageClick = () => {
    const heroId = heroImage?.id || null;
    trackEvent("gallery_hero_click", {
      imageId: heroId,
      galleryId: trimmedBase || null,
      pageType: "gallery",
      trigger: "gallery_landing_hero"
    });
    emitActionPixel("gallery_hero_click", heroId, {
      galleryId: trimmedBase || null,
      sourceLayer: "gallery_hero_click_pixel_v1",
      pageType: "gallery",
      trigger: "gallery_landing_hero"
    });
  };

  // Track hero image loaded state for graceful fade-in
  const [heroLoaded, setHeroLoaded] = useState(false);
  const previousHeroIdRef = useRef(heroImage?.id || null);

  // Reset loaded state only when the hero actually changes after mount.
  // On first render the image may already be complete because it was preloaded,
  // and resetting here would leave the hero permanently transparent.
  useEffect(() => {
    if (previousHeroIdRef.current !== heroImage?.id) {
      previousHeroIdRef.current = heroImage?.id || null;
      setHeroLoaded(false);
    }
  }, [heroImage?.id]);

  const applyHeroFallback = useCallback((node) => {
    if (!node || !heroFallbackSrc || node.dataset.fallbackApplied === "true") {
      return false;
    }

    const currentSrc = node.getAttribute("src") || node.currentSrc || "";
    if (currentSrc === heroFallbackSrc) {
      return false;
    }

    node.dataset.fallbackApplied = "true";
    node.src = heroFallbackSrc;
    return true;
  }, [heroFallbackSrc]);

  const handleHeroImageLoad = useCallback(() => {
    setHeroLoaded(true);
  }, []);

  const handleHeroImageError = useCallback((event) => {
    const swappedToFallback = applyHeroFallback(event.currentTarget);
    if (!swappedToFallback) {
      setHeroLoaded(true);
    }
  }, [applyHeroFallback]);

  // Ref callback: catches images that completed before React attached handlers,
  // including already-failed localhost proxy requests.
  const heroImgRef = useCallback((node) => {
    if (!node || !node.complete) {
      return;
    }

    if (node.naturalWidth > 0) {
      setHeroLoaded(true);
      return;
    }

    const swappedToFallback = applyHeroFallback(node);
    if (!swappedToFallback) {
      setHeroLoaded(true);
    }
  }, [applyHeroFallback]);

  // JS-verified gallery view: fires once per gallery per session
  // This is the ONLY gallery tracking signal — bots never reach here
  useEffect(() => {
    if (!trimmedBase) return;
    const gallerySlug = trimmedBase.replace(/^\/Galleries\//, '').replace(/^\/Other\//, '');
    trackEvent('gallery_view', { galleryId: gallerySlug, pageType: 'gallery' });
  }, [trimmedBase]);

  return (
    <>
      <section
        className="intro-wrapper"
        style={{ zIndex: 50, position: "relative" }}
      >
        <motion.div
          className="intro-text"
          initial={{ opacity: 0, x: -40 }}
          animate={{ opacity: 1, x: 0 }}
          transition={{ duration: 1.2, delay: 0 }}
        >
          <div
            className="gallery-intro-description"
              dangerouslySetInnerHTML={{
                __html: entranceData?.description || lowestSortImage?.story || "",
              }}
          />
          {!!entranceData?.details && (
            <details style={{ marginTop: "0.75rem" }}>
              <summary>
                <span className="arrow-icon">▶</span> More
                about this gallery
              </summary>
              <div 
                className="mt-2 text-base"
                dangerouslySetInnerHTML={{ __html: entranceData.details }}
              />
              {galleryDoorwayLink && (
                <a
                  href={galleryDoorwayLink.href}
                  className="gallery-doorway-link"
                  onClick={() => {
                    trackEvent("gallery_doorway_click", {
                      galleryId: trimmedBase || null,
                      pageType: "gallery",
                      trigger: "more_about_gallery_closing_link",
                      doorwayHref: galleryDoorwayLink.href,
                      doorwayTheme: galleryDoorwayLink.theme,
                    });
                    emitActionPixel("gallery_doorway_click", null, {
                      galleryId: trimmedBase || null,
                      sourceLayer: "gallery_doorway_click_pixel_v1",
                      pageType: "gallery",
                      trigger: "more_about_gallery_closing_link",
                    });
                  }}
                  style={{
                    display: "block",
                    marginTop: "1rem",
                    paddingTop: "0.75rem",
                    borderTop: "1px dashed rgba(200, 190, 180, 0.4)",
                    fontSize: "0.82rem",
                    color: "#7b1e1e",
                    textDecoration: "none",
                    fontFamily: "'Glegoo', serif",
                    textAlign: "left",
                  }}
                >
                  {galleryDoorwayLink.label}
                </a>
              )}
            </details>
          )}
        </motion.div>

        <motion.div
          className="intro-image"
          style={{ zIndex: 50, position: "relative", overflow: "visible" }}
          initial={{ opacity: 0, x: 50 }}
          animate={{ opacity: 1, x: 0 }}
          transition={{
            duration: 1.2,
            ease: [0.33, 1, 0.68, 1],
          }}
        >
          {/* Mobile: Image with accordion ThemeBlock below */}
          <div className="mobile-image-section">
            {heroImage && (
              <a
                href={heroImageHref}
                className="mobile-sample-image"
                style={{
                  textDecoration: 'none',
                  color: 'inherit',
                  display: 'block',
                  cursor: 'pointer'
                }}
                aria-label="Explore the gallery"
                onClick={handleHeroImageClick}
              >
                <figure style={{ position: 'relative', minHeight: '200px' }}>
                  {/* Placeholder skeleton while loading */}
                  {!heroLoaded && (
                    <div
                      style={{
                        position: 'absolute',
                        inset: 0,
                        background: 'linear-gradient(135deg, #f5f0e8 0%, #e8e0d5 100%)',
                        borderRadius: '9px',
                        animation: 'heroShimmer 1.5s ease-in-out infinite',
                      }}
                    />
                  )}
                  <img
                    ref={heroImgRef}
                    src={getSemanticImageUrl(heroImage, { galleryPath: trimmedBase })}
                    alt={heroImage.alt || heroImage.title || "Gallery preview"}
                    data-fallback-src={heroFallbackSrc || undefined}
                    onLoad={handleHeroImageLoad}
                    onError={handleHeroImageError}
                    style={{
                      maxWidth: "100%",
                      borderRadius: "9px",
                      boxShadow: "0 8px 32px #0002",
                      border: "2px solid #ddd",
                      opacity: heroLoaded ? 1 : 0,
                      transition: 'opacity 0.5s ease-in-out',
                    }}
                  />
                  {heroCaption && <figcaption>{heroCaption}</figcaption>}
                </figure>
              </a>
            )}
            {/* Mobile and desktop theme blocks are intentionally separate.
                Mobile needs accordion/tap behavior; desktop needs an always-visible hover panel. */}
            {/* Mobile: Accordion-style ThemeBlock - only show if themes exist */}
            {hasThemesForGallery(trimmedBase) && (
              <details className="mobile-themes-accordion">
                <summary>
                  <span className="accordion-arrow">▼</span> Featured Themes
                </summary>
                <div className="themes-content">
                  <ThemeBlock galleryKey={trimmedBase} />
                </div>
              </details>
            )}
          </div>

          {/* Desktop: Image first, then ThemeBlock below */}
          {heroImage && (
            <a
              href={heroImageHref}
              className="desktop-sample-image"
              style={{
                textDecoration: 'none',
                color: 'inherit',
                display: 'block',
                cursor: 'pointer',
                marginBottom: '0.75rem'
              }}
              aria-label="View this image"
              onClick={handleHeroImageClick}
              onMouseEnter={() => {
                // Trigger glow effect on explore button
                const exploreButton = document.querySelector('.explore-section');
                if (exploreButton) {
                  exploreButton.classList.add('image-hover-glow');
                }
              }}
              onMouseLeave={() => {
                // Remove glow effect from explore button
                const exploreButton = document.querySelector('.explore-section');
                if (exploreButton) {
                  exploreButton.classList.remove('image-hover-glow');
                }
              }}
            >
              <figure style={{ position: 'relative', minHeight: '280px' }}>
                {/* Placeholder skeleton while loading */}
                {!heroLoaded && (
                  <div
                    style={{
                      position: 'absolute',
                      top: 0,
                      left: 0,
                      right: 0,
                      bottom: 0,
                      background: 'linear-gradient(135deg, #f5f0e8 0%, #e8e0d5 100%)',
                      borderRadius: '9px',
                      animation: 'heroShimmer 1.5s ease-in-out infinite',
                    }}
                  />
                )}
                <img
                  ref={heroImgRef}
                  src={getSemanticImageUrl(heroImage, { galleryPath: trimmedBase })}
                  alt={heroImage.alt || heroImage.title || "Gallery preview"}
                  data-fallback-src={heroFallbackSrc || undefined}
                  onLoad={handleHeroImageLoad}
                  onError={handleHeroImageError}
                  style={{
                    maxWidth: "100%",
                    borderRadius: "9px",
                    boxShadow: heroLoaded ? "0 8px 32px #0002" : "none",
                    border: "2px solid #ddd",
                    opacity: heroLoaded ? 1 : 0,
                    transition: "opacity 0.5s ease-in-out, box-shadow 0.3s ease",
                  }}
                  onMouseEnter={(e) => {
                    if (heroLoaded) {
                      e.target.style.boxShadow = '0 0 0 2px rgba(255, 255, 255, 0.85), 0 4px 15px 4px rgba(134, 134, 134, 0.85)';
                    }
                  }}
                  onMouseLeave={(e) => {
                    if (heroLoaded) {
                      e.target.style.boxShadow = '0 8px 32px #0002';
                    }
                  }}
                />
                {heroCaption && <figcaption>{heroCaption}</figcaption>}
              </figure>
            </a>
          )}

          {/* Desktop: ThemeBlock below image */}
          <div className="theme-block-desktop">
            <ThemeBlock galleryKey={trimmedBase} />
          </div>
        </motion.div>
      </section>

      {lowestSortImage && lowestSortImage.id ? (
        <motion.a
          href={exploreHref}
          className="explore-section explore-button"
          initial={{ opacity: 0, y: 30 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{
            duration: 1.2,
            delay: 0,
            ease: [0.33, 1, 0.68, 1],
          }}
          style={{
            display: "block",
            textDecoration: "none",
            color: "inherit",
          }}
          onClick={() => {
            trackEvent("gallery_explore_click", {
              galleryId: trimmedBase || null,
              pageType: "gallery",
              trigger: "explore_the_gallery"
            });
            emitActionPixel("gallery_explore_click", lowestSortImage?.id || null, {
              galleryId: trimmedBase || null,
              sourceLayer: "gallery_explore_click_pixel_v1",
              pageType: "gallery",
              trigger: "explore_the_gallery"
            });
          }}
        >
          Explore the Gallery
          <span
            style={{
              fontSize: "1.8rem",
              verticalAlign: "middle",
            }}
          >
            →
          </span>
          <div className="landing-divider">
            <span style={{ fontSize: "1.5rem" }}>◆</span>
          </div>
          <div className="gallery-enter-label">Enter</div>
        </motion.a>
      ) : null}
    </>
  );
}
