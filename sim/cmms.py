# -*- coding: utf-8 -*-
# SPDX-License-Identifier: CC-BY-NC-4.0
# Copyright (c) 2026 안윤준 (An Yoon Joon) <https://github.com/YoonJoonAn>
# CC BY-NC 4.0: 출처(저작자·원본 주소·라이선스)를 표시하면 복사·수정·공유할 수 있으나 상업적 이용은 금지됩니다.
# 원본: https://github.com/YoonJoonAn/mes-cmms-agent-edu · 자세한 내용: LICENSE, NOTICE.md
"""설비보전(CMMS) 규칙. 수집한 PLC 데이터를 보고 작업 오더를 자동으로 만든다.

규칙 1  예방보전(PM): 누적 타점 수가 기준(PM_LIMIT)에 도달하면 '전극 교체' 오더를 만든다.
규칙 2  이상 징후(CHECK): 전류 흔들림이 기준을 연속으로 넘으면 '전극 상태 점검' 오더를 제안한다.
          (고장 나기 전에 미리 잡는 예지보전의 아주 단순한 형태)

같은 종류의 오더가 이미 열려 있으면 또 만들지 않는다. (중복 오더 방지)
"""
import datetime

from . import db, settings


def _open_exists(conn, kind):
    return conn.execute("SELECT 1 FROM work_order WHERE kind=? AND status='대기'", (kind,)).fetchone() is not None


def _recently_closed(conn, kind):
    row = conn.execute("SELECT MAX(completed_at) FROM work_order WHERE kind=? AND status!='대기'", (kind,)).fetchone()[0]
    if not row:
        return False
    age = (datetime.datetime.now() - datetime.datetime.fromisoformat(row)).total_seconds()
    return age < settings.CHECK_COOLDOWN_SEC


def _create(conn, kind, title, reason):
    conn.execute(
        "INSERT INTO work_order (created_at, kind, equipment, title, reason) VALUES (?,?,?,?,?)",
        (db.now_iso(), kind, settings.EQUIPMENT, title, reason))
    conn.execute("INSERT INTO conn_log VALUES (?,?,?)", (db.now_iso(), "WORK_ORDER", "%s: %s" % (title, reason)))
    print("[CMMS] 작업 오더 생성: %s (%s)" % (title, reason), flush=True)


def evaluate(conn, count, streak, jitter):
    """수집할 때마다 호출된다. 규칙을 검사해서 필요하면 오더를 만든다."""
    pm_open = _open_exists(conn, "PM")
    if count >= settings.PM_LIMIT and not pm_open:
        _create(conn, "PM", "전극 교체 (예방보전)",
                "누적 타점 %d회가 기준 %d회에 도달" % (count, settings.PM_LIMIT))
        pm_open = True
    if (streak >= settings.JITTER_STREAK and not pm_open
            and not _open_exists(conn, "CHECK") and not _recently_closed(conn, "CHECK")):
        _create(conn, "CHECK", "전극 상태 점검 (이상 징후)",
                "전류 흔들림 %.2f kA가 기준 %.2f kA를 %d초 연속 넘음" % (jitter, settings.JITTER_LIMIT, streak))


def complete(conn, order_id, machine):
    """정비 기사가 작업 오더를 완료 처리한다. 전극 교체(PM)를 끝내면 타점 카운터가 0으로 돌아간다."""
    row = conn.execute("SELECT kind, status FROM work_order WHERE id=?", (order_id,)).fetchone()
    if not row or row[1] != "대기":
        return False
    now = db.now_iso()
    conn.execute("UPDATE work_order SET status='완료', completed_at=? WHERE id=?", (now, order_id))
    if row[0] == "PM":
        machine.reset_count(0)
        conn.execute(
            "UPDATE work_order SET status='완료', completed_at=?, reason=reason||' (전극 교체로 종결)' "
            "WHERE kind='CHECK' AND status='대기'", (now,))
    conn.execute("INSERT INTO conn_log VALUES (?,?,?)", (now, "WORK_ORDER_DONE", "오더 %s 완료" % order_id))
    conn.commit()
    return True


def reset_demo(conn, machine):
    """데모를 처음 상태로 되돌린다: 타점 수를 시작값으로, 오더 목록 비우기."""
    machine.reset_count(settings.START_COUNT)
    conn.execute("DELETE FROM work_order")
    conn.commit()
