import { Fragment, type ReactNode } from "react";
import type { TutorMessage, TutorVisual } from "@mindguide/contracts";
import { unescapeLiteralNewlines } from "@/lib/learning/student-message-format";
import { MathText } from "../shared/MathText";
import { InteractiveVisualCard } from "../visuals/InteractiveVisualCard";

// Tutor replies may contain delimited math; saved equation-editor values are
// appended to the message as a separate, undelimited LaTeX line.
const MATH_PARTS = /(\$\$[\s\S]+?\$\$|\\\[[\s\S]+?\\\]|\$[^$\n]+?\$|\\\([^\n]+?\\\)|^\\[a-zA-Z]+[^\n]*$)/gm;
const MATH_TOKEN_PREFIX = "\uE000MG_MATH_";
const MATH_TOKEN_SUFFIX = "\uE000";
const MATH_TOKEN_SPLIT = /(\uE000MG_MATH_\d+\uE000)/g;
const INLINE_CODE_SPLIT = /(`[^`\n]+`)/g;
const BOLD_SPLIT = /(\*\*[^\n]+?\*\*)/g;
const ITALIC_SPLIT = /(\*(?!\s)[^\n*]+?(?<!\s)\*)/g;

interface MathSegment {
  latex: string;
  display: boolean;
}

/** Props for {@link TutorMessageBubble}. */
export interface TutorMessageBubbleProps {
  role: TutorMessage["role"];
  text: string;
  phaseLabel?: string;
  visual?: TutorVisual;
}

function renderMathSegment(segment: MathSegment, key: string): ReactNode {
  if (segment.display) {
    return (
      <span key={key} className="block overflow-x-auto py-2">
        <MathText latex={segment.latex} displayMode />
      </span>
    );
  }
  return <MathText key={key} latex={segment.latex} />;
}

function renderMathTokens(
  raw: string,
  segments: readonly MathSegment[],
  keyPrefix: string,
): ReactNode[] {
  const nodes: ReactNode[] = [];
  const tokenParts = raw.split(MATH_TOKEN_SPLIT);

  tokenParts.forEach((part, partIdx) => {
    if (!part) return;
    if (part.startsWith(MATH_TOKEN_PREFIX) && part.endsWith(MATH_TOKEN_SUFFIX)) {
      const idx = Number(part.slice(MATH_TOKEN_PREFIX.length, -MATH_TOKEN_SUFFIX.length));
      const segment = segments[idx];
      if (segment) {
        nodes.push(renderMathSegment(segment, `${keyPrefix}-m-${partIdx}`));
      }
      return;
    }
    nodes.push(
      <Fragment key={`${keyPrefix}-txt-${partIdx}`}>
        {part}
      </Fragment>,
    );
  });

  return nodes;
}

function renderInlineFormatted(
  raw: string,
  segments: readonly MathSegment[],
  keyPrefix: string,
): ReactNode[] {
  const nodes: ReactNode[] = [];
  const codeParts = raw.split(INLINE_CODE_SPLIT);

  codeParts.forEach((codePart, codeIdx) => {
    if (!codePart) return;
    if (codePart.startsWith("`") && codePart.endsWith("`") && codePart.length >= 2) {
      nodes.push(
        <code
          key={`${keyPrefix}-c-${codeIdx}`}
          className="rounded bg-slate-100 px-1.5 py-0.5 font-mono text-[0.85em] text-slate-800 dark:bg-slate-800 dark:text-slate-200"
        >
          {renderMathTokens(codePart.slice(1, -1), segments, `${keyPrefix}-c-${codeIdx}`)}
        </code>,
      );
      return;
    }

    const boldParts = codePart.split(BOLD_SPLIT);
    boldParts.forEach((boldPart, boldIdx) => {
      if (!boldPart) return;
      if (boldPart.startsWith("**") && boldPart.endsWith("**") && boldPart.length > 4) {
        nodes.push(
          <strong
            key={`${keyPrefix}-b-${codeIdx}-${boldIdx}`}
            className="font-semibold text-slate-950 dark:text-white"
          >
            {renderMathTokens(boldPart.slice(2, -2), segments, `${keyPrefix}-b-${codeIdx}-${boldIdx}`)}
          </strong>,
        );
        return;
      }

      const italicParts = boldPart.split(ITALIC_SPLIT);
      italicParts.forEach((italicPart, italicIdx) => {
        if (!italicPart) return;
        if (italicPart.startsWith("*") && italicPart.endsWith("*") && italicPart.length > 2) {
          nodes.push(
            <em key={`${keyPrefix}-i-${codeIdx}-${boldIdx}-${italicIdx}`}>
              {renderMathTokens(
                italicPart.slice(1, -1),
                segments,
                `${keyPrefix}-i-${codeIdx}-${boldIdx}-${italicIdx}`,
              )}
            </em>,
          );
        } else {
          nodes.push(
            ...renderMathTokens(
              italicPart,
              segments,
              `${keyPrefix}-t-${codeIdx}-${boldIdx}-${italicIdx}`,
            ),
          );
        }
      });
    });
  });

  return nodes;
}

function renderAssistantMarkdown(text: string): ReactNode {
  const segments: MathSegment[] = [];
  const sanitized = unescapeLiteralNewlines(text).replaceAll(MATH_TOKEN_SUFFIX, "");
  const tokenized = sanitized
    .split(MATH_PARTS)
    .map((part, index) => {
      if (index % 2 === 0) return part;
      const display = part.startsWith("$$") || part.startsWith("\\[");
      const latex =
        display || part.startsWith("\\(")
          ? part.slice(2, -2)
          : part.startsWith("$")
            ? part.slice(1, -1)
            : part;
      const tokenId = segments.length;
      segments.push({ latex, display });
      return `${MATH_TOKEN_PREFIX}${tokenId}${MATH_TOKEN_SUFFIX}`;
    })
    .join("");

  const lines = tokenized.split(/\r?\n/);
  const blocks: ReactNode[] = [];
  let i = 0;

  while (i < lines.length) {
    const trimmed = lines[i].trim();
    if (!trimmed) {
      i += 1;
      continue;
    }

    const standaloneMath = trimmed.match(/^\uE000MG_MATH_(\d+)\uE000$/);
    if (standaloneMath) {
      const seg = segments[Number(standaloneMath[1])];
      if (seg?.display) {
        blocks.push(renderMathSegment(seg, `blk-${i}`));
        i += 1;
        continue;
      }
    }

    const headingMatch = trimmed.match(/^(#{1,3})\s+(.+)$/);
    if (headingMatch) {
      blocks.push(
        <p key={`h-${i}`} className="font-semibold text-slate-950 dark:text-white">
          {renderInlineFormatted(headingMatch[2], segments, `h-${i}`)}
        </p>,
      );
      i += 1;
      continue;
    }

    if (/^[-*]\s+/.test(trimmed)) {
      const items: string[] = [];
      while (i < lines.length && /^[-*]\s+/.test(lines[i].trim())) {
        items.push(lines[i].trim().replace(/^[-*]\s+/, ""));
        i += 1;
      }
      blocks.push(
        <ul key={`ul-${i}`} className="list-disc space-y-1 pl-5">
          {items.map((item, idx) => (
            <li key={idx}>{renderInlineFormatted(item, segments, `ul-${i}-${idx}`)}</li>
          ))}
        </ul>,
      );
      continue;
    }

    if (/^\d+\.\s+/.test(trimmed)) {
      const items: string[] = [];
      while (i < lines.length && /^\d+\.\s+/.test(lines[i].trim())) {
        items.push(lines[i].trim().replace(/^\d+\.\s+/, ""));
        i += 1;
      }
      blocks.push(
        <ol key={`ol-${i}`} className="list-decimal space-y-1 pl-5">
          {items.map((item, idx) => (
            <li key={idx}>{renderInlineFormatted(item, segments, `ol-${i}-${idx}`)}</li>
          ))}
        </ol>,
      );
      continue;
    }

    const paraLines: string[] = [];
    while (
      i < lines.length &&
      lines[i].trim() !== "" &&
      !/^(#{1,3})\s+/.test(lines[i].trim()) &&
      !/^[-*]\s+/.test(lines[i].trim()) &&
      !/^\d+\.\s+/.test(lines[i].trim())
    ) {
      paraLines.push(lines[i]);
      i += 1;
    }
    blocks.push(
      <p key={`p-${i}`} className="whitespace-pre-wrap">
        {renderInlineFormatted(paraLines.join("\n"), segments, `p-${i}`)}
      </p>,
    );
  }

  return <div className="space-y-2">{blocks}</div>;
}

/**
 * Renders a chat bubble for either the learner (plain text + KaTeX) or the AI tutor
 * (safe Markdown formatting + KaTeX math).
 *
 * @param props - See {@link TutorMessageBubbleProps}.
 * @returns Styled chat message article element.
 */
export function TutorMessageBubble({
  role,
  text,
  phaseLabel,
  visual,
}: TutorMessageBubbleProps) {
  const student = role === "student";
  const hasVisual = !student && Boolean(visual);
  return (
    <article aria-label={student ? "You" : "AI tutor"} className={`flex items-start gap-2.5 ${student ? "flex-row-reverse" : ""}`}>
      <span aria-hidden="true" className={`mt-1 flex h-7 w-7 shrink-0 items-center justify-center rounded-full text-[10px] font-bold ${student ? "bg-violet-100 dark:bg-violet-950/60 text-violet-700 dark:text-violet-300" : "bg-white dark:bg-slate-900 text-violet-600 dark:text-violet-300"}`}>
        {student ? "You" : "MG"}
      </span>
      <div className={`min-w-0 max-w-[85%] overflow-x-auto break-words rounded-2xl px-4 py-3 text-sm leading-6 ${hasVisual ? "sm:max-w-[85%]" : "sm:max-w-[75%]"} ${student ? "whitespace-pre-wrap rounded-tr-md bg-violet-600 text-white" : "rounded-tl-md border border-slate-200/80 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-200 shadow-sm"}`}>
        {phaseLabel && (
          <span
            className={`mb-1 block text-[11px] font-semibold tracking-wide ${
              student ? "text-violet-100" : "text-violet-700 dark:text-violet-300"
            }`}
          >
            {phaseLabel}
          </span>
        )}
        {student
          ? text.split(MATH_PARTS).map((part, index) => {
              if (index % 2 === 0) return <span key={index}>{part}</span>;
              const display = part.startsWith("$$") || part.startsWith("\\[");
              const latex = display || part.startsWith("\\(") ? part.slice(2, -2) : part.startsWith("$") ? part.slice(1, -1) : part;
              return <span key={index} className={display ? "block overflow-x-auto py-2" : undefined}><MathText latex={latex} displayMode={display} /></span>;
            })
          : (
            <>
              {renderAssistantMarkdown(text)}
              {visual && <InteractiveVisualCard visual={visual} />}
            </>
          )}
      </div>
    </article>
  );
}
