import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { ocrClient, type LayoutMode, type LineResult, type TableResult } from "../lib/ocrClient";
import type { PdfHandle } from "../lib/document";
import { formatCitizenshipMarkdown, parseCitizenshipCards, type CitizenshipCard } from "../lib/citizenship";

type OutputView = "lines" | "tables" | "citizenship" | "plain";

type DocDeck =
  | { kind: "pdf"; handle: PdfHandle; totalPages: number }
  | { kind: "docx-images"; images: { name: string; img: HTMLImageElement }[]; totalPages: number }
  | { kind: "docx-native"; paragraphCount: number; tableCount: number };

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
      "Temperature: 273.15 K = 0 °C · Accuracy: 99.28%",
    ];
    rows.forEach((txt, i) => {
      ctx.fillText(txt, 84, 115 + i * 92);
    });
  }
  return canvas;
}

function drawRotatedCanvas(source: HTMLImageElement | HTMLCanvasElement, degrees: number): HTMLCanvasElement {
  const sw = source instanceof HTMLImageElement ? source.naturalWidth : source.width;
  const sh = source instanceof HTMLImageElement ? source.naturalHeight : source.height;
  const maxDim = 1600;
  const scale = Math.max(sw, sh) > maxDim ? maxDim / Math.max(sw, sh) : 1;
  const w = Math.max(1, Math.round(sw * scale));
  const h = Math.max(1, Math.round(sh * scale));
  const rot = ((degrees % 360) + 360) % 360;
  const swap = rot === 90 || rot === 270;
  const c = document.createElement("canvas");
  c.width = swap ? h : w;
  c.height = swap ? w : h;
  const ctx = c.getContext("2d", { willReadFrequently: true })!;
  ctx.fillStyle = "#ffffff";
  ctx.fillRect(0, 0, c.width, c.height);
  ctx.translate(c.width / 2, c.height / 2);
  ctx.rotate((rot * Math.PI) / 180);
  ctx.drawImage(source, -w / 2, -h / 2, w, h);
  return c;
}

function runOcrPromise(
  canvas: HTMLCanvasElement,
  selectedMode: LayoutMode,
  onStatus: (text: string, pct?: number | null) => void
): Promise<{ lines: LineResult[]; tables: TableResult[]; plainText: string; totalMs: number }> {
  return new Promise((resolve, reject) => {
    ocrClient.run(canvas, selectedMode, {
      onStatus,
      onLine: () => {},
      onTable: () => {},
      onDone: (lines, tables, plainText, totalMs) => resolve({ lines, tables, plainText, totalMs }),
      onError: (msg) => reject(new Error(msg)),
    });
  });
}

