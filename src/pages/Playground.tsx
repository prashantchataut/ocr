import { useEffect, useRef, useState } from "react";
import { ocrClient, type LayoutMode } from "../lib/ocrClient";
import type { DocxExtracted, PdfHandle } from "../lib/document";
import { boundedSize, isAbort, throwIfAborted, validateFile } from "../lib/limits";
import {
  cardsMarkdown,
  createPage,
  documentMarkdown,
  exportJson,
  nativeResult,
  pageMarkdown,
  type PageResult,
} from "../lib/results";
import ResultEditor from "../components/ResultEditor";
type OpenDocument = { name: string; count: number } & (
  | { kind: "image"; image: HTMLImageElement | HTMLCanvasElement }
  | { kind: "pdf"; handle: PdfHandle }
  | { kind: "docx"; data: DocxExtracted }
);
/** Generates a crisp synthetic test page on canvas so visitors can try the live model in 1 click. */
function renderSampleCanvas(kind: "bilingual" | "scientific"): HTMLCanvasElement {
  const canvas = document.createElement("canvas");
  canvas.width = 1120;
  canvas.height = 620;
  const ctx = canvas.getContext("2d")!;

  ctx.fillStyle = "#fcfbf7";
  ctx.fillRect(0, 0, canvas.width, canvas.height);

  if (kind === "bilingual") {
    ctx.strokeStyle = "rgba(147, 197, 253, 0.35)";
    ctx.lineWidth = 1.5;
    for (let y = 118; y < 560; y += 82) {
      ctx.beginPath();
      ctx.moveTo(40, y);
      ctx.lineTo(1080, y);
      ctx.stroke();
    }
    ctx.strokeStyle = "rgba(244, 63, 94, 0.28)";
    ctx.beginPath();
    ctx.moveTo(116, 20);
    ctx.lineTo(116, 600);
    ctx.stroke();

    ctx.fillStyle = "#1e293b";
    ctx.font = '500 38px "Mukta", sans-serif';
    const rows = [
      "नेपालको हिमाली क्षेत्रमा स्वच्छ हावा पाइन्छ।",
      "काठमाडौं उपत्यका कला र संस्कृतिको धनी शहर हो।",
      "On-device OCR running locally in 8.9 MB.",
      "मिति: २०८३ मंसिर २८ · पृष्ठ ०१",
      "Fast Nepali & English recognition without cloud APIs.",
    ];
    rows.forEach((txt, i) => {
      ctx.fillText(txt, 146, 108 + i * 82);
    });
  } else {
    ctx.fillStyle = "#18181b";
    ctx.font = '500 36px "Inter", "Mukta", sans-serif';
    const rows = [
      "Newton's Second Law: F = m × a",
      "Quadratic Formula: x = (-b ± √(b² - 4ac)) / 2a",
      "ऊर्जा समीकरण: E = mc² (अल्बर्ट आइन्स्टाइन)",
      "Velocity v = u + at,  Area A = πr²",
      "Temperature: 273.15 K = 0 °C · Value: 99.28%",
    ];
    rows.forEach((txt, i) => {
      ctx.fillText(txt, 84, 115 + i * 92);
    });
  }
  return canvas;
}

