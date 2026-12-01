/* 제안실 서버 — 구글 시트에 팀의 제안 자료를 두고, 앱(github.io)의 요청을 받는다.
   사업 자료·사람 이름·금액은 모두 여기(시트)에만 있다. 공개 저장소의 앱 코드에는 넣지 않는다.

   처음 한 번: 편집기에서 setup() 실행 → 허용. 실행 기록에 서버 주소·한 번 누르는 연결 링크가 나온다.
   그 링크를 휴대폰에서 열고 가입하면 맨 처음 가입한 사람은 바로 관리자가 된다. 그다음부터는 관리자가 초대·승인한다. */

const TZ = 'Asia/Seoul';
/* 시트 이름 → 칸 이름. 앱이 쓰는 표 이름(proposals…)과 짝 */
const SHEETS = {
  '사람': ['id', 'name', 'team', 'role', 'status', 'salt', 'pin', 'token', 'at', 'seen'],
  '제안': ['id', 'name', 'org', 'budget', 'due', 'pt', 'stage', 'result', 'pm', 'updBy', 'updAt'],
  '평가': ['id', 'pid', 'name', 'score', 'who', 'st', 'updBy', 'updAt'],
  '요구': ['id', 'pid', 'rid', 'kind', 'name', 'resp', 'page', 'updBy', 'updAt'],
  '체크': ['id', 'pid', 'grp', 'name', 'qty', 'who', 'done', 'by', 'at', 'updBy', 'updAt'],
  '질문': ['id', 'pid', 'q', 'a', 'updBy', 'updAt'],
  '장표': ['id', 'pid', 'no', 'title', 'sec', 'last', 'updBy', 'updAt'],
  '접속': ['at', 'who', 'action', 'dev', 'via'],
};
const TABLE = { proposals: '제안', items: '평가', reqs: '요구', checks: '체크', qas: '질문', slides: '장표' };
const NUM = { budget: 1, stage: 1, score: 1, st: 1, no: 1, sec: 1 };   // 숫자로 돌려줄 칸 (시트에는 글자로 둔다)
const BOOL = { done: 1 };

/* ── 요청 받기 ── 응답은 { ok:true, data } / { ok:false, code, message } */
function doPost(e) { return out_(handle_(parse_(e && e.postData && e.postData.contents))); }
function doGet(e) {
  const p = (e && e.parameter) || {};
  if (!p.action) return HtmlService.createHtmlOutput('제안실 서버가 켜져 있어요. 앱은 GitHub 주소에서 열어 주세요.');
  const res = handle_(p.payload ? parse_(p.payload) : p);
  if (p.callback && /^[\w$.]+$/.test(p.callback)) return ContentService.createTextOutput(p.callback + '(' + JSON.stringify(res) + ')').setMimeType(ContentService.MimeType.JAVASCRIPT);
  return out_(res);
}
function parse_(t) { try { return JSON.parse(t || '{}'); } catch (e) { return {}; } }
function out_(o) { return ContentService.createTextOutput(JSON.stringify(o)).setMimeType(ContentService.MimeType.JSON); }
function fail_(message, code) { return { ok: false, code: code || 'err', message }; }

function handle_(req) {
  try {
    const a = req.action;
    if (a === 'health') return { ok: true, data: { setup: !!prop_('SHEET_ID'), members: prop_('SHEET_ID') ? rows_('사람').filter(u => u.status === 'active').length > 0 : false } };
    if (!prop_('SHEET_ID')) return fail_('서버 준비가 아직 안 됐어요. 관리자가 편집기에서 setup()을 실행해야 해요', 'setup');
    if (a === 'join') return withLock_(() => join_(req));
    if (a === 'login') return login_(req);
    const me = auth_(req.auth);
    if (!me) return fail_('다시 로그인해 주세요', 'auth');
    if (a === 'load') { logSeen_(me, req); return { ok: true, data: load_(me) }; }
    if (a === 'rivals') return { ok: true, data: rivals_(req.pid) };
    if (a === 'put') return withLock_(() => { put_(req.table, [req.row], me); return { ok: true, data: {} }; });
    if (a === 'bulk') return withLock_(() => { put_(req.table, req.rows || [], me); return { ok: true, data: { n: (req.rows || []).length } }; });
    if (a === 'del') return withLock_(() => { del_(req.table, req.id); return { ok: true, data: {} }; });
    if (a === 'approve' || a === 'role') {
      if (me.role !== 'admin') return fail_('관리자만 할 수 있어요', 'perm');
      return withLock_(() => a === 'approve' ? approve_(req.id, req.ok) : role_(req.id, req.role, me));
    }
    return fail_('모르는 요청이에요');
  } catch (e) {
    console.error(e);
    return fail_('서버에서 처리하지 못했어요: ' + String(e && e.message || e).slice(0, 120));
  }
}
function withLock_(fn) {
  const l = LockService.getScriptLock();
  if (!l.tryLock(20000)) return fail_('다른 사람이 저장하는 중이에요. 잠시 후 다시 해 주세요', 'busy');
  try { return fn(); } finally { SpreadsheetApp.flush(); l.releaseLock(); }
}

