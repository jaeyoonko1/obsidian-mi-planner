import { EMU_PER_PX } from '../pptx/types';
import { own } from '../pptx/lookup';

/** Pixels per unit, for the suffixes a length field accepts. */
const UNITS: Record<string, number> = {
	px: 1,
	emu: 1 / EMU_PER_PX,
	pt: 96 / 72,
	in: 96,
	cm: 96 / 2.54,
	mm: 96 / 25.4,
};

export function formatLength(px: number): string {
  return Number((px / UNITS.cm).toFixed(2)) + ' cm';
}

export function parseLength(text: string): number | null {
  const match = /^([+-]?(?:\d+(?:\.\d*)?|\.\d+))\s*([a-z]+)?$/i.exec(text.trim());
  if (!match) return null;
  const factor = own(UNITS, match[2]?.toLowerCase() ?? 'cm');
  if (factor === undefined) return null;
  const px = Number(match[1]) * factor;
  return Number.isFinite(px) ? px : null;
}
