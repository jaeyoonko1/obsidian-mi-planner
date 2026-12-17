import { boardView } from './eval-board.js';
import { mos } from './eval-mos-paste.js';
import { templates } from './eval-templates.js';
import { sheets } from './eval-sheet.js';
import { evaluationView } from './evaluations.js';

// Scope the original modules to one workspace leaf. No global active board or request router.
export function bindEvaluation(options) {
  const base = { ...options, ...sheets(options) };
  const dialogs = { ...base, ...templates(base), ...mos(base) };
  return evaluationView({ ...dialogs, ...boardView(dialogs) });
}