/* ── 사람·로그인 ── 비밀번호(숫자 6자리)는 무작위 소금과 함께 해시로만 저장한다 */
function hash_(salt, pin) { return Utilities.base64Encode(Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, salt + ':' + pin, Utilities.Charset.UTF_8)); }
const rand_ = n => Utilities.getUuid().replace(/-/g, '').slice(0, n);
function join_(req) {
  const name = String(req.name || '').trim().slice(0, 20), team = String(req.team || '').trim().slice(0, 30), pin = String(req.pin || '');
  if (!name || !/^\d{6}$/.test(pin)) return fail_('이름과 숫자 6자리를 넣어 주세요');
  const ppl = rows_('사람');
  if (ppl.some(u => u.name === name && u.status !== 'rejected')) return fail_('같은 이름이 이미 있어요. 이미 승인받았으면 로그인해 주세요');
  const first = !ppl.some(u => u.status === 'active'), salt = rand_(12);
  writeAll_('사람', ppl.concat([{ id: 'm' + rand_(8), name, team, role: first ? 'admin' : 'member', status: first ? 'active' : 'pending', salt, pin: hash_(salt, pin), token: '', at: now_(), seen: '' }]));
  if (!first) try { MailApp.sendEmail(Session.getEffectiveUser().getEmail(), '[제안실] 가입 신청: ' + name, name + ' (' + team + ') 님이 가입을 신청했어요. 앱 설정 탭에서 승인해 주세요.'); } catch (e) { console.warn('가입 메일', e); }
  return { ok: true, data: { first } };
}
function login_(req) {
  const name = String(req.name || '').trim(), pin = String(req.pin || ''), c = CacheService.getScriptCache(), key = 'fail:' + name;
  const fails = +(c.get(key) || 0);
  if (fails >= 5) return fail_('여러 번 틀려서 10분 동안 막아 뒀어요');
  const ppl = rows_('사람'), u = ppl.find(x => x.name === name && x.status !== 'rejected');
  if (!u || u.pin !== hash_(u.salt, pin)) { c.put(key, String(fails + 1), 600); return fail_('이름이나 숫자 6자리가 맞지 않아요'); }
  if (u.status === 'pending') return fail_('아직 관리자 승인 전이에요. 승인되면 다시 해 주세요');
  if (!u.token) { u.token = rand_(24); writeAll_('사람', ppl); }   // 기기 여러 대에서 같은 열쇠를 쓴다(한 기기 로그인이 다른 기기를 내보내지 않게)
  c.remove(key);
  log_(u, 'login', req.meta);
  return { ok: true, data: { auth: { id: u.id, token: u.token } } };
}
function auth_(a) {
  if (!a || !a.id || !a.token) return null;
  const u = rows_('사람').find(x => x.id === a.id);
  return u && u.status === 'active' && u.token === a.token ? u : null;
}
function approve_(id, ok) {
  const ppl = rows_('사람'), u = ppl.find(x => x.id === id);
  if (!u) return fail_('신청을 찾지 못했어요');
  u.status = ok ? 'active' : 'rejected'; writeAll_('사람', ppl);
  return { ok: true, data: {} };
}
function role_(id, role, me) {
  if (id === me.id) return fail_('내 역할은 바꿀 수 없어요');
  const ppl = rows_('사람'), u = ppl.find(x => x.id === id);
  if (!u) return fail_('사람을 찾지 못했어요');
  u.role = role === 'admin' ? 'admin' : 'member'; writeAll_('사람', ppl);
  return { ok: true, data: {} };
}
/* 접속 기록: 로그인할 때, 그리고 불러오기는 사람마다 30분에 한 번만 적는다 */
function logSeen_(me, req) {
  const c = CacheService.getScriptCache(), k = 'seen:' + me.id;
  if (c.get(k)) return; c.put(k, '1', 1800); log_(me, 'load', req.meta);
}
function log_(u, action, meta) {
  meta = meta || {};
  sh_('접속').appendRow([now_(), u.name, action, String(meta.dev || ''), String(meta.via || '')]);
}

