/* SPDX-License-Identifier: CC-BY-NC-4.0
 * Copyright (c) 2026 안윤준 (An Yoon Joon) <https://github.com/YoonJoonAn>
 * CC BY-NC 4.0: 출처(저작자·원본 주소·라이선스)를 표시하면 복사·수정·공유할 수 있으나 상업적 이용은 금지됩니다.
 * 원본: https://github.com/YoonJoonAn/mes-cmms-agent-edu · 자세한 내용: LICENSE, NOTICE.md
 */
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

  /* ================= 약점 집중 ================= */
  // 영역별 정답률에서 가장 약한 영역을 고른다. 풀이 수가 적은 영역은 전체 평균 쪽으로 끌어당겨(표본 부족 보정)
  // 운 좋게/나쁘게 몇 번 맞힌 것으로 약점이 정해지지 않게 한다. minN 미만으로 푼 영역은 계산에서 뺀다.
  function weakCats(byCat, opts) {
    opts = Object.assign({ minN: 5, prior: 3, top: 3 }, opts || {});
    let n = 0, ok = 0;
    Object.keys(byCat).forEach(c => { n += byCat[c].n; ok += byCat[c].ok; });
    const base = n ? ok / n : 0.6;
    return Object.keys(byCat).filter(c => byCat[c].n >= opts.minN).map(c => {
      const b = byCat[c], sm = (b.ok + opts.prior * base) / (b.n + opts.prior);
      return { cat: c, n: b.n, ok: b.ok, rate: b.ok / b.n, smoothed: sm, weakness: 1 - sm };
    }).sort((a, b) => b.weakness - a.weakness || b.n - a.n || (a.cat < b.cat ? -1 : 1)).slice(0, opts.top);
  }
  // 약점이 클수록 많이, 영역마다 최소 minEach문제(전체가 적으면 균등). 합계는 항상 total.
  function weakQuotas(list, total, minEach) {
    const q = {}; if (!list.length) return q;
    const each = Math.min(minEach == null ? 5 : minEach, Math.floor(total / list.length));
    const w = x => Math.max(0.05, x.weakness), wsum = list.reduce((s, x) => s + w(x), 0), rem = total - each * list.length;
    let used = 0;
    list.forEach(x => { q[x.cat] = each + Math.floor(rem * w(x) / wsum); used += q[x.cat]; });
    for (let left = total - used, i = 0; left > 0; i = (i + 1) % list.length, left--) q[list[i].cat]++; // 남은 개수는 약한 영역부터 1개씩
    return q;
  }

  /* ================= 일별 학습량 ================= */
  // 기기의 시간대 기준 날짜(YYYY-MM-DD). offMin 은 Date.getTimezoneOffset() 값(한국은 -540).
  const dayKey = (t, offMin) => new Date(t - (offMin == null ? new Date(t).getTimezoneOffset() : offMin) * 60000).toISOString().slice(0, 10);
  // 오늘까지 최근 days일의 날짜별 {date, n, ok, rate}. 푼 적 없는 날도 n=0 으로 채운다. cat 을 주면 그 영역만.
  function dailyStats(attempts, days, now, offMin, cat) {
    const off = offMin == null ? new Date(now).getTimezoneOffset() : offMin, map = {};
    attempts.forEach(a => { if (cat && a.cat !== cat) return; const k = dayKey(a.t, off), b = map[k] || (map[k] = { n: 0, ok: 0 }); b.n++; if (a.ok) b.ok++; });
    const out = [];
    for (let i = days - 1; i >= 0; i--) {
      const k = dayKey(now - i * 86400000, off), b = map[k] || { n: 0, ok: 0 };
      out.push({ date: k, n: b.n, ok: b.ok, rate: b.n ? b.ok / b.n : null });
    }
    return out;
  }
  // 연속 학습일: 오늘 푼 기록이 없으면 어제까지 이어진 날수를 센다(아직 오늘이 끝나지 않았으므로).
  function streakDays(attempts, now, offMin) {
    const off = offMin == null ? new Date(now).getTimezoneOffset() : offMin, days = new Set(attempts.map(a => dayKey(a.t, off)));
    let i = days.has(dayKey(now, off)) ? 0 : 1, n = 0;
    while (days.has(dayKey(now - i * 86400000, off))) { n++; i++; }
    return n;
  }

  /* ================= 다른 기기로 옮기기(링크·QR·이동 코드) =================
   * 서버가 없으므로 기록을 압축해 문자열로 만들고, 링크의 # 뒷부분(서버로 전송되지 않는 부분)에 담는다.
   * 풀이의 시각(ms)·문제 번호(uid)·정오·방식을 그대로 보존하므로, 받은 쪽에서 합쳐도(같은 풀이는 중복 안 됨) 원래 기록과 정확히 맞는다.
   * 문제·정답 글은 담지 않는다(받은 쪽이 문제 은행에서 다시 찾는다). */
  const b64url = bytes => { let s = ''; for (let i = 0; i < bytes.length; i += 8192) s += String.fromCharCode.apply(null, bytes.subarray(i, i + 8192)); return btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, ''); };
  const unb64url = str => { const s = atob(str.replace(/-/g, '+').replace(/_/g, '/')); const b = new Uint8Array(s.length); for (let i = 0; i < s.length; i++) b[i] = s.charCodeAt(i); return b; };
  async function pipeBytes(bytes, ts) { return new Uint8Array(await new Response(new Blob([bytes]).stream().pipeThrough(ts)).arrayBuffer()); }

  /* codec(선택): 두 기기가 같은 문제 은행을 쓰면 문제를 글 대신 번호표의 순번으로 보내 크기를 크게 줄인다.
   *   codec = { fp: 번호표 지문, list: 정렬된 uid 목록, cat: uid → 영역 }
   * 번호표에 없는 문제는 따로 글로 담는다. 받는 쪽의 지문이 다르면(문제 은행 버전이 다르면) 읽기를 거부한다. */
  async function packSync(data, opts) {
    opts = opts || {};
    const since = opts.since || 0, att = sortAttempts(data.attempts).filter(a => a.t >= since), rds = data.rounds.filter(r => r.t >= since).sort((a, b) => a.t - b.t);
    const codec = opts.codec || null, pos = codec ? new Map(codec.list.map((u, i) => [u, i])) : null;
    const modes = [], cats = [], uids = [], uidIdx = new Map();
    const idx = (arr, v) => { let i = arr.indexOf(v); if (i < 0) { i = arr.length; arr.push(v); } return i; };
    const t0 = att.length ? att[0].t : 0; let prev = t0; const flat = [];
    att.forEach(a => {
      let ix;
      if (pos && pos.has(a.uid)) ix = pos.get(a.uid);
      else {
        if (!uidIdx.has(a.uid)) { uidIdx.set(a.uid, uids.length); uids.push([a.uid, idx(cats, a.cat)]); }
        ix = (codec ? codec.list.length : 0) + uidIdx.get(a.uid);
      }
      flat.push(ix, (a.ok ? 1 : 0) + 2 * idx(modes, a.mode || ''), a.t - prev); prev = a.t;
    });
    const rflat = []; rds.forEach(r => rflat.push(r.t, idx(modes, r.mode), r.n, r.ok));
    const obj = { v: 1, m: modes, c: cats, u: uids, t0: t0, a: flat, r: rflat };
    if (codec) obj.k = codec.fp;
    const json = JSON.stringify(obj);
    let bytes = new TextEncoder().encode(json), prefix = 'p';
    if (!opts.plain && typeof CompressionStream !== 'undefined') { try { bytes = await pipeBytes(bytes, new CompressionStream('deflate-raw')); prefix = 'z'; } catch (e) { bytes = new TextEncoder().encode(json); } }
    return prefix + b64url(bytes);
  }
  // 링크 전체, "#sync=…", 이동 코드 어느 쪽을 붙여 넣어도 읽는다.
  async function unpackSync(input, codec) {
    let s = String(input || '').trim(); const k = s.indexOf('sync='); if (k >= 0) s = s.slice(k + 5);
    s = s.replace(/[^A-Za-z0-9_-]/g, '');
    if (s.length < 3 || (s[0] !== 'p' && s[0] !== 'z')) throw new Error('이동 코드가 올바르지 않습니다.');
    let bytes; try { bytes = unb64url(s.slice(1)); if (s[0] === 'z') bytes = await pipeBytes(bytes, new DecompressionStream('deflate-raw')); } catch (e) { throw new Error('이동 코드를 읽을 수 없습니다(복사가 잘렸을 수 있습니다).'); }
    let o; try { o = JSON.parse(new TextDecoder().decode(bytes)); } catch (e) { throw new Error('이동 코드를 읽을 수 없습니다.'); }
    if (!o || o.v !== 1 || !Array.isArray(o.a) || !Array.isArray(o.u)) throw new Error('이 앱이 만든 이동 코드가 아닙니다.');
    if (o.k && (!codec || codec.fp !== o.k)) throw new Error('두 기기의 문제 은행 버전이 다릅니다. 이 페이지를 새로고침(Ctrl+Shift+R)해서 최신으로 연 뒤 다시 시도하세요.');
    const base = o.k ? codec.list.length : 0, attempts = []; let t = o.t0;
    for (let i = 0; i + 2 < o.a.length; i += 3) {
      const ix = o.a[i], f = o.a[i + 1]; t += o.a[i + 2];
      let uid, cat;
      if (o.k && ix < base) { uid = codec.list[ix]; cat = codec.cat(uid); }
      else { const u = o.u[ix - base]; if (!u) throw new Error('이동 코드가 손상되었습니다.'); uid = u[0]; cat = o.c[u[1]]; }
      attempts.push({ t: t, uid: uid, cat: cat, ok: (f & 1) === 1, mode: o.m[f >> 1] || '' });
    }
    const rounds = []; for (let i = 0; i + 3 < (o.r || []).length; i += 4) rounds.push({ t: o.r[i], mode: o.m[o.r[i + 1]] || '', n: o.r[i + 2], ok: o.r[i + 3], cats: [] });
    return { attempts, rounds };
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
    weakCats, weakQuotas, dayKey, dailyStats, streakDays, packSync, unpackSync,
    init, kind: () => kind, allData, record, recordRound, importData, clearAll, exportText, exportSQLite
  };
  if (typeof module !== 'undefined' && module.exports) module.exports = api; else root.QuizDB = api;
})(typeof self !== 'undefined' ? self : this);
