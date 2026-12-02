# -*- coding: utf-8 -*-
# SPDX-License-Identifier: CC-BY-NC-4.0
# Copyright (c) 2026 안윤준 (An Yoon Joon) <https://github.com/YoonJoonAn>
# CC BY-NC 4.0: 출처(저작자·원본 주소·라이선스)를 표시하면 복사·수정·공유할 수 있으나 상업적 이용은 금지됩니다.
# 원본: https://github.com/YoonJoonAn/mes-cmms-agent-edu · 자세한 내용: LICENSE, NOTICE.md
"""가상 PLC. 가상의 A 업체 '용접기 3호기' 한 대를 흉내 내고, Modbus TCP로 값을 읽게 해 준다.

 - 읽기(함수 1, 3)만 허용하고 쓰기는 거부한다. (수집은 읽기 전용이 원칙)
 - 값은 0.2초마다 바뀐다.

주소표 (PLC 안의 약속)
  D100  용접 전류 x100   (예: 1000 = 10.00 kA)
  D101  누적 타점 수     (용접을 1번 할 때마다 +1, 전극 교체 후 0으로 돌아감)
  D102  설비 상태        (0=정지 1=가동 2=고장)
  M0 가동중 / M1 고장    (켜짐=1, 꺼짐=0)

전극이 닳을수록(누적 타점 수가 커질수록) 전류가 불안정해지도록 만들어 두었다.
"""
import random
import socketserver
import struct
import threading
import time

from . import settings


class Machine:
    """가상 용접기. 값은 레지스터(D 영역)와 코일(M 영역)에 담긴다."""

    def __init__(self):
        self.lock = threading.Lock()
        self.regs = [0] * 300
        self.coils = [0] * 32
        self.count = settings.START_COUNT
        self.state = 0
        self._until = time.time() + 2

    def reset_count(self, value=0):
        """정비 후 타점 카운터 초기화(전극 교체)를 흉내 낸다. 실제 현장에서는 정비 기사가 PLC에서 한다."""
        with self.lock:
            self.count = value & 0xFFFF

    def step(self):
        now = time.time()
        if now >= self._until:
            if self.state == 1:
                self.state = 2 if random.random() < 0.1 else 0
                self._until = now + random.uniform(5, 8)
            else:
                self.state = 1
                self._until = now + random.uniform(40, 60)
        # 전극 마모: 4만 타점 이후 전류 흔들림이 점점 커진다
        wear = min(1.0, max(0.0, (self.count - 40000) / 12000.0))
        sd = 0.10 + 0.50 * wear
        if self.state == 1:
            self.count = (self.count + settings.SPOTS_PER_TICK) & 0xFFFF
            current = random.gauss(10.0, sd)
            if random.random() < 0.003:          # 가끔 튀는 값(잡음)
                current += 4.0
        else:
            current = 0.0
        with self.lock:
            self.regs[100] = max(0, min(65535, int(current * 100)))
            self.regs[101] = self.count
            self.regs[102] = self.state
            self.coils[0] = 1 if self.state == 1 else 0
            self.coils[1] = 1 if self.state == 2 else 0

    def run(self):
        while True:
            self.step()
            time.sleep(0.2)


def _recv_exact(sock, n):
    buf = b""
    while len(buf) < n:
        chunk = sock.recv(n - len(buf))
        if not chunk:
            return None
        buf += chunk
    return buf


def _exception(fc, code):
    return bytes([fc | 0x80, code])


def _process(machine, pdu):
    fc = pdu[0]
    if fc in (1, 3):
        if len(pdu) < 5:
            return _exception(fc, 3)
        addr, qty = struct.unpack(">HH", pdu[1:5])
        if fc == 3:
            if not (1 <= qty <= 125):
                return _exception(fc, 3)
            if addr + qty > len(machine.regs):
                return _exception(fc, 2)
            with machine.lock:
                vals = machine.regs[addr:addr + qty]
            return bytes([3, qty * 2]) + struct.pack(">%dH" % qty, *vals)
        if not (1 <= qty <= 2000):
            return _exception(fc, 3)
        if addr + qty > len(machine.coils):
            return _exception(fc, 2)
        with machine.lock:
            bits = machine.coils[addr:addr + qty]
        nbytes = (qty + 7) // 8
        out = bytearray(nbytes)
        for i, b in enumerate(bits):
            if b:
                out[i // 8] |= 1 << (i % 8)
        return bytes([1, nbytes]) + bytes(out)
    return _exception(fc, 1)       # 쓰기 등은 모두 거부 (오류 코드 1 = 지원하지 않는 기능)


class _Handler(socketserver.BaseRequestHandler):
    machine = None

    def handle(self):
        try:
            while True:
                hdr = _recv_exact(self.request, 7)      # MBAP 머리: 거래번호, 규약, 길이, 국번
                if hdr is None:
                    break
                tid, _pid, length, uid = struct.unpack(">HHHB", hdr)
                pdu = _recv_exact(self.request, length - 1)
                if pdu is None:
                    break
                resp = _process(self.machine, pdu)
                self.request.sendall(struct.pack(">HHHB", tid, 0, len(resp) + 1, uid) + resp)
        except (ConnectionError, OSError):
            pass


class _Server(socketserver.ThreadingTCPServer):
    allow_reuse_address = True
    daemon_threads = True


def start(machine):
    """가상 PLC를 켠다 (별도 스레드). 서버 객체를 돌려준다."""
    handler = type("Handler", (_Handler,), {"machine": machine})
    server = _Server((settings.PLC_HOST, settings.PLC_PORT), handler)
    threading.Thread(target=server.serve_forever, daemon=True).start()
    threading.Thread(target=machine.run, daemon=True).start()
    return server