/* ── 자료 ── 팀 규모(수십 명·제안 수십 건)라 한 번에 모두 보낸다 */
function load_(me) {
  const ppl = rows_('사람'), d = { me: pub_(me), members: ppl.filter(u => u.status === 'active').map(pub_), rivals: [] };
  if (me.role === 'admin') d.pending = ppl.filter(u => u.status === 'pending').map(u => ({ id: u.id, name: u.name, team: u.team, at: u.at.slice(0, 10) }));
  else d.pending = [];
  Object.keys(TABLE).forEach(t => { d[t] = rows_(TABLE[t]).map(typed_); });
  return d;
}
const pub_ = u => ({ id: u.id, name: u.name, team: u.team, role: u.role });   // 비밀번호 해시·열쇠는 절대 보내지 않는다
function typed_(r) {
  const o = {};
  Object.keys(r).forEach(k => {
    if (k === '_row' || k === 'updBy' || k === 'updAt') return;
    const v = r[k];
    o[k] = NUM[k] ? (v === '' ? '' : Number(v)) : BOOL[k] ? (v === true || v === 'TRUE' || v === 'true' || v === '1') : v;
  });
  return o;
}
function put_(table, list, me) {
  const name = TABLE[table]; if (!name) throw new Error('모르는 표: ' + table);
  const cols = SHEETS[name], rows = rows_(name), byId = {};
  rows.forEach(r => { byId[r.id] = r; });
  list.forEach(p => {
    if (!p || !p.id) return;
    const r = byId[p.id] || (byId[p.id] = rows[rows.push({ id: String(p.id) }) - 1]);
    cols.forEach(k => { if (k in p && k !== 'id') r[k] = p[k] === true ? 'TRUE' : p[k] === false ? 'FALSE' : String(p[k] == null ? '' : p[k]); });
    r.updBy = me.name; r.updAt = now_();
  });
  writeAll_(name, rows);
}
function del_(table, id) {
  const name = TABLE[table]; if (!name) throw new Error('모르는 표: ' + table);
  writeAll_(name, rows_(name).filter(r => r.id !== id));
  if (table === 'proposals') Object.keys(TABLE).slice(1).forEach(t => {   // 제안을 지우면 딸린 자료도 함께
    const n = TABLE[t], all = rows_(n), keep = all.filter(r => r.pid !== id);
    if (keep.length !== all.length) writeAll_(n, keep);
  });
}

/* ── 경쟁사 미리 보기 (개찰알림의 전적 자료를 읽기만) ──
   개찰알림 서버가 매시 자기 시트의 '공유' 탭에 최근 1년 전적(JSON, 4만 자씩 A열)을 써 둔다 — 올포오션도 같은 곳을 읽는다.
   제안 하나의 발주기관·사업명으로 같은 기관 입찰과 비슷한 사업을 골라 보낸다. 개찰알림 쪽은 아무것도 바꾸지 않는다 */
