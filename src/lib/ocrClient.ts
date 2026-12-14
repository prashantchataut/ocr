import { LIMITS } from "./limits";
import type { LayoutMode, OcrResult, WorkerIn, WorkerOut } from "./ocrTypes";
export type { LayoutMode, LineResult, TableCellResult, TableResult, OcrResult } from "./ocrTypes";
export type RunOptions = { signal?: AbortSignal; onStatus?: (text: string, pct?: number | null) => void };
/** One active request, one terminal outcome. Cancellation terminates inference immediately. */
export class OcrClient {
  private worker: Worker | null = null;
  private jobCounter = 0;
  private active: {
    id: number;
    resolve: (r: OcrResult) => void;
    reject: (e: Error) => void;
    cleanup: () => void;
    status?: RunOptions["onStatus"];
    refresh: () => void;
  } | null = null;
  private listeners = new Set<(cached: boolean) => void>();
  private cached = false;
  constructor(
    private createWorker = () => new Worker(new URL("./ocr.worker.ts", import.meta.url), { type: "module" })
  ) {}
  private setCached(value: boolean) {
    this.cached = value;
    this.listeners.forEach((fn) => fn(value));
  }
  private resetWorker() {
    this.worker?.terminate();
    this.worker = null;
  }
  private finish(error?: Error, result?: OcrResult) {
    const active = this.active;
    this.active = null;
    active?.cleanup();
    if (error) active?.reject(error);
    else if (result) active?.resolve(result);
  }
  private ensureWorker() {
    if (this.worker) return this.worker;
    const worker = this.createWorker();
    this.worker = worker;
    worker.onmessage = (event: MessageEvent<WorkerOut>) => {
      if (worker !== this.worker) return;
      const msg = event.data;
      if (msg.type === "cache-status") {
        this.setCached(msg.cached);
        return;
      }
      if (!this.active || msg.jobId !== this.active.id) return;
      this.active.refresh();
      if (msg.type === "status") {
        if (msg.cached !== undefined) this.setCached(msg.cached);
        this.active.status?.(msg.text, msg.downloadPct);
      } else if (msg.type === "done") {
        this.setCached(msg.cached);
        this.finish(undefined, msg);
      } else if (msg.type === "error") {
        this.resetWorker();
        this.finish(new Error(msg.message));
      }
    };
    const fail = () => {
      if (worker !== this.worker) return;
      this.resetWorker();
      this.finish(new Error("The OCR worker stopped unexpectedly. Your document is still here; try again."));
    };
    worker.onerror = fail;
    worker.onmessageerror = fail;
    worker.postMessage({ type: "init", baseUrl: document.baseURI } satisfies WorkerIn);
    return worker;
  }
  subscribeCache(fn: (cached: boolean) => void) {
    this.listeners.add(fn);
    fn(this.cached);
    // Creating a worker is deferred until OCR is requested; native documents need no model.
    return () => {
      this.listeners.delete(fn);
    };
  }
  run(canvas: HTMLCanvasElement, mode: LayoutMode, options: RunOptions = {}): Promise<OcrResult> {
    if (options.signal?.aborted)
      return Promise.reject(options.signal.reason ?? new DOMException("Cancelled", "AbortError"));
    this.cancel();
    return new Promise((resolve, reject) => {
      let timer: ReturnType<typeof setTimeout>;
      const abort = () => this.cancel();
      const refresh = () => {
        clearTimeout(timer);
        timer = setTimeout(() => {
          this.resetWorker();
          this.finish(new Error("OCR timed out. Try a smaller crop or another layout mode."));
        }, LIMITS.jobTimeoutMs);
      };
      const cleanup = () => {
        clearTimeout(timer);
        options.signal?.removeEventListener("abort", abort);
      };
      const id = ++this.jobCounter;
      this.active = { id, resolve, reject, cleanup, status: options.onStatus, refresh };
      options.signal?.addEventListener("abort", abort, { once: true });
      refresh();
      try {
        if (!canvas.width || !canvas.height || canvas.width * canvas.height > LIMITS.renderPixels)
          throw new Error("Page is too large to process. Crop it or choose a smaller image.");
        const ctx = canvas.getContext("2d", { willReadFrequently: true });
        if (!ctx) throw new Error("Your browser could not open this image.");
        const pixels = ctx.getImageData(0, 0, canvas.width, canvas.height);
        const rgba = pixels.data.buffer as ArrayBuffer;
        this.ensureWorker().postMessage(
          {
            type: "run",
            jobId: id,
            baseUrl: document.baseURI,
            rgba,
            width: canvas.width,
            height: canvas.height,
            mode,
          } satisfies WorkerIn,
          [rgba]
        );
      } catch (error) {
        this.resetWorker();
        this.finish(error instanceof Error ? error : new Error(String(error)));
      }
    });
  }
  cancel() {
    if (!this.active) return;
    this.resetWorker();
    this.finish(new DOMException("Cancelled", "AbortError"));
  }
}
export const ocrClient = new OcrClient();
