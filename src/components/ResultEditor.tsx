import { useLayoutEffect, useRef, useState, type ComponentProps } from "react";
import { type CitizenshipCard } from "../lib/citizenship";
import { cardsMarkdown, changeCell, changeLine, pageMarkdown, type PageResult } from "../lib/results";
const cardFields: [keyof Omit<CitizenshipCard, "index">, string][] = [
  ["issuingOffice", "Issuing Office"],
  ["citizenshipNo", "Citizenship No."],
  ["fullName", "Full Name"],
  ["sex", "Sex"],
  ["dateOfBirth", "Date of Birth (As Written)"],
  ["birthDistrict", "Birth District"],
  ["birthMunicipality", "Birth Municipality"],
  ["birthWard", "Birth Ward"],
  ["permanentDistrict", "Permanent District"],
  ["permanentMunicipality", "Permanent Municipality"],
  ["permanentWard", "Permanent Ward"],
  ["fatherName", "Father’s Name"],
  ["fatherAddress", "Father’s Address"],
  ["fatherCitizenshipType", "Father’s Citizenship Type"],
  ["motherName", "Mother’s Name"],
  ["motherAddress", "Mother’s Address"],
  ["spouseName", "Spouse’s Name"],
  ["spouseAddress", "Spouse’s Address"],
  ["copyNote", "Copy Note"],
];
function GrowingTextarea({ value, ...props }: ComponentProps<"textarea">) {
  const ref = useRef<HTMLTextAreaElement>(null);
  useLayoutEffect(() => {
    const node = ref.current;
    if (!node) return;
    let disposed = false;
    const fit = () => {
      if (disposed || !node.clientWidth) return;
      node.style.height = "auto";
      node.style.height = node.scrollHeight + 2 + "px";
    };
    fit();
    let width = node.clientWidth;
    const observer =
      typeof ResizeObserver === "undefined"
        ? undefined
        : new ResizeObserver(() => {
            if (node.clientWidth !== width) {
              width = node.clientWidth;
              fit();
            }
          });
    observer?.observe(node);
    void document.fonts?.ready.then(fit);
    return () => {
      disposed = true;
      observer?.disconnect();
    };
  }, [value]);
  return <textarea {...props} value={value} ref={ref} />;
}