const G2B_BOOK = '17bl-lpuAWV4LojDycIWSeraQNkW3-KLxmHXUygFAB2U';   // 개찰알림 데이터 시트 (올포오션 Code.gs 와 같은 값)
const STOP_ = /^(사업|구축|용역|및|위한|기반|시스템|정보시스템|개선|고도화|유지관리|운영|위탁|차|년|년도|\d+(차|년|년도)?|\(.*\))$/;
const coN_ = n => String(n || '').replace(/\(주\)|㈜|주식회사|\(유\)|\s/g, '').toLowerCase();
function g2b_() {
  const C = CacheService.getScriptCache(), hit = C.get('g2b:meta');
  if (hit) { const n = +hit, parts = C.getAll(Array.from({ length: n }, (_, i) => 'g2b:' + i)); if (Object.keys(parts).length === n) return JSON.parse(Array.from({ length: n }, (_, i) => parts['g2b:' + i]).join('')); }
  const sh = SpreadsheetApp.openById(prop_('G2B_BOOK') || G2B_BOOK).getSheetByName('공유');
  if (!sh || sh.getLastRow() < 1) return null;
  const j = sh.getRange(1, 1, sh.getLastRow(), 1).getValues().map(r => r[0]).join('');
  // 캐시 한 칸은 100KB — 한글은 3바이트라 3만 자씩 나눠 넣는다
  try { const ch = {}, n = Math.ceil(j.length / 30000); for (let i = 0; i < n; i++) ch["g2b:" + i] = j.slice(i * 30000, (i + 1) * 30000); C.putAll(ch, 1800); C.put('g2b:meta', String(n), 1800); } catch (e) { console.warn('전적 캐시', e); }
  return JSON.parse(j);
}
const words_ = t => String(t || '').replace(/[()·,\[\]]/g, ' ').split(/\s+/).map(w => w.replace(/(의|을|를|에|과|와)$/, '')).filter(w => w.length >= 2 && !STOP_.test(w));
function rivals_(pid) {
  const p = rows_('제안').find(r => r.id === pid);
  if (!p) return { list: [], top: [], note: '제안을 찾지 못했어요' };
  let d; try { d = g2b_(); } catch (e) { return { list: [], top: [], note: '개찰알림 자료를 열지 못했어요: ' + String(e.message || e).slice(0, 80) }; }
  if (!d || !d.bids) return { list: [], top: [], note: '개찰알림에 아직 전적 자료가 없어요' };
  const ours = (d.settings && d.settings.ours || []).map(coN_).filter(Boolean);
  const rivals = [].concat.apply([], (d.settings && d.settings.rivals || []).map(g => String(g).split('/'))).map(coN_).filter(Boolean);
  const isUs = (n, cons) => { n = coN_(n); return ours.some(o => n.indexOf(o) >= 0) || (cons && n.indexOf(coN_(cons)) >= 0); };
  const org = coN_(p.org), kw = words_(p.name);
  const hits = [];
  d.bids.forEach(b => {
    const bo = coN_(b.org), same = !!org && (bo.indexOf(org) >= 0 || org.indexOf(bo) >= 0) && bo.length > 1;
    const score = kw.filter(w => String(b.name).indexOf(w) >= 0).length;
    if (!same && score < 2) return;   // 같은 기관이면 모두, 다른 기관은 사업명 낱말이 2개 이상 겹칠 때
    const bd = (b.b || []).map(x => ({ rank: +x[0] || 0, name: String(x[1]), rate: +x[2] || 0 }));
    const won = bd.filter(x => x.rank === 1)[0] || bd[0] || null, us = bd.filter(x => isUs(x.name, b.cons))[0] || null;
    hits.push({ score: score + (same ? 2 : 0), same, dt: String(b.dt).slice(0, 10), name: b.name, org: b.org, n: b.prtcpt || bd.length,
      winner: won ? won.name : '', wonUs: !!(won && us && won.name === us.name), us: us ? { rank: us.rank, rate: us.rate } : null,
      rivals: bd.filter(x => !isUs(x.name, b.cons) && rivals.some(r => coN_(x.name).indexOf(r) >= 0)).map(x => ({ name: x.name, rank: x.rank })), all: bd });
  });
  hits.sort((a, b) => b.score - a.score || b.dt.localeCompare(a.dt));
  const list = hits.slice(0, 8), met = {};
  hits.slice(0, 30).forEach(h => h.all.forEach(x => {   // 비슷한 입찰에서 자주 만난 업체(우리 빼고)
    if (isUs(x.name)) return; const k = coN_(x.name); met[k] = met[k] || { name: x.name, n: 0, won: 0 }; met[k].n++; if (x.rank === 1) met[k].won++;
  }));
  list.forEach(h => { delete h.all; delete h.score; });
  const top = Object.keys(met).map(k => met[k]).filter(m => m.n >= 2).sort((a, b) => b.n - a.n || b.won - a.won).slice(0, 5);
  return { list, top, total: hits.length, note: hits.length ? '' : '같은 기관·비슷한 사업의 지난 입찰이 아직 없어요' };
}

