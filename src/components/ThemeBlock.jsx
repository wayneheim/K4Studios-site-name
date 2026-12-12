import { useState } from "react";
import "../styles/theme-block.css";
import { themes } from "@/data/themes/themes.mjs";
import { trackEvent } from "../utils/analytics";
import { getThemeWidgetThemes, getThemeWidgetUrl, getThemeGalleryPath, getThemeGalleryTone } from "../utils/themeLinks.mjs";
import { getThemeScope } from '../utils/themeModel.mjs';

/**
 * ThemeBlock - displays themes available for a gallery
 * Shows up to 5 themes initially, with "More..." to expand
 * ALL themes remain in DOM for SEO (hidden via CSS, not removed)
 * Theme JSON-LD is injected at the page level so mobile/desktop renders
 * do not duplicate the same ItemList.
 * 
 * @param {string} galleryKey - The gallery identifier (e.g., "/Galleries/Painterly-.../Western-Cowboy-Portraits")
 * @param {string[]} galleryPaths - Optional gallery entrances belonging to a zone outside its URL prefix.
 */
function galleryLabel(theme) {
  const path = getThemeGalleryPath(theme);
  const tone = getThemeGalleryTone(theme) === 'black-white' ? 'B/W' : 'Color';
  if (path.includes('/Native-Americans/NA-Narratives-')) return `Native American Narratives · ${tone}`;
  if (path.includes('/Native-Americans/NA-')) return `Native American Portraits · ${tone}`;
  if (path.includes('/Western-Cowboy-Portraits/')) return `Cowboy Portraits · ${tone}`;
  if (path.includes('/Western-Narratives/')) return `Western Narratives · ${tone}`;
  return path.split('/').slice(-2).join(' · ').replaceAll('-', ' ');
}

