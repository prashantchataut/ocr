import { act, createElement } from "react";
import { createRoot } from "react-dom/client";
import { expect, it } from "vitest";
import ResultEditor from "../../src/components/ResultEditor";
import { createPage, nativeResult, type PageResult } from "../../src/lib/results";
Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });
it("shows all lines after the last review item is resolved", async () => {
  const container = document.createElement("div");
  document.body.append(container);
  const root = createRoot(container);
  let result: PageResult = createPage(
    nativeResult([
      { text: "Please check", box: [0, 0, 100, 20], confidence: 0.5, ms: 0, review: true },
      { text: "Already read", box: [0, 30, 100, 20], confidence: 1, ms: 0 },
    ]),
    1
  );
  const render = () =>
    root.render(
      createElement(ResultEditor, {
        result,
        onChange: (next) => {
          result = next;
          render();
        },
        onActive: () => {},
        busy: false,
      })
    );
  try {
    await act(async () => render());
    await act(async () =>
      Array.from(container.querySelectorAll("button"))
        .find((b) => b.textContent === "Review Lines")!
        .click()
    );
    expect(container.querySelectorAll(".line-list textarea")).toHaveLength(1);
    await act(async () =>
      container.querySelector<HTMLButtonElement>('[aria-label="Mark line 1 reviewed"]')!.click()
    );
    expect(container.querySelectorAll(".line-list textarea")).toHaveLength(2);
  } finally {
    await act(async () => root.unmount());
    container.remove();
  }
});
