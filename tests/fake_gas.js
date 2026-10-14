// 試験の道具：偽の Google の部品（シート・設定・Chatwork・予約）。見本の名前はすべて架空
const HEAD = ['自動\nステータス', '所属', 'スタッフコード', 'スタッフ氏名', '担当営業', '担当SM', '派遣先名', '決定日', '契約開始日', '契約満了日', '接触日', '危険度', '退職予定日', '実退職日', '退職理由', '紹介料', '紹介', '備考'];
const AI_ID = 11687305;
const D = (s) => new Date(s + 'T00:00:00+09:00');
const jstYmd = (d) => new Date(d.getTime() + 9 * 3600 * 1000).toISOString().slice(0, 10);

// 見本の行：{列番号: 値}
function masterRows(allFilled) {
  const rows = [
    { 2: 'a00001', 3: '見本 太郎', 5: '野口', 6: '○○工業', 13: D('2026-10-31') },           // 対象（紹介・備考が空）
    { 2: 'a00002', 3: '見本 花子', 5: '山田', 6: '△△商事', 13: D('2026-10-15'), 17: '理由' }, // 対象（不明の担当SM・紹介が空）
    { 2: 'a00003', 3: '見本 次郎', 5: '村上', 13: D('2026-09-30') },                           // 先月なので対象外
    { 2: 'a00004', 3: '見本 三郎', 5: '村上', 13: D('2026-10-20'), 16: '可', 17: '理由' },     // 埋まっている
    { 2: 'a00005', 3: '見本 四郎', 5: '髙田' },                                                 // 退職していない
  ];
  if (allFilled) rows.forEach((r) => { if (r[13]) { r[16] = '可'; r[17] = '理由'; } });
  return rows.map((r) => { const a = new Array(HEAD.length).fill(''); Object.entries(r).forEach(([k, v]) => { a[k] = v; }); return a; });
}

function display(v) {
  if (v instanceof Date) return jstYmd(v).replace(/-/g, '/');
  if (v === true) return 'TRUE';
  if (v === false) return 'FALSE';
  return String(v);
}

function fakeSheet(values) {
  const width = Math.max(...values.map((r) => r.length));
  const grid = values.map((r) => r.concat(new Array(width - r.length).fill('')));
  const range = (r, c, nr, nc) => {
    const part = grid.slice(r - 1, r - 1 + nr).map((row) => row.slice(c - 1, c - 1 + nc));
    return { getValues: () => part.map((x) => x.slice()), getDisplayValues: () => part.map((x) => x.map(display)) };
  };
  return {
    getLastRow: () => grid.length,
    getLastColumn: () => width,
    getRange: range,
    getDataRange: () => range(1, 1, grid.length, width),
  };
}

function fakeGas(opts = {}) {
  const head = HEAD.map((h) => (opts.renameHeader && h === opts.renameHeader[0] ? opts.renameHeader[1] : h));
  const sheets = {
    '派遣スタッフマスタ': fakeSheet([['', '派遣社員 稼働管理マスタ（1人＝1行）'], [''], head].concat(masterRows(opts.allFilled))),
    '週次_担当者': fakeSheet([
      ['担当者', '役割', 'Chatwork_ID', 'ルームID', '有効'],
      ['石田', '部長', '100', '372792909', true],
      ['村上', '担当者', '200', '372792909', true],
      ['野口', '担当者', '300', '372792909', true],
      ['高田', '担当者', '400\n', '372792909', true],
    ]),
    '週次_設定': fakeSheet([['設定名', '設定値', '説明'], ['HOLIDAYS', opts.holidays || '', '会社休業日']]),
  };
  const g = {
    sent: [],
    scriptProps: Object.assign({}, opts.scriptProps),
    userProps: opts.noToken ? {} : { TRM_AI_TOKEN: 'abcdefghij0123456789ABCD' }, // scan-secrets: sample（試験用の偽の鍵）
    triggers: [],
  };
  const props = (store) => ({
    getProperty: (k) => (k in store ? store[k] : null),
    setProperty: (k, v) => { store[k] = String(v); },
    deleteProperty: (k) => { delete store[k]; },
  });
  const defaultHttp = (url, method) => {
    if (method === 'post') return { code: 200, body: JSON.stringify({ message_id: '1' }) };
    if (/\/me$/.test(url)) return { code: 200, body: JSON.stringify({ account_id: opts.meId || AI_ID, name: opts.meId ? 'ほかの人' : 'AI業務通知' }) };
    const m = url.match(/\/rooms\/(\d+)\/members$/);
    if (m) {
      const ids = (m[1] === opts.notMemberOf ? [] : [AI_ID]).concat([100, 200, 300, 400]);
      return { code: 200, body: JSON.stringify(ids.map((id) => ({ account_id: id }))) };
    }
    return { code: 404, body: '{}' };
  };
  const now = (opts.today || '2026-10-14') + 'T09:15:00+09:00';
  class FakeDate extends Date {
    constructor(...a) { if (a.length) super(...a); else super(now); }
    static now() { return new Date(now).getTime(); }
  }
  const trigger = (handler) => {
    const t = { handler, getHandlerFunction: () => handler };
    const b = {
      timeBased: () => b,
      everyDays: (n) => { t.everyDays = n; return b; },
      atHour: (h) => { t.hour = h; return b; },
      inTimezone: (tz) => { t.tz = tz; return b; },
      create: () => { g.triggers.push(t); return t; },
    };
    return b;
  };
  g.globals = {
    console: { log() {} },
    Date: FakeDate,
    SpreadsheetApp: {
      openById: () => ({ getSheetByName: (n) => sheets[n] || null, getSpreadsheetTimeZone: () => 'Asia/Tokyo' }),
    },
    PropertiesService: { getScriptProperties: () => props(g.scriptProps), getUserProperties: () => props(g.userProps) },
    UrlFetchApp: {
      fetch: (url, o = {}) => {
        const method = (o.method || 'get').toLowerCase();
        if (method === 'post') g.sent.push({ url, method, body: o.payload && o.payload.body });
        const r = (opts.http || defaultHttp)(url, method);
        return { getResponseCode: () => r.code, getContentText: () => r.body };
      },
    },
    Utilities: {
      formatDate: (d, tz, fmt) => {
        if (tz !== 'Asia/Tokyo' || fmt !== 'yyyy-MM-dd') throw new Error('偽の formatDate は Asia/Tokyo の yyyy-MM-dd だけ');
        return jstYmd(d);
      },
    },
    ScriptApp: {
      newTrigger: trigger,
      getProjectTriggers: () => g.triggers.slice(),
      deleteTrigger: (t) => { const i = g.triggers.indexOf(t); if (i >= 0) g.triggers.splice(i, 1); },
    },
    LockService: {
      getScriptLock: () => ({ tryLock: () => !opts.lockBusy, waitLock: () => {}, releaseLock: () => {} }),
      getUserLock: () => ({ tryLock: () => !opts.lockBusy, waitLock: () => {}, releaseLock: () => {} }),
    },
    Session: { getEffectiveUser: () => ({ getEmail: () => 'm44468008@gmail.com' }) },
  };
  return g;
}

module.exports = { fakeGas, HEAD };
