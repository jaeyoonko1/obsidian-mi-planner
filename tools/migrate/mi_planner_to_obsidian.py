#!/usr/bin/env python3
"""MI_Planner → MI-Planner for Obsidian 이관 (개인용).

가져오는 것: 구조(이슈 계층·수준·사용자 정의 필드), 할일(이슈), 일지, 노트(+이미지).
가져오지 않는 것: 평가 현황판, DOI, RCP, Plan/Step, 표·보드·HTML 페이지 → 원본을 MI/보관/mi_planner/에 복사만 함.

원본은 읽기 전용으로 연다. 기본은 미리보기이고, --apply를 붙여야 쓴다.
같은 명령을 다시 돌려도 이미 같은 내용인 파일은 건너뛰고, 내용이 다르면 덮어쓰지 않고 보고한다(--overwrite로 덮어씀, 덮기 전 원본은 MI/보관/에 둠).

사용(자리표시자를 실제 경로로 바꾼다):
  python mi_planner_to_obsidian.py --src "<참고 저장소: MI_Planner>" --vault "<볼트 경로>"
  python mi_planner_to_obsidian.py --src "<참고 저장소: MI_Planner>" --vault "<볼트 경로>" --apply
표준 라이브러리만 쓴다(Python 3.9+).
"""
from __future__ import annotations

import argparse
import datetime as dt
import hashlib
import json
import re
import shutil
import sqlite3
import sys
from pathlib import Path

KST = dt.timezone(dt.timedelta(hours=9))
NOW = dt.datetime.now(KST).replace(microsecond=0).isoformat()
TODAY = dt.datetime.now(KST).strftime("%Y-%m-%d")

LEVEL_KEYS = {"에픽": "epic", "유형": "type", "프로젝트": "project", "이슈": "issue"}
LEVEL_DEFAULT_STYLE = {
    "epic": ("layers", "violet"), "type": ("flag", "mint"),
    "project": ("user", "peach"), "issue": ("diamond", "accent"),
}
PRIORITY = {1: "high", 2: "normal", 3: "low", "1": "high", "2": "normal", "3": "low"}
STATUS = {"todo", "doing", "hold", "done"}
TASK_TAIL = re.compile(r"\s*→\s*할일\s*#(\d+)\s*$")
IMG_OLD = re.compile(r"!\[([^\]]*)\]\((files/[^)\s]+)\)(\{[^}]*\})?")
DAY_HEAD = re.compile(r"^##\s+(\d{4}-\d{2}-\d{2})\s*$")
BAD_NAME = re.compile(r'[<>:"/\\|?*\x00-\x1f\[\]#^]')


# ---------------------------------------------------------------- helpers
def tid(n: int) -> str:
    return f"T-{int(n):04d}"


def yq(v) -> str:
    """YAML scalar: JSON 문자열 표기는 YAML에서도 유효하다."""
    if v is None or v == "":
        return ""
    if isinstance(v, bool):
        return "true" if v else "false"
    if isinstance(v, (int, float)):
        return str(v)
    if isinstance(v, list):
        return "[" + ", ".join(json.dumps(str(x), ensure_ascii=False) for x in v) + "]"
    return json.dumps(str(v), ensure_ascii=False)


def frontmatter(pairs: list[tuple[str, object]]) -> str:
    lines = ["---"]
    for k, v in pairs:
        s = yq(v)
        lines.append(f"{k}: {s}" if s != "" else f"{k}:")
    lines.append("---")
    return "\n".join(lines) + "\n"


def safe_name(s: str) -> str:
    s = BAD_NAME.sub("_", s).strip().rstrip(".")
    return s or "제목 없음"


def iso(v: str | None) -> str:
    if not v:
        return ""
    v = v.replace(" ", "T")
    if re.search(r"[+-]\d{2}:\d{2}$|Z$", v):
        return v
    return v + "+09:00"


def date_only(v) -> str:
    if not v:
        return ""
    m = re.match(r"(\d{4}-\d{2}-\d{2})", str(v))
    return m.group(1) if m else ""


