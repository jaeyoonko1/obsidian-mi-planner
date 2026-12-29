import type { ChartGroup, ChartKind, ChartModel, ChartScale, ChartSeries } from "../pptx/chart";
import { t } from "../i18n";
import type { ChartShape } from "../pptx/types";

const SVG = "http://www.w3.org/2000/svg";

const AXIS_COLOUR = "rgba(0,0,0,0.35)";
const GRID_COLOUR = "rgba(0,0,0,0.10)";
const TEXT_COLOUR = "rgba(0,0,0,0.72)";
const FAINT_TEXT = "rgba(0,0,0,0.55)";

/**
 * Draw a chart as inline SVG.
 *
 * Everything is laid out in the shape's own pixel box rather than a fixed
 * viewBox, so a chart placed at 200px and one at 900px both get axis labels and
 * gridlines at a readable size instead of one being a scaled-up blur of the
 * other.
 */
export function renderChart(shape: ChartShape): SVGElement {
	try {
		return drawChart(shape);
	} catch (error) {
		if (!(error instanceof InvalidScale)) throw error;
		return drawChart({ ...shape, chart: { ...shape.chart, unsupported: true } });
	}
}

class InvalidScale extends Error {}

function drawChart(shape: ChartShape): SVGElement {
	// Types that cannot share axes — a pie beside columns — are drawn as the
	// first of them, which is what the chart is laid out around.
	const combination = isCombination(shape.chart);
	const chart = combination ? shape.chart : firstGroupOnly(shape.chart);
	const width = Math.max(shape.frame.w, 40);
	const height = Math.max(shape.frame.h, 40);

	const svg = document.createElementNS(SVG, "svg");
	svg.setAttribute("width", "100%");
	svg.setAttribute("height", "100%");
	svg.setAttribute("viewBox", `0 0 ${width} ${height}`);
	svg.setCssStyles({ overflow: "visible" });

	if (chart.fontFamily) svg.setAttribute("font-family", chart.fontFamily);
	const font = Math.max(chart.valueFont ?? 0, chart.categoryFont ?? 0, chart.legendFont ?? 0) ||
		clamp(Math.min(width, height) / 24, 8, 16);
	if (chart.unsupported || chart.empty && !chart.tooLarge) {
		text(svg, width / 2, height / 2, "이 차트는 PowerPoint에서 확인하세요.", {
			size: Math.min(font, width / 22), anchor: "middle", fill: TEXT_COLOUR,
		});
		return svg;
	}
	const layout = layoutRegions(chart, width, height, font);

	if (chart.title) {
		text(svg, width / 2, layout.titleBaseline, chart.title, {
			size: font * 1.25,
			weight: "600",
			anchor: "middle",
			fill: TEXT_COLOUR,
		});
	}

	if (chart.empty || chart.series.length === 0) {
		text(svg, width / 2, height / 2, chart.tooLarge ? t("chart.tooLarge") : chart.title || "Chart", {
			size: font,
			anchor: "middle",
			fill: FAINT_TEXT,
		});
		return svg;
	}

	if (combination) {
		drawCombination(svg, chart, layout, font);
		drawLegend(svg, chart, layout, font);
		return svg;
	}

	switch (chart.kind) {
		case "pie":
		case "doughnut":
			drawPie(svg, chart, layout, font);
			break;
		case "bar":
			drawBars(svg, chart, layout, font, true);
			break;
		case "line":
		case "radar":
			drawLines(svg, chart, layout, font, false);
			break;
		case "area":
			drawLines(svg, chart, layout, font, true);
			break;
		case "scatter":
			drawScatter(svg, chart, layout, font);
			break;
		default:
			drawBars(svg, chart, layout, font, false);
			break;
	}

	drawLegend(svg, chart, layout, font);
	return svg;
}

// ----------------------------------------------------------- combination

/** Chart types that can share one upright category axis. */
const COMBINABLE = new Set<ChartKind>(["column", "line", "area"]);

/** Areas go behind columns, and lines in front of both, whatever order the file lists them in. */
const DRAW_ORDER: Record<string, number> = { area: 0, column: 1, line: 2 };

function isCombination(chart: ChartModel): boolean {
	return chart.groups.length > 1 && chart.groups.every((group) => COMBINABLE.has(group.kind));
}

