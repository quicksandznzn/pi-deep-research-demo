import MarkdownIt from "markdown-it";
import DOMPurify from "dompurify";

const markdown = new MarkdownIt({ html: false, linkify: true });

export function renderMarkdown(content: string) {
  const template = window.document.createElement("template");
  template.innerHTML = DOMPurify.sanitize(
    markdown.render(content.replace(/\\(?:r\\)?n/g, "\n")),
    {
      USE_PROFILES: { html: true },
      FORBID_TAGS: ["style", "img"],
    },
  );
  return template.innerHTML;
}
