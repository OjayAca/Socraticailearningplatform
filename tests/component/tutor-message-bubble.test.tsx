import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { FormattedMathText } from "@/app/components/shared/MathText";
import { TutorMessageBubble } from "@/app/components/session/TutorMessageBubble";
import { formatStudentMessageText } from "@/lib/learning/student-message-format";

afterEach(cleanup);

describe("tutor message content", () => {
  it("renders inline, display, and saved equation-editor notation", () => {
    const { container } = render(<TutorMessageBubble role="assistant" text={"Consider \\(x^2\\).\n$$\\frac{1}{2}$$\n\\sqrt{4}"} />);
    expect(screen.getByRole("article", { name: "AI tutor" })).toBeVisible();
    expect(container.querySelectorAll(".katex")).toHaveLength(3);
    expect(container).toHaveTextContent("Consider");
  });

  it("keeps malformed notation readable and renders markup as plain text", () => {
    const { container } = render(<TutorMessageBubble role="student" text={'<img src=x onerror=alert(1)> $\\notACommand{2}$'} />);
    expect(screen.getByRole("article", { name: "You" })).toHaveTextContent("\\notACommand{2}");
    expect(container.querySelector("img")).toBeNull();
    expect(container).toHaveTextContent("<img src=x onerror=alert(1)>");
  });

  it("avoids inline scrollbars on tall symbols while preserving horizontal scroll for display equations", () => {
    const bubble = render(
      <TutorMessageBubble role="assistant" text={"Inline \\(\\mathbb{Z}\\) and block $$\\frac{1}{2}$$"} />,
    );
    const bubbleKatex = Array.from(bubble.container.querySelectorAll(".katex"));
    expect(bubbleKatex).toHaveLength(2);
    expect(bubbleKatex[0].parentElement).toHaveClass("inline", "align-baseline");
    expect(bubbleKatex[0].parentElement).not.toHaveClass("overflow-x-auto");
    expect(bubbleKatex[1].closest("span.block")).toHaveClass("block", "overflow-x-auto");
    bubble.unmount();

    const formatted = render(
      <FormattedMathText text={"Inline \\(\\mathbb{Z}\\) and block $$\\frac{1}{2}$$"} />,
    );
    const formattedKatex = Array.from(formatted.container.querySelectorAll(".katex"));
    expect(formattedKatex).toHaveLength(2);
    expect(formattedKatex[0].parentElement).toHaveClass("inline", "align-baseline");
    expect(formattedKatex[0].parentElement).not.toHaveClass("overflow-x-auto");

    const displayWrapper = formattedKatex[1].closest(".katex-display")?.parentElement;
    expect(displayWrapper).toHaveClass("block", "overflow-x-auto", "overflow-y-hidden");
  });

  it("renders assistant Markdown formatting (bold, italic, code, headings, and lists) safely alongside KaTeX math", () => {
    const markdown = [
      "### Core Idea",
      "",
      "We want the **sample mean** $\\bar{x}$ using `n - 1` or *n* carefully:",
      "- Step 1: Add the values",
      "- Step 2: Divide by $n$",
      "",
      "1. Check your sum",
      "2. Interpret the result",
    ].join("\n");

    const { container } = render(<TutorMessageBubble role="assistant" text={markdown} />);
    expect(container.querySelector("strong")).toHaveTextContent("sample mean");
    expect(container.querySelector("em")).toHaveTextContent("n");
    expect(container.querySelector("code")).toHaveTextContent("n - 1");
    expect(container.querySelectorAll("ul li")).toHaveLength(2);
    expect(container.querySelectorAll("ol li")).toHaveLength(2);
    expect(container.querySelectorAll(".katex")).toHaveLength(2);
  });

  it("renders raw HTML inside assistant messages as literal text without injecting DOM nodes", () => {
    const { container } = render(
      <TutorMessageBubble role="assistant" text={'**Note:** <img src=x onerror=alert(1)>'} />,
    );
    expect(container.querySelector("img")).toBeNull();
    expect(container).toHaveTextContent("<img src=x onerror=alert(1)>");
    expect(container.querySelector("strong")).toHaveTextContent("Note:");
  });

  it("renders bold Markdown spans containing inline KaTeX math without leaving literal asterisks", () => {
    const { container } = render(
      <TutorMessageBubble
        role="assistant"
        text={"Multiplying gives **$\\\\frac{25}{36}$, which is the probability of rolling no 6s at all** on both dice."}
      />,
    );
    const strong = container.querySelector("strong");
    expect(strong).not.toBeNull();
    expect(strong?.querySelector(".katex")).not.toBeNull();
    expect(strong).toHaveTextContent("which is the probability of rolling no 6s at all");
    expect(container.textContent).not.toContain("**");
  });

  it("renders displayMode equations, unescapes stray literal newlines, and renders formatted student equations", () => {
    const { container } = render(
      <>
        <TutorMessageBubble
          role="assistant"
          text={"Check $x \\neq 0$. \\n\\nUsing the complement rule: $$\\frac{11}{36}$$"}
        />
        <TutorMessageBubble
          role="student"
          text={formatStudentMessageText("Here is my setup:", "A^c = U \\setminus A")}
        />
      </>,
    );
    expect(container.querySelector(".katex-display")).not.toBeNull();
    expect(container.textContent).not.toContain("\\n\\n");
    expect(screen.getByRole("article", { name: "AI tutor" }).querySelectorAll(".katex").length).toBeGreaterThanOrEqual(2);
    expect(screen.getByRole("article", { name: "You" }).querySelector(".katex")).not.toBeNull();
    expect(screen.getByRole("article", { name: "You" }).querySelector(".katex-html")?.textContent).not.toContain("\\setminus");
  });
});
