// src/middleware.ts
import type { MiddlewareHandler } from "astro";
import imageIdMap from "@/data/imageIdMap.json";
import schemaDescriptionSyncPages from "@/data/seo/schemaDescriptionSyncPages.json";
import { syncPageSchemaDescriptions } from "@/utils/syncPageSchemaDescriptions.mjs";
import doorwayDescriptionSyncPages from "@/data/seo/doorwayDescriptionSyncPages.json";
import { syncDoorwayDescriptionLayers } from "@/utils/syncDoorwayDescriptionLayers.mjs";

const staticPageModules = import.meta.glob("/src/pages/**/*.astro");

// Type assertion for the imageIdMap
const imageMap = imageIdMap as Record<string, string[]>;
const SMUGMUG_IMAGE_HOST = ["photos", "smugmug", "com"].join(".");
const LEGACY_PHOTO_SHOOTS_PREFIX = ["", "Other", "Photo-Shoots", ""].join("/");
const LEGACY_PHOTO_SHOOTS_THEMES_PREFIX = ["", "Other", "Photo-Shoots-and-Themes", ""].join("/");

let imageMapLower: Record<string, { canonicalId: string; paths: string[] }> | null = null;

let knownGalleryPathsLower: Set<string> | null = null;
let staticRouteMapLower: Record<string, string> | null = null;

function normalizePath(pathname: string): string {
  if (!pathname) return "";
  const trimmed = String(pathname).trim();
  if (!trimmed) return "";
  return trimmed.length > 1 ? trimmed.replace(/\/+$/g, "") : trimmed;
}

function getParentGalleryPath(pathname: string): string {
  const normalized = normalizePath(pathname);
  return normalized.replace(/\/[iI]-[A-Za-z0-9-]+\/?$/, "");
}

function hasMatchingGalleryPath(requestedPath: string, candidates: string[]): boolean {
  const requestedGalleryPath = normalizePath(getParentGalleryPath(requestedPath)).toLowerCase();
  if (!requestedGalleryPath) return false;

  return candidates.some((candidate) => normalizePath(String(candidate || '')).toLowerCase() === requestedGalleryPath);
}

function getKnownGalleryPathsLower(): Set<string> {
  if (knownGalleryPathsLower) return knownGalleryPathsLower;

  const paths = new Set<string>();

  for (const rawValue of Object.values(imageMap)) {
    const values = Array.isArray(rawValue) ? rawValue : [rawValue];
    for (const value of values) {
      const normalized = normalizePath(String(value || "")).toLowerCase();
      if (normalized) paths.add(normalized);
    }
  }

  knownGalleryPathsLower = paths;
  return knownGalleryPathsLower;
}

function getStaticRoutePath(pageFile: string): string {
  const normalizedFile = String(pageFile || "").replace(/^\/src\/pages/i, "");
  if (!normalizedFile.endsWith(".astro")) return "";
  if (normalizedFile.includes("/[") || normalizedFile.startsWith("[")) return "";

  let routePath = normalizedFile.replace(/\.astro$/i, "");
  routePath = routePath.replace(/\/index$/i, "/");

  if (!routePath.startsWith("/")) {
    routePath = `/${routePath}`;
  }

  return normalizePath(routePath);
}

function getStaticRouteMapLower(): Record<string, string> {
  if (staticRouteMapLower) return staticRouteMapLower;

  const routes: Record<string, string> = {};

  for (const pageFile of Object.keys(staticPageModules)) {
    const canonicalPath = getStaticRoutePath(pageFile);
    if (!canonicalPath) continue;

    routes[canonicalPath.toLowerCase()] = canonicalPath;
  }

  staticRouteMapLower = routes;
  return staticRouteMapLower;
}

function getCanonicalStaticRoute(pathname: string): string {
  const normalizedPath = normalizePath(pathname).toLowerCase();
  if (!normalizedPath) return "";

  return getStaticRouteMapLower()[normalizedPath] || "";
}

