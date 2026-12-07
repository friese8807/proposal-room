/* 제안실 서버 — 구글 시트에 팀의 제안 자료를 두고, 앱(github.io)의 요청을 받는다.
   사업 자료·사람 이름·금액은 모두 여기(시트)에만 있다. 공개 저장소의 앱 코드에는 넣지 않는다.

   처음 한 번: 편집기에서 setup() 실행 → 허용. 실행 기록에 서버 주소·한 번 누르는 연결 링크가 나온다.
   그 링크를 휴대폰에서 열고 가입하면 맨 처음 가입한 사람은 바로 관리자가 된다. 그다음부터는 관리자가 초대·승인한다. */

const TZ = 'Asia/Seoul';
/* 시트 이름 → 칸 이름. 앱이 쓰는 표 이름(proposals…)과 짝 */
const SHEETS = {
  '사람': ['id', 'name', 'team', 'role', 'status', 'salt', 'pin', 'token', 'at', 'seen'],
  '제안': ['id', 'name', 'org', 'budget', 'due', 'pt', 'stage', 'result', 'pm', 'notice', 'refReq', 'posted', 'grp', 'pgMax', 'updBy', 'updAt', 'ptPdf', 'spgMax', 'pmName', 'sales', 'files', 'bidRate', 'floor', 'evalRule'],   // evalRule = RFP 평가 방식(차등점수제 적용·등급 비율·근거 문장)   // files = 제출본 경로 JSON {m 제안서, s 요약본, p 발표}, bidRate·floor = 투찰률·낙찰하한율(%)   // pmName·sales = 제안 PM·담당영업 이름(사업지원그룹 주간 현황 기준)   // spgMax = 요약본 쪽수 한도(RFP), ptPdf = 발표자료 PDF(구글 드라이브 파일 id), posted = 공고일, grp = 담당그룹(해양·SD·DX…), pgMax = 제안서 쪽수 한도
  // 아래 세 시트는 Claude 예약 작업(평일 아침·점심)이 채운다: RFP 분석 요약·비슷한 지난 사업·참고할 장표(회사 NAS)
  '참고': ['id', 'pid', 'cat', 'item', 'title', 'project', 'year', 'kind', 'tier', 'no', 'path', 'why', 'at'],
  'RFP분석': ['pid', 'at', 'summary', 'similar'],
  'RFP본문': ['no', 'at', 'name', 'text'],   // 긴 RFP는 4만5천 자씩 나눠 no, no#2, no#3 … 줄로
  // 전략 탭: Claude 예약 작업이 경쟁사·우리 강점·지난 사업을 보고 채운다(JSON 글). 할 일은 팀이 체크·추가한다
  '전략': ['pid', 'at', 'go', 'goWhy', 'themes', 'rivals', 'fits', 'price', 'risks'],
  '할일': ['id', 'pid', 'due', 'task', 'who', 'done', 'by', 'at', 'src', 'st', 'updBy', 'updAt', 'ref'],   // st = 전략 번호(1~3, 빈칸 = 공통), ref = 참고 제안서 JSON {p,y,k,no,path}
  // 회사 정보: 제약사항 자동 점검의 기준(면허·직접생산 품목·인증·규모·신용등급·자격증·근무 거점·강점·대표 실적)
  '회사': ['id', 'kind', 'name', 'note', 'updBy', 'updAt'],
  '목차': ['id', 'pid', 'ord', 'num', 'lvl', 'title', 'how', 'rid', 'item', 'pg', 'spg', 'who', 'who2', 'st', 'due', 'updBy', 'updAt'],   // 스토리보드 목차: lvl 1=장 2=절 3=항, pg 분량(쪽), spg 요약본 쪽, who/who2 담당(정/부), st 0~3
  '일정': ['id', 'pid', 'd', 'lane', 'title', 'done', 'updBy', 'updAt'],
  '계획서': ['id', 'pid', 'at', 'abbr', 'client', 'period', 'scope', 'goals', 'related', 'traits', 'brisks', 'vocs', 'swot', 'rplans', 'csf', 'etc', 'updBy', 'updAt'],   // 제안전략계획서(id = pid). 목록·표 칸은 JSON 글자   // 스토리보드 일정: lane 서류준비·제안서·발표자료·내외부 점검
  '평가': ['id', 'pid', 'name', 'score', 'who', 'st', 'cat', 'desc', 'updBy', 'updAt', 'exp', 'expWhy', 'grade'],   // grade = 차등점수제 등급·비율(RFP 기준, 예: 수100·우90·미80·양70·가60)   // exp = 정량 예상 점수, expWhy = RFP 산식과 계산 근거
  '요구': ['id', 'pid', 'rid', 'kind', 'name', 'resp', 'page', 'detail', 'updBy', 'updAt'],
  '체크': ['id', 'pid', 'grp', 'name', 'qty', 'who', 'done', 'by', 'at', 'updBy', 'updAt'],
  '질의': ['id', 'pid', 'kind', 'due', 'q', 'a', 'done', 'updBy', 'updAt'],   // 사전규격 의견·RFP 질의: 마감·내용·답변
  '질문': ['id', 'pid', 'q', 'a', 'updBy', 'updAt', 'toc'],   // toc = 관련 스토리보드 목차 id — 답변 담당은 그 목차의 담당(정·부)을 따른다
  '장표': ['id', 'pid', 'no', 'title', 'sec', 'last', 'updBy', 'updAt', 'sc'],   // sc = 그 장의 발표 스크립트
  '접속': ['at', 'who', 'action', 'dev', 'via'],
  // 지운 자료 보관(되살리기용): 무엇을 누가 언제 지웠는지와 지운 줄 그대로(JSON)
  '휴지통': ['at', 'who', 'table', 'id', 'data'],
};
const TABLE = { proposals: '제안', items: '평가', reqs: '요구', checks: '체크', qas: '질문', inqs: '질의', slides: '장표', acts: '할일', company: '회사', toc: '목차', miles: '일정', plan: '계획서' };
const NUM = { budget: 1, stage: 1, score: 1, exp: 1, st: 1, no: 1, sec: 1, year: 1, ord: 1, lvl: 1, pg: 1, spg: 1, pgMax: 1 };   // 숫자로 돌려줄 칸 (시트에는 글자로 둔다)
const BOOL = { done: 1 };

/* ── 요청 받기 ── 응답은 { ok:true, data } / { ok:false, code, message } */
/* 속도(2026-12, 올포오션과 같은 방법): Utilities.formatDate 는 부를 때마다 구글 서버를 거쳐 느리다(목록 수백 줄이면 수십 초).
   1990년 이후 한국 시각은 늘 UTC+9 라 계산으로 바로 만들고, 그 전(시트의 '시각만' 칸 = 1899-12-30)이나 처음 보는 형식은 Utilities 로 하고 결과를 기억한다 */
var kstF0_ = {};
function kstFmt_(d, f) {
  var t = (d instanceof Date ? d : new Date(d)).getTime();
  if (t > 6.3e11) {
    var z = new Date(t + 324e5), x = z.toISOString(), Y = x.slice(0, 4), M = x.slice(5, 7), D = x.slice(8, 10), h = x.slice(11, 13), m = x.slice(14, 16), s = x.slice(17, 19);
    switch (f) {
      case 'yyyy-MM-dd': return Y + '-' + M + '-' + D;
      case 'yyyyMMdd': return Y + M + D;
      case 'yyyyMMddHHmm': return Y + M + D + h + m;
      case 'yyyy-MM-dd HH:mm': return Y + '-' + M + '-' + D + ' ' + h + ':' + m;
      case 'yyyy-MM-dd HH:mm:ss': return Y + '-' + M + '-' + D + ' ' + h + ':' + m + ':' + s;
      case "yyyy-MM-dd'T'HH:mm": return Y + '-' + M + '-' + D + 'T' + h + ':' + m;
      case "yyyy-MM-dd'T'HH:mm:ss": return Y + '-' + M + '-' + D + 'T' + h + ':' + m + ':' + s;
      case 'MM/dd HH:mm': return M + '/' + D + ' ' + h + ':' + m;
      case 'MM-dd HH:mm': return M + '-' + D + ' ' + h + ':' + m;
      case 'HH:mm': return h + ':' + m;
      case 'HH:mm:ss': return h + ':' + m + ':' + s;
      case 'H': return String(+h);
      case 'u': return String(z.getUTCDay() || 7);
    }
  }
  var k = f + '|' + t;
  return kstF0_[k] || (kstF0_[k] = Utilities.formatDate(new Date(t), 'Asia/Seoul', f));
}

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
    if (a === 'probeDocs') return probeDocs_(req.no);   // 점검용(로그인 없이, 시간당 6번): 공고 첨부를 읽어 건수만 돌려준다
    if (a === 'health') return { ok: true, data: { setup: !!prop_('SHEET_ID'), members: prop_('SHEET_ID') ? rows_('사람').filter(u => u.status === 'active').length > 0 : false } };
    if (!prop_('SHEET_ID')) return fail_('서버 준비가 아직 안 됐어요. 관리자가 편집기에서 setup()을 실행해야 해요', 'setup');
    if (a === 'join') return withLock_(() => join_(req));
    if (a === 'login') return login_(req);
    const me = auth_(req.auth);
    if (!me) return fail_('다시 로그인해 주세요', 'auth');
    if (a === 'load') { logSeen_(me, req); try { resultSync_(me); } catch (e) { console.warn('개찰결과', e); } try { notifyDaily_(); } catch (e) { console.warn('알림', e); } const d = load_(me); d.tg = tgState_(me); return { ok: true, data: d }; }
    if (a === 'tgSet') { if (me.role !== 'admin') return fail_('관리자만 할 수 있어요', 'perm'); return tgSet_(String(req.token || '').trim()); }
    if (a === 'tgLink') return { ok: true, data: tgLink_(me) };
    if (a === 'tgCheck') { tgPoll_(); return { ok: true, data: tgState_(me) }; }
    if (a === 'tgTest') { const ok = tgSend_(me.id, '[제안실] 텔레그램 알림 연결 시험이에요. 이 메시지가 보이면 성공!'); return ok ? { ok: true, data: {} } : fail_('보내지 못했어요. 연결을 다시 해 주세요'); }
    if (a === 'tgOff') { const m = tgMap_(); delete m[me.id]; tgSave_(m); return { ok: true, data: tgState_(me) }; }
    if (a === 'rivals') return { ok: true, data: rivals_(req.pid) };
    if (a === 'doneBids') return { ok: true, data: doneBids_() };
    if (a === 'notices') return { ok: true, data: notices_(req.q) };
    if (a === 'noticeDocs') return { ok: true, data: noticeDocs_(req.no) };
    if (a === 'ptUp') return withLock_(() => ptUp_(req, me));
    if (a === 'ptGet') return ptGet_(String(req.id || ''));
    if (a === 'docsSync') return docsSync_(String(req.pid || ''));
    if (a === 'refNow') return refNow_(String(req.pid || ''), me);
    if (a === 'riskCheck') return riskCheck_(String(req.pid || ''), !!req.force);
    if (a === 'routineSet') { if (me.role !== 'admin') return fail_('관리자만 할 수 있어요', 'perm');
      const t = String(req.token || '').trim(); if (!/^sk-ant-[\w-]{20,}$/.test(t)) return fail_('열쇠 모양이 아니에요(sk-ant-… 로 시작)');
      PropertiesService.getScriptProperties().setProperty('ROUTINE_TOKEN', t); return { ok: true, data: {} }; }
    if (a === 'kwGet') return { ok: true, data: { words: kwList_(), custom: !!prop_('KW') } };
    if (a === 'kwSet') { if (me.role !== 'admin') return fail_('관리자만 할 수 있어요', 'perm'); return kwSet_(req); }
    if (a === 'g2bConn') { if (me.role !== 'admin') return fail_('관리자만 할 수 있어요', 'perm'); return g2bConn_(req); }
    if (a === 'put') return withLock_(() => { put_(req.table, [req.row], me); return { ok: true, data: {} }; });
    if (a === 'bulk') return withLock_(() => { put_(req.table, req.rows || [], me); return { ok: true, data: { n: (req.rows || []).length } }; });
    // 스토리보드 엑셀 가져오기: 한 제안의 목차·일정을 통째로 바꾸기 전에 지운다(휴지통에 남김). 이 두 표만
    if (a === 'delPid') { if (!/^(toc|miles)$/.test(req.table) || !req.pid) return fail_('지울 대상이 없어요');
      return withLock_(() => { const name = TABLE[req.table], all0 = rows_(name), gone = all0.filter(r => r.pid === req.pid), at = now_();
        if (gone.length) { const sh = sh_('휴지통'); sh.getRange(sh.getLastRow() + 1, 1, gone.length, 5).setNumberFormat('@').setValues(gone.map(r => [at, me.name, req.table, r.id, JSON.stringify(r)])); writeAll_(name, all0.filter(r => r.pid !== req.pid)); }
        log_(me, 'delPid ' + req.table + ' ' + req.pid + ' ' + gone.length); return { ok: true, data: { n: gone.length } }; }); }
    if (a === 'del') { if (!req.id) return fail_('지울 대상이 없어요'); return withLock_(() => { del_(req.table, String(req.id), me); log_(me, 'del ' + req.table + ' ' + req.id, req.meta); return { ok: true, data: {} }; }); }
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
  d.g2b = { search: !!(prop_('G2B_URL') && prop_('G2B_TOKEN')) }; d.routine = !!prop_('ROUTINE_TOKEN');
  // 관리자에게만: 서버 권한(드라이브 등)이 빠졌으면 바로 허용하러 가는 링크
  if (me.role === 'admin') { try { const ai = ScriptApp.getAuthorizationInfo(ScriptApp.AuthMode.FULL); if (ai.getAuthorizationStatus() === ScriptApp.AuthorizationStatus.REQUIRED) d.authUrl = ai.getAuthorizationUrl(); } catch (e) {} }
  if (me.role === 'admin') d.pending = ppl.filter(u => u.status === 'pending').map(u => ({ id: u.id, name: u.name, team: u.team, at: u.at.slice(0, 10) }));
  else d.pending = [];
  try { autoSync_(); } catch (e) { console.warn('상세 자동 채우기', e); }
  try { postedSync_(); } catch (e) { console.warn('공고일 채우기', e); }
  try { d.cal = calSync_(); } catch (e) { d.cal = { err: String(e.message || e).slice(0, 120) }; console.warn('제안 일정 캘린더', e); }
  Object.keys(TABLE).forEach(t => { d[t] = rows_(TABLE[t]).map(typed_); });
  const PJ = ['client', 'goals', 'related', 'traits', 'brisks', 'vocs', 'swot', 'rplans', 'csf', 'etc'];
  d.plan = (d.plan || []).map(r => { PJ.forEach(k => { try { r[k] = r[k] ? JSON.parse(r[k]) : null; } catch (e) { r[k] = null; } }); return r; });
  const J = (v, d0) => { try { const x = JSON.parse(v); return x == null ? d0 : x; } catch (e) { return v ? String(v).split('\n') : d0; } };
  d.refs = rows_('참고').map(typed_);
  d.rfpa = rows_('RFP분석').filter(r => r.pid).map(r => ({ id: r.pid, pid: r.pid, at: r.at, summary: J(r.summary, []), similar: J(r.similar, []) }));
  d.strat = rows_('전략').filter(r => r.pid).map(r => ({ id: r.pid, pid: r.pid, at: r.at, go: r.go, goWhy: r.goWhy, themes: J(r.themes, []), rivals: J(r.rivals, []), fits: J(r.fits, []), price: r.price, risks: J(r.risks, []) }));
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
/* ── 개찰결과 자동 정리 ── 개찰알림이 모은 '결과' 시트에서 우리 제안의 공고번호(없으면 사업명)를 찾아
   결과 칸에 '1위/2위… (N개사·1순위 ○○)'를 적고 단계를 '결과'로 옮긴다. 30분에 한 번만 본다. PM에게 텔레그램도 */
