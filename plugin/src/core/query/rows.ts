import type { Issue } from '../../contract';
import type { Row, StepRef } from './index';

export function makeRows(issues: readonly Issue[], steps: ReadonlyMap<string, StepRef>): Row[] {
  return resolveRows(issues, steps, new Map());
}

// Unchanged ancestors are already resolved. Iteration also handles arbitrarily deep chains.
export function resolveRows(issues: readonly Issue[], steps: ReadonlyMap<string, StepRef>, cache: Map<string, Row>): Row[] {
  const byId = new Map(issues.map(issue => [issue.id, issue]));
  for (const start of issues) {
    if (cache.has(start.id)) continue;
    const path = new Set<Issue>();
    let current: Issue | undefined = start;
    let projectId = '', projectName = '';
    while (current && !path.has(current)) {
      const known = cache.get(current.id);
      if (known) {
        ({ projectId, projectName } = known);
        break;
      }
      path.add(current);
      if (current.level === 'project') {
        projectId = current.id;
        projectName = current.title;
        break;
      }
      current = byId.get(current.parent);
    }
    for (const issue of path) {
      const ref = issue.step && steps.get(issue.step);
      cache.set(issue.id, { issue, projectId, projectName, ...(ref ? { ref } : {}) });
    }
  }
  return issues.map(issue => cache.get(issue.id)!);
}