export default function ResultEditor({
  result,
  onChange,
  onActive,
  busy,
  allowTextOverride = true,
  onViewChange,
}: {
  result?: PageResult;
  onChange: (result: PageResult) => void;
  onActive: (index: number | null) => void;
  busy: boolean;
  allowTextOverride?: boolean;
  onViewChange?: (view: string) => void;
}) {
  const [view, setView] = useState("lines");
  const [reviewOnly, setReviewOnly] = useState(false);
  if (!result)
    return (
      <div className="output-empty">
        <p>{busy ? "Reading your document…" : "Your text, ready to review."}</p>
        <span>
          {busy
            ? "You can stop at any time. Completed pages are kept."
            : "Upload a document or try a sample. You can edit the result before exporting."}
        </span>
      </div>
    );
  const pending = result.lines.filter((line) => line.review && !line.isTableCell).length;
  const tabs = [
    "lines",
    ...(result.tables.length ? ["tables"] : []),
    ...(result.cards.length ? ["fields"] : []),
    "text",
  ];
  const current = tabs.includes(view) ? view : "lines";
  return (
    <>
      <div className="result-toolbar">
        <div className="segmented" aria-label="Result View">
          {tabs.map((tab) => (
            <button
              key={tab}
              type="button"
              aria-pressed={current === tab}
              onClick={() => {
                setView(tab);
                onViewChange?.(tab);
              }}
            >
              {tab === "fields"
                ? "Identity Fields"
                : tab === "text"
                  ? "Text"
                  : tab === "tables"
                    ? "Tables"
                    : "Lines"}
            </button>
          ))}
        </div>
      </div>
      {pending > 0 && (
        <div className="review-notice" role="status">
          <span>
            {pending} {pending === 1 ? "line needs" : "lines need"} a closer look.
          </span>
          <button
            type="button"
            onClick={() => {
              setView("lines");
              onViewChange?.("lines");
              setReviewOnly(!reviewOnly);
            }}
          >
            {reviewOnly ? "Show All" : "Review Lines"}
          </button>
        </div>
      )}
      <div className="result-content">
        {current === "lines" && (
          <>
            <p className="editor-hint">Edit any line. Select a line to locate it on the page.</p>
            <ol className="line-list">
              {result.lines.map(
                (line, index) =>
                  (!reviewOnly || pending === 0 || line.review) &&
                  !line.isTableCell && (
                    <li key={index} className={line.review ? "needs-review" : ""}>
                      <button
                        className="line-index"
                        type="button"
                        aria-label={"Locate line " + (index + 1)}
                        onClick={() => onActive(index)}
                      >
                        {index + 1}
                      </button>
                      <label className="sr-only" htmlFor={"line-" + index}>
                        Line {index + 1}
                      </label>
                      <GrowingTextarea
                        id={"line-" + index}
                        rows={1}
                        value={line.text}
                        disabled={busy}
                        onFocus={() => onActive(index)}
                        onChange={(e) => onChange(changeLine(result, index, e.target.value))}
                      />
                      <span className="line-quality" title="Uncalibrated model score, not accuracy">
                        {line.source === "native" ? "Native" : line.review ? "Check" : "OCR"}
                        {line.review && (
                          <button
                            type="button"
                            disabled={busy}
                            aria-label={"Mark line " + (index + 1) + " reviewed"}
                            onClick={() =>
                              onChange({
                                ...result,
                                lines: result.lines.map((l, i) =>
                                  i === index ? { ...l, review: false } : l
                                ),
                              })
                            }
                          >
                            Reviewed
                          </button>
                        )}
                      </span>
                    </li>
                  )
              )}
            </ol>
            {result.tables.length > 0 && (
              <p className="editor-hint">Table contents are editable in the Tables view.</p>
            )}
          </>
        )}
        {current === "tables" &&
          result.tables.map((table, tableIndex) => (
            <div className="table-editor" key={tableIndex}>
              <p className="editor-hint">
                Table {tableIndex + 1} · {table.rows} × {table.cols} · edit cells below
              </p>
              <div className="table-scroll">
                <table>
                  <tbody>
                    {Array.from({ length: table.rows }, (_, row) => (
                      <tr key={row}>
                        {table.cells
                          .filter((cell) => cell.row === row)
                          .map((cell) => (
                            <td
                              className={cell.review ? "needs-review" : ""}
                              key={cell.col}
                              rowSpan={cell.rowSpan}
                              colSpan={cell.colSpan}
                            >
                              <GrowingTextarea
                                rows={2}
                                aria-label={
                                  "Table " +
                                  (tableIndex + 1) +
                                  ", row " +
                                  (row + 1) +
                                  ", column " +
                                  (cell.col + 1)
                                }
                                value={cell.text}
                                disabled={busy}
                                onChange={(e) =>
                                  onChange({
                                    ...result,
                                    textOverride: undefined,
                                    tables: result.tables.map((t, i) =>
                                      i === tableIndex ? changeCell(t, row, cell.col, e.target.value) : t
                                    ),
                                  })
                                }
                              />
                              {cell.review && (
                                <button
                                  className="cell-reviewed"
                                  type="button"
                                  disabled={busy}
                                  onClick={() =>
                                    onChange({
                                      ...result,
                                      tables: result.tables.map((t, i) =>
                                        i === tableIndex
                                          ? {
                                              ...t,
                                              cells: t.cells.map((c) =>
                                                c.row === cell.row && c.col === cell.col
                                                  ? { ...c, review: false }
                                                  : c
                                              ),
                                            }
                                          : t
                                      ),
                                    })
                                  }
                                >
                                  Mark Reviewed
                                </button>
                              )}
                            </td>
                          ))}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              <p className="editor-hint">Markdown flattens merged cells. JSON preserves their spans.</p>
            </div>
          ))}
        {current === "fields" && (
          <>
            <p className="editor-hint">
              Check every identity field against the original. Empty fields were not detected.
            </p>
            {result.cards.map((card, cardIndex) => (
              <fieldset className="identity-fields" key={card.index}>
                <legend>Citizenship {card.index}</legend>
                {cardFields.map(([key, label]) => (
                  <label key={key}>
                    {label}
                    <input
                      value={card[key]}
                      disabled={busy}
                      onChange={(e) =>
                        onChange({
                          ...result,
                          cardEdits: {
                            ...result.cardEdits,
                            [card.index]: {
                              ...result.cardEdits?.[card.index],
                              [key]: e.target.value,
                              ...(key === "sex" ? { sexEn: "" } : {}),
                            },
                          },
                          cards: result.cards.map((c, i) =>
                            i === cardIndex
                              ? { ...c, [key]: e.target.value, ...(key === "sex" ? { sexEn: "" } : {}) }
                              : c
                          ),
                        })
                      }
                    />
                  </label>
                ))}
              </fieldset>
            ))}
            <details>
              <summary>Preview Field Export</summary>
              <pre>{cardsMarkdown(result)}</pre>
            </details>
          </>
        )}
        {current === "text" && (
          <>
            <label className="editor-hint" htmlFor="full-text">
              {allowTextOverride
                ? "Edit the export text. Line or table edits replace this text override."
                : "Edit native content in Lines and Tables to keep scans in their original places."}
            </label>
            <textarea
              id="full-text"
              className="full-text"
              readOnly={!allowTextOverride}
              value={pageMarkdown(result)}
              disabled={busy}
              onChange={(e) => onChange({ ...result, textOverride: e.target.value })}
            />
          </>
        )}
        {!result.lines.length && !result.tables.length && (
          <div className="output-empty">
            <p>No text found on this page.</p>
            <span>Try rotating the image, switching to Line mode, or a clearer scan.</span>
          </div>
        )}
      </div>
    </>
  );
}
