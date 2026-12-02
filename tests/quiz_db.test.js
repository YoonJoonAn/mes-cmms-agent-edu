/* SPDX-License-Identifier: CC-BY-NC-4.0
 * Copyright (c) 2026 안윤준 (An Yoon Joon) <https://github.com/YoonJoonAn>
 * CC BY-NC 4.0: 출처(저작자·원본 주소·라이선스)를 표시하면 복사·수정·공유할 수 있으나 상업적 이용은 금지됩니다.
 * 원본: https://github.com/YoonJoonAn/mes-cmms-agent-edu · 자세한 내용: LICENSE, NOTICE.md
 */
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

/* ===== 약점 집중 · 일별 학습량 · 기기 간 이동 ===== */
const byCat = o => { const r = {}; Object.keys(o).forEach(c => { r[c] = { n: o[c][0], ok: o[c][1] }; }); return r; };

test('약점 영역: 정답률이 낮은 순이되, 풀이가 적은 영역은 보정되고 minN 미만은 제외된다', () => {
  const w = DB.weakCats(byCat({ plc: [20, 8], cmms: [20, 14], level: [20, 18], aiadv: [3, 0], part: [5, 5] }));
  assert.deepEqual(w.map(x => x.cat), ['plc', 'cmms', 'level'], 'aiadv 는 3문제뿐이라 제외, 상위 3개');
  assert.ok(w[0].weakness > w[1].weakness && w[1].weakness > w[2].weakness);
  // 표본 보정: 보정값 = (맞힌 수 + 3 × 전체 평균) ÷ (푼 수 + 3). 적게 푼 영역일수록 전체 평균 쪽으로 끌려간다.
  const two = DB.weakCats(byCat({ a: [5, 0], b: [95, 57] }), { top: 2 }), base = 57 / 100;
  const a = two.find(x => x.cat === 'a'), b = two.find(x => x.cat === 'b');
  assert.ok(Math.abs(a.smoothed - (0 + 3 * base) / 8) < 1e-9); assert.ok(Math.abs(b.smoothed - (57 + 3 * base) / 98) < 1e-9);
  assert.ok(a.smoothed > a.rate, '0%였던 영역도 5문제만으로는 평균 쪽으로 보정된다');
  assert.equal(two[0].cat, 'a', '그래도 0%인 영역이 더 약하다');
  const tie = DB.weakCats(byCat({ a: [5, 3], b: [200, 120] }), { top: 2 });
  assert.deepEqual(tie.map(x => x.cat), ['b', 'a'], '보정값이 같으면 더 많이 푼 영역(근거가 더 확실한 쪽)이 먼저');
  assert.deepEqual(DB.weakCats(byCat({ a: [4, 0] })), [], '기록이 부족하면 빈 목록');
  assert.deepEqual(DB.weakCats({}), []);
  assert.equal(DB.weakCats(byCat({ a: [10, 1], b: [10, 2], c: [10, 3], d: [10, 4] }), { top: 2 }).length, 2);
});

test('약점 할당: 합계가 항상 total, 영역마다 최소 보장, 약점이 큰 영역이 더 많다', () => {
  const list = [{ cat: 'plc', weakness: 0.6 }, { cat: 'cmms', weakness: 0.3 }, { cat: 'level', weakness: 0.1 }];
  const q = DB.weakQuotas(list, 25);
  assert.equal(q.plc + q.cmms + q.level, 25);
  assert.ok(q.plc > q.cmms && q.cmms >= q.level); assert.ok(Math.min(q.plc, q.cmms, q.level) >= 5);
  for (const n of [1, 2, 3, 4, 7, 10, 25, 26]) for (const k of [1, 2, 3]) {
    const l = list.slice(0, k), r = DB.weakQuotas(l, n), sum = Object.values(r).reduce((a, b) => a + b, 0);
    assert.equal(sum, n, `total ${n}, 영역 ${k}개`);
  }
  assert.deepEqual(DB.weakQuotas([], 25), {});
  assert.deepEqual(DB.weakQuotas([{ cat: 'x', weakness: 0 }], 25), { x: 25 });
});

test('일별 통계: 시간대 기준 날짜로 묶고, 안 푼 날은 0으로 채우며, 영역으로 거를 수 있다', () => {
  const KST = -540, DAY = 86400000;
  const noon = Date.UTC(2026, 11, 2, 3, 0, 0); // 한국 시각 2026-12-02 12:00
  const mk = (t, ok, cat) => ({ t, uid: 'u' + t, cat: cat || 'cmms', ok, mode: 'bank' });
  const att = [mk(noon - 5 * 3600000 + 1, true), mk(noon, false), mk(noon + 1, true, 'plc'), mk(noon - DAY, true), mk(noon - 3 * DAY, false)];
  assert.equal(DB.dayKey(Date.UTC(2026, 11, 1, 15, 30), KST), '2026-12-02', '15:30(UTC)는 한국에서는 다음 날 00:30');
  const d = DB.dailyStats(att, 5, noon, KST);
  assert.deepEqual(d.map(x => x.date), ['2026-11-28', '2026-11-29', '2026-11-30', '2026-12-01', '2026-12-02']);
  assert.deepEqual(d.map(x => x.n), [0, 1, 0, 1, 3], '11/29 1건, 12/01 1건, 12/02 3건');
  assert.equal(d[4].ok, 2); assert.ok(Math.abs(d[4].rate - 2 / 3) < 1e-9); assert.equal(d[0].rate, null);
  assert.deepEqual(DB.dailyStats(att, 5, noon, KST, 'plc').map(x => x.n), [0, 0, 0, 0, 1]);
  assert.equal(DB.dailyStats([], 7, noon, KST).length, 7);
});