/* ── 시트 ── 한 요청 안에서 스프레드시트는 한 번만 열고, 같은 시트는 한 번만 읽는다 */
let ss0_ = null, sh0_ = {}, rows0_ = {};
function prop_(k) { return PropertiesService.getScriptProperties().getProperty(k); }
function ss_() { return ss0_ || (ss0_ = SpreadsheetApp.openById(prop_('SHEET_ID'))); }
function sh_(name) { return sh0_[name] || (sh0_[name] = ss_().getSheetByName(name)); }
function rows_(name) {
  if (!rows0_[name]) {
    const s = sh_(name), v = s.getDataRange().getValues(), h = v.shift().map(String);
    rows0_[name] = v.filter(r => r[0] !== '').map(r => { const o = {}; h.forEach((k, j) => { o[k] = cellIn_(r[j]); }); return o; });
  }
  return rows0_[name].map(o => Object.assign({}, o));
}
/* 시트 전체를 한 번에 다시 쓴다(한 칸씩 쓰지 않는다). 칸 서식은 글자(@) — 날짜·쪽 번호를 시트가 바꾸지 않게 */
function writeAll_(name, rows) {
  const cols = SHEETS[name], s = sh_(name), n = rows.length, last = s.getLastRow();
  if (last > 1) s.getRange(2, 1, last - 1, cols.length).clearContent();
  if (n) s.getRange(2, 1, n, cols.length).setNumberFormat('@').setValues(rows.map(r => cols.map(k => r[k] == null ? '' : String(r[k]))));
  rows0_[name] = rows.map(o => Object.assign({}, o));
}
const cellIn_ = v => v instanceof Date ? Utilities.formatDate(v, TZ, 'yyyy-MM-dd') : String(v == null ? '' : v);
const now_ = () => Utilities.formatDate(new Date(), TZ, "yyyy-MM-dd'T'HH:mm:ss");

/* ── 처음 한 번 (편집기에서 실행) ── 시트를 만들고 서버 주소·연결 링크를 실행 기록에 적는다 */
function setup() {
  const P = PropertiesService.getScriptProperties();
  let ss = null;
  if (prop_('SHEET_ID')) try { ss = SpreadsheetApp.openById(prop_('SHEET_ID')); } catch (e) { ss = null; }
  if (!ss) { ss = SpreadsheetApp.create('제안실 자료'); P.setProperty('SHEET_ID', ss.getId()); }
  Object.keys(SHEETS).forEach(name => {
    const s = ss.getSheetByName(name) || ss.insertSheet(name), cols = SHEETS[name];
    s.getRange(1, 1, 1, cols.length).setValues([cols]).setFontWeight('bold');
    s.setFrozenRows(1); s.getRange(1, 1, s.getMaxRows(), cols.length).setNumberFormat('@');
  });
  const s1 = ss.getSheetByName('Sheet1') || ss.getSheetByName('시트1'); if (s1 && ss.getSheets().length > 1) ss.deleteSheet(s1);
  const url = ScriptApp.getService().getUrl() || '(배포 후 다시 실행하면 나와요)';
  console.log('✓ 준비 끝\n서버 주소: ' + url + '\n자료 시트: ' + ss.getUrl() +
    '\n\n휴대폰에서 아래 링크를 열고 가입하면 맨 처음 가입한 사람이 관리자가 돼요:\nhttps://friese8807.github.io/proposal-room/?join#setup=' + encodeURIComponent(url));
}
/* 편집기에서 실행: 서버 상태를 한 줄로 */
function healthCheck() {
  const t = Date.now(), r = handle_({ action: 'health' });
  console.log((r.ok ? '✓ 정상 ' : '✗ ') + JSON.stringify(r.data || r.message) + ' · ' + (Date.now() - t) + 'ms');
}
