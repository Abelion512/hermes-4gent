// @vitest-environment jsdom
import { syntaxTree } from "@codemirror/language";
import { EditorView } from "@codemirror/view";
import { act } from "react";
import { createRoot } from "react-dom/client";
import { expect, it, vi } from "vitest";

import { WorkflowCodeEditor } from "./workflow-code-editor";

vi.mock("@/themes", () => ({
  useTheme: () => ({ theme: { palette: { background: { hex: "#0d1117" } } } }),
}));

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

it("wraps Markdown prompts and highlights prose as well as fenced Python", async () => {
  const container = document.createElement("div");
  document.body.append(container);
  const root = createRoot(container);
  const prompt = ["# Review jobs", "", "Use `score`.", "", "```python", "def score():", "    return 95", "```"].join("\n");
  try {
    await act(async () => {
      root.render(<WorkflowCodeEditor ariaLabel="Prompt" autoFocus={false} disabled={false}
        filePath="prompt.md" framed initialValue={prompt} onChange={vi.fn()} />);
    });
    const content = container.querySelector<HTMLElement>('[aria-label="Prompt"]')!;
    const editor = EditorView.findFromDOM(content.closest<HTMLElement>(".cm-editor")!)!;
    // CodeMirror parses incrementally after mount, so wait for both the Markdown fence and the
    // inner Python tree to land rather than reading them on the first frame.
    await vi.waitFor(() => {
      const live = syntaxTree(editor.state);
      const tree = live.toString();
      expect(tree).toContain("ATXHeading1");
      expect(tree).toContain("InlineCode");
      expect(tree).toContain("FencedCode");
      expect(live.resolveInner(prompt.indexOf("return") + 1).name).toBe("return");
    });
    expect(content.classList.contains("cm-lineWrapping")).toBe(true);
    expect([...content.querySelectorAll(".cm-line span")].map(span => span.textContent?.trim()))
      .toEqual(expect.arrayContaining(["Review jobs", "score", "return"]));
  } finally {
    await act(async () => { root.unmount(); });
    container.remove();
  }
});