class Plan:
    """쓸 파일 목록과 결과 집계. --apply가 아니면 아무것도 쓰지 않는다."""

    def __init__(self, vault: Path, apply: bool, overwrite: bool):
        self.vault, self.apply, self.overwrite = vault, apply, overwrite
        self.files: dict[str, bytes] = {}
        self.copies: dict[str, Path] = {}
        self.notes: list[str] = []
        self.count = {"새로": 0, "같음": 0, "다름(건너뜀)": 0, "덮어씀": 0}

    def text(self, rel: str, s: str):
        if rel in self.files:
            self.notes.append(f"경로 중복, 뒤의 것을 건너뜀: {rel}")
            return
        self.files[rel] = s.replace("\r\n", "\n").encode("utf-8")

    def unique(self, rel: str) -> str:
        """같은 경로가 이미 계획돼 있으면 '이름 (2).md'처럼 비운다."""
        if rel not in self.files:
            return rel
        stem, dot, ext = rel.rpartition(".")
        k = 2
        while f"{stem} ({k}).{ext}" in self.files:
            k += 1
        return f"{stem} ({k}).{ext}"

    def copy(self, rel: str, src: Path):
        if rel not in self.copies:
            self.copies[rel] = src

    def _write(self, rel: str, data: bytes):
        dst = self.vault / rel
        if dst.exists():
            if dst.read_bytes() == data:
                self.count["같음"] += 1
                return
            if not self.overwrite:
                self.count["다름(건너뜀)"] += 1
                self.notes.append(f"이미 있고 내용이 달라 건너뜀: {rel}")
                return
            if self.apply:
                bak = self.vault / "MI" / "보관" / TODAY / "이관-덮어쓰기" / rel
                bak.parent.mkdir(parents=True, exist_ok=True)
                shutil.copy2(dst, bak)
            self.count["덮어씀"] += 1
        else:
            self.count["새로"] += 1
        if self.apply:
            dst.parent.mkdir(parents=True, exist_ok=True)
            tmp = dst.with_name(dst.name + ".mi-tmp")
            tmp.write_bytes(data)
            tmp.replace(dst)

    def run(self):
        for rel, data in sorted(self.files.items()):
            self._write(rel, data)
        for rel, src in sorted(self.copies.items()):
            self._write(rel, src.read_bytes())


# ---------------------------------------------------------------- database
def open_db(src: Path) -> sqlite3.Connection:
    db = src / "data" / "mi_planner.db"
    if not db.exists():
        sys.exit(f"DB가 없습니다: {db}")
    con = sqlite3.connect(f"file:{db.as_posix()}?mode=ro", uri=True)
    con.row_factory = sqlite3.Row
    return con


def has_table(con, name) -> bool:
    return con.execute("select 1 from sqlite_master where type='table' and name=?", (name,)).fetchone() is not None


def cols(con, table) -> set[str]:
    return {r[1] for r in con.execute(f'pragma table_info("{table}")')}


def load_levels(con) -> tuple[list[dict], dict[int, str]]:
    """MI_Planner rank는 클수록 위, 플러그인 rank는 0이 맨 위."""
    if not has_table(con, "issue_levels"):
        lv = [{"key": k, "name": n, "icon": LEVEL_DEFAULT_STYLE[k][0], "color": LEVEL_DEFAULT_STYLE[k][1], "rank": i}
              for i, (n, k) in enumerate(LEVEL_KEYS.items())]
        return lv, {}
    rows = list(con.execute("select * from issue_levels order by rank desc, id"))
    levels, by_id, used = [], {}, set()
    for i, r in enumerate(rows):
        key = LEVEL_KEYS.get(r["label"], f"lv_{r['id']}")
        if key in used:
            key = f"lv_{r['id']}"
        used.add(key)
        icon, color = LEVEL_DEFAULT_STYLE.get(key, ("box", "orange"))
        levels.append({"key": key, "name": r["label"], "icon": icon, "color": color, "rank": i})
        by_id[r["id"]] = key
    return levels, by_id


