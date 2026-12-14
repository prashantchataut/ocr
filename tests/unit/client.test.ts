import { afterEach, expect, it, vi } from "vitest";
import { OcrClient } from "../../src/lib/ocrClient";
import { LIMITS } from "../../src/lib/limits";
class FakeWorker {
  onmessage: ((event: { data: unknown }) => void) | null = null;
  onerror: (() => void) | null = null;
  onmessageerror: (() => void) | null = null;
  terminate = vi.fn();
  postMessage = vi.fn();
  send(data: unknown) {
    this.onmessage?.({ data });
  }
}
const canvas = {
  width: 1,
  height: 1,
  getContext: () => ({ getImageData: () => ({ data: new Uint8ClampedArray(4) }) }),
} as unknown as HTMLCanvasElement;
const workers: FakeWorker[] = [];
const create = () => {
  const w = new FakeWorker();
  workers.push(w);
  return w as unknown as Worker;
};
afterEach(() => {
  vi.useRealTimers();
  workers.length = 0;
});
it("settles cancellation and terminates inference", async () => {
  const client = new OcrClient(create);
  const promise = client.run(canvas, "auto");
  client.cancel();
  await expect(promise).rejects.toMatchObject({ name: "AbortError" });
  expect(workers[0].terminate).toHaveBeenCalledOnce();
});
it("settles a superseded request and ignores its late messages", async () => {
  const client = new OcrClient(create);
  const first = client.run(canvas, "auto");
  const rejected = expect(first).rejects.toMatchObject({ name: "AbortError" });
  const second = client.run(canvas, "line");
  workers[0].send({ type: "done", jobId: 1 });
  workers[1].send({
    type: "done",
    jobId: 2,
    lines: [],
    tables: [],
    plainText: "second",
    totalMs: 1,
    cached: false,
  });
  await rejected;
  await expect(second).resolves.toMatchObject({ plainText: "second" });
});
it("does not create a worker for an already aborted signal", async () => {
  const client = new OcrClient(create);
  const ctrl = new AbortController();
  ctrl.abort();
  await expect(client.run(canvas, "line", { signal: ctrl.signal })).rejects.toMatchObject({
    name: "AbortError",
  });
  expect(workers).toHaveLength(0);
});
it("handles abort during a run", async () => {
  const client = new OcrClient(create);
  const ctrl = new AbortController();
  const promise = client.run(canvas, "auto", { signal: ctrl.signal });
  ctrl.abort();
  await expect(promise).rejects.toMatchObject({ name: "AbortError" });
});
it("recreates the worker after a crash", async () => {
  const client = new OcrClient(create);
  const first = client.run(canvas, "auto");
  workers[0].onerror?.();
  await expect(first).rejects.toThrow("stopped unexpectedly");
  const next = client.run(canvas, "auto");
  expect(workers).toHaveLength(2);
  client.cancel();
  await expect(next).rejects.toMatchObject({ name: "AbortError" });
});
it("times out a silent worker", async () => {
  vi.useFakeTimers();
  const client = new OcrClient(create);
  const promise = client.run(canvas, "line");
  const rejected = expect(promise).rejects.toThrow("timed out");
  await vi.advanceTimersByTimeAsync(LIMITS.jobTimeoutMs);
  await rejected;
  expect(workers[0].terminate).toHaveBeenCalled();
});
it("rejects unreadable canvases without hanging", async () => {
  const client = new OcrClient(create);
  await expect(
    client.run({ ...canvas, getContext: () => null } as unknown as HTMLCanvasElement, "auto")
  ).rejects.toThrow("could not open");
});

it("discards failed initialization before the next request", async () => {
  const client = new OcrClient(create);
  const first = client.run(canvas, "auto");
  workers[0].send({ type: "error", jobId: 1, message: "Bad model" });
  await expect(first).rejects.toThrow("Bad model");
  expect(workers[0].terminate).toHaveBeenCalledOnce();
  const retry = client.run(canvas, "auto");
  expect(workers).toHaveLength(2);
  client.cancel();
  await expect(retry).rejects.toMatchObject({ name: "AbortError" });
});
