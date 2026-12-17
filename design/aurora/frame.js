// Static window and icon set from the local MI Aurora and M1 mockups.
const frame = document.createElement("template");
frame.innerHTML = `<svg width="0" height="0" style="position:absolute">
 <defs>
  <symbol id="i-sun" viewBox="0 0 24 24"><circle cx="12" cy="12" r="4"></circle><path d="M12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4"></path></symbol>
  <symbol id="i-check" viewBox="0 0 24 24"><rect x="4" y="4" width="16" height="16" rx="4"></rect><path d="M8.5 12.5l2.5 2.5 4.5-5"></path></symbol>
  <symbol id="i-cal" viewBox="0 0 24 24"><rect x="3.5" y="5" width="17" height="15" rx="3"></rect><path d="M3.5 10h17M8 3v4M16 3v4"></path></symbol>
  <symbol id="i-tree" viewBox="0 0 24 24"><path d="M5 5h6M9 12h10M9 19h10M7 5v14h2M7 12h2"></path></symbol>
  <symbol id="i-box" viewBox="0 0 24 24"><path d="M12 3l8 4.5v9L12 21l-8-4.5v-9z"></path><path d="M4 7.5l8 4.5 8-4.5M12 12v9"></path></symbol>
  <symbol id="i-folder" viewBox="0 0 24 24"><path d="M3.5 7.5a2 2 0 012-2h4l2 2.5h7a2 2 0 012 2v7.5a2 2 0 01-2 2h-13a2 2 0 01-2-2z"></path></symbol>
  <symbol id="i-file" viewBox="0 0 24 24"><path d="M7 3h7l5 5v11a2 2 0 01-2 2H7a2 2 0 01-2-2V5a2 2 0 012-2z"></path><path d="M14 3v5h5"></path></symbol>
  <symbol id="i-fnote" viewBox="0 0 24 24"><path d="M3.5 7.5a2 2 0 012-2h4l2 2.5h7a2 2 0 012 2v7.5a2 2 0 01-2 2h-13a2 2 0 01-2-2z"></path><path d="M8.5 13h7M8.5 16h4.5"></path></symbol>
  <symbol id="i-chev" viewBox="0 0 24 24"><path d="M9 6l6 6-6 6"></path></symbol>
  <symbol id="i-down" viewBox="0 0 24 24"><path d="M6 9l6 6 6-6"></path></symbol>
  <symbol id="i-search" viewBox="0 0 24 24"><circle cx="11" cy="11" r="6.5"></circle><path d="M20 20l-4.2-4.2"></path></symbol>
  <symbol id="i-plus" viewBox="0 0 24 24"><path d="M12 5v14M5 12h14"></path></symbol>
  <symbol id="i-x" viewBox="0 0 24 24"><path d="M6 6l12 12M18 6L6 18"></path></symbol>
  <symbol id="i-side" viewBox="0 0 24 24"><rect x="3.5" y="4.5" width="17" height="15" rx="3"></rect><path d="M9.5 4.5v15"></path></symbol>
  <symbol id="i-undo" viewBox="0 0 24 24"><path d="M9 14L4 9l5-5"></path><path d="M4 9h10.5a5.5 5.5 0 010 11H11"></path></symbol>
  <symbol id="i-redo" viewBox="0 0 24 24"><path d="M15 14l5-5-5-5"></path><path d="M20 9H9.5a5.5 5.5 0 000 11H13"></path></symbol>
  <symbol id="i-paste" viewBox="0 0 24 24"><rect x="5" y="4" width="14" height="17" rx="2.5"></rect><path d="M9 4V3h6v1M9 10h6M9 14h6M9 18h3"></path></symbol>
  <symbol id="i-cut" viewBox="0 0 24 24"><circle cx="6" cy="18" r="2.5"></circle><circle cx="18" cy="18" r="2.5"></circle><path d="M8 16.5L18 4M16 16.5L6 4"></path></symbol>
  <symbol id="i-copy" viewBox="0 0 24 24"><rect x="8" y="8" width="12" height="12" rx="2.5"></rect><path d="M16 8V6a2 2 0 00-2-2H6a2 2 0 00-2 2v8a2 2 0 002 2h2"></path></symbol>
  <symbol id="i-brush" viewBox="0 0 24 24"><path d="M14 4l6 6-8 8H6v-6z"></path><path d="M11 7l6 6"></path></symbol>
  <symbol id="i-eraser" viewBox="0 0 24 24"><path d="M8 20h12M5.5 14.5l8-8a2 2 0 012.8 0l2.2 2.2a2 2 0 010 2.8L12 18H8z"></path></symbol>
  <symbol id="i-hl" viewBox="0 0 24 24"><path d="M9 15l-3 3h4l1.5-1.5M9 15l8-8 3 3-8 8z"></path></symbol>
  <symbol id="i-list" viewBox="0 0 24 24"><path d="M9 6h11M9 12h11M9 18h11"></path><circle cx="4.5" cy="6" r="1"></circle><circle cx="4.5" cy="12" r="1"></circle><circle cx="4.5" cy="18" r="1"></circle></symbol>
  <symbol id="i-todo" viewBox="0 0 24 24"><rect x="3.5" y="4.5" width="6" height="6" rx="1.5"></rect><path d="M5 7.5l1 1 2-2M13 7.5h7.5M13 16.5h7.5"></path><rect x="3.5" y="13.5" width="6" height="6" rx="1.5"></rect></symbol>
  <symbol id="i-in" viewBox="0 0 24 24"><path d="M10 6h10M10 12h10M10 18h10M3.5 9l3 3-3 3"></path></symbol>
  <symbol id="i-out" viewBox="0 0 24 24"><path d="M10 6h10M10 12h10M10 18h10M6.5 9l-3 3 3 3"></path></symbol>
  <symbol id="i-star" viewBox="0 0 24 24"><path d="M12 3.5l2.6 5.3 5.9.9-4.3 4.1 1 5.8L12 16.9l-5.2 2.7 1-5.8L3.5 9.7l5.9-.9z"></path></symbol>
  <symbol id="i-bang" viewBox="0 0 24 24"><path d="M12 4v10M12 19v.5"></path></symbol>
  <symbol id="i-up" viewBox="0 0 24 24"><path d="M12 19V6M6 11l6-6 6 6"></path></symbol>
  <symbol id="i-table" viewBox="0 0 24 24"><rect x="3.5" y="4.5" width="17" height="15" rx="2.5"></rect><path d="M3.5 10h17M3.5 14.8h17M9.5 4.5v15M15 4.5v15"></path></symbol>
  <symbol id="i-cols" viewBox="0 0 24 24"><rect x="3.5" y="4.5" width="17" height="15" rx="2.5"></rect><path d="M12 4.5v15"></path></symbol>
  <symbol id="i-img" viewBox="0 0 24 24"><rect x="3.5" y="4.5" width="17" height="15" rx="2.5"></rect><circle cx="9" cy="10" r="1.8"></circle><path d="M20.5 16l-5-5-8.5 8.5"></path></symbol>
  <symbol id="i-link" viewBox="0 0 24 24"><path d="M10 14a4 4 0 005.7 0l3-3a4 4 0 00-5.7-5.7l-1 1"></path><path d="M14 10a4 4 0 00-5.7 0l-3 3a4 4 0 005.7 5.7l1-1"></path></symbol>
  <symbol id="i-clock" viewBox="0 0 24 24"><circle cx="12" cy="12" r="8.5"></circle><path d="M12 7.5V12l3 2"></path></symbol>
  <symbol id="i-code" viewBox="0 0 24 24"><path d="M8 8l-4 4 4 4M16 8l4 4-4 4M13.5 5l-3 14"></path></symbol>
  <symbol id="i-chart" viewBox="0 0 24 24"><path d="M4 20V4M4 20h16"></path><path d="M7.5 15l4-4 3 3 5-6"></path></symbol>
  <symbol id="i-rowin" viewBox="0 0 24 24"><rect x="3.5" y="4.5" width="17" height="15" rx="2.5"></rect><path d="M3.5 12h17M12 7v2M11 8h2"></path></symbol>
  <symbol id="i-colin" viewBox="0 0 24 24"><rect x="3.5" y="4.5" width="17" height="15" rx="2.5"></rect><path d="M12 4.5v15M7 11v2M6 12h2"></path></symbol>
  <symbol id="i-del" viewBox="0 0 24 24"><path d="M5 7h14M10 7V5h4v2M7 7l1 12h8l1-12"></path></symbol>
  <symbol id="i-merge" viewBox="0 0 24 24"><rect x="3.5" y="4.5" width="17" height="15" rx="2.5"></rect><path d="M8 12h8M10 10l-2 2 2 2M14 10l2 2-2 2"></path></symbol>
  <symbol id="i-sort" viewBox="0 0 24 24"><path d="M7 4v16M4 17l3 3 3-3M14 6h6M14 11h4.5M14 16h3"></path></symbol>
  <symbol id="i-al" viewBox="0 0 24 24"><path d="M4 6h16M4 10h10M4 14h16M4 18h10"></path></symbol>
  <symbol id="i-ac" viewBox="0 0 24 24"><path d="M4 6h16M7 10h10M4 14h16M7 18h10"></path></symbol>
  <symbol id="i-ar" viewBox="0 0 24 24"><path d="M4 6h16M10 10h10M4 14h16M10 18h10"></path></symbol>
  <symbol id="i-fit" viewBox="0 0 24 24"><path d="M4 12h16M7 9l-3 3 3 3M17 9l3 3-3 3M4 5v14M20 5v14"></path></symbol>
  <symbol id="i-fold" viewBox="0 0 24 24"><path d="M7 8l5 5 5-5M7 14l5 5 5-5"></path></symbol>
  <symbol id="i-dens" viewBox="0 0 24 24"><path d="M4 6h16M4 10h16M4 14h16M4 18h16"></path></symbol>
  <symbol id="i-moon" viewBox="0 0 24 24"><path d="M20 14.5A8 8 0 019.5 4a8 8 0 1010.5 10.5z"></path></symbol>
  <symbol id="i-flag" viewBox="0 0 24 24"><path d="M5 21V4M5 4h11l-2 4 2 4H5"></path></symbol>
  <symbol id="i-person" viewBox="0 0 24 24"><circle cx="12" cy="8" r="3.5"></circle><path d="M5 20a7 7 0 0114 0"></path></symbol>
  <symbol id="i-gear" viewBox="0 0 24 24"><circle cx="12" cy="12" r="3"></circle><path d="M12 2.5v3M12 18.5v3M2.5 12h3M18.5 12h3M5.3 5.3l2.1 2.1M16.6 16.6l2.1 2.1M5.3 18.7l2.1-2.1M16.6 7.4l2.1-2.1"></path></symbol>
  <symbol id="i-graph" viewBox="0 0 24 24"><circle cx="6" cy="6" r="2.5"></circle><circle cx="18" cy="8" r="2.5"></circle><circle cx="10" cy="18" r="2.5"></circle><path d="M8 7l7.5.8M7 8.3l2 7.4M12.3 16.8l4.3-6.6"></path></symbol>
  <symbol id="i-min" viewBox="0 0 24 24"><path d="M6 15l6-6 6 6"></path></symbol>
 <symbol id="glyph-0" viewBox="0 0 24 24"><path d="M12 5v14M5 12h14"></path></symbol>
<symbol id="glyph-1" viewBox="0 0 24 24"><circle cx="11" cy="11" r="7"></circle><path d="m20 20-3.5-3.5"></path></symbol>
<symbol id="glyph-2" viewBox="0 0 24 24"><path d="m12 3 9 5-9 5-9-5z"></path><path d="m3 13 9 5 9-5"></path></symbol>
<symbol id="glyph-3" viewBox="0 0 24 24"><path d="M5 21V4M5 4h11l-2 4 2 4H5"></path></symbol>
<symbol id="glyph-4" viewBox="0 0 24 24"><circle cx="12" cy="8" r="4"></circle><path d="M4 21a8 8 0 0 1 16 0"></path></symbol>
<symbol id="glyph-5" viewBox="0 0 24 24"><path d="M12 3 21 12 12 21 3 12z"></path></symbol>
<symbol id="glyph-6" viewBox="0 0 24 24"><path d="M4 20h4L19 9l-4-4L4 16z"></path><path d="m14 6 4 4"></path></symbol>
<symbol id="glyph-7" viewBox="0 0 24 24"><path d="m7 15 5 5 5-5M7 9l5-5 5 5"></path></symbol>
<symbol id="glyph-8" viewBox="0 0 24 24"><path d="m7 20 5-5 5 5M7 4l5 5 5-5"></path></symbol>
<symbol id="glyph-9" viewBox="0 0 24 24"><path d="M6 4v9a3 3 0 0 0 3 3h10M15 12l4 4-4 4"></path></symbol>
<symbol id="glyph-10" viewBox="0 0 24 24"><rect x="9" y="9" width="12" height="12" rx="2"></rect><path d="M5 15H4a1 1 0 0 1-1-1V4a1 1 0 0 1 1-1h10a1 1 0 0 1 1 1v1"></path></symbol>
<symbol id="glyph-11" viewBox="0 0 24 24"><path d="M5 12h14M13 6l6 6-6 6"></path></symbol>
<symbol id="glyph-12" viewBox="0 0 24 24"><path d="M4 7h16M10 11v6M14 11v6M6 7l1 13h10l1-13M9 7V4h6v3"></path></symbol>
<symbol id="glyph-13" viewBox="0 0 24 24"><path d="M9 14 4 9l5-5"></path><path d="M4 9h10.5a5.5 5.5 0 0 1 0 11H11"></path></symbol>
<symbol id="glyph-14" viewBox="0 0 24 24"><circle cx="9" cy="6" r="1.1"></circle><circle cx="15" cy="6" r="1.1"></circle><circle cx="9" cy="12" r="1.1"></circle><circle cx="15" cy="12" r="1.1"></circle><circle cx="9" cy="18" r="1.1"></circle><circle cx="15" cy="18" r="1.1"></circle></symbol>
<symbol id="glyph-15" viewBox="0 0 24 24"><path d="m9 6 6 6-6 6"></path></symbol>
<symbol id="glyph-16" viewBox="0 0 14 14"><circle cx="7" cy="7" r="5.6" stroke="var(--dim)" stroke-width="1.5" fill="none" stroke-dasharray="2.2 1.8"></circle></symbol>
<symbol id="glyph-17" viewBox="0 0 24 24"><path d="M21 8 12 3 3 8v8l9 5 9-5z"></path><path d="m3 8 9 5 9-5M12 13v8"></path></symbol>
<symbol id="glyph-18" viewBox="0 0 14 14"><circle cx="7" cy="7" r="5.6" stroke="var(--accent)" stroke-width="1.5" fill="none"></circle><path d="M7 3.6a3.4 3.4 0 0 1 0 6.8z" fill="var(--accent)"></path></symbol>
<symbol id="glyph-19" viewBox="0 0 14 14"><circle cx="7" cy="7" r="6" fill="var(--green)"></circle><path d="m4.3 7.2 1.9 1.9 3.6-3.8" stroke="#fff" stroke-width="1.6" fill="none" stroke-linecap="round" stroke-linejoin="round"></path></symbol>
<symbol id="glyph-20" viewBox="0 0 14 14"><circle cx="7" cy="7" r="5.6" stroke="var(--orange)" stroke-width="1.5" fill="none"></circle><path d="M5.6 5v4M8.4 5v4" stroke="var(--orange)" stroke-width="1.5" stroke-linecap="round"></path></symbol>
<symbol id="glyph-21" viewBox="0 0 24 24"><path d="M4 5h16l-6 7v6l-4 2v-8z"></path></symbol>
<symbol id="glyph-22" viewBox="0 0 24 24"><rect x="3" y="3" width="7" height="6" rx="1.5"></rect><rect x="14" y="10" width="7" height="5" rx="1.5"></rect><rect x="14" y="17" width="7" height="5" rx="1.5"></rect><path d="M6.5 9v10.5H14M6.5 12.5H14"></path></symbol>
<symbol id="glyph-23" viewBox="0 0 24 24"><path d="M15 18 9 12l6-6"></path></symbol>
<symbol id="glyph-24" viewBox="0 0 24 24"><path d="m5 12.5 4.5 4.5L19 7.5"></path></symbol>
<symbol id="glyph-25" viewBox="0 0 24 24"><path d="m8 8-4 4 4 4M16 8l4 4-4 4"></path></symbol>
<symbol id="glyph-26" viewBox="0 0 24 24"><path d="M12 15V3M7 8l5-5 5 5M4 21h16"></path></symbol>
<symbol id="glyph-27" viewBox="0 0 24 24"><path d="M12 3v12M7 10l5 5 5-5M4 21h16"></path></symbol>
<symbol id="glyph-28" viewBox="0 0 24 24"><path d="M4 8V6a2 2 0 0 1 2-2h2M16 4h2a2 2 0 0 1 2 2v2M20 16v2a2 2 0 0 1-2 2h-2M8 20H6a2 2 0 0 1-2-2v-2M8 12h8"></path></symbol>
<symbol id="glyph-29" viewBox="0 0 24 24"><path d="M3 12h4l3-7 4 14 3-7h4"></path></symbol>
</defs>
</svg>
<div class="win" id="win">
  <!-- 제목줄 + 탭 (Obsidian 탭 헤더를 같은 재질로) -->
  <div class="titlebar">
    <button class="ib" aria-label="사이드바 접기"><svg class="i"><use href="#i-side"></use></svg></button>
    <div class="tabs" role="tablist">
      <button class="tab" data-go="today"><svg class="i s"><use href="#i-sun"></use></svg>오늘</button>
      <button class="tab" data-go="today"><svg class="i s"><use href="#i-cal"></use></svg>주간 일지</button>
      <button class="ib" aria-label="새 탭"><svg class="i s"><use href="#i-plus"></use></svg></button>
    </div>
    <div class="tb-r">
      <button class="ib" aria-label="검색"><svg class="i"><use href="#i-search"></use></svg></button>
      <button class="ib" aria-label="오른쪽 패널"><svg class="i"><use href="#i-side"></use></svg></button>
    </div>
  </div>
  <!-- Obsidian 아이콘 레일 -->
  <nav class="rail" aria-label="리본">
    <button class="ib on" aria-label="MI"><svg class="i"><use href="#i-sun"></use></svg></button>
    <button class="ib" aria-label="파일"><svg class="i"><use href="#i-folder"></use></svg></button>
    <button class="ib" aria-label="그래프"><svg class="i"><use href="#i-graph"></use></svg></button>
    <button class="ib" aria-label="검색"><svg class="i"><use href="#i-search"></use></svg></button>
    <span class="sp"></span>
    <button class="ib" aria-label="설정"><svg class="i"><use href="#i-gear"></use></svg></button>
  </nav>
  <!-- MI 사이드바 -->
  <aside class="side" aria-label="MI 탐색">
    <div class="search"><svg class="i s"><use href="#i-search"></use></svg>찾기 · 이동 · 명령<kbd>Ctrl K</kbd></div>
    <div class="slist">
      <button class="nv" data-go="today"><svg class="i"><use href="#i-sun"></use></svg>오늘<span class="ct">4</span></button>
      <button class="nv"><svg class="i"><use href="#i-check"></use></svg>할일<span class="ct warn">지남 1 · 9</span></button>
      <button class="nv"><svg class="i"><use href="#i-cal"></use></svg>주간 일지</button>
      <button class="nv"><svg class="i"><use href="#i-cal"></use></svg>월간 일지</button>
      <button class="nv"><svg class="i"><use href="#i-tree"></use></svg>구조<span class="ct">21</span></button>
      <div class="sec">제품 · Step<button class="ib" aria-label="가져오기"><svg class="i s"><use href="#i-plus"></use></svg></button></div>
      <button class="nv"><span class="tw open"><svg class="i s"><use href="#i-chev"></use></svg></span><svg class="i"><use href="#i-box"></use></svg>DEMO-HBM12<span class="prog"><i style="width:42%"></i></span></button>
      <button class="nv" style="padding-left:30px"><svg class="i"><use href="#i-box"></use></svg>R12A<span class="ct">15 Step</span></button>
      <button class="nv" style="padding-left:30px"><svg class="i"><use href="#i-box"></use></svg>R12B<span class="ct">4 Step</span></button>
      <button class="nv"><span class="tw"><svg class="i s"><use href="#i-chev"></use></svg></span><svg class="i"><use href="#i-box"></use></svg>DEMO-3DTV<span class="prog"><i style="width:0"></i></span></button>
      <div class="sec">노트<button class="ib" aria-label="새 노트"><svg class="i s"><use href="#i-plus"></use></svg></button></div>
      <button class="nv fn"><span class="tw open"><svg class="i s"><use href="#i-chev"></use></svg></span><svg class="i"><use href="#i-fnote"></use></svg>MI 공정업무<span class="dot" title="폴더 노트"></span></button>
      <button class="nv fn" style="padding-left:26px"><span class="tw open"><svg class="i s"><use href="#i-chev"></use></svg></span><svg class="i"><use href="#i-fnote"></use></svg>설비사 평가<span class="dot"></span></button>
      <button class="nv" style="padding-left:46px" data-go="note"><svg class="i"><use href="#i-file"></use></svg>TSV Reveal 설비사 간 검출력 비교</button>
      <button class="nv" style="padding-left:46px"><svg class="i"><use href="#i-file"></use></svg>2026 샘플 평가</button>
      <button class="nv" style="padding-left:26px"><span class="tw"><svg class="i s"><use href="#i-chev"></use></svg></span><svg class="i"><use href="#i-folder"></use></svg>RCP 관리</button>
      <button class="nv fn"><span class="tw"><svg class="i s"><use href="#i-chev"></use></svg></span><svg class="i"><use href="#i-fnote"></use></svg>연구 개발<span class="dot"></span></button>
      <button class="nv"><span class="tw"><svg class="i s"><use href="#i-chev"></use></svg></span><svg class="i"><use href="#i-cal"></use></svg>일지<span class="ct">5</span></button>
    </div>
    <div class="side-ft"><span class="ok"></span>볼트 · 로컬<span style="margin-left:auto">MI-Planner 0.3</span></div>
  </aside>
  <!-- 본문 -->
  <main class="main"></main>
  <!-- 상세 -->
  <div class="status"><span>1개 백링크</span><span>5개 속성</span><span class="grow"></span><span class="ok"><i></i>저장됨</span><span>오늘 계획 4 · <span style="color:var(--red)">지남 1</span></span></div>
</div>`;
const params = new URLSearchParams(location.search);
document.documentElement.dataset.mode = params.get('mode') || 'dark';
document.documentElement.dataset.density = params.get('density') || 'normal';
const shell = frame.content;
const target = document.querySelector('.screen');
const main = shell.querySelector('main');
const title = document.title.split(' · MI Aurora')[0];
const screenKey = document.body.dataset.screen;
const tabs = shell.querySelector('.tabs');
const tab = document.createElement('button');
tab.className = 'tab on';
tab.textContent = target ? title : 'DEMO-HBM12 · R12A';
if (screenKey === 'week') tabs.querySelectorAll('.tab')[1].remove();
tabs.insertBefore(tab, tabs.lastElementChild);
const selected = {structure:4,classification:4,free:4,tasks:1,week:2,month:3,day:2,plan:6,evaluation:10,'evaluation-list':10,htmlPage:12};
shell.querySelectorAll('.nv')[selected[screenKey] ?? 6].classList.add('on');
if (target) {
  main.append(target);
  document.body.prepend(shell);
}
else {
  const backdrop = document.createElement('iframe');
  backdrop.title = '제품 Plan';
  backdrop.inert = true;
  backdrop.src = 'plan.html' + location.search;
  document.body.prepend(shell.querySelector('svg'), backdrop);
}