/** The chart narrowed to its first group, with series renumbered to match. */
function firstGroupOnly(chart: ChartModel): ChartModel {
	const first = chart.groups[0];
	if (!first || chart.groups.length <= 1) return chart;
	return {
		...chart,
		series: first.series.map((index) => chart.series[index]),
		groups: [{ ...first, series: first.series.map((_, i) => i) }],
	};
}

/** A one-group chart as a group, so it can go through the same drawing as a combination. */
function wholeChart(chart: ChartModel): ChartGroup {
	return {
		kind: chart.kind,
		stacked: chart.stacked,
		percentStacked: chart.percentStacked,
		secondary: false,
		series: chart.series.map((_, i) => i),
	};
}

interface AxisTicks {
	ticks: number[];
	percent: boolean;
	format?: string;
	fontSize?: number;
}

/**
 * Ticks for each value axis of a combination chart. Each axis spans every
 * group plotted against it, each group taken with its own stacking. With no
 * group on the secondary axis there is only the one.
 */
function combinationTicks(chart: ChartModel): { primary: AxisTicks; secondary: AxisTicks | null } {
	const side = (secondary: boolean): AxisTicks | null => {
		const groups = chart.groups.filter((group) => group.secondary === secondary);
		if (groups.length === 0) return null;
		let min = Infinity;
		let max = -Infinity;
		for (const group of groups) {
			const range = groupRange(chart, group);
			min = Math.min(min, range.min);
			max = Math.max(max, range.max);
		}
		return {
			ticks: ticksFor({ min, max }, secondary ? chart.secondaryScale : chart.valueScale),
			format: secondary ? chart.secondaryFormat : chart.valueFormat,
			fontSize: secondary ? chart.secondaryFont : chart.valueFont,
			percent: groups.every((group) => group.percentStacked),
		};
	};
	const primary = side(false);
	return primary ? { primary, secondary: side(true) } : { primary: side(true)!, secondary: null };
}

function drawCombination(svg: SVGElement, chart: ChartModel, layout: Layout, font: number): void {
	const { plot } = layout;
	const ticks = combinationTicks(chart);
	const primary = drawValueAxis(svg, plot, font, ticks.primary, "left");
	const secondary = ticks.secondary ? drawValueAxis(svg, plot, font, ticks.secondary, "right") : primary;

	// Columns sit in a band per category, so the line's points go in the middle
	// of each band to stand over them, rather than on the band edges.
	const count = Math.max(chart.categories.length, 1);
	const band = plot.w / count;
	const centre = (i: number): number => plot.x + band * (i + 0.5);

	const groups = [...chart.groups].sort((a, b) => (DRAW_ORDER[a.kind] ?? 1) - (DRAW_ORDER[b.kind] ?? 1));
	for (const group of groups) {
		const axes = group.secondary ? secondary : primary;
		if (group.kind === "column") drawBarSeries(svg, chart, group, axes, plot, band, false);
		else drawLineSeries(svg, chart, group, axes, font, centre, group.kind === "area");
	}

	drawCategoryLabels(svg, chart, layout, font, false, band, (i) => band * (i + 0.5));
}

/**
 * A value axis: gridlines and labels on the left, labels alone on the right —
 * a second set of gridlines would only cross the first.
 */
function drawValueAxis(
	svg: SVGElement,
	plot: Layout["plot"],
	font: number,
	axis: AxisTicks,
	side: "left" | "right",
): Axes {
	const { ticks } = axis;
	const lo = ticks[0];
	const hi = ticks[ticks.length - 1];
	const span = hi - lo || 1;
	const toValue = (v: number): number => plot.y + plot.h - ((v - lo) / span) * plot.h;

	for (const tick of ticks) {
		const at = toValue(tick);
		const label = formattedTick(tick, axis.format, axis.percent);
		if (side === "left") {
			line(svg, plot.x, at, plot.x + plot.w, at, tick === 0 ? AXIS_COLOUR : GRID_COLOUR);
			text(svg, plot.x - font * 0.4, at + font * 0.3, label, {
				size: axis.fontSize ?? font,
				anchor: "end",
				fill: FAINT_TEXT,
			});
		} else {
			text(svg, plot.x + plot.w + font * 0.4, at + font * 0.3, label, {
				size: axis.fontSize ?? font,
				anchor: "start",
				fill: FAINT_TEXT,
			});
		}
	}
	return { ticks, toValue, zero: toValue(Math.min(Math.max(0, lo), hi)) };
}

// ---------------------------------------------------------------- layout

