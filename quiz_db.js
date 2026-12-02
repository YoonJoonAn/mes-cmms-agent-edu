'use strict';
/* 풀이 기록 로컬 DB (브라우저 IndexedDB) + 오답 노트 계산
 *
 * - 저장 위치: 이 브라우저(이 기기)의 IndexedDB. 서버로 전송하지 않습니다. 브라우저의 사이트 데이터를 지우면 함께 사라집니다.
 * - 원본 기록은 "풀이(attempts)"입니다. 문제별 통계(items)는 풀이를 시간순으로 다시 계산한 값이라
 *   내보내기 → 가져오기를 몇 번 반복하거나 두 기기의 기록을 합쳐도 중복 없이 맞게 계산됩니다.
 * - 순수 계산 함수는 저장소와 분리되어 Node에서 시험합니다(tests/quiz_db.test.js).
 */
(function (root) {
  const DB_NAME = 'isa-quiz-db', DB_VER = 1;
  const MASTER_STREAK = 2; // 오답 노트의 문제를 연속 2번 맞히면 "졸업"(통계는 그대로 남음)

  /* ================= 순수 계산 ================= */
  const attemptKey = a => a.t + '|' + a.uid + '|' + (a.ok ? 1 : 0);
  const roundKey = r => r.t + '|' + r.mode;

  // 풀이 하나를 문제별 통계에 반영한다. item 이 없으면 새로 만든다.
  function applyAttempt(item, a) {
    const it = item ? Object.assign({}, item) : { uid: a.uid, cat: a.cat, seen: 0, ok: 0, wrong: 0, streak: 0, firstT: a.t, lastT: 0, lastWrongT: 0, open: false, q: '', ans: '' };
    it.cat = a.cat || it.cat; it.seen++; it.lastT = a.t;
    if (a.q) it.q = a.q;
    if (a.ans) it.ans = a.ans;
    if (a.ok) {
      it.ok++; it.streak++;
      if (it.open && it.streak >= MASTER_STREAK) it.open = false; // 졸업
    } else {
      it.wrong++; it.streak = 0; it.open = true; it.lastWrongT = a.t;
      if (a.q) it.wrongQ = a.q; if (a.ans) it.wrongAns = a.ans; if (a.e) it.wrongE = a.e; // 틀렸을 때 본 문제·정답·해설을 오답 노트에 보여 준다
    }
    return it;
  }

  function sortAttempts(list) { return list.slice().sort((x, y) => x.t - y.t || (x.uid < y.uid ? -1 : x.uid > y.uid ? 1 : 0)); }

  // 풀이 전체를 시간순으로 다시 계산해 문제별 통계를 만든다(항상 같은 결과).
  function rebuildItems(attempts) {
    const m = new Map();
    sortAttempts(attempts).forEach(a => m.set(a.uid, applyAttempt(m.get(a.uid), a)));
    return Array.from(m.values());
  }

  // 두 기록을 합친다(같은 풀이는 한 번만).
  function mergeAttempts(a, b) {
    const seen = new Set(), out = [];
    a.concat(b).forEach(x => { const k = attemptKey(x); if (!seen.has(k)) { seen.add(k); out.push(x); } });
    return sortAttempts(out);
  }
  function mergeRounds(a, b) {
    const seen = new Set(), out = [];
    a.concat(b).forEach(x => { const k = roundKey(x); if (!seen.has(k)) { seen.add(k); out.push(x); } });
    return out.sort((x, y) => x.t - y.t);
  }

  // 전체·영역별 요약
  function summarize(items, attempts) {
    const byCat = {}; let ok = 0;
    attempts.forEach(a => { const b = byCat[a.cat] || (byCat[a.cat] = { n: 0, ok: 0 }); b.n++; if (a.ok) { b.ok++; ok++; } });
    Object.keys(byCat).forEach(c => { byCat[c].rate = byCat[c].ok / byCat[c].n; });
    const open = items.filter(i => i.open).length, everWrong = items.filter(i => i.wrong > 0).length;
    return { attempts: attempts.length, ok, rate: attempts.length ? ok / attempts.length : 0, items: items.length, open, graduated: everWrong - open, everWrong, byCat };
  }

  // 자주 틀리는 문제 순서: 틀린 횟수 → 틀린 비율 → 최근에 틀린 순
  function topMissed(items, n, cat) {
    return items.filter(i => i.wrong > 0 && (!cat || i.cat === cat))
      .sort((a, b) => b.wrong - a.wrong || (b.wrong / b.seen) - (a.wrong / a.seen) || b.lastWrongT - a.lastWrongT).slice(0, n);
  }

  // 다시 풀 우선순위(높을수록 먼저): 많이·자주 틀리고, 최근 틀렸고, 아직 연속으로 못 맞힌 문제
  function reviewPriority(it, now) {
    const days = Math.max(0, (now - it.lastWrongT) / 86400000);
    return it.wrong * 2 + (it.wrong / Math.max(1, it.seen)) * 3 + Math.min(days, 14) * 0.2 - it.streak;
  }
  // 우선순위를 가중치로 n개를 겹치지 않게 뽑는다(우선순위가 높을수록 잘 뽑히지만 무작위성이 있다).
  function pickReview(items, n, now, rnd) {
    rnd = rnd || Math.random;
    return items.map(it => ({ it, key: Math.pow(Math.max(rnd(), 1e-9), 1 / Math.pow(Math.max(0.3, reviewPriority(it, now)), 2)) })) // 우선순위를 제곱해 자주 틀린 문제를 더 뚜렷하게 앞세운다
      .sort((a, b) => b.key - a.key).slice(0, n).map(x => x.it);
  }

  /* ================= 내보내기 형식 ================= */
  // 줄 하나에 풀이 하나를 적는다 → git 에 올려도 추가된 줄만 보이고 충돌이 적다.
  function toJSONText(data) {
    const head = { format: 'isa-quiz-db', version: 1, exportedAt: data.exportedAt || new Date().toISOString() };
    const att = sortAttempts(data.attempts).map(a => '    ' + JSON.stringify(a)).join(',\n');
    const rds = data.rounds.slice().sort((x, y) => x.t - y.t).map(r => '    ' + JSON.stringify(r)).join(',\n');
    return '{\n  "format": "' + head.format + '",\n  "version": 1,\n  "exportedAt": ' + JSON.stringify(head.exportedAt) + ',\n  "attempts": [\n' + att + '\n  ],\n  "rounds": [\n' + rds + '\n  ]\n}\n';
  }
  function parseExport(text) {
    const o = JSON.parse(text);
    if (!o || o.format !== 'isa-quiz-db' || !Array.isArray(o.attempts)) throw new Error('이 앱에서 내보낸 기록 파일이 아닙니다.');
    const okA = a => a && typeof a.t === 'number' && typeof a.uid === 'string' && typeof a.cat === 'string' && typeof a.ok === 'boolean';
    return { attempts: o.attempts.filter(okA), rounds: (o.rounds || []).filter(r => r && typeof r.t === 'number' && typeof r.mode === 'string') };
  }

  /* ================= 저장소(IndexedDB, 안 되면 메모리) ================= */
  let db = null, mem = null, kind = 'none';
  function openIDB() {
    return new Promise((resolve, reject) => {
      if (!root.indexedDB) return reject(new Error('IndexedDB 를 쓸 수 없습니다.'));
      let r; try { r = root.indexedDB.open(DB_NAME, DB_VER); } catch (e) { return reject(e); }
      r.onupgradeneeded = () => {
        const d = r.result;
        d.createObjectStore('attempts', { keyPath: 'k' });
        d.createObjectStore('items', { keyPath: 'uid' });
        d.createObjectStore('rounds', { keyPath: 'k' });
      };
      r.onsuccess = () => resolve(r.result);
      r.onerror = () => reject(r.error || new Error('DB 를 열 수 없습니다.'));
      r.onblocked = () => reject(new Error('DB 가 다른 탭에서 사용 중입니다.'));
    });
  }
  const reqP = rq => new Promise((res, rej) => { rq.onsuccess = () => res(rq.result); rq.onerror = () => rej(rq.error); });
  const txDone = tx => new Promise((res, rej) => { tx.oncomplete = () => res(); tx.onerror = () => rej(tx.error); tx.onabort = () => rej(tx.error || new Error('저장 취소')); });

  async function init() {
    if (kind !== 'none') return kind;
    try { db = await openIDB(); kind = 'indexeddb'; }
    catch (e) { mem = { attempts: [], rounds: [] }; kind = 'memory'; }
    return kind;
  }

  async function allData() {
    await init();
    if (kind === 'memory') return { attempts: sortAttempts(mem.attempts), rounds: mem.rounds.slice(), items: rebuildItems(mem.attempts) };
    const tx = db.transaction(['attempts', 'items', 'rounds'], 'readonly');
    const [a, i, r] = await Promise.all([reqP(tx.objectStore('attempts').getAll()), reqP(tx.objectStore('items').getAll()), reqP(tx.objectStore('rounds').getAll())]);
    return { attempts: sortAttempts(a.map(x => { const c = Object.assign({}, x); delete c.k; return c; })), items: i, rounds: r.map(x => { const c = Object.assign({}, x); delete c.k; return c; }).sort((p, q) => p.t - q.t) };
  }

  // 풀이 하나를 저장하고 문제별 통계를 갱신한다(한 번의 저장 작업으로).
  async function record(a) {
    await init();
    if (kind === 'memory') { if (!mem.attempts.some(x => attemptKey(x) === attemptKey(a))) mem.attempts.push(a); return; }
    const tx = db.transaction(['attempts', 'items'], 'readwrite');
    const items = tx.objectStore('items'), at = tx.objectStore('attempts');
    const done = txDone(tx);
    const cur = await reqP(items.get(a.uid));
    at.put(Object.assign({ k: attemptKey(a) }, a));
    items.put(applyAttempt(cur, a));
    await done;
  }
  async function recordRound(r) {
    await init();
    if (kind === 'memory') { mem.rounds.push(r); return; }
    const tx = db.transaction(['rounds'], 'readwrite');
    tx.objectStore('rounds').put(Object.assign({ k: roundKey(r) }, r));
    await txDone(tx);
  }

  async function replaceAll(attempts, rounds) {
    await init();
    attempts = sortAttempts(attempts);
    if (kind === 'memory') { mem = { attempts: attempts.slice(), rounds: rounds.slice() }; return; }
    const tx = db.transaction(['attempts', 'items', 'rounds'], 'readwrite');
    ['attempts', 'items', 'rounds'].forEach(s => tx.objectStore(s).clear());
    attempts.forEach(a => tx.objectStore('attempts').put(Object.assign({ k: attemptKey(a) }, a)));
    rebuildItems(attempts).forEach(it => tx.objectStore('items').put(it));
    rounds.forEach(r => tx.objectStore('rounds').put(Object.assign({ k: roundKey(r) }, r)));
    await txDone(tx);
  }

  // 가져오기: 기본은 기존 기록과 합치기(같은 풀이는 중복되지 않음). replace 이면 덮어쓰기.
  async function importData(parsed, replace) {
    const cur = await allData();
    const attempts = replace ? parsed.attempts : mergeAttempts(cur.attempts, parsed.attempts);
    const rounds = replace ? parsed.rounds : mergeRounds(cur.rounds, parsed.rounds);
    await replaceAll(attempts, rounds);
    return { attempts: attempts.length, added: attempts.length - (replace ? 0 : cur.attempts.length), rounds: rounds.length };
  }
  async function clearAll() { await replaceAll([], []); }
  async function exportText() { const d = await allData(); return toJSONText({ attempts: d.attempts, rounds: d.rounds }); }

  // SQLite 파일로 내보내기(sql.js 를 눌렀을 때만 내려받는다. 인터넷 연결 필요).
  const SQLJS_BASE = 'https://cdnjs.cloudflare.com/ajax/libs/sql.js/1.8.0/';
  let sqlPromise = null;
  function loadSqlJs() {
    if (root.initSqlJs) return Promise.resolve(root.initSqlJs);
    return new Promise((res, rej) => {
      const s = document.createElement('script'); s.src = SQLJS_BASE + 'sql-wasm.js'; s.onload = () => res(root.initSqlJs); s.onerror = () => rej(new Error('sql.js 를 불러오지 못했습니다(인터넷 연결 확인).')); document.head.appendChild(s);
    });
  }
  async function exportSQLite() {
    const d = await allData();
    sqlPromise = sqlPromise || loadSqlJs().then(f => f({ locateFile: n => SQLJS_BASE + n }));
    const SQL = await sqlPromise, dbx = new SQL.Database();
    dbx.run('CREATE TABLE attempts(t INTEGER, at TEXT, uid TEXT, cat TEXT, ok INTEGER, mode TEXT, q TEXT, ans TEXT);' +
      'CREATE TABLE items(uid TEXT PRIMARY KEY, cat TEXT, seen INTEGER, ok INTEGER, wrong INTEGER, streak INTEGER, open INTEGER, first_t INTEGER, last_t INTEGER, last_wrong_t INTEGER, q TEXT, ans TEXT);' +
      'CREATE TABLE rounds(t INTEGER, at TEXT, mode TEXT, n INTEGER, ok INTEGER, cats TEXT);');
    const ia = dbx.prepare('INSERT INTO attempts VALUES(?,?,?,?,?,?,?,?)');
    d.attempts.forEach(a => ia.run([a.t, new Date(a.t).toISOString(), a.uid, a.cat, a.ok ? 1 : 0, a.mode || '', a.q || '', a.ans || ''])); ia.free();
    const ii = dbx.prepare('INSERT INTO items VALUES(?,?,?,?,?,?,?,?,?,?,?,?)');
    rebuildItems(d.attempts).forEach(i => ii.run([i.uid, i.cat, i.seen, i.ok, i.wrong, i.streak, i.open ? 1 : 0, i.firstT, i.lastT, i.lastWrongT, i.wrongQ || i.q || '', i.wrongAns || i.ans || ''])); ii.free();
    const ir = dbx.prepare('INSERT INTO rounds VALUES(?,?,?,?,?,?)');
    d.rounds.forEach(r => ir.run([r.t, new Date(r.t).toISOString(), r.mode, r.n, r.ok, (r.cats || []).join(',')])); ir.free();
    dbx.run("CREATE VIEW wrong_top AS SELECT uid, cat, wrong, seen, ROUND(100.0*wrong/seen,1) AS wrong_pct, open, q, ans FROM items WHERE wrong>0 ORDER BY wrong DESC, wrong_pct DESC;");
    const bytes = dbx.export(); dbx.close(); return bytes;
  }

  const api = {
    MASTER_STREAK, attemptKey, roundKey, applyAttempt, rebuildItems, mergeAttempts, mergeRounds, summarize, topMissed, reviewPriority, pickReview, toJSONText, parseExport,
    init, kind: () => kind, allData, record, recordRound, importData, clearAll, exportText, exportSQLite
  };
  if (typeof module !== 'undefined' && module.exports) module.exports = api; else root.QuizDB = api;
})(typeof self !== 'undefined' ? self : this);
