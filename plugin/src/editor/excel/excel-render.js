// MI_Planner f04aa8c web/js/mdconv.js L41-43,105-352 (local adapter).
import { excelBorderEdges, excelDiagonalStroke, excelPatternedBorder } from "../../core/markdown/excel/paste-excel.js";
import { esc } from "../../core/markdown/excel/excel-inline.js";
const escAttr = (s) => esc(s).replace(/"/g, "&quot;").replace(/\r/g, "&#13;");
const excelLength = (value) => !value || /[a-z]$/i.test(value) ? value : `${value}px`;

function excelStyle(styles) {
  const declarations = Object.entries(styles).filter(([, value]) => value != null);
  return declarations.length ? ` style="${escAttr(declarations.map(([name, value]) => `${name}:${value}`).join(";"))}"` : "";
}

const excelStripes = {
  "horz-stripe": [2, 0],
  "vert-stripe": [2, 90],
  "diag-stripe": [2, 45],
  "reverse-diag-stripe": [2, 135],
  "diag-cross": [1.5, 45, 135],
  "thick-diag-cross": [2, 45, 135],
  "thin-horz-stripe": [1, 0],
  "thin-vert-stripe": [1, 90],
  "thin-diag-stripe": [1, 45],
  "thin-reverse-diag-stripe": [1, 135],
  "thin-horz-cross": [1, 0, 90],
  "thin-diag-cross": [1, 45, 135],
};

function excelFillStyles(fill) {
  if (!fill) return {};
  const { pattern, foreground } = fill; // already validated by inspectExcelTableBlock
  if (Object.hasOwn(excelStripes, pattern)) {
    const [width, ...angles] = excelStripes[pattern];
    const layers = angles.map(angle =>
      `repeating-linear-gradient(${angle}deg, ${foreground} 0 ${width}px, transparent 0 4px)`);
    return { "background-image": layers.join(", ") };
  }
  if (pattern === "gray-50") {
    return {
      "background-image": `conic-gradient(${foreground} 25%, transparent 0 50%, ${foreground} 0 75%, transparent 0)`,
      "background-size": "2px 2px",
    };
  }
  const dotSize = { "gray-0625": "4px 4px", "gray-125": "4px 2px", "gray-25": "2px 2px", "gray-75": "2px 2px" };
  const colors = pattern === "gray-75" ? [foreground, "transparent"] : ["transparent", foreground];
  return {
    "background-image": `conic-gradient(at 1px 1px, ${colors[0]} 270deg, ${colors[1]} 0)`,
    "background-size": dotSize[pattern],
  };
}

function excelUnderlineStyles(value) {
  switch (value?.toLowerCase()) {
    case "double": return { "text-decoration-style": "double" };
    case "single-accounting":
      return { "text-decoration-style": "solid", "text-underline-offset": "0.2em", "text-decoration-skip-ink": "none" };
    case "double-accounting":
      return { "text-decoration-style": "double", "text-underline-offset": "0.2em", "text-decoration-skip-ink": "none" };
    default: return {};
  }
}

function excelCellText(displayText, richText) {
  if (richText) {
    return richText.map((line) => line.map((run) => {
      const decoration = excelUnderlineStyles(run.styles["text-underline-style"]);
      const text = esc(run.text);
      const content = run.script ? `<${run.script}>${text}</${run.script}>` : text;
      return `<span${excelStyle({ ...run.styles, ...decoration })}>${content}</span>`;
    }).join("")).join("<br>");
  }
  return esc(displayText).replace(/\r\n?|\n/g, "<br>");
}

function orientExcelText(html, rotation, layout) {
  const angle = Number(rotation);
  let orientation;
  if (layout?.toLowerCase() === "vertical-ideographic") {
    orientation = { "writing-mode": "vertical-rl", "text-orientation": "upright" };
  } else if (Math.abs(angle) === 90) {
    orientation = { "writing-mode": "vertical-rl", "text-orientation": "sideways", rotate: angle > 0 ? "180deg" : null };
  } else if (angle && Math.abs(angle) < 90) {
    // Positive Excel angles ascend as the text advances.
    orientation = { transform: `rotate(${-angle}deg)` };
  }
  return orientation ? `<span class="note-excel-oriented"${excelStyle(orientation)}>${html}</span>` : html;
}

function excelDiagonalBorders(down, up) {
  const paths = [];
  const doubleLines = [];
  for (const [value, path, corner] of [
    [down, "M0 0L100 100", "top right"],
    [up, "M0 100L100 0", "bottom right"],
  ]) {
    const stroke = excelDiagonalStroke(value);
    if (!stroke) continue;
    if (stroke.doubleWidth) {
      // A corner gradient stays perpendicular to the diagonal as the cell resizes.
      const edge = stroke.doubleWidth / 2;
      const gap = stroke.doubleWidth / 6;
      const ink = stroke.stroke;
      const bands = [
        `transparent calc(50% - ${edge}px)`,
        `${ink} calc(50% - ${edge}px) calc(50% - ${gap}px)`,
        `transparent calc(50% - ${gap}px) calc(50% + ${gap}px)`,
        `${ink} calc(50% + ${gap}px) calc(50% + ${edge}px)`,
        `transparent calc(50% + ${edge}px)`,
      ].join(", ");
      const style = excelStyle({ "background-image": `linear-gradient(to ${corner}, ${bands})` });
      doubleLines.push(`<span class="note-excel-double-diagonal" aria-hidden="true"${style}></span>`);
      continue;
    }
    paths.push(`<path d="${path}" vector-effect="non-scaling-stroke"${excelStyle(stroke)}></path>`);
  }
  const svg = paths.length
    ? `<svg class="note-excel-diagonals" aria-hidden="true" focusable="false" viewBox="0 0 100 100" preserveAspectRatio="none">${paths.join("")}</svg>`
    : "";
  return svg + doubleLines.join("");
}

function excelPatternedEdges(styles) {
  const overlays = [];
  for (const name of excelBorderEdges) {
    const pattern = excelPatternedBorder(styles[name]);
    if (!pattern) continue;
    const { width, pixels, ink, segments, slanted } = pattern;
    const side = name.slice("border-".length);
    const horizontal = side === "top" || side === "bottom";
    const angle = (horizontal ? 90 : 180) + (slanted ? 30 : 0);
    let distance = 0;
    const stops = segments.map((length, index) => {
      const start = distance * pixels;
      distance += length;
      return `${index % 2 ? "transparent" : ink} ${start}px ${distance * pixels}px`;
    });
    const overlay = excelStyle({
      [horizontal ? "height" : "width"]: width,
      "background-image": `repeating-linear-gradient(${angle}deg, ${stops.join(", ")})`,
    });
    styles[name] = `${width} solid transparent`;
    overlays.push(`<span class="note-excel-patterned-edge" data-side="${side}" aria-hidden="true"${overlay}></span>`);
  }
  return overlays.join("");
}

function blocksExcelOverflow(cell) {
  if (!cell) return false;
  return !!(cell.displayText || cell.value || cell.fillPattern || cell.styles?.["background-color"]
    || (cell.rowSpan ?? 1) > 1 || (cell.colSpan ?? 1) > 1
    || excelDiagonalStroke(cell.styles?.["mso-diagonal-down"]) || excelDiagonalStroke(cell.styles?.["mso-diagonal-up"])
    || Object.entries(cell.styles ?? {}).some(([name, value]) =>
      /^border(?:-|$)/.test(name) && !/\b(?:none|hidden)\b/i.test(value)));
}

const excelResizeHandle = '<button type="button" tabindex="-1" class="note-excel-resize" aria-label="끌어서 열 너비 조절"></button>';

export function excelGridHtml(table) {
  const width = table.columns.length;
  const covered = new Uint8Array(table.rows.length * width);
  const widths = table.columns.map(id => excelLength(table.columnWidths?.[id]));
  const columns = widths.map(width => `<col${excelStyle({ width })}>`).join("");
  // The fixed layout can use the recorded column widths only when all of them are known.
  const hasColumnWidths = widths.map(Number.parseFloat).every(width => Number.isFinite(width) && width > 0);
  let layout = hasColumnWidths
    ? ` data-excel-fixed${excelStyle({ width: `calc(${widths.join(" + ")})` })}`
    : "";
  // Keep intrinsic table layout for spans. Large rectangular grids can lay out
  // each row independently so a value change cannot remeasure every column.
  const large = width * table.rows.length >= 5000 && table.rows.every(row =>
    row.cells.every(cell => !(cell?.rowSpan > 1 || cell?.colSpan > 1)));
  if (large) {
    const tracks = widths.map(w => w || "var(--mi-px-100)");
    layout = (hasColumnWidths ? " data-excel-fixed" : "") + " data-excel-large" +
      excelStyle({ "--mi-excel-tracks": tracks.join(" "), width: "calc(" + tracks.join(" + ") + ")" });
  }
  const rows = table.rows.map((row, y) => {
    const cells = row.cells.map((cell, x) => {
      if (covered[y * width + x]) return "";
      const location = `tabindex="-1" data-excel-row="${row.id}" data-excel-column="${table.columns[x]}" data-excel-x="${x}"`;
      if (!cell) return `<td ${location}>${excelResizeHandle}</td>`;
      const { rowSpan = 1, colSpan = 1, styles = {} } = cell;
      for (let r = y; r < y + rowSpan; r++) {
        covered.fill(1, r * width + x + (r === y ? 1 : 0), r * width + x + colSpan);
      }
      const dimensions = { width: excelLength(cell.width), height: excelLength(cell.height) };
      const alignment = /^(?:general)?$/i.test(styles["text-align"] ?? "") && cell.value?.type === "number"
        ? { "text-align": "right" } : {};
      const { displayText, richText } = cell;
      const runs = richText?.map((line) => line.map((run) => run.text).join("")).join("\n") === displayText
        ? richText : null;
      const {
        "mso-rotate": rotation, "layout-flow": layout, "mso-text-control": textControl,
        "mso-diagonal-down": diagonalDown, "mso-diagonal-up": diagonalUp, ...renderedStyles
      } = styles;
      const cellStyles = { ...renderedStyles, ...alignment, ...excelFillStyles(cell.fillPattern) };
      const whiteSpace = styles["white-space"]?.toLowerCase();
      if (/(?:^ | {2}| $)/m.test(displayText)) {
        // Imported display text has already had its source whitespace collapsed.
        if (whiteSpace === "normal" || whiteSpace === "pre-line") cellStyles["white-space"] = "pre-wrap";
        if (whiteSpace === "nowrap") cellStyles["white-space"] = "pre";
      }
      if (runs) {
        // A decoration on the cell would also paint runs that explicitly clear it.
        delete cellStyles["text-decoration"];
        delete cellStyles["text-decoration-line"];
      } else {
        Object.assign(cellStyles, excelUnderlineStyles(styles["text-underline-style"]));
      }
      let text = orientExcelText(excelCellText(displayText, runs), rotation, layout);
      const wraps = /^(?:normal|pre-wrap|pre-line|break-spaces)$/i.test(styles["white-space"] ?? "");
      if (hasColumnWidths && textControl?.toLowerCase() === "shrinktofit" && displayText && !/[\r\n]/.test(displayText)
        && !Number(rotation) && !layout && !/^(?:vertical|tb)/i.test(styles["writing-mode"] ?? "")
        && !wraps) {
        text = `<span class="note-excel-fit"><span>${text}</span></span>`;
      }
      let horizontal = cellStyles["text-align"]?.toLowerCase() ?? "";
      const rtl = cellStyles.direction?.toLowerCase() === "rtl";
      if (horizontal === "start") horizontal = rtl ? "right" : "left";
      else if (horizontal === "end") horizontal = rtl ? "left" : "right";
      else if (rtl && (!horizontal || horizontal === "general")) horizontal = "right";
      const centerAcross = horizontal === "center-across";
      if (centerAcross) cellStyles["text-align"] = "center";
      const extendsLeft = horizontal === "center" || horizontal === "right";
      const rightLimit = horizontal === "right" ? 0
        : horizontal === "center" ? width - x - 1
        : /^(?:general|left)?$/.test(horizontal) ? cell.overflowRight ?? 0 : 0;
      const canOverflow = (extendsLeft || rightLimit) && cell.value?.type !== "number" && !/[\r\n]/.test(displayText)
        && !textControl && !Number(rotation) && !layout && !/^(?:vertical|tb)/i.test(styles["writing-mode"] ?? "") && !wraps;
      if (hasColumnWidths && (centerAcross || canOverflow) && rowSpan === 1 && colSpan === 1 && displayText.trim()) {
        const spillInset = (direction, limit) => {
          const spillWidths = [];
          for (let step = 1; step <= limit; step++) {
            const next = x + direction * step;
            if (covered[y * width + next] || blocksExcelOverflow(row.cells[next])) break;
            spillWidths.push(widths[next]);
          }
          return spillWidths.length ? `calc(0px - ${spillWidths.join(" - ")})` : "0px";
        };
        if (centerAcross) {
          const inset = spillInset(1, Math.min(cell.overflowRight ?? 0, width - x - 1));
          if (inset !== "0px") {
            text = `<span class="note-excel-overflow" data-center-across${excelStyle({ "margin-right": inset })}>${text}</span>`;
          }
        } else {
          const left = spillInset(-1, extendsLeft ? x : 0);
          const right = spillInset(1, Math.min(rightLimit, width - x - 1));
          if (extendsLeft || right !== "0px") {
            const clip = `inset(0 ${right} 0 ${left})`;
            const align = extendsLeft ? horizontal : undefined;
            const content = align ? `<span>${text}</span>` : text;
            text = `<span class="note-excel-overflow"${align ? ` data-align="${align}"` : ""}${excelStyle({ "clip-path": clip })}>${content}</span>`;
          }
        }
      }
      const diagonals = excelDiagonalBorders(diagonalDown, diagonalUp);
      const edges = excelPatternedEdges(cellStyles);
      return `<td ${location} rowspan="${rowSpan}" colspan="${colSpan}"${excelStyle({ ...dimensions, ...cellStyles })}>${text}${diagonals}${edges}${excelResizeHandle}</td>`;
    }).join("");
    const chunk = large && y > 0 && y % 20 === 0 ? "</tbody><tbody>" : "";
    return chunk + `<tr${excelStyle({ height: excelLength(row.height) })}>${cells}</tr>`;
  }).join("");
  return `<table class="note-excel-grid" aria-label="Excel 표"${layout}><colgroup>${columns}</colgroup><tbody>${rows}</tbody></table>`;
}
