"""Arayüzde gösterilen rapor SQL'leri (js/pages/admin.js) ile backend'in çalıştırdığı SQL'ler (backend/reports.py)
birebir aynı mı? Veritabanı gerektirmez.
    backend\\.venv\\Scripts\\python backend\\tests\\test_reports_sync.py
"""
import re
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
sys.path.insert(0, str(ROOT / 'backend'))
from reports import REPORTS  # noqa: E402

src = (ROOT / 'js' / 'pages' / 'admin.js').read_text(encoding='utf-8')
ui_sql = re.findall(r"sql: `(.*?)`,", src, re.S)
ui_bind = [re.findall(r"'(\w+)'", b) for b in re.findall(r"bind: \[(.*?)\]", src)]

ok = len(ui_sql) == len(REPORTS)
for n, d in REPORTS.items():
    same_sql = ui_sql[n - 1] == d['sql']
    same_bind = ui_bind[n - 1] == d['bind']
    ok &= same_sql and same_bind
    print(f"rapor {n}: SQL {'aynı' if same_sql else 'FARKLI'}, bind {'aynı' if same_bind else 'FARKLI'}")
print('ok' if ok else 'FAIL')
sys.exit(0 if ok else 1)
