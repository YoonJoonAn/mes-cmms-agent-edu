/* SPDX-License-Identifier: CC-BY-NC-4.0
 * Copyright (c) 2026 안윤준 (An Yoon Joon) <https://github.com/YoonJoonAn>
 * CC BY-NC 4.0: 출처(저작자·원본 주소·라이선스)를 표시하면 복사·수정·공유할 수 있으나 상업적 이용은 금지됩니다.
 * 원본: https://github.com/YoonJoonAn/mes-cmms-agent-edu · 자세한 내용: LICENSE, NOTICE.md
 */
'use strict';
// 문제 은행 검증: 모든 문제가 만들어지는지, 정답이 데이터와 맞는지, 계산 문제는 문제 글에서 숫자를 다시 읽어 독립적으로 계산해 확인한다.
// 실행: node --test tests/
const test = require('node:test');
const assert = require('node:assert/strict');
const QB = require('../quiz_bank.js');

const num = s => Number(String(s).replace(/,/g, ''));
const NEW_CATS = ['cmms', 'plc', 'aiadv'];

test('문제 은행 규모: 직접 쓴 고정 문제 1,400개 이상, 새 영역은 각각 200개 이상', () => {
  const s = QB.stats();
  assert.ok(s.det >= 1400, '고정 문제 ' + s.det);
  NEW_CATS.forEach(c => assert.ok(s.per[c].fixed >= 200, c + ' ' + s.per[c].fixed));
  const isa = QB.stats(QB.ISA_CATS);
  assert.ok(isa.det >= 700 && isa.det < s.det, 'ISA-95 탭 영역은 기존 10개 영역만: ' + isa.det);
});

test('모든 고정 문제가 만들어지고 보기·정답이 올바른 형태이다', () => {
  let n = 0;
  for (const id of QB.allIds()) {
    if (id[0] === 'C') continue;
    const q = QB.build(id); n++;
    assert.equal(q.id, id);
    assert.ok(q.q && q.q.length > 4, id + ' 문제 글');
    assert.ok(q.opts.length >= 2 && q.opts.length <= 5, id + ' 보기 수 ' + q.opts.length);
    assert.equal(new Set(q.opts).size, q.opts.length, id + ' 보기 중복: ' + q.opts.join(' | '));
    assert.ok(Number.isInteger(q.a) && q.a >= 0 && q.a < q.opts.length, id + ' 정답 번호');
    assert.ok(q.e && q.e.length > 3, id + ' 해설');
    assert.ok(QB.CATS[q.cat], id + ' 영역 ' + q.cat);
    if (!q.tf && ['K', 'N', 'G', 'U', 'V', 'W', 'X', 'R', 'F'].includes(id[0])) assert.equal(q.opts.length, 4, id + ' 4지선다');
  }
  assert.ok(n >= 1400);
});

test('층 분류 문제의 정답이 데이터의 층과 일치한다', () => {
  const { LEVEL } = QB.data;
  LEVEL.forEach((it, i) => {
    const L = it[1], a = QB.build('L' + i + 'a'), c = QB.build('L' + i + 'c'), d = QB.build('L' + i + 'd');
    assert.ok(a.opts[a.a].startsWith('Level ' + L), 'a ' + it[0]);
    assert.equal(c.a, 0, 'c 참 ' + it[0]);
    assert.equal(d.a, 1, 'd 거짓 ' + it[0]);
    assert.ok(!d.q.includes('Level ' + L + '('), 'd 가 참인 층을 쓰면 안 됨: ' + it[0]);
  });
});

test('운영 관리 분류·설비 계층·O/X 문제의 정답이 데이터와 일치한다', () => {
  const { MOM, HIER, STMT } = QB.data;
  const names = ['생산 운영 관리', '보전 운영 관리', '품질 운영 관리', '재고 운영 관리'];
  MOM.forEach((it, i) => assert.equal(QB.build('M' + i + 'a').opts[QB.build('M' + i + 'a').a], names[it[1]], it[0]));
  const hn = ['전사', '사업장', '구역', '작업장', '작업 단위'];
  HIER.forEach((it, i) => assert.equal(QB.build('H' + i + 'a').opts[QB.build('H' + i + 'a').a], hn[it[1]], it[0]));
  STMT.forEach((s, i) => { assert.equal(QB.build('S' + i + 't').a, 0); assert.equal(QB.build('S' + i + 'f').a, 1); assert.notEqual(s[0], s[1]); });
});

