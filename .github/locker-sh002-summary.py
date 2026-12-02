import json
from pathlib import Path
import re

state = Path("/etc/emqx/fitbest-sh002-pilot")
results = sorted(state.glob("box-list-*.json"), key=lambda p: p.stat().st_mtime)
latest = json.loads(results[-1].read_text(encoding="utf-8"))
data = latest["data"]
if isinstance(data, str):
    data = json.loads(data)
assert latest["code"] == 0 and isinstance(data, list)
fields = sorted({key for row in data if isinstance(row, dict)
                 for key in row if re.fullmatch("[A-Za-z][A-Za-z0-9_]{0,39}", key)})
print("Actual box-list field names:", ", ".join(fields))
print("Number of top-level rows:", len(data))