interface Layout {
	plot: { x: number; y: number; w: number; h: number };
	legend: { x: number; y: number; w: number; h: number } | null;
	titleBaseline: number;
}

function layoutRegions(chart: ChartModel, width: number, height: number, font: number): Layout {
	const pad = font * 0.7;
	let top = pad;
	let bottom = height - pad;
	let left = pad;
	let right = width - pad;

	const titleBaseline = top + font * 1.25;
	if (chart.title) top += font * 2.1;

	let legend: Layout["legend"] = null;
	if (chart.legend !== "none" && chart.series.length > 0) {
		const band = font * 2;
		switch (chart.legend) {
			case "r": {
				const w = Math.min(width * 0.3, longestLabel(chart) * font * 0.62 + font * 2);
				legend = { x: right - w, y: top, w, h: bottom - top };
				right -= w;
				break;
			}
			case "l": {
				const w = Math.min(width * 0.3, longestLabel(chart) * font * 0.62 + font * 2);
				legend = { x: left, y: top, w, h: bottom - top };
				left += w;
				break;
			}
			case "t":
				legend = { x: left, y: top, w: right - left, h: band };
				top += band;
				break;
			default:
				legend = { x: left, y: bottom - band, w: right - left, h: band };
				bottom -= band;
				break;
		}
	}

	// Category charts need gutters for their axis labels; pies do not.
	if (chart.kind !== "pie" && chart.kind !== "doughnut") {
		const combination = isCombination(chart) ? combinationTicks(chart) : null;
		const ticks = combination ? combination.primary.ticks : valueTicks(chart);
		const widest = Math.max(...ticks.map((v) => formatValue(chart, v).length), 1);
		const secondary = combination?.secondary;
		if (secondary) {
			const widestRight = Math.max(...secondary.ticks.map(v =>
				formattedTick(v, secondary.format, secondary.percent).length), 1);
			right -= widestRight * font * 0.6 + font * 0.5;
		}
		if (chart.kind === "bar") {
			left += Math.max(...chart.categories.map((c) => c.length), 3) * font * 0.55 + font * 0.5;
			bottom -= font * 1.7;
		} else {
			left += widest * font * 0.6 + font * 0.5;
			bottom -= font * 1.7;
		}
	}

	return {
		plot: { x: left, y: top, w: Math.max(right - left, 10), h: Math.max(bottom - top, 10) },
		legend,
		titleBaseline,
	};
}

function longestLabel(chart: ChartModel): number {
	const source =
		chart.kind === "pie" || chart.kind === "doughnut" ? chart.categories : chart.series.map((s) => s.name);
	return Math.max(...source.map((s) => s.length), 4);
}

// ----------------------------------------------------------------- scale

/** Value range across the chart, taking stacking into account. */
function valueRange(chart: ChartModel): { min: number; max: number } {
	return groupRange(chart, wholeChart(chart));
}

/** Value range of one group's series, with that group's own stacking. */
function groupRange(chart: ChartModel, group: ChartGroup): { min: number; max: number } {
	if (group.percentStacked) return { min: 0, max: 1 };
	const members = group.series.map((index) => chart.series[index]);
	let min = group.stacked ? 0 : Infinity;
	let max = group.stacked ? 0 : -Infinity;
	if (group.stacked) {
		const length = Math.max(...members.map((s) => s.values.length), 0);
		for (let i = 0; i < length; i++) {
			let positive = 0;
			let negative = 0;
			for (const series of members) {
				const value = series.values[i] ?? 0;
				if (value >= 0) positive += value;
				else negative += value;
			}
			max = Math.max(max, positive);
			min = Math.min(min, negative);
		}
	} else {
		for (const series of members) {
			for (const value of series.values) {
				if (value === null) continue;
				max = Math.max(max, value);
				min = Math.min(min, value);
			}
		}
	}
	if (!Number.isFinite(min) || (min === 0 && max === 0)) return { min: 0, max: 1 };
	return { min, max };
}

/** Round tick values, chosen so the axis reads in human numbers. */
function valueTicks(chart: ChartModel): number[] {
	return ticksFor(valueRange(chart), chart.valueScale, chart.percentStacked);
}

