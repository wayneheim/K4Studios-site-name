/**
 * HomeCarousel - A CLS-safe carousel component for the homepage.
 * 
 * This component reads from pre-generated static pools (public/carouselPools.json)
 * and selects images randomly at runtime. This avoids:
 * 
 * 1. SSR/hydration mismatch (no import.meta.glob at runtime)
 * 2. CLS issues (fixed-height container, client-only rendering)
 * 3. #418 React hydration errors (client:only="react" in Astro)
 * 
 * Selection strategy:
 * - Open with random Western, fixed Lenore, random Western
 * - Resume other/Western alternation from position four
 * - Alternate with three different collection pools for variety
 * - Use session storage to avoid showing same images on navigation
 */

import { useEffect, useRef, useState } from "react";
import "../styles/ImageBar2.css";
import { getSemanticImageUrl } from "../utils/imageProxy.js";

// ✅ Proxy URL helper - never expose SmugMug URLs to crawlers
const getGalleryPathFromImageHref = (href = "") => String(href || "").replace(/\/i-[a-zA-Z0-9-]+\/?$/, "");
const getCarouselImageSrc = (image, size = "m") =>
  image?.id ? getSemanticImageUrl(image, { galleryPath: image.galleryPath || getGalleryPathFromImageHref(image.href) }, size) : "";

