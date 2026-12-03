import { useEffect, useMemo, useState } from "react";
import { generateSmartMetadata } from "../utils/autoTextGenerator.mjs";

/* ===== helpers ===== */
function pickImage(d = {}) {
  return (
    d.url || d.src || d.imageUrl || d.cover || d.hero?.src || d.preview?.src ||
    d.images?.[0]?.url || d.images?.[0]?.src || ""
  );
}
function isGhost(d) { return d && d.id === "i-k4studios"; }
function isReal(d)  { return d && !isGhost(d); }

function getParam(name) {
  try { return new URL(window.location.href).searchParams.get(name) || ""; }
  catch { return ""; }
}
async function readLiveDataset(datasetPath) {
  const response=await fetch(`/.netlify/functions/importGalleryItems?path=${encodeURIComponent(cleanPath(datasetPath))}`);
  const text=await response.text();
  let result;
  try {result=JSON.parse(text);}catch {throw new Error('The import service returned an invalid response. Please try again.');}
  if(!response.ok)throw new Error(result.error || 'Could not load the dataset.');
  if(!Array.isArray(result.galleryData))throw new Error('Could not read the dataset records.');
  return result.galleryData;
}
function cleanPath(p) {
  if (!p) return "";
  const s = p.startsWith("/") ? p.slice(1) : p;
  return s.startsWith("src/") ? s : `src/${s}`;
}
// normalize a module key to match import.meta.glob keys (they start with /src/…)
function normalizeKey(p) {
  if (!p) return "";
  let s = p.startsWith("/") ? p : `/${p}`;
  if (!s.startsWith("/src/")) s = `/src/${s.replace(/^\/?/, "")}`;
  return s.replace(/\\/g, "/");
}
function prettyFromPath(p) {
  const rel = (p || "").replace(/^\/?src\//, "").replace(/\.mjs$/i, "");
  return rel
    .split("/")
    .map(s => s.replace(/-/g, " ").replace(/\b\w/g, m => m.toUpperCase()))
    .join(" / ");
}

/* Detect if an image has placeholder metadata that needs review */
function needsMetadataReview(img) {
  if (!img) return false;
  const title = (img.title || "").trim();
  const desc = (img.description || "").trim();
  // Placeholder patterns
  const placeholderTitles = ["Untitled", ""];
  const placeholderDescPatterns = [
    /coming soon/i,
    /to be added/i,
    /more info coming/i,
    /full description coming/i,
    /new image!/i,
  ];
  if (placeholderTitles.includes(title)) return true;
  if (placeholderDescPatterns.some(p => p.test(desc))) return true;
  return false;
}

/* Simple buttons like Orderer */
const btn = "px-3 py-1 rounded-md border inline-flex items-center transition-colors duration-150";
const hover = "hover:opacity-90";

export default function GalleryImporter({ showTitle = true }) {
  /* discover all datasets under both roots */
  const modules = useMemo(() => {
    const maps = [
      import.meta.glob("/src/data/Galleries/**/*.mjs", { eager: false, import: "galleryData" }),
      import.meta.glob("/src/data/Other/**/*.mjs",     { eager: false, import: "galleryData" })
    ];
    return Object.assign({}, ...maps);
  }, []);

  const options = useMemo(() => {
    return Object.keys(modules)
      .sort((a,b) => a.replace(/^\/?src\//,"").localeCompare(b.replace(/^\/?src\//,"")))
      .map(path => ({ path, label: prettyFromPath(path) }));
  }, [modules]);

  /* destination (to=...) and source selection */
  const [destPath, setDestPath] = useState(() => {
    const q = getParam("to");
    return q ? normalizeKey(q) : ""; // wait for options to hydrate if empty
  });
  const [sourcePath, setSourcePath] = useState("");

  const [destFull, setDestFull] = useState([]);       // full array (incl. ghost)
  const [sourceItems, setSourceItems] = useState([]);  // visibles from source

  const [filter, setFilter] = useState("");
  const [showTitles, setShowTitles] = useState(false);
  const [thumb, setThumb] = useState(180);
  const [importing, setImporting] = useState(false);
  const [sourceLoading, setSourceLoading] = useState(false);
  const [destLoading, setDestLoading] = useState(false);
  const [loadErrors, setLoadErrors] = useState({});

  /* selection */
  const [selected, setSelected] = useState(() => new Set());

  /* metadata review modal state */
  const [reviewQueue, setReviewQueue] = useState([]); // images needing review
  const [reviewIndex, setReviewIndex] = useState(0);  // current position in queue
  const [showReviewModal, setShowReviewModal] = useState(false);
  const [pendingImport, setPendingImport] = useState([]); // images ready to import after review

  /* when options arrive, fill in defaults if missing */
  useEffect(() => {
    if (!options.length) return;

    setDestPath(prev => {
      if (prev) return prev;
      const q = getParam("to");
      const candidate = q ? normalizeKey(q) : options[0].path;
      return candidate;
    });

    setSourcePath(prev => {
      if (prev) return prev;
      const fallback = options.find(o => o.path !== (destPath || options[0].path)) || options[0];
      return fallback.path;
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [options.length]);

  /* keep source different from dest when user changes dest upstream (rare) */
  useEffect(() => {
    if (!options.length || !destPath) return;
    if (sourcePath && sourcePath !== destPath) return;
    const other = options.find(o => o.path !== destPath) || options[0];
    setSourcePath(other.path);
  }, [destPath, options, sourcePath]);

  /* load destination once path ready */
  useEffect(() => {
    let stop = false;
    async function load() {
      if (!destPath) return;
      setDestLoading(true);
      setLoadErrors(errors=>({...errors,destination:null}));
      try {
        const arr=await readLiveDataset(destPath);
        if(!stop)setDestFull(arr);
      } catch(error) {
        if(!stop){setDestFull([]);setLoadErrors(errors=>({...errors,destination:error.message}));}
      } finally {if(!stop)setDestLoading(false);}
    }
    load();
    return () => { stop = true; };
  }, [destPath, modules]);

  /* load source items */
  useEffect(() => {
    let stop = false;
    async function load() {
      if (!sourcePath) return;
      setSelected(new Set()); // reset selection when switching source
      setSourceLoading(true);
      setLoadErrors(errors=>({...errors,source:null}));
      try {
        const arr=await readLiveDataset(sourcePath);
        if(!stop)setSourceItems(arr.filter(isReal));
      } catch(error) {
        if(!stop){setSourceItems([]);setLoadErrors(errors=>({...errors,source:error.message}));}
      } finally {if(!stop)setSourceLoading(false);}
    }
    load();
    return () => { stop = true; };
  }, [sourcePath, modules]);

  /* derived sets */
  const destIds = useMemo(() => {
    const m = new Set();
    destFull.filter(isReal).forEach(it => { if (it?.id) m.add(it.id); });
    return m;
  }, [destFull]);

  const filtered = useMemo(() => {
    const q = filter.trim().toLowerCase();
    if (!q) return sourceItems;
    return sourceItems.filter(d =>
      [d.id, d.title, d.alt, d.description, d.story]
        .filter(Boolean)
        .some(v => String(v).toLowerCase().includes(q))
    );
  }, [sourceItems, filter]);

  function toggle(id, disabled) {
    if (disabled || importing || sourceLoading || destLoading) return;
    setSelected(prev => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id); else next.add(id);
      return next;
    });
  }
  function selectAllNew() {
    const s = new Set();
    filtered.forEach(it => { if (!destIds.has(it.id)) s.add(it.id); });
    setSelected(s);
  }
  function deselectAll() { setSelected(new Set()); }

  async function importSelected() {
    if(importing || sourceLoading || destLoading || Object.values(loadErrors).some(Boolean))return;
    // prevent self-import confusion
    if (cleanPath(sourcePath) === cleanPath(destPath)) {
      alert("Source and destination are the same gallery. Choose a different source.");
      return;
    }

    const chosen = sourceItems.filter(it => selected.has(it.id));
    if (!chosen.length) { alert("Select one or more images to import."); return; }

    // only import non-duplicates by ID in the destination
    const toAppend = chosen.filter(it => !destIds.has(it.id));
    const dupCount  = chosen.length - toAppend.length;

    if (!toAppend.length) {
      alert(`0 of ${chosen.length} images imported — ${dupCount} already in this gallery.`);
      return;
    }

    // Check for images that need metadata review (Untitled, placeholder text, etc.)
    const flagged = toAppend.filter(needsMetadataReview);
    if (flagged.length > 0) {
      // Store pending import and show review modal
      setPendingImport({ toAppend, dupCount });
      setReviewQueue(flagged);
      setReviewIndex(0);
      setShowReviewModal(true);
      return; // Don't proceed - modal will handle the rest
    }

    // No flagged items - proceed with import directly
    await executeImport(toAppend, dupCount);
  }

  // Separated import execution so modal can call it after review
  async function executeImport(toAppend, dupCount) {
    if(importing)return;
    const totalChosen = toAppend.length + dupCount;
    setImporting(true);
    try {
      const res = await fetch("/.netlify/functions/importGalleryItems", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          toDatasetPath: cleanPath(destPath),
          fromDatasetPath: cleanPath(sourcePath),
          selectedItems: toAppend,
        }),
      });
      const text = await res.text();
      let result;
      try {result=JSON.parse(text);}catch {throw new Error("The import service returned an invalid response. Please try again.");}
      if (!res.ok) throw new Error(result.error || "Import failed.");
      if(!Array.isArray(result.galleryData))throw new Error("The import service did not return the saved gallery. Reload before retrying.");
      setDestFull(result.galleryData);
      setSelected(new Set());
      setPendingImport(null);
      setReviewQueue([]);
      setShowReviewModal(false);
      const graduation = result.graduation ? "\nFirst-graduation dates saved; existing dates kept." : "";
      alert(`${result.imported} of ${totalChosen} images imported — ${totalChosen-result.imported} already in this gallery.${graduation}`);
    } catch (err) {
      alert("Import failed.\n\n" + (err?.message || err));
    } finally {setImporting(false);}
  }

  // --- Review Modal Handlers ---
  function handleAutoGenerateAll() {
    if (!pendingImport) return;
    const { toAppend, dupCount } = pendingImport;
    
    // Apply auto-generated metadata to all flagged items
    const updated = toAppend.map(img => {
      if (needsMetadataReview(img)) {
        const generated = generateSmartMetadata(img, destPath);
        return { ...img, ...generated };
      }
      return img;
    });
    
    executeImport(updated, dupCount);
  }

  function handleSkipReview() {
    if (!pendingImport) return;
    // Import as-is without any changes
    executeImport(pendingImport.toAppend, pendingImport.dupCount);
  }

  function handleCancelReview() {
    setShowReviewModal(false);
    setPendingImport(null);
    setReviewQueue([]);
    setReviewIndex(0);
  }

  // Current item being reviewed (for future per-item editing)
  const currentReviewItem = reviewQueue[reviewIndex] || null;

  const total = filtered.length;
  const selectedCount = [...selected].length;
  const dupInView = filtered.filter(it => destIds.has(it.id)).length;
  const importableSelected = useMemo(
    () => sourceItems.filter(it => selected.has(it.id) && !destIds.has(it.id)).length,
    [sourceItems, selected, destIds]
  );

  return (
    <div className="p-6 max-w-7xl mx-auto text-sm">
      {/* Metadata Review Modal */}
      {showReviewModal && (
        <div className="fixed inset-0 bg-black/50 z-50 flex items-center justify-center p-4">
          <div className="bg-white rounded-lg shadow-xl max-w-lg w-full p-6">
            <h2 className="text-lg font-semibold mb-2 text-amber-700">
              ⚠️ Metadata Review Required
            </h2>
            <p className="text-sm text-gray-600 mb-4">
              <strong>{reviewQueue.length}</strong> image{reviewQueue.length !== 1 ? 's' : ''} ha{reviewQueue.length !== 1 ? 've' : 's'} placeholder metadata 
              (e.g., "Untitled" titles or generic descriptions).
            </p>
            
            {/* Show preview of flagged items */}
            <div className="mb-4 max-h-40 overflow-y-auto border rounded p-2 bg-gray-50">
              {reviewQueue.slice(0, 5).map((img, i) => (
                <div key={img.id} className="flex items-center gap-2 py-1 text-xs">
                  <span className="text-amber-600">⚡</span>
                  <span className="font-mono text-gray-500 truncate" style={{maxWidth: 120}}>{img.id}</span>
                  <span className="text-gray-400">—</span>
                  <span className="truncate text-gray-700">{img.title || '(no title)'}</span>
                </div>
              ))}
              {reviewQueue.length > 5 && (
                <div className="text-xs text-gray-400 pt-1">
                  ...and {reviewQueue.length - 5} more
                </div>
              )}
            </div>

            <div className="flex flex-col gap-2">
              <button
                onClick={handleAutoGenerateAll}
                disabled={importing}
                className="w-full px-4 py-2 bg-blue-600 text-white rounded hover:bg-blue-700 font-medium"
              >
                ✨ Auto-Generate Metadata for All
              </button>
              <button
                onClick={handleSkipReview}
                disabled={importing}
                className="w-full px-4 py-2 bg-gray-100 text-gray-700 rounded hover:bg-gray-200"
              >
                Skip — Import As-Is
              </button>
              <button
                onClick={handleCancelReview}
                disabled={importing}
                className="w-full px-4 py-2 text-gray-500 hover:text-gray-700"
              >
                Cancel
              </button>
            </div>
          </div>
        </div>
      )}

      {showTitle && <h1 className="text-2xl font-semibold mb-3">Image-Gallery Importer</h1>}
      {Object.values(loadErrors).filter(Boolean).map((message,index)=><p key={index} role="alert" className="mb-3 text-red-700">{message}</p>)}

      {/* selectors with clear labels */}
      <div className="flex flex-wrap items-end gap-4 mb-3">
        <div className="flex flex-col min-w-[22rem]">
          <label className="text-xs opacity-70 mb-1">To:</label>
          <div
            className="px-2 py-1 rounded-md border bg-gray-50 text-gray-700"
            aria-label="Destination gallery"
            title={prettyFromPath(destPath)}
          >
            <span className="font-medium">{prettyFromPath(destPath)}</span>
          </div>
        </div>

        <div className="flex flex-col min-w-[22rem]">
          <label htmlFor="import-from" className="text-xs opacity-70 mb-1">Import from:</label>
          <select
            id="import-from"
            disabled={importing}
            className="border rounded-md px-2 py-1"
            value={sourcePath}
            onChange={(e) => setSourcePath(e.target.value)}
            aria-label="Source gallery to import from"
          >
            {options.map(o => (
              <option key={o.path} value={o.path}>
                {prettyFromPath(o.path)}
              </option>
            ))}
          </select>
        </div>

        {/* search + view toggles */}
        <div className="flex items-center gap-2 ml-auto">
          <input
            value={filter}
            onChange={(e) => setFilter(e.target.value)}
            placeholder="Search id/title/text…"
            className="w-72 border rounded-md px-2 py-1"
            aria-label="Search within source gallery"
          />
          <label className="flex items-center gap-1 px-2 py-1 border rounded-md">
            <input type="checkbox" checked={showTitles} onChange={() => setShowTitles(v => !v)} />
            Titles
          </label>
          <div className="flex items-center gap-2 border rounded-md px-2 py-1">
            <span className="opacity-70">Thumb</span>
            <input type="range" min={90} max={320} value={thumb} onChange={(e) => setThumb(Number(e.target.value))} />
          </div>
        </div>
      </div>

      {/* actions */}
      <div className="mb-3 flex flex-wrap items-center gap-2">
        <button onClick={selectAllNew} disabled={importing || sourceLoading || destLoading} className={`${btn} bg-white ${hover}`}>Select All (new only)</button>
        <button onClick={deselectAll} disabled={importing} className={`${btn} bg-white ${hover}`}>Deselect All</button>
        <button
          onClick={importSelected}
          disabled={!importableSelected || importing || sourceLoading || destLoading || Object.values(loadErrors).some(Boolean)}
          className={`${btn} ${importableSelected ? "bg-orange-100 border-orange-300 text-orange-900" : "bg-gray-100 border-gray-300 text-gray-400 cursor-not-allowed"} ${hover}`}
          title={importableSelected ? "Import selected images" : "Select at least one new image"}
        >
          {importing ? "Importing…" : "Import Selected"}
        </button>

        {/* legend + counters */}
        <span className="ml-auto text-xs flex items-center gap-3">
          <span className="inline-flex items-center gap-1">
            <span className="inline-block h-3 w-3 rounded-full ring-2 ring-emerald-400 bg-emerald-50"></span>
            Already in gallery
          </span>
          <span className="inline-flex items-center gap-1">
            <span className="inline-block h-3 w-3 rounded-full ring-2 ring-blue-400 bg-blue-50"></span>
            Selected
          </span>
          <span className="opacity-70">
            · {selectedCount} selected — {dupInView} duplicates in view — {total}/{sourceItems.length}
          </span>
        </span>
      </div>

      {/* grid */}
      <div
        style={{ display: "grid", gap: "0.75rem", gridTemplateColumns: `repeat(auto-fill, minmax(${thumb}px, 1fr))` }}
      >
        {filtered.map((it) => {
          const img = pickImage(it);
          const dup = destIds.has(it.id);
          const isSel = selected.has(it.id);
          const ring = dup ? "ring-2 ring-emerald-400" : (isSel ? "ring-2 ring-blue-400" : "ring-1 ring-gray-200");
          const dim  = dup ? "opacity-60" : (isSel ? "" : "opacity-100");

          return (
            <div
              key={it.id}
              className={`border rounded-md bg-white overflow-hidden shadow-sm ${ring} ${dup ? "cursor-not-allowed" : "cursor-pointer"}`}
              onClick={() => toggle(it.id, dup)}
              title={`${it.id}${dup ? " — already in destination" : ""}`}
            >
              {img ? (
                <img
                  src={img}
                  alt=""
                  className={`block w-full ${dim}`}
                  style={{ height: thumb, objectFit: "cover" }}
                />
              ) : (
                <div className="w-full grid place-items-center" style={{ height: thumb }}>
                  No image
                </div>
              )}
              <div className="flex items-center justify-between px-2 py-1 text-xs border-t bg-gray-50">
                {dup ? (
                  <span className="inline-flex items-center gap-1 text-emerald-700">
                    <span className="inline-block w-3 h-3 rounded-full bg-emerald-500"></span>
                    In gallery
                  </span>
                ) : (
                  <input
                    type="checkbox"
                    checked={isSel}
                    readOnly
                    className="accent-blue-600"
                    onClick={(e) => { e.preventDefault(); toggle(it.id, false); }}
                  />
                )}
                {showTitles ? (
                  <span className="truncate ml-2" title={it.title || ""}>
                    {it.title || it.id}
                  </span>
                ) : (
                  <span className="opacity-60 truncate ml-2">{it.id}</span>
                )}
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}
