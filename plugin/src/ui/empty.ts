import { escapeHtml } from '../core/markdown/sanitize';

/** The attribute is a static action understood by the owning view's click delegate. */
export function emptyAction(message:string, label:string, attribute:string):string {
  return '<div class="empty mi-empty-action"><span>'+escapeHtml(message)+'</span>'+
    '<button type="button" class="btn" '+attribute+'>'+escapeHtml(label)+'</button></div>';
}
