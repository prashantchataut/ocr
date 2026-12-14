import {
  ADDITIONAL_BENCHMARKS,
  EXTERNAL_COMPARISON,
  HERO_METRICS,
  MODEL_SPECS,
  NE_HW_BARS,
} from "../data/benchmarks";

export default function Benchmarks() {
  return (
    <div className="space-y-10">
      {/* Header */}
      <div className="space-y-2 max-w-2xl">
        <h1 className="font-display text-4xl sm:text-[44px] leading-[1.06] tracking-tight text-zinc-950 dark:text-zinc-50">
          Benchmarks
        </h1>
        <p className="text-[14px] leading-relaxed text-zinc-600 dark:text-zinc-400">
          All scores are normalized micro Character Error Rate (CER, lower is better) evaluated on the shipped{" "}
          <span className="font-medium text-zinc-900 dark:text-zinc-100">
            {MODEL_SPECS.name} ({MODEL_SPECS.params} · {MODEL_SPECS.sizeMb} MB {MODEL_SPECS.quantization})
          </span>{" "}
          weights alongside public open-weight and classical OCR models. These are reported preview
          evaluations; this repository does not include the original evaluation corpus or independently
          reproduced predictions. CPU timings are historical measurements, not browser speed guarantees.
        </p>
      </div>

      {/* 4-Card Hero KPI Strip */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        {HERO_METRICS.map((m) => (
          <div
            key={m.label}
            className="rounded-2xl border border-zinc-200/90 dark:border-zinc-800/90 bg-white dark:bg-[#111113] p-5 shadow-[0_1px_2px_rgba(0,0,0,0.03)]"
          >
            <div className="text-[12px] font-medium text-zinc-500 dark:text-zinc-400">{m.label}</div>
            <div className="mt-2 flex items-baseline gap-2">
              <span className="font-mono text-3xl font-semibold tracking-tight tabular-nums text-zinc-950 dark:text-zinc-50">
                {m.value}
              </span>
              <span className="text-[11px] font-mono text-zinc-600 dark:text-zinc-400">{m.unit}</span>
            </div>
            <div className="mt-2 text-[12px] text-zinc-500 dark:text-zinc-400">{m.sub}</div>
          </div>
        ))}
      </div>

      {/* Visual Highlight: Nepali Handwriting vs External Models */}
      <section className="rounded-2xl border border-zinc-200/90 dark:border-zinc-800/90 bg-white dark:bg-[#111113] shadow-[0_1px_2px_rgba(0,0,0,0.03)] overflow-hidden">
        <div className="px-6 py-4 border-b border-zinc-100 dark:border-zinc-800/80 flex flex-col sm:flex-row sm:items-center justify-between gap-2">
          <div>
            <h2 className="text-[15px] font-semibold text-zinc-950 dark:text-zinc-50">
              Nepali Handwriting CER vs. Public Models
            </h2>
            <p className="text-[12px] text-zinc-500 dark:text-zinc-400 mt-0.5">
              Held-out public Nepali handwritten lines. Lower CER is better.
            </p>
          </div>
          <span className="font-mono text-[11px] text-zinc-600 dark:text-zinc-400">
            NFC · collapsed whitespace
          </span>
        </div>

        <div className="p-6 space-y-4">
          {NE_HW_BARS.map((row) => {
            const widthPct = Math.max(2.5, Math.min(100, (row.cer / 120) * 100));
            return (
              <div key={row.model} className="grid grid-cols-12 items-center gap-3">
                <div className="col-span-5 sm:col-span-4 flex items-center gap-2 min-w-0">
                  <span
                    className={`text-[13px] truncate ${
                      row.isGlyph
                        ? "font-semibold text-zinc-950 dark:text-zinc-50"
                        : "text-zinc-600 dark:text-zinc-400"
                    }`}
                  >
                    {row.model}
                  </span>
                  <span className="hidden sm:inline-block font-mono text-[10px] text-zinc-600 dark:text-zinc-400 shrink-0">
                    {row.params}
                  </span>
                </div>
                <div className="col-span-5 sm:col-span-6">
                  <div className="h-2.5 w-full rounded-full bg-zinc-100 dark:bg-zinc-800/90 overflow-hidden">
                    <div
                      className={`h-full rounded-full ${
                        row.isGlyph ? "bg-blue-600 dark:bg-blue-500" : "bg-zinc-300 dark:bg-zinc-700"
                      }`}
                      style={{ width: `${widthPct}%` }}
                    />
                  </div>
                </div>
                <div className="col-span-2 text-right">
                  <span
                    className={`font-mono text-[13px] tabular-nums ${
                      row.isGlyph
                        ? "font-semibold text-blue-700 dark:text-blue-400"
                        : "text-zinc-500 dark:text-zinc-400"
                    }`}
                  >
                    {row.cer.toFixed(2)}%
                  </span>
                </div>
              </div>
            );
          })}
        </div>
      </section>

      {/* Head-to-Head External Comparison Table */}
      <section className="rounded-2xl border border-zinc-200/90 dark:border-zinc-800/90 bg-white dark:bg-[#111113] shadow-[0_1px_2px_rgba(0,0,0,0.03)] overflow-hidden">
        <div className="px-6 py-4 border-b border-zinc-100 dark:border-zinc-800/80">
          <h2 className="text-[15px] font-semibold text-zinc-950 dark:text-zinc-50">
            Cross-Domain Comparison Against Public Models
          </h2>
          <p className="text-[12px] text-zinc-500 dark:text-zinc-400 mt-0.5">
            Micro CER (%) across Nepali handwriting, English IAM handwriting, and printed Nepali (Sarvam Indic
            OCR Bench).
          </p>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="border-b border-zinc-100 dark:border-zinc-800/80 bg-zinc-50/60 dark:bg-zinc-900/60 text-[11px] font-mono uppercase tracking-wider text-zinc-500 dark:text-zinc-400">
                <th className="py-3 px-6 font-medium">Model</th>
                <th className="py-3 px-4 font-medium">Params</th>
                <th className="py-3 px-4 font-medium">Hardware</th>
                <th className="py-3 px-4 font-medium text-right">Nepali HW</th>
                <th className="py-3 px-4 font-medium text-right">English IAM</th>
                <th className="py-3 px-6 font-medium text-right">Printed NE</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-zinc-100 dark:divide-zinc-800/70 text-[13px]">
              {EXTERNAL_COMPARISON.map((row) => (
                <tr
                  key={row.model}
                  className={
                    row.isGlyph
                      ? "bg-blue-50/40 dark:bg-blue-500/10 font-medium"
                      : "hover:bg-zinc-50/60 dark:hover:bg-zinc-900/50 transition-colors"
                  }
                >
                  <td className="py-3.5 px-6">
                    <div className="flex items-center gap-2">
                      <span
                        className={
                          row.isGlyph
                            ? "font-semibold text-zinc-950 dark:text-zinc-50"
                            : "text-zinc-900 dark:text-zinc-200"
                        }
                      >
                        {row.model}
                      </span>
                      {row.isGlyph && (
                        <span className="rounded-full bg-blue-100 dark:bg-blue-500/20 px-2 py-0.5 font-mono text-[10px] font-medium text-blue-700 dark:text-blue-300">
                          8.9 MB
                        </span>
                      )}
                    </div>
                  </td>
                  <td className="py-3.5 px-4 font-mono text-[12px] text-zinc-500 dark:text-zinc-400">
                    {row.params}
                  </td>
                  <td className="py-3.5 px-4 font-mono text-[12px] text-zinc-500 dark:text-zinc-400">
                    {row.runtime}
                  </td>
                  <td className="py-3.5 px-4 text-right font-mono tabular-nums">
                    {row.neHwCer !== null ? (
                      <span
                        className={
                          row.isGlyph
                            ? "font-semibold text-blue-700 dark:text-blue-400"
                            : "text-zinc-600 dark:text-zinc-300"
                        }
                      >
                        {row.neHwCer.toFixed(2)}%
                      </span>
                    ) : (
                      <span className="text-zinc-300 dark:text-zinc-700">—</span>
                    )}
                  </td>
                  <td className="py-3.5 px-4 text-right font-mono tabular-nums">
                    {row.iamCer !== null ? (
                      <span
                        className={
                          row.isGlyph
                            ? "font-semibold text-zinc-950 dark:text-zinc-50"
                            : "text-zinc-600 dark:text-zinc-300"
                        }
                      >
                        {row.iamCer.toFixed(2)}%
                      </span>
                    ) : (
                      <span className="text-zinc-300 dark:text-zinc-700">—</span>
                    )}
                  </td>
                  <td className="py-3.5 px-6 text-right font-mono tabular-nums">
                    {row.sarvamCer !== null ? (
                      <span
                        className={
                          row.isGlyph
                            ? "font-semibold text-blue-700 dark:text-blue-400"
                            : "text-zinc-600 dark:text-zinc-300"
                        }
                      >
                        {row.sarvamCer.toFixed(2)}%
                      </span>
                    ) : (
                      <span className="text-zinc-300 dark:text-zinc-700">—</span>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      {/* Bottom Grid: Additional Evaluations + Release Specs */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        <section className="lg:col-span-7 rounded-2xl border border-zinc-200/90 dark:border-zinc-800/90 bg-white dark:bg-[#111113] shadow-[0_1px_2px_rgba(0,0,0,0.03)] overflow-hidden">
          <div className="px-6 py-4 border-b border-zinc-100 dark:border-zinc-800/80">
            <h2 className="text-[15px] font-semibold text-zinc-950 dark:text-zinc-50">
              Additional Evaluations
            </h2>
            <p className="text-[12px] text-zinc-500 dark:text-zinc-400 mt-0.5">
              End-to-end document and scientific notation checks on the preview release.
            </p>
          </div>
          <div className="divide-y divide-zinc-100 dark:divide-zinc-800/70">
            {ADDITIONAL_BENCHMARKS.map((b) => (
              <div key={b.name} className="px-6 py-4 flex items-center justify-between gap-4">
                <div>
                  <div className="flex items-center gap-2">
                    <span className="text-[14px] font-medium text-zinc-950 dark:text-zinc-100">{b.name}</span>
                    <span className="rounded-md bg-zinc-100 dark:bg-zinc-800 px-1.5 py-0.5 font-mono text-[10px] text-zinc-600 dark:text-zinc-400">
                      {b.scope}
                    </span>
                  </div>
                  <p className="text-[12px] text-zinc-500 dark:text-zinc-400 mt-1">{b.detail}</p>
                </div>
                <span className="font-mono text-lg font-semibold tabular-nums text-zinc-950 dark:text-zinc-50 shrink-0">
                  {b.cer}
                </span>
              </div>
            ))}
          </div>
        </section>

        <section className="lg:col-span-5 rounded-2xl border border-zinc-200/90 dark:border-zinc-800/90 bg-white dark:bg-[#111113] shadow-[0_1px_2px_rgba(0,0,0,0.03)] overflow-hidden">
          <div className="px-6 py-4 border-b border-zinc-100 dark:border-zinc-800/80">
            <h2 className="text-[15px] font-semibold text-zinc-950 dark:text-zinc-50">
              Preview Release Specs
            </h2>
            <p className="text-[12px] text-zinc-500 dark:text-zinc-400 mt-0.5">
              Packaged in Release {MODEL_SPECS.releaseTag}.
            </p>
          </div>
          <dl className="divide-y divide-zinc-100 dark:divide-zinc-800/70 text-[13px]">
            {[
              ["Model", `${MODEL_SPECS.name} (${MODEL_SPECS.params} · ${MODEL_SPECS.stage})`],
              ["Quantized Weights", `${MODEL_SPECS.sizeMb} MB (${MODEL_SPECS.quantization})`],
              [
                "CPU Latency",
                `${MODEL_SPECS.cpuLatencyMs} ms/line · ${MODEL_SPECS.notebookPageLatencyS} s/page`,
              ],
              ["Text Detector", `${MODEL_SPECS.detectorName} · ${MODEL_SPECS.detectorSizeMb} MB`],
              ["Runtime", "ONNX Runtime Web (WASM · CPU)"],
              ["Code License", "MIT License"],
              ["Weights License", "Glyph OCR Model License v1.0"],
            ].map(([k, v]) => (
              <div key={k} className="px-6 py-3 flex items-center justify-between gap-4">
                <dt className="text-zinc-500 dark:text-zinc-400">{k}</dt>
                <dd className="font-mono text-[12px] font-medium text-zinc-900 dark:text-zinc-100 text-right">
                  {v}
                </dd>
              </div>
            ))}
          </dl>
          <div className="p-4 border-t border-zinc-100 dark:border-zinc-800/80 bg-zinc-50/50 dark:bg-zinc-900/50">
            <a
              href={MODEL_SPECS.releaseUrl}
              target="_blank"
              rel="noreferrer"
              className="w-full inline-flex items-center justify-center gap-2 rounded-xl bg-zinc-950 dark:bg-zinc-100 px-4 py-2.5 text-[13px] font-medium text-white dark:text-zinc-950 hover:bg-zinc-800 dark:hover:bg-zinc-200 transition-colors"
            >
              Download {MODEL_SPECS.releaseTag} Assets
            </a>
          </div>
        </section>
      </div>
    </div>
  );
}
