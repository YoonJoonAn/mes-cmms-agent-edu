# -*- coding: utf-8 -*-
# SPDX-License-Identifier: CC-BY-NC-4.0
# Copyright (c) 2026 안윤준 (An Yoon Joon) <https://github.com/YoonJoonAn>
# CC BY-NC 4.0: 출처(저작자·원본 주소·라이선스)를 표시하면 복사·수정·공유할 수 있으나 상업적 이용은 금지됩니다.
# 원본: https://github.com/YoonJoonAn/mes-cmms-agent-edu · 자세한 내용: LICENSE, NOTICE.md
"""데이터베이스(SQLite). 여러 스레드가 각자 연결을 열어서 쓴다."""
import datetime
import os
import sqlite3

from . import settings

SCHEMA = """
CREATE TABLE IF NOT EXISTS tag_map (          -- 주소표: 숫자의 의미를 정하는 표
    area TEXT NOT NULL, addr INTEGER NOT NULL,
    name TEXT NOT NULL, dtype TEXT NOT NULL,  -- u16(정수) / bit(켜짐꺼짐)
    scale REAL NOT NULL DEFAULT 1, unit TEXT DEFAULT '',
    min_ok REAL, max_ok REAL,                 -- 정상 범위 (벗어나면 의심)
    PRIMARY KEY (area, addr)
);
CREATE TABLE IF NOT EXISTS raw_reading (      -- 원본: 받은 그대로 (고치지 않음)
    id INTEGER PRIMARY KEY AUTOINCREMENT, ts TEXT NOT NULL,
    area TEXT NOT NULL, addr INTEGER NOT NULL, raw INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS reading (          -- 가공본: 화면이 쓰는 데이터
    id INTEGER PRIMARY KEY AUTOINCREMENT, ts TEXT NOT NULL,
    name TEXT NOT NULL, value REAL NOT NULL, unit TEXT, quality TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS work_order (       -- CMMS 작업 오더
    id INTEGER PRIMARY KEY AUTOINCREMENT, created_at TEXT NOT NULL,
    kind TEXT NOT NULL,                       -- PM(예방보전) / CHECK(이상 징후 점검)
    equipment TEXT NOT NULL, title TEXT NOT NULL, reason TEXT NOT NULL,
    status TEXT NOT NULL DEFAULT '대기', completed_at TEXT
);
CREATE TABLE IF NOT EXISTS conn_log (ts TEXT, event TEXT, detail TEXT);
CREATE INDEX IF NOT EXISTS ix_reading_name_id ON reading(name, id);
"""


def now_iso():
    return datetime.datetime.now().isoformat(timespec="milliseconds")


def connect():
    conn = sqlite3.connect(settings.DB_PATH, timeout=10)
    conn.execute("PRAGMA busy_timeout=10000")
    return conn


def init_db():
    """실행할 때마다 깨끗한 데이터로 시작한다."""
    os.makedirs(settings.DATA_DIR, exist_ok=True)
    for suffix in ("", "-wal", "-shm"):
        try:
            os.remove(settings.DB_PATH + suffix)
        except FileNotFoundError:
            pass
    conn = connect()
    conn.execute("PRAGMA journal_mode=WAL")
    conn.executescript(SCHEMA)
    conn.commit()
    conn.close()
