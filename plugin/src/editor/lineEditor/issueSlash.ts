import { quickFields, type NoteDay } from '../../actions';
import type { Context } from '../../contract';
import { addDays } from '../../core/dates';
import { nextSequentialId } from '../../core/ids';
import { issueChoices, issueIdsIn, type IssueChoice } from '../../core/noteIssue';

export function issueSlash(ctx: Context, command: string, text: string) {
  const query = command.slice(2).trim();
  return issueChoices({issues:ctx.data.issues,query,title:'',
    mentioned:query ? [] : issueIdsIn(text),recent:ctx.data.recentFiles(20,'issue').map(file=>file.id)},
    value=>quickFields(ctx,value));
}

export function slashFields(ctx: Context, choice: IssueChoice, day: NoteDay) {
  return {...choice.fields,planned:day === 'none' ? '' : day === 'today' ? ctx.today : addDays(ctx.today,1)};
}

export async function nextIssueId(ctx: Context) {
  const saved = await ctx.data.read('MI/.mi/ids.json');
  return nextSequentialId('T',JSON.parse(saved ?? '{}').T ?? 0,ctx.data.issues.keys()).id;
}