function prepareCanvas(source: HTMLImageElement | HTMLCanvasElement, rotation = 0) {
  const width = source instanceof HTMLImageElement ? source.naturalWidth : source.width;
  const height = source instanceof HTMLImageElement ? source.naturalHeight : source.height;
  const size = boundedSize(width, height);
  const swap = rotation % 180 !== 0;
  const canvas = document.createElement("canvas");
  canvas.width = swap ? size.height : size.width;
  canvas.height = swap ? size.width : size.height;
  const ctx = canvas.getContext("2d", { willReadFrequently: true });
  if (!ctx) throw new Error("Your browser could not create a document preview.");
  ctx.fillStyle = "white";
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.translate(canvas.width / 2, canvas.height / 2);
  ctx.rotate((rotation * Math.PI) / 180);
  ctx.drawImage(source, -size.width / 2, -size.height / 2, size.width, size.height);
  return canvas;
}
export default function Playground() {
  const [mode, setMode] = useState<LayoutMode>("auto");
  const [doc, setDoc] = useState<OpenDocument | null>(null);
  const [page, setPage] = useState(1);
  const [pages, setPages] = useState<Record<number, PageResult>>({});
  const [preview, setPreview] = useState<{ url: string; width: number; height: number } | null>(null);
  const [rotation, setRotation] = useState(0);
  const [showBoxes, setShowBoxes] = useState(true);
  const [active, setActive] = useState<number | null>(null);
  const [allView, setAllView] = useState(false);
  const [exportFields, setExportFields] = useState(false);
  const [busy, setBusy] = useState(false);
  const [status, setStatus] = useState("");
  const [progress, setProgress] = useState<number | null>(null);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [cached, setCached] = useState(false);
  const [dragging, setDragging] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);
  const docRef = useRef<OpenDocument | null>(null);
  const pagesRef = useRef<Record<number, PageResult>>({});
  const controller = useRef<AbortController | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const previewUrl = useRef<string | null>(null);
  const announceTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const announce = (text: string) => {
    clearTimeout(announceTimer.current);
    setNotice(text);
    announceTimer.current = setTimeout(() => setNotice(""), 4500);
  };
  const savePage = (result: PageResult) => {
    pagesRef.current = { ...pagesRef.current, [result.page]: result };
    setPages(pagesRef.current);
  };
  const replacePreview = async (canvas: HTMLCanvasElement, signal: AbortSignal) => {
    const blob = await new Promise<Blob>((resolve, reject) =>
      canvas.toBlob(
        (value) => (value ? resolve(value) : reject(new Error("Unable to create the preview."))),
        "image/jpeg",
        0.94
      )
    );
    throwIfAborted(signal);
    const url = URL.createObjectURL(blob);
    if (previewUrl.current) URL.revokeObjectURL(previewUrl.current);
    previewUrl.current = url;
    canvasRef.current = canvas;
    setPreview({ url, width: canvas.width, height: canvas.height });
  };
  const perform = async (action: (signal: AbortSignal) => Promise<void>) => {
    controller.current?.abort();
    ocrClient.cancel();
    const owner = new AbortController();
    controller.current = owner;
    setBusy(true);
    setError("");
    setNotice("");
    setProgress(null);
    try {
      await action(owner.signal);
    } catch (err) {
      if (controller.current === owner && !isAbort(err))
        setError(err instanceof Error ? err.message : "Unable to read this document. Try another file.");
    } finally {
      if (controller.current === owner) {
        controller.current = null;
        setBusy(false);
        setStatus("");
        setProgress(null);
      }
    }
  };
  const showPage = async (
    document: OpenDocument,
    number: number,
    signal: AbortSignal,
    selectedMode = mode,
    reuse = false,
    angle = 0
  ) => {
    if (reuse && pagesRef.current[number]) angle = pagesRef.current[number].rotation ?? 0;
    setPage(number);
    setExportFields(false);
    setActive(null);
    setRotation(angle);
    setStatus("Opening page " + number + "…");
    if (document.kind === "docx" && (!document.data.embeddedImages.length || number === 0)) {
      if (!reuse || !pagesRef.current[number])
        savePage({
          ...createPage(nativeResult(document.data.lines, document.data.tables), number),
          blockOrder: document.data.blocks
            .filter((b) => b.kind !== "image")
            .map((b) => (b.kind === "text" ? "line" : "table")),
        });
      setAllView(false);
      return;
    }
    let source: HTMLImageElement | HTMLCanvasElement;
    if (document.kind === "pdf") source = await document.handle.renderPage(number, signal);
    else if (document.kind === "docx") {
      const image = document.data.embeddedImages[number - 1];
      const { decodeImage } = await import("../lib/document");
      throwIfAborted(signal);
      source = await decodeImage(new Blob([new Uint8Array(image.bytes)], { type: image.mime }), signal);
    } else source = document.image;
    throwIfAborted(signal);
    const canvas = prepareCanvas(source, angle);
    await replacePreview(canvas, signal);
    if (reuse && pagesRef.current[number]) return;
    if (document.kind === "pdf" && selectedMode === "auto") {
      const lines = await document.handle.readText(number, signal, true);
      throwIfAborted(signal);
      if (lines.length) {
        savePage({ ...createPage(nativeResult(lines), number), rotation: angle, mode: selectedMode });
        return;
      }
    }
    const result = await ocrClient.run(canvas, selectedMode, {
      signal,
      onStatus: (text, pct) => {
        setStatus(text);
        if (pct !== undefined) setProgress(pct);
      },
    });
    throwIfAborted(signal);
    savePage({ ...createPage(result, number), rotation: angle, mode: selectedMode });
  };
  const releaseDocument = () => {
    if (docRef.current?.kind === "pdf") docRef.current.handle.destroy();
    docRef.current = null;
    setDoc(null);
    canvasRef.current = null;
    if (previewUrl.current) URL.revokeObjectURL(previewUrl.current);
    previewUrl.current = null;
    setPreview(null);
    pagesRef.current = {};
    setPages({});
    setPage(1);
    setActive(null);
    setRotation(0);
    setAllView(false);
  };
  const installDocument = (next: OpenDocument) => {
    docRef.current = next;
    setDoc(next);
  };
  const handleFile = async (file: File) => {
    try {
      validateFile(file);
    } catch (err) {
      setError((err as Error).message);
      return;
    }
    const extension = file.name.split(".").pop()?.toLowerCase();
    if (
      !file.type.startsWith("image/") &&
      !["pdf", "docx", "png", "jpg", "jpeg", "webp", "bmp", "gif"].includes(extension ?? "")
    ) {
      setError("Choose an image, PDF, or Word (.docx) file.");
      return;
    }
    await perform(async (signal) => {
      releaseDocument();
      setStatus("Opening " + file.name + "…");
      const { loadPdfDocument, loadDocxDocument, decodeImage } = await import("../lib/document");
      throwIfAborted(signal);
      let next: OpenDocument;
      if (extension === "pdf" || file.type === "application/pdf") {
        const handle = await loadPdfDocument(file, signal);
        if (signal.aborted) {
          handle.destroy();
          throwIfAborted(signal);
        }
        next = { name: file.name, count: handle.numPages, kind: "pdf", handle };
      } else if (extension === "docx") {
        const data = await loadDocxDocument(file, signal);
        throwIfAborted(signal);
        next = { name: file.name, count: Math.max(1, data.embeddedImages.length), kind: "docx", data };
      } else {
        const image = await decodeImage(file, signal);
        throwIfAborted(signal);
        next = { name: file.name, count: 1, kind: "image", image };
      }
      installDocument(next);
      await showPage(next, 1, signal);
    });
  };
  const onPaste = useRef(handleFile);
  onPaste.current = handleFile;
  useEffect(() => {
    const unsubscribe = ocrClient.subscribeCache(setCached);
    const paste = (event: ClipboardEvent) => {
      const item = Array.from(event.clipboardData?.items ?? []).find((i) => i.type.startsWith("image/"));
      const file = item?.getAsFile();
      if (file) {
        event.preventDefault();
        void onPaste.current(file);
      }
    };
    window.addEventListener("paste", paste);
    return () => {
      window.removeEventListener("paste", paste);
      unsubscribe();
      controller.current?.abort();
      ocrClient.cancel();
      if (docRef.current?.kind === "pdf") docRef.current.handle.destroy();
      if (previewUrl.current) URL.revokeObjectURL(previewUrl.current);
      clearTimeout(announceTimer.current);
    };
  }, []);
  const stop = () => {
    controller.current?.abort();
    ocrClient.cancel();
    announce("Stopped. Completed pages are kept.");
  };
  const clear = () => {
    controller.current?.abort();
    controller.current = null;
    ocrClient.cancel();
    releaseDocument();
    setBusy(false);
    setStatus("");
    setProgress(null);
    setError("");
    setNotice("");
  };
  const rerun = (selectedMode = mode, angle = rotation) => {
    if (!doc) return;
    setAllView(false);
    void perform((signal) => showPage(doc, page, signal, selectedMode, false, angle));
  };
  const runAll = () => {
    if (!doc) return;
    const current = doc;
    void perform(async (signal) => {
      setAllView(true);
      for (let number = 1; number <= current.count; number++) {
        throwIfAborted(signal);
        if (pagesRef.current[number]) continue;
        await showPage(current, number, signal);
      }
      announce("All pages are ready. Review the result before exporting.");
    });
  };
  const current = pages[page];
  const nativeOnly = doc?.kind === "docx" && (!doc.data.embeddedImages.length || page === 0);
  const completed = Object.keys(pages).filter((key) => Number(key) > 0).length;
  const docx = doc?.kind === "docx" ? doc.data : undefined;
  const hasNative = Boolean(docx && (docx.lines.length || docx.tables.length));
  const hasDocumentParts = Boolean(doc && (doc.count > 1 || (docx?.embeddedImages.length && hasNative)));
  const text =
    allView && doc
      ? documentMarkdown(pages, doc.count, docx)
      : current
        ? exportFields && current.cards.length
          ? cardsMarkdown(current)
          : pageMarkdown(current)
        : "";
  const copy = async (value = text) => {
    try {
      await navigator.clipboard.writeText(value);
      announce("Copied to clipboard.");
    } catch {
      setError("Clipboard access was blocked. Select the text and copy it, or download the result.");
    }
  };
  const download = (format: "md" | "json" | "fields") => {
    const value =
      format === "json"
        ? exportJson(pages, doc?.name ?? "document", docx, doc?.count)
        : format === "fields" && current
          ? cardsMarkdown(current)
          : text;
    const blob = new Blob([value], {
      type: format === "json" ? "application/json;charset=utf-8" : "text/markdown;charset=utf-8",
    });
    const url = URL.createObjectURL(blob),
      link = document.createElement("a");
    link.href = url;
    link.download =
      (doc?.name.replace(/\.[^.]+$/, "") || "glyph-output") + (format === "json" ? ".json" : ".md");
    link.click();
    document.querySelector(".export-menu")?.removeAttribute("open");
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  };
  const sample = (kind: "bilingual" | "scientific") =>
    void perform(async (signal) => {
      releaseDocument();
      await document.fonts.ready;
      throwIfAborted(signal);
      const next: OpenDocument = {
        kind: "image",
        image: renderSampleCanvas(kind),
        name: kind === "bilingual" ? "nepali-english-sample.png" : "scientific-sample.png",
        count: 1,
      };
      installDocument(next);
      await showPage(next, 1, signal);
    });
  const nativePdf = () => {
    if (doc?.kind !== "pdf") return;
    const handle = doc.handle;
    void perform(async (signal) => {
      setStatus("Reading the PDF text layer…");
      const lines = await handle.readText(page, signal);
      throwIfAborted(signal);
      if (!lines.length) throw new Error("This page has no text layer. Use OCR for scanned pages.");
      savePage(createPage(nativeResult(lines), page));
      setAllView(false);
      announce("PDF text extracted. Text inside scanned images still needs OCR.");
    });
  };
  const onDrop = (event: React.DragEvent) => {
    event.preventDefault();
    setDragging(false);
    const file = event.dataTransfer.files[0];
    if (file) void handleFile(file);
  };
  return (
    <div className="workbench">
      <div className="workspace-heading">
        <div>
          <h1>From document to usable text.</h1>
          <p>
            Read Nepali and English, review the details, and export with confidence. Your documents stay on
            this device.
          </p>
        </div>
        <span className="privacy-status">{cached ? "Models cached locally" : "On-device OCR · Preview"}</span>
      </div>
      <input
        ref={fileRef}
        className="sr-only"
        type="file"
        aria-label="Upload Document"
        accept="image/*,.pdf,.docx"
        onChange={(event) => {
          const file = event.target.files?.[0];
          if (file) void handleFile(file);
          event.target.value = "";
        }}
      />
      {error && (
        <div className="workspace-message error" role="alert">
          <p>{error}</p>
          <button type="button" onClick={() => setError("")}>
            Dismiss
          </button>
        </div>
      )}
      {notice && (
        <div className="workspace-message" role="status">
          <p>{notice}</p>
        </div>
      )}
      {busy && (
        <div className="job-status" role="status" aria-live="polite">
          <div>
            <strong>{status || "Preparing your document…"}</strong>
            <span>
              {doc && doc.count > 1 ? "Page " + page + " of " + doc.count + " · " : ""}
              {progress !== null ? progress + "%" : "Processing locally"}
            </span>
          </div>
          <button className="button" type="button" onClick={stop}>
            Stop
          </button>
          {progress !== null && <progress value={progress} max={100} aria-label="Model Download" />}
        </div>
      )}
      <div className="workspace-grid">
        <section className="workspace-panel document-panel" aria-label="Document">
          <div className="panel-toolbar">
            <h2>Document</h2>
            <div className="toolbar-actions">
              <button className="button" type="button" onClick={() => fileRef.current?.click()}>
                {doc ? "Replace" : "Browse Files"}
              </button>
              {doc && (
                <button className="button subtle" type="button" onClick={clear}>
                  Clear
                </button>
              )}
            </div>
          </div>
          {!doc ? (
            <div
              className={"drop-zone " + (dragging ? "dragging" : "")}
              onDragOver={(event) => {
                event.preventDefault();
                setDragging(true);
              }}
              onDragLeave={() => setDragging(false)}
              onDrop={onDrop}
            >
              <svg
                viewBox="0 0 48 48"
                width="64"
                height="64"
                fill="none"
                stroke="currentColor"
                strokeWidth="1.5"
                aria-hidden="true"
              >
                <path d="M13 5h15l9 9v29H13zM28 5v10h9M19 24h12M19 30h12M19 36h8" />
              </svg>
              <h3>Bring your document.</h3>
              <p>
                Drop an image, PDF, or Word file here.
                <br />
                You can also paste an image.
              </p>
              <button className="button primary" type="button" onClick={() => fileRef.current?.click()}>
                Choose a File
              </button>
              <span className="upload-limits">Up to 50 MB · PDFs up to 300 pages</span>
              <div className="sample-actions">
                <span>Try a sample</span>
                <button type="button" onClick={() => sample("bilingual")}>
                  Nepali &amp; English
                </button>
                <button type="button" onClick={() => sample("scientific")}>
                  Science &amp; Math
                </button>
              </div>
            </div>
          ) : (
            <>
              <div className="document-info">
                <span title={doc.name}>{doc.name}</span>
                <span>
                  {doc.kind.toUpperCase()}
                  {doc.count > 1 ? " · " + doc.count + (doc.kind === "docx" ? " scans" : " pages") : ""}
                </span>
              </div>
              {!nativeOnly && (
                <div className="document-settings">
                  <label>
                    Layout
                    <select
                      aria-label="Layout"
                      value={mode}
                      disabled={busy}
                      onChange={(e) => {
                        const next = e.target.value as LayoutMode;
                        setMode(next);
                        rerun(next);
                      }}
                    >
                      <option value="auto">Auto</option>
                      <option value="notebook">Notebook (Suppress Red Marks)</option>
                      <option value="line">Single Line</option>
                      <option value="scene">Scene</option>
                    </select>
                  </label>
                  <button
                    className="button"
                    disabled={busy || !preview}
                    type="button"
                    onClick={() => rerun(mode, (rotation + 90) % 360)}
                  >
                    Rotate 90°
                  </button>
                  <button className="button" disabled={busy} type="button" onClick={() => rerun()}>
                    Re-run Page
                  </button>
                </div>
              )}
              {hasDocumentParts && (
                <div className="page-navigation">
                  <div>
                    <button
                      className="button"
                      type="button"
                      aria-label="Previous Page"
                      disabled={busy || page <= (hasNative ? 0 : 1)}
                      onClick={() => {
                        setAllView(false);
                        void perform((signal) => showPage(doc, page - 1, signal, mode, true));
                      }}
                    >
                      ←
                    </button>
                    <label className="sr-only" htmlFor="page-select">
                      Page
                    </label>
                    <select
                      id="page-select"
                      value={page}
                      disabled={busy}
                      onChange={(e) => {
                        setAllView(false);
                        void perform((signal) => showPage(doc, Number(e.target.value), signal, mode, true));
                      }}
                    >
                      {hasNative && <option value={0}>Native Content</option>}
                      {Array.from({ length: doc.count }, (_, i) => (
                        <option key={i} value={i + 1}>
                          {doc.kind === "docx" ? "Scan " : "Page "}
                          {i + 1} / {doc.count}
                          {pages[i + 1] ? " · Ready" : ""}
                        </option>
                      ))}
                    </select>
                    <button
                      className="button"
                      type="button"
                      aria-label="Next Page"
                      disabled={busy || page === doc.count}
                      onClick={() => {
                        setAllView(false);
                        void perform((signal) => showPage(doc, page + 1, signal, mode, true));
                      }}
                    >
                      →
                    </button>
                  </div>
                  <button
                    className="button primary"
                    type="button"
                    disabled={busy || completed === doc.count}
                    onClick={runAll}
                  >
                    {completed ? "Process Remaining" : "Process All"}
                  </button>
                </div>
              )}
              {nativeOnly ? (
                <div className="native-document">
                  <h3>Word text extracted.</h3>
                  <p>
                    {docx?.lines.length} paragraphs · {docx?.tables.length} tables
                  </p>
                  <p>Review the text and tables alongside, then download your result.</p>
                </div>
              ) : (
                <div className="document-stage">
                  {preview && (
                    <div className="preview-sheet">
                      <img src={preview.url} alt={doc.name + ", page " + page} />
                      {showBoxes && current && (
                        <svg
                          className="document-overlay"
                          viewBox={"0 0 " + preview.width + " " + preview.height}
                          aria-label="Detected Text Regions"
                        >
                          {current.lines.map(
                            (line, index) =>
                              line.box[2] > 0 && (
                                <rect
                                  key={index}
                                  x={line.box[0]}
                                  y={line.box[1]}
                                  width={line.box[2]}
                                  height={line.box[3]}
                                  className={
                                    index === active ? "active-region" : line.review ? "review-region" : ""
                                  }
                                  onClick={() => {
                                    setActive(index);
                                    document.getElementById("line-" + index)?.focus();
                                  }}
                                />
                              )
                          )}
                        </svg>
                      )}
                    </div>
                  )}
                </div>
              )}
              {!nativeOnly && (
                <div className="stage-footer">
                  <label>
                    <input
                      type="checkbox"
                      checked={showBoxes}
                      onChange={(e) => setShowBoxes(e.target.checked)}
                    />{" "}
                    Show Text Regions
                  </label>
                  {doc.kind === "pdf" && (
                    <button className="button subtle" type="button" disabled={busy} onClick={nativePdf}>
                      Extract PDF Text
                    </button>
                  )}
                </div>
              )}
              {docx &&
                docx.embeddedImages.length > 0 &&
                (docx.lines.length > 0 || docx.tables.length > 0) && (
                  <div className="document-note">
                    Native text and {docx.tables.length} tables are included in the full document.{" "}
                    <button
                      className="button"
                      disabled={busy}
                      type="button"
                      onClick={() => {
                        setAllView(false);
                        void perform((signal) => showPage(doc!, 0, signal, mode, true));
                      }}
                    >
                      Review Native Content
                    </button>
                  </div>
                )}
              {docx?.warnings.map((warning) => (
                <p className="document-note" key={warning}>
                  {warning}
                </p>
              ))}
            </>
          )}
        </section>
        <section className="workspace-panel result-panel" aria-label="Extracted Text" aria-busy={busy}>
          <div className="panel-toolbar">
            <h2>Review &amp; Export</h2>
            <div className="toolbar-actions">
              <button className="button" type="button" disabled={!text || busy} onClick={() => void copy()}>
                Copy
              </button>
              <details
                className="export-menu"
                onKeyDown={(event) => {
                  if (event.key === "Escape") event.currentTarget.open = false;
                }}
              >
                <summary aria-disabled={!completed || busy}>Download</summary>
                <div>
                  <button type="button" disabled={!text || busy} onClick={() => download("md")}>
                    Text / Markdown
                  </button>
                  <button type="button" disabled={!completed || busy} onClick={() => download("json")}>
                    JSON with Page Data
                  </button>
                  {current && current.cards.length > 0 && (
                    <button type="button" disabled={busy} onClick={() => download("fields")}>
                      Identity Fields
                    </button>
                  )}
                </div>
              </details>
            </div>
          </div>
          {doc && hasDocumentParts && (
            <div className="result-scope">
              <div className="segmented">
                <button type="button" aria-pressed={!allView} onClick={() => setAllView(false)}>
                  Current Page
                </button>
                <button type="button" aria-pressed={allView} onClick={() => setAllView(true)}>
                  Full Document
                </button>
              </div>
              <span>
                {completed} / {doc.count} ready
              </span>
            </div>
          )}
          {allView ? (
            <div className="result-content">
              <p className="editor-hint">
                Pages keep their original order. Unprocessed scans are marked. Edit individual pages in
                Current Page.
              </p>
              <label className="sr-only" htmlFor="document-text">
                Full Document Text
              </label>
              <textarea id="document-text" className="full-text" value={text} readOnly />
            </div>
          ) : (
            <ResultEditor
              key={page}
              result={current}
              onChange={savePage}
              onActive={setActive}
              busy={busy}
              allowTextOverride={!(page === 0 && hasNative)}
              onViewChange={(view) => setExportFields(view === "fields")}
            />
          )}
          <div className="result-footer">
            <span>
              {current
                ? current.lines.length +
                  " lines" +
                  (current.tables.length ? " · " + current.tables.length + " tables" : "")
                : "Ready when you are"}
            </span>
            <span>
              {current?.totalMs
                ? (current.totalMs / 1000).toFixed(2) + " s · processing"
                : "Local processing"}
            </span>
          </div>
        </section>
      </div>
      <p className="workspace-footnote">
        OCR can make mistakes. Check names, dates, numbers, and identity fields against the original. Review
        markers use uncalibrated model scores.
      </p>
    </div>
  );
}