test('표준 구성·정보 흐름·시스템 역할·상황 문제의 정답이 맞다', () => {
  const { PART_TITLE, FLOW, ROLE, SCEN } = QB.data;
  PART_TITLE.forEach((t, i) => {
    const a = QB.build('P' + i + 'a'), b = QB.build('P' + i + 'b');
    assert.equal(a.opts[a.a], t); assert.equal(b.opts[b.a], 'Part ' + (i + 1));
  });
  FLOW.forEach((f, i) => {
    const a = QB.build('F' + i + 'a'), b = QB.build('F' + i + 'b');
    assert.equal(a.opts[a.a], f[1] + ' → ' + f[2]); assert.equal(b.opts[b.a], f[0]);
  });
  ROLE.forEach((r, i) => {
    const a = QB.build('R' + i + 'a'), b = QB.build('R' + i + 'b');
    assert.equal(a.opts[a.a], r[1]); assert.equal(b.opts[b.a], r[0]);
    assert.ok(a.opts.length === 4 && b.opts.length === 4);
  });
  SCEN.forEach((s, i) => { const q = QB.build('X' + i); assert.equal(q.opts[q.a], s[1]); assert.equal(q.opts.length, 4); });
});

test('새 영역(CMMS·PLC·AI 심화)의 용어·O/X·상황 문제의 정답이 데이터와 일치한다', () => {
  const pref = { cmms: ['K', 'k', 'U'], plc: ['N', 'n', 'V'], aiadv: ['G', 'g', 'W'] };
  for (const key of NEW_CATS) {
    const ts = QB.data.TSETS[key], [T, S, X] = pref[key];
    assert.ok(ts.terms.length >= 40 && ts.stmt.length >= 25 && ts.scen.length >= 14, key + ' 데이터 양');
    ts.terms.forEach((t, i) => {
      const a = QB.build(T + i + 'a'), b = QB.build(T + i + 'b'), c = QB.build(T + i + 'c'), d = QB.build(T + i + 'd');
      assert.equal(a.cat, key);
      assert.equal(a.opts[a.a], t[1], key + ' a ' + t[0]); assert.equal(b.opts[b.a], t[0], key + ' b ' + t[0]);
      assert.equal(c.a, 0); assert.equal(d.a, 1);
      assert.ok(!d.q.includes("'" + t[1] + "'"), key + ' d 가 참인 뜻을 쓰면 안 됨: ' + t[0]);
      // 같은 묶음의 뜻은 오답으로 쓰지 않는다(헷갈림 방지)
      if (t[2]) ts.terms.forEach((o, k) => { if (k !== i && o[2] === t[2]) assert.ok(!a.opts.includes(o[1]), key + ' 같은 묶음 오답 ' + t[0] + ' / ' + o[0]); });
    });
    ts.stmt.forEach((s, i) => { assert.equal(QB.build(S + i + 't').a, 0); assert.equal(QB.build(S + i + 'f').a, 1); assert.notEqual(s[0], s[1]); assert.ok(s[2] && s[2].length > 3); });
    ts.scen.forEach((s, i) => { const q = QB.build(X + i); assert.equal(q.opts[q.a], s[1]); assert.equal(q.opts.length, 4); assert.equal(new Set(s[2].concat([s[1]])).size, 4, key + ' 상황 보기 중복 ' + i); });
    // 용어 목록에 같은 용어·같은 뜻이 두 번 들어 있지 않다
    assert.equal(new Set(ts.terms.map(t => t[0])).size, ts.terms.length, key + ' 용어 중복');
    assert.equal(new Set(ts.terms.map(t => t[1])).size, ts.terms.length, key + ' 뜻 중복');
  }
});