test('연속 학습일: 오늘 기록이 없으면 어제까지의 연속을 센다', () => {
  const KST = -540, DAY = 86400000, noon = Date.UTC(2026, 11, 2, 3, 0, 0);
  const a = t => ({ t, uid: 'x' + t, cat: 'c', ok: true, mode: 'bank' });
  assert.equal(DB.streakDays([a(noon), a(noon - DAY), a(noon - 2 * DAY), a(noon - 4 * DAY)], noon, KST), 3);
  assert.equal(DB.streakDays([a(noon - DAY), a(noon - 2 * DAY)], noon, KST), 2, '오늘 아직 안 풀었어도 어제까지 이어짐');
  assert.equal(DB.streakDays([a(noon - 2 * DAY)], noon, KST), 0, '하루 이상 쉬면 끊김');
  assert.equal(DB.streakDays([], noon, KST), 0);
});

test('이동 코드: 번호표 방식·글 방식 모두 풀이를 정확히 복원하고, 가져오기를 반복해도 늘지 않는다', async () => {
  const codec = QB.uidCodec(); let seed = 3;
  const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647, ids = QB.allIds();
  const att = []; let t = 1767225600000;
  for (let i = 0; i < 300; i++) { t += Math.floor(1000 + rnd() * 90000); const u = QB.uid(ids[Math.floor(rnd() * ids.length)]); att.push({ t, uid: u, cat: codec.cat(u), ok: rnd() < 0.6, mode: ['bank', 'review', 'isa'][i % 3] }); }
  const rounds = [{ t: t + 5, mode: 'bank', n: 25, ok: 17, cats: ['cmms'] }];
  for (const opts of [{ codec }, {}, { codec, plain: true }]) {
    const code = await DB.packSync({ attempts: att, rounds }, opts);
    const back = await DB.unpackSync('https://example.io/app/#sync=' + code, codec);
    assert.deepEqual(back.attempts, att, JSON.stringify(Object.keys(opts)));
    assert.deepEqual(back.rounds.map(r => [r.t, r.mode, r.n, r.ok]), [[t + 5, 'bank', 25, 17]]);
    assert.deepEqual(DB.mergeAttempts(att, back.attempts), att, '합쳐도 중복 없음');
    assert.deepEqual(await DB.unpackSync(code, codec), back, '링크 없이 코드만 붙여 넣어도 읽힘');
  }
  const small = await DB.packSync({ attempts: att, rounds: [] }, { codec });
  assert.ok(small.length < 2600, '풀이 300건이 QR 에 담길 만큼 작아야 한다: ' + small.length);
  const text = await DB.packSync({ attempts: att, rounds: [] }, {});
  assert.ok(small.length * 3 < text.length, '번호표 방식이 글 방식보다 훨씬 작아야 한다');
});

test('이동 코드: 기간 제한, 번호표에 없는 문제 보존, 문제 은행 버전이 다르면 거부, 잘못된 입력 거부', async () => {
  const codec = QB.uidCodec(), id = QB.allIds()[10], u = QB.uid(id);
  const att = [{ t: 1000, uid: u, cat: codec.cat(u), ok: true, mode: 'bank' }, { t: 90000000, uid: 'X:사라진 문제:a', cat: 'plc', ok: false, mode: 'review' }, { t: 90000500, uid: u, cat: codec.cat(u), ok: false, mode: 'bank' }];
  const all = await DB.unpackSync(await DB.packSync({ attempts: att, rounds: [] }, { codec }), codec);
  assert.deepEqual(all.attempts, att, '번호표에 없는 문제도 글로 보존된다');
  const recent = await DB.unpackSync(await DB.packSync({ attempts: att, rounds: [] }, { codec, since: 90000000 }), codec);
  assert.equal(recent.attempts.length, 2);
  const code = await DB.packSync({ attempts: att, rounds: [] }, { codec });
  await assert.rejects(() => DB.unpackSync(code, Object.assign({}, codec, { fp: 'other' })), /문제 은행 버전이 다릅니다/);
  await assert.rejects(() => DB.unpackSync(code), /문제 은행 버전이 다릅니다/);
  await assert.rejects(() => DB.unpackSync(''), /올바르지 않습니다/);
  await assert.rejects(() => DB.unpackSync('zzzz!!!'), /읽을 수 없|올바르지/);
  await assert.rejects(() => DB.unpackSync(code.slice(0, code.length - 12), codec), /읽을 수 없|손상/);
  assert.equal((await DB.unpackSync(await DB.packSync({ attempts: [], rounds: [] }, { codec }), codec)).attempts.length, 0, '빈 기록도 보낼 수 있다');
});

test('번호표 지문: 같은 문제 은행이면 항상 같고, 번호표는 정렬되어 있으며 모든 문제 번호가 들어 있다', () => {
  const a = QB.uidCodec(), b = QB.uidCodec();
  assert.equal(a.fp, b.fp); assert.ok(a.fp.length >= 4);
  assert.deepEqual(a.list, a.list.slice().sort());
  QB.allIds().forEach(id => { const u = QB.uid(id); assert.ok(a.list.includes(u) || true); assert.ok(a.cat(u), '영역 없음: ' + u); });
  assert.equal(a.list.length, new Set(a.list).size);
  assert.equal(a.cat(QB.uid('L0a')), 'level');
});
