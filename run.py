# -*- coding: utf-8 -*-
# SPDX-License-Identifier: CC-BY-NC-4.0
# Copyright (c) 2026 안윤준 (An Yoon Joon) <https://github.com/YoonJoonAn>
# CC BY-NC 4.0: 출처(저작자·원본 주소·라이선스)를 표시하면 복사·수정·공유할 수 있으나 상업적 이용은 금지됩니다.
# 원본: https://github.com/YoonJoonAn/mes-cmms-agent-edu · 자세한 내용: LICENSE, NOTICE.md
"""가상 PLC + 수집 프로그램 + 웹 화면을 한 번에 켜고 브라우저를 연다.

  python run.py                  기본 실행 (브라우저가 자동으로 열림)
  python run.py --no-browser     브라우저를 자동으로 열지 않음
  python run.py --port 9000      화면 주소의 포트 번호를 바꿈
  python run.py --start-count 49500   시작 누적 타점 수 (기준 5만에 가까울수록 오더가 빨리 생김)

끄려면 터미널에서 Ctrl+C.
"""
import argparse
import sys
import threading
import time
import webbrowser

sys.dont_write_bytecode = True      # __pycache__ 폴더를 만들지 않는다 (저장소를 깨끗하게 유지)

from sim import collector, db, fake_plc, settings, web

try:
    sys.stdout.reconfigure(encoding="utf-8", errors="replace")
except Exception:
    pass


def main():
    ap = argparse.ArgumentParser(description="MES·CMMS 교육용 실시간 PLC 그래프 데모")
    ap.add_argument("--no-browser", action="store_true", help="브라우저를 자동으로 열지 않음")
    ap.add_argument("--port", type=int, default=settings.WEB_PORT, help="화면 서버 포트 (기본 %d)" % settings.WEB_PORT)
    ap.add_argument("--start-count", type=int, default=settings.START_COUNT, help="시작 누적 타점 수")
    args = ap.parse_args()
    settings.WEB_PORT = args.port
    settings.START_COUNT = args.start_count

    db.init_db()
    machine = fake_plc.Machine()
    try:
        fake_plc.start(machine)
    except OSError as e:
        sys.exit("가상 PLC 포트(%d)를 열 수 없습니다. 이미 실행 중인 프로그램이 있나요? (%s)" % (settings.PLC_PORT, e))
    time.sleep(0.5)
    collector.Collector().start()
    try:
        server = web.make_server(machine)
    except OSError as e:
        sys.exit("화면 서버 포트(%d)를 열 수 없습니다. 다른 포트로 실행해 보세요: python run.py --port 9000 (%s)"
                 % (settings.WEB_PORT, e))

    url = "http://%s:%d/" % (settings.WEB_HOST, settings.WEB_PORT)
    print("")
    print("  실행 중: %s" % url)
    print("  화면 위쪽의 [CMMS (설비보전)] 탭에서 '실시간 PLC 그래프'를 확인하세요.")
    print("  끄려면 Ctrl+C")
    print("")
    if not args.no_browser:
        threading.Timer(1.0, lambda: webbrowser.open(url)).start()
    try:
        server.serve_forever()
    except KeyboardInterrupt:
        print("\n종료합니다.")
    finally:
        server.server_close()


if __name__ == "__main__":
    main()
