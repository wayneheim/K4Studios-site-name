// Photo Shoot Scraper 26-api: owner-authorized URL and metadata capture.
//
// New files and append operations share the existing galleryData format.

import { useState, useEffect, useCallback, useRef } from "react";
import { readCaptureResponse } from "../utils/photoShootCaptureResponse.mjs";

const API_BASE = "/.netlify/functions/photoShootScraperApi";

const PHOTO_SHOOTS_URL = "https://wayne-heim.smugmug.com/Other/Photo-Shoots";

function galleryFileName(value) {
  if (!value.trim()) return "";
  try {
    const url = new URL(value.trim(), "https://wayne-heim.smugmug.com/");
    if (!["http:", "https:"].includes(url.protocol)) return "";
    const galleryPath = url.pathname.replace(/\/i-[A-Za-z0-9]+(?:\/.*)?$/, "");
    const segment = galleryPath.split("/").filter(Boolean).pop() || "";
    return decodeURIComponent(segment)
      .replace(/[<>:"/\\|?*\u0000-\u001f]/g, "-")
      .replace(/\.mjs$/i, "")
      .replace(/^[.\s]+|[.\s]+$/g, "");
  } catch { return ""; }
}

async function captureAction(action, body) {
  for (let attempt=0;;attempt++) {
    try {
      const response = await fetch(`${API_BASE}?action=${action}`, {
        method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body),
      });
      return await readCaptureResponse(response);
    } catch(error) {
      if(attempt>=2 || error.retryable===false)throw error;
      await new Promise(resolve=>setTimeout(resolve,400*2**attempt));
    }
  }
}

function FolderTree({ node, level = 0, onSelectFile, onSelectFolder, selectedPath, selectedFolder }) {
  const [expanded, setExpanded] = useState(level < 2);
  const indent = level * 16;

  if (!node) return null;

  const hasChildren = (node.children?.folders?.length > 0) || (node.children?.files?.length > 0);
  const isSelectedFolder = selectedFolder === node.path;

  return (
    <div>
      <div
        className={`flex items-center gap-2 py-1.5 px-2 cursor-pointer hover:bg-amber-900/30 rounded transition-colors ${
          isSelectedFolder ? "bg-amber-800/40 ring-1 ring-amber-600" : ""
        }`}
        style={{ paddingLeft: indent + 8 }}
        onClick={() => {
          setExpanded(!expanded);
          onSelectFolder?.(node.path);
        }}
      >
        <span className="text-amber-500">{expanded ? "📂" : "📁"}</span>
        <span className="text-stone-200 font-medium">{node.name}</span>
        {hasChildren && (
          <span className="text-stone-500 text-xs ml-auto">
            {node.children?.files?.length || 0}
          </span>
        )}
      </div>

      {expanded && node.children && (
        <>
          {node.children.folders?.map((folder) => (
            <FolderTree
              key={folder.path}
              node={folder}
              level={level + 1}
              onSelectFile={onSelectFile}
              onSelectFolder={onSelectFolder}
              selectedPath={selectedPath}
              selectedFolder={selectedFolder}
            />
          ))}
          {node.children.files?.map((file) => (
            <div
              key={file.path}
              className={`flex items-center gap-2 py-1.5 px-2 cursor-pointer hover:bg-green-900/30 rounded transition-colors ${
                selectedPath === file.path ? "bg-green-800/40 ring-1 ring-green-500" : ""
              }`}
              style={{ paddingLeft: indent + 24 }}
              onClick={() => onSelectFile?.(file.path)}
            >
              <span className="text-green-500">📄</span>
              <span className="text-stone-300">{file.name}</span>
            </div>
          ))}
        </>
      )}
    </div>
  );
}

export default function PhotoShootScraperApi() {
  // Core state
  const [mode, setMode] = useState(null); // null | 'new' | 'existing'
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState(null);
  const [status, setStatus] = useState("");

  // Folder tree
  const [tree, setTree] = useState(null);
  const [scraperVersion, setScraperVersion] = useState("26-api");

  // For NEW mode
  const [selectedFolder, setSelectedFolder] = useState("src/data/Other/Photo-Shoots");
  const [newSubfolder, setNewSubfolder] = useState("");
  const [newFileName, setNewFileName] = useState("");
  const autoFileName = useRef("");

  // For EXISTING mode  
  const [selectedPath, setSelectedPath] = useState("");
  const [existingData, setExistingData] = useState(null);

  // Scraping state
  const [scraping, setScraping] = useState(false);
  const [scrapeResult, setScrapeResult] = useState(null);
  const [galleryUrl, setGalleryUrl] = useState("");
  const [committing, setCommitting] = useState(false);
  const cancelCapture = useRef(false);

  function updateGalleryUrl(value) {
    setGalleryUrl(value);
    const previousSuggestion = autoFileName.current;
    const suggestion = galleryFileName(value);
    setNewFileName(current => !current.trim() || current === previousSuggestion ? suggestion : current);
    autoFileName.current = suggestion;
  }

  // Load folder tree
  const loadTree = useCallback(async () => {
    try {
      const res = await fetch(`${API_BASE}?action=list`);
      const data = await readCaptureResponse(res);
      setTree({
        name: "Photo-Shoots",
        path: data.root,
        children: data.tree
      });
      if (data.scraperVersion) setScraperVersion(data.scraperVersion);
    } catch (e) {
      setError(e.message);
    }
  }, []);

  useEffect(() => {
    loadTree();
  }, [loadTree]);

  // Load existing file when selected
  const loadExistingFile = async (filePath) => {
    setLoading(true);
    setError(null);
    try {
      const res = await fetch(`${API_BASE}?action=read&path=${encodeURIComponent(filePath)}`);
      const data = await readCaptureResponse(res);
      setExistingData(data);
      setStatus(`Loaded ${data.count} existing images`);
    } catch (e) {
      setError(e.message);
    } finally {
      setLoading(false);
    }
  };

  // Create subfolder
  const createSubfolder = async () => {
    if (scraping || !newSubfolder.trim()) return;
    setLoading(true);
    try {
      const folderPath = `${selectedFolder}/${newSubfolder}`.replace(/\/+/g, "/");
      const res = await fetch(`${API_BASE}?action=createFolder`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ folderPath })
      });
      const data = await readCaptureResponse(res);
      setSelectedFolder(data.path);
      setNewSubfolder("");
      setStatus(`Created: ${data.path}`);
      loadTree();
    } catch (e) {
      setError(e.message);
    } finally {
      setLoading(false);
    }
  };

  // Read API batches into a local staging session; publish the .mjs only at completion.
  const startScrape = async () => {
    cancelCapture.current = false;
    setScraping(true); setError(null); setScrapeResult(null);
    try {
      if (!galleryUrl.trim()) throw new Error("Paste the SmugMug gallery URL first.");
      let outputPath;
      if (mode === "new") {
        if (!newFileName.trim()) throw new Error("Enter a filename for the new shoot.");
        const name = newFileName.trim();
        outputPath = selectedFolder + "/" + (name.endsWith(".mjs") ? name : name + ".mjs");
      } else {
        if (!selectedPath) throw new Error("Select a file to update.");
        outputPath = selectedPath;
      }
      setStatus("Opening the SmugMug gallery…");
      let progress = await captureAction("start", {galleryUrl:galleryUrl.trim(), outputPath, isNewFile:mode === "new"});
      while (!progress.complete) {
        if (cancelCapture.current) {setStatus("Capture stopped. Progress is saved; Capture Gallery resumes it. The destination file is unchanged."); return;}
        setStatus("Reading " + progress.gallery.name + ": " + progress.scanned + " / " + progress.gallery.total + " images; " + progress.captured + " new.");
        progress = await captureAction("next", {sessionId:progress.sessionId});
      }
      if (cancelCapture.current) {setStatus("Capture stopped. Progress is saved; Capture Gallery resumes it. The destination file is unchanged."); return;}
      setCommitting(true);
      setStatus("Saving the completed capture…");
      const result = await captureAction("commit", {sessionId:progress.sessionId});
      setScrapeResult(result);
      await loadTree();
      if (mode === "existing") await loadExistingFile(outputPath);
      setStatus(result.unchanged ? "No new photographs found. The destination file is unchanged." : "Done! " + result.stats.added + " new images saved to " + result.path + ".");
    } catch (error) {
      setError(error.message);
      setStatus("Saved capture progress is kept. Click Capture Gallery to resume with the same gallery and destination.");
    } finally {
      setScraping(false); setCommitting(false);
    }
  };

  // Handle file selection
  const handleSelectFile = (path) => {
    if (scraping) return;
    setSelectedPath(path);
    loadExistingFile(path);
  };

  // Handle folder selection
  const handleSelectFolder = (path) => {
    if (scraping) return;
    console.log("[PhotoShootScraper] Selected folder:", path);
    setSelectedFolder(path);
  };

  // Get target path display
  const getTargetPath = () => {
    if (mode === "new") {
      const fileName = newFileName ? (newFileName.endsWith(".mjs") ? newFileName : `${newFileName}.mjs`) : "[filename].mjs";
      return `${selectedFolder}/${fileName}`.replace(/\/+/g, "/");
    }
    return selectedPath || "Select a file...";
  };

  return (
    <div className="min-h-screen bg-stone-950 text-stone-200 p-6">
      <div className="max-w-6xl mx-auto">
        {/* Header */}
        <div className="mb-6">
          <h1 className="text-3xl font-bold text-amber-500 mb-2">📸 Photo Shoot Scraper 26-api</h1>
          <p className="text-stone-400">SmugMug → <code className="text-amber-400">/Other/Photo-Shoots</code></p>
          {scraperVersion && <p className="text-xs text-green-400 mt-1">🔧 Engine: <code className="bg-green-900/50 px-1 rounded">{scraperVersion}</code></p>}
        </div>

        <a href="/admin/PhotoShootScraperBrowser" className="inline-block mb-5 text-sm text-stone-400 underline hover:text-stone-200">Browser version v22</a>

        {/* Error/Status */}
        {error && (
          <div className="bg-red-900/50 border border-red-700 text-red-200 rounded-lg p-4 mb-4">
            ❌ {error}
            <button onClick={() => setError(null)} className="float-right text-red-400">✕</button>
          </div>
        )}
        {status && (
          <div className="bg-stone-800 border border-stone-600 rounded-lg p-3 mb-4">
            {status}
          </div>
        )}

        {/* Mode Selection - if not chosen yet */}
        {!mode && (
          <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
            <button
              onClick={() => setMode("new")}
              className="bg-stone-900 border-2 border-amber-600 hover:bg-amber-900/30 rounded-xl p-8 text-left transition-colors"
            >
              <div className="text-4xl mb-4">🆕</div>
              <h2 className="text-2xl font-bold text-amber-400 mb-2">New Photo Shoot</h2>
              <p className="text-stone-400">
                Create a new folder structure and .mjs file for a fresh photo shoot scrape.
              </p>
            </button>

            <button
              onClick={() => setMode("existing")}
              className="bg-stone-900 border-2 border-green-600 hover:bg-green-900/30 rounded-xl p-8 text-left transition-colors"
            >
              <div className="text-4xl mb-4">📝</div>
              <h2 className="text-2xl font-bold text-green-400 mb-2">Add to Existing</h2>
              <p className="text-stone-400">
                Select an existing .mjs file and add newly scraped images to it.
              </p>
            </button>
          </div>
        )}

        {/* Main Interface - after mode is chosen */}
        {mode && (
          <div className="space-y-6">
            {/* Back button */}
            <button
              disabled={scraping}
              onClick={() => {
                setMode(null);
                setSelectedPath("");
                setExistingData(null);
                setScrapeResult(null);
              }}
              className="text-stone-400 hover:text-stone-200"
            >
              ← Back to mode selection
            </button>

            <div className="bg-stone-900 border border-stone-700 rounded-lg p-4 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <h3 className="text-lg font-semibold text-amber-400">Choose a SmugMug gallery</h3>
                <a href={PHOTO_SHOOTS_URL} target="_blank" rel="noopener noreferrer" className="px-4 py-2 bg-blue-600 hover:bg-blue-700 text-white rounded font-medium">Open Photo Shoots</a>
              </div>
              <p className="text-stone-400">Open Photo Shoots, choose the gallery you want to capture, then copy and paste that gallery’s address below.</p>
              <label htmlFor="capture-gallery-url" className="block text-stone-300">Gallery URL</label>
              <input id="capture-gallery-url" type="text" inputMode="url" value={galleryUrl} onChange={event => updateGalleryUrl(event.target.value)} disabled={scraping} placeholder="https://wayne-heim.smugmug.com/Other/Photo-Shoots/…" className="w-full bg-stone-800 border border-stone-600 rounded px-3 py-2" />
              <p className="text-sm text-stone-400">Captures metadata and image URLs, including X2 and original. Images are not downloaded.</p>
            </div>

            <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
              {/* Left: Folder Tree */}
              <div className="bg-stone-900 border border-stone-700 rounded-lg p-4">
                <div className="flex items-center justify-between mb-3">
                  <h3 className="text-lg font-semibold text-amber-400">
                    {mode === "new" ? "📁 Select Target Folder" : "📄 Select File to Update"}
                  </h3>
                  <button onClick={loadTree} className="text-stone-400 hover:text-white text-sm">
                    🔄
                  </button>
                </div>

                <div className="max-h-[400px] overflow-y-auto bg-stone-950 border border-stone-700 rounded-lg p-2">
                  {tree ? (
                    <FolderTree
                      node={tree}
                      onSelectFile={handleSelectFile}
                      onSelectFolder={handleSelectFolder}
                      selectedPath={selectedPath}
                      selectedFolder={mode === "new" ? selectedFolder : ""}
                    />
                  ) : (
                    <div className="text-stone-500 py-4 text-center">Loading...</div>
                  )}
                </div>
              </div>

              {/* Right: Configuration */}
              <div className="space-y-4">
                {/* NEW mode options */}
                {mode === "new" && (
                  <div className="bg-stone-900 border border-stone-700 rounded-lg p-4 space-y-4">
                    <h3 className="text-lg font-semibold text-amber-400">➕ New Photo Shoot</h3>
                    
                    <div>
                      <label className="block text-stone-400 text-sm mb-1">Target Folder</label>
                      <div className="bg-stone-800 rounded px-3 py-2 text-stone-300 font-mono text-sm">
                        {selectedFolder}
                      </div>
                    </div>

                    <div>
                      <label className="block text-stone-400 text-sm mb-1">Create Subfolder (optional)</label>
                      <div className="flex gap-2">
                        <input
                          type="text"
                          value={newSubfolder}
                          disabled={scraping}
                          onChange={(e) => setNewSubfolder(e.target.value)}
                          placeholder="e.g., Texas/Dallas-25"
                          className="flex-1 bg-stone-800 border border-stone-600 rounded px-3 py-2"
                        />
                        <button
                          onClick={createSubfolder}
                          disabled={!newSubfolder.trim() || loading || scraping}
                          className="px-4 py-2 bg-stone-700 hover:bg-stone-600 rounded disabled:opacity-50"
                        >
                          Create
                        </button>
                      </div>
                    </div>

                    <div>
                      <label htmlFor="capture-file-name" className="block text-stone-400 text-sm mb-1">New File Name *</label>
                      <input
                        id="capture-file-name"
                        type="text"
                        value={newFileName}
                        disabled={scraping}
                        onChange={(e) => setNewFileName(e.target.value)}
                        placeholder="e.g., MyShoot-25"
                        className="w-full bg-stone-800 border border-stone-600 rounded px-3 py-2"
                      />
                    </div>

                    <div className="bg-stone-800 rounded p-3">
                      <span className="text-stone-500 text-sm">Will save to: </span>
                      <span className="text-amber-400 font-mono text-sm">{getTargetPath()}</span>
                    </div>
                  </div>
                )}

                {/* EXISTING mode options */}
                {mode === "existing" && (
                  <div className="bg-stone-900 border border-stone-700 rounded-lg p-4">
                    <h3 className="text-lg font-semibold text-green-400 mb-3">📝 Add to Existing</h3>
                    
                    {selectedPath ? (
                      <div className="space-y-3">
                        <div className="bg-stone-800 rounded p-3">
                          <span className="text-stone-500 text-sm">Selected: </span>
                          <span className="text-green-400 font-mono text-sm">{selectedPath}</span>
                        </div>
                        {existingData && (
                          <div className="text-stone-400">
                            Contains <strong className="text-white">{existingData.count}</strong> existing images
                          </div>
                        )}
                        <div className="bg-amber-900/30 border border-amber-700/50 rounded p-3 text-amber-200 text-sm">
                          ⚠️ Only NEW images will be added. Existing records are never modified.
                        </div>
                      </div>
                    ) : (
                      <p className="text-stone-500">← Click a .mjs file to select it</p>
                    )}
                  </div>
                )}

                {/* START SCRAPE Button */}
                <button
                  onClick={startScrape}
                  disabled={scraping || loading || !galleryUrl.trim() || (mode === "new" && !newFileName.trim()) || (mode === "existing" && !selectedPath)}
                  className="w-full py-4 bg-green-600 hover:bg-green-700 disabled:bg-stone-700 disabled:cursor-not-allowed text-white rounded-lg font-bold text-xl transition-colors"
                >
                  {scraping ? (committing ? "Saving…" : "Capturing…") : "Capture Gallery"}
                </button>

                {scraping && !committing && (
                  <button type="button" onClick={() => {cancelCapture.current = true; setStatus("Stopping after the current batch…");}} className="w-full py-2 border border-stone-600 rounded-lg">Stop Capture</button>
                )}

                {/* Scrape Result */}
                {scrapeResult && (
                  <div className="bg-green-900/30 border border-green-700 rounded-lg p-4">
                    <h3 className="text-lg font-semibold text-green-400 mb-2">✅ Capture Complete</h3>
                    {Object.keys(scrapeResult.unavailable || {}).length > 0 && <p className="text-sm text-amber-200 mb-3">SmugMug did not provide: {Object.entries(scrapeResult.unavailable).map(([field, count]) => field + " (" + count + ")").join(", ")}. Those URLs were left blank.</p>}
                    {scrapeResult.stats?.unsupported > 0 && <p className="text-sm text-stone-400 mb-3">{scrapeResult.stats.unsupported} video(s) skipped.</p>}
                    <div className="grid grid-cols-3 gap-4 text-center">
                      <div>
                        <div className="text-2xl font-bold">{scrapeResult.stats?.total || 0}</div>
                        <div className="text-stone-500 text-sm">Total Images</div>
                      </div>
                      <div>
                        <div className="text-2xl font-bold text-green-400">{scrapeResult.stats?.added || 0}</div>
                        <div className="text-green-600 text-sm">Added</div>
                      </div>
                      <div>
                        <div className="text-2xl font-bold text-stone-400">{scrapeResult.stats?.skipped || 0}</div>
                        <div className="text-stone-500 text-sm">Skipped</div>
                      </div>
                    </div>
                  </div>
                )}
              </div>
            </div>
          </div>
        )}

        {/* Footer */}
        <div className="mt-8 pt-6 border-t border-stone-800 text-center text-stone-600 text-sm">
          Forward-only discovery. All new images receive <code className="text-amber-600">first_seen</code> date.
        </div>
      </div>
    </div>
  );
}