// Fisher-Yates shuffle
function shuffle(arr) {
  const a = [...arr];
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

function trackHomeHeroNavigation(href, imageId) {
  if (typeof window === 'undefined' || typeof window.k4ShouldSuppressAnalytics === 'function' && window.k4ShouldSuppressAnalytics()) {
    return;
  }

  const galleryId = href ? href.replace(/\/i-[^/]+$/, '') : null;

  if (typeof window.k4track === 'function') {
    window.k4track('gallery_hero_click', {
      galleryId,
      imageId,
      pageType: 'landing',
      sourceLayer: 'home_carousel_image_click'
    });
  }

  if (typeof window.k4emitActionPixel === 'function') {
    window.k4emitActionPixel('gallery_hero_click', imageId, {
      galleryId,
      pageType: 'landing',
      sourceLayer: 'home_carousel_image_click'
    });
  }
}

function shouldBypassTrackedNavigation(event) {
  return !event || event.defaultPrevented || event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey;
}

function handleTrackedNavigation(event, href, tracker) {
  if (!href || typeof window === 'undefined') return;

  if (shouldBypassTrackedNavigation(event)) {
    tracker();
    return;
  }

  event.preventDefault();
  tracker();
  window.setTimeout(() => {
    window.location.assign(href);
  }, 80);
}

// Pick N random items from an array
function pickRandom(arr, n) {
  return shuffle(arr).slice(0, n);
}

function getImageAltText(image) {
  if (image?.alt && String(image.alt).trim()) return String(image.alt).trim();
  if (image?.title && String(image.title).trim()) return String(image.title).trim();
  if (image?.description && String(image.description).trim()) {
    return String(image.description).replace(/\s+/g, " ").trim();
  }
  return "Fine art photography by Wayne Heim";
}

// Select carousel slides from pools with variety
// Keep the Western/other pairs; position two is an explicit opening override.
function selectSlides(pools, openingOverride) {
  const slides = [];
  const usedIds = new Set(openingOverride?.id ? [openingOverride.id] : []);
  
  // Get recently used IDs from session storage to avoid repetition
  let recentlyUsed = [];
  try {
    const stored = sessionStorage.getItem('carouselRecentIds');
    if (stored) recentlyUsed = JSON.parse(stored);
  } catch (e) { /* ignore */ }
  
  // Helper to pick from a pool
  const pickFromPool = (pool) => {
    if (!pool?.length) return null;
    let available = pool.filter(img => !usedIds.has(img.id) && !recentlyUsed.includes(img.id));
    if (available.length === 0) available = pool.filter(img => !usedIds.has(img.id));
    if (available.length === 0) return null;
    const pick = pickRandom(available, 1)[0];
    usedIds.add(pick.id);
    return pick;
  };
  
  // Shuffle the other collections so each pair draws from a different pool.
  const allPoolNames = shuffle([
    'painterlyLandscapes',
    'traditionalLandscapes', 
    'civilWar',
    'traditionalTransportation',
    'wwii',
    'painterlyTransportation',
    'roaring20s',
    'traditionalOther'
  ]);
  
  for (const poolName of allPoolNames) {
    const other = pickFromPool(pools[poolName]);
    if (!other) continue;
    // The opening trio is specifically cowboy work; Native American guest
    // frames remain eligible for the later Western rotation.
    const westernPool = slides.length < 3
      ? pools.westernCowboy?.filter(image => image.subject !== 'native')
      : pools.westernCowboy;
    const western = pickFromPool(westernPool);
    if (!western) break;

    // Add complete pairs so a sparse pool cannot shift the alternating order.
    for (const pick of [western, other]) {
      const isHero = slides.length === 0;
      const heroSrc = isHero ? getCarouselImageSrc(pick, 'm') : undefined;
      slides.push({
        ...pick,
        ...(isHero ? { src: heroSrc, srcM: heroSrc } : {}),
        fetchpriority: isHero ? 'high' : undefined,
        loading: isHero ? undefined : 'lazy',
        className: `k4-home-carousel-img k4-home-carousel-img--${slides.length + 1}${isHero ? ' loaded' : ''}`
      });
    }
    if (slides.length === 6) break;
  }
  
  // The fixed opening image bypasses recent-history filtering and cannot also
  // be selected for either random Western slot. Later pairs retain their order.
  if (openingOverride?.id && slides.length >= 2) {
    slides[1] = {
      ...openingOverride,
      loading: 'lazy',
      className: 'k4-home-carousel-img k4-home-carousel-img--2',
    };
  }

  // Save used IDs to session storage for next page load variety
  try {
    const newRecent = slides.map(s => s.id).slice(0, 12);
    sessionStorage.setItem('carouselRecentIds', JSON.stringify(newRecent));
  } catch (e) { /* ignore */ }
  
  return slides;
}

export default function HomeCarousel() {
  const trackRef = useRef(null);
  const [slides, setSlides] = useState([]);
  const [show, setShow] = useState(false);
  const [fullSize, setFullSize] = useState(false);
  const [duplicated, setDuplicated] = useState(false);

  useEffect(() => {
    // Fetch the pre-generated pools
    fetch('/carouselPools.json')
      .then(res => res.json())
      .then(data => {
        const selected = selectSlides(data.pools, data.openingOverride);
        setSlides(selected);
        
        // Mark as ready for duplication (infinite scroll effect)
        if (selected.length > 0) {
          setDuplicated(true);
        }
      })
      .catch(err => {
        console.error('Failed to load carousel pools:', err);
      });

    // Appear animation (after a tiny delay for paint)
    const fadeTimer = setTimeout(() => setShow(true), 30);
    
    // Scale up after hero animation
    const scaleTimer = setTimeout(() => setFullSize(true), 1950);

    return () => {
      clearTimeout(fadeTimer);
      clearTimeout(scaleTimer);
    };
  }, []);

  if (!slides.length) {
    // Return a placeholder with same dimensions to prevent CLS
    return (
      <section
        className="carousel"
        aria-label="Fine-Art Photography Carousel"
        role="region"
        style={{ minHeight: '200px' }}
      >
        <div className="carousel-track" />
      </section>
    );
  }

  // Double slides for infinite scroll effect
  const displaySlides = duplicated ? [...slides, ...slides] : slides;

  return (
    <section
      className={
        "carousel carousel-fade" +
        (show ? " carousel-fadein" : "") +
        (fullSize ? " carousel-fullsize carousel-ready" : "")
      }
      aria-label="Fine-Art Photography Carousel"
      role="region"
      itemScope
      itemType="https://schema.org/ImageGallery"
    >
      <meta itemProp="name" content="Fine Art Gallery Carousel" />
      <meta itemProp="creator" content="K4 Studios" />
      <div className="carousel-track" ref={trackRef}>
        {displaySlides.map((s, i) => {
          const isDuplicate = duplicated && i >= slides.length;
          const altText = getImageAltText(s);
          return (
          <figure
            className="carousel-slide"
            key={`slide-${i}`}
            itemScope
            itemType="https://schema.org/ImageObject"
            aria-hidden={isDuplicate ? "true" : undefined}
          >
            <a href={s.href} title={isDuplicate ? undefined : altText} aria-label={isDuplicate ? undefined : altText} tabIndex={isDuplicate ? -1 : undefined} onClick={isDuplicate ? undefined : (event) => handleTrackedNavigation(event, s.href, () => trackHomeHeroNavigation(s.href, s.id || null))}>
              <img
                src={s.id ? getCarouselImageSrc(s, 'm') : (s.srcM || s.srcL || s.src)}
                data-k4-fallback-src={s.id ? getCarouselImageSrc(s, 'l') : s.srcL}
                alt={altText}
                itemProp="contentUrl"
                loading={s.loading}
                fetchpriority={s.fetchpriority}
                width={s.width || undefined}
                height={s.height || undefined}
                decoding={s.loading === 'lazy' ? 'async' : 'auto'}
              />
            </a>
            <figcaption itemProp="description">{s.description}</figcaption>
          </figure>
          );
        })}
      </div>
    </section>
  );
}