function ticksFor({ min, max }: { min: number; max: number }, scale: ChartScale = {}, percent = false): number[] {
	if (min === 0 && max === 0) max = 1;
	// Keep zero unless the values occupy a narrow band. Leave headroom above peaks.
	if (min >= 0 && min <= max * 5 / 6) min = 0;
	if (max <= 0 && max >= min * 5 / 6) max = 0;
	min = scale.min ?? min;
	max = scale.max ?? max;
	const span = max - min || Math.abs(max) * 0.2 || 1;
	const rough = span / 6;
	const magnitude = 10 ** Math.floor(Math.log10(rough));
	const unit = rough / magnitude;
	const step = scale.majorUnit ?? (unit <= 1 ? 1 : unit <= 2 ? 2 : unit <= 5 ? 5 : 10) * magnitude;
	const pad = percent ? 0 : span * 0.05;
	const start = scale.min ?? Math.floor((min - (min ? pad : 0)) / step) * step;
	const end = scale.max ?? Math.ceil((max + (max ? pad : 0)) / step) * step;
	const count = (end - start) / step;
	// Never loop by repeatedly adding a possibly sub-ULP increment from XML.
	if (!Number.isFinite(count) || count > 1000 || count <= 0) throw new InvalidScale();
	const ticks = Array.from({ length: Math.floor(count + 1e-10) + 1 }, (_, i) =>
		i === 0 ? start : Number((start + i * step).toPrecision(14)));
	if (count - Math.floor(count + 1e-10) > 1e-10) ticks.push(end);
	else ticks[ticks.length - 1] = end;
	if (ticks.length < 2 || ticks.some((v,i) => i > 0 && v <= ticks[i - 1])) throw new InvalidScale();
	return ticks;
}

function formatTick(value: number): string {
	return String(Number(value.toPrecision(14)));
}

function dataLabel(svg: SVGElement, series: ChartSeries, value: number, x: number, y: number, font: number): void {
	if (series.labelFormat === undefined) return;
	text(svg, x, y - font * 0.45, formattedTick(value, series.labelFormat, false),
		{ size: font * 0.9, anchor: "middle", fill: TEXT_COLOUR });
}

// ------------------------------------------------------------ cartesian

interface Axes {
	ticks: number[];
	toValue: (v: number) => number;
	zero: number;
}

function drawCartesianFrame(
	svg: SVGElement,
	chart: ChartModel,
	layout: Layout,
	font: number,
	horizontal: boolean,
): Axes {
	const { plot } = layout;
	const ticks = valueTicks(chart);
	const lo = ticks[0];
	const hi = ticks[ticks.length - 1];
	const span = hi - lo || 1;

	const toValue = (v: number): number =>
		horizontal ? plot.x + ((v - lo) / span) * plot.w : plot.y + plot.h - ((v - lo) / span) * plot.h;

	for (const tick of ticks) {
		const at = toValue(tick);
		if (horizontal) {
			line(svg, at, plot.y, at, plot.y + plot.h, tick === 0 ? AXIS_COLOUR : GRID_COLOUR);
			text(svg, at, plot.y + plot.h + font * 1.25, formatValue(chart, tick), {
				size: chart.valueFont ?? font,
				anchor: "middle",
				fill: FAINT_TEXT,
			});
		} else {
			line(svg, plot.x, at, plot.x + plot.w, at, tick === 0 ? AXIS_COLOUR : GRID_COLOUR);
			text(svg, plot.x - font * 0.4, at + font * 0.3, formatValue(chart, tick), {
				size: chart.valueFont ?? font,
				anchor: "end",
				fill: FAINT_TEXT,
			});
		}
	}

	return { ticks, toValue, zero: toValue(Math.min(Math.max(0, lo), hi)) };
}

function formatValue(chart: ChartModel, value: number): string {
	return formattedTick(value, chart.valueFormat, chart.percentStacked);
}

