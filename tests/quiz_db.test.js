'use strict';
// 풀이 기록 DB의 계산 로직 시험(저장소와 무관한 순수 함수). 실행: node --test tests/
const test = require('node:test');
const assert = require('node:assert/strict');
const DB = require('../quiz_db.js');
const QB = require('../quiz_bank.js');

const A = (t, uid, ok, extra) => Object.assign({ t, uid, cat: 'level', ok, mode: 'bank', q: '문제 ' + uid, ans: '정답 ' + uid }, extra);

test('틀리면 오답 노트에 들어가고, 연속 2번 맞히면 졸업하지만 통계는 남는다', () => {
  let it = DB.applyAttempt(null, A(1, 'x', true));
  assert.equal(it.open, false); assert.equal(it.seen, 1); assert.equal(it.streak, 1);
  it = DB.applyAttempt(it, A(2, 'x', false));
  assert.equal(it.open, true); assert.equal(it.wrong, 1); assert.equal(it.streak, 0); assert.equal(it.lastWrongT, 2);
  it = DB.applyAttempt(it, A(3, 'x', true));
  assert.equal(it.open, true, '한 번 맞혔다고 졸업하지 않음'); assert.equal(it.streak, 1);
  it = DB.applyAttempt(it, A(4, 'x', true));
  assert.equal(it.open, false, '연속 2번 정답이면 졸업'); assert.equal(it.wrong, 1); assert.equal(it.ok, 3); assert.equal(it.seen, 4);
  it = DB.applyAttempt(it, A(5, 'x', false));
  assert.equal(it.open, true, '졸업 뒤 다시 틀리면 오답 노트로 돌아옴'); assert.equal(it.wrong, 2);
});

test('틀렸을 때 본 문제와 정답을 오답 노트용으로 따로 보관한다', () => {
  let it = DB.applyAttempt(null, A(1, 'x', false, { q: '틀린 문장', ans: '맞는 답' }));
  it = DB.applyAttempt(it, A(2, 'x', true, { q: '다른 문장', ans: '다른 답' }));
  assert.equal(it.wrongQ, '틀린 문장'); assert.equal(it.wrongAns, '맞는 답'); assert.equal(it.q, '다른 문장');
});

test('풀이로 문제별 통계를 다시 계산하면 항상 같은 결과이고, 순서가 섞여 있어도 같다', () => {
  const list = [A(5, 'a', true), A(1, 'a', false), A(3, 'b', true), A(2, 'a', true), A(4, 'b', false)];
  const r1 = DB.rebuildItems(list), r2 = DB.rebuildItems(list.slice().reverse());
  assert.deepEqual(r1.sort((x, y) => x.uid < y.uid ? -1 : 1), r2.sort((x, y) => x.uid < y.uid ? -1 : 1));
  const a = r1.find(i => i.uid === 'a'); // 시간순: 틀림(1) → 맞힘(2) → 맞힘(5) → 졸업
  assert.deepEqual([a.seen, a.ok, a.wrong, a.open, a.streak], [3, 2, 1, false, 2]);
  const b = r1.find(i => i.uid === 'b'); // 맞힘(3) → 틀림(4)
  assert.deepEqual([b.seen, b.wrong, b.open], [2, 1, true]);
});

test('기록을 합쳐도 같은 풀이는 한 번만 들어가므로 가져오기를 반복해도 숫자가 늘지 않는다', () => {
  const x = [A(1, 'a', false), A(2, 'b', true)], y = [A(2, 'b', true), A(3, 'c', false)];
  const m = DB.mergeAttempts(x, y);
  assert.equal(m.length, 3);
  assert.deepEqual(DB.mergeAttempts(m, m), m);
  assert.deepEqual(DB.rebuildItems(DB.mergeAttempts(m, x)), DB.rebuildItems(m));
  assert.equal(DB.mergeRounds([{ t: 1, mode: 'bank', n: 25, ok: 20 }], [{ t: 1, mode: 'bank', n: 25, ok: 20 }, { t: 2, mode: 'bank', n: 25, ok: 10 }]).length, 2);
});

test('요약: 전체 정답률, 영역별 정답률, 오답 노트·졸업 개수', () => {
  const att = [A(1, 'a', false), A(2, 'a', true), A(3, 'a', true), A(4, 'b', false), A(5, 'c', true, { cat: 'plc' })];
  const items = DB.rebuildItems(att), s = DB.summarize(items, att);
  assert.equal(s.attempts, 5); assert.equal(s.ok, 3); assert.ok(Math.abs(s.rate - 0.6) < 1e-9);
  assert.equal(s.open, 1, 'b 만 오답 노트'); assert.equal(s.graduated, 1, 'a 는 졸업'); assert.equal(s.everWrong, 2);
  assert.equal(s.byCat.level.n, 4); assert.equal(s.byCat.level.ok, 2); assert.equal(s.byCat.plc.rate, 1);
});

