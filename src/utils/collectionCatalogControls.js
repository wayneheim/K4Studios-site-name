import { readBrowseContext, saveBrowseContext, withBrowseContext } from './collectionBrowseContext.mjs';
import { resolveNarrativeColorThemeSlug } from './narrativeColorThemeAliases.mjs';
// Shared controls; each collection opts in with showCollectionSearch.
export function initEditionCatalog(root = document) {
  const grid = root.querySelector('[data-edition-grid], #collection-grid');
  const sortButtons = Array.from(root.querySelectorAll('[data-series-sort]'));
  const countNode = root.querySelector('[data-catalog-count]');
  const searchForm = root.querySelector('[data-title-search-form]');
  const searchInput = searchForm?.querySelector('input[name="q"]');
  const clearSearchButton = searchForm?.querySelector('[data-title-search-clear]');
  const themeButtons = Array.from(root.querySelectorAll('[data-theme-filter]'));
  const orientationButtons = Array.from(root.querySelectorAll('[data-orientation-filter]'));
  const picksButton = root.querySelector('[data-wayne-picks-filter]');
  const oimButton = root.querySelector('[data-oim-filter]');
  const oimCountNode = oimButton?.querySelector('[data-oim-count]');
  const clearThemeButton = root.querySelector('[data-theme-clear]');
  const jumpForm = root.querySelector('[data-jump-form]');
  if (!grid || !root.querySelector('[data-collection-search]')) return;

  const originalNodes = Array.from(grid.children);
  const cards = originalNodes.filter((node) => node.classList?.contains('ssr-card'))
    .sort((a, b) => Number(a.dataset.originalIndex) - Number(b.dataset.originalIndex));
  const totalCount = cards.length;
  const themeOrders = new Map(cards.map(card => [card, JSON.parse(card.dataset.themeOrders || '{}')]));
  let activeTheme = '';
  let activeOrientation = '';
  let activePicks = false;
  let activeOim = false;
  let activeSeries = 'catalog';
  let activeSearchQuery = '';
  const galleryPath = cards[0]?.querySelector('[data-gallery-id]')?.dataset.galleryId;
  const trackingSelection = () => ({theme: activeTheme || null,
    horizontal: activeOrientation !== 'vertical', vertical: activeOrientation !== 'horizontal',
    favorites: activePicks, oim: activeOim, series: activeSeries, searchActive: Boolean(activeSearchQuery)});
  const emitControl = action => {
    try {
      if (typeof window.k4track !== 'function') return;
      window.k4track('collection_control', {
        galleryId: galleryPath, imageId: null, pageType: 'gallery', trigger: action,
        sourceLayer: `collection_control_${action}_v1`,
        collectionControl: {version: 1, action, selection: trackingSelection(),
          resultCount: grid.querySelectorAll(':scope > .ssr-card').length,
          eventId: window.crypto?.randomUUID?.() || `${Date.now().toString(16)}-${Math.random().toString(16).slice(2)}`},
      });
    } catch { /* Analytics must never interrupt the filters. */ }
  };
  const commitControl = (action, change, force = false) => {
    const before = JSON.stringify([trackingSelection(), activeSearchQuery]);
    change();
    if (force || before !== JSON.stringify([trackingSelection(), activeSearchQuery])) emitControl(action);
  };
  const syncBrowseLinks = () => {
    try {
      const displayed = Array.from(grid.querySelectorAll(':scope > .ssr-card'));
      if (!displayed.length) {
        const url = new URL(window.location.href);
        url.searchParams.delete('browse');
        window.history.replaceState(window.history.state, '', url.pathname + url.search + url.hash);
        return;
      }
      const token = crypto.randomUUID();
      const snapshot = {
        galleryPath, returnPath: window.location.pathname,
        ids: displayed.map(card => card.id),
        selection: { theme: activeTheme, orientation: activeOrientation, picks: activePicks, oim: activeOim, series: activeSeries, query: activeSearchQuery },
      };
      if (!saveBrowseContext(window.sessionStorage, snapshot, token)) return;
      const context = {token};
      displayed.forEach(card => card.querySelectorAll('[data-collection-image-link], .collector-note-link').forEach(link => {
        link.setAttribute('href', withBrowseContext(link.getAttribute('href'), context));
      }));
      const url = new URL(window.location.href);
      url.searchParams.set('browse', token);
      window.history.replaceState(window.history.state, '', url.pathname + url.search + url.hash);
    } catch { /* Browsing still works when browser storage is unavailable. */ }
  };
  const matchesSeries = (card, seriesKey) => {
    if (seriesKey === 'catalog') return true;
    const isOpen = card.dataset.editionGroup === 'open';
    const wantsOpen = seriesKey === 'sketch' || seriesKey === 'foundation';
    return isOpen === wantsOpen && String(card.dataset.series || '').split(/\s+/).includes(seriesKey);
  };
  const hasFilters = () => Boolean(activeTheme || activeOrientation || activePicks || activeOim || activeSeries !== 'catalog');
  const themeCards = ({ ignoreOim = false, ignoreCuration = false } = {}) => {
    let orientationCards = cards.filter(card => matchesSeries(card, activeSeries)
      && (!activeOrientation || card.dataset.orientation === activeOrientation));
    if (activeOim && !ignoreOim) orientationCards = orientationCards.filter(card => card.dataset.oimMarked === 'true');
    if (activePicks && !ignoreCuration) orientationCards = orientationCards.filter(card => card.dataset.waynePickOrder != null)
      .sort((a, b) => Number(a.dataset.waynePickOrder) - Number(b.dataset.waynePickOrder));
    return activeTheme && !ignoreCuration
    ? orientationCards.filter(card => themeOrders.get(card)[activeTheme] != null)
      .sort((a, b) => Number(themeOrders.get(a)[activeTheme]) - Number(themeOrders.get(b)[activeTheme])
        || Number(a.dataset.originalIndex) - Number(b.dataset.originalIndex))
    : orientationCards;
  };
  const updateThemeControls = () => {
    const url = new URL(window.location.href);
    if (activeTheme) url.searchParams.set('theme', activeTheme);
    else url.searchParams.delete('theme');
    if (activeOim) url.searchParams.set('oim', '1');
    else url.searchParams.delete('oim');
    if (activeSeries !== 'catalog') url.searchParams.set('series', activeSeries);
    else url.searchParams.delete('series');
    window.history.replaceState(window.history.state, '', url.pathname + url.search + url.hash);
    const selectionActive = hasFilters() || Boolean(activeSearchQuery) || activeSeries !== 'catalog';
    if (jumpForm) {
      jumpForm.classList.toggle('is-inactive', selectionActive);
      jumpForm.inert = selectionActive;
      jumpForm.setAttribute('aria-hidden', String(selectionActive));
    }
    themeButtons.forEach(button => {
      button.setAttribute('aria-pressed', String(button.dataset.themeFilter === activeTheme));
    });
    orientationButtons.forEach(button => {
      const included = !activeOrientation || button.dataset.orientationFilter === activeOrientation;
      button.setAttribute('aria-pressed', String(included));
      button.setAttribute('aria-disabled', String(Boolean(activeOrientation) && included));
    });
    picksButton?.setAttribute('aria-pressed', String(activePicks));
    oimButton?.setAttribute('aria-pressed', String(activeOim));
    const query = normalizeTitle(activeSearchQuery);
    // Counts preview choosing each curation under the other active filters.
    // Themes and Favorites replace one another, so neither constrains these counts.
    const availableCards = themeCards({ ignoreCuration: true }).filter(card => !query || normalizeTitle(card.dataset.title).includes(query));
    themeButtons.forEach(button => {
      const count = button.querySelector('.catalog-theme-count');
      if (count) count.textContent = String(availableCards.filter(card => themeOrders.get(card)[button.dataset.themeFilter] != null).length);
    });
    if (picksButton) {
      const count = availableCards.filter(card => card.dataset.waynePickOrder != null).length;
      const countNode = picksButton.querySelector('.catalog-theme-count');
      if (countNode) countNode.textContent = String(count);
      const name = picksButton.querySelector('.catalog-theme-name')?.textContent?.trim() || "Wayne's Favorites";
      picksButton.setAttribute('aria-label', `${name} ${count}`);
    }
    if (oimCountNode) {
      oimCountNode.textContent = String(themeCards({ ignoreOim: true }).filter(card => card.dataset.oimMarked === 'true'
        && (!query || normalizeTitle(card.dataset.title).includes(query))).length);
    }
    if (clearThemeButton) clearThemeButton.disabled = !hasFilters() && !activeSearchQuery && activeSeries === 'catalog';
  };
  const limitedHeading = originalNodes.find((node) => node.classList?.contains('edition-group-heading--limited'));
  const openHeading = originalNodes.find((node) => node.classList?.contains('edition-group-heading--open'));
  const withEditionGroups = (cardList, renderGroup) => {
    // Retain edition labels even when a selection contains only one group.
    // Curated order stays stable within each print-edition section.
    const limited = cardList.filter((card) => card.dataset.editionGroup !== 'open');
    const open = cardList.filter((card) => card.dataset.editionGroup === 'open');
    return [
      ...(limited.length > 0 && limitedHeading ? [limitedHeading] : []),
      ...renderGroup(limited),
      ...(open.length > 0 && openHeading ? [openHeading] : []),
      ...renderGroup(open),
    ];
  };
  const seriesMeta = {
    sketch: { label: 'Sketch', symbol: '\u273d' },
    foundation: { label: 'Foundation', symbol: '\u2605' },
    chronicle: { label: 'Chronicle', symbol: '\u2318' },
    legend: { label: 'Legend', symbol: '\u2756' },
  };
  const seriesCounts = Object.keys(seriesMeta).reduce((counts, key) => {
    counts[key] = cards.filter(card => matchesSeries(card, key)).length;
    return counts;
  }, {});

  sortButtons.forEach((button) => {
    const seriesKey = button.getAttribute('data-series-sort') || 'catalog';
    if (seriesKey === 'catalog') return;
    const count = seriesCounts[seriesKey] || 0;
    if (count === 0) {
      const meta = seriesMeta[seriesKey] || { label: 'Series' };
      button.disabled = true;
      button.classList.add('is-disabled');
      button.setAttribute('aria-disabled', 'true');
      button.setAttribute('title', `No ${meta.label} works in this collection`);
    }
  });

  const normalizeTitle = (value) =>
    String(value || '')
      .normalize('NFKD')
      .replace(/[\u0300-\u036f]/g, '')
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, ' ')
      .trim();

  const updateSearchUrl = (query) => {
    const url = new URL(window.location.href);
    if (query) url.searchParams.set('q', query);
    else url.searchParams.delete('q');
    window.history.replaceState(window.history.state, '', `${url.pathname}${url.search}${url.hash}`);
  };

  const resetSearchState = (updateUrl = true) => {
    activeSearchQuery = '';
    if (searchInput) searchInput.value = '';
    if (clearSearchButton) clearSearchButton.hidden = true;
    if (updateUrl) updateSearchUrl('');
  };

  const setActiveButton = (activeKey) => {
    sortButtons.forEach((button) => {
      const isActive = button.getAttribute('data-series-sort') === activeKey;
      button.classList.toggle('is-active', isActive);
      button.setAttribute('aria-pressed', isActive ? 'true' : 'false');
    });
  };

  const makeRangeMarker = (start, end, total, label = 'Artworks') => {
    const marker = document.createElement('div');
    marker.className = 'catalog-range-marker';
    marker.style.gridColumn = '1 / -1';
    marker.innerHTML = `<span>${label} ${start}&ndash;${end} of ${total}</span><a href="#top">Back to top</a>`;
    return marker;
  };

  const withRangeMarkers = (cardList, total, label = 'Artworks') => {
    const nodes = [];
    cardList.forEach((card, idx) => {
      if (idx > 0 && idx % 50 === 0) {
        const rangeStart = idx + 1;
        const rangeEnd = Math.min(idx + 50, total);
        nodes.push(makeRangeMarker(rangeStart, rangeEnd, total, label));
      }
      nodes.push(card);
    });
    return nodes;
  };

  const makeSearchEmptyState = (query) => {
    const emptyState = document.createElement('div');
    emptyState.className = 'catalog-search-empty';
    emptyState.setAttribute('role', 'status');

    const title = document.createElement('strong');
    title.textContent = query ? `No title matches for "${query}"` : 'No works match these filters';
    const guidance = document.createElement('span');
    guidance.textContent = query ? 'Try fewer words or use Clear all to reset the filters.' : 'Select another theme or orientation, or use Clear all.';
    emptyState.append(title, guidance);
    return emptyState;
  };

  const renderSelection = () => {
    setActiveButton(activeSeries);
    updateThemeControls();
    const query = normalizeTitle(activeSearchQuery);
    const currentCards = themeCards().filter(card => !query || normalizeTitle(card.dataset.title).includes(query));
    const filtered = hasFilters() || Boolean(query);
    grid.replaceChildren(...(!currentCards.length
      ? [makeSearchEmptyState(activeSearchQuery)]
      : filtered
        ? withEditionGroups(currentCards, group => withRangeMarkers(group, group.length, query ? 'Title matches' : 'Artworks'))
        : originalNodes));
    if (countNode) countNode.textContent = query
      ? currentCards.length + (currentCards.length === 1 ? ' match' : ' matches') + ' · Filtered'
      : filtered ? currentCards.length + ' of ' + totalCount + ' works · Filtered' : totalCount + ' works';
    syncBrowseLinks();
    window.dispatchEvent(new Event('resize'));
  };

  const applySort = (seriesKey) => {
    activeSeries = seriesKey;
    renderSelection();
  };

  const applyTitleSearch = (rawQuery, updateUrl = true) => {
    const query = String(rawQuery || '').trim();
    activeSearchQuery = normalizeTitle(query) ? query : '';
    if (searchInput) searchInput.value = activeSearchQuery;
    if (clearSearchButton) clearSearchButton.hidden = !activeSearchQuery;
    if (updateUrl) updateSearchUrl(activeSearchQuery);
    renderSelection();
  };

  sortButtons.forEach((button) => {
    button.addEventListener('click', () => {
      if (!button.disabled) commitControl('series', () => applySort(button.getAttribute('data-series-sort') || 'catalog'));
    });
  });

  searchForm?.addEventListener('submit', (event) => {
    event.preventDefault();
    const query = searchInput?.value || '';
    commitControl(normalizeTitle(query) ? 'search_submit' : 'search_clear', () => applyTitleSearch(query), Boolean(normalizeTitle(query)));
  });

  searchInput?.addEventListener('input', () => {
    if (activeSearchQuery && !String(searchInput.value || '').trim()) {
      commitControl('search_clear', () => applyTitleSearch(''));
    }
  });

  clearSearchButton?.addEventListener('click', () => {
    commitControl('search_clear', () => applyTitleSearch(''));
    searchInput?.focus();
  });

  const resetCatalog = () => {
    activeTheme = '';
    activeOrientation = '';
    activePicks = false;
    activeOim = false;
    if (grid.dataset.collectionPath && window.location.pathname.includes('/all/themes/')) {
      const url = new URL(window.location.href);
      url.pathname = grid.dataset.collectionPath;
      url.searchParams.delete('theme');
      window.history.replaceState(window.history.state, '', url.pathname + url.search + url.hash);
    }
    resetSearchState();
    applySort('catalog');
  };

  themeButtons.forEach(button => {
    button.addEventListener('click', () => {
      commitControl('theme', () => {
      activePicks = false;
      activeTheme = activeTheme === button.dataset.themeFilter ? '' : button.dataset.themeFilter;
      renderSelection();
      });
    });
  });
  clearThemeButton?.addEventListener('click', () => commitControl('clear', resetCatalog));
  orientationButtons.forEach(button => {
    button.addEventListener('click', () => {
      commitControl('orientation', () => {
      const clicked = button.dataset.orientationFilter;
      if (!activeOrientation) activeOrientation = clicked === 'horizontal' ? 'vertical' : 'horizontal';
      else if (activeOrientation === clicked) return; // Keep at least one orientation included.
      else activeOrientation = '';
      if (activeSearchQuery) applyTitleSearch(activeSearchQuery, false);
      else applySort(activeSeries);
      });
    });
  });
  picksButton?.addEventListener('click', () => {
    commitControl('favorites', () => {
    activePicks = !activePicks;
    activeTheme = '';
    // Picks and themes are exclusive; other filters remain independent.
    renderSelection();
    });
  });
  oimButton?.addEventListener('click', () => {
    commitControl('oim', () => {
    activeOim = !activeOim;
    if (activeSearchQuery) applyTitleSearch(activeSearchQuery, false);
    else applySort(activeSeries);
    });
  });
  window.addEventListener('k4:catalog-reset', resetCatalog);
  window.addEventListener('k4:catalog-jump', () => emitControl('jump_submit'));

  let restored = null;
  try { restored = readBrowseContext(window.sessionStorage, window.location.href, galleryPath); } catch {}
  if (restored && restored.returnPath === window.location.pathname) {
    const selection = restored.selection || {};
    activeTheme = themeButtons.some(button => button.dataset.themeFilter === selection.theme) ? selection.theme : '';
    activeOrientation = ['horizontal', 'vertical'].includes(selection.orientation) ? selection.orientation : '';
    activePicks = selection.picks === true;
    activeOim = Boolean(oimButton) && selection.oim === true;
    if (activePicks) activeTheme = '';
    activeSeries = ['sketch', 'foundation', 'chronicle', 'legend'].includes(selection.series) ? selection.series : 'catalog';
    if (selection.query) applyTitleSearch(selection.query, false);
    else renderSelection();
  } else {
    const params = new URL(window.location.href).searchParams;
    activeOim = Boolean(oimButton) && params.get('oim') === '1';
    activeSeries = ['sketch', 'foundation', 'chronicle', 'legend'].includes(params.get('series')) ? params.get('series') : 'catalog';
    const requested = params.get('theme') || grid.dataset.initialTheme || '';
    const resolved = resolveNarrativeColorThemeSlug(requested, galleryPath);
    activeTheme = themeButtons.find(button => button.dataset.themeFilter === resolved
      || JSON.parse(button.dataset.themeAliases || '[]').includes(resolved))?.dataset.themeFilter || '';
    if (requested === 'the-chase' && resolved === '') {
      const url = new URL(window.location.href);
      url.searchParams.delete('theme');
      window.history.replaceState(window.history.state, '', url.pathname + url.search + url.hash);
    }
    const initialQuery = params.get('q') || '';
    if (initialQuery) applyTitleSearch(initialQuery, false);
    else if (hasFilters()) renderSelection();
    else syncBrowseLinks();
  }
    }

export function initEditionCatalogs() {
  const roots = document.querySelectorAll("[data-edition-catalog]");
  if (roots.length) roots.forEach(root => initEditionCatalog(root));
  else initEditionCatalog();
}
