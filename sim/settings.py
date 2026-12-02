# -*- coding: utf-8 -*-
# SPDX-License-Identifier: CC-BY-NC-4.0
# Copyright (c) 2026 안윤준 (An Yoon Joon) <https://github.com/YoonJoonAn>
# CC BY-NC 4.0: 출처(저작자·원본 주소·라이선스)를 표시하면 복사·수정·공유할 수 있으나 상업적 이용은 금지됩니다.
# 원본: https://github.com/YoonJoonAn/mes-cmms-agent-edu · 자세한 내용: LICENSE, NOTICE.md
"""설정 모음. 값을 바꾸면서 동작이 어떻게 달라지는지 확인해 볼 수 있다."""
import os
import tempfile

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
# 데이터베이스는 내려받은 폴더가 아니라 임시 폴더에 만든다. (git 저장소에 불필요한 파일이 생기지 않게)
DATA_DIR = os.path.join(tempfile.gettempdir(), "mes_cmms_edu")
DB_PATH = os.path.join(DATA_DIR, "sim.db")
INDEX_HTML = os.path.join(ROOT, "index.html")

# 가상 PLC (실제 현장에서는 PLC의 IP 주소. Modbus TCP 기본 포트는 502, 연습용이라 15020 사용)
PLC_HOST = "127.0.0.1"
PLC_PORT = 15020
UNIT_ID = 1

# 화면(웹) 서버. 내 컴퓨터에서만 접속되도록 127.0.0.1 로 고정
WEB_HOST = "127.0.0.1"
WEB_PORT = 8088

POLL_SEC = 1.0                 # 수집 주기(초)

# 설비보전(CMMS) 규칙
EQUIPMENT = "용접기 3호기"     # 가상의 A 업체 설비
PM_LIMIT = 50000               # 예방보전 기준: 누적 타점 수가 이 값에 도달하면 전극 교체 오더
JITTER_LIMIT = 0.40            # 이상 징후 기준: 전류 흔들림(kA)이 이 값을 넘으면
JITTER_STREAK = 5              # 연속 몇 번(초) 넘으면 점검 제안 오더를 만들지
CHECK_COOLDOWN_SEC = 120       # 점검 오더를 끝낸 뒤 이 시간 동안은 같은 오더를 다시 만들지 않음

# 데모 속도 (실제로는 며칠~몇 주 걸리는 변화를 몇 분으로 압축)
START_COUNT = 44000            # 시작할 때 누적 타점 수 (전극이 닳아 가는 중인 상태에서 시작)
SPOTS_PER_TICK = 10            # 0.2초마다 늘어나는 타점 수 (초당 50타점)
