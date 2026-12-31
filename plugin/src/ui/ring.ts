import type { STAGE_LABELS } from '../core/model';
import type { Issue } from '../contract';

/** 1 to 6 by product order, 0 without a product. The left menu uses the same number. */
export function productTone(products: readonly string[], id: string): number {
  return products.includes(id) ? products.indexOf(id) % 6 + 1 : 0;
}

const check = '<svg viewBox="0 0 12 12" aria-hidden="true"><path d="M3 6.3 5.2 8.4 9 4"/></svg>';

/** Setup stages have six steps. Keep their fraction distinct from issue states. */
export function ring(status: Issue['status'] | keyof typeof STAGE_LABELS | 0, tone: number): string {
  if (typeof status === 'number') {
    return `<span class="mi-ring" data-stage="${status}" data-tone="${tone}" style="--mi-stage-progress:${status / 6 * 100}%" aria-hidden="true"></span>`;
  }
  return `<span class="mi-ring" data-status="${status}" data-tone="${tone}" aria-hidden="true">${check}</span>`;
}
