import type { WorkspaceLeaf } from 'obsidian';

export function miWorkspaceFile(path:unknown):boolean {
  return typeof path==='string' && path.startsWith('MI/') &&
    /\.(?:md|pdf|canvas|html?|png|jpe?g|gif|bmp|svg|webp|avif)$/i.test(path);
}

type Binding = {key:string; modifiers:readonly string[]};
export type CustomKeys = Record<string,readonly Binding[] | undefined>;

// Only claim the default when the user has not assigned it to something else.
export function filePaletteEnabled(custom:CustomKeys, palette:string):boolean {
  const search = ({key,modifiers}:Binding) => key.toUpperCase()==='K' && modifiers.length===1 &&
    (modifiers[0]==='Mod' || modifiers[0]==='Ctrl');
  if (custom[palette]) return custom[palette].some(search);
  return !custom['editor:insert-link'] && !Object.values(custom).some(keys=>keys?.some(search));
}

type Direction = 'ArrowLeft' | 'ArrowRight';
type Visit = {leaf:WorkspaceLeaf; view?:WorkspaceLeaf['view']; file:unknown; ref:unknown};
function visit(leaf:WorkspaceLeaf):Visit {
  const state = leaf.getViewState().state;
  return {leaf,view:leaf.view,file:state?.file,ref:state?.ref};
}
function live({leaf,view,file,ref}:Visit) {
  if (view && leaf.view!==view || !leaf.view.containerEl.isConnected) return false;
  const state = leaf.getViewState().state;
  return state?.file===file && state?.ref===ref;
}

// Cross-tab visits never push, pop or restore an Obsidian history entry.
export class FileVisits {
  private back = new WeakMap<WorkspaceLeaf,{from:Visit; to:Visit}>();
  private forward = new WeakMap<WorkspaceLeaf,{from:Visit; to:Visit}>();

  /** `path` names a file whose view is still loading. Going back must work before it has finished. */
  link(origin:WorkspaceLeaf, file:WorkspaceLeaf, path?:string) {
    if (origin===file) return;
    this.forward.delete(origin);
    this.back.set(file,{from:path === undefined ? visit(file) : {leaf:file,file:path,ref:undefined},to:visit(origin)});
  }

  target(leaf:WorkspaceLeaf, key:Direction):WorkspaceLeaf | undefined {
    const back = key==='ArrowLeft';
    const links = back ? this.back : this.forward;
    const pair = links.get(leaf);
    if (!pair) return;
    const {from,to} = pair;
    if (!live(from) || !live(to)) { links.delete(leaf); return; }
    // A just-returned file is newer than any pre-existing forward entry in the opener.
    const history = (leaf as WorkspaceLeaf & {history?:{backHistory?:unknown[]}}).history;
    if (back && history?.backHistory?.length) return;
    links.delete(leaf);
    (back ? this.forward : this.back).set(to.leaf,{from:to,to:from});
    return to.leaf;
  }
}