def load_fields(con) -> tuple[list[dict], dict[str, dict]]:
    if not has_table(con, "task_fields"):
        return [], {}
    c = cols(con, "task_fields")
    out, meta = [], {}
    for r in con.execute("select * from task_fields order by id"):
        if r["builtin"] if "builtin" in c else r["key"] in ("priority", "requester", "due_date", "planned_date"):
            continue
        key = "f_" + re.sub(r"[^a-z0-9_-]", "_", str(r["key"]).lower())
        try:
            opts = json.loads(r["options"] or "[]")
        except json.JSONDecodeError:
            opts = []
        labels = [str(o.get("label", o.get("value"))) if isinstance(o, dict) else str(o) for o in opts]
        values = {str(o.get("value")): str(o.get("label", o.get("value"))) for o in opts if isinstance(o, dict)}
        typ = {"choice": "choice", "multi": "choice", "text": "text", "person": "text",
               "date": "date", "number": "number", "check": "checkbox"}.get(r["type"], "text")
        f = {"key": key, "name": r["label"], "type": typ, "list": r["type"] == "multi",
             "filter": bool(r["show_filter"]) if "show_filter" in c else True}
        if labels:
            f["options"] = labels
        out.append(f)
        meta[str(r["key"])] = {"key": key, "values": values, "list": r["type"] == "multi"}
    return out, meta


# ---------------------------------------------------------------- tasks
def build_issues(con, plan: Plan, level_by_id, field_meta, page_issue: dict[str, int], rep: dict):
    if not has_table(con, "tasks"):
        rep["이슈"] = 0
        return {}
    tc = cols(con, "tasks")
    order = {}
    if has_table(con, "structure_items"):
        for r in con.execute("select task_id, position from structure_items"):
            order[r["task_id"]] = r["position"]
    default_level = next((k for k in level_by_id.values()), "issue")
    if has_table(con, "issue_levels") and "is_default" in cols(con, "issue_levels"):
        d = con.execute("select id from issue_levels where is_default=1").fetchone()
        if d:
            default_level = level_by_id.get(d["id"], default_level)
    tasks = {r["id"]: r for r in con.execute("select * from tasks order by id")}
    # 형제 순서: structure_items.position이 있으면 그 순서, 없으면 번호 순
    for i, (k, r) in enumerate(tasks.items()):
        order.setdefault(k, 10_000 + i)
    ids = {}
    for n, r in tasks.items():
        props = {}
        if "props" in tc and r["props"]:
            try:
                props = json.loads(r["props"])
            except json.JSONDecodeError:
                props = {}
        g = lambda k: r[k] if k in tc else None  # noqa: E731
        status = g("status") if g("status") in STATUS else "todo"
        pri = PRIORITY.get(props.get("priority", g("priority") or 2), "normal")
        mark = g("mark") if g("mark") in ("star", "urgent") else ""
        level = level_by_id.get(g("level_id"), default_level) if g("level_id") is not None else default_level
        parent = g("parent_task_id")
        title = (g("title") or "").strip() or f"제목 없음 #{n}"
        pairs = [("mi_type", "issue"), ("mi_id", tid(n)), ("title", title), ("aliases", [title]),
                 ("level", level), ("parent", f"[[{tid(parent)}]]" if parent and parent in tasks else ""),
                 ("mi_order", order[n]), ("status", status), ("priority", pri), ("mark", mark),
                 ("planned", date_only(g("planned_date") or props.get("planned_date"))),
                 ("due", date_only(g("due_date") or props.get("due_date"))),
                 ("requester", g("requester") or props.get("requester") or ""), ("step", "")]
        for pk, pv in sorted(props.items()):
            if pk in ("priority", "requester", "due_date", "planned_date"):
                continue
            m = field_meta.get(pk)
            if not m:
                rep.setdefault("정의 없는 필드(보존)", set()).add(pk)
                pairs.append(("f_" + re.sub(r"[^a-z0-9_-]", "_", pk.lower()), pv if not isinstance(pv, dict) else json.dumps(pv, ensure_ascii=False)))
                continue
            vals = pv if isinstance(pv, list) else [pv]
            vals = [m["values"].get(str(x), str(x)) for x in vals if x not in (None, "")]
            pairs.append((m["key"], vals if m["list"] else (vals[0] if vals else "")))
        pairs += [("mi_source", f"mi_planner#{n}"),
                  ("created", iso(g("created_at"))), ("updated", iso(g("updated_at")))]
        memo = (g("note") or "").rstrip()
        memo = rewrite_images(memo, plan.src / "vault" / "files", f"이슈-{n}", plan)
        plan.text(f"MI/이슈/{tid(n)}.md", frontmatter(pairs) + (memo + "\n" if memo else ""))
        ids[n] = tid(n)
        if g("page_path"):
            page_issue[str(g("page_path")).replace("\\", "/").strip("/")] = n
    rep["이슈"] = len(ids)
    rep["_max_task"] = max(tasks) if tasks else 0
    return ids


