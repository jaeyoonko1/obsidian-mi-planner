// MI_Planner f04aa8c web/js/mdconv.js L26-84 (local adapter).
export const SIZES = [11, 13, 15, 18, 22, 28]; // px presets (6 steps)
export const BASE_PX = 15;
export const COLORS = ["#1f2430", "#d93025", "#e8710a", "#188038", "#1a73e8", "#7b1fa2", "#6b7280"];
export const HLS = ["#fff176", "#a5f3a5", "#a5d8ff", "#ffc9de", "#ffd8a8"];

/** Link target written into `[text](url)`: nothing that could end the link or be read as markup. */
export function markdownUrl(href) {
  return String(href).trim()
    .replace(/[\s()<>*`|"\\]/g, (ch) => "%" + ch.charCodeAt(0).toString(16).toUpperCase().padStart(2, "0"))
    .replace(/~~/g, "%7E%7E");
}

export const esc = (s) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
export const sameCellBreak = '<br style="mso-data-placement:same-cell">';
export const excelTextFormat = '"\\@"';
export const needsTextFormat = text => /^[\s\u200b]*[=+@-]|^\s*0\d|^\s*\d{16,}\s*$/.test(text);
export const escapeAttribute = text => esc(text).replace(/"/g, "&quot;").replace(/\r/g, "&#13;").replace(/\n/g, "&#10;");
const WIKI_TOKEN = /\[\[[^\x00\[\]\\\r\n]+\]\]/g;

// ---------------------------------------------------------------- reader --
export function inlineToHtml(text) {
  const hold = [];
  const put = (html) => {
    hold.push(html);
    return `\u0000${hold.length - 1}\u0000`;
  };
  let s = text.replace(/\u0000/g, "");
  s = s.replace(/\\([\\*`~<>[\]!#\-.+_)|])/g, (_, c, offset, line) => put(
    c === "[" && line[offset + 2] === "[" ? '<span data-wiki-literal>[</span>' : esc(c)
  ));
  s = s.replace(/`([^`]+)`/g, (_, c) => put(`<code>${esc(c)}</code>`));
  s = s.replace(WIKI_TOKEN, (token) => put(esc(token)));
  s = s.replace(/<(\/?)u>/gi, (_, c) => put(`<${c}u>`));
  // the journal writes a bare <mark> (default yellow); older notes wrote <mark style="background:#rrggbb">.
  // data-s remembers the styled spelling of the default colour so it is written back the way it was read.
  s = s.replace(/<mark style="background:(#[0-9a-fA-F]{6})">/gi, (_, c) =>
    put(`<mark${c.toLowerCase() === HLS[0] ? ' data-s="1"' : ""} style="background:${c}">`));
  s = s.replace(/<mark>/gi, () => put(`<mark style="background:${HLS[0]}">`));
  s = s.replace(/<\/mark>/gi, () => put("</mark>"));
  s = s.replace(/<span style="([^"]*)">/gi, (_, css) => {
    const color = /color:\s*(#[0-9a-fA-F]{6})/.exec(css);
    const size = /font-size:\s*(\d{1,2})px/.exec(css);
    const decl = [color && `color:${color[1]}`, size && `font-size:${size[1]}px`].filter(Boolean).join(";");
    return put(decl ? `<span style="${decl}">` : "<span>");
  });
  s = s.replace(/<\/span>/gi, () => put("</span>"));
  s = esc(s)
    .replace(/\*\*\*(.+?)\*\*\*/g, "<b><i>$1</i></b>")
    .replace(/\*\*(.+?)\*\*/g, "<b>$1</b>")
    .replace(/\*(.+?)\*/g, "<i>$1</i>")
    .replace(/~~(.+?)~~/g, "<s>$1</s>");
  return s.replace(/\u0000(\d+)\u0000/g, (_, i) => hold[+i]);
}