function getImageMapLower(): Record<string, { canonicalId: string; paths: string[] }> {
  if (imageMapLower) return imageMapLower;

  const lower: Record<string, { canonicalId: string; paths: string[] }> = {};
  for (const [id, rawPaths] of Object.entries(imageMap)) {
    const key = String(id || '').toLowerCase();
    const values = Array.isArray(rawPaths) ? rawPaths : [rawPaths as unknown as string];
    const normalizedPaths = values
      .map((p) => normalizePath(String(p || '')))
      .filter(Boolean);
    lower[key] = {
      canonicalId: id,
      paths: normalizedPaths,
    };
  }

  imageMapLower = lower;
  return lower;
}

function pickCanonicalGalleryPath(requestedPath: string, candidates: string[]): string {
  if (!Array.isArray(candidates) || candidates.length === 0) return '';
  if (candidates.length === 1) return candidates[0];

  const requestedLower = String(requestedPath || '').toLowerCase();

  const matchedByType = candidates.find((candidate) => {
    const c = String(candidate || '').toLowerCase();
    if (requestedLower.includes('/painterly-fine-art-photography/') && c.includes('/painterly-fine-art-photography/')) {
      return true;
    }
    if (
      requestedLower.includes('/fine-art-photography/') &&
      !requestedLower.includes('/painterly-fine-art-photography/') &&
      c.includes('/fine-art-photography/') &&
      !c.includes('/painterly-fine-art-photography/')
    ) {
      return true;
    }
    return false;
  });
  if (matchedByType) return matchedByType;

  const painterlyPreferred = candidates.find((candidate) =>
    String(candidate || '').toLowerCase().includes('/painterly-fine-art-photography/')
  );
  return painterlyPreferred || candidates[0];
}

function isWhitelistedGalleryParent(pathname: string): boolean {
  const parentLower = normalizePath(getParentGalleryPath(pathname)).toLowerCase();
  if (!parentLower) return false;

  const knownPaths = getKnownGalleryPathsLower();
  if (knownPaths.has(parentLower)) return true;

  if (parentLower.endsWith("/gallery")) {
    return knownPaths.has(parentLower.slice(0, -"/gallery".length));
  }

  return knownPaths.has(`${parentLower}/gallery`);
}

function normalizeK4HostInSchemaContent(content: string): string {
  if (!content || typeof content !== "string") return content;
  return content
    .replace(/https?:\/\/(?:www\.)?k4studios\.com/gi, "https://www.k4studios.com")
    .replace(/https%3A%2F%2F(?:www\.)?k4studios\.com/gi, "https%3A%2F%2Fwww.k4studios.com")
    .replace(/https?:\\\/\\\/(?:www\.)?k4studios\.com/gi, "https:\\/\\/www.k4studios.com");
}

async function createCustom404Response(context: Parameters<MiddlewareHandler>[0], reason = "custom-404"): Promise<Response> {
  const headers = new Headers({
    "Cache-Control": "public, max-age=86400",
    "X-Robots-Tag": "noindex, nofollow",
    "X-K4-404": reason,
  });

  try {
    const notFoundUrl = new URL("/404", context.url);
    const pageResponse = await fetch(notFoundUrl.toString(), {
      headers: { Accept: "text/html" },
    });

    if (pageResponse.ok || pageResponse.status === 404) {
      const contentType = pageResponse.headers.get("Content-Type");
      headers.set("Content-Type", contentType || "text/html; charset=utf-8");

      return new Response(pageResponse.body, {
        status: 404,
        headers,
      });
    }
  } catch {
    // Fall through to a minimal crawl-safe 404 if the branded page cannot load.
  }

  headers.set("Content-Type", "text/html; charset=utf-8");
  return new Response(
    "<!DOCTYPE html><html lang=\"en\"><head><meta charset=\"utf-8\"><meta name=\"robots\" content=\"noindex, nofollow\"><title>Not Found</title></head><body><h1>404 Not Found</h1></body></html>",
    {
      status: 404,
      headers,
    },
  );
}