test('같은 문제 글이 겹치면 정답이 서로 달라야 하고, 한 문제의 오답이 다른 문제의 정답이 아니어야 한다(모호함 방지)', () => {
  const byStem = new Map();
  for (const id of QB.allIds()) {
    if (id[0] === 'C' || /^L\d+d$/.test(id) || /^M\d+c$/.test(id) || /^[KNG]\d+d$/.test(id)) continue;
    const q = QB.build(id);
    if (!byStem.has(q.q)) byStem.set(q.q, []);
    byStem.get(q.q).push(q);
  }
  let dupStems = 0;
  for (const [stem, list] of byStem) {
    if (list.length < 2) continue;
    dupStems++;
    const rights = list.map(q => q.opts[q.a]);
    assert.equal(new Set(rights).size, rights.length, '정답이 같은 중복 문제: ' + stem);
    for (const q of list) q.opts.forEach((o, k) => { if (k !== q.a) assert.ok(!rights.includes(o), '오답이 다른 문제의 정답: ' + stem + ' → ' + o); });
  }
  assert.ok(dupStems <= 40, '같은 글 문제가 너무 많음 ' + dupStems);
});

test('계산 문제: 문제 글의 숫자를 다시 읽어 독립적으로 계산한 값과 정답이 같다(생성기마다 400번)', () => {
  const p1 = v => (Math.round(v * 10) / 10).toFixed(1) + '%';
  const p0 = v => Math.round(v).toLocaleString('ko-KR') + '%';
  const k = v => Math.round(v).toLocaleString('ko-KR');
  const d1 = v => (Math.round(v * 10) / 10).toLocaleString('ko-KR');
  const check = {
    'OEE'(q) { const m = q.q.match(/가동률 (\d+)%, 성능 (\d+)%, 양품률 (\d+)%/); return p1(m[1] * m[2] * m[3] / 10000); },
    '달성률'(q) { const m = q.q.match(/계획은 ([\d,]+)개, 실적은 ([\d,]+)개/); return p0(num(m[2]) / num(m[1]) * 100); },
    '불량률'(q) { const m = q.q.match(/^([\d,]+)개를 만들었는데 불량이 (\d+)개/); return p1(m[2] / num(m[1]) * 100); },
    'MTBF'(q) { const m = q.q.match(/총 ([\d,]+)시간 가동하는 동안 (\d+)번/); return k(num(m[1]) / m[2]) + '시간'; },
    'MTTR'(q) { const m = q.q.match(/고장 (\d+)번을 고치는 데 총 (\d+)시간/); return d1(m[2] / m[1]) + '시간'; },
    '교체 시점'(q) { const m = q.q.match(/누적 타점이 ([\d,]+)회이고 하루에 약 ([\d,]+)회/); return k(Math.ceil((50000 - num(m[1])) / num(m[2]))) + '일 뒤'; },
    'BOM 소요량'(q) { const m = q.q.match(/팩 (\d+)개를 만들려면 .* 여유 (\d+)%/); return k(m[1] * 20 * (1 + m[2] / 100)) + '개'; },
    '이론 생산량'(q) { const m = q.q.match(/사이클 타임이 (\d+)초인 설비가 (\d+)시간/); return k(Math.floor(m[2] * 3600 / m[1])) + '개'; },
    '시간 가동률'(q) { const m = q.q.match(/계획 가동 시간 (\d+)분 중 정지가 (\d+)분/); return p1((m[1] - m[2]) / m[1] * 100); },
    '발주점'(q) { const m = q.q.match(/하루에 셀을 (\d+)개 쓰고 조달에 (\d+)일 걸리며 안전 재고가 (\d+)개/); return k(m[1] * m[2] + Number(m[3])) + '개'; },
    '가용성'(q) { const m = q.q.match(/MTBF가 (\d+)시간, MTTR이 (\d+)시간/); return p1(m[1] / (Number(m[1]) + Number(m[2])) * 100); },
    'PM 준수율'(q) { const m = q.q.match(/예방보전 (\d+)건을 계획했고 (\d+)건/); return p1(m[2] / m[1] * 100); },
    '계획보전 비율'(q) { const m = q.q.match(/오더가 모두 (\d+)건이고 그중 계획 오더가 (\d+)건/); return p1(m[2] / m[1] * 100); },
    '다음 점검까지'(q) { const m = q.q.match(/운전 (\d+)시간마다 점검하는 설비가 지난 점검 후 (\d+)시간/); return k(m[1] - m[2]) + '시간'; },
    '백로그(주)'(q) { const m = q.q.match(/총 (\d+)시간 분량이고, 한 주에 (\d+)시간 분량/); return d1(m[1] / m[2]) + '주'; },
    '배율 변환'(q) { const m = q.q.match(/×(0\.\d+)로 적혀 있습니다\. PLC에서 ([\d,]+)을/); const dec = m[1].length - 2; const v = Math.round(num(m[2]) * Number(m[1]) * 1000) / 1000; return v.toLocaleString('ko-KR', { minimumFractionDigits: dec, maximumFractionDigits: dec }); },
    '카운터 롤오버'(q) { const m = q.q.match(/카운터가 ([\d,]+)일 때 (\d+)개가/); return k((num(m[1]) + Number(m[2])) % 65536); },
    '32비트 합성'(q) { const m = q.q.match(/상위 (\d+), 하위 ([\d,]+)로/); return k(m[1] * 65536 + num(m[2])); },
    '하루 읽는 횟수'(q) { const m = q.q.match(/폴링 주기가 (\d+)초이면/); return k(86400 / m[1]) + '번'; },
    '응답 데이터 크기'(q) { const m = q.q.match(/홀딩 레지스터 (\d+)개를 읽을 때/); return k(2 * m[1]) + '바이트'; },
    '한 바퀴 폴링 시간'(q) { const m = q.q.match(/장치 (\d+)대를 .* 장치당 응답이 (\d+)밀리초/); return k(m[1] * m[2]) + 'ms'; },
    '루프 입력 토큰'(q) { const m = q.q.match(/첫 바퀴 입력이 ([\d,]+)토큰이고 바퀴마다 기록이 ([\d,]+)토큰씩 늘어납니다\. (\d+)바퀴/); const S = num(m[1]), H = num(m[2]), n = Number(m[3]); return k(n * S + H * n * (n - 1) / 2) + '토큰'; },
    '호출 비용'(q) { const m = q.q.match(/입력 1,000토큰당 (\d+)원, 출력 1,000토큰당 (\d+)원입니다\. 입력 ([\d,]+)토큰, 출력 ([\d,]+)토큰/); return k(num(m[3]) / 1000 * m[1] + num(m[4]) / 1000 * m[2]) + '원'; },
    '평가 정확도'(q) { const m = q.q.match(/평가 세트 (\d+)문제 중 에이전트가 (\d+)문제/); return p1(m[2] / m[1] * 100); },
    '맥락 창 여유'(q) { const m = q.q.match(/맥락 창이 ([\d,]+)토큰입니다\. 지침 ([\d,]+), 도구 정의 ([\d,]+), 검색 조각 (\d+)개\(조각당 ([\d,]+)토큰\)/); return k(num(m[1]) - (num(m[2]) + num(m[3]) + m[4] * num(m[5]))) + '토큰'; },
    '백오프 대기'(q) { const m = q.q.match(/첫 재시도 대기가 (\d+)초이고 .* (\d+)번째 재시도/); return k(m[1] * Math.pow(2, m[2] - 1)) + '초'; }
  };
  const names = QB.data.CALC.map(g => g.name);
  assert.deepEqual(names.slice().sort(), Object.keys(check).sort(), '검증하지 않는 생성기가 있다');
  QB.data.CALC.forEach((g, gi) => {
    for (let n = 0; n < 400; n++) {
      const q = QB.build('C' + gi);
      assert.equal(new Set(q.opts).size, 4, g.name + ' 보기 중복 ' + q.opts.join(' | '));
      assert.equal(q.opts[q.a], check[g.name](q), g.name + ': ' + q.q + ' → ' + q.opts[q.a]);
      assert.ok(q.opts.every(o => !/NaN|Infinity|-/.test(o)), g.name + ' 이상한 보기 ' + q.opts.join(' | '));
      assert.equal(q.cat, g.cat || 'calc');
    }
  });
});