# ---------------------------------------------------------------- markdown
def rewrite_images(md: str, files_dir: Path, prefix: str, plan: Plan) -> str:
    """![](files/x.png){width=..} → ![[MI/첨부/..|w]]. files/는 페이지 폴더부터 vault 루트까지 위로 찾는다."""
    root = (plan.src / "vault").resolve()
    start = files_dir.parent.resolve()
    bases = [start] + [p for p in start.parents if p == root or root in p.parents]

    def sub(m):
        alt, rel, attr = m.group(1), m.group(2), m.group(3) or ""
        src = next((b / rel for b in bases if (b / rel).is_file()), None)
        if src is None:
            plan.notes.append(f"이미지 없음(링크 유지): {prefix} → {rel}")
            return m.group(0)
        name = safe_name(f"{prefix}-{src.name}")
        plan.copy(f"MI/첨부/{name}", src)
        w = re.search(r"width=(\d+)", attr)
        return f"![[MI/첨부/{name}{'|' + w.group(1) if w else ''}]]"
    return IMG_OLD.sub(sub, md)


def convert_body(md: str, known: dict[int, str], rep: dict) -> str:
    out = []
    for line in md.replace("\r\n", "\n").split("\n"):
        m = TASK_TAIL.search(line)
        if m:
            n = int(m.group(1))
            if n in known:
                line = line[:m.start()] + f" [[{known[n]}]]"
                rep["연결 줄"] = rep.get("연결 줄", 0) + 1
            else:
                rep.setdefault("없는 할일을 가리키는 줄", 0)
                rep["없는 할일을 가리키는 줄"] += 1
        out.append(line)
    return "\n".join(out)


def page_meta(folder: Path) -> dict:
    p = folder / "_page.json"
    if not p.exists():
        return {}
    try:
        return json.loads(p.read_text(encoding="utf-8"))
    except (json.JSONDecodeError, UnicodeDecodeError):
        return {}


def page_body(folder: Path) -> str:
    for name in ("index.md",):
        p = folder / name
        if p.exists():
            return p.read_text(encoding="utf-8")
    return ""


# ---------------------------------------------------------------- journal
def build_journal(src_vault: Path, plan: Plan, known, rep):
    days: dict[str, list[str]] = {}
    for idx in sorted(src_vault.glob("일지/**/index.md")):
        meta = page_meta(idx.parent)
        if meta and meta.get("type") not in ("journal", None):
            continue
        cur = None
        text = idx.read_text(encoding="utf-8")
        text = rewrite_images(text, idx.parent / "files", f"일지-{idx.parent.name}", plan)
        for line in text.replace("\r\n", "\n").split("\n"):
            h = DAY_HEAD.match(line)
            if h:
                cur = h.group(1)
                days.setdefault(cur, [])
                continue
            if cur:
                days[cur].append(line)
    n = 0
    for d, lines in sorted(days.items()):
        while lines and not lines[-1].strip():
            lines.pop()
        while lines and not lines[0].strip():
            lines.pop(0)
        if not lines:
            continue
        body = convert_body("\n".join(lines), known, rep)
        fm = frontmatter([("mi_type", "journal"), ("mi_id", f"jr/{d}")])
        plan.text(f"MI/일지/{d[:4]}/{d}.md", fm + body + "\n")
        n += 1
    rep["일지 날짜"] = n


