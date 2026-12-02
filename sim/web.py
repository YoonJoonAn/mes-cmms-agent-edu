# -*- coding: utf-8 -*-
# SPDX-License-Identifier: CC-BY-NC-4.0
# Copyright (c) 2026 안윤준 (An Yoon Joon) <https://github.com/YoonJoonAn>
# CC BY-NC 4.0: 출처(저작자·원본 주소·라이선스)를 표시하면 복사·수정·공유할 수 있으나 상업적 이용은 금지됩니다.
# 원본: https://github.com/YoonJoonAn/mes-cmms-agent-edu · 자세한 내용: LICENSE, NOTICE.md
"""웹 서버. index.html 을 보여 주고, 화면이 쓰는 데이터(JSON)를 내준다. PLC와는 직접 통신하지 않는다.

  GET  /                          교육용 화면(index.html)
  GET  /api/live                  최신 값, 최근 3분 그래프 데이터, 작업 오더 목록
  POST /api/orders/<번호>/complete 작업 오더 완료 처리 (전극 교체를 끝낸 것으로 간주)
  POST /api/demo/reset            데모를 처음 상태로 되돌림
"""
import datetime
import json
import re
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer

from . import cmms, db, settings

STATE_NAMES = {0: "정지", 1: "가동", 2: "고장"}
SERIES = ("용접전류", "전류흔들림", "누적타점")


def api_live():
    conn = db.connect()
    try:
        last = conn.execute("SELECT MAX(ts) FROM reading").fetchone()[0]
        out = {
            "has_data": last is not None,
            "equipment": settings.EQUIPMENT,
            "pm_limit": settings.PM_LIMIT,
            "jitter_limit": settings.JITTER_LIMIT,
            "age": None, "latest": {}, "history": {}, "orders": [],
        }
        if last:
            out["age"] = (datetime.datetime.now() - datetime.datetime.fromisoformat(last)).total_seconds()
            fresh = (datetime.datetime.now() - datetime.timedelta(seconds=5)).isoformat(timespec="milliseconds")
            for name in ("용접전류", "누적타점", "설비상태", "전류흔들림"):
                sql, args = "SELECT value FROM reading WHERE name=? AND quality='OK'", [name]
                if name == "전류흔들림":        # 전극 교체 직후처럼 새로 계산되지 않는 동안에는 옛 값을 보여 주지 않는다
                    sql, args = sql + " AND ts>=?", args + [fresh]
                row = conn.execute(sql + " ORDER BY id DESC LIMIT 1", args).fetchone()
                out["latest"][name] = row[0] if row else None
            st = out["latest"].get("설비상태")
            out["latest"]["상태이름"] = STATE_NAMES.get(int(st), "?") if st is not None else "?"
            since = (datetime.datetime.now() - datetime.timedelta(seconds=180)).isoformat(timespec="milliseconds")
            for name in SERIES:
                rows = conn.execute(
                    "SELECT ts, value, quality FROM reading WHERE name=? AND ts>=? ORDER BY id", (name, since)).fetchall()
                out["history"][name] = [list(r) for r in rows]
        out["orders"] = [
            dict(zip(("id", "created_at", "kind", "equipment", "title", "reason", "status", "completed_at"), r))
            for r in conn.execute(
                "SELECT id, created_at, kind, equipment, title, reason, status, completed_at "
                "FROM work_order ORDER BY id DESC LIMIT 8")]
        return out
    finally:
        conn.close()


def make_handler(machine):
    class Handler(BaseHTTPRequestHandler):
        def log_message(self, *args):
            pass

        def _send(self, body, ctype, status=200):
            data = body if isinstance(body, bytes) else body.encode("utf-8")
            self.send_response(status)
            self.send_header("Content-Type", ctype + "; charset=utf-8")
            self.send_header("Content-Length", str(len(data)))
            self.send_header("Cache-Control", "no-store")
            self.end_headers()
            self.wfile.write(data)

        def _json(self, obj, status=200):
            self._send(json.dumps(obj, ensure_ascii=False), "application/json", status)

        def do_GET(self):
            path = self.path.split("?")[0]
            if path in ("/", "/index.html"):
                try:
                    with open(settings.INDEX_HTML, "rb") as f:
                        self._send(f.read(), "text/html")
                except OSError:
                    self._send("index.html 을 찾을 수 없습니다.", "text/plain", 404)
            elif path in ("/quiz_bank.js", "/quiz_db.js"):
                try:
                    with open(settings.INDEX_HTML.replace("index.html", path[1:]), "rb") as f:
                        self._send(f.read(), "application/javascript")
                except OSError:
                    self._send(path[1:] + " 를 찾을 수 없습니다.", "text/plain", 404)
            elif path == "/api/live":
                self._json(api_live())
            else:
                self._send("not found", "text/plain", 404)

        def do_POST(self):
            path = self.path.split("?")[0]
            conn = db.connect()
            try:
                m = re.fullmatch(r"/api/orders/(\d+)/complete", path)
                if m:
                    self._json({"ok": cmms.complete(conn, int(m.group(1)), machine)})
                elif path == "/api/demo/reset":
                    cmms.reset_demo(conn, machine)
                    self._json({"ok": True})
                else:
                    self._send("not found", "text/plain", 404)
            finally:
                conn.close()

    return Handler


def make_server(machine):
    return ThreadingHTTPServer((settings.WEB_HOST, settings.WEB_PORT), make_handler(machine))
