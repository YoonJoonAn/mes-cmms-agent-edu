# -*- coding: utf-8 -*-
# SPDX-License-Identifier: CC-BY-NC-4.0
# Copyright (c) 2026 안윤준 (An Yoon Joon) <https://github.com/YoonJoonAn>
# CC BY-NC 4.0: 출처(저작자·원본 주소·라이선스)를 표시하면 복사·수정·공유할 수 있으나 상업적 이용은 금지됩니다.
# 원본: https://github.com/YoonJoonAn/mes-cmms-agent-edu · 자세한 내용: LICENSE, NOTICE.md
"""수집 프로그램(데몬). PLC에서 값을 주기적으로 읽어 DB에 저장하고, 설비보전 규칙을 검사한다.

흐름
  1) PLC에서 읽기(읽기 전용)            -> 받은 그대로 raw_reading 에 저장   [원본]
  2) 주소표(tag_map)로 해석·변환·검증   -> reading 에 저장                 [가공본]
  3) 가공본에서 파생 값(전류 흔들림) 계산 -> reading 에 저장
  4) CMMS 규칙 검사                     -> 필요하면 작업 오더 생성

현장 문제 대응: 연결 끊김은 자동 재연결하고 기록한다. 정상 범위를 벗어난 값은 지우지 않고 표시만 한다.
"""
import socket
import statistics
import struct
import threading
import time
from collections import deque

from . import cmms, db, settings

TAGS = [
    # area, addr, 이름,        형식, 배율, 단위, 최소, 최대
    ("D", 100, "용접전류", "u16", 0.01, "kA", 0, 13.5),
    ("D", 101, "누적타점", "u16", 1,    "회", 0, 65535),
    ("D", 102, "설비상태", "u16", 1,    "",   0, 2),
    ("M", 0,   "가동중",   "bit", 1,    "",   0, 1),
    ("M", 1,   "고장",     "bit", 1,    "",   0, 1),
]


class ModbusError(Exception):
    pass


class ModbusClient:
    """Modbus TCP 읽기 전용 클라이언트(표준 라이브러리만 사용)."""

    def __init__(self, host, port, unit):
        self.host, self.port, self.unit, self.tid, self.sock = host, port, unit, 0, None

    def connect(self):
        self.sock = socket.create_connection((self.host, self.port), timeout=2)
        self.sock.settimeout(2)

    def close(self):
        if self.sock:
            try:
                self.sock.close()
            finally:
                self.sock = None

    def _recv(self, n):
        buf = b""
        while len(buf) < n:
            chunk = self.sock.recv(n - len(buf))
            if not chunk:
                raise ConnectionError("PLC가 연결을 닫음")
            buf += chunk
        return buf

    def _call(self, fc, addr, qty):
        self.tid = (self.tid + 1) & 0xFFFF
        self.sock.sendall(struct.pack(">HHHBBHH", self.tid, 0, 6, self.unit, fc, addr, qty))
        tid, _pid, length, _uid = struct.unpack(">HHHB", self._recv(7))
        pdu = self._recv(length - 1)
        if tid != self.tid:
            raise ConnectionError("응답 번호 불일치")
        if pdu[0] & 0x80:
            raise ModbusError("PLC 오류 응답 코드 %d" % pdu[1])
        return pdu

    def read_registers(self, addr, qty):
        pdu = self._call(3, addr, qty)
        return list(struct.unpack(">%dH" % qty, pdu[2:2 + pdu[1]]))

    def read_coils(self, addr, qty):
        pdu = self._call(1, addr, qty)
        data = pdu[2:2 + pdu[1]]
        return [(data[i // 8] >> (i % 8)) & 1 for i in range(qty)]


class Collector(threading.Thread):
    def __init__(self):
        super().__init__(daemon=True)
        self.window = deque(maxlen=30)     # 최근 가동 중 전류값(흔들림 계산용)
        self.streak = 0
        self.last_count = 0

    def log(self, conn, event, detail=""):
        conn.execute("INSERT INTO conn_log VALUES (?,?,?)", (db.now_iso(), event, detail))
        conn.commit()
        print("[수집] %s %s" % (event, detail), flush=True)

    def transform(self, conn, ts, raws):
        """원본 -> 가공본. 주소표 기준으로 배율을 적용하고 정상 범위를 검사한다."""
        out = {}
        for area, addr, name, _dtype, scale, unit, lo, hi in conn.execute(
                "SELECT area, addr, name, dtype, scale, unit, min_ok, max_ok FROM tag_map"):
            value = raws[(area, addr)] * scale
            ok = (lo is None or value >= lo) and (hi is None or value <= hi)
            conn.execute("INSERT INTO reading (ts,name,value,unit,quality) VALUES (?,?,?,?,?)",
                         (ts, name, round(value, 3), unit, "OK" if ok else "RANGE_ERR"))
            out[name] = (value, ok)
        return out

    def poll_once(self, conn, plc):
        ts = db.now_iso()
        regs = plc.read_registers(100, 3)       # D100~D102
        coils = plc.read_coils(0, 2)            # M0~M1
        raws = {("D", 100 + i): v for i, v in enumerate(regs)}
        raws.update({("M", i): v for i, v in enumerate(coils)})
        conn.executemany("INSERT INTO raw_reading (ts,area,addr,raw) VALUES (?,?,?,?)",
                         [(ts, a, ad, v) for (a, ad), v in raws.items()])      # 1) 원본 저장
        vals = self.transform(conn, ts, raws)                                  # 2) 가공본
        current, cur_ok = vals["용접전류"]
        count = int(vals["누적타점"][0])
        state = int(vals["설비상태"][0])
        if count < self.last_count:                      # 타점 카운터가 0으로 돌아감 = 전극 교체
            self.window.clear()
            self.streak = 0
        self.last_count = count
        if state == 1 and cur_ok and current > 1.0:      # 3) 파생 값: 전류 흔들림
            self.window.append(current)
        jitter = None
        if len(self.window) >= 10:
            jitter = statistics.pstdev(self.window)
            conn.execute("INSERT INTO reading (ts,name,value,unit,quality) VALUES (?,?,?,?,?)",
                         (ts, "전류흔들림", round(jitter, 3), "kA", "OK"))
        self.streak = self.streak + 1 if (jitter is not None and jitter > settings.JITTER_LIMIT) else 0
        cmms.evaluate(conn, count, self.streak, jitter or 0.0)                 # 4) CMMS 규칙
        conn.commit()

    def run(self):
        conn = db.connect()
        conn.executemany("INSERT OR REPLACE INTO tag_map VALUES (?,?,?,?,?,?,?,?)", TAGS)
        conn.commit()
        self.log(conn, "START", "수집 시작 (%s:%s, 주기 %.1f초)" % (settings.PLC_HOST, settings.PLC_PORT, settings.POLL_SEC))
        plc = ModbusClient(settings.PLC_HOST, settings.PLC_PORT, settings.UNIT_ID)
        connected = False
        down_logged = False
        while True:
            try:
                if not connected:
                    plc.connect()
                    connected = True
                    down_logged = False
                    self.log(conn, "CONNECTED", "PLC 연결됨")
                self.poll_once(conn, plc)
                time.sleep(settings.POLL_SEC)
            except (OSError, ConnectionError, ModbusError, struct.error) as e:
                plc.close()
                connected = False
                if not down_logged:
                    self.log(conn, "DISCONNECTED", str(e))
                    down_logged = True
                time.sleep(2)