# ---------------------------------------------------------------- notes
def table_body(body: str, key: str) -> str:
    """Preserve prose and existing fences. Lift Markdown table ranges into Excel v1."""
    lines = body.splitlines(keepends=True)
    out: list[str] = []
    fence = ""
    i = 0
    while i < len(lines):
        line = lines[i]
        marker = re.match(r"^ {0,3}(`{3,}|~{3,})", line)
        if marker:
            token = marker.group(1)
            if not fence:
                fence = token
            elif token.startswith(fence):
                fence = ""
        if (fence or "|" not in line or i + 1 == len(lines)
                or not re.fullmatch(r"\s*\|?\s*:?-+:?\s*(?:\|\s*:?-+:?\s*)*\|?\s*", lines[i + 1])):
            out.append(line)
            i += 1
            continue
        start = i
        data = [line]
        i += 2
        while i < len(lines) and "|" in lines[i]:
            data.append(lines[i])
            i += 1
        grid = [[v.strip().replace(r"\|", "|") for v in re.split(r"(?<!\\)\|", row.strip().strip("|"))]
                for row in data]
        width = max(map(len, grid))
        if width > 60 or len(grid) > 1000 or width * len(grid) > 20000:
            out.extend(lines[start:i])
            continue
        rows = []
        for n, values in enumerate(grid):
            cells = []
            for text in values:
                kind = "number" if re.fullmatch(r"-?(?:0|[1-9]\d*)(?:\.\d+)?", text) else "text"
                cells.append({"displayText": text, "value": {"type": kind, "raw": text}} if text else None)
            rows.append({"id": f"r{n}", "cells": cells + [None] * (width - len(cells))})
        ident = hashlib.sha256(f"{key}:{start}".encode()).hexdigest()[:20]
        table = {"version": 1, "id": f"t{ident}", "columns": [f"c{n}" for n in range(width)], "rows": rows}
        out.append("```mi-excel-table\n" + json.dumps(table, ensure_ascii=False) + "\n```\n")
    return "".join(out)


def build_evaluations(con: sqlite3.Connection, plan: Plan, rep: dict):
    if not has_table(con, "evaluations"):
        rep["평가 테이블 없음"] = 0
        return
    board = {"version": 1}
    for name in ("evaluations", "eval_templates", "eval_equipment", "eval_lots",
                 "eval_wafers", "eval_cells", "eval_stage_log"):
        if not has_table(con, name):
            sys.exit(f"불완전한 평가 DB: {name} 없음")
        rows = []
        for raw in con.execute(f"SELECT * FROM {name}"):
            row = dict(raw)
            for field in ("stages", "fields", "field_values"):
                if field in row and isinstance(row[field], str):
                    row[field] = json.loads(row[field])
            if name in ("eval_equipment", "eval_lots"):
                row.setdefault("status", "active")
                row.setdefault("note", None)
            rows.append(row)
        board[name] = rows
    plan.text("MI/평가/evaluations.json", json.dumps(board, ensure_ascii=False, indent=2) + "\n")
    rep["평가"] = len(board["evaluations"])


