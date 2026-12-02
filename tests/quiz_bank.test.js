'use strict';
// 문제 은행 검증: 모든 문제가 만들어지는지, 정답이 데이터와 맞는지, 계산 문제는 문제 글에서 숫자를 다시 읽어 독립적으로 계산해 확인한다.
// 실행: node --test tests/
const test = require('node:test');
const assert = require('node:assert/strict');
const QB = require('../quiz_bank.js');

const num = s => Number(String(s).replace(/,/g, ''));

test('문제 은행 규모: 직접 쓴 문제 600개 이상, 계산 변형까지 합치면 10,000가지 이상', () => {
  const s = QB.stats();
  assert.ok(s.det >= 600, '직접 쓴 문제 ' + s.det);
  assert.ok(s.total >= 10000, '전체 ' + s.total);
});

test('모든 고정 문제가 만들어지고 보기·정답이 올바른 형태이다', () => {
  let n = 0;
  for (const id of QB.ids('all')) {
    if (id[0] === 'C') continue;
    const q = QB.build(id); n++;
    assert.equal(q.id, id);
    assert.ok(q.q && q.q.length > 4, id + ' 문제 글');
    assert.ok(q.opts.length >= 2 && q.opts.length <= 5, id + ' 보기 수 ' + q.opts.length);
    assert.equal(new Set(q.opts).size, q.opts.length, id + ' 보기 중복: ' + q.opts.join(' | '));
    assert.ok(Number.isInteger(q.a) && q.a >= 0 && q.a < q.opts.length, id + ' 정답 번호');
    assert.ok(q.e && q.e.length > 3, id + ' 해설');
    if (!q.tf) assert.equal(q.opts.length, q.id[0] === 'L' && q.id.endsWith('a') ? 5 : q.id[0] === 'M' || q.id[0] === 'H' ? (q.id[0] === 'M' ? 4 : 5) : 4, id + ' 4지선다 규칙');
  }
  assert.ok(n >= 600);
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

test('같은 문제 글이 겹치면 정답이 서로 달라야 하고, 한 문제의 오답이 다른 문제의 정답이 아니어야 한다(모호함 방지)', () => {
  const byStem = new Map();
  for (const id of QB.ids('all')) {
    if (id[0] === 'C' || /^L\d+d$/.test(id) || /^M\d+c$/.test(id)) continue;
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

test('계산 문제: 문제 글의 숫자를 다시 읽어 독립적으로 계산한 값과 정답이 같다(각 400번)', () => {
  const fmt = {
    pct1: v => (Math.round(v * 10) / 10).toFixed(1) + '%',
    pct0: v => Math.round(v).toLocaleString('ko-KR') + '%'
  };
  const check = {
    0(q) { const m = q.q.match(/가동률 (\d+)%, 성능 (\d+)%, 양품률 (\d+)%/); return fmt.pct1(m[1] * m[2] * m[3] / 10000); },
    1(q) { const m = q.q.match(/계획은 ([\d,]+)개, 실적은 ([\d,]+)개/); return fmt.pct0(num(m[2]) / num(m[1]) * 100); },
    2(q) { const m = q.q.match(/^([\d,]+)개를 만들었는데 불량이 (\d+)개/); return fmt.pct1(m[2] / num(m[1]) * 100); },
    3(q) { const m = q.q.match(/총 ([\d,]+)시간 가동하는 동안 (\d+)번/); return Math.round(num(m[1]) / m[2]).toLocaleString('ko-KR') + '시간'; },
    4(q) { const m = q.q.match(/고장 (\d+)번을 고치는 데 총 (\d+)시간/); return (Math.round(m[2] / m[1] * 10) / 10).toLocaleString('ko-KR') + '시간'; },
    5(q) { const m = q.q.match(/누적 타점이 ([\d,]+)회이고 하루에 약 ([\d,]+)회/); return Math.ceil((50000 - num(m[1])) / num(m[2])).toLocaleString('ko-KR') + '일 뒤'; },
    6(q) { const m = q.q.match(/팩 (\d+)개를 만들려면 .* 여유 (\d+)%/); return Math.round(m[1] * 20 * (1 + m[2] / 100)).toLocaleString('ko-KR') + '개'; },
    7(q) { const m = q.q.match(/사이클 타임이 (\d+)초인 설비가 (\d+)시간/); return Math.floor(m[2] * 3600 / m[1]).toLocaleString('ko-KR') + '개'; },
    8(q) { const m = q.q.match(/계획 가동 시간 (\d+)분 중 정지가 (\d+)분/); return fmt.pct1((m[1] - m[2]) / m[1] * 100); },
    9(q) { const m = q.q.match(/하루에 셀을 (\d+)개 쓰고 조달에 (\d+)일 걸리며 안전 재고가 (\d+)개/); return (m[1] * m[2] + Number(m[3])).toLocaleString('ko-KR') + '개'; }
  };
  assert.equal(QB.data.CALC.length, Object.keys(check).length);
  QB.data.CALC.forEach((g, gi) => {
    for (let k = 0; k < 400; k++) {
      const q = QB.build('C' + gi);
      assert.equal(new Set(q.opts).size, 4, g.name + ' 보기 중복 ' + q.opts.join(' | '));
      assert.equal(q.opts[q.a], check[gi](q), g.name + ': ' + q.q + ' → ' + q.opts[q.a]);
      assert.ok(q.opts.every(o => !/NaN|Infinity|-/.test(o)), g.name + ' 이상한 보기 ' + q.opts.join(' | '));
    }
  });
});

test('뽑기: 10문제가 겹치지 않고, 전체 분야에서는 한 분야가 3개를 넘지 않으며, 본 문제는 다시 나오지 않는다', () => {
  const seen = new Set(), all = new Set();
  for (let round = 0; round < 6; round++) { // 분야별 문제 수보다 적게 뽑는 동안에는 겹치지 않아야 한다
    const ids = QB.draw('all', 10, seen);
    assert.equal(ids.length, 10); assert.equal(new Set(ids).size, 10);
    const cnt = {}; ids.forEach(id => { const c = QB.build(id).cat; cnt[c] = (cnt[c] || 0) + 1; });
    Object.values(cnt).forEach(v => assert.ok(v <= 3, '한 분야 ' + v + '개'));
    ids.filter(id => id[0] !== 'C').forEach(id => { assert.ok(!all.has(id), '다시 나옴: ' + id); all.add(id); });
  }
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