test('ISA-95 탭 뽑기: 10문제가 겹치지 않고 기존 10개 영역에서만, 한 영역이 3개를 넘지 않으며, 본 문제는 다시 나오지 않는다', () => {
  const seen = new Set(), all = new Set();
  for (let round = 0; round < 6; round++) { // 분야별 문제 수보다 적게 뽑는 동안에는 겹치지 않아야 한다
    const ids = QB.draw('all', 10, seen);
    assert.equal(ids.length, 10); assert.equal(new Set(ids).size, 10);
    const cnt = {}; ids.forEach(id => { const c = QB.build(id).cat; assert.ok(QB.ISA_CATS.includes(c), '새 영역이 섞임 ' + c); cnt[c] = (cnt[c] || 0) + 1; });
    Object.values(cnt).forEach(v => assert.ok(v <= 3, '한 분야 ' + v + '개'));
    ids.filter(id => id[0] !== 'C').forEach(id => { assert.ok(!all.has(id), '다시 나옴: ' + id); all.add(id); });
  }
});

test('문제은행 뽑기: 선택한 영역만, 25문제, 영역별 개수 차이가 1 이하이고 겹치지 않는다', () => {
  const sets = [['cmms'], ['cmms', 'plc'], ['cmms', 'plc', 'aiadv'], ['level', 'mom', 'part', 'cmms'], Object.keys(QB.CATS)];
  for (const sel of sets) {
    for (let r = 0; r < 20; r++) {
      const ids = QB.draw(sel, 25, new Set(), { balanced: true });
      assert.equal(ids.length, 25, sel.join(',') + ' → ' + ids.length);
      assert.equal(new Set(ids).size, 25, '겹침');
      const cnt = {}; ids.forEach(id => { const c = QB.build(id).cat; assert.ok(sel.includes(c), '선택하지 않은 영역 ' + c); cnt[c] = (cnt[c] || 0) + 1; });
      const vals = sel.map(c => cnt[c] || 0), min = Math.min.apply(null, vals), max = Math.max.apply(null, vals);
      assert.ok(max - min <= 1, '영역 편차 ' + JSON.stringify(cnt));
    }
  }
});