def build_notes(src_vault: Path, plan: Plan, known, page_issue, rep, pages_v2=False):
    tree: dict[str, int] = {}
    seq = [0]
    skipped = []
    extra: list[tuple] = []

    def archive_page(folder: Path, src_key: str, typ: str, dest: str, order: int):
        if pages_v2 and typ in ("html", "table"):
            extra.append((folder, src_key, typ, dest, order))
        else:
            skipped.append(f"{src_key} ({typ})")
        arch = f"MI/보관/mi_planner/페이지/{src_key}"
        for f in folder.rglob("*"):
            if f.is_file():
                plan.copy(f"{arch}/{f.relative_to(folder).as_posix()}", f)

    def add_folder(path: str, order: int) -> str:
        while path in tree:
            path += " (2)"
        tree[path] = order
        return path

    def walk(folder: Path, rel_parts: list[str], dest_dir: str):
        kids = [p for p in folder.iterdir() if p.is_dir() and not p.name.startswith(".") and p.name != "files"]
        kids.sort(key=lambda p: (page_meta(p).get("order", 9999), p.name))
        for i, child in enumerate(kids):
            meta = page_meta(child)
            typ = meta.get("type", "note")
            title = safe_name(meta.get("title") or child.name)
            child_rel = rel_parts + [child.name]
            src_key = "/".join(child_rel)
            if typ != "note":
                archive_page(child, src_key, typ, dest_dir, i)
                continue
            grand = [p for p in child.iterdir() if p.is_dir() and p.name != "files" and not p.name.startswith(".")]
            body = page_body(child)
            folder_path = f"{dest_dir}/{title}"
            if grand:
                folder_path = add_folder(folder_path, i)
            note_path = f"{folder_path}/{title}.md" if grand else f"{dest_dir}/{title}.md"
            if body.strip() or not grand:
                seq[0] += 1
                body = rewrite_images(body, child / "files", safe_name("-".join(child_rel)), plan)
                body = convert_body(body, known, rep)
                pairs = [("mi_type", "note"), ("mi_id", f"N-{seq[0]:04d}"), ("mi_order", 0 if grand else i)]
                issue = meta.get("task_id") or page_issue.get(src_key)
                if issue and int(issue) in known:
                    pairs.append(("mi_issue", known[int(issue)]))
                pairs += [("tags", ["mi"]), ("mi_source", f"mi_planner:{src_key}"),
                          ("created", iso(meta.get("created"))), ("updated", iso(meta.get("updated")))]
                plan.text(plan.unique(note_path), frontmatter(pairs) + body.rstrip("\n") + "\n")
            if grand:
                walk(child, child_rel, folder_path)

    tops = [p for p in src_vault.iterdir() if p.is_dir() and not p.name.startswith(".") and p.name not in ("일지", "files")]
    tops.sort(key=lambda p: (page_meta(p).get("order", 9999), p.name))
    for i, top in enumerate(tops):
        meta = page_meta(top)
        typ = meta.get("type", "note")
        if typ != "note":
            archive_page(top, top.name, typ, "MI/노트", i)
            continue
        title = safe_name(meta.get("title") or top.name)
        dest = add_folder(f"MI/노트/{title}", i)
        body = page_body(top)
        if body.strip():
            seq[0] += 1
            body = convert_body(rewrite_images(body, top / "files", safe_name(top.name), plan), known, rep)
            plan.text(f"{dest}/{title}.md", frontmatter([
                ("mi_type", "note"), ("mi_id", f"N-{seq[0]:04d}"), ("mi_order", 0), ("tags", ["mi"]),
                ("mi_source", f"mi_planner:{top.name}")]) + body.rstrip("\n") + "\n")
        walk(top, [top.name], dest)
    # Keep IDs of every ordinary note stable when options are toggled.
    for folder, key, typ, dest, order in extra:
        meta = page_meta(folder)
        title = safe_name(meta.get("title") or folder.name)
        seq[0] += 1
        pairs = [("mi_type", "note"), ("mi_id", f"N-{seq[0]:04d}"), ("mi_order", order),
                 ("tags", ["mi"]), ("mi_source", f"mi_planner:{key}")]
        issue = meta.get("task_id") or page_issue.get(key)
        if issue and int(issue) in known:
            pairs.append(("mi_issue", known[int(issue)]))
        if typ == "html":
            pairs.append(("mi_page", "html"))
            index = folder / "index.html"
            body = index.read_text(encoding="utf-8") if index.is_file() else ""
        else:
            body = table_body(rewrite_images(page_body(folder), folder / "files", safe_name(key), plan), key)
        plan.text(plan.unique(f"{dest}/{title}.md"), frontmatter(pairs) + body)
    rep["노트"] = seq[0]
    rep["노트 폴더"] = len(tree)
    if skipped:
        rep["노트가 아니라 보관만 한 페이지"] = skipped
    return tree, seq[0]


# ---------------------------------------------------------------- main
def merge_json(vault: Path, rel: str, new: dict, keys_replace: list[str]) -> str:
    cur = {}
    p = vault / rel
    if p.exists():
        try:
            cur = json.loads(p.read_text(encoding="utf-8"))
        except json.JSONDecodeError:
            cur = {}
    for k, v in new.items():
        if k in keys_replace or k not in cur:
            cur[k] = v
        elif isinstance(cur[k], dict) and isinstance(v, dict):
            cur[k] = {**cur[k], **v}
        elif isinstance(cur[k], int) and isinstance(v, int):
            cur[k] = max(cur[k], v)
    return json.dumps(cur, ensure_ascii=False, indent=2) + "\n"