function resultSync_(me) {
  const C = CacheService.getScriptCache(); if (C.get('resSync')) return; C.put('resSync', '1', 1800);
  const ps = rows_('제안').filter(p => +p.stage < 5 && !p.result); if (!ps.length) return;
  const sh = SpreadsheetApp.openById(prop_('G2B_BOOK') || G2B_BOOK).getSheetByName('결과'), n = sh ? sh.getLastRow() : 0; if (n < 2) return;
  const norm = t => String(t || '').replace(/\[[^\]]*\]/g, '').replace(/[\s`'"()·]/g, '');
  const res = sh.getRange(2, 10, n - 1, 1).getValues().map(r => { try { return JSON.parse(r[0]); } catch (e) { return null; } }).filter(Boolean);
  const put = [], msgs = [];
  ps.forEach(p => {
    const hit = res.filter(r => p.notice ? r.no === p.notice : norm(r.name) && norm(r.name) === norm(p.name)).pop(); if (!hit) return;
    let result = '';
    if (hit.status === '유찰') result = '유찰';
    else if (hit.mine && hit.mine.rank) result = hit.mine.rank + '위 (' + hit.prtcpt + '개사' + (hit.mine.rank > 1 && hit.top ? '·1순위 ' + hit.top.name.replace(/주식회사|\(주\)|㈜/g, '').trim() : '') + ')';
    else if (hit.status === '개찰완료') result = '순위 없음 (1순위 ' + (hit.top ? hit.top.name.replace(/주식회사|\(주\)|㈜/g, '').trim() : '-') + ')';
    if (!result) return;
    put.push({ id: p.id, result: result, stage: 5, notice: p.notice || hit.no });
    msgs.push([p.pm, '[제안실] 개찰결과: ' + p.name + ' — ' + result]);
  });
  if (!put.length) return;
  withLock_(() => { put_('proposals', put, { name: '개찰알림' }); return {}; });
  msgs.forEach(m => { try { tgSend_(m[0], m[1]); } catch (e) {} });
}

/* ── 텔레그램 알림 ── 팀 봇 하나(스크립트 속성 TG_TOKEN, 관리자가 앱 설정에서 넣음). 팀원마다 '연결'을 누르면
   t.me/봇?start=코드 로 봇을 시작하고, 서버가 봇에 온 /start 코드로 그 사람의 대화방 번호를 찾아 TG_MAP 에 기억한다.
   알림(하루 한 번, 오전 8시 이후 첫 접속 때 — 따로 트리거를 걸면 notifyDaily 를 매일 아침 실행):
   · 제출 마감 3일 전 · 발표 전날 → PM + 그 제안의 평가항목·스토리보드 담당
   · 배점 10점 이상 평가항목이 '늦음'이 되면 → 그 항목 담당 (같은 단계로는 한 번만) */
const SP_ = () => PropertiesService.getScriptProperties();
const tgMap_ = () => { try { return JSON.parse(SP_().getProperty('TG_MAP') || '{}'); } catch (e) { return {}; } };
const tgSave_ = m => SP_().setProperty('TG_MAP', JSON.stringify(m));
function tgApi_(method, payload) {
  const t = SP_().getProperty('TG_TOKEN'); if (!t) return null;
  try { return JSON.parse(UrlFetchApp.fetch('https://api.telegram.org/bot' + t + '/' + method, { method: 'post', muteHttpExceptions: true, payload: payload || {} }).getContentText()); }
  catch (e) { return null; }
}
function tgSet_(token) {
  if (!/^\d{6,12}:[\w-]{30,}$/.test(token)) return fail_('봇 토큰 모양이 아니에요(숫자:영문). BotFather가 준 토큰 전체를 넣어 주세요');
  const P = SP_(); P.setProperty('TG_TOKEN', token);
  const me = tgApi_('getMe'); if (!me || !me.ok) { P.deleteProperty('TG_TOKEN'); return fail_('봇 토큰이 맞지 않아요'); }
  P.setProperty('TG_BOT', me.result.username); return { ok: true, data: { bot: me.result.username } };
}
function tgState_(me) { const bot = SP_().getProperty('TG_BOT') || ''; return { bot: bot, on: !!(bot && tgMap_()[me.id]) }; }
function tgLink_(me) {
  const bot = SP_().getProperty('TG_BOT'); if (!bot) return { url: '' };
  const code = Utilities.getUuid().replace(/-/g, '').slice(0, 16); SP_().setProperty('TGC_' + code, me.id);
  return { url: 'https://t.me/' + bot + '?start=' + code };
}
function tgPoll_() {   // 봇에 온 '/start 코드'로 대화방 번호를 찾아 저장
  const P = SP_(), u = tgApi_('getUpdates', { offset: String(Number(P.getProperty('TG_OFF') || 0) + 1) }); if (!u || !u.ok) return;
  const m = tgMap_(); let last = 0;
  (u.result || []).forEach(x => { last = Math.max(last, x.update_id); const msg = x.message; if (!msg || !msg.text) return;
    const c = (msg.text.match(/^\/start\s+(\w{16})/) || [])[1], who = c && P.getProperty('TGC_' + c);
    if (who) { m[who] = String(msg.chat.id); P.deleteProperty('TGC_' + c); tgApi_('sendMessage', { chat_id: String(msg.chat.id), text: '[제안실] 알림이 연결됐어요. 제출 3일 전·발표 전날·늦은 평가항목을 알려 드려요.' }); } });
  if (last) P.setProperty('TG_OFF', String(last));
  tgSave_(m);
}
function tgSend_(memberId, text) {
  const chat = tgMap_()[memberId]; if (!chat) return false;
  const r = tgApi_('sendMessage', { chat_id: chat, text: text.slice(0, 4000), disable_web_page_preview: 'true' }); return !!(r && r.ok);
}
function notifyDaily() { notifyDaily_(true); }
function notifyDaily_(force) {
  const P = SP_(), now = new Date(), today = kstFmt_(now, 'yyyy-MM-dd');
  if (!P.getProperty('TG_TOKEN') || (!force && (Number(kstFmt_(now, 'H')) < 8 || P.getProperty('NOTIFY_DAY') === today))) return;
  P.setProperty('NOTIFY_DAY', today);
  tgPoll_();
  const dd = d => d ? Math.round((new Date(String(d).slice(0, 10) + 'T00:00:00+09:00') - new Date(today + 'T00:00:00+09:00')) / 864e5) : null;
  const items = rows_('평가'), toc = rows_('목차'), out = {}, add = (who, line) => { if (who) (out[who] = out[who] || []).push(line); };
  const APP = 'https://friese8807.github.io/proposal-room/';
  let sent = {}; try { sent = JSON.parse(P.getProperty('LATE_SENT') || '{}'); } catch (e) {}
  rows_('제안').filter(p => +p.stage < 5).forEach(p => {
    const team = {}; team[p.pm] = 1;
    items.filter(i => i.pid === p.id && i.who).forEach(i => { team[i.who] = 1; });
    toc.filter(t => t.pid === p.id).forEach(t => { if (t.who) team[t.who] = 1; if (t.who2) team[t.who2] = 1; });
    const ds = dd(p.due), dp = dd(p.pt);
    if (+p.stage < 3 && ds === 3) Object.keys(team).forEach(w => add(w, '📮 제출 3일 전: ' + p.name + ' (마감 ' + String(p.due).slice(5, 16).replace('T', ' ') + ')'));
    if (dp === 1) Object.keys(team).forEach(w => add(w, '🎤 내일 발표: ' + p.name + ' (' + String(p.pt).slice(5, 10) + ')'));
    if (+p.stage < 3 && ds != null) items.filter(i => i.pid === p.id && i.who && +i.score >= 10).forEach(i => {   // 앱의 '늦은 항목'과 같은 기준
      const st = +i.st || 0, isLate = st < 3 && ((st === 0 && ds <= 10) || (st === 1 && ds <= 5) || (st === 2 && ds <= 2)), k = i.id + ':' + st;
      if (isLate && !sent[k]) { sent[k] = today; add(i.who, '⏰ 늦은 평가항목: ' + p.name + ' — ' + i.name + ' (' + i.score + '점, ' + ['미착수', '작성 중', '검토'][st] + ', 마감 D-' + ds + ')'); }
    });
  });
  Object.keys(sent).forEach(k => { if (dd(sent[k]) < -60) delete sent[k]; });
  P.setProperty('LATE_SENT', JSON.stringify(sent));
  Object.keys(out).forEach(w => tgSend_(w, '[제안실] 오늘 챙길 일\n\n' + out[w].join('\n') + '\n\n' + APP));
}

/* ── 발표자료 PDF ── 드라이브 '제안실 발표자료' 폴더에 두고, 제안의 ptPdf 에 파일 id 를 적는다. 새로 올리면 예전 파일은 휴지통으로 */
function ptFolder_() {
  const P = PropertiesService.getScriptProperties(), id = P.getProperty('PT_FOLDER');
  if (id) try { const f = DriveApp.getFolderById(id); if (!f.isTrashed()) return f; } catch (e) {}
  const f = DriveApp.createFolder('제안실 발표자료'); P.setProperty('PT_FOLDER', f.getId()); return f;
}
function ptUp_(req, me) {
  const pid = String(req.pid || ''), b64 = String(req.b64 || ''), p = rows_('제안').find(r => r.id === pid);
  if (!p) return fail_('제안을 찾지 못했어요');
  if (!b64 || b64.length > 40e6) return fail_('PDF가 비었거나 너무 커요(30MB까지)');
  const blob = Utilities.newBlob(Utilities.base64Decode(b64), 'application/pdf', String(req.name || '발표자료.pdf').slice(0, 80));
  const f = ptFolder_().createFile(blob), old = p.ptPdf;
  put_('proposals', [{ id: pid, ptPdf: f.getId() }], me);
  if (old) try { DriveApp.getFileById(old).setTrashed(true); } catch (e) {}
  log_(me, 'ptUp ' + pid);
  return { ok: true, data: { id: f.getId() } };
}
function ptGet_(id) {
  if (!id || !rows_('제안').some(r => r.ptPdf === id)) return fail_('발표자료를 찾지 못했어요');
  return { ok: true, data: { b64: Utilities.base64Encode(DriveApp.getFileById(id).getBlob().getBytes()) } };
}
function del_(table, id, me) {
  const name = TABLE[table]; if (!name) throw new Error('모르는 표: ' + table);
  const all0 = rows_(name), gone = all0.filter(r => r.id === id), at = now_(), who = me ? me.name : '';
  if (!gone.length) return;
  const bin = [];   // 휴지통에 먼저 담고 지운다
  gone.forEach(r => bin.push([at, who, table, id, JSON.stringify(r)]));
  if (table === 'proposals') Object.keys(TABLE).slice(1).filter(t => t !== 'company').forEach(t => rows_(TABLE[t]).filter(r => r.pid === id).forEach(r => bin.push([at, who, t, r.id, JSON.stringify(r)])));
  const sh = sh_('휴지통'); sh.getRange(sh.getLastRow() + 1, 1, bin.length, 5).setNumberFormat('@').setValues(bin);
  writeAll_(name, all0.filter(r => r.id !== id));
  if (table === 'proposals') Object.keys(TABLE).slice(1).filter(t => t !== 'company').forEach(t => {   // 제안을 지우면 딸린 자료도 함께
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
/* 끝난 제안 카드용 개찰 결과: 제안의 공고번호로 개찰알림 전적을 찾아 1순위·투찰률·우리 순위만 돌려준다 */
function doneBids_() {
  let d; try { d = g2b_(); } catch (e) { return {}; }
  if (!d || !d.bids) return {};
  const ours = (d.settings && d.settings.ours || []).map(coN_).filter(Boolean), out = {};
  const isUs = (n, cons) => { n = coN_(n); return ours.some(o => n.indexOf(o) >= 0) || (cons && n.indexOf(coN_(cons)) >= 0); };
  rows_('제안').filter(p => +p.stage >= 5 && p.notice).forEach(p => {
    const b = d.bids.filter(x => x.no === String(p.notice).trim()).sort((x, y) => String(y.dt).localeCompare(String(x.dt)))[0];
    if (!b) return;
    const bd = (b.b || []).map(x => ({ rank: +x[0] || 0, name: String(x[1]), rate: +x[2] || 0, st: String(x[4] || '') }));
    const w = bd.filter(x => x.rank === 1)[0] || null, us = bd.filter(x => isUs(x.name, b.cons))[0] || null;
    out[p.id] = { dt: String(b.dt).slice(0, 16), status: b.status || '', n: b.prtcpt || bd.length, winner: w ? w.name : '', rate: w ? w.rate : 0,
      us: us ? { rank: us.rank, rate: us.rate, st: us.rank ? '' : us.st } : null };
  });
  return out;
}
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

/* ── 나라장터 공고 고르기 ──
   ① 목록: 올포오션 시트 '공고' 탭을 읽기만 한다(나라장터 호출 없음 — 아래 oceanNotices_)
   ② 올포오션 목록에 없는 공고 검색: 개찰알림 서버의 search 에 대신 물어본다 — 나라장터 호출 한도·주소 개편 처리를 개찰알림 한곳에서 하도록.
      개찰알림 서버 주소·연결 암호는 관리자가 앱 설정에서 넣고, 스크립트 속성(G2B_URL·G2B_TOKEN)에만 둔다 */
/* 관심 단어 — 올포오션 기본 관심 단어(friese8807/badapan Code.gs DEFAULT_KW.words, 2026-12)를 그대로 가져왔다.
   관리자가 앱 설정에서 고치면 스크립트 속성 KW 에 저장한다. 점수는 올포오션과 같다: 제목에 들어간 단어 수, 같으면 긴 단어(4자 이상)가 많은 쪽 */
const KW_DEFAULT = ["해양공간", "해양정보", "해양조사", "해양관측", "해양안전", "해양환경", "해양빅데이터", "해양데이터", "연안", "항만", "전자해도", "해도", "수로", "조석", "해저", "수심", "갯벌", "해상", "선박", "VTS", "디지털트윈", "공간정보", "지리정보", "GIS", "측량", "해양", "해수욕장 이용환경", "위성영상", "해상 디지털", "EEZ", "ISP", "S-102", "S-100", "e-Navigation", "공간정보시스템", "국가어항", "국가어항시설물", "국가해양공간정보", "국가해양기본조사", "국립해양조사원", "대축척", "바다로드뷰", "바다봄", "바다지도", "비디지털자료", "소나", "사이드스캔", "소형선용", "수로도서지", "수로측량", "수중부", "어항정보", "연안관리정보시스템", "연안재해취약성", "연안침식", "연안해역정밀조사", "연안해역조사", "원격조사", "이안류", "장기관측", "장기조류관측", "장기조석관측", "정밀수로측량", "정밀해저지형조사", "조류정보", "조석조류", "지도서비스", "지형도면", "천부지층", "초해상화", "항계안전", "항만해역", "항만해역정밀수로측량", "항해용", "해도제작", "해수유동", "해안선변화조사", "해양공간계획", "해양공간계획체계", "해양공간계획체제", "해양공간관리계획", "해양공간정보DB", "해양관할구역", "해양기본조사", "해양기상", "해양수산정보", "해양안전정보", "해양안전지도", "해양영토", "해양예보", "해양예보방송", "해양예보정보", "해양예측정보", "해양위성", "해양조사자료", "해양지도", "해양환경정보", "해양활동", "해저관측기지", "해저면", "해저지형조사", "해저지형표면", "환경관리해역", "관할해역", "무인도서", "관측자료", "해수욕장", "인공어초", "바다숲", "남해바다숲", "동해바다숲", "바다정원화", "방조제", "토목조사", "전복산업", "농림수산식품", "투자정보", "지하시설물", "해양수산", "해양수산분야", "생태분야", "이용실태", "사후영향조사", "시설상태조사", "적지조사", "조성해역", "조성지", "설치예정지", "해역", "해역별", "외해역", "주요해역", "특정해역", "주요연안", "서해연안", "남해역", "서남해역", "북부해역", "가거도서부", "강원", "강화도", "거제부근", "경기만", "경북해역", "경인항", "고성", "군산외항", "남해안", "동해안", "동해안EEZ해역", "목포항", "보령", "보령항", "부산항", "부안군", "새만금", "서해", "서해안", "여수", "여수동부", "여수산단", "연도항", "완도군", "울릉도남부", "울산", "울진동부해역", "인니", "인천", "인천항", "임자도", "전남", "전북", "제부도부근", "제주", "제주도", "제주도동부", "제주서부", "추자도부근", "충남해역", "치르본", "태안", "태안부근", "태안서부", "태안항", "흑산도서부", "상태도", "DB", "DB구축", "R&D", "SW", "가시화", "가용성", "감시", "감시예측", "감시체계", "개발", "개방", "개방전략", "개방체계", "개선", "개선방안", "검증", "계획", "고도화", "고시", "공동활용", "공동활용체계", "관리", "관리계획", "관리시스템", "관리유형", "관리활용시스템", "구축", "국가", "기능", "기반", "기반구축", "기반마련", "기초데이터", "데이터", "도구", "도면제작", "디지털", "마련", "맞춤형", "보완", "분석", "비교검증", "사용자", "사전", "산업육성", "산업화", "서비스", "선진화", "설치", "수립", "수록", "수집관리체계", "시범", "시범구축", "시설물", "시스템", "실시간", "연계", "연계분석", "연구", "영상", "영상정보", "예방", "운영", "유지관리", "유지보수", "융복합", "융합서비스", "의사결정", "이용환경", "이행평가", "인프라", "자료분석", "전환기반", "정보", "정보관리시스템", "정보시스템", "정보시스템구축", "정확도", "제고", "제공시스템", "제작", "조사", "조성관리", "종합분석", "주기적", "중점개방", "지능형", "지역", "지원", "지원사업", "지원체계", "채널", "체계", "체계적", "통신", "통합관리", "통합관리체계", "특화", "평가체계", "표준", "표출", "프로토타입", "플랫폼", "현행화", "현황", "현황도", "현황조사", "확대", "활성화", "활용", "활용도", "활용시스템", "활용체계", "획정", "정밀조사"];
function kwList_() { try { const k = JSON.parse(prop_('KW') || 'null'); if (k && k.length) return k; } catch (e) {} return KW_DEFAULT; }
const qN_ = t => String(t || '').toLowerCase().replace(/\s+/g, '');
function kwMark_(list) {
  const K = kwList_().map(w => [w, qN_(w)]).filter(x => x[1].length >= 2);
  list.forEach(n => { const t = qN_(n.name), hit = []; K.forEach(([w, k]) => { if (t.indexOf(k) >= 0 && hit.indexOf(w) < 0) hit.push(w); });
    n.kw = hit; n.rel = hit.length * 100 + hit.reduce((a, w) => a + (qN_(w).length >= 4 ? 2 : 1), 0); });
  return list.sort((a, b) => b.rel - a.rel || String(a.closeDt).localeCompare(String(b.closeDt)));   // 관심 단어 많은 것 → 마감 가까운 것
}
function kwSet_(req) {
  const words = (Array.isArray(req.words) ? req.words : String(req.words || '').split(/[,\n]/)).map(w => String(w).trim().slice(0, 30)).filter(w => w.length >= 2);
  const uniq = words.filter((w, i) => words.indexOf(w) === i).slice(0, 600);
  if (!uniq.length) PropertiesService.getScriptProperties().deleteProperty('KW'); else PropertiesService.getScriptProperties().setProperty('KW', JSON.stringify(uniq));
  return { ok: true, data: { n: kwList_().length, words: kwList_() } };
}
/* 공고 목록은 올포오션 '공고' 탭 한 곳에서 읽는다(올포오션 서버가 매시간 모은다 — 앱마다 시기가 달라지지 않게).
   입찰공고·사전규격 중 마감(사전규격은 의견 마감)이 안 지난 것. 검색은 이 목록에서 먼저 찾고, 없을 때만 개찰알림 검색(최근 30일)에 물어본다 */
const OCEAN_BOOK = '16JNgBpbwJA0ANLNXqpqCiw6vo3OsR8RiwbeISH42_0c';   // 올포오션 데이터 시트
function oceanNotices_(today) {
  const sh = SpreadsheetApp.openById(prop_('OCEAN_BOOK') || OCEAN_BOOK).getSheetByName('공고');
  const v = sh ? sh.getDataRange().getValues() : []; if (v.length < 2) return { bids: [], pre: [], at: '' };
  const H = v[0].map(String), ix = {}; H.forEach((h, i) => { ix[h] = i; });
  const g = (r, k) => { const x = ix[k] == null ? '' : r[ix[k]]; return x instanceof Date ? kstFmt_(x, k === 'closeTime' || k === 'collectedAt' ? (k === 'closeTime' ? 'HH:mm' : 'yyyy-MM-dd HH:mm') : 'yyyy-MM-dd') : String(x == null ? '' : x).trim(); };
  const bids = [], pre = [], seen = {}; let at = '';
  for (let i = 1; i < v.length; i++) {
    const r = v[i], kind = g(r, 'kind'), no = g(r, 'no'), close = g(r, 'close').slice(0, 10), ca = g(r, 'collectedAt');
    if (ca > at) at = ca;
    if ((kind !== '입찰공고' && kind !== '사전규격') || !no || (close && close < today) || seen[kind + no]) continue;
    seen[kind + no] = 1;
    const tm = g(r, 'closeTime').replace(/^(\d):/, '0$1:');
    const n = { no: no, name: g(r, 'title'), org: g(r, 'org'), demand: g(r, 'demand'), price: Number(g(r, 'budget')) || 0,
      closeDt: close ? close + (tm ? ' ' + tm : '') : '', opengDt: '', postDt: g(r, 'posted'), url: g(r, 'url') };
    if (kind === '사전규격') { n.pre = true; n.bidNos = ''; pre.push(n); } else bids.push(n);
  }
  return { bids: bids, pre: pre, at: at };
}
function notices_(q) {
  q = String(q || '').trim().slice(0, 60);
  const out = { watch: [], pre: [], found: null, note: '', src: 'ocean', at: '' }, today = kstFmt_(new Date(), 'yyyy-MM-dd');
  let O = null;
  try { O = oceanNotices_(today); out.watch = kwMark_(O.bids); out.pre = kwMark_(O.pre); out.at = O.at; }
  catch (e) { out.note = '올포오션 공고 목록을 열지 못했어요: ' + String(e.message || e).slice(0, 80); }
  if (!q) return out;
  const k = qN_(q), hit = n => qN_(n.name).indexOf(k) >= 0 || qN_(n.demand).indexOf(k) >= 0 || qN_(n.org).indexOf(k) >= 0 || n.no.toLowerCase().indexOf(k) >= 0;
  out.found = out.watch.filter(hit); out.pre = out.pre.filter(hit);
  if (out.found.length || out.pre.length) return out;
  // 올포오션 목록(관심 단어로 모은 공고)에 없으면 개찰알림 검색으로 나라장터 전체에서 찾는다
  const url = prop_('G2B_URL'), tok = prop_('G2B_TOKEN');
  if (!url || !tok) { out.note = '올포오션 공고에 없어요. 관리자가 설정에서 개찰알림을 연결하면 나라장터 전체에서도 찾아요'; return out; }
  out.src = 'g2b';
  const C = CacheService.getScriptCache(), ck = 'nq2:' + Utilities.base64EncodeWebSafe(q).slice(0, 200), ch = C.get(ck);
  if (ch) { const h = JSON.parse(ch); out.found = h.f || []; out.pre = h.p || []; return out; }
  const r = g2bCall_(url, tok, { action: 'search', text: q, days: 30, kinds: ['Servc'] });
  if (!r.ok) { out.found = []; out.note = r.message; return out; }
  out.found = kwMark_((r.data.items || []).map(pickN_).filter(n => !n.closeDt || String(n.closeDt).slice(0, 10) >= today)).slice(0, 100);
  if (!out.found.length && r.data.note) out.note = '찾는 공고가 없어요 (최근 30일 용역)';
  const pr = g2bCall_(url, tok, { action: 'preSearch', text: q, days: 30 });
  out.pre = pr.ok ? (pr.data.items || []).slice(0, 50) : [];
  if (!pr.ok && !/알 수 없는 요청/.test(pr.message)) out.preNote = pr.message;
  else if (pr.ok && !out.pre.length && pr.data.note) out.preNote = pr.data.note;
  try { C.put(ck, JSON.stringify({ f: out.found, p: out.pre }), 600); } catch (e) {}
  return out;
}
const pickN_ = w => ({ no: String(w.no || ''), name: String(w.name || ''), org: String(w.org || ''), demand: String(w.demand || ''),
  price: Number(w.price) || 0, closeDt: String(w.closeDt || ''), opengDt: String(w.opengDt || ''), postDt: String(w.postDt || w.addedAt || ''), url: String(w.url || '') });
function g2bCall_(url, tok, body) {
  try {
    const res = UrlFetchApp.fetch(url, { method: 'post', contentType: 'text/plain;charset=utf-8', payload: JSON.stringify(Object.assign({ token: tok }, body)), muteHttpExceptions: true, followRedirects: true });
    const j = JSON.parse(res.getContentText());
    if (!j.ok) return { ok: false, message: j.code === 'auth' ? '개찰알림 연결 암호가 맞지 않아요. 설정에서 다시 넣어 주세요' : '개찰알림: ' + (j.message || '처리하지 못했어요') };
    return { ok: true, data: j.data || {} };
  } catch (e) { return { ok: false, message: '개찰알림 서버에 연결하지 못했어요: ' + String(e.message || e).slice(0, 80) }; }
}
function g2bConn_(req) {
  const url = String(req.url || '').trim(), tok = String(req.token || '').trim();
  if (!/^https:\/\/script\.google\.com\/macros\/s\/[\w-]+\/exec$/.test(url) || !tok) return fail_('개찰알림 서버 주소(…/exec)와 연결 암호를 넣어 주세요');
  const r = g2bCall_(url, tok, { action: 'search', text: 'R00BK00000000', days: 1, kinds: ['Servc'] });   // 공고번호 검색 한 번으로 시험(호출 1~2번)
  if (!r.ok) return fail_(r.message);
  const P = PropertiesService.getScriptProperties(); P.setProperty('G2B_URL', url); P.setProperty('G2B_TOKEN', tok);
  return { ok: true, data: { search: true } };
}
/* ── 공고문 본문 읽기 ──
   개찰알림 검색(공고번호)으로 첨부파일 목록을 받아, 제안요청서·과업지시서·공고문(.hwpx·.docx)을 내려받아 표를 읽는다.
   찾는 것: 평가배점 기준표(평가항목·배점), 요구사항(고유번호·명칭·분류), 제출 서류, 제안서 평가(발표) 날짜.
   .hwp(옛 한글)는 hwpRead_ 로, .pdf 는 드라이브 글자 인식으로 읽는다. 공고마다 6시간 기억 */
/* RFP 본문에서 제안서·요약본 분량(쪽) 찾기 — '150장(300쪽) 이내', '200페이지 이내', '양면 100장 이내'(→200쪽), '요약본 30장(30쪽 단면)'
   한 줄에 제안서·요약본이 함께 있으면 '요약' 앞뒤로 나눠 읽는다. 못 찾으면 빈칸 */
function pgLimits_(text) {
  const out = { pgMax: '', spgMax: '' }, num = seg => {
    let m = seg.match(/(\d{1,4})\s*(?:쪽|페이지|page|p\b)/i); if (m) return +m[1];
    m = seg.match(/(\d{1,4})\s*(?:장|매)/); if (m) return /양면/.test(seg) ? +m[1] * 2 : +m[1];
    return 0; };
  String(text).split(/\n/).filter(l => /이내/.test(l) && /\d\s*(쪽|페이지|장|매|page)/i.test(l)).forEach(l => {
    const i = l.search(/요약/), main = i < 0 ? l : l.slice(0, i), sum = i < 0 ? '' : l.slice(i);
    if (!out.pgMax && /제안서|본문|매\s*수|분량|원본/.test(main) && !/발표|질의/.test(main)) { const n = num(main); if (n >= 20 && n <= 1000) out.pgMax = n; }
    if (!out.spgMax && sum) { const n = num(sum); if (n >= 5 && n <= 200) out.spgMax = n; }
  });
  return out;
}
function noticeDocs_(no) {
  no = String(no || '').trim().toUpperCase();
  if (!/^[A-Z0-9]{8,20}$/.test(no)) return { files: [], items: [], reqs: [], checks: [], pt: '', note: '공고번호가 이상해요' };
  const C = CacheService.getScriptCache(), ck = 'docs15:' + no, hit = C.get(ck);
  if (hit) return JSON.parse(hit);
  const url = prop_('G2B_URL'), tok = prop_('G2B_TOKEN');
  if (!url || !tok) return { files: [], items: [], reqs: [], checks: [], pt: '', note: '관리자가 설정에서 개찰알림을 연결하면 RFP 본문도 읽어요' };
  // 첨부 목록: 개찰알림 noticeFiles(공고 첨부 + e발주 첨부 — 제안요청서는 주로 e발주 쪽). 예전 개찰알림이면 검색 결과의 files
  let files = [], dbg = [];
  const nf = g2bCall_(url, tok, { action: 'noticeFiles', no });
  if (nf.ok && nf.data.files) { files = nf.data.files; dbg = nf.data.dbg || []; }
  else {
    dbg = ['noticeFiles: ' + (nf.ok ? '목록 없음' : nf.message)];
    const r = g2bCall_(url, tok, { action: 'search', text: no, days: 1, kinds: ['Servc'] });
    if (!r.ok) return { files: [], items: [], reqs: [], checks: [], pt: '', note: r.message };
    const it = (r.data.items || []).filter(x => String(x.no).toUpperCase() === no).sort((a, b) => String(b.ord).localeCompare(String(a.ord)))[0];
    files = it && it.files || [];
  }
  if (!files.length) return { files: [], items: [], reqs: [], checks: [], pt: '', note: '공고에 읽을 첨부파일이 없어요', dbg };
  const rank = n => /제안요청|과업지시|과업내용/.test(n) ? 0 : /평가/.test(n) ? 1 : /공고/.test(n) ? 2 : 3;
  const pdfLast = n => /\.pdf$/i.test(n) ? 1 : 0;
  const order = files.map(f => ({ name: f[0], url: f[1] })).sort((a, b) => rank(a.name) - rank(b.name) || pdfLast(a.name) - pdfLast(b.name)).slice(0, 8);
  const out = { files: [], items: [], reqs: [], checks: [], pt: '', note: '', dbg }, t0 = Date.now();
  order.forEach(f => {
    const ext = (String(f.name).match(/\.([a-z0-9]+)$/i) || [, ''])[1].toLowerCase(), rec = { name: f.name, ok: false, why: '' };
    out.files.push(rec);
    if (!/^(hwpx|hwp|docx|pdf)$/.test(ext)) { rec.why = '읽지 않는 파일'; return; }
    // 같은 이름의 .hwpx 가 있으면 PDF(같은 문서)는 건너뛴다
    if (ext === 'pdf' && order.some(g => g !== f && /\.(hwpx|hwp|docx)$/i.test(g.name) && g.name.replace(/\.[^.]+$/, '') === f.name.replace(/\.[^.]+$/, ''))) { rec.why = '같은 문서의 한글 파일로 읽었어요'; rec.dup = true; return; }
    if (Date.now() - t0 > 150000) { rec.why = '시간이 모자라 건너뜀'; return; }
    try {
      const res = UrlFetchApp.fetch(f.url, { muteHttpExceptions: true, followRedirects: true });
      const b = res.getBlob(), by = b.getBytes(), isPdf = ext === 'pdf';
      const okHead = by.length > 4 && (isPdf ? by[0] === 0x25 && by[1] === 0x50 : ext === 'hwp' ? (by[0] & 255) === 0xD0 && (by[1] & 255) === 0xCF : by[0] === 0x50 && by[1] === 0x4B);   // %P(DF) / OLE(hwp) / PK(zip)
      if (res.getResponseCode() >= 400 || !okHead) { rec.why = '내려받지 못했어요(' + res.getResponseCode() + ')'; return; }
      if (isPdf && by.length > 20 * 1024 * 1024) { rec.why = 'PDF가 너무 커요(20MB 넘음)'; return; }
      const doc = ext === 'hwpx' ? hwpxRead_(b) : ext === 'hwp' ? hwpRead_(b) : isPdf ? pdfRead_(b, f.name) : docxRead_(b), got = docExtract_(doc);
      rec.ok = true; rec.found = { items: got.items.length, reqs: got.reqs.length, checks: got.checks.length };
      if (got.items.length > out.items.length) out.items = got.items;
      got.reqs.forEach(q => { if (!out.reqs.some(x => x.rid === q.rid)) out.reqs.push(q); });
      got.checks.forEach(c => { if (out.checks.indexOf(c) < 0) out.checks.push(c); });
      if (!out.pt && got.pt) out.pt = got.pt;
      if (!out.text && rank(f.name) <= 1 && doc.paras.length > 20) { out.text = doc.paras.filter(Boolean).join('\n').slice(0, 225000); out.textName = f.name; }
    } catch (e) { rec.why = '읽다가 멈췄어요: ' + String(e.message || e).slice(0, 200); }
  });
  out.checks = out.checks.slice(0, 15);
  if (out.text) { try { withLock_(() => {   // 칸 하나에 5만 자까지라 4만5천 자씩 나눠 no, no#2 … 줄로
    const R = rows_('RFP본문').filter(x => x.no !== no && String(x.no).indexOf(no + '#') !== 0), at = now_();
    for (let i = 0; i * 45000 < out.text.length; i++) R.push({ no: i ? no + '#' + (i + 1) : no, at, name: out.textName, text: out.text.slice(i * 45000, (i + 1) * 45000) });
    writeAll_('RFP본문', R); return {}; }); } catch (e) { console.warn('RFP 본문 저장', e); } }
  if (out.text) Object.assign(out, pgLimits_(out.text));
  delete out.text; delete out.textName;
  try { C.put(ck, JSON.stringify(out), 21600); } catch (e) {}
  return out;
}
/* PDF: 구글 드라이브가 구글 문서로 바꾸게 한 뒤(글자 인식 포함) 워드(.docx)로 내보내 표를 읽고, 임시 문서는 바로 휴지통으로.
   표가 그림으로만 된 PDF 는 표 모양이 흐트러질 수 있다 */
function pdfRead_(blob, name) {
  const tok = ScriptApp.getOAuthToken(), bd = 'pr' + rand_(16);
  const head = Utilities.newBlob('--' + bd + '\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n' +
    JSON.stringify({ name: '제안실 임시 ' + String(name || 'rfp').slice(0, 60), mimeType: 'application/vnd.google-apps.document' }) +
    '\r\n--' + bd + '\r\nContent-Type: application/pdf\r\n\r\n').getBytes();
  const tail = Utilities.newBlob('\r\n--' + bd + '--').getBytes();
  const up = UrlFetchApp.fetch('https://www.googleapis.com/upload/drive/v3/files?uploadType=multipart&ocrLanguage=ko&fields=id', {
    method: 'post', contentType: 'multipart/related; boundary=' + bd, payload: head.concat(blob.getBytes(), tail),
    headers: { Authorization: 'Bearer ' + tok }, muteHttpExceptions: true });
  let id = ''; try { id = JSON.parse(up.getContentText()).id || ''; } catch (e) {}
  if (!id) { let why = ''; try { const e = JSON.parse(up.getContentText()).error; why = (e.errors && e.errors[0] && e.errors[0].reason || '') + ' ' + (e.message || ''); } catch (x) {}
    throw new Error('PDF 바꾸기 실패(' + up.getResponseCode() + ') ' + why.slice(0, 140)); }
  try {
    const ex = UrlFetchApp.fetch('https://www.googleapis.com/drive/v3/files/' + id + '/export?mimeType=' + encodeURIComponent('application/vnd.openxmlformats-officedocument.wordprocessingml.document'),
      { headers: { Authorization: 'Bearer ' + tok }, muteHttpExceptions: true });
    if (ex.getResponseCode() >= 400) throw new Error('PDF 내보내기 실패(' + ex.getResponseCode() + ')');
    return docxRead_(ex.getBlob());
  } finally { try { DriveApp.getFileById(id).setTrashed(true); } catch (e) { console.warn('임시 문서 정리', e); } }
}
/* hwpx = zip 안의 Contents/section*.xml. 표(tbl>tr>tc)와 문단(p>t)을 순서대로 모은다 */
function hwpxRead_(blob) {
  const parts = Utilities.unzip(blob.setContentType('application/zip')).filter(f => /Contents\/section\d+\.xml$/i.test(f.getName()))
    .sort((a, b) => Number(a.getName().replace(/\D/g, '')) - Number(b.getName().replace(/\D/g, '')));
  return xmlRead_(parts.map(f => f.getDataAsString('UTF-8')).join(''), 'tbl', 'tr', 'tc', 'p', 't');
}
/* .hwp(한글 5.x) = OLE 묶음 파일 안의 BodyText/SectionN 스트림(압축된 레코드). 표(tbl 셀)와 문단을 hwpx 와 같은 모양으로 모은다.
   배포용(복사 방지) 문서는 ViewText 를 풀어 읽는다 */
function hwpRead_(blob) {
  const u8 = new Uint8Array(blob.getBytes ? blob.getBytes() : blob), dv = new DataView(u8.buffer, u8.byteOffset, u8.byteLength);
  const U16 = o => dv.getUint16(o, true), U32 = o => dv.getUint32(o, true);
  if (U32(0) !== 0xE011CFD0) throw new Error('한글(.hwp) 파일이 아니에요');
  const ss = 1 << U16(0x1E), ms = 1 << U16(0x20), cut = U32(0x38), off = s => (s + 1) * ss;
  // FAT
  const difat = []; for (let i = 0; i < 109; i++) { const s = U32(0x4C + i * 4); if (s < 0xFFFFFFFA) difat.push(s); }
  for (let s = U32(0x44), n = U32(0x48); n-- > 0 && s < 0xFFFFFFFA;) { const per = ss / 4 - 1; for (let i = 0; i < per; i++) { const x = U32(off(s) + i * 4); if (x < 0xFFFFFFFA) difat.push(x); } s = U32(off(s) + per * 4); }
  const fat = []; difat.forEach(s => { for (let i = 0; i < ss / 4; i++) fat.push(U32(off(s) + i * 4)); });
  const chain = (s, tbl) => { const out = []; for (let g = 0; s < 0xFFFFFFFA && g < 1e6; g++) { out.push(s); s = tbl[s]; } return out; };
  const readBig = (s, size) => { const out = new Uint8Array(chain(s, fat).length * ss); chain(s, fat).forEach((x, i) => out.set(u8.subarray(off(x), off(x) + ss), i * ss)); return out.subarray(0, size); };
  // 디렉터리
  const dir = readBig(U32(0x30), 1 << 30), dd = new DataView(dir.buffer, dir.byteOffset, dir.byteLength), ents = [];
  for (let o = 0; o + 128 <= dir.length; o += 128) { const nl = dd.getUint16(o + 64, true); let name = ''; for (let i = 0; i + 2 < nl; i += 2) name += String.fromCharCode(dd.getUint16(o + i, true));
    ents.push({ name, type: dir[o + 66], l: dd.getUint32(o + 68, true), r: dd.getUint32(o + 72, true), c: dd.getUint32(o + 76, true), s: dd.getUint32(o + 116, true), size: dd.getUint32(o + 120, true) }); }
  const root = ents[0], mfat = []; chain(U32(0x3C), fat).forEach(s => { for (let i = 0; i < ss / 4; i++) mfat.push(U32(off(s) + i * 4)); });
  const mini = root.s < 0xFFFFFFFA ? readBig(root.s, root.size) : new Uint8Array(0);
  const read = e => { if (e.size >= cut) return readBig(e.s, e.size); const c = chain(e.s, mfat), out = new Uint8Array(c.length * ms); c.forEach((x, i) => out.set(mini.subarray(x * ms, x * ms + ms), i * ms)); return out.subarray(0, e.size); };
  const kids = i => { const out = [], walk = j => { if (j >= ents.length || j > 0xFFFFFFF0) return; const e = ents[j]; walk(e.l); out.push(e); walk(e.r); }; walk(ents[i].c); return out; };
  const top = kids(0), find = n => top.filter(e => e.name === n)[0];
  const fh = find('FileHeader'); if (!fh) throw new Error('한글 파일 머리가 없어요');
  const flags = new DataView(read(fh).buffer).getUint32(36, true);
  if (flags & 2) throw new Error('암호가 걸린 한글 파일이에요');
  const dist = !!(flags & 4), store = find(dist ? 'ViewText' : 'BodyText'); if (!store) throw new Error('본문이 없어요');
  const secs = kids(ents.indexOf(store)).filter(e => /^Section\d+$/.test(e.name)).sort((a, b) => +a.name.slice(7) - +b.name.slice(7));
  const tables = [], paras = [];
  secs.forEach(e => {
    let b = read(e);
    if (dist) b = hwpUndist_(b);
    if (flags & 1) b = inflate_(b);
    hwpRecords_(b, tables, paras);
  });
  return { tables, paras };
}
/* 레코드 나열 → 문단·표 */
function hwpRecords_(b, tables, paras) {
  const dv = new DataView(b.buffer, b.byteOffset, b.byteLength), R = [];
  for (let o = 0; o + 4 <= b.length;) { const h = dv.getUint32(o, true); let size = h >>> 20; o += 4; if (size === 0xFFF) { size = dv.getUint32(o, true); o += 4; }
    R.push({ tag: h & 0x3FF, lv: (h >>> 10) & 0x3FF, o, size }); o += size; }
  const PH = 66, PT = 67, CH = 71, LH = 72, TB = 77;
  const endOf = i => { let j = i + 1; while (j < R.length && R[j].lv > R[i].lv) j++; return j; };
  const text = r => { let s = ''; for (let k = 0; k + 1 < r.size;) { const c = dv.getUint16(r.o + k, true); k += 2;
    if (c >= 32) { s += String.fromCharCode(c); continue; }
    if (c === 9) { s += ' '; k += 14; continue; }
    if (c === 10 || c === 13) { s += '\n'; continue; }
    if (c === 24) { s += '-'; continue; } if (c === 30 || c === 31) { s += ' '; continue; }
    if (c === 0 || (c >= 25 && c <= 29)) continue;
    k += 14; } return s; };
  const ctrlId = r => { const x = dv.getUint32(r.o, true); return String.fromCharCode(x >>> 24, (x >>> 16) & 255, (x >>> 8) & 255, x & 255); };
  // 범위 안의 문단들을 읽고, 읽은 문단 글을 돌려준다
  const walk = (i, end) => { const got = [];
    while (i < end) {
      const r = R[i]; if (r.tag !== PH) { i++; continue; }
      const e = endOf(i); let t = '';
      for (let j = i + 1; j < e; j++) {
        const q = R[j]; if (q.lv !== r.lv + 1) continue;
        if (q.tag === PT) t += text(q);
        else if (q.tag === CH && ctrlId(q) === 'tbl ') table(j, endOf(j));
        else if (q.tag === CH && !/^(head|foot)$/.test(ctrlId(q))) walk(j + 1, endOf(j)).forEach(x => paras.push(x));
      }
      t = t.replace(/\s+/g, ' ').trim(); paras.push(t); got.push(t); i = e;
    }
    return got; };
  const table = (c, ce) => { const lv = R[c].lv + 1, cells = []; let rows = 0;
    for (let j = c + 1; j < ce; j++) { const q = R[j]; if (q.lv !== lv) continue;
      if (q.tag === TB && q.size >= 8) rows = dv.getUint16(q.o + 4, true);
      if (q.tag === LH) { let k = j + 1; while (k < ce && !(R[k].lv === lv && R[k].tag === LH)) k++;
        const row = q.size >= 12 ? dv.getUint16(q.o + 10, true) : 0, col = q.size >= 10 ? dv.getUint16(q.o + 8, true) : 0;
        cells.push({ row, col, t: walk(j + 1, k).filter(Boolean).join('\n') }); j = k - 1; } }
    const out = []; cells.forEach(x => { const r = rows && x.row < rows ? x.row : out.length - 1 < 0 ? 0 : out.length - 1; while (out.length <= r) out.push([]); out[r].push(x); });
    tables.push({ rows: out.map(r => r.sort((a, b) => a.col - b.col).map(x => x.t)) }); };
  walk(0, R.length);
}
/* 배포용 문서: 첫 레코드(256바이트)에 든 씨앗으로 MS rand 수열을 만들어 AES-128 키를 꺼내고, 나머지를 ECB 로 푼다 */
function hwpUndist_(b) {
  const dv = new DataView(b.buffer, b.byteOffset, b.byteLength), h = dv.getUint32(0, true);
  if ((h & 0x3FF) !== 28 || (h >>> 20) !== 256) throw new Error('배포용 문서 머리를 못 찾았어요');
  const d = b.slice(4, 260); let seed = new DataView(d.buffer).getUint32(0, true) >>> 0;
  const rnd = () => { seed = (Math.imul(seed, 214013) + 2531011) >>> 0; return (seed >>> 16) & 0x7FFF; };
  for (let i = 0; i < 256;) { const v = rnd() & 0xFF, n = (rnd() & 0xF) + 1; for (let k = 0; k < n && i < 256; k++, i++) if (i >= 4) d[i] ^= v; }
  const keyOff = (d[0] & 0x0F) + 4, key = d.slice(keyOff, keyOff + 16);
  const body = b.subarray(260), n = body.length - body.length % 16;
  return aesEcbDecrypt_(key, body.subarray(0, n));
}
/* AES-128 ECB 풀기 (작은 구현) */
function aesEcbDecrypt_(key, data) {
  const S = new Uint8Array(256), Si = new Uint8Array(256); let p = 1, q = 1;
  do { p = p ^ ((p << 1) & 0xFF) ^ (p & 0x80 ? 0x1B : 0); q ^= q << 1; q ^= q << 2; q ^= q << 4; q &= 0xFF; if (q & 0x80) q ^= 0x09;
    const x = q ^ ((q << 1 | q >> 7) & 0xFF) ^ ((q << 2 | q >> 6) & 0xFF) ^ ((q << 3 | q >> 5) & 0xFF) ^ ((q << 4 | q >> 4) & 0xFF) ^ 0x63; S[p] = x; Si[x] = p; } while (p !== 1);
  S[0] = 0x63; Si[0x63] = 0;
  const xt = a => ((a << 1) ^ (a & 0x80 ? 0x1B : 0)) & 0xFF, mul = (a, b) => { let r = 0; while (b) { if (b & 1) r ^= a; a = xt(a); b >>= 1; } return r; };
  const w = new Uint8Array(176); w.set(key); for (let i = 16, rc = 1; i < 176; i += 4) { let t = w.slice(i - 4, i);
    if (i % 16 === 0) { t = [S[t[1]] ^ rc, S[t[2]], S[t[3]], S[t[0]]]; rc = xt(rc); } for (let k = 0; k < 4; k++) w[i + k] = w[i - 16 + k] ^ t[k]; }
  const out = new Uint8Array(data.length), s = new Uint8Array(16);
  for (let o = 0; o < data.length; o += 16) {
    for (let i = 0; i < 16; i++) s[i] = data[o + i] ^ w[160 + i];
    for (let rd = 9; rd >= 0; rd--) {
      // InvShiftRows + InvSubBytes
      const t = s.slice(); for (let c = 0; c < 4; c++) for (let r = 0; r < 4; r++) s[((c + r) % 4) * 4 + r] = Si[t[c * 4 + r]];
      for (let i = 0; i < 16; i++) s[i] ^= w[rd * 16 + i];
      if (rd) for (let c = 0; c < 4; c++) { const a = s.slice(c * 4, c * 4 + 4);
        s[c * 4] = mul(a[0], 14) ^ mul(a[1], 11) ^ mul(a[2], 13) ^ mul(a[3], 9); s[c * 4 + 1] = mul(a[0], 9) ^ mul(a[1], 14) ^ mul(a[2], 11) ^ mul(a[3], 13);
        s[c * 4 + 2] = mul(a[0], 13) ^ mul(a[1], 9) ^ mul(a[2], 14) ^ mul(a[3], 11); s[c * 4 + 3] = mul(a[0], 11) ^ mul(a[1], 13) ^ mul(a[2], 9) ^ mul(a[3], 14); }
    }
    out.set(s, o);
  }
  return out;
}
/* raw deflate 풀기 (zlib 머리 없는 것) */
function inflate_(src) {
  let out = new Uint8Array(Math.max(1024, src.length * 4)), op = 0, bp = 0, bb = 0, bc = 0;
  const need = n => { if (op + n > out.length) { const x = new Uint8Array(Math.max(out.length * 2, op + n)); x.set(out); out = x; } };
  const bit = () => { if (!bc) { bb = src[bp++]; bc = 8; } const v = bb & 1; bb >>= 1; bc--; return v; };
  const bits = n => { let v = 0; for (let i = 0; i < n; i++) v |= bit() << i; return v; };
  const build = lens => { const cnt = new Uint16Array(16), offs = new Uint16Array(16), sym = new Uint16Array(lens.length);
    lens.forEach(l => cnt[l]++); cnt[0] = 0; for (let i = 1; i < 16; i++) offs[i] = offs[i - 1] + cnt[i - 1];
    lens.forEach((l, s) => { if (l) sym[offs[l]++] = s; }); return { cnt, sym }; };
  const dec = t => { let code = 0, first = 0, idx = 0; for (let l = 1; l < 16; l++) { code |= bit(); const c = t.cnt[l]; if (code - first < c) return t.sym[idx + code - first]; idx += c; first = (first + c) << 1; code <<= 1; } throw new Error('압축 풀기 실패'); };
  const LB = [3,4,5,6,7,8,9,10,11,13,15,17,19,23,27,31,35,43,51,59,67,83,99,115,131,163,195,227,258], LX = [0,0,0,0,0,0,0,0,1,1,1,1,2,2,2,2,3,3,3,3,4,4,4,4,5,5,5,5,0];
  const DB = [1,2,3,4,5,7,9,13,17,25,33,49,65,97,129,193,257,385,513,769,1025,1537,2049,3073,4097,6145,8193,12289,16385,24577], DX = [0,0,0,0,1,1,2,2,3,3,4,4,5,5,6,6,7,7,8,8,9,9,10,10,11,11,12,12,13,13];
  let fl = null, fd = null;
  for (let last = 0; !last && bp <= src.length;) {
    last = bit(); const type = bits(2);
    if (type === 0) { bc = 0; const len = src[bp] | src[bp + 1] << 8; bp += 4; need(len); out.set(src.subarray(bp, bp + len), op); op += len; bp += len; continue; }
    let lt, dt;
    if (type === 1) { if (!fl) { const l = new Array(288).fill(8, 0, 144).fill(9, 144, 256).fill(7, 256, 280).fill(8, 280, 288); fl = build(l); fd = build(new Array(30).fill(5)); } lt = fl; dt = fd; }
    else if (type === 2) { const hl = bits(5) + 257, hd = bits(5) + 1, hc = bits(4) + 4, ORD = [16,17,18,0,8,7,9,6,10,5,11,4,12,3,13,2,14,1,15], cl = new Array(19).fill(0);
      for (let i = 0; i < hc; i++) cl[ORD[i]] = bits(3); const ct = build(cl), L = [];
      while (L.length < hl + hd) { const s = dec(ct); if (s < 16) L.push(s); else if (s === 16) { const p = L[L.length - 1], n = 3 + bits(2); for (let i = 0; i < n; i++) L.push(p); } else { const n = s === 17 ? 3 + bits(3) : 11 + bits(7); for (let i = 0; i < n; i++) L.push(0); } }
      lt = build(L.slice(0, hl)); dt = build(L.slice(hl)); }
    else throw new Error('압축 형식 오류');
    for (;;) { const s = dec(lt); if (s < 256) { need(1); out[op++] = s; continue; } if (s === 256) break;
      const len = LB[s - 257] + bits(LX[s - 257]), ds = dec(dt), dist = DB[ds] + bits(DX[ds]); need(len); for (let i = 0; i < len; i++, op++) out[op] = out[op - dist]; }
  }
  return out.subarray(0, op);
}
function docxRead_(blob) {
  const f = Utilities.unzip(blob.setContentType('application/zip')).filter(x => x.getName() === 'word/document.xml')[0];
  return f ? xmlRead_(f.getDataAsString('UTF-8'), 'tbl', 'tr', 'tc', 'p', 't') : { tables: [], paras: [] };
}
function xmlRead_(xml, TBL, TR, TC, P, T) {
  const re = new RegExp('<(/?)(?:[A-Za-z0-9]+:)?(' + [TBL, TR, TC, P, T].join('|') + ')(?=[\\s>/])[^>]*?(/?)>|<[^>]+>|([^<]+)', 'g');
  const dec = x => x.replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#39;|&apos;/g, "'").replace(/&#(\d+);/g, (m, n) => String.fromCharCode(+n)).replace(/&amp;/g, '&');
  const tables = [], stack = [], paras = []; let cur = null, inT = false, m;
  while ((m = re.exec(xml))) {
    if (m[4] != null) { if (inT && cur != null) cur += dec(m[4]); continue; }
    const close = m[1] === '/', tag = m[2], self = m[3] === '/';
    if (!tag) continue;
    if (tag === T) { inT = !close && !self; continue; }
    if (tag === P) { if (!close && !self) cur = ''; else if (close && cur != null) { const t = cur.replace(/\s+/g, ' ').trim(); paras.push(t); const top = stack[stack.length - 1];
      if (top && top.rows.length) { const row = top.rows[top.rows.length - 1]; if (row.length && t) row[row.length - 1] = (row[row.length - 1] ? row[row.length - 1] + '\n' : '') + t; } cur = null; } continue; }
    if (tag === TBL) { if (!close) stack.push({ rows: [] }); else if (stack.length) tables.push(stack.pop()); continue; }
    const top = stack[stack.length - 1]; if (!top || close) continue;
    if (tag === TR) top.rows.push([]); else if (tag === TC) { if (!top.rows.length) top.rows.push([]); top.rows[top.rows.length - 1].push(''); }
  }
  return { tables, paras };
}
/* 표·문단에서 필요한 것 뽑기 */
function docExtract_(doc) {
  const NUM = /^\d{1,2}(\.\d)?$/, SUM = /^(합\s*계|총\s*계|계|소\s*계|총점)$/;
  let items = [];
  doc.tables.forEach(t => {   // 평가배점 기준표: 제목 줄에 '배점', 마지막 칸이 숫자인 줄 = 항목
    const head = t.rows.slice(0, 2).map(r => r.join(' ')).join(' ');
    if (!/배점/.test(head) || !/평가/.test(head)) return;
    const got = []; let cat = '';
    t.rows.forEach(r => {
      const c = r.map(x => String(x || '').replace(/\s+/g, ' ').trim()).filter(Boolean); if (c.length < 2) return;
      c.forEach(x => { if (/\(\s*\d+\s*\)$/.test(x) && x.length < 30) cat = x; });
      const last = c[c.length - 1]; if (!NUM.test(last)) return;
      const crit = c[c.length - 2], name = (crit.length >= 15 && c.length >= 3 ? c[c.length - 3] : crit).replace(/^[^가-힣A-Za-z0-9(]+/, '').replace(/\s*\(\s*\d+\s*점?\s*\)[^가-힣A-Za-z0-9]*$/, '').trim();   // 앞의 기호·번호(①, -, ○, 보이지 않는 글자), 뒤의 (20점)
      if (!name || SUM.test(name.replace(/\s/g, '')) || name.length > 40) return;
      got.push({ name, score: Number(last), cat: cat.replace(/\s*\(\s*\d+\s*\)$/, ''), desc: crit.length >= 15 ? crit.slice(0, 600) : '' });
    });
    if (got.length > items.length) items = got;
  });
  const reqs = [], seen = {}, ID = /^[A-Z]{2,5}-\d{1,4}$/;
  doc.tables.forEach(t => {   // 요구사항 표: '요구사항 고유번호 | SFR-001', '요구사항 명칭 | …', '요구사항 분류 | …'
    const raw = [].concat.apply([], t.rows).map(x => String(x || '').trim()), cells = raw.map(x => x.replace(/\s+/g, ' '));
    const at = re => { const i = cells.findIndex(x => re.test(x.replace(/\s/g, ''))); return i >= 0 ? cells[i + 1] || '' : ''; };
    const rid = at(/^요구사항(고유)?번호$|^요구사항ID$/i).replace(/\s/g, '');
    if (ID.test(rid) && !seen[rid]) { seen[rid] = 1; reqs.push({ rid, name: at(/^요구사항명칭$|^요구사항명$/).slice(0, 80), kind: at(/^요구사항분류$/).slice(0, 20), detail: reqDetail_(raw) }); }
  });
  if (!reqs.length) doc.tables.forEach(t => t.rows.forEach(r => {   // 요구사항 목록 표: ID 칸 다음 칸이 이름
    for (let i = 0; i < r.length - 1; i++) { const id = String(r[i]).replace(/\s/g, ''); if (ID.test(id) && !seen[id]) { const n = String(r[i + 1] || '').trim(); if (n && !ID.test(n.replace(/\s/g, '')) && !/^\d+$/.test(n)) { seen[id] = 1; reqs.push({ rid: id, name: n.slice(0, 80), kind: '' }); } } }
  }));
  // 제출 서류: '제출 서류' 문단 다음 몇 줄 중 서류 이름처럼 생긴 것
  const checks = [], P = doc.paras;
  P.forEach((x, i) => {
    if (!/제출\s*서류|구비\s*서류|제출\s*목록/.test(x) || x.length > 40) return;
    for (let j = i + 1; j < Math.min(P.length, i + 25); j++) {
      const y = P[j]; if (/^[가-하]\.\s|^\d+\.\s|^[가-하]\)\s/.test(y)) break;
      const n = y.replace(/^[\s\-ㅇ○●□■※·*\d①-⑳()]+/, '').replace(/\s*[:：].*$/, '').trim();
      if (n.length >= 4 && n.length <= 40 && /(서|증명|확인|등본|사본|계획|명세|목록|원본|약정)$/.test(n) && checks.indexOf(n) < 0) checks.push(n);
    }
  });
  // 제안서 평가(발표) 날짜 — 오늘 이후인 것만
  let pt = '';
  const today = kstFmt_(new Date(), 'yyyy-MM-dd'), all = P.join('\n');
  const dm = all.match(/(제안서\s*(?:평가|발표)|제안\s*설명회|발표\s*평가|기술\s*평가)[^\n]{0,60}?(20\d{2})\s*[.\-년]\s*(\d{1,2})\s*[.\-월]\s*(\d{1,2})/);
  if (dm) { const d = dm[2] + '-' + ('0' + dm[3]).slice(-2) + '-' + ('0' + dm[4]).slice(-2); if (d >= today) pt = d; }
  return { items, reqs, checks, pt };
}
/* 요구사항 표의 '요구사항 상세설명' 뒤 칸들 → "정의: …", "세부내용: …" 처럼 이름과 내용을 짝지어 한 덩어리로 */
function reqDetail_(raw) {
  const N = x => String(x || '').replace(/\s/g, ''), LAB = /^(정의|세부내용|산출정보|관련요구사항|비고|요구사항출처|수용여부|산출물|세부요구사항|요구사항상세설명)$/;
  let i = raw.findIndex(x => /^요구사항상세설명$/.test(N(x)));
  if (i < 0) i = raw.findIndex(x => /^요구사항(명칭|명)$/.test(N(x))) + 1;
  if (i <= 0) return '';
  const out = [];
  for (let j = i + 1; j < raw.length; j++) {
    const v = String(raw[j] || '').trim(); if (!v) continue;
    if (LAB.test(N(v))) { const nx = String(raw[j + 1] || '').trim(); if (nx && !LAB.test(N(nx))) { out.push(N(v) === '세부내용' ? '세부내용:\n' + nx : N(v) + ': ' + nx); j++; } continue; }
    out.push(v);
  }
  return out.join('\n').slice(0, 3000);
}
/* 이미 만든 제안에 RFP 상세 내용(평가기준·요구사항 상세) 채우기 — 이름·번호가 맞는 줄에, 빈 칸만 */
function docsSync_(pid) {
  const p = rows_('제안').find(r => r.id === pid);
  if (!p || !p.notice) return { ok: true, data: { items: 0, reqs: 0, note: '공고번호가 없는 제안이에요' } };
  const d = noticeDocs_(p.notice), key = x => String(x || '').replace(/\s/g, '');
  return withLock_(() => {
    const I = rows_('평가'), R = rows_('요구'); let ni = 0, nr = 0;
    // 그 제안에 평가항목·요구사항이 하나도 없으면 RFP에서 읽은 것을 통째로 넣는다(되살리기·늦게 연결한 제안)
    const nid = () => 'r' + rand_(11), at = now_();
    if (!I.some(r => r.pid === pid) && d.items.length) d.items.forEach(x => { I.push({ id: nid(), pid, name: x.name, score: String(x.score), who: p.pm || '', st: '0', cat: x.cat || '', desc: x.desc || '', updBy: 'RFP', updAt: at }); ni++; });
    if (!R.some(r => r.pid === pid) && d.reqs.length) d.reqs.forEach(x => { R.push({ id: nid(), pid, rid: x.rid, kind: x.kind || x.rid.replace(/-?\d+$/, ''), name: x.name, resp: '', page: '', detail: x.detail || '', updBy: 'RFP', updAt: at }); nr++; });
    I.forEach(r => { if (r.pid !== pid || r.desc) return; const m = d.items.find(x => key(x.name) === key(r.name)); if (m && (m.desc || m.cat)) { r.desc = m.desc || ''; r.cat = m.cat || ''; ni++; } });
    R.forEach(r => { if (r.pid !== pid || r.detail) return; const m = d.reqs.find(x => x.rid === r.rid); if (m && m.detail) { r.detail = m.detail; nr++; } });
    if (ni) writeAll_('평가', I); if (nr) writeAll_('요구', R);
    return { ok: true, data: { items: ni, reqs: nr, note: d.note } };
  });
}
/* 공고일이 빈 제안: 개찰알림 검색(공고번호)으로 공고일을 찾아 채운다. 제안마다 하루에 한 번만 묻는다 */
function postedSync_() {
  const url = prop_('G2B_URL'), tok = prop_('G2B_TOKEN'); if (!url || !tok) return;
  const C = CacheService.getScriptCache(), P = rows_('제안'), got = {};
  P.filter(p => p.notice && !p.posted && Number(p.stage) < 5 && !C.get('posted:' + p.id)).slice(0, 3).forEach(p => {
    C.put('posted:' + p.id, '1', 86400);
    const no = String(p.notice).toUpperCase(), r = g2bCall_(url, tok, { action: 'search', text: no, days: 60, kinds: ['Servc'] });
    const it = r.ok && (r.data.items || []).filter(x => String(x.no).toUpperCase() === no).map(pickN_).sort((a, b) => a.postDt.localeCompare(b.postDt))[0];
    if (it && it.postDt) got[p.id] = String(it.postDt).slice(0, 10);
  });
  if (Object.keys(got).length) withLock_(() => { const R = rows_('제안'); R.forEach(r => { if (got[r.id] && !r.posted) r.posted = got[r.id]; }); writeAll_('제안', R); return {}; });
}
/* ── 구글 캘린더 '제안 일정' ── 서버(이 스크립트를 배포한 계정)의 구글 캘린더에 '제안 일정'을 만들고,
   제안마다 공고·제출·발표를 일정으로 넣는다. 날짜가 바뀌면 고치고, 제안이 지워지면 일정도 지운다.
   제안마다 같은 색(구글 일정 색 11가지 중 하나). 바뀐 게 없으면 캘린더를 건드리지 않는다 */
const APP_URL = 'https://friese8807.github.io/proposal-room/';
function calSync_() {
  const P = PropertiesService.getScriptProperties();
  let id = prop_('CAL_ID'), cal = id ? CalendarApp.getCalendarById(id) : null;
  if (!cal) { cal = CalendarApp.createCalendar('제안 일정', { timeZone: TZ, color: CalendarApp.Color.BLUE, summary: '제안실 앱이 공고·제출·발표 일정을 자동으로 넣어요' }); id = cal.getId(); P.setProperty('CAL_ID', id); P.deleteProperty('CAL_MAP'); }
  const url = 'https://calendar.google.com/calendar/r?cid=' + encodeURIComponent(id);
  const props = rows_('제안').filter(p => p.id), ids = props.map(p => p.id).sort(), want = {};
  const K = { posted: '공고', due: '제출', pt: '발표' };
  props.forEach(p => Object.keys(K).forEach(k => {
    const v = String(p[k] || ''), d = v.slice(0, 10); if (!/^\d{4}-\d\d-\d\d$/.test(d)) return;
    const t = (v.match(/T(\d\d:\d\d)/) || [])[1] || '', color = String(ids.indexOf(p.id) % 11 + 1);
    const title = '[' + K[k] + '] ' + p.name + (Number(p.stage) >= 5 && p.result ? ' (' + p.result + ')' : '');
    want[p.id + '|' + k] = { title, d, t, color, desc: [p.org, p.notice ? '공고 ' + p.notice : '', '제안실: ' + APP_URL].filter(Boolean).join('\n') };
  }));
  const sig = JSON.stringify(want), C = CacheService.getScriptCache();
  if (C.get('calsig') === Utilities.base64Encode(Utilities.computeDigest(Utilities.DigestAlgorithm.MD5, sig + id))) return { url };
  let map = {}; try { map = JSON.parse(prop_('CAL_MAP') || '{}'); } catch (e) {}
  const t0 = Date.now(); let done = true;
  Object.keys(want).forEach(k => {
    const w = want[k], ws = JSON.stringify(w);
    if (map[k] && map[k].s === ws) return;
    if (Date.now() - t0 > 20000) { done = false; return; }   // 한 번에 다 못 하면 다음에 이어서
    if (map[k]) { try { cal.getEventById(map[k].id).deleteEvent(); } catch (e) {} }
    const [y, m, dd] = w.d.split('-').map(Number);
    const ev = w.t ? cal.createEvent(w.title, new Date(w.d + 'T' + w.t + ':00+09:00'), new Date(new Date(w.d + 'T' + w.t + ':00+09:00').getTime() + 3600000), { description: w.desc })
      : cal.createAllDayEvent(w.title, new Date(y, m - 1, dd), { description: w.desc });
    try { ev.setColor(w.color); } catch (e) {}
    map[k] = { id: ev.getId(), s: ws };
  });
  Object.keys(map).forEach(k => { if (want[k]) return; try { cal.getEventById(map[k].id).deleteEvent(); } catch (e) {} delete map[k]; });
  P.setProperty('CAL_MAP', JSON.stringify(map));
  if (done) C.put('calsig', Utilities.base64Encode(Utilities.computeDigest(Utilities.DigestAlgorithm.MD5, sig + id)), 21600);
  return { url };
}
/* 편집기에서 한 번 실행: 구글 캘린더 권한 허용 창을 띄운다(앱 설정의 '허용하러 가기'와 같다) */
function allowCalendar() { CalendarApp.getDefaultCalendar(); console.log('✓ 허용됐어요. 앱을 열면 \'제안 일정\' 캘린더가 만들어져요'); }
/* 공고번호가 없는 제안: 사업명으로 나라장터(개찰알림 검색, 최근 90일)에서 같은 공고를 찾아 공고번호·공고일(·빈 발주기관)을 채운다.
   공고번호가 있는데 평가항목·요구사항이 비었으면 RFP를 읽어 넣는다. 4분 안에 할 만큼만 하고, 남으면 다음에 이어서 */
function fillAll_() {
  const url = prop_('G2B_URL'), tok = prop_('G2B_TOKEN'), C = CacheService.getScriptCache(), t0 = Date.now();
  const out = { searched: 0, found: 0, docs: 0, items: 0, reqs: 0, left: 0 };
  if (!url || !tok) return Object.assign(out, { note: '개찰알림 연결 없음' });
  const N = x => String(x || '').replace(/\[.*?\]|\(.*?\)|[\s'`’·~\-]/g, '').replace(/^(\d{2,4}(년도?)?)+/, '').replace(/(용역|사업)+$/, '').toLowerCase();
  const P = rows_('제안'), upd = {};
  P.filter(p => !p.notice && Number(p.stage) < 5).forEach(p => {
    if (C.get('nsearch:' + p.id)) return;
    if (Date.now() - t0 > 150000) { out.left++; return; }
    C.put('nsearch:' + p.id, '1', 21600); out.searched++;
    const q = String(p.name).replace(/\[.*?\]|\(.*?\)/g, ' ').replace(/^['`’]?\d{2,4}(~['`’]?\d{2,4})?(년도?)?\s*/, '').replace(/\s+/g, ' ').trim().slice(0, 40);
    const r = g2bCall_(url, tok, { action: 'search', text: q, days: 90, kinds: ['Servc'] });
    if (!r.ok) return;
    const key = N(p.name), hits = (r.data.items || []).map(pickN_).filter(n => { const k = N(n.name); return k && (k === key || k.indexOf(key) >= 0 || key.indexOf(k) >= 0); })
      .sort((a, b) => (N(b.name) === key) - (N(a.name) === key) || String(b.postDt).localeCompare(String(a.postDt)));
    if (!hits.length) return;
    const h = hits[0]; upd[p.id] = { notice: h.no, posted: String(h.postDt || '').slice(0, 10), org: p.org || h.demand || h.org }; out.found++;
  });
  if (Object.keys(upd).length) withLock_(() => { const R = rows_('제안'); R.forEach(r => { const u = upd[r.id]; if (u && !r.notice) { r.notice = u.notice; if (!r.posted) r.posted = u.posted; if (!r.org) r.org = u.org; } }); writeAll_('제안', R); return {}; });
  const I = rows_('평가'), Q = rows_('요구');
  rows_('제안').filter(p => p.notice && Number(p.stage) < 5 && (!I.some(x => x.pid === p.id) || !Q.some(x => x.pid === p.id))).forEach(p => {
    if (C.get('dfill:' + p.id)) return;
    if (Date.now() - t0 > 170000) { out.left++; return; }
    C.put('dfill:' + p.id, '1', 21600);
    const r = docsSync_(p.id); out.docs++;
    if (r.ok) { out.items += r.data.items || 0; out.reqs += r.data.reqs || 0; }
  });
  return out;
}
function autoSync_() {
  const C = CacheService.getScriptCache(), I = rows_('평가'), R = rows_('요구');
  rows_('제안').forEach(p => {
    if (!p.notice || Number(p.stage) >= 5) return;
    const need = I.some(r => r.pid === p.id && !r.desc) || R.some(r => r.pid === p.id && !r.detail);
    if (!need || C.get('synced:' + p.id) || !C.get('docs13:' + String(p.notice).toUpperCase())) return;
    C.put('synced:' + p.id, '1', 21600);   // 6시간에 한 번만 시도
    docsSync_(p.id);
  });
}
/* ── 제약사항 점검 ── RFP 본문(시트 'RFP본문')을 줄마다 읽어 참가자격·인력·근무지·보안·비용 부담 조항을 찾고,
   '회사' 시트(면허·직접생산 품목·인증·규모·자격증)와 맞춰 본다. 결과: 안 돼요(no)·확인 필요(chk)·부담(warn)·충족(ok).
   예전에 앞부분만 저장된 RFP는 한 번 다시 읽어 끝까지 본다. 같은 RFP·같은 회사 정보면 6시간 기억 */
function rfpText_(no) {
  const R = rows_('RFP본문').filter(r => r.no === no || String(r.no).indexOf(no + '#') === 0)
    .sort((a, b) => (+(String(a.no).split('#')[1]) || 1) - (+(String(b.no).split('#')[1]) || 1));
  const text = R.map(r => r.text).join('');
  return { text, name: R.length ? R[0].name : '', cut: R.length === 1 && text.length >= 44990 };
}
function riskCheck_(pid, force) {
  const p = rows_('제안').find(r => r.id === pid);
  if (!p) return fail_('제안을 찾지 못했어요');
  const no = String(p.notice || '').trim().toUpperCase();
  if (!no) return { ok: true, data: { list: [], note: '나라장터 공고에서 만든 제안만 RFP를 점검할 수 있어요' } };
  const C = CacheService.getScriptCache();
  let T = rfpText_(no);
  if ((!T.text || T.cut) && !C.get('reread:' + no)) { C.put('reread:' + no, '1', 21600); C.remove('docs13:' + no); noticeDocs_(no); T = rfpText_(no); }
  if (!T.text) return { ok: true, data: { list: [], note: 'RFP 본문을 아직 읽지 못했어요. 제안 정보 고치기에서 공고를 다시 읽어 주세요' } };
  const co = rows_('회사'), key = 'risk1:' + pid + ':' + Utilities.base64EncodeWebSafe(Utilities.computeDigest(Utilities.DigestAlgorithm.MD5, JSON.stringify(co.map(c => [c.kind, c.name])) + T.text.length));
  const hit = !force && C.get(key);
  if (hit) return { ok: true, data: JSON.parse(hit) };
  const d = { list: riskScan_(T.text, co), n: T.text.length, name: T.name, cut: T.cut, at: now_(), co: co.length, note: '' };
  try { C.put(key, JSON.stringify(d), 21600); } catch (e) {}
  return { ok: true, data: d };
}
const LIC_ = [['소프트웨어사업자', /소프트웨어\s*사업자|컴퓨터\s*관련\s*서비스/], ['정보통신공사업', /정보통신\s*공사업/], ['엔지니어링사업자', /엔지니어링\s*(사업자|활동\s*주체)/],
  ['측량업', /측량업/], ['해양조사업', /해양조사\s*(업|업자|사업자)|수로조사\s*업/], ['정보보호 전문서비스 기업', /정보보호\s*전문\s*서비스/],
  ['전기공사업', /전기\s*공사업/], ['소방시설업', /소방시설\s*(공사|설계|관리)\s*업/], ['학술연구용역 등록', /학술\s*연구\s*용역.{0,10}(등록|자격)/]];
const CERT_ = ['정보관리기술사', '컴퓨터시스템응용기술사', '정보통신기술사', '측량및지형공간정보기술사', '정보처리기사', '정보처리산업기사', '정보보안기사', '정보통신기사', '전자계산기조직응용기사',
  '측량및지형공간정보기사', '지적기사', '빅데이터분석기사', 'CISA', 'CISSP', 'CISM', 'PMP', 'VCP', 'CCIE', 'CCNP', 'CCNA', 'OCP', 'RHCE', 'ITIL', 'SQLP', 'SQLD', 'ISMS-P'];
const ISO_ = [['ISO 9001', /ISO\s*9001|품질경영\s*시스템/], ['ISO 27001', /ISO\s*(\/\s*IEC\s*)?27001|정보보호\s*경영/], ['ISO 20000', /ISO\s*(\/\s*IEC\s*)?20000/], ['ISO 14001', /ISO\s*14001/],
  ['ISO 45001', /ISO\s*45001/], ['GS 인증', /GS\s*인증/], ['CMMI', /CMMI/], ['SP 인증', /SP\s*인증|프로세스\s*품질\s*인증/], ['ISMS', /ISMS/], ['기업부설연구소', /기업\s*부설\s*연구소/],
  ['벤처기업', /벤처\s*기업/], ['이노비즈', /이노비즈|기술혁신형\s*중소기업/], ['메인비즈', /메인비즈|경영혁신형\s*중소기업/]];
function riskScan_(text, co) {
  // 목차 줄('[별표 1] 경영상태 평가기준65', '가. 개요1')은 빼고 본문 줄만 본다
  const TOC = s => /^\[?\s*(별표|별지|붙임)\s*(제?\s*\d+)/.test(s) || (s.length < 70 && /[가-힣)\]]\d{1,3}$/.test(s));
  const L = String(text || '').split('\n').map(s => s.replace(/\s+/g, ' ').trim()).filter(s => s.length >= 4 && !TOC(s));
  const cut = s => s.length > 240 ? s.slice(0, 240) + '…' : s;
  const find = (re, also, n) => { const o = []; for (let i = 0; i < L.length && o.length < (n || 3); i++) { const s = L[i]; if (re.test(s) && (!also || also.test(s)) && o.indexOf(cut(s)) < 0) o.push(cut(s)); } return o; };
  const N = s => String(s || '').replace(/[\s()·\-_/]|주식회사|\(주\)/g, '').toLowerCase();
  const list = k => co.filter(c => c.kind === k).map(c => String(c.name));
  const mine = (k, key) => list(k).find(n => N(n) && (N(n).indexOf(N(key)) >= 0 || N(key).indexOf(N(n)) >= 0)) || '';
  const out = [], add = (cat, level, title, q, ours, fix) => out.push({ cat, level, title, q: q || [], ours: ours || '', fix: fix || '' });
  const noProfile = k => !list(k).length;
  const ELIG = /자격|등록|보유|소지|면허|신고|업자|업체|갖춘|구비/;
  // 1) 참가자격 — 면허·등록
  LIC_.forEach(([lab, re]) => {
    const q = find(re, ELIG); if (!q.length) return;
    const m = mine('면허·등록', lab);
    if (m) add('참가자격', 'ok', lab, q, '보유: ' + m);
    else if (noProfile('면허·등록')) add('참가자격', 'chk', lab + ' 필요', q, '회사 정보에 면허·등록이 아직 없어요', '설정 → 회사 정보에 우리 면허를 적어 두면 자동으로 맞춰 봐요');
    else add('참가자격', 'no', lab + ' 필요', q, '회사 정보에 없어요', '이 면허가 있는 업체가 대표사인 공동수급으로 가거나 참여를 다시 검토해요');
  });
  // 2) 직접생산확인 품목
  const dq = find(/직접\s*생산\s*확인/);
  if (dq.length) {
    const items = []; dq.concat(find(/세부\s*품명/)).forEach(s => { const m = s.match(/세부\s*품명\s*[:：]?\s*([가-힣A-Za-z0-9]{4,})/); if (m && items.indexOf(m[1]) < 0) items.push(m[1]); });
    // 품명이 아래 표에 따로 있으면: 직접생산 문장 뒤 12줄 안의 '…서비스' 품명
    if (!items.length) L.forEach((s, i) => { if (!/직접\s*생산\s*확인/.test(s)) return; L.slice(i + 1, i + 13).forEach(x => { const m = x.replace(/\s/g, '').match(/^([가-힣]{4,30}(서비스|구축|개발|유지보수|유지관리))$/); if (m && items.indexOf(m[1]) < 0) items.push(m[1]); }); });
    (items.length ? items : ['(품명은 RFP 원문 확인)']).forEach(it => {
      const m = items.length ? mine('직접생산 품목', it) : '';
      add('참가자격', m ? 'ok' : noProfile('직접생산 품목') || !items.length ? 'chk' : 'no', '직접생산확인 · ' + it, dq, m ? '보유: ' + m : '회사 정보에 없어요', m ? '' : '증명서 유효기간까지 확인해요');
    });
  }
  // 3) 기업 규모
  const sq = find(/중소\s*기업.{0,25}(만|한정|참여|제한|소기업)|대기업.{0,25}(참여|제한|불가|하한)|상호출자제한/);
  if (sq.length) {
    const sz = list('기업 규모').join(' ');
    add('참가자격', !sz ? 'chk' : /중소|소기업/.test(sz) ? 'ok' : 'no', '기업 규모 제한 (중소기업·대기업 참여 제한)', sq, sz ? '우리: ' + sz : '회사 정보에 기업 규모가 없어요');
  }
  // 4) 공동수급·하도급
  const hq = find(/하도급/, /불허|금지|불가|허용하지|않는다|제한/);
  if (hq.length) add('수행 방식', 'warn', '하도급 제한', hq, '', '모자란 기술(인프라·모델·보안 등)은 하도급이 아니라 공동수급으로 넣어요');
  const jq = find(/공동\s*수급/, /허용|가능|이하|지분/);
  if (jq.length) add('수행 방식', 'ok', '공동수급 허용', jq.slice(0, 2), '', '구성원 수·최소 지분과 협정서 등록 기한(입찰 전날)을 지켜요');
  // 5) 상주·근무지
  const wq = find(/상주|근무\s*(장소|지)|용역\s*사무실|위치함|소재지/, /(시|구|동|로|길|청사|센터|기실|본원|사무실)\b|청사|기실|센터/);
  if (wq.length) add('인력', 'warn', '상주·근무지 조건', wq, list('근무 거점').length ? '우리 거점: ' + list('근무 거점').join(', ') : '', '상주 인원·출퇴근·비용을 견적에 넣어요');
  // 6) 인력 경력·재직
  const eq = find(/(경력|재직|근무)\s*(기간)?\s*\d+\s*(년|개월)\s*이상|특급\s*기술자|고급\s*기술자|ITSQF|정규직/);
  if (eq.length) add('인력', 'chk', '투입 인력 경력·재직·소속 요건', eq, '', '이 조건에 맞는 사람을 이름까지 정해 두어요');
  // 7) 자격증
  const comp = L.map(s => s.replace(/\s/g, '')), certs = [];
  CERT_.forEach(c => { const re = /^[A-Z-]+$/.test(c) ? new RegExp('(^|[^A-Za-z])' + c + '([^A-Za-z]|$)') : null;
    const i = comp.findIndex(s => re ? re.test(s) : s.indexOf(c) >= 0); if (i >= 0) certs.push([c, cut(L[i])]); });
  certs.forEach(([c, s]) => { const m = mine('자격증 보유', c);
    add('인력', m ? 'ok' : 'chk', '자격증 · ' + c, [s], m ? '보유: ' + m : noProfile('자격증 보유') ? '회사 정보에 자격증 보유자가 없어요' : '회사 정보에 없어요', m ? '' : '보유자를 투입 인력에 넣거나 파트너 인력으로 채워요'); });
  // 8) 인증 (정량 점수·가점)
  ISO_.forEach(([lab, re]) => { const q = find(re, /평가|가점|인증|보유|정량|신뢰|점수|배점/, 2); if (!q.length) return; const m = mine('인증', lab);
    add('인증·평가', m ? 'ok' : noProfile('인증') ? 'chk' : 'warn', lab + (m ? '' : ' — 정량 점수에 들어가요'), q, m ? '보유: ' + m : '회사 정보에 없어요', m ? '유효기간이 제출일까지인지 확인해요' : '없으면 그만큼 점수를 잃어요'); });
  const cq = find(/신용\s*평가\s*등급|경영\s*상태/, null, 2);
  if (cq.length) { const g = list('신용등급').join(' '); add('인증·평가', g ? 'ok' : 'chk', '경영상태 (신용평가등급)', cq, g ? '우리: ' + g : '회사 정보에 신용등급이 없어요', '평가기준일에 유효한 등급인지 확인해요'); }
  const pq = find(/(유사|동일|동종)\s*(사업|분야|용역)?\s*(수행)?\s*실적|최근\s*\d+\s*년\s*(간|이내)?.{0,12}실적/, null, 2);
  if (pq.length) add('인증·평가', 'chk', '유사 실적 기준', pq, list('대표 실적').length ? '대표 실적 ' + list('대표 실적').length + '건 등록됨' : '', '실적증명서 발급(발주처 날인)에 며칠 걸려요. 미리 신청해요');
  // 9) 보안 제약
  const bq = find(/노트북|원격\s*(접속|접근|근무|지원)|USB|휴대용\s*저장/, /금지|불가|제한|않|반입/);
  if (bq.length) add('보안', 'warn', '노트북·원격접속·저장매체 제한', bq, '', '현장 PC·반입 절차를 수행 계획에 넣어요. 본사 원격 지원은 못 해요');
  const vq = find(/보안\s*위약금|보안\s*위규/, null, 2);
  if (vq.length) add('보안', 'warn', '보안 위규 시 위약금', vq, '', '보안 교육·점검 기록을 매달 남겨요');
  // 10) 비용·책임 부담
  const fq = find(/무상|무료로|(수행사|계약상대자|사업자|제안사)\S{0,3}\s*(의\s*)?(비용|부담|책임)|비용은?\s*.{0,12}부담/, null, 4);
  if (fq.length) add('비용·책임', 'warn', '우리가 비용·책임을 지는 조항', fq, '', '견적에 넣거나 질의로 범위를 줄여요');
  const gq = find(/고용.{0,12}(승계|유지)/, null, 2);
  if (gq.length) add('비용·책임', 'warn', '기존 인력 고용승계', gq, '', '승계 대상 인원·임금 수준을 미리 알아봐요');
  const lq = find(/지체\s*상금|위약금|감액|손해\s*배상/, null, 3);
  if (lq.length) add('비용·책임', 'warn', '지체상금·위약금·감액', lq, '', 'SLA 목표를 지킬 수 있는 인원·체계인지 봐요');
  const xq = find(/(인건비|대가|임금).{0,12}(미지급|지급하지|부담)/, null, 2);
  if (xq.length) add('비용·책임', 'warn', '인력 교체·인수인계 기간 인건비 미지급', xq, '', '교체가 없도록 인력을 확정하고 대체 인력을 정해 둬요');
  const oq = find(/열람|미확인|확인하지\s*않/, /책임|불이익|제안사/, 2);
  if (oq.length) add('비용·책임', 'warn', '현장·자료 확인 안 하면 제안사 책임', oq, '', '마감 전에 현장 열람을 신청해요(보안서약)');
  const tq = find(/24\s*시간|365\s*일|휴일.{0,6}(대응|근무)|야간.{0,6}(대응|근무)/, null, 2);
  if (tq.length) add('수행 방식', 'warn', '취약 시간(야간·주말) 대응', tq, '', '비상 연락망·출동 시간을 숫자로 약속해요');
  const ord = { no: 0, chk: 1, warn: 2, ok: 3 };
  return out.sort((a, b) => ord[a.level] - ord[b.level]);
}
/* ── 참고자료 '지금 찾기': Claude 예약 작업을 바로 한 번 돌린다(API 트리거). 열쇠는 관리자가 앱 설정에서 넣고 스크립트 속성에만 둔다 */
const ROUTINE_ID = 'trig_019suA3Wx5mGGX7LHx5Tyaug';
function refNow_(pid, me) {
  const tok = prop_('ROUTINE_TOKEN');
  if (!tok) return fail_('관리자가 설정에서 \'지금 찾기\' 열쇠를 넣어야 해요');
  const C = CacheService.getScriptCache(), ck = 'refnow:' + pid;
  if (C.get(ck)) return fail_('방금 요청했어요. 10분쯤 뒤에 다시 해 주세요');
  const nowS = kstFmt_(new Date(), "yyyy-MM-dd'T'HH:mm");
  withLock_(() => { put_('proposals', [{ id: pid, refReq: nowS }], me); return {}; });
  const res = UrlFetchApp.fetch('https://api.anthropic.com/v1/claude_code/routines/' + (prop_('ROUTINE_ID') || ROUTINE_ID) + '/fire', {
    method: 'post', contentType: 'application/json', muteHttpExceptions: true,
    headers: { Authorization: 'Bearer ' + tok, 'anthropic-version': '2026-10-21' },
    payload: JSON.stringify({ text: '제안실 앱에서 지금 찾기 요청 (제안 id ' + pid + ', ' + nowS + ')' }) });
  const code = res.getResponseCode();
  if (code >= 300) return fail_(code === 401 ? '\'지금 찾기\' 열쇠가 맞지 않아요. 설정에서 다시 넣어 주세요' : code === 429 ? '요청이 너무 많아요. 잠시 뒤에 다시 해 주세요' : '바로 찾기를 시작하지 못했어요(' + code + ')');
  C.put(ck, '1', 600);
  return { ok: true, data: { at: nowS } };
}
function probeDocs_(no) {
  const C = CacheService.getScriptCache(), n = +(C.get('probe2') || 0);
  if (n >= 20) return fail_('잠시 뒤에 다시 해 주세요');
  C.put('probe2', String(n + 1), 3600);
  let cal = ''; try { const c = calSync_(); cal = 'ok ' + Object.keys(JSON.parse(prop_('CAL_MAP') || '{}')).length + '개'; } catch (e) { cal = 'err ' + String(e.message || e).slice(0, 400); }
  if (no === 'LOAD') { const t0 = Date.now(), adm = rows_('사람').filter(u => u.role === 'admin' && u.status === 'active')[0]; let d = {}, er = '';
    try { d = load_(adm); } catch (e) { er = String(e.message || e).slice(0, 300); }
    return { ok: true, data: { ms: Date.now() - t0, er, sz: JSON.stringify(d).length, cal: d.cal && (d.cal.err || 'ok'), n: Object.keys(d).filter(k => Array.isArray(d[k])).map(k => k + ':' + d[k].length).join(' ') } }; }   // 앱 첫 화면 불러오기 점검(건수·시간만)
  if (no === 'FILL') return { ok: true, data: fillAll_() };   // 공고번호 찾기 + RFP로 평가항목·요구사항 채우기(건수만)
  if (no === 'CAL') { let au = ''; try { au = String(ScriptApp.getAuthorizationInfo(ScriptApp.AuthMode.FULL).getAuthorizationStatus()); } catch (e) { au = 'err'; }
    return { ok: true, data: { cal: cal.replace(/^err /, 'err ').slice(0, 400), auth: au } }; }   // 캘린더만 점검
  const d = noticeDocs_(no);
  let auth = ''; try { auth = String(ScriptApp.getAuthorizationInfo(ScriptApp.AuthMode.FULL).getAuthorizationStatus()); } catch (e) { auth = 'err'; }
  return { ok: true, data: { ver: 'docs10', cal, auth, note: d.note, dbg: d.dbg || [], files: d.files.map(f => f.name.replace(/^.*\./, '*.') + ':' + (f.ok ? '읽음' + JSON.stringify(f.found) : f.why)), items: d.items.length, itemSum: d.items.reduce((a, x) => a + x.score, 0),
    sampleItems: d.items.slice(0, 4).map(x => x.name + ' ' + x.score), reqs: d.reqs.length, sampleReqs: d.reqs.slice(0, 3).map(x => x.rid + ' ' + x.name), descN: d.items.filter(x => x.desc).length, detailN: d.reqs.filter(x => x.detail).length, detail0: (d.reqs[0] && d.reqs[0].detail || '').slice(0, 80), checks: d.checks.slice(0, 6), pt: d.pt } };
}

/* 편집기에서 한 번 실행: PDF 를 읽으려고 구글 드라이브 권한 허용 창을 띄운다 */
function allowDrive() {
  DriveApp.getRootFolder();
  console.log('✓ 허용됐어요. 이제 RFP PDF도 읽어요');
}
/* 편집기에서 한 번 실행: 다른 서버(개찰알림)에 연결하는 권한 허용 창을 띄운다 */
function allowFetch() {
  UrlFetchApp.fetch('https://www.google.com/', { muteHttpExceptions: true });
  console.log('✓ 허용됐어요. 이제 앱 설정에서 개찰알림을 연결해 주세요');
}

/* ── 시트 ── 한 요청 안에서 스프레드시트는 한 번만 열고, 같은 시트는 한 번만 읽는다 */
let ss0_ = null, sh0_ = {}, rows0_ = {};
function prop_(k) { return PropertiesService.getScriptProperties().getProperty(k); }
function ss_() { return ss0_ || (ss0_ = SpreadsheetApp.openById(prop_('SHEET_ID'))); }
function sh_(name) {
  if (sh0_[name]) return sh0_[name];
  let sh = ss_().getSheetByName(name);
  if (!sh && SHEETS[name]) { sh = ss_().insertSheet(name); sh.getRange(1, 1, 1, SHEETS[name].length).setValues([SHEETS[name]]).setFontWeight('bold'); sh.setFrozenRows(1); }
  return (sh0_[name] = sh);
}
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
  // 안전장치: 제안은 한 번에 하나만 지운다. 여러 줄이 한꺼번에 사라지는 쓰기는 막는다(원인 모를 일괄 삭제 방지)
  if (name === '제안' && last - 1 - n > 1) throw new Error('제안 여러 개를 한꺼번에 지우려 해서 멈췄어요(' + (last - 1) + '→' + n + ')');
  if (s.getLastColumn() < cols.length) s.getRange(1, 1, 1, cols.length).setValues([cols]).setFontWeight('bold');   // 칸이 늘었으면 제목 줄도
  if (last > 1) s.getRange(2, 1, last - 1, cols.length).clearContent();
  if (n) s.getRange(2, 1, n, cols.length).setNumberFormat('@').setValues(rows.map(r => cols.map(k => r[k] == null ? '' : String(r[k]))));
  rows0_[name] = rows.map(o => Object.assign({}, o));
}
const cellIn_ = v => v instanceof Date ? kstFmt_(v, 'yyyy-MM-dd') : String(v == null ? '' : v);
const now_ = () => kstFmt_(new Date(), "yyyy-MM-dd'T'HH:mm:ss");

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
