"""Run with python -X utf8 qa/migrate_m2.py <MI_Planner migrations folder>."""
import json
import shutil
import sqlite3
import subprocess
import sys
import tempfile
from pathlib import Path

root = Path(__file__).resolve().parents[1]
migrations = Path(sys.argv[1])
with tempfile.TemporaryDirectory(dir=root / "qa/.tmp") as tmp:
    src = Path(tmp) / "src"
    shutil.copytree(root / "qa/fixtures/mi_planner_src", src)
    db = src / "data/mi_planner.db"
    conn = sqlite3.connect(db)
    for prefix in ("006", "007", "011"):
        conn.executescript(next(migrations.glob(prefix + "_*.sql")).read_text(encoding="utf-8"))
    conn.executescript("""
        INSERT INTO evaluations (id,name,stages,fields)
            SELECT 1,'합성 비교',stages,fields FROM eval_templates LIMIT 1;
        INSERT INTO eval_equipment(id,evaluation_id,name,status) VALUES (2,1,'E-01','hold');
        INSERT INTO eval_lots(id,evaluation_id,lot_no) VALUES (3,1,'S-01');
        INSERT INTO eval_wafers(id,evaluation_id,lot_id,wafer_no) VALUES (4,1,3,'01');
        INSERT INTO eval_cells(id,evaluation_id,equipment_id,wafer_id,stage_key,field_values)
            VALUES (5,1,2,4,'review_wait','{"scan_time":3}');
        INSERT INTO eval_stage_log(id,cell_id,to_stage,at) VALUES (6,5,'review_wait','2026-12-15T00:00:00Z');
    """)
    conn.close()
    original = db.read_bytes()
    for enabled in (False, True):
        out = Path(tmp) / str(enabled)
        out.mkdir()
        args = [sys.executable, "-X", "utf8", str(root / "tools/migrate/mi_planner_to_obsidian.py"),
                "--src", str(src), "--vault", str(out)]
        if enabled:
            args.extend(["--evals", "--pages-v2"])
        subprocess.run(args, check=True, stdout=subprocess.PIPE)
        assert not list(out.iterdir())
        args.append("--apply")
        subprocess.run(args, check=True, stdout=subprocess.PIPE)
        assert "새로 0, 같음" in subprocess.check_output(args, encoding="utf-8")
        board = out / "MI/평가/evaluations.json"
        assert board.exists() == enabled
        assert (out / "MI/노트/요약 표.md").exists() == enabled
        assert db.read_bytes() == original
        if enabled:
            data = json.loads(board.read_text(encoding="utf-8"))
            assert data["eval_equipment"][0]["status"] == "hold"
            assert data["eval_lots"][0]["note"] is None
            assert data["eval_cells"][0]["field_values"]["scan_time"] == 3
            assert data["eval_cells"][0]["wafer_id"] == data["eval_wafers"][0]["id"]
            assert data["eval_templates"][0]["stages"] == data["evaluations"][0]["stages"]
            assert data["eval_stage_log"][0]["to_stage"] == "review_wait"
            # Feed the actual Python output into the native view's parser and list model.
            consumer = Path(tmp) / "read-board.cjs"
            subprocess.run(["node", "node_modules/esbuild/bin/esbuild", "src/core/eval/evalData.ts",
                            "--bundle", "--platform=node", "--outfile=" + str(consumer)],
                           cwd=root / "plugin", check=True)
            subprocess.run(["node", "-e", """
                const {parseEvaluations, evaluationApi} = require(process.argv[1]);
                const db = parseEvaluations(require('fs').readFileSync(process.argv[2], 'utf8'));
                const [entry] = evaluationApi(db, () => {}).evaluations();
                require('node:assert/strict').deepEqual(
                  [entry.equipment_count, entry.lot_count, entry.wafer_count, entry.cell_count], [1,1,1,1]);
            """, str(consumer), str(board)], check=True)
            board.write_text("{}", encoding="utf-8")
            assert "다름(건너뜀) 1" in subprocess.check_output(args, encoding="utf-8")
            assert board.read_text(encoding="utf-8") == "{}"
print("M2 synthetic SQLite x7, opt-in, preview, retry, conflict, source hashes OK")
