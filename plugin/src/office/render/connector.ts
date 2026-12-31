import type { LineEnd, LineShape, Stroke } from "../pptx/types";
import { own } from "../pptx/lookup";

const dashes: Record<string, number[]> = {
	dot: [1, 3], sysDot: [1, 1], dash: [4, 3], sysDash: [3, 1], lgDash: [8, 3],
	dashDot: [4, 3, 1, 3], sysDashDot: [3, 1, 1, 1], lgDashDot: [8, 3, 1, 3],
	lgDashDotDot: [8, 3, 1, 3, 1, 3], sysDashDotDot: [3, 1, 1, 1, 1, 1],
};

export function svgStroke(path: SVGElement, stroke: Stroke): void {
	path.setAttribute("stroke", stroke.color);
	path.setAttribute("stroke-width", String(stroke.width));
	const pattern = own(dashes, stroke.dash);
	if (pattern) path.setAttribute("stroke-dasharray", pattern.map(n => n * stroke.width).join(" "));
}

type Point = [number, number];
function mid(a: Point, b: Point): Point {
	return [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
}

function connectorPath({ frame: { w, h }, geom, adjustments = [] }: LineShape): string {
	const preset = /^(bent|curved)Connector([2-5])$/.exec(geom ?? "");
	if (!preset) return `M0 0 L${w} ${h}`;
	const [a = 0.5, b = 0.5, c = 0.5] = adjustments;
	const x = w * a, y = h * b, z = w * c;
	const bends: Point[] = preset[2] === "2" ? [[w, 0]]
		: preset[2] === "3" ? [[x, 0], [x, h]]
		: preset[2] === "4" ? [[x, 0], [x, y], [w, y]]
		: [[x, 0], [x, y], [z, y], [z, h]];
	const end: Point = [w, h];
	let path = "M0 0";
	if (preset[1] === "bent") {
		[...bends, end].forEach(([x, y], i) => path += i % 2 ? " V" + y : " H" + x);
		return path;
	}
	// Adjacent cubic segments meet halfway between the adjusted bends.
	let start: Point = [0, 0];
	bends.forEach((bend, i) => {
		const next = bends[i + 1] ? mid(bend, bends[i + 1]) : end;
		path += " C" + [...mid(start, bend), ...mid(bend, next), ...next].join(" ");
		start = next;
	});
	return path;
}

let markerId = 0;
function marker(end: LineEnd, color: string): SVGMarkerElement {
	const el = createSvg("marker");
	el.id = "pptx-end-" + ++markerId;
	el.setAttribute("orient", "auto-start-reverse");
	el.setAttribute("markerWidth", String(end.length));
	el.setAttribute("markerHeight", String(end.width));
	el.setAttribute("viewBox", "0 0 10 10");
	el.setAttribute("preserveAspectRatio", "none");
	el.setAttribute("refX", "10");
	el.setAttribute("refY", "5");
	el.setAttribute("fill", color);
	if (end.type === "oval") {
		const oval = createSvg("ellipse");
		for (const key of ["cx", "cy", "rx", "ry"]) oval.setAttribute(key, "5");
		el.appendChild(oval);
	} else {
		const path = createSvg("path");
		const paths = {
			triangle: "M0 0 L10 5 L0 10 Z",
			stealth: "M0 0 L10 5 L0 10 L3 5 Z",
			diamond: "M0 5 L5 0 L10 5 L5 10 Z",
			arrow: "M0 0 L10 5 L0 10 L0 8 L6 5 L0 2 Z",
		};
		path.setAttribute("d", paths[end.type]);
		el.appendChild(path);
	}
	return el;
}

export function connectorSvg(shape: LineShape, stroke: Stroke): SVGSVGElement {
	const svg = createSvg("svg");
	// Zero-height horizontal and zero-width vertical lines still need a viewport.
	svg.setAttribute("width", String(Math.max(1, shape.frame.w)));
	svg.setAttribute("height", String(Math.max(1, shape.frame.h)));
	svg.setCssStyles({ overflow: "visible", display: "block" });
	const path = createSvg("path");
	path.setAttribute("d", connectorPath(shape));
	path.setAttribute("fill", "none");
	svgStroke(path, stroke);
	if (stroke.head || stroke.tail) {
		const defs = createSvg("defs");
		for (const [side, end] of [["start", stroke.head], ["end", stroke.tail]] as const) {
			if (!end) continue;
			const tip = marker(end, stroke.color);
			defs.appendChild(tip);
			path.setAttribute("marker-" + side, `url(#${tip.id})`);
		}
		svg.appendChild(defs);
	}
	svg.appendChild(path);
	return svg;
}

// Use the actual SVG curve, including adjustment handles, flips and rotation.
// The extra four pixels on each side stay in screen space at every zoom.
export function pickShape(slide:HTMLElement, x:number, y:number, cycleFrom?:string):HTMLElement|undefined {
	const hits = new Set<HTMLElement>();
	for (const element of slide.ownerDocument.elementsFromPoint(x,y)) {
		const shape = element.closest<HTMLElement>('[data-selectable="1"]');
		if (!shape || !slide.contains(shape) || shape.classList.contains("pptx-line")) continue;
		if (!cycleFrom) return shape;
		hits.add(shape);
	}
	const lines = slide.querySelectorAll<HTMLElement>('.pptx-line[data-selectable="1"]');
	const pen = lines.length && slide.ownerDocument.createElement("canvas").getContext("2d");
	for (const line of Array.from(lines).reverse()) {
		const path = line.querySelector<SVGPathElement>(":scope > svg > path");
		const matrix = path?.getScreenCTM();
		if (!path || !matrix || !line.getClientRects().length) continue;
		const scale = Math.hypot(matrix.a,matrix.b);
		if (!scale) continue;
		const point = new DOMPoint(x,y).matrixTransform(matrix.inverse());
		if (!pen) continue;
		pen.lineWidth = Number(path.getAttribute("stroke-width")) + 8 / scale;
		pen.lineCap = pen.lineJoin = "round";
		if (pen.isPointInStroke(new Path2D(path.getAttribute("d")!),point.x,point.y)) hits.add(line);
	}
	const choices = [...hits];
	const current = choices.findIndex(el=>el.dataset.shapeId === cycleFrom);
	return choices[current+1] ?? choices[0];
}
