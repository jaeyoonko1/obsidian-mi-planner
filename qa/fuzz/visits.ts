export const hazards=['append','replace','truncate','atomic','frontmatter','eol','lock',
  'rename','move','delete','renameFolder','moveFolder','deleteFolder'] as const;
const modes=['turns','together'] as const;
export const visits={
  outsideNote:hazards,outsidePlan:hazards,outsideIssue:hazards,outsideState:hazards,
  panes:modes,popout:modes,linked:modes,noteTree:['rename','move','trash'],
  tasks:['toggle','filter'],evaluation:['memo','range'],recent:['visit','count'],
  icon:['colour','undo'],crash:['kill'],
} as const;