export default function Playground() {
  const [mode, setMode] = useState<LayoutMode>("auto");
  const [outputView, setOutputView] = useState<OutputView>("lines");
  const [showBoxes, setShowBoxes] = useState(true);
  const [rotation, setRotation] = useState(0);

  const [sourceCanvas, setSourceCanvas] = useState<HTMLCanvasElement | null>(null);
  const [previewUrl, setPreviewUrl] = useState<string | null>(null);
  const [imgSize, setImgSize] = useState<{ w: number; h: number }>({ w: 0, h: 0 });
  const [fileName, setFileName] = useState<string>("");

  const [deck, setDeck] = useState<DocDeck | null>(null);
  const [pageNum, setPageNum] = useState<number>(1);
  const [allPagesDone, setAllPagesDone] = useState(false);

  const [lines, setLines] = useState<LineResult[]>([]);
  const [tables, setTables] = useState<TableResult[]>([]);
  const [docPlainText, setDocPlainText] = useState<string>("");
  const [activeIdx, setActiveIdx] = useState<number | null>(null);
  const [totalMs, setTotalMs] = useState<number>(0);

  const [isCached, setIsCached] = useState(false);
  const [busy, setBusy] = useState(false);
  const [status, setStatus] = useState<string>("");
  const [downloadPct, setDownloadPct] = useState<number | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [isDragging, setIsDragging] = useState(false);
  const [copied, setCopied] = useState(false);

  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const rawSourceRef = useRef<HTMLImageElement | HTMLCanvasElement | null>(null);
  const previewUrlRef = useRef<string | null>(null);
  const deckRef = useRef<DocDeck | null>(null);
  const batchAbortRef = useRef(false);

  const cleanupDeck = useCallback(() => {
    if (deckRef.current?.kind === "pdf") {
      deckRef.current.handle.destroy();
    }
    deckRef.current = null;
    setDeck(null);
    setPageNum(1);
    setAllPagesDone(false);
  }, []);

  useEffect(() => {
    const unsub = ocrClient.subscribeCache(setIsCached);
    return () => {
      unsub();
      batchAbortRef.current = true;
      ocrClient.cancel();
      if (deckRef.current?.kind === "pdf") deckRef.current.handle.destroy();
      if (previewUrlRef.current) URL.revokeObjectURL(previewUrlRef.current);
    };
  }, []);

  const runOcr = useCallback(
    (canvas: HTMLCanvasElement, selectedMode: LayoutMode) => {
      batchAbortRef.current = false;
      setAllPagesDone(false);
      setBusy(true);
      setError(null);
      setLines([]);
      setTables([]);
      setDocPlainText("");
      setActiveIdx(null);
      setTotalMs(0);
      setStatus(isCached ? "Loading cached model…" : "Preparing on-device model…");

      ocrClient.run(canvas, selectedMode, {
        onStatus: (text, pct) => {
          setStatus(text);
          if (pct !== undefined) setDownloadPct(pct);
        },
        onLine: (line) => {
          setLines((prev) => [...prev, line]);
        },
        onTable: (table) => {
          setTables((prev) => [...prev, table]);
        },
        onDone: (finalLines, finalTables, plain, ms) => {
          setLines(finalLines);
          setTables(finalTables);
          setDocPlainText(plain);
          const detectedCards = parseCitizenshipCards(finalLines);
          if (detectedCards.length > 0) setOutputView("citizenship");
          else if (finalTables.length > 0) setOutputView("tables");
          else setOutputView((v) => (v === "tables" || v === "citizenship" ? "lines" : v));
          setTotalMs(ms);
          setBusy(false);
          setStatus("");
          setDownloadPct(null);
        },
        onError: (msg) => {
          setError(msg);
          setBusy(false);
          setStatus("");
          setDownloadPct(null);
        },
      });
    },
    [isCached]
  );

  const ingestSource = useCallback(
    (src: HTMLImageElement | HTMLCanvasElement, label: string, rot = 0, targetMode?: LayoutMode) => {
      rawSourceRef.current = src;
      const canvas = drawRotatedCanvas(src, rot);
      setSourceCanvas(canvas);
      setImgSize({ w: canvas.width, h: canvas.height });
      setFileName(label);
      setRotation(rot);

      canvas.toBlob(
        (blob) => {
          if (!blob) return;
          const nextUrl = URL.createObjectURL(blob);
          if (previewUrlRef.current) URL.revokeObjectURL(previewUrlRef.current);
          previewUrlRef.current = nextUrl;
          setPreviewUrl(nextUrl);
        },
        "image/jpeg",
        0.92
      );

      runOcr(canvas, targetMode ?? mode);
    },
    [mode, runOcr]
  );

  const renderDeckPage = useCallback(
    async (activeDeck: DocDeck, page: number, label: string) => {
      setPageNum(page);
      if (activeDeck.kind === "pdf") {
        setBusy(true);
        setStatus(`Rendering PDF page ${page} of ${activeDeck.totalPages}…`);
        try {
          const canvas = await activeDeck.handle.renderPage(page);
          ingestSource(canvas, label, 0);
        } catch (err) {
          setError(err instanceof Error ? err.message : "Failed to render PDF page.");
          setBusy(false);
          setStatus("");
        }
      } else if (activeDeck.kind === "docx-images") {
        const entry = activeDeck.images[page - 1];
        if (entry) ingestSource(entry.img, label, 0);
      }
    },
    [ingestSource]
  );

  const handleFile = useCallback(
    async (file: File) => {
      batchAbortRef.current = true;
      ocrClient.cancel();
      cleanupDeck();
      setError(null);

      const lower = file.name.toLowerCase();
      const isPdf = file.type === "application/pdf" || lower.endsWith(".pdf");
      const isDocx =
        file.type === "application/vnd.openxmlformats-officedocument.wordprocessingml.document" ||
        lower.endsWith(".docx");

      if (isPdf) {
        setBusy(true);
        setFileName(file.name);
        setStatus("Opening PDF…");
        try {
          const { loadPdfDocument } = await import("../lib/document");
          const handle = await loadPdfDocument(file);
          const nextDeck: DocDeck = { kind: "pdf", handle, totalPages: handle.numPages };
          deckRef.current = nextDeck;
          setDeck(nextDeck);
          await renderDeckPage(nextDeck, 1, file.name);
        } catch (err) {
          setError(err instanceof Error ? err.message : "Could not open that PDF.");
          setBusy(false);
          setStatus("");
        }
        return;
      }

      if (isDocx) {
        setBusy(true);
        setFileName(file.name);
        setStatus("Reading Word document…");
        try {
          const { loadDocxDocument } = await import("../lib/document");
          const extracted = await loadDocxDocument(file);

          if (extracted.embeddedImages.length > 0 && extracted.lines.length === 0 && extracted.tables.length === 0) {
            // Scanned Word doc containing embedded images → run Glyph OCR on each scan
            const nextDeck: DocDeck = {
              kind: "docx-images",
              images: extracted.embeddedImages,
              totalPages: extracted.embeddedImages.length,
            };
            deckRef.current = nextDeck;
            setDeck(nextDeck);
            await renderDeckPage(nextDeck, 1, file.name);
          } else {
            // Native Word text & tables extracted directly
            if (previewUrlRef.current) {
              URL.revokeObjectURL(previewUrlRef.current);
              previewUrlRef.current = null;
            }
            rawSourceRef.current = null;
            setSourceCanvas(null);
            setPreviewUrl(null);
            setImgSize({ w: 0, h: 0 });
            const nextDeck: DocDeck = {
              kind: "docx-native",
              paragraphCount: extracted.lines.length,
              tableCount: extracted.tables.length,
            };
            deckRef.current = nextDeck;
            setDeck(nextDeck);
            setLines(extracted.lines);
            setTables(extracted.tables);
            setDocPlainText(extracted.plainText);
            setOutputView(extracted.tables.length > 0 ? "tables" : "plain");
            setTotalMs(1);
            setBusy(false);
            setStatus("");
          }
        } catch (err) {
          setError(err instanceof Error ? err.message : "Could not read that .docx file.");
          setBusy(false);
          setStatus("");
        }
        return;
      }

      if (!file.type.startsWith("image/")) {
        setError("Please upload an image (PNG, JPG, WebP), PDF, or Word (.docx) file.");
        return;
      }

      const objectUrl = URL.createObjectURL(file);
      const img = new Image();
      img.onload = () => {
        URL.revokeObjectURL(objectUrl);
        ingestSource(img, file.name, 0);
      };
      img.onerror = () => {
        URL.revokeObjectURL(objectUrl);
        setError("Could not decode that image.");
      };
      img.src = objectUrl;
    },
    [cleanupDeck, ingestSource, renderDeckPage]
  );

  const handleRunAllPages = useCallback(async () => {
    const activeDeck = deckRef.current;
    if (!activeDeck || activeDeck.kind === "docx-native" || activeDeck.totalPages <= 1) return;

    batchAbortRef.current = false;
    setBusy(true);
    setError(null);
    setAllPagesDone(false);

    const allLines: LineResult[] = [];
    const allTables: TableResult[] = [];
    const pageTexts: string[] = [];
    let sumMs = 0;

    try {
      for (let p = 1; p <= activeDeck.totalPages; p++) {
        if (batchAbortRef.current) return;
        setPageNum(p);
        setStatus(`Page ${p}/${activeDeck.totalPages} · rendering…`);

        const src =
          activeDeck.kind === "pdf"
            ? await activeDeck.handle.renderPage(p)
            : activeDeck.images[p - 1].img;
        const canvas = drawRotatedCanvas(src, 0);
        rawSourceRef.current = src;
        setSourceCanvas(canvas);
        setImgSize({ w: canvas.width, h: canvas.height });

        canvas.toBlob(
          (blob) => {
            if (!blob) return;
            const nextUrl = URL.createObjectURL(blob);
            if (previewUrlRef.current) URL.revokeObjectURL(previewUrlRef.current);
            previewUrlRef.current = nextUrl;
            setPreviewUrl(nextUrl);
          },
          "image/jpeg",
          0.9
        );

        const res = await runOcrPromise(canvas, mode, (txt, pct) => {
          setStatus(`Page ${p}/${activeDeck.totalPages} · ${txt}`);
          if (pct !== undefined) setDownloadPct(pct);
        });
        if (batchAbortRef.current) return;

        sumMs += res.totalMs;
        allLines.push(...res.lines);
        allTables.push(...res.tables);
        pageTexts.push(`## Page ${p}\n\n${res.plainText || res.lines.map((l) => l.text).join("\n")}`);

        setLines([...allLines]);
        setTables([...allTables]);
        setDocPlainText(pageTexts.join("\n\n"));
        setTotalMs(sumMs);
      }
      setAllPagesDone(true);
      setOutputView("plain");
    } catch (err) {
      if (!batchAbortRef.current) {
        setError(err instanceof Error ? err.message : "Failed while reading multi-page document.");
      }
    } finally {
      setBusy(false);
      setStatus("");
      setDownloadPct(null);
    }
  }, [mode]);

  useEffect(() => {
    const onPaste = (e: ClipboardEvent) => {
      const items = e.clipboardData?.items;
      if (!items) return;
      for (const item of items) {
        if (item.type.startsWith("image/")) {
          const f = item.getAsFile();
          if (f) handleFile(f);
          break;
        }
      }
    };
    window.addEventListener("paste", onPaste);
    return () => window.removeEventListener("paste", onPaste);
  }, [handleFile]);

  const handleModeChange = (next: LayoutMode) => {
    setMode(next);
    if (sourceCanvas) runOcr(sourceCanvas, next);
  };

  const handleRotate = () => {
    if (!rawSourceRef.current) return;
    const nextRot = (rotation + 90) % 360;
    ingestSource(rawSourceRef.current, fileName, nextRot);
  };

  const handleCancel = () => {
    batchAbortRef.current = true;
    ocrClient.cancel();
    setBusy(false);
    setStatus("");
    setDownloadPct(null);
  };

  const handleClear = () => {
    batchAbortRef.current = true;
    ocrClient.cancel();
    cleanupDeck();
    rawSourceRef.current = null;
    if (previewUrlRef.current) {
      URL.revokeObjectURL(previewUrlRef.current);
      previewUrlRef.current = null;
    }
    setSourceCanvas(null);
    setPreviewUrl(null);
    setImgSize({ w: 0, h: 0 });
    setFileName("");
    setLines([]);
    setTables([]);
    setDocPlainText("");
    setActiveIdx(null);
    setTotalMs(0);
    setBusy(false);
    setStatus("");
    setDownloadPct(null);
    setError(null);
    setRotation(0);
  };

  const handleSample = (kind: "bilingual" | "scientific") => {
    cleanupDeck();
    const sample = renderSampleCanvas(kind);
    ingestSource(
      sample,
      kind === "bilingual" ? "nepali-notebook-sample.png" : "scientific-formula-sample.png",
      0,
      "notebook"
    );
  };

  const citizenshipCards: CitizenshipCard[] = useMemo(() => parseCitizenshipCards(lines), [lines]);
  const plainText =
    outputView === "citizenship" && citizenshipCards.length > 0
      ? formatCitizenshipMarkdown(citizenshipCards)
      : docPlainText || lines.map((l) => l.text).join("\n");
  const avgConf = lines.length
    ? Math.round((lines.reduce((s, l) => s + l.confidence, 0) / lines.length) * 100)
    : 0;
  const hasDocLoaded = Boolean(previewUrl || deck);

  const handleCopy = async () => {
    if (!plainText) return;
    await navigator.clipboard.writeText(plainText);
    setCopied(true);
    setTimeout(() => setCopied(false), 1600);
  };

  const handleDownload = () => {
    if (!plainText) return;
    const isMd = tables.length > 0 || allPagesDone || (outputView === "citizenship" && citizenshipCards.length > 0);
    const ext = isMd ? ".md" : ".txt";
    const mime = isMd ? "text/markdown;charset=utf-8" : "text/plain;charset=utf-8";
    const blob = new Blob([plainText], { type: mime });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = (fileName.replace(/\.[^.]+$/, "") || "glyph-output") + ext;
    a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <div className="space-y-7">
      {/* Compact Editorial Header */}
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div className="space-y-1.5">
          <div className="inline-flex items-center gap-2 text-[11px] font-mono uppercase tracking-wider text-blue-700 dark:text-blue-400">
            <span className="w-1.5 h-1.5 rounded-full bg-blue-600 dark:bg-blue-400" />
            <span>Early Preview · Ongoing Research</span>
          </div>
          <h1 className="font-display text-4xl sm:text-[44px] leading-[1.06] tracking-tight text-zinc-950 dark:text-zinc-50">
            On-device Nepali &amp; English OCR
          </h1>
          <p className="text-[14px] text-zinc-600 dark:text-zinc-400 max-w-2xl">
            Drop an image, multi-page PDF, Word (.docx), or bordered table. Powered by{" "}
            <span className="font-medium text-zinc-900 dark:text-zinc-100">Glyph Core</span> (6.1M params · 8.93 MB INT8) running locally in a background Web Worker.
          </p>
        </div>

        <div className="inline-flex items-center gap-2 self-start sm:self-end rounded-full border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-900 px-3 py-1.5 text-[12px] text-zinc-600 dark:text-zinc-400 shrink-0">
          <span
            className={`w-2 h-2 rounded-full ${
              busy ? "bg-blue-600 dark:bg-blue-400 animate-pulse" : isCached ? "bg-emerald-500" : "bg-zinc-300 dark:bg-zinc-600"
            }`}
          />
          <span className="font-mono text-[11px]">
            {busy
              ? status || "Running…"
              : isCached
                ? "Cached locally · 8.93 MB INT8"
                : "8.93 MB INT8 · caches on first run"}
          </span>
          {busy && (
            <button
              type="button"
              onClick={handleCancel}
              className="ml-1 text-[11px] font-medium text-zinc-400 hover:text-zinc-900 dark:hover:text-zinc-100 cursor-pointer"
            >
              Stop
            </button>
          )}
        </div>
      </div>

      {/* Download Progress Bar (first load only) */}
      {downloadPct !== null && (
        <div className="rounded-xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-[#111113] p-3.5 shadow-[0_1px_2px_rgba(0,0,0,0.03)]">
          <div className="flex items-center justify-between text-[12px] mb-2">
            <span className="font-medium text-zinc-800 dark:text-zinc-200">{status}</span>
            <span className="font-mono tabular-nums text-zinc-500 dark:text-zinc-400">{downloadPct}%</span>
          </div>
          <div className="h-1.5 w-full rounded-full bg-zinc-100 dark:bg-zinc-800 overflow-hidden">
            <div
              className="h-full bg-blue-600 dark:bg-blue-500 transition-all duration-150 rounded-full"
              style={{ width: `${downloadPct}%` }}
            />
          </div>
        </div>
      )}

      {error && (
        <div className="rounded-xl border border-red-200 dark:border-red-900/60 bg-red-50/80 dark:bg-red-950/40 px-4 py-3 text-[13px] text-red-700 dark:text-red-300 flex items-center justify-between">
          <span>{error}</span>
          <button
            type="button"
            onClick={() => setError(null)}
            className="text-red-500 dark:text-red-400 hover:text-red-800 dark:hover:text-red-200 text-xs font-medium cursor-pointer"
          >
            Dismiss
          </button>
        </div>
      )}

      {/* Main Split Workspace */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        {/* Left: Document & Image Stage (7 cols) */}
        <section className="lg:col-span-7 rounded-2xl border border-zinc-200/90 dark:border-zinc-800/90 bg-white dark:bg-[#111113] shadow-[0_1px_3px_rgba(0,0,0,0.03)] overflow-hidden">
          <div className="px-4 py-3 border-b border-zinc-100 dark:border-zinc-800/80 flex flex-wrap items-center justify-between gap-2.5 bg-zinc-50/50 dark:bg-zinc-900/50">
            <div className="inline-flex items-center rounded-lg border border-zinc-200/90 dark:border-zinc-800 bg-white dark:bg-zinc-950 p-0.5">
              {(["auto", "notebook", "line", "scene"] as LayoutMode[]).map((m) => (
                <button
                  key={m}
                  type="button"
                  onClick={() => handleModeChange(m)}
                  className={`px-2.5 py-1 rounded-md text-[12px] font-medium capitalize transition-colors cursor-pointer ${
                    mode === m
                      ? "bg-zinc-900 dark:bg-zinc-100 text-white dark:text-zinc-950"
                      : "text-zinc-600 dark:text-zinc-400 hover:text-zinc-950 dark:hover:text-zinc-100"
                  }`}
                >
                  {m}
                </button>
              ))}
            </div>

            <div className="flex items-center gap-1.5">
              {hasDocLoaded && (
                <>
                  {previewUrl && (
                    <>
                      <button
                        type="button"
                        onClick={() => setShowBoxes((v) => !v)}
                        className={`px-2.5 py-1 rounded-lg border text-[12px] font-medium transition-colors cursor-pointer ${
                          showBoxes
                            ? "border-blue-200 dark:border-blue-500/30 bg-blue-50/70 dark:bg-blue-500/15 text-blue-700 dark:text-blue-400"
                            : "border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-900 text-zinc-600 dark:text-zinc-400 hover:text-zinc-900 dark:hover:text-zinc-100"
                        }`}
                      >
                        Boxes
                      </button>
                      <button
                        type="button"
                        onClick={handleRotate}
                        title="Rotate 90° clockwise"
                        className="px-2.5 py-1 rounded-lg border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-900 text-[12px] font-medium text-zinc-700 dark:text-zinc-300 hover:border-zinc-300 dark:hover:border-zinc-700 hover:text-zinc-950 dark:hover:text-white transition-colors cursor-pointer"
                      >
                        ↻ 90°
                      </button>
                    </>
                  )}
                  <button
                    type="button"
                    onClick={() => fileInputRef.current?.click()}
                    className="px-2.5 py-1 rounded-lg border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-900 text-[12px] font-medium text-zinc-700 dark:text-zinc-300 hover:border-zinc-300 dark:hover:border-zinc-700 hover:text-zinc-950 dark:hover:text-white transition-colors cursor-pointer"
                  >
                    Replace
                  </button>
                  <button
                    type="button"
                    onClick={handleClear}
                    className="px-2 py-1 rounded-lg text-[12px] font-medium text-zinc-400 dark:text-zinc-500 hover:text-zinc-700 dark:hover:text-zinc-300 transition-colors cursor-pointer"
                  >
                    Clear
                  </button>
                </>
              )}
            </div>
          </div>

          {/* Multi-page PDF / DOCX scan navigation bar */}
          {deck && deck.kind !== "docx-native" && deck.totalPages > 1 && (
            <div className="px-4 py-2 border-b border-zinc-100 dark:border-zinc-800/80 bg-zinc-50/30 dark:bg-zinc-900/30 flex flex-wrap items-center justify-between gap-2 text-[12px]">
              <span className="font-mono text-[11px] text-zinc-500 dark:text-zinc-400 truncate max-w-[220px]">
                {fileName}
              </span>
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  disabled={busy || pageNum <= 1}
                  onClick={() => renderDeckPage(deck, pageNum - 1, fileName)}
                  className="px-2 py-0.5 rounded-md border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-900 text-zinc-700 dark:text-zinc-300 disabled:opacity-40 cursor-pointer"
                >
                  ←
                </button>
                <span className="font-mono tabular-nums text-[11px] text-zinc-600 dark:text-zinc-300 px-1.5">
                  {deck.kind === "pdf" ? "Page" : "Scan"} {pageNum} / {deck.totalPages}
                </span>
                <button
                  type="button"
                  disabled={busy || pageNum >= deck.totalPages}
                  onClick={() => renderDeckPage(deck, pageNum + 1, fileName)}
                  className="px-2 py-0.5 rounded-md border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-900 text-zinc-700 dark:text-zinc-300 disabled:opacity-40 cursor-pointer"
                >
                  →
                </button>
                <button
                  type="button"
                  disabled={busy}
                  onClick={handleRunAllPages}
                  className="ml-1.5 px-2.5 py-0.5 rounded-md bg-zinc-900 dark:bg-zinc-100 text-white dark:text-zinc-950 font-medium text-[11px] disabled:opacity-40 cursor-pointer"
                >
                  {allPagesDone ? "Re-run all" : `OCR all ${deck.totalPages}`}
                </button>
              </div>
            </div>
          )}

          <input
            ref={fileInputRef}
            type="file"
            accept="image/*,.pdf,.docx,application/pdf,application/vnd.openxmlformats-officedocument.wordprocessingml.document"
            className="hidden"
            onChange={(e) => {
              const f = e.target.files?.[0];
              if (f) handleFile(f);
              e.target.value = "";
            }}
          />

          {!hasDocLoaded ? (
            <div
              onDragOver={(e) => {
                e.preventDefault();
                setIsDragging(true);
              }}
              onDragLeave={() => setIsDragging(false)}
              onDrop={(e) => {
                e.preventDefault();
                setIsDragging(false);
                const f = e.dataTransfer.files?.[0];
                if (f) handleFile(f);
              }}
              className={`p-8 sm:p-12 transition-colors ${
                isDragging ? "bg-blue-50/50 dark:bg-blue-500/10" : "bg-white dark:bg-[#111113]"
              }`}
            >
              <div
                onClick={() => fileInputRef.current?.click()}
                className={`rounded-xl border border-dashed p-10 sm:p-14 text-center cursor-pointer transition-all ${
                  isDragging
                    ? "border-blue-500 bg-blue-50/40 dark:bg-blue-500/10"
                    : "border-zinc-300 dark:border-zinc-700 hover:border-zinc-400 dark:hover:border-zinc-600 hover:bg-zinc-50/50 dark:hover:bg-zinc-900/50"
                }`}
              >
                <div className="mx-auto w-11 h-11 rounded-full border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-900 flex items-center justify-center mb-4 shadow-[0_1px_2px_rgba(0,0,0,0.04)]">
                  <svg className="w-5 h-5 text-zinc-700 dark:text-zinc-300" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round">
                    <path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z" />
                    <polyline points="14 2 14 8 20 8" />
                    <line x1="16" y1="13" x2="8" y2="13" />
                    <line x1="16" y1="17" x2="8" y2="17" />
                  </svg>
                </div>
                <p className="text-[15px] font-medium text-zinc-900 dark:text-zinc-100">
                  Drop an image, PDF, or .docx here, click to browse, or paste
                </p>
                <p className="mt-1.5 text-[13px] text-zinc-500 dark:text-zinc-400">
                  Handwritten Nepali pages, multi-page PDFs, Word documents, bordered tables, or math formulas
                </p>
              </div>

              <div className="mt-6 flex flex-wrap items-center justify-center gap-2.5">
                <span className="text-[12px] text-zinc-400 dark:text-zinc-500 mr-1">Or try live:</span>
                <button
                  type="button"
                  onClick={() => handleSample("bilingual")}
                  className="inline-flex items-center gap-1.5 rounded-full border border-zinc-200 dark:border-zinc-800 bg-zinc-50/80 dark:bg-zinc-900 px-3.5 py-1.5 text-[12px] font-medium text-zinc-700 dark:text-zinc-300 hover:bg-zinc-100 dark:hover:bg-zinc-800 hover:border-zinc-300 dark:hover:border-zinc-700 transition-colors cursor-pointer"
                >
                  Nepali &amp; English page
                </button>
                <button
                  type="button"
                  onClick={() => handleSample("scientific")}
                  className="inline-flex items-center gap-1.5 rounded-full border border-zinc-200 dark:border-zinc-800 bg-zinc-50/80 dark:bg-zinc-900 px-3.5 py-1.5 text-[12px] font-medium text-zinc-700 dark:text-zinc-300 hover:bg-zinc-100 dark:hover:bg-zinc-800 hover:border-zinc-300 dark:hover:border-zinc-700 transition-colors cursor-pointer"
                >
                  Scientific &amp; Math formulas
                </button>
              </div>
            </div>
          ) : deck?.kind === "docx-native" ? (
            <div className="bg-zinc-100/70 dark:bg-zinc-950/90 p-8 sm:p-12 flex flex-col items-center justify-center text-center min-h-[380px]">
              <div className="w-12 h-12 rounded-2xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-900 flex items-center justify-center mb-4">
                <svg className="w-6 h-6 text-blue-600 dark:text-blue-400" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round">
                  <path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z" />
                  <polyline points="14 2 14 8 20 8" />
                </svg>
              </div>
              <p className="text-[15px] font-medium text-zinc-900 dark:text-zinc-100 break-all max-w-md">
                {fileName}
              </p>
              <p className="mt-1.5 text-[13px] text-zinc-500 dark:text-zinc-400">
                Extracted {deck.paragraphCount} {deck.paragraphCount === 1 ? "paragraph" : "paragraphs"}
                {deck.tableCount > 0 ? ` and ${deck.tableCount} ${deck.tableCount === 1 ? "table" : "tables"}` : ""} directly on-device.
              </p>
            </div>
          ) : (
            <div className="relative bg-zinc-100/70 dark:bg-zinc-950/90 p-4 sm:p-5 flex items-center justify-center min-h-[380px]">
              <div className="relative inline-block max-w-full rounded-lg overflow-hidden shadow-sm border border-zinc-200/80 dark:border-zinc-800 bg-white">
                {previewUrl && (
                  <img
                    src={previewUrl}
                    alt={fileName || "Uploaded document"}
                    className="block max-h-[600px] w-auto max-w-full select-none"
                  />
                )}
                {showBoxes && !allPagesDone && imgSize.w > 0 && (lines.length > 0 || tables.length > 0) && (
                  <svg
                    viewBox={`0 0 ${imgSize.w} ${imgSize.h}`}
                    className="absolute inset-0 w-full h-full"
                    preserveAspectRatio="none"
                  >
                    {tables.map((t, ti) => (
                      <rect
                        key={`t-${ti}`}
                        x={t.box[0]}
                        y={t.box[1]}
                        width={t.box[2]}
                        height={t.box[3]}
                        fill="none"
                        stroke="rgba(16, 185, 129, 0.75)"
                        strokeWidth={Math.max(2, imgSize.w / 420)}
                        strokeDasharray="6 4"
                      />
                    ))}
                    {lines.map((l, idx) => {
                      const [x, y, w, h] = l.box;
                      const isActive = activeIdx === idx;
                      return (
                        <rect
                          key={idx}
                          x={x}
                          y={y}
                          width={w}
                          height={h}
                          rx={Math.max(2, h * 0.06)}
                          fill={isActive ? "rgba(37, 99, 235, 0.2)" : "rgba(37, 99, 235, 0.05)"}
                          stroke={isActive ? "#2563eb" : "rgba(37, 99, 235, 0.65)"}
                          strokeWidth={isActive ? Math.max(2.5, imgSize.w / 320) : Math.max(1.4, imgSize.w / 580)}
                          className="cursor-pointer transition-all duration-100"
                          onMouseEnter={() => setActiveIdx(idx)}
                          onMouseLeave={() => setActiveIdx(null)}
                          onClick={() => setActiveIdx(idx)}
                        />
                      );
                    })}
                  </svg>
                )}
              </div>
            </div>
          )}
        </section>

        {/* Right: Extracted Text & Tables Panel (5 cols) */}
        <section className="lg:col-span-5 rounded-2xl border border-zinc-200/90 dark:border-zinc-800/90 bg-white dark:bg-[#111113] shadow-[0_1px_3px_rgba(0,0,0,0.03)] overflow-hidden flex flex-col min-h-[460px] lg:max-h-[670px]">
          <div className="px-4 py-3 border-b border-zinc-100 dark:border-zinc-800/80 flex items-center justify-between gap-2 bg-zinc-50/50 dark:bg-zinc-900/50">
            <div className="inline-flex items-center rounded-lg border border-zinc-200/90 dark:border-zinc-800 bg-white dark:bg-zinc-950 p-0.5">
              <button
                type="button"
                onClick={() => setOutputView("lines")}
                className={`px-2.5 py-1 rounded-md text-[12px] font-medium transition-colors cursor-pointer ${
                  outputView === "lines"
                    ? "bg-zinc-900 dark:bg-zinc-100 text-white dark:text-zinc-950"
                    : "text-zinc-600 dark:text-zinc-400 hover:text-zinc-950 dark:hover:text-zinc-100"
                }`}
              >
                Lines
              </button>
              {tables.length > 0 && (
                <button
                  type="button"
                  onClick={() => setOutputView("tables")}
                  className={`px-2.5 py-1 rounded-md text-[12px] font-medium transition-colors cursor-pointer ${
                    outputView === "tables"
                      ? "bg-zinc-900 dark:bg-zinc-100 text-white dark:text-zinc-950"
                      : "text-zinc-600 dark:text-zinc-400 hover:text-zinc-950 dark:hover:text-zinc-100"
                  }`}
                >
                  Tables ({tables.length})
                </button>
              )}
              {citizenshipCards.length > 0 && (
                <button
                  type="button"
                  onClick={() => setOutputView("citizenship")}
                  className={`px-2.5 py-1 rounded-md text-[12px] font-medium transition-colors cursor-pointer ${
                    outputView === "citizenship"
                      ? "bg-zinc-900 dark:bg-zinc-100 text-white dark:text-zinc-950"
                      : "text-zinc-600 dark:text-zinc-400 hover:text-zinc-950 dark:hover:text-zinc-100"
                  }`}
                >
                  Citizenship ({citizenshipCards.length})
                </button>
              )}
              <button
                type="button"
                onClick={() => setOutputView("plain")}
                className={`px-2.5 py-1 rounded-md text-[12px] font-medium transition-colors cursor-pointer ${
                  outputView === "plain"
                    ? "bg-zinc-900 dark:bg-zinc-100 text-white dark:text-zinc-950"
                    : "text-zinc-600 dark:text-zinc-400 hover:text-zinc-950 dark:hover:text-zinc-100"
                }`}
              >
                {tables.length > 0 || allPagesDone ? "Markdown" : "Plain text"}
              </button>
            </div>

            <div className="flex items-center gap-1.5">
              <button
                type="button"
                onClick={handleCopy}
                disabled={!plainText}
                className="px-2.5 py-1 rounded-lg border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-900 text-[12px] font-medium text-zinc-700 dark:text-zinc-300 hover:border-zinc-300 dark:hover:border-zinc-700 hover:text-zinc-950 dark:hover:text-white disabled:opacity-40 transition-colors cursor-pointer"
              >
                {copied ? "Copied" : "Copy"}
              </button>
              <button
                type="button"
                onClick={handleDownload}
                disabled={!plainText}
                className="px-2.5 py-1 rounded-lg border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-900 text-[12px] font-medium text-zinc-700 dark:text-zinc-300 hover:border-zinc-300 dark:hover:border-zinc-700 hover:text-zinc-950 dark:hover:text-white disabled:opacity-40 transition-colors cursor-pointer"
              >
                {tables.length > 0 || allPagesDone || (outputView === "citizenship" && citizenshipCards.length > 0) ? ".md" : ".txt"}
              </button>
            </div>
          </div>

          <div className="flex-1 overflow-y-auto p-4">
            {lines.length === 0 && tables.length === 0 ? (
              <div className="h-full min-h-[340px] flex flex-col items-center justify-center text-center px-6">
                <p className="text-[14px] font-medium text-zinc-500 dark:text-zinc-400">
                  {busy ? status || "Analyzing document…" : hasDocLoaded ? "No text detected on this page." : "Extracted text & tables will appear here"}
                </p>
                {!busy && !hasDocLoaded && (
                  <p className="mt-1.5 text-[12px] text-zinc-400 dark:text-zinc-500 max-w-[260px]">
                    Supports images, multi-page PDFs, Word (.docx) files, and bordered tables with Markdown export.
                  </p>
                )}
              </div>
            ) : outputView === "citizenship" && citizenshipCards.length > 0 ? (
              <div className="space-y-4">
                {citizenshipCards.map((card) => {
                  const fields: { en: string; ne: string; val: string }[] = [
                    { en: "Issuing Office", ne: "कार्यालय", val: card.issuingOffice },
                    { en: "Copy Note", ne: "प्रतिलिपि", val: card.copyNote },
                    { en: "Citizenship No.", ne: "ना.प्र.नं.", val: card.citizenshipNo },
                    { en: "Full Name", ne: "नाम थर", val: card.fullName },
                    { en: "Sex", ne: "लिङ्ग", val: card.sexEn ? `${card.sex} · ${card.sexEn}` : card.sex },
                    { en: "Date of Birth", ne: "जन्म मिति", val: card.dateOfBirth },
                    {
                      en: "Birth Place",
                      ne: "जन्म स्थान",
                      val: [card.birthDistrict, card.birthMunicipality, card.birthWard ? `वडा नं. ${card.birthWard}` : ""]
                        .filter(Boolean)
                        .join(", "),
                    },
                    {
                      en: "Permanent Address",
                      ne: "स्थायी बासस्थान",
                      val: [
                        card.permanentDistrict,
                        card.permanentMunicipality,
                        card.permanentWard ? `वडा नं. ${card.permanentWard}` : "",
                      ]
                        .filter(Boolean)
                        .join(", "),
                    },
                    { en: "Father's Name", ne: "बाबुको नाम थर", val: card.fatherName },
                    { en: "Father's Address", ne: "बाबुको ठेगाना", val: card.fatherAddress },
                    { en: "Citizenship Type", ne: "ना.कि.", val: card.fatherCitizenshipType },
                    { en: "Mother's Name", ne: "आमाको नाम थर", val: card.motherName },
                    { en: "Mother's Address", ne: "आमाको ठेगाना", val: card.motherAddress },
                    { en: "Spouse's Name", ne: "पति/पत्नीको नाम थर", val: card.spouseName },
                    { en: "Spouse's Address", ne: "पति/पत्नीको ठेगाना", val: card.spouseAddress },
                  ].filter((f) => Boolean(f.val));

                  return (
                    <div key={card.index} className="rounded-xl border border-zinc-200 dark:border-zinc-800 overflow-hidden">
                      <div className="px-3.5 py-2 bg-zinc-50 dark:bg-zinc-900/70 border-b border-zinc-200/80 dark:border-zinc-800 flex items-center justify-between gap-2 text-[11px] font-mono text-zinc-500 dark:text-zinc-400">
                        <span>
                          {citizenshipCards.length > 1 ? `Citizenship Card ${card.index}` : "Nepali Citizenship"} · {fields.length} fields
                        </span>
                        <div className="flex items-center gap-2.5">
                          <button
                            type="button"
                            onClick={() => navigator.clipboard.writeText(JSON.stringify(card, null, 2))}
                            className="text-blue-600 dark:text-blue-400 hover:underline cursor-pointer"
                          >
                            Copy JSON
                          </button>
                          <button
                            type="button"
                            onClick={() => navigator.clipboard.writeText(formatCitizenshipMarkdown([card]))}
                            className="text-blue-600 dark:text-blue-400 hover:underline cursor-pointer"
                          >
                            Copy MD
                          </button>
                        </div>
                      </div>
                      <dl className="divide-y divide-zinc-100 dark:divide-zinc-800/80 text-[13px]">
                        {fields.map((f) => (
                          <div key={f.en} className="px-3.5 py-2 grid grid-cols-12 gap-2 items-baseline">
                            <dt className="col-span-5 text-zinc-500 dark:text-zinc-400 text-[12px]">
                              <span className="font-medium text-zinc-700 dark:text-zinc-300">{f.en}</span>
                              <span className="block font-deva text-[11px] text-zinc-400 dark:text-zinc-500">{f.ne}</span>
                            </dt>
                            <dd className="col-span-7 font-deva text-[14.5px] text-zinc-950 dark:text-zinc-100 break-words">
                              {f.val}
                            </dd>
                          </div>
                        ))}
                      </dl>
                    </div>
                  );
                })}
              </div>
            ) : outputView === "tables" && tables.length > 0 ? (
              <div className="space-y-5">
                {tables.map((t, ti) => (
                  <div key={ti} className="rounded-xl border border-zinc-200 dark:border-zinc-800 overflow-hidden">
                    <div className="px-3 py-2 bg-zinc-50 dark:bg-zinc-900/70 border-b border-zinc-200/80 dark:border-zinc-800 flex items-center justify-between text-[11px] font-mono text-zinc-500 dark:text-zinc-400">
                      <span>
                        Table {ti + 1} · {t.rows} × {t.cols}
                      </span>
                      <button
                        type="button"
                        onClick={() => navigator.clipboard.writeText(t.markdown)}
                        className="text-blue-600 dark:text-blue-400 hover:underline cursor-pointer"
                      >
                        Copy Markdown
                      </button>
                    </div>
                    <div className="overflow-x-auto">
                      <table className="w-full text-left border-collapse font-deva text-[14px]">
                        <tbody>
                          {Array.from({ length: t.rows }, (_, ri) => {
                            const rowCells = t.cells.filter((c) => c.row === ri);
                            return (
                              <tr
                                key={ri}
                                className="border-b last:border-b-0 border-zinc-100 dark:border-zinc-800/80"
                              >
                                {rowCells.map((cell) => (
                                  <td
                                    key={`${cell.row}-${cell.col}`}
                                    rowSpan={cell.rowSpan > 1 ? cell.rowSpan : undefined}
                                    colSpan={cell.colSpan > 1 ? cell.colSpan : undefined}
                                    className={`px-2.5 py-1.5 border-r last:border-r-0 border-zinc-100 dark:border-zinc-800/80 whitespace-nowrap align-middle ${
                                      cell.colSpan > 1 ? "text-center" : ""
                                    } ${
                                      ri === 0
                                        ? "font-medium bg-zinc-50/50 dark:bg-zinc-900/40 text-zinc-950 dark:text-zinc-100"
                                        : "text-zinc-800 dark:text-zinc-200"
                                    }`}
                                  >
                                    {cell.text || <span className="text-zinc-300 dark:text-zinc-700">—</span>}
                                  </td>
                                ))}
                              </tr>
                            );
                          })}
                        </tbody>
                      </table>
                    </div>
                  </div>
                ))}
              </div>
            ) : outputView === "plain" ? (
              <textarea
                readOnly
                value={plainText}
                className="w-full h-full min-h-[360px] resize-none bg-transparent font-mono text-[13px] leading-[1.75] text-zinc-900 dark:text-zinc-100 focus:outline-none"
              />
            ) : (
              <ul className="divide-y divide-zinc-100 dark:divide-zinc-800/70">
                {lines.map((l, idx) => {
                  const isActive = activeIdx === idx;
                  const pct = Math.round(l.confidence * 100);
                  return (
                    <li
                      key={idx}
                      onMouseEnter={() => setActiveIdx(idx)}
                      onMouseLeave={() => setActiveIdx(null)}
                      onClick={() => setActiveIdx(idx)}
                      className={`group flex items-start gap-3 px-2.5 py-2.5 rounded-lg transition-colors cursor-pointer ${
                        isActive ? "bg-blue-50/70 dark:bg-blue-500/15" : "hover:bg-zinc-50 dark:hover:bg-zinc-900/70"
                      }`}
                    >
                      <span className="font-mono text-[11px] tabular-nums text-zinc-400 dark:text-zinc-500 pt-1 w-5 shrink-0 select-none">
                        {String(idx + 1).padStart(2, "0")}
                      </span>
                      <span className="flex-1 font-deva text-[15.5px] leading-relaxed text-zinc-900 dark:text-zinc-100 break-words">
                        {l.text}
                      </span>
                      <span
                        className={`font-mono text-[11px] tabular-nums pt-1 shrink-0 ${
                          pct >= 90
                            ? "text-emerald-600 dark:text-emerald-400"
                            : pct >= 75
                              ? "text-zinc-500 dark:text-zinc-400"
                              : "text-amber-600 dark:text-amber-400"
                        }`}
                      >
                        {pct}%
                      </span>
                    </li>
                  );
                })}
              </ul>
            )}
          </div>

          <div className="px-4 py-2.5 border-t border-zinc-100 dark:border-zinc-800/80 bg-zinc-50/50 dark:bg-zinc-900/50 flex items-center justify-between text-[11px] font-mono tabular-nums text-zinc-500 dark:text-zinc-400">
            <span>
              {lines.length} {lines.length === 1 ? "item" : "items"}
              {tables.length > 0 ? ` · ${tables.length} ${tables.length === 1 ? "table" : "tables"}` : ""}
              {lines.length > 0 ? ` · ${avgConf}% avg` : ""}
            </span>
            <span>{totalMs > 0 ? `${Math.round(totalMs)} ms` : "Worker · WASM"}</span>
          </div>
        </section>
      </div>
    </div>
  );
}