def main():
    ap = argparse.ArgumentParser(description="MI_Planner → Obsidian 볼트 이관(구조·할일·일지·노트)")
    ap.add_argument("--src", required=True, help="MI_Planner 폴더 (data/mi_planner.db와 vault/가 있는 곳)")
    ap.add_argument("--vault", required=True, help="Obsidian 볼트 폴더 (MI/가 생길 곳)")
    ap.add_argument("--apply", action="store_true", help="실제로 쓴다. 없으면 미리보기만")
    ap.add_argument("--overwrite", action="store_true", help="내용이 다른 기존 파일도 덮어씀(원본은 MI/보관/에)")
    ap.add_argument("--pages-v2", action="store_true", help="HTML·표 페이지를 노트로도 가져오기")
    ap.add_argument("--evals", action="store_true", help="평가 현황판 가져오기")
    a = ap.parse_args()
    src, vault = Path(a.src).resolve(), Path(a.vault).resolve()
    if not (src / "vault").is_dir():
        sys.exit(f"MI_Planner vault 폴더가 없습니다: {src / 'vault'}")
    if not vault.is_dir():
        sys.exit(f"볼트 폴더가 없습니다: {vault}")
    if vault == src or src in vault.parents:
        sys.exit("볼트를 MI_Planner 폴더 안에 둘 수 없습니다.")

    plan = Plan(vault, a.apply, a.overwrite)
    plan.src = src
    rep: dict = {}
    con = open_db(src)
    if has_table(con, "schema_migrations"):
        n, last = con.execute("select count(*), max(name) from schema_migrations").fetchone()
        rep["MI_Planner DB 마이그레이션"] = f"{n}개 (마지막 {last})"

    levels, level_by_id = load_levels(con)
    fields, field_meta = load_fields(con)
    page_issue: dict[str, int] = {}
    known = build_issues(con, plan, level_by_id, field_meta, page_issue, rep)
    build_journal(src / "vault", plan, known, rep)
    tree, nmax = build_notes(src / "vault", plan, known, page_issue, rep, a.pages_v2)
    if a.evals:
        build_evaluations(con, plan, rep)

    if has_table(con, "structure_nodes"):
        groups = con.execute("select count(*) from structure_nodes").fetchone()[0]
        if groups:
            rep["자유 배치 묶음(그룹) — 이슈가 아니라 옮기지 않음"] = groups
    plan.text("MI/.mi/structure.json",
              merge_json(vault, "MI/.mi/structure.json", {"levels": levels, "fields": fields}, ["levels", "fields"]))
    plan.text("MI/.mi/tree.json", merge_json(vault, "MI/.mi/tree.json", tree, []))
    plan.text("MI/.mi/ids.json", merge_json(vault, "MI/.mi/ids.json", {"T": rep.pop("_max_task", 0), "N": nmax}, []))
    # 이관 안 하는 정형 데이터는 원본 DB 사본으로 보관
    plan.copy("MI/보관/mi_planner/mi_planner.db", src / "data" / "mi_planner.db")
    plan.run()

    print(("적용" if a.apply else "미리보기 (--apply를 붙이면 씁니다)") + f" · 원본 {src} → 볼트 {vault}")
    for k, v in rep.items():
        if isinstance(v, (list, set)):
            print(f"- {k}: {len(v)}")
            for x in sorted(v)[:30]:
                print(f"    · {x}")
        else:
            print(f"- {k}: {v}")
    print("- 파일: " + ", ".join(f"{k} {v}" for k, v in plan.count.items()))
    for n in plan.notes[:50]:
        print(f"  ! {n}")
    if len(plan.notes) > 50:
        print(f"  ! … 외 {len(plan.notes) - 50}건")
    if not a.apply:
        print("미리보기라 아무것도 쓰지 않았습니다.")


if __name__ == "__main__":
    main()
