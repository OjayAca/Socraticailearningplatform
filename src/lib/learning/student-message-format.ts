const DELIMITED_MATH_RE =
  /^(?:\$\$[\s\S]+\$\$|\\\[[\s\S]+\\\]|\$[^$\n]+\$|\\\([^\n]+\\\))$/;

const LATEX_N_COMMAND_RE =
  /^(?:nabla|natural|nearrow|neg(?:thickspace|thinspace|medspace)?|neq|newline|nexists|ngeq(?:q|slant)?|ni|n[Ll]eftrightarrow|n[Ll]eftarrow|n[Rr]ightarrow|nleq(?:q|slant)?|nless|nmid|nobreak(?:space)?|noindent|nolimits|nonscript|normalsize|notin|not|nparallel|nprec(?:eq)?|nshort(?:mid|parallel)|nsim|nsubseteqq?|nsucc(?:eq)?|nsupseteqq?|ntriangle(?:left|right)(?:eq)?|nu(?:ll(?:delimiterspace)?)?|number|n[vV](?:dash|Dash)|nwarrow|ne)\b/;

/**
 * Unescapes stray literal `\n` line breaks from model JSON strings while preserving
 * valid LaTeX commands beginning with `\n` (such as `\neq`, `\neg`, `\nu`, `\notin`, `\nabla`).
 *
 * @param value - Raw string produced by the model or stored in Firestore.
 * @returns String with stray literal `\n` sequences converted to real newline characters.
 */
export function unescapeLiteralNewlines(value: string): string {
  return value.replace(/(\\+)n/g, (full, slashes: string, offset: number, source: string) => {
    if (slashes.length % 2 === 0) return full;
    const afterN = source.slice(offset + full.length);
    if (LATEX_N_COMMAND_RE.test(`n${afterN}`)) {
      return full;
    }
    return `${slashes.slice(0, -1)}\n`;
  });
}

/**
 * Formats a learner's plain-text reasoning and optional MathLive LaTeX expression
 * into a single chat message string where equation lines carry explicit KaTeX delimiters.
 *
 * @param plainText - Plain-text reasoning entered by the learner.
 * @param latex - Optional LaTeX expression from the equation editor.
 * @returns Combined message text with delimited LaTeX when equation content is present.
 */
export function formatStudentMessageText(plainText: string, latex?: string): string {
  const trimmedPlain = plainText.trim();
  const trimmedLatex = (latex ?? "").trim();
  if (!trimmedLatex) {
    return trimmedPlain;
  }

  let formattedLatex = trimmedLatex;
  if (!DELIMITED_MATH_RE.test(trimmedLatex)) {
    formattedLatex = trimmedLatex.includes("\n")
      ? `\\[${trimmedLatex}\\]`
      : `\\(${trimmedLatex}\\)`;
  }

  return [trimmedPlain, formattedLatex].filter(Boolean).join("\n");
}
