import { useEffect, useState } from "react";
import Playground from "./pages/Playground";
import Benchmarks from "./pages/Benchmarks";
import { MODEL_SPECS } from "./data/benchmarks";

type Tab = "playground" | "benchmarks";

export default function App() {
  const [tab, setTab] = useState<Tab>("playground");
  const [dark, setDark] = useState<boolean>(() =>
    typeof document !== "undefined" ? document.documentElement.classList.contains("dark") : false
  );

  useEffect(() => {
    document.documentElement.classList.toggle("dark", dark);
    try {
      localStorage.setItem("glyph-theme", dark ? "dark" : "light");
    } catch {
      // ignore storage errors
    }
  }, [dark]);

  return (
    <div className="min-h-screen flex flex-col bg-[#fafaf8] dark:bg-[#09090b] text-zinc-900 dark:text-zinc-100 selection:bg-blue-600/15 selection:text-blue-900 dark:selection:bg-blue-500/25 dark:selection:text-blue-200 ">
      {/* Top Navigation */}
      <a className="skip-link" href="#main-content">
        Skip to Workspace
      </a>
      <header className="sticky top-0 z-30 border-b border-zinc-200/80 dark:border-zinc-800/80 bg-[#fafaf8]/85 dark:bg-[#09090b]/85 backdrop-blur-md">
        <div className="app-header-inner max-w-6xl mx-auto px-4 sm:px-6 lg:px-8 h-16 flex items-center justify-between gap-4">
          {/* Brand */}
          <div className="flex items-center gap-3">
            <button
              type="button"
              onClick={() => setTab("playground")}
              className="flex items-baseline gap-2.5 text-left group cursor-pointer"
            >
              <span className="font-display text-[28px] leading-none tracking-tight text-zinc-950 dark:text-zinc-50">
                Glyph
              </span>
              <span className="hidden sm:inline-flex items-center gap-1.5 rounded-full border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-900 px-2.5 py-0.5 font-mono text-[11px] font-medium text-zinc-600 dark:text-zinc-400">
                <span>6M</span>
                <span className="text-zinc-300 dark:text-zinc-700">·</span>
                <span className="text-blue-700 dark:text-blue-400">Preview</span>
              </span>
            </button>
          </div>

          {/* 2-View Switcher */}
          <nav
            aria-label="Primary"
            className="inline-flex items-center rounded-full border border-zinc-200/90 dark:border-zinc-800 bg-zinc-100/80 dark:bg-zinc-900/90 p-1"
          >
            <button
              type="button"
              onClick={() => setTab("playground")}
              aria-pressed={tab === "playground"}
              className={`px-4 py-1.5 rounded-full text-[13px] font-medium  cursor-pointer ${
                tab === "playground"
                  ? "bg-white dark:bg-zinc-800 text-zinc-950 dark:text-zinc-50 shadow-[0_1px_2px_rgba(0,0,0,0.06)] dark:shadow-none"
                  : "text-zinc-600 dark:text-zinc-400 hover:text-zinc-900 dark:hover:text-zinc-200"
              }`}
            >
              Playground
            </button>
            <button
              type="button"
              onClick={() => setTab("benchmarks")}
              aria-pressed={tab === "benchmarks"}
              className={`px-4 py-1.5 rounded-full text-[13px] font-medium  cursor-pointer ${
                tab === "benchmarks"
                  ? "bg-white dark:bg-zinc-800 text-zinc-950 dark:text-zinc-50 shadow-[0_1px_2px_rgba(0,0,0,0.06)] dark:shadow-none"
                  : "text-zinc-600 dark:text-zinc-400 hover:text-zinc-900 dark:hover:text-zinc-200"
              }`}
            >
              Benchmarks
            </button>
          </nav>

          {/* Right Actions */}
          <div className="flex items-center gap-2">
            <a
              href={MODEL_SPECS.releaseUrl}
              target="_blank"
              rel="noreferrer"
              className="inline-flex items-center gap-1.5 rounded-full border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-900 px-3 py-1.5 text-[12px] font-medium text-zinc-700 dark:text-zinc-300 hover:border-zinc-300 dark:hover:border-zinc-700 hover:text-zinc-950 dark:hover:text-white "
            >
              <svg
                className="w-3.5 h-3.5 text-zinc-600 dark:text-zinc-400"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth="2"
                strokeLinecap="round"
                strokeLinejoin="round"
              >
                <path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4" />
                <polyline points="7 10 12 15 17 10" />
                <line x1="12" y1="15" x2="12" y2="3" />
              </svg>
              <span className="hidden sm:inline">Download Weights</span>
              <span className="sm:hidden">v1</span>
            </a>

            <button
              type="button"
              onClick={() => setDark((d) => !d)}
              aria-label={dark ? "Switch to light mode" : "Switch to dark mode"}
              title={dark ? "Light mode" : "Dark mode"}
              className="inline-flex items-center justify-center w-8 h-8 rounded-full border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-900 text-zinc-600 dark:text-zinc-400 hover:border-zinc-300 dark:hover:border-zinc-700 hover:text-zinc-950 dark:hover:text-white  cursor-pointer"
            >
              {dark ? (
                <svg
                  className="w-4 h-4"
                  viewBox="0 0 24 24"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="1.8"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                >
                  <circle cx="12" cy="12" r="4" />
                  <path d="M12 2v2" />
                  <path d="M12 20v2" />
                  <path d="m4.93 4.93 1.41 1.41" />
                  <path d="m17.66 17.66 1.41 1.41" />
                  <path d="M2 12h2" />
                  <path d="M20 12h2" />
                  <path d="m6.34 17.66-1.41 1.41" />
                  <path d="m19.07 4.93-1.41 1.41" />
                </svg>
              ) : (
                <svg
                  className="w-4 h-4"
                  viewBox="0 0 24 24"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="1.8"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                >
                  <path d="M12 3a6 6 0 0 0 9 9 9 9 0 1 1-9-9Z" />
                </svg>
              )}
            </button>

            <a
              href={MODEL_SPECS.repoUrl}
              target="_blank"
              rel="noreferrer"
              aria-label="GitHub Repository"
              className="inline-flex items-center justify-center w-8 h-8 rounded-full border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-900 text-zinc-600 dark:text-zinc-400 hover:border-zinc-300 dark:hover:border-zinc-700 hover:text-zinc-950 dark:hover:text-white "
            >
              <svg className="w-4 h-4" viewBox="0 0 24 24" fill="currentColor">
                <path d="M12 2C6.477 2 2 6.484 2 12.017c0 4.425 2.865 8.18 6.839 9.504.5.092.682-.217.682-.483 0-.237-.008-.868-.013-1.703-2.782.605-3.369-1.343-3.369-1.343-.454-1.158-1.11-1.466-1.11-1.466-.908-.62.069-.608.069-.608 1.003.07 1.53 1.032 1.53 1.032.892 1.53 2.341 1.088 2.91.832.092-.647.35-1.088.636-1.338-2.22-.253-4.555-1.113-4.555-4.951 0-1.093.39-1.988 1.029-2.688-.103-.253-.446-1.272.098-2.65 0 0 .84-.27 2.75 1.026A9.564 9.564 0 0 1 12 6.844a9.59 9.59 0 0 1 2.504.337c1.909-1.296 2.747-1.027 2.747-1.027.546 1.379.202 2.398.1 2.651.64.7 1.028 1.595 1.028 2.688 0 3.848-2.339 4.695-4.566 4.943.359.309.678.92.678 1.855 0 1.338-.012 2.419-.012 2.747 0 .268.18.58.688.482A10.02 10.02 0 0 0 22 12.017C22 6.484 17.522 2 12 2Z" />
              </svg>
            </a>
          </div>
        </div>
      </header>

      {/* Main Content */}
      <main
        tabIndex={-1}
        id="main-content"
        className="flex-1 max-w-6xl w-full mx-auto px-4 sm:px-6 lg:px-8 py-8 sm:py-10"
      >
        <div hidden={tab !== "playground"}>
          <Playground />
        </div>
        {tab === "benchmarks" && <Benchmarks />}
      </main>

      {/* Minimal Footer */}
      <footer className="border-t border-zinc-200/70 dark:border-zinc-800/80 bg-[#fafaf8] dark:bg-[#09090b]">
        <div className="max-w-6xl mx-auto px-4 sm:px-6 lg:px-8 py-5 flex flex-col sm:flex-row items-center justify-between gap-3 text-[12px] text-zinc-600 dark:text-zinc-400">
          <div className="flex items-center gap-2">
            <span className="inline-block w-1.5 h-1.5 rounded-full bg-emerald-500" />
            <span>Early Preview · 100% On-Device WebAssembly · Document processing stays on your device</span>
          </div>
          <div className="flex items-center gap-4">
            <a
              href={`${MODEL_SPECS.repoUrl}/blob/main/LICENSE`}
              target="_blank"
              rel="noreferrer"
              className="hover:text-zinc-900 dark:hover:text-zinc-100 "
            >
              MIT License (Code)
            </a>
            <span className="text-zinc-300 dark:text-zinc-700">·</span>
            <a
              href={`${MODEL_SPECS.repoUrl}/blob/main/LICENSE-MODELS.md`}
              target="_blank"
              rel="noreferrer"
              className="hover:text-zinc-900 dark:hover:text-zinc-100 "
            >
              Glyph Model License v1.0 (Weights)
            </a>
          </div>
        </div>
      </footer>
    </div>
  );
}