export default function ThemeBlock({ galleryKey, galleryPaths = [] }) {
  const [active, setActive] = useState(null);
  const [expanded, setExpanded] = useState(false);

  // How many to show before "More..."
  const VISIBLE_COUNT = 5;

  // A relocated theme can retain its place in an existing gallery's theme list.
  const galleryThemes = getThemeWidgetThemes(themes, galleryKey, { galleryPaths, includeGalleryThemes: true });
  const duplicateNames = new Set(galleryThemes.filter(theme => galleryThemes.some(other => other.slug !== theme.slug && other.name === theme.name)).map(theme => theme.name));

  if (!galleryThemes.length) return null;

  const needsExpansion = galleryThemes.length > VISIBLE_COUNT;
  const hiddenCount = galleryThemes.length - VISIBLE_COUNT;
  return (
      <aside
        aria-label="Featured themes"
        className="theme-block-wrapper"
        style={{ 
          marginBottom: "0.4rem", 
          position: "relative",
        }}
      >
      {/* --- THEME BOX --- */}
      <div 
        className="theme-block-box"
        style={{
          background: "#f9f7f5",
          border: "1px solid #e0d8d0",
          borderRadius: "8px",
          padding: "0.6rem 1rem 0.5rem",
          boxShadow: "0 2px 8px rgba(0,0,0,0.05)",
          textAlign: "center",
          fontFamily: "'Glegoo', serif",
        }}
      >
        <h3
          style={{
            fontSize: "0.75rem",
            letterSpacing: "0.1em",
            marginBottom: "0.4rem",
            paddingBottom: "0.4rem",
            borderBottom: "1px solid #d8d0c8",
            textTransform: "uppercase",
            color: "#786858",
            fontWeight: 600,
            fontFamily: "'Glegoo', serif",
            margin: 0,
          }}
        >
          Featured Themes
        </h3>

        {/* --- THEME GRID --- */}
        {/* ALL themes are in DOM for SEO - hidden ones use CSS visibility */}
        <div 
          className="theme-list-container"
          style={{ 
            display: "flex", 
            flexDirection: "column",
            gap: "0.35rem",
            alignItems: "center",
            marginTop: "0.5rem",
            // When expanded, enable scrolling with max-height
            ...(expanded ? {
              maxHeight: "140px",
              overflowY: "auto",
              scrollbarWidth: "thin",
              scrollbarColor: "#c4b8a8 transparent",
              paddingRight: "4px",
            } : {}),
          }}>
          {galleryThemes.map((t, index) => {
            const shared = getThemeScope(t) === 'shared';
            const duplicate = duplicateNames.has(t.name);
            // Build the theme URL - navigate to grid view with theme filter
            // Shows collection overview with theme name, description, and all images
            const themeUrl = getThemeWidgetUrl(t, { galleryKey, galleryPaths, useAllBrowser: true });
            
            // Determine if this theme should be visually hidden (but still in DOM for SEO)
            // When expanded, show all; when collapsed, hide after VISIBLE_COUNT
            const isHidden = !expanded && needsExpansion && index >= VISIBLE_COUNT;
            
            return (
              <a
                key={t.slug}
                data-theme-scope={getThemeScope(t)}
                data-theme-tone={getThemeGalleryTone(t)}
                data-active={active === t.slug ? 'true' : undefined}
                aria-label={shared ? `${t.name} — multi-gallery theme` : duplicate ? `${t.name} — ${galleryLabel(t)}` : undefined}
                href={themeUrl}
                onMouseEnter={() => setActive(t.slug)}
                onMouseLeave={() => setActive(null)}
                onClick={(e) => {
                  // Mobile tap-to-toggle: first tap shows description, second tap navigates
                  if ('ontouchstart' in window && active !== t.slug) {
                    e.preventDefault();
                    setActive(t.slug);
                  } else {
                    // Track theme click when actually navigating
                    trackEvent("theme_click", { theme: t.slug });
                  }
                }}
                style={{
                  cursor: "pointer",
                  textDecoration: active === t.slug ? "underline" : "none",
                  transition: "0.15s",
                  fontSize: "0.8rem",
                  fontFamily: "'Glegoo', serif",
                  // Hide visually but keep in DOM for SEO
                  ...(isHidden ? {
                    position: "absolute",
                    width: "1px",
                    height: "1px",
                    padding: 0,
                    margin: "-1px",
                    overflow: "hidden",
                    clip: "rect(0, 0, 0, 0)",
                    whiteSpace: "nowrap",
                    border: 0,
                  } : {}),
                }}
                // Add aria-hidden for hidden items (screen readers skip, but crawlers still see)
                aria-hidden={isHidden ? "true" : undefined}
                tabIndex={isHidden ? -1 : undefined}
              >
                {t.name}
              </a>
            );
          })}
          
          {/* "More..." / "Less" toggle button */}
          {needsExpansion && (
            <button
              onClick={() => setExpanded(!expanded)}
              style={{
                cursor: "pointer",
                color: "#6a8a6a",
                background: "none",
                border: "none",
                padding: 0,
                fontSize: "0.75rem",
                fontFamily: "'Glegoo', serif",
                fontStyle: "italic",
                marginTop: "0.15rem",
              }}
              onMouseEnter={(e) => e.target.style.textDecoration = "underline"}
              onMouseLeave={(e) => e.target.style.textDecoration = "none"}
            >
              {expanded ? "▲ Show Less" : `▼ More... (${hiddenCount})`}
            </button>
          )}
        </div>
      </div>

      {/* --- DESCRIPTION PANELS - All in DOM for SEO, visibility toggles on hover --- */}
      {galleryThemes.map((t) => (
        <div 
          key={`desc-${t.slug}`}
          style={{
            position: "absolute",
            bottom: "100%",
            left: "50%",
            transform: "translateX(-50%)",
            zIndex: 9999,
            pointerEvents: active === t.slug ? "auto" : "none",
            marginBottom: "0.5rem",
            padding: "0.6rem 0.85rem",
            background: "rgba(255, 255, 255, 0.92)",
            border: "2px solid #a89888",
            borderRadius: "8px",
            fontSize: "0.8rem",
            color: "#5a4c3d",
            lineHeight: 1.5,
            boxShadow: "0 6px 20px rgba(0,0,0,0.25), 0 2px 6px rgba(0,0,0,0.1)",
            minWidth: "200px",
            maxWidth: "260px",
            textAlign: "center",
            fontFamily: "'Glegoo', serif",
            backdropFilter: "blur(3px)",
            // Use visibility so content stays in DOM for crawlers
            visibility: active === t.slug ? "visible" : "hidden",
            opacity: active === t.slug ? 1 : 0,
            transition: "opacity 0.15s, visibility 0.15s",
          }}
        >
          <strong style={{ color: "#7a6a5a" }}>{t.name}</strong>
          <br />
          {t.description}
          {/* Mobile prompt - tap again to navigate */}
          <a
            href={getThemeWidgetUrl(t, { galleryKey, galleryPaths, useAllBrowser: true })}
            className="theme-tap-prompt"
            style={{
              display: "block",
              marginTop: "0.5rem",
              paddingTop: "0.4rem",
              borderTop: "1px solid #e8e0d8",
              fontSize: "0.7rem",
              color: "#6a8a6a",
              fontStyle: "italic",
              textDecoration: "none",
            }}
          >
            Tap to view theme →
          </a>
        </div>
      ))}
      </aside>
  );
}
