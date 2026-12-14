import type { Parent, Root, RootContent } from "mdast";
import remarkCjkFriendly from "remark-cjk-friendly/parseOnly";
import remarkGfm from "remark-gfm";

// Model replies often use one newline per thought, or <br> in table cells.
// Work on parsed prose only. Escaped markers, URLs, inline code and fences
// must retain the exact characters the model returned.
function layoutProse(parent: Parent) {
  parent.children = parent.children.flatMap((node): RootContent[] => {
    if ("children" in node) layoutProse(node);
    if (node.type === "html" && /^<br\s*\/?>$/i.test(node.value))
      return [{ type: "break" }];
    if (node.type !== "text" || !node.value.includes("\n")) return [node];
    const parts: RootContent[] = [];
    for (const [i, value] of node.value.split(/\r?\n/).entries()) {
      if (i) parts.push({ type: "break" });
      if (value) parts.push({ type: "text", value });
    }
    return parts;
  });
  // Give standalone bold labels a little more separation than inline emphasis.
  if (
    parent.type === "paragraph" &&
    parent.children.length === 1 &&
    parent.children[0].type === "strong"
  ) {
    parent.data = {
      ...parent.data,
      hProperties: { className: ["ai-answer-label"] },
    };
  }
}

export const answerPlugins = [
  remarkGfm,
  remarkCjkFriendly,
  () => (root: Root) => layoutProse(root),
];