// Numeric and percentage masks from c:numFmt or the linked series cache.
function formattedTick(value: number, format: string | undefined, percent: boolean): string {
	const sections = format?.split(";", 3);
	const mask = sections?.[value < 0 ? 1 : value === 0 ? 2 : 0] ?? sections?.[0];
	const literal = mask && /^([^"]+)"([^"]*)"$/.exec(mask);
	if (literal) return formattedTick(value, literal[1], percent) + literal[2];
	const scientific = mask && /^0(?:\.(0{1,15}))?E([+-])(0{1,4})$/i.exec(mask);
	if (scientific) {
		const [mantissa, exponent] = value.toExponential(scientific[1]?.length ?? 0).split("e");
		const sign = Number(exponent) < 0 ? "-" : scientific[2] === "+" ? "+" : "";
		return mantissa + "E" + sign + String(Math.abs(Number(exponent))).padStart(scientific[3].length, "0");
	}
	const match = mask && /^(\()?([+-]?)(#,##)?0(?:\.(0{0,15})(#{0,15}))?(%?)(\)?)$/.exec(mask);
	if (!match) return percent ? `${Math.round(value * 100)}%` : formatTick(value);
	const [, open, sign, grouping, fixed = "", optional = "", suffix, close] = match;
	const number = Math.abs(value) * (suffix ? 100 : 1);
	const [integer, fraction = ""] = number.toFixed(fixed.length + optional.length).split(".");
	const whole = grouping ? integer.replace(/\B(?=(\d{3})+(?!\d))/g, ",") : integer;
	const decimals = fraction.replace(/0+$/, "").padEnd(fixed.length, "0");
	const prefix = value < 0 && !sections?.[1] ? "-" : sign;
	return (open ?? "") + prefix + whole + (decimals ? "." + decimals : "") + suffix + close;
}

function seriesColour(chart: ChartModel, series: ChartSeries, index: number): string {
	if (series.color) return series.color;
	const palette = chart.palette.length > 0 ? chart.palette : ["#4472c4", "#ed7d31", "#a5a5a5"];
	return palette[index % palette.length];
}

// -------------------------------------------------------------- columns

function drawBars(
	svg: SVGElement,
	chart: ChartModel,
	layout: Layout,
	font: number,
	horizontal: boolean,
): void {
	const { plot } = layout;
	const axes = drawCartesianFrame(svg, chart, layout, font, horizontal);
	const count = Math.max(chart.categories.length, 1);
	const band = (horizontal ? plot.h : plot.w) / count;
	drawBarSeries(svg, chart, wholeChart(chart), axes, plot, band, horizontal);
	drawCategoryLabels(svg, chart, layout, font, horizontal, band, (i) => band * (i + 0.5));
}

/** One group's bars, clustered or stacked within each category's band. */
function drawBarSeries(
	svg: SVGElement,
	chart: ChartModel,
	group: ChartGroup,
	axes: Axes,
	plot: Layout["plot"],
	band: number,
	horizontal: boolean,
): void {
	const members = group.series.map((index) => chart.series[index]);
	const count = Math.max(chart.categories.length, 1);
	const groupWidth = band * 0.72;
	const barWidth = group.stacked ? groupWidth : groupWidth / Math.max(members.length, 1);

	for (let c = 0; c < count; c++) {
		const bandStart = (horizontal ? plot.y : plot.x) + c * band + (band - groupWidth) / 2;
		let positiveTop = 0;
		let negativeTop = 0;

		members.forEach((series, s) => {
			let value = series.values[c];
			if (value === null || value === undefined) return;
			if (group.percentStacked) {
				const total = members.reduce((sum, other) => sum + Math.abs(other.values[c] ?? 0), 0);
				value = total === 0 ? 0 : value / total;
			}

			let from: number;
			let to: number;
			if (group.stacked) {
				const base = value >= 0 ? positiveTop : negativeTop;
				from = axes.toValue(base);
				to = axes.toValue(base + value);
				if (value >= 0) positiveTop += value;
				else negativeTop += value;
			} else {
				from = axes.zero;
				to = axes.toValue(value);
			}

			const limit = (v: number) => horizontal ? clamp(v, plot.x, plot.x + plot.w) : clamp(v, plot.y, plot.y + plot.h);
			from = limit(from);
			to = limit(to);
			const offset = group.stacked ? 0 : s * barWidth;
			const rect = document.createElementNS(SVG, "rect");
			if (horizontal) {
				rect.setAttribute("x", String(Math.min(from, to)));
				rect.setAttribute("y", String(bandStart + offset));
				rect.setAttribute("width", String(Math.max(Math.abs(to - from), 0.5)));
				rect.setAttribute("height", String(Math.max(barWidth * 0.86, 1)));
			} else {
				rect.setAttribute("x", String(bandStart + offset));
				rect.setAttribute("y", String(Math.min(from, to)));
				rect.setAttribute("width", String(Math.max(barWidth * 0.86, 1)));
				rect.setAttribute("height", String(Math.max(Math.abs(to - from), 0.5)));
			}
			rect.setAttribute("fill", seriesColour(chart, series, group.series[s]));
			svg.appendChild(rect);
			const centre = bandStart + offset + barWidth * 0.43;
			dataLabel(svg, series, series.values[c]!, horizontal ? to : centre, horizontal ? centre : to, chart.valueFont ?? 12);
		});
	}
}

/**
 * Category labels along the flat axis.
 *
 * Bars sit inside a band and label its centre; line and area points sit *on* the
 * division, so the caller supplies where its category i actually is rather than
 * this assuming one convention and being half a band out for the other.
 */
function drawCategoryLabels(
	svg: SVGElement,
	chart: ChartModel,
	layout: Layout,
	font: number,
	horizontal: boolean,
	spacing: number,
	offsetOf: (index: number) => number,
): void {
	const { plot } = layout;
	// With more labels than room, show every nth so they stay readable.
	const minSpacing = horizontal ? font * 1.4 : font * 3;
	const stride = Math.max(1, Math.ceil(minSpacing / Math.max(spacing, 1)));

	chart.categories.forEach((label, i) => {
		if (i % stride !== 0) return;
		if (horizontal) {
			text(svg, plot.x - font * 0.4, plot.y + offsetOf(i) + font * 0.3, label, {
				size: chart.categoryFont ?? font,
				anchor: "end",
				fill: FAINT_TEXT,
				maxChars: 14,
			});
		} else {
			text(svg, plot.x + offsetOf(i), plot.y + plot.h + font * 1.25, label, {
				size: chart.categoryFont ?? font,
				anchor: "middle",
				fill: FAINT_TEXT,
				maxChars: Math.max(4, Math.floor(spacing / (font * 0.55))),
			});
		}
	});
}

// ----------------------------------------------------------- lines/area

function drawLines(
	svg: SVGElement,
	chart: ChartModel,
	layout: Layout,
	font: number,
	filled: boolean,
): void {
	const { plot } = layout;
	const axes = drawCartesianFrame(svg, chart, layout, font, false);
	const count = Math.max(chart.categories.length, 1);
	const step = count > 1 ? plot.w / (count - 1) : 0;
	const x = (i: number) => (count > 1 ? plot.x + i * step : plot.x + plot.w / 2);

	drawLineSeries(svg, chart, wholeChart(chart), axes, font, x, filled);

	drawCategoryLabels(svg, chart, layout, font, false, count > 1 ? step : plot.w, (i) =>
		count > 1 ? i * step : plot.w / 2,
	);
}

/** One group's lines, or areas when `filled`, with category i drawn at x(i). */
function drawLineSeries(
	svg: SVGElement,
	chart: ChartModel,
	group: ChartGroup,
	axes: Axes,
	font: number,
	x: (index: number) => number,
	filled: boolean,
): void {
	const count = Math.max(chart.categories.length, 1);
	group.series.forEach((seriesIndex) => {
		const series = chart.series[seriesIndex];
		const colour = seriesColour(chart, series, seriesIndex);
		// A null is a gap in the data, so the line is drawn in runs.
		let run: { x: number; y: number }[] = [];
		const flush = (): void => {
			if (run.length === 0) return;
			if (filled && run.length > 1) {
				const area = document.createElementNS(SVG, "polygon");
				const points = [
					`${run[0].x},${axes.zero}`,
					...run.map((p) => `${p.x},${p.y}`),
					`${run[run.length - 1].x},${axes.zero}`,
				];
				area.setAttribute("points", points.join(" "));
				area.setAttribute("fill", colour);
				area.setAttribute("fill-opacity", "0.35");
				svg.appendChild(area);
			}
			const path = document.createElementNS(SVG, "polyline");
			path.setAttribute("points", run.map((p) => `${p.x},${p.y}`).join(" "));
			path.setAttribute("fill", "none");
			path.setAttribute("stroke", colour);
			path.setAttribute("stroke-width", String(Math.max(font * 0.16, 1.4)));
			path.setAttribute("stroke-linejoin", "round");
			path.setAttribute("stroke-linecap", "round");
			svg.appendChild(path);
			for (const point of run) {
				circle(svg, point.x, point.y, Math.max(font * 0.16, 1.6), colour);
			}
			run = [];
		};

		for (let i = 0; i < count; i++) {
			const value = series.values[i];
			if (value === null || value === undefined) {
				flush();
				continue;
			}
			if (value < axes.ticks[0] || value > axes.ticks[axes.ticks.length - 1]) { flush(); continue; }
			run.push({ x: x(i), y: axes.toValue(value) });
			dataLabel(svg, series, value, x(i), axes.toValue(value), font);
		}
		flush();
	});
}

// -------------------------------------------------------------- scatter

function drawScatter(svg: SVGElement, chart: ChartModel, layout: Layout, font: number): void {
	const { plot } = layout;
	const axes = drawCartesianFrame(svg, chart, layout, font, false);
	let min = Infinity, max = -Infinity, largest = 0;
	for (const series of chart.series) {
		series.values.forEach((value, i) => {
			const x = series.xValues?.[i];
			if (value == null || x == null) return;
			min = Math.min(min, x);
			max = Math.max(max, x);
			largest = Math.max(largest, series.bubbleSizes?.[i] ?? 0);
		});
	}
	const ticks = ticksFor({ min, max }, chart.xScale);
	const lo = ticks[0], hi = ticks[ticks.length - 1];
	const px = (x: number) => plot.x + (x - lo) / (hi - lo) * plot.w;
	for (const tick of ticks) {
		text(svg, px(tick), plot.y + plot.h + font * 1.25, formattedTick(tick, chart.xFormat, false),
			{ size: chart.categoryFont ?? font, anchor: "middle", fill: FAINT_TEXT });
	}
	chart.series.forEach((series, s) => {
		const colour = seriesColour(chart, series, s);
		series.values.forEach((value, i) => {
			const x = series.xValues?.[i];
			if (value == null || x == null || x < lo || x > hi ||
				value < axes.ticks[0] || value > axes.ticks[axes.ticks.length - 1]) return;
			const size = series.bubbleSizes?.[i];
			const radius = size == null ? Math.max(font * 0.22, 2)
				: Math.sqrt(size / (largest || 1)) * Math.min(plot.w, plot.h) / 10;
			circle(svg, px(x), axes.toValue(value), radius, series.pointColors[i] ?? colour);
			dataLabel(svg, series, value, px(x), axes.toValue(value) - radius, font);
		});
	});
}

// ------------------------------------------------------------ pie/donut

function drawPie(svg: SVGElement, chart: ChartModel, layout: Layout, font: number): void {
	const { plot } = layout;
	const series = chart.series[0];
	if (!series) return;

	const values = series.values.map((v) => (v === null ? 0 : Math.abs(v)));
	const total = values.reduce((sum, v) => sum + v, 0);
	if (total === 0) return;

	const cx = plot.x + plot.w / 2;
	const cy = plot.y + plot.h / 2;
	const radius = Math.min(plot.w, plot.h) / 2;
	const inner = chart.kind === "doughnut" ? radius * clamp(chart.holeSize, 0.1, 0.85) : 0;

	let angle = -Math.PI / 2;
	values.forEach((value, i) => {
		if (value === 0) return;
		const sweep = (value / total) * Math.PI * 2;
		const colour =
			series.pointColors[i] ??
			(chart.palette.length > 0
				? chart.palette[i % chart.palette.length]
				: seriesColour(chart, series, i));
		svg.appendChild(arc(cx, cy, radius, inner, angle, angle + sweep, colour));
		const mid = angle + sweep / 2;
		const r = (radius + inner) / 2;
		dataLabel(svg, series, series.values[i]!, cx + r * Math.cos(mid), cy + r * Math.sin(mid), font);
		angle += sweep;
	});

	if (inner > 0 && chart.title === "") {
		text(svg, cx, cy + font * 0.35, "", { size: font, anchor: "middle", fill: FAINT_TEXT });
	}
}

/** A pie or doughnut wedge as a path, so one routine covers both. */
function arc(
	cx: number,
	cy: number,
	outer: number,
	inner: number,
	from: number,
	to: number,
	colour: string,
): SVGElement {
	const path = document.createElementNS(SVG, "path");
	const large = to - from > Math.PI ? 1 : 0;
	const p = (r: number, a: number) => `${cx + r * Math.cos(a)},${cy + r * Math.sin(a)}`;

	// A full circle cannot be drawn as one arc; nudge the end so it closes.
	const end = to - from >= Math.PI * 2 ? to - 0.0001 : to;
	const d =
		inner > 0
			? `M ${p(outer, from)} A ${outer} ${outer} 0 ${large} 1 ${p(outer, end)} ` +
				`L ${p(inner, end)} A ${inner} ${inner} 0 ${large} 0 ${p(inner, from)} Z`
			: `M ${cx},${cy} L ${p(outer, from)} A ${outer} ${outer} 0 ${large} 1 ${p(outer, end)} Z`;

	path.setAttribute("d", d);
	path.setAttribute("fill", colour);
	path.setAttribute("stroke", "rgba(255,255,255,0.85)");
	path.setAttribute("stroke-width", "1");
	return path;
}

// --------------------------------------------------------------- legend

function drawLegend(svg: SVGElement, chart: ChartModel, layout: Layout, font: number): void {
	const box = layout.legend;
	if (!box) return;
	const entries =
		chart.kind === "pie" || chart.kind === "doughnut"
			? chart.categories.map((name, i) => ({
					name,
					colour:
						chart.series[0]?.pointColors[i] ??
						(chart.palette.length > 0 ? chart.palette[i % chart.palette.length] : "#4472c4"),
				}))
			: chart.series.map((series, i) => ({ name: series.name, colour: seriesColour(chart, series, i) }));
	if (entries.length === 0) return;

	const swatch = font * 0.8;
	const vertical = chart.legend === "l" || chart.legend === "r";

	if (vertical) {
		entries.forEach((entry, i) => {
			const y = box.y + font * 1.4 * i;
			if (y > box.y + box.h) return;
			square(svg, box.x, y, swatch, entry.colour);
			text(svg, box.x + swatch * 1.5, y + swatch * 0.85, entry.name, {
				size: chart.legendFont ?? font,
				fill: FAINT_TEXT,
				maxChars: Math.max(4, Math.floor(box.w / (font * 0.55))),
			});
		});
		return;
	}

	// Horizontal legends centre themselves on an estimate of their own width.
	const widths = entries.map((e) => swatch * 1.6 + e.name.length * font * 0.52 + font);
	const total = widths.reduce((sum, w) => sum + w, 0);
	let x = box.x + Math.max(0, (box.w - total) / 2);
	const y = box.y + box.h / 2 - swatch / 2;

	entries.forEach((entry, i) => {
		if (x + widths[i] > box.x + box.w + font) return;
		square(svg, x, y, swatch, entry.colour);
		text(svg, x + swatch * 1.5, y + swatch * 0.85, entry.name, {
			size: chart.legendFont ?? font,
			fill: FAINT_TEXT,
		});
		x += widths[i];
	});
}

// -------------------------------------------------------------- drawing

function line(svg: SVGElement, x1: number, y1: number, x2: number, y2: number, stroke: string): void {
	const el = document.createElementNS(SVG, "line");
	el.setAttribute("x1", String(x1));
	el.setAttribute("y1", String(y1));
	el.setAttribute("x2", String(x2));
	el.setAttribute("y2", String(y2));
	el.setAttribute("stroke", stroke);
	el.setAttribute("stroke-width", "1");
	svg.appendChild(el);
}

function circle(svg: SVGElement, cx: number, cy: number, r: number, fill: string): void {
	const el = document.createElementNS(SVG, "circle");
	el.setAttribute("cx", String(cx));
	el.setAttribute("cy", String(cy));
	el.setAttribute("r", String(r));
	el.setAttribute("fill", fill);
	svg.appendChild(el);
}

function square(svg: SVGElement, x: number, y: number, size: number, fill: string): void {
	const el = document.createElementNS(SVG, "rect");
	el.setAttribute("x", String(x));
	el.setAttribute("y", String(y));
	el.setAttribute("width", String(size));
	el.setAttribute("height", String(size));
	el.setAttribute("rx", String(size * 0.2));
	el.setAttribute("fill", fill);
	svg.appendChild(el);
}

interface TextOptions {
	size: number;
	anchor?: "start" | "middle" | "end";
	fill?: string;
	weight?: string;
	/** Ellipsise past this many characters, so labels never overrun the plot. */
	maxChars?: number;
}

function text(svg: SVGElement, x: number, y: number, value: string, options: TextOptions): void {
	if (!value) return;
	const el = document.createElementNS(SVG, "text");
	el.setAttribute("x", String(x));
	el.setAttribute("y", String(y));
	el.setAttribute("font-size", String(options.size));
	el.setAttribute("fill", options.fill ?? TEXT_COLOUR);
	if (options.anchor) el.setAttribute("text-anchor", options.anchor);
	if (options.weight) el.setAttribute("font-weight", options.weight);
	el.textContent =
		options.maxChars && value.length > options.maxChars
			? `${value.slice(0, Math.max(1, options.maxChars - 1))}…`
			: value;
	svg.appendChild(el);
}

function clamp(value: number, min: number, max: number): number {
	return Math.max(min, Math.min(max, value));
}