test('문제은행 뽑기: 본 문제는 다시 나오지 않고, 문제가 부족한 영역만 골라도 25문제가 채워진다', () => {
  const seen = new Set(), got = new Set();
  for (let r = 0; r < 4; r++) {
    QB.draw(['cmms', 'plc', 'aiadv'], 25, seen, { balanced: true }).filter(id => id[0] !== 'C').forEach(id => { assert.ok(!got.has(id), '다시 나옴 ' + id); got.add(id); });
  }
  const few = QB.draw(['hier'], 25, new Set(), { balanced: true }); // 설비 계층은 고정 문제가 20개뿐
  assert.equal(few.length, 20);
  const mixed = QB.draw(['hier', 'cmms'], 25, new Set(), { balanced: true });
  assert.equal(mixed.length, 25);
  assert.equal(QB.draw(['calc'], 25, new Set(), { balanced: true }).length, 25, '계산 문제만 골라도 25문제(숫자만 바꿔 반복)');
});

test('분야를 골라 뽑으면 그 분야 문제만 나오고, 문제가 소진되면 다시 섞는다', () => {
  for (const cat of Object.keys(QB.CATS)) {
    const ids = QB.draw(cat, 10, new Set());
    assert.equal(ids.length, 10, cat);
    ids.forEach(id => assert.equal(QB.build(id).cat, cat));
  }
  const seen = new Set(); let total = 0;
  for (let i = 0; i < 6; i++) total += QB.draw('hier', 10, seen).length; // 설비 계층은 20문제뿐 → 소진 후 재사용
  assert.equal(total, 60);
});