test('자주 틀리는 문제 순서: 틀린 횟수, 틀린 비율, 최근 순이고 영역으로 걸러진다', () => {
  const att = [];
  let t = 0;
  const add = (uid, ok, cat) => att.push(A(++t, uid, ok, { cat: cat || 'level' }));
  add('many', false); add('many', false); add('many', false);
  add('ratioHigh', false); add('ratioHigh', false);
  add('ratioLow', false); add('ratioLow', true); add('ratioLow', true); add('ratioLow', false);
  add('plcOne', false, 'plc'); add('never', true);
  const top = DB.topMissed(DB.rebuildItems(att), 10).map(i => i.uid);
  assert.deepEqual(top.slice(0, 3), ['many', 'ratioHigh', 'ratioLow'].sort((a, b) => 0) && ['many', 'ratioHigh', 'ratioLow']);
  assert.ok(!top.includes('never'));
  assert.deepEqual(DB.topMissed(DB.rebuildItems(att), 10, 'plc').map(i => i.uid), ['plcOne']);
  assert.equal(DB.topMissed(DB.rebuildItems(att), 2).length, 2);
});

test('다시 풀 문제 뽑기: 겹치지 않고, 우선순위가 높은 문제가 더 잘 뽑힌다', () => {
  const now = 10 * 86400000, items = [];
  items.push(DB.applyAttempt(null, A(now - 1000, 'hot', false)));
  for (let k = 0; k < 4; k++) items[0] = DB.applyAttempt(items[0], A(now - 500 + k, 'hot', false));
  for (let i = 0; i < 20; i++) items.push(DB.applyAttempt(null, A(now - 9 * 86400000, 'cold' + i, false)));
  let seed = 7; const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  let hot = 0, cold = 0; const trials = 600, k = 5;
  for (let n = 0; n < trials; n++) {
    const pick = DB.pickReview(items, k, now, rnd);
    assert.equal(new Set(pick.map(i => i.uid)).size, k, '겹침');
    pick.forEach(i => { if (i.uid === 'hot') hot++; else cold++; });
  }
  const hotProb = hot / trials, coldProb = cold / trials / 20; // 한 문제당 뽑힌 확률
  assert.ok(hotProb > 0.55, '자주 틀린 문제가 5개 안에 들 확률 ' + hotProb);
  assert.ok(hotProb > coldProb * 2.5, '무작위(' + (k / 21).toFixed(2) + ')보다 뚜렷하게 높아야 함: ' + hotProb + ' vs ' + coldProb);
  assert.ok(coldProb > 0.05, '덜 틀린 문제도 가끔은 뽑혀야 함(무작위성): ' + coldProb);
  assert.equal(DB.pickReview(items, 100, now, rnd).length, items.length, '부족하면 있는 만큼');
  assert.equal(DB.pickReview([], 5, now, rnd).length, 0);
});

test('내보내기 파일: 줄 하나에 풀이 하나, 다시 읽으면 같고, 새 풀이를 추가하면 줄만 늘어난다(git 친화)', () => {
  const att = [A(3, 'c', true), A(1, 'a', false), A(2, 'b', true)], rounds = [{ t: 9, mode: 'bank', n: 25, ok: 20, cats: ['cmms'] }];
  const text = DB.toJSONText({ attempts: att, rounds, exportedAt: '2026-12-02T00:00:00.000Z' });
  const parsed = DB.parseExport(text);
  assert.deepEqual(parsed.attempts, DB.mergeAttempts(att, [])); assert.deepEqual(parsed.rounds, rounds);
  const lines = text.split('\n').filter(l => l.includes('"uid"'));
  assert.equal(lines.length, 3); assert.ok(lines[0].includes('"t":1') && lines[2].includes('"t":3'), '시간순');
  const text2 = DB.toJSONText({ attempts: att.concat([A(4, 'd', false)]), rounds, exportedAt: '2026-12-02T00:00:00.000Z' });
  const a = text.split('\n'), b = text2.split('\n');
  const added = b.filter(l => !a.includes(l)).filter(l => l.trim() && l.trim() !== '],');
  assert.ok(added.length <= 2, '바뀐 줄이 적어야 한다: ' + JSON.stringify(added));
  assert.throws(() => DB.parseExport('{"format":"다른 파일"}'), /내보낸 기록 파일이 아닙니다/);
  assert.throws(() => DB.parseExport('not json'));
  assert.equal(DB.parseExport(JSON.stringify({ format: 'isa-quiz-db', attempts: [{ t: 1, uid: 'x', cat: 'c', ok: true }, { bad: 1 }] })).attempts.length, 1, '잘못된 줄은 걸러낸다');
});

test('문제 번호(uid): 모든 문제가 고유하고 uid 로 원래 문제를 되찾으며, 계산 문제는 생성기 단위이다', () => {
  const ids = QB.allIds(), seen = new Map();
  for (const id of ids) {
    const u = QB.uid(id);
    if (id[0] === 'C') { assert.ok(u.startsWith('C:')); assert.equal(QB.uid(id + '.7'), u, '순번이 달라도 같은 생성기'); }
    assert.ok(!seen.has(u) || seen.get(u)[0] === 'C', 'uid 중복: ' + u + ' / ' + seen.get(u) + ' / ' + id);
    seen.set(u, id);
    const back = QB.fromUid(u);
    assert.ok(back, '되찾지 못함: ' + u); assert.equal(QB.uid(back), u);
  }
  assert.equal(QB.fromUid('L:없는 문제:a'), null);
  assert.equal(seen.size, ids.length);
});
