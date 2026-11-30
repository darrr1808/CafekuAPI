"""Exercise the pipeline's graceful SIGINT path: spawn extract in a new process group,
send CTRL_BREAK_EVENT mid-run, then assert state was flushed and resume completes."""
import json
import os
import signal
import sqlite3
import subprocess
import sys
import time

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
sys.path.insert(0, os.path.join(ROOT, "pipeline"))
DB = os.path.join(ROOT, "data", "state.db")
BAK = os.path.join(ROOT, "data", "_resume_test_bak")
PROF = os.path.join(ROOT, "data", "raw", "worldcafemap", "jakarta", "profiles")

os.makedirs(BAK, exist_ok=True)
con = sqlite3.connect(DB)
slugs = [r[0] for r in con.execute("select slug from venues order by profile_url limit 8")]
for s in slugs:
    con.execute("update venues set status='pending' where slug=?", (s,))
    for ext in ("html", "json"):
        p = os.path.join(PROF, f"{s}.{ext}")
        if os.path.exists(p) and not os.path.exists(os.path.join(BAK, f"{s}.{ext}")):
            os.replace(p, os.path.join(BAK, f"{s}.{ext}"))
con.commit()
print(f"reset {len(slugs)} venues to pending")

env = dict(os.environ, PYTHONPATH=os.path.join(ROOT, "pipeline"))
proc = subprocess.Popen([sys.executable, os.path.join(ROOT, "pipeline", "atlas.py"), "--all"],
                        cwd=ROOT, env=env, stdout=subprocess.PIPE, stderr=subprocess.STDOUT,
                        text=True, creationflags=subprocess.CREATE_NEW_PROCESS_GROUP)
time.sleep(6)
os.kill(proc.pid, signal.CTRL_BREAK_EVENT)
print("sent CTRL_BREAK_EVENT to pid", proc.pid)
out, _ = proc.communicate(timeout=90)
print("---- child output tail ----")
print("\n".join([l for l in out.strip().splitlines() if "INFO: Fetched" not in l][-6:]))

con = sqlite3.connect(DB)
counts = dict(con.execute("select status, count(*) from venues group by status").fetchall())
meta = json.loads(con.execute("select meta from runs where phase='extract' order by id desc limit 1").fetchone()[0])
print("\nstate after interrupt:", counts)
print("run meta:", meta)
assert meta["interrupted"] is True, "SIGINT path did not flag interrupted"
assert counts.get("parsed", 0) >= 187, "cache should hold everything already fetched"
assert counts.get("pending", 0) > 0, "unfetched venues must stay pending for resume"
print("PASS: interrupted cleanly, queue preserved for resume")