function stripNestedTags(html: string): { cleaned: string; changed: boolean } {
  let changed = false;

  // ✅ Allow only the first <html>
  let seenHtml = false;
  html = html.replace(/<html\b[^>]*>/gi, (m) => {
    if (seenHtml) {
      changed = true;
      return "";
    }
    seenHtml = true;
    return m;
  });
  html = html.replace(/<\/html>/gi, (m, offset, str) => {
    if (str.lastIndexOf("</html>") !== offset) {
      changed = true;
      return "";
    }
    return m;
  });

  // ✅ Allow only the first <head>
  let seenHead = false;
  // The word boundary is essential: without it, <header> is mistaken for
  // another <head> and its opening tag is removed from production HTML.
  html = html.replace(/<head\b[^>]*>/gi, (m) => {
    if (seenHead) {
      changed = true;
      return "";
    }
    seenHead = true;
    return m;
  });
  html = html.replace(/<\/head>/gi, (m, offset, str) => {
    if (str.indexOf("</head>") !== offset) {
      changed = true;
      return "";
    }
    return m;
  });

  // ✅ Allow only the first <body>
  let seenBody = false;
  html = html.replace(/<body\b[^>]*>/gi, (m) => {
    if (seenBody) {
      changed = true;
      return "";
    }
    seenBody = true;
    return m;
  });
  html = html.replace(/<\/body>/gi, (m, offset, str) => {
    if (str.lastIndexOf("</body>") !== offset) {
      changed = true;
      return "";
    }
    return m;
  });

  // 🚨 Strip <title> and <meta> inside body, but preserve CSS assets by moving
  // body-level <link> and <style> tags into <head>.
  const bodyLinks: string[] = [];
  const bodyStyles: string[] = [];
  html = html.replace(/<body\b[\s\S]*?<\/body>/gi, (bodyBlock) => {
    const cleaned = bodyBlock
      .replace(/<title[\s\S]*?<\/title>/gi, "")
      .replace(/<meta[^>]*>/gi, "")
      .replace(/<link[^>]*>/gi, (linkTag) => {
        bodyLinks.push(linkTag);
        return "";
      })
      .replace(/<style[^>]*>[\s\S]*?<\/style>/gi, (styleTag) => {
        bodyStyles.push(styleTag);
        return "";
      });
    if (cleaned.length !== bodyBlock.length) changed = true;
    return cleaned;
  });

  const preservedBodyHeadTags = Array.from(new Set([...bodyLinks, ...bodyStyles]));
  if (preservedBodyHeadTags.length > 0) {
    html = html.replace(/<\/head>/i, preservedBodyHeadTags.join("") + "</head>");
  }

  // 🚨 Deduplicate <div id="overlay-root">
  html = html.replace(
    /(<div id="overlay-root"[^>]*><\/div>)([\s\S]*)(?=<\/body>)/gi,
    (match, first, rest) => {
      const deduped = rest.replace(/<div id="overlay-root"[^>]*><\/div>/gi, "");
      if (deduped.length !== rest.length) changed = true;
      return first + deduped;
    }
  );

  // 🚨 Deduplicate <svg id="sharpen">
  html = html.replace(
    /(<svg[^>]*id="sharpen"[\s\S]*?<\/svg>)([\s\S]*)(?=<\/body>)/gi,
    (match, first, rest) => {
      const deduped = rest.replace(/<svg[^>]*id="sharpen"[\s\S]*?<\/svg>/gi, "");
      if (deduped.length !== rest.length) changed = true;
      return first + deduped;
    }
  );

  // ✅ Strip incomplete ImageObject structured data (SmugMug) - preserve Article and other valid schema
  html = html.replace(
    /<script[^>]*type=["']application\/ld\+json["'][^>]*>([\s\S]*?)<\/script>/gi,
    (match, content) => {
      const normalizedContent = normalizeK4HostInSchemaContent(content);
      if (normalizedContent !== content) changed = true;

      try {
        const json = JSON.parse(normalizedContent.trim());
        const items = Array.isArray(json) ? json : [json];
        
        // Explicitly allowed schema types - NEVER remove these
        const allowedTypes = [
          "Article",
          "BlogPosting", 
          "FAQPage",
          "BreadcrumbList",
          "CollectionPage",
          "AboutPage",
          "Organization",
          "Person",
          "WebPage",
          "WebSite",
        ];
        
        const hasAllowedType = items.some((item) => {
          const type = item["@type"];
          if (Array.isArray(type)) {
            return type.some((t) => allowedTypes.includes(t));
          }
          return allowedTypes.includes(type);
        });
        
        if (hasAllowedType) {
          return normalizedContent === content ? match : match.replace(content, normalizedContent); // NEVER remove allowed schema types
        }
        
        // Check if this is an ImageObject (SmugMug injects these)
        const isImageObject = items.some((item) => {
          const type = item["@type"];
          return type === "ImageObject" || 
            (Array.isArray(type) && type.includes("ImageObject"));
        });
        
        // Only filter ImageObject blocks from SmugMug
        if (!isImageObject) {
          return match; // Keep unknown schema types (safe default)
        }
        
        // Check if it's from SmugMug (they inject incomplete ImageObject)
        const isSmugMug = normalizedContent.includes(SMUGMUG_IMAGE_HOST);
        if (!isSmugMug) {
          return normalizedContent === content ? match : match.replace(content, normalizedContent); // Keep non-SmugMug ImageObject
        }
        
        // For SmugMug ImageObject, require @id to be valid
        const hasValidImageObject = items.some(
          (item) => item["@type"] === "ImageObject" && item["@id"]
        );
        if (!hasValidImageObject) {
          changed = true;
          console.log("🧹 Removed incomplete SmugMug JSON-LD block (missing @id)");
          return "";
        }
      } catch {
        // ignore non-JSON or invalid blocks
      }
      return normalizedContent === content ? match : match.replace(content, normalizedContent);
    }
  );

  return { cleaned: html, changed };
}

// Re-enabled: This middleware cleans SmugMug injected JSON-LD and duplicate HTML elements
// The React hydration fix for Error #418 was NOT caused by this middleware - 
// it was caused by components using window.innerWidth during render instead of in useEffect
export const onRequest: MiddlewareHandler = async (context, next) => {
  const { pathname, search } = context.url;
  const budgetRoute = pathname === '/api/cart/quote' ? '/api/cart/quote'
    : /^\/admin\/print\/certificate\//i.test(pathname) ? '/admin/print/certificate/[certificateId]'
    : /^\/admin\/gallerydataswapper$/i.test(pathname) ? '/admin/GalleryDataSwapper' : '';
  if (budgetRoute) console.log(JSON.stringify({event:'k4_function_budget',function:'ssr',route:budgetRoute,method:context.request.method,ledger:'transaction',kind:budgetRoute.startsWith('/admin/')?'administrative':'cart-validation'}));
  const shouldNoindexContactQuery = pathname === "/Contact" && (
    context.url.searchParams.has("license") || context.url.searchParams.has("title")
  );
  const isImagePageWithCaseSensitiveId = /\/i-[A-Za-z0-9]+\/?$/i.test(pathname);

  const canonicalStaticRoute = getCanonicalStaticRoute(pathname);
  const normalizedPathname = normalizePath(pathname);
  if (!isImagePageWithCaseSensitiveId && canonicalStaticRoute && canonicalStaticRoute !== normalizedPathname) {
    return new Response(null, {
      status: 301,
      headers: {
        Location: `${canonicalStaticRoute}${search}`,
      },
    });
  }

  if (pathname.length > 1 && pathname.endsWith("/")) {
    return new Response(null, {
      status: 301,
      headers: {
        Location: `${normalizePath(pathname)}${search}`,
      },
    });
  }

  if (pathname === "/Glossary" && search) {
    return new Response("Gone", {
      status: 410,
      headers: {
        "Cache-Control": "public, max-age=3600",
        "X-Robots-Tag": "noindex, nofollow",
      },
    });
  }

  // ✅ Redirect: legacy SmugMug /Photography-Galleries/ → modern /Galleries/
  // NOTE: These paths can bypass Netlify's _redirects in SSR mode.
  // i-k4studios is a private gallery-state sentinel, not a real image page.
  // If crawlers discover a synthesized /.../i-k4studios URL, terminate it
  // before Astro renders a gallery shell or custom 404.
  const isGhostImageRequest =
    /^\/(?:Galleries|galleries|Other|other|Photography-Galleries)\//.test(pathname) &&
    /\/i-k4studios\/?$/i.test(pathname);

  if (isGhostImageRequest) {
    return new Response("Gone", {
      status: 410,
      headers: {
        "Cache-Control": "public, max-age=86400",
        "X-Robots-Tag": "noindex, nofollow, noarchive, noimageindex",
      },
    });
  }

  if (pathname === "/Photography-Galleries" || pathname.startsWith("/Photography-Galleries/")) {
    const imageIdMatch = pathname.match(/\/(i-[a-zA-Z0-9]+)\/?$/);
    if (imageIdMatch) {
      const imageId = imageIdMatch[1];
      const correctGalleryPaths = imageMap[imageId];
      if (correctGalleryPaths && correctGalleryPaths.length > 0 && isWhitelistedGalleryParent(pathname)) {
        const redirectUrl = `${correctGalleryPaths[0]}/${imageId}`;
        console.log(`[legacy-301] ${pathname} → 301 to ${redirectUrl}`);
        return new Response(null, {
          status: 301,
          headers: { Location: redirectUrl },
        });
      }

      console.log(`[legacy-301] Blocked smart redirect for non-whitelisted parent: ${pathname}`);
      return createCustom404Response(context, "blocked-smart-redirect");
    }

    const rest = pathname.slice("/Photography-Galleries".length) || "";
    const target = `/Galleries${rest || ""}`;
    return new Response(null, {
      status: 301,
      headers: { Location: target },
    });
  }

  // Keep /img on the first-party host. Edge routing and worker bindings handle
  // image delivery; SSR middleware should not expose the public workers.dev host.

  // ✅ EARLY EXIT: Return 410 Gone for legacy SmugMug photo shoots
  // These paths bypass Netlify's _redirects in SSR mode, so we must kill them here
  // Returns 410 before Astro tries to render → no JS fires → no analytics logged
  // 
  // SMART MATCHING: If path ends with i-xxxxx, check if image exists in curated galleries
  // - If found → 301 redirect to correct location (preserve link authority)
  // - If NOT found → 410 Gone (truly removed content)
  // - If NO image ID → 410 Gone (just a gallery listing, not matchable)
  // Photoshootsandevents is an old scraped-url archive, not a public surface.
  if (pathname.startsWith("/Photoshootsandevents/")) {
    return new Response("Gone", {
      status: 410,
      headers: {
        "X-Robots-Tag": "noindex",
        "Cache-Control": "public, max-age=86400",
      },
    });
  }

  const legacyGonePrefixes = [
    "/Scheduled-Shoots/",
    LEGACY_PHOTO_SHOOTS_PREFIX,
    LEGACY_PHOTO_SHOOTS_THEMES_PREFIX,
    "/Is-Winter/",
    "/keyword/",  // SmugMug search/tag paths
  ];
  
  if (legacyGonePrefixes.some(prefix => pathname.startsWith(prefix))) {
    // Check if this is an image page (ends with i-xxxxx)
    const imageIdMatch = pathname.match(/\/(i-[a-zA-Z0-9]+)\/?$/);
    
    if (imageIdMatch) {
      const imageId = imageIdMatch[1];
      const correctGalleryPaths = imageMap[imageId];
      
      if (correctGalleryPaths && correctGalleryPaths.length > 0 && isWhitelistedGalleryParent(pathname)) {
        // Image found in curated gallery - 301 redirect to preserve authority
        const redirectUrl = `${correctGalleryPaths[0]}/${imageId}`;
        console.log(`[smart-410] Legacy path ${pathname} → 301 to ${redirectUrl}`);
        return new Response(null, {
          status: 301,
          headers: { Location: redirectUrl },
        });
      }
      if (correctGalleryPaths && correctGalleryPaths.length > 0) {
        console.log(`[smart-410] Blocked smart redirect for non-whitelisted parent: ${pathname}`);
      }
      // Image ID provided but not found anywhere → custom 404
      console.log(`[smart-410] Legacy image ${imageId} not found in any gallery → /404`);
    }
    // No image ID or image not found → custom 404
    return createCustom404Response(context, "legacy-not-found");
  }

  // ✅ REDIRECT: Legacy Pictorialist paths → current Pictorialist page
  if (pathname.startsWith("/Pictorialist-Photography/")) {
    return new Response(null, {
      status: 301,
      headers: { Location: "/Pictorialist-Photography" },
    });
  }

  // Keep essay landing pages on their canonical non-file URLs in dev and prod.
  if (/^\/Other\/Seeing(?:\/index\.html|\/)?$/i.test(pathname) && pathname !== "/Other/Seeing") {
    return new Response(null, {
      status: 301,
      headers: { Location: "/Other/Seeing" },
    });
  }

  if (/^\/Other\/Narrative-Art(?:\/index\.html|\/)?$/i.test(pathname) && pathname !== "/Other/Narrative-Art") {
    return new Response(null, {
      status: 301,
      headers: { Location: "/Other/Narrative-Art" },
    });
  }

  // Universal image rematch: if a URL ends with /i-xxxx and that ID exists in the
  // manifest-derived map, 301 to the canonical gallery path.
  const imageIdMatch = pathname.match(/\/(i-[A-Za-z0-9]+)\/?$/);
  const isImageNamespace = /^\/(?:Galleries|galleries|Other|other|Photography-Galleries)\//.test(pathname);
  if (isImageNamespace && imageIdMatch) {
    const requestedId = imageIdMatch[1];
    const lookup = getImageMapLower()[requestedId.toLowerCase()];

    if (lookup?.paths?.length) {
      const requestedNormalized = normalizePath(pathname);
      if (!hasMatchingGalleryPath(requestedNormalized, lookup.paths)) {
        const canonicalGalleryPath = pickCanonicalGalleryPath(requestedNormalized, lookup.paths);
        const canonicalUrlPath = normalizePath(`${canonicalGalleryPath}/${lookup.canonicalId}`);

        if (canonicalUrlPath && requestedNormalized.toLowerCase() !== canonicalUrlPath.toLowerCase()) {
          console.log(`[image-rematch-301] ${requestedNormalized} -> ${canonicalUrlPath}`);
          return new Response(null, {
            status: 301,
            headers: {
              Location: `${canonicalUrlPath}${search}`,
            },
          });
        }
      }
    }
  }

  const response = await next();
  const responseHeaders = new Headers(response.headers);

  if (shouldNoindexContactQuery) {
    responseHeaders.set("X-Robots-Tag", "noindex, follow");
  }

  // Route page-level misses to the branded 404 without a redirect hop.
  // Keep asset/API 404s untouched.
  if (
    response.status === 404 &&
    pathname !== "/404" &&
    context.request.method === "GET" &&
    !/\.[a-z0-9]+$/i.test(pathname)
  ) {
    return createCustom404Response(context, "page-miss");
  }

  const contentType = response.headers.get("content-type") || "";

  if (contentType.includes("text/html")) {
    // Avoid consuming Astro's streamed HTML responses in dev.
    if (import.meta.env.DEV) {
      if (!shouldNoindexContactQuery) return response;
      return new Response(response.body, {
        status: response.status,
        headers: responseHeaders,
      });
    }

    // Read from a clone so the original response body remains untouched if cleanup fails.
    let body: string;
    try {
      body = await response.clone().text();
    } catch (e) {
      // If clone/read fails, preserve the original response.
      console.warn(`⚠️ Could not read response body on ${context.url.pathname}:`, e);
      return response;
    }
    
    // Skip cleaning for large responses to avoid memory issues in Cloudflare
    if (body.length > 1000000) {
      return new Response(body, {
        status: response.status,
        headers: responseHeaders,
      });
    }

    const schemaSyncedBody = Object.hasOwn(doorwayDescriptionSyncPages, normalizePath(pathname) || '/')
      ? syncDoorwayDescriptionLayers(body, normalizePath(pathname) || '/')
      : Object.hasOwn(schemaDescriptionSyncPages, normalizePath(pathname) || '/')
      ? syncPageSchemaDescriptions(body, normalizePath(pathname) || '/')
      : body;
    const { cleaned, changed } = stripNestedTags(schemaSyncedBody);

    if (changed) console.log(`🧹 Cleaned HTML on ${context.url.pathname}`);

    // ✅ Always return a new Response to avoid stream issues
    return new Response(cleaned, {
      status: response.status,
      headers: responseHeaders,
    });
  }

  if (!shouldNoindexContactQuery) return response;

  return new Response(response.body, {
    status: response.status,
    headers: responseHeaders,
  });
};
