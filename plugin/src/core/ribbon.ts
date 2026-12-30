// One command ID drives the buttons, keyboard hints and native command palette.
export const ribbonCommands = {
  shortcuts:['편집기 단축키'], collapse:['리본 접기/펼치기','Ctrl+F1'], tools:['단·표 도구','Ctrl+Alt+/'],
  paste:['붙여넣기','Ctrl+V'], cut:['잘라내기','Ctrl+X'], copy:['복사','Ctrl+C'],
  undo:['실행 취소','Ctrl+Z'], redo:['다시 실행','Ctrl+Shift+Z'], paint:['서식 복사'],
  size:['글자 크기'], smaller:['글자 줄이기','Ctrl+Shift+,'], larger:['글자 키우기','Ctrl+Shift+.'],
  color:['글자색'], highlight:['형광펜','Ctrl+Alt+H'], clear:['서식 지우기','Ctrl+\\'],
  bold:['굵게','Ctrl+B'], italic:['기울임','Ctrl+I'], underline:['밑줄','Ctrl+U'], strike:['취소선','Ctrl+Shift+X'],
  default:['기본 글자색'], red:['빨강'], orange:['주황'], green:['초록'], blue:['파랑'], purple:['보라'],
  bullet:['글머리','Ctrl+.'], check:['체크','Ctrl+Enter'], outdent:['내어쓰기','Shift+Tab'], indent:['들여쓰기','Tab'],
  fold:['모두 접기/펼치기'], date:['날짜','Alt+Shift+D'], time:['시간','Alt+Shift+T'], link:['링크','[['],
  h1:['제목 1','Ctrl+Alt+1'], h2:['제목 2','Ctrl+Alt+2'], h3:['제목 3','Ctrl+Alt+3'], body:['본문','Ctrl+Alt+0'],
  styles:['스타일'], promote:['할 일로 만들기','Ctrl+Shift+Enter'], star:['중요','Alt+8'], urgent:['긴급','Ctrl+Alt+!'],
  table:['Excel 표'], chart:['차트'], columns:['두 단'], image:['이미지'], code:['코드 블록'], html:['HTML'], child:['하위 노트'], step:['Step 연결'],
  'row-above':['위에 행','Alt+Shift+↑'], 'row-below':['아래 행','Alt+Shift+↓'],
  'col-left':['왼쪽 열','Alt+Shift+←'], 'col-right':['오른쪽 열','Alt+Shift+→'], delete:['삭제','Alt+Shift+Delete'],
  left:['왼쪽 맞춤'], center:['가운데 맞춤'], right:['오른쪽 맞춤'], merge:['병합'], wrap:['줄 바꿈'],
  fit:['열 맞춤'], sort:['정렬'], header:['머리글 행'], sum:['합계 Σ'], graph:['차트로'],
  compact:['촘촘'], normal:['보통'], cozy:['여유'], system:['시스템'], light:['라이트'], dark:['다크'], wide:['폭 넓게'],
} as const;
export type RibbonId = keyof typeof ribbonCommands;
export type RibbonBindings = Record<RibbonId, (value?:string) => void | Promise<void>>;
export const tableCommands = new Set<RibbonId>(['row-above','row-below','col-left','col-right','delete',
  'left','center','right','merge','wrap','fit','sort','header','sum','graph']);
export const quickColors = { default:'', red:'#e5484d', orange:'#e8890c', green:'#2f9e5b', blue:'#3b74e6', purple:'#7b1fa2' };
