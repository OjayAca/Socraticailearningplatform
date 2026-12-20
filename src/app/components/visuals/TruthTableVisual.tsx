import { useState } from "react";
import type { TruthTableData } from "@mindguide/contracts";
import { FormattedMathText } from "../shared/MathText";
import type { VisualRendererProps } from "./visual-theme";

/**
 * Interactive truth-table visualizer with tappable column headers, row focus,
 * and optional progressive target-column hide/reveal toggle.
 *
 * @param props - See {@link VisualRendererProps}.
 * @returns Accessible interactive truth table.
 */
export function TruthTableVisual({
  data,
  selectedPartId,
  onSelectPart,
}: VisualRendererProps<TruthTableData>) {
  const hasTargetColumn = data.columns.some((col) => col.isTarget);
  const [hideTarget, setHideTarget] = useState<boolean>(
    Boolean(data.revealStepByStep && hasTargetColumn),
  );
  const [activeRowId, setActiveRowId] = useState<string | null>(null);

  return (
    <div className="space-y-2.5">
      {data.revealStepByStep && hasTargetColumn && (
        <div className="flex items-center justify-end">
          <button
            type="button"
            aria-pressed={!hideTarget}
            onClick={() => setHideTarget((prev) => !prev)}
            className="min-h-8 rounded-lg border border-slate-200 bg-white px-2.5 py-1 text-xs font-medium text-slate-700 transition hover:bg-slate-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-violet-500 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-slate-800"
          >
            {hideTarget ? "Show target column" : "Hide target column"}
          </button>
        </div>
      )}

      <div className="overflow-x-auto rounded-xl border border-slate-200/80 dark:border-slate-700/80">
        <table className="w-full border-collapse text-left text-xs">
          <thead className="bg-slate-100/90 text-slate-800 dark:bg-slate-800/90 dark:text-slate-100">
            <tr>
              {data.columns.map((col) => {
                const selectedCol = Boolean(selectedPartId && col.partId === selectedPartId);
                return (
                  <th key={col.id} scope="col" className="border-b border-slate-200 px-3 py-2 dark:border-slate-700">
                    {col.partId ? (
                      <button
                        type="button"
                        aria-label={col.label}
                        aria-pressed={selectedCol}
                        onClick={() => col.partId && onSelectPart(col.partId)}
                        className={`inline-flex min-h-8 items-center rounded-md px-1.5 py-0.5 font-semibold transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-violet-500 ${
                          selectedCol
                            ? "bg-violet-600 text-white"
                            : "hover:bg-violet-100 dark:hover:bg-violet-950/60"
                        }`}
                      >
                        <FormattedMathText text={col.label} />
                      </button>
                    ) : (
                      <span className="font-semibold">
                        <FormattedMathText text={col.label} />
                      </span>
                    )}
                  </th>
                );
              })}
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-200/70 bg-white dark:divide-slate-800 dark:bg-slate-900">
            {data.rows.map((row) => {
              const selectedRow =
                activeRowId === row.id || Boolean(selectedPartId && row.partId === selectedPartId);
              const highlighted = selectedRow || Boolean(!activeRowId && !selectedPartId && row.highlighted);
              const clickable = Boolean(row.partId);
              return (
                <tr
                  key={row.id}
                  onClick={() => {
                    setActiveRowId((prev) => (prev === row.id ? null : row.id));
                    if (row.partId) onSelectPart(row.partId);
                  }}
                  className={`transition ${
                    clickable ? "cursor-pointer" : ""
                  } ${
                    highlighted
                      ? "bg-violet-50/90 dark:bg-violet-950/40"
                      : "hover:bg-slate-50 dark:hover:bg-slate-800/50"
                  }`}
                >
                  {data.columns.map((col, idx) => {
                    const masked = hideTarget && col.isTarget;
                    const cellValue = masked ? "?" : (row.cells[idx] ?? "?");
                    return (
                      <td
                        key={`${row.id}-${col.id}`}
                        className={`px-3 py-2 font-mono ${
                          masked
                            ? "text-slate-400 dark:text-slate-500"
                            : "text-slate-800 dark:text-slate-200"
                        }`}
                      >
                        <FormattedMathText text={cellValue} />
                      </td>
                    );
                  })}
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </div>
  );
}
