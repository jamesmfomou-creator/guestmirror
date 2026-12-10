// Readable layout for a rewritten listing description, in the plain text
// Airbnb accepts: line breaks only, no Markdown, no added emoji. The layout
// changes; the words do not -- nothing is added, removed or reworded:
//  - Markdown the model may emit (**bold**, # headings) is unwrapped;
//  - list items ("-", "*", "•", "–") become "• " items, one per line;
//  - inline section labels ("SALON : ...", "Cuisine : ...") start their own
//    paragraph;
//  - a long paragraph is split every two or three sentences;
//  - one blank line between paragraphs, never more.

const SENTENCE_SPLIT = /(?<=[.!?…])\s+(?=[«"A-ZÀÂÄÇÉÈÊËÎÏÔÖÙÛÜ0-9])/u;
const LONG_PARAGRAPH = 320;

function unwrapMarkdown(line: string): string {
  return line
    .replace(/^\s{0,3}#{1,6}\s+/, "")
    .replace(/\*\*(.+?)\*\*/g, "$1")
    .replace(/__(.+?)__/g, "$1");
}

/** "SALON : canapé..." or "Cuisine : ..." inside a paragraph: a section of its own. */
function splitInlineSections(paragraph: string): string[] {
  // A label: 3 to 30 letters (capitalised word or all caps), right after a sentence end, followed by " : ".
  const re = /(?<=[.!?…]\s+)(?=(?:[A-ZÀÂÄÇÉÈÊËÎÏÔÖÙÛÜ][A-ZÀÂÄÇÉÈÊËÎÏÔÖÙÛÜa-zàâäçéèêëîïôöùûü' ]{2,29})\s?:\s)/u;
  return paragraph.split(re).map((p) => p.trim()).filter(Boolean);
}

function splitLong(paragraph: string): string[] {
  if (paragraph.length <= LONG_PARAGRAPH) return [paragraph];
  const sentences = paragraph.split(SENTENCE_SPLIT);
  if (sentences.length < 3) return [paragraph];
  const out: string[] = [];
  let cur: string[] = [];
  for (const s of sentences) {
    cur.push(s);
    const len = cur.join(" ").length;
    if (cur.length >= 3 || (cur.length >= 2 && len >= 220)) {
      out.push(cur.join(" "));
      cur = [];
    }
  }
  if (cur.length) {
    // A lone short sentence at the end joins the previous paragraph.
    if (out.length && cur.length === 1 && cur[0].length < 90) out[out.length - 1] += ` ${cur[0]}`;
    else out.push(cur.join(" "));
  }
  return out;
}

export function formatListingDescription(text: string): string {
  const lines = text.replace(/\r\n?/g, "\n").split("\n").map((l) => unwrapMarkdown(l).trim());
  // Group into blocks: paragraphs (separated by blank lines) and list items.
  const blocks: { kind: "p" | "li"; text: string }[] = [];
  for (const line of lines) {
    if (!line) {
      blocks.push({ kind: "p", text: "" });
      continue;
    }
    const item = line.match(/^[-*•–]\s+(.*)$/u);
    if (item) {
      blocks.push({ kind: "li", text: item[1].trim() });
      continue;
    }
    // Every line the model wrote on its own stays on its own (a title-like line, a short paragraph).
    blocks.push({ kind: "p", text: line });
  }
  const parts: string[] = [];
  let list: string[] = [];
  const flush = () => {
    if (list.length) parts.push(list.map((l) => `• ${l}`).join("\n"));
    list = [];
  };
  for (const b of blocks) {
    if (b.kind === "li") {
      list.push(b.text);
      continue;
    }
    flush();
    if (!b.text) continue;
    for (const section of splitInlineSections(b.text)) parts.push(...splitLong(section));
  }
  flush();
  return parts.join("\n\n").trim();
}
