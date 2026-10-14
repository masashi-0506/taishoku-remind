/**
 * 退職者の入力リマインド v1.0.0
 * 「派遣スタッフマスタ」で今月退職の人の「紹介」（Q列）か「備考」（R列）が空なら、
 * 平日の朝9時台に、AI業務通知の名前で週次の担当者ルームの担当SMあてに知らせる。
 * 今の通知（週次・決定・退職）のファイルとは別に動く。中の名前はすべて TRM_ で始める。
 * 設計書・試験は Mac の ~/クロードコード/taishoku-remind にある（直すときはそこで直して試験してから貼り直す）。
 */
var TRM_VERSION = '1.0.0';

/** 計算だけの部分（Google の部品を使わない。Node で試験できる） */
var TRM_CORE = (function () {
  'use strict';

  var HEADERS = {
    code: 'スタッフコード', name: 'スタッフ氏名', sm: '担当SM', company: '派遣先名',
    retire: '実退職日', intro: '紹介', note: '備考'
  };

  function text(v) { return v === null || v === undefined ? '' : String(v).trim(); }
  function isDate(v) { return Object.prototype.toString.call(v) === '[object Date]'; }

  /** 3行目の見出しから、使う列の位置（0から）を探す。空白・改行は無視して比べる */
  function findColumns(header) {
    var keys = header.map(function (h) { return text(h).replace(/\s+/g, ''); });
    var cols = {};
    Object.keys(HEADERS).forEach(function (k) {
      var i = keys.indexOf(HEADERS[k]);
      if (i < 0) throw new Error('見出しが見つかりません：' + HEADERS[k]);
      cols[k] = i;
    });
    return cols;
  }

  /** 名前をそろえる：空白（全角も）を除き、「髙」を「高」にする */
  function normalizeName(s) {
    return text(s).replace(/[\s　]+/g, '').replace(/髙/g, '高');
  }

  /** シートの行を、使う欄だけの形にする。実退職日は日付のときだけ yyyy-MM-dd（A列の式の ISNUMBER と同じ） */
  function toRecords(values, displays, cols, ymdOf, firstRow) {
    var out = [];
    values.forEach(function (v, i) {
      var d = displays[i];
      var name = text(d[cols.name]);
      if (!name) return;
      out.push({
        row: firstRow + i,
        code: text(d[cols.code]), name: name, sm: text(d[cols.sm]), company: text(d[cols.company]),
        intro: text(d[cols.intro]), note: text(d[cols.note]),
        retireYmd: isDate(v[cols.retire]) ? ymdOf(v[cols.retire]) : ''
      });
    });
    return out;
  }

  /** 実退職日が今月で、紹介か備考が空の人を選ぶ */
  function selectTargets(records, todayYmd) {
    var month = todayYmd.slice(0, 7);
    return records.filter(function (r) {
      return r.retireYmd.slice(0, 7) === month && (!r.intro || !r.note);
    }).map(function (r) {
      var t = {};
      Object.keys(r).forEach(function (k) { t[k] = r[k]; });
      t.missing = !r.intro && !r.note ? '紹介・備考' : (!r.intro ? '紹介' : '備考');
      return t;
    });
  }

  /** 今日は送る日か。土日と「週次_設定」の HOLIDAYS の日は送らない */
  function sendDay(todayYmd, holidaysText) {
    var p = todayYmd.split('-').map(Number);
    var wd = new Date(Date.UTC(p[0], p[1] - 1, p[2])).getUTCDay();
    if (wd === 0 || wd === 6) return { send: false, reason: '土日' };
    var holidays = text(holidaysText).split(',').map(function (s) { return s.trim(); });
    if (holidays.indexOf(todayYmd) >= 0) return { send: false, reason: '会社の休み' };
    return { send: true, reason: '' };
  }

  /** 「週次_担当者」の表（1行目は見出し）を読む。番号は数字だけにする */
  function parsePeople(values) {
    return values.slice(1).filter(function (r) { return text(r[0]); }).map(function (r) {
      return {
        name: text(r[0]), key: normalizeName(r[0]), role: text(r[1]),
        id: text(r[2]).replace(/\D/g, ''), enabled: r[4] === true || text(r[4]).toUpperCase() === 'TRUE'
      };
    });
  }

  /** 担当SMごとにまとめる。分からない担当SMの人は、部長あての「不明」の組（最後）にまとめる */
  function groupBySm(targets, people) {
    var active = people.filter(function (p) { return p.enabled && p.id; });  // 番号が空の人には [To] が送れないので外す
    var groups = active.map(function (p) { return { person: p, unknown: false, items: [] }; });
    var unknownItems = [];
    targets.forEach(function (t) {
      var key = normalizeName(t.sm);
      var g = key && groups.filter(function (x) { return x.person.key === key; })[0];
      if (g) g.items.push(t); else unknownItems.push(t);
    });
    var out = groups.filter(function (g) { return g.items.length; });
    if (unknownItems.length) {
      var manager = active.filter(function (p) { return p.role === '部長'; })[0];
      if (!manager) throw new Error('週次_担当者に有効な部長がいません');
      out.push({ person: manager, unknown: true, items: unknownItems });
    }
    out.forEach(function (g) {
      g.items.sort(function (a, b) {
        return a.retireYmd < b.retireYmd ? -1 : a.retireYmd > b.retireYmd ? 1 : a.row - b.row;
      });
    });
    return out;
  }

  function itemLine(t, unknown) {
    var p = t.retireYmd.split('-');
    var place = (t.company ? t.company + '／' : '') + Number(p[1]) + '/' + Number(p[2]) + '退職';
    return '・' + (t.code ? t.code + ' ' : '') + t.name + '（' + place + '）…' + t.missing + 'が空' +
      (unknown ? '（担当SM：' + (t.sm || '空') + '）' : '');
  }

  /** 送る文面を作る（設計書 4. の形） */
  function buildMessage(groups, sheetUrl) {
    var seen = {}, lines = [];
    groups.forEach(function (g) {
      if (seen[g.person.id]) return;
      seen[g.person.id] = true;
      lines.push('[To:' + g.person.id + ']' + g.person.name + 'さん');
    });
    lines.push('【退職者の入力のお願い】');
    lines.push('今月退職の方で「紹介」か「備考」が空です。入力をお願いします。');
    lines.push('');
    groups.forEach(function (g) {
      lines.push(g.unknown
        ? '■ 担当SM が空・不明（' + g.person.name + 'さん、確認をお願いします）（' + g.items.length + '人）'
        : '■ ' + g.person.name + 'さん（' + g.items.length + '人）');
      g.items.forEach(function (t) { lines.push(itemLine(t, g.unknown)); });
    });
    lines.push('');
    lines.push('シート：' + sheetUrl);
    lines.push('（入力が済むと、次の日から出なくなります）');
    return lines.join('\n');
  }

  return {
    findColumns: findColumns, normalizeName: normalizeName, toRecords: toRecords,
    selectTargets: selectTargets, sendDay: sendDay,
    parsePeople: parsePeople, groupBySm: groupBySm, buildMessage: buildMessage
  };
})();

/** シート・Chatwork・予約につなぐ部分 */
var TRM_APP = (function () {
  'use strict';

  var BOOK_ID = '1FckzOkJZy1pwP5n7Ra60M86NFGMCOwaoJzcbPSCDZQI';
  var SHEET_URL = 'https://docs.google.com/spreadsheets/d/' + BOOK_ID + '/edit?gid=1595668154';
  var MASTER = '派遣スタッフマスタ', PEOPLE = '週次_担当者', CONFIG = '週次_設定';
  var HEADER_ROW = 3;
  var ROOM_ID = '372792909';        // 週次の担当者ルーム
  var ERROR_ROOM_ID = '450349792';  // アプリのエラー（すべて）
  var TZ = 'Asia/Tokyo';
  var AI_ACCOUNT_ID = '11687305';   // AI業務通知
  var TOKEN_KEY = 'TRM_AI_TOKEN', DONE_KEY = 'TRM_LAST_DONE', HANDLER = 'TRM_run';
  var API = 'https://api.chatwork.com/v2';

  function sp() { return PropertiesService.getScriptProperties(); }
  function up() { return PropertiesService.getUserProperties(); }
  function roomId() { return sp().getProperty('TRM_ROOM_ID') || ROOM_ID; }
  function errorRoomId() { return sp().getProperty('CHATWORK_ERROR_ROOM_ID') || ERROR_ROOM_ID; }
  function today() { return Utilities.formatDate(new Date(), TZ, 'yyyy-MM-dd'); }
  function log(s) { console.log(s); return s; }

  function token() {
    var t = up().getProperty(TOKEN_KEY);
    if (!t) throw new Error('AI業務通知の鍵がしまわれていません（先に TRM_storeToken を動かしてください）');
    return t;
  }

  /** Chatwork API。200番台以外は止める（返事の本文はエラーに入れない） */
  function api(method, path, body) {
    var opt = { method: method, headers: { 'X-ChatWorkToken': token() }, muteHttpExceptions: true };
    if (body !== undefined) opt.payload = { body: body };
    var res = UrlFetchApp.fetch(API + path, opt);
    var code = res.getResponseCode();
    if (code < 200 || code >= 300) {
      throw new Error((method === 'post' ? 'Chatwork に送れませんでした' : 'Chatwork から読めませんでした') + '（HTTP ' + code + '）');
    }
    return JSON.parse(res.getContentText() || 'null');
  }

  function book() { return SpreadsheetApp.openById(BOOK_ID); }
  function sheet(ss, name) {
    var sh = ss.getSheetByName(name);
    if (!sh) throw new Error('表が見つかりません：' + name);
    return sh;
  }

  function holidays(ss) {
    var row = sheet(ss, CONFIG).getDataRange().getDisplayValues().filter(function (r) { return String(r[0]).trim() === 'HOLIDAYS'; })[0];
    return row ? row[1] : '';
  }

  function people(ss) { return TRM_CORE.parsePeople(sheet(ss, PEOPLE).getDataRange().getDisplayValues()); }

  /** 今日の対象を読み、文面を作る */
  function build(ss, day) {
    var master = sheet(ss, MASTER);
    var last = master.getLastRow(), width = master.getLastColumn();
    var cols = TRM_CORE.findColumns(master.getRange(HEADER_ROW, 1, 1, width).getDisplayValues()[0]);
    var targets = [];
    if (last > HEADER_ROW) {
      var range = master.getRange(HEADER_ROW + 1, 1, last - HEADER_ROW, width);
      var tz = ss.getSpreadsheetTimeZone();
      var ymdOf = function (d) { return Utilities.formatDate(d, tz, 'yyyy-MM-dd'); };
      var records = TRM_CORE.toRecords(range.getValues(), range.getDisplayValues(), cols, ymdOf, HEADER_ROW + 1);
      targets = TRM_CORE.selectTargets(records, day);
    }
    var groups = TRM_CORE.groupBySm(targets, people(ss));
    return { targets: targets, groups: groups, message: targets.length ? TRM_CORE.buildMessage(groups, SHEET_URL) : '' };
  }

  /** エラーのルームへ知らせる。送れなければ、元のエラーと一緒に投げる（Google の失敗のメールが最後の知らせ） */
  function notifyError(e) {
    var reason = (e && e.message) || String(e);
    try {
      api('post', '/rooms/' + errorRoomId() + '/messages', '【退職者の入力リマインド】うまく動きませんでした：' + reason);
    } catch (e2) {
      throw new Error(reason + '（エラーの知らせも送れませんでした：' + e2.message + '）');
    }
  }

  function runUnlocked() {
    var day = today();
    var weekend = TRM_CORE.sendDay(day, '');
    if (!weekend.send) return '送らない日：' + weekend.reason;
    if (sp().getProperty(DONE_KEY) === day) return '今日は済み';
    token();  // 鍵が無ければ、エラーのルームにも送れないので、ここで投げる
    try {
      var ss = book();
      var hol = TRM_CORE.sendDay(day, holidays(ss));
      if (!hol.send) return '送らない日：' + hol.reason;
      var b = build(ss, day);
      if (!b.targets.length) {
        sp().setProperty(DONE_KEY, day);
        return '対象なし';
      }
      api('post', '/rooms/' + roomId() + '/messages', b.message);
      sp().setProperty(DONE_KEY, day);
      return '送った：' + b.targets.length + '人';
    } catch (e) {
      notifyError(e);
      return 'エラーを知らせた';
    }
  }

  function run() {
    // 週次の通知はプロジェクト全体の札（ScriptLock）を5分・15分ごとに使うので、こちらはアカウントごとの札を使う
    var lock = LockService.getUserLock();
    if (!lock.tryLock(30000)) {
      notifyError(new Error('ほかの動きが終わらず、今日の分を確かめられませんでした'));
      return log('エラーを知らせた');
    }
    try { return log(runUnlocked()); } finally { lock.releaseLock(); }
  }

  /** 送らずに、今日送るはずの文面を見せる */
  function preview() {
    var day = today(), ss = book();
    var s = TRM_CORE.sendDay(day, holidays(ss));
    var b = build(ss, day);
    var lines = ['退職者の入力リマインド ' + TRM_VERSION + '（ためし。送っていません）'];
    lines.push('今日：' + day + (s.send ? '' : '（本番では送らない日：' + s.reason + '）'));
    if (sp().getProperty(DONE_KEY) === day) lines.push('（今日の分はもう済んでいます）');
    lines.push('送り先：ルーム ' + roomId());
    lines.push(b.targets.length ? '対象：' + b.targets.length + '人' : '対象：なし（本番では送りません）');
    if (b.message) lines.push('----- 文面 -----', b.message);
    return log(lines.join('\n'));
  }

  /** 設定の画面（スクリプト プロパティ）に貼った鍵を、見えない場所（ユーザー プロパティ）へ移す */
  function storeToken() {
    var raw = sp().getProperty(TOKEN_KEY);
    if (!raw) return log('スクリプト プロパティ TRM_AI_TOKEN がありません');
    var t = String(raw).replace(/\s+/g, '');
    if (!/^[A-Za-z0-9]{20,64}$/.test(t)) {
      sp().deleteProperty(TOKEN_KEY);  // 形が違っても、社員が見える場所には残さない
      return log('鍵の形ではありません。設定の画面からは消しました。もう一度貼ってください');
    }
    up().setProperty(TOKEN_KEY, t);
    sp().deleteProperty(TOKEN_KEY);
    return log('しまいました');
  }

  function removeTriggers() {
    var n = 0;
    ScriptApp.getProjectTriggers().forEach(function (t) {
      if (t.getHandlerFunction() === HANDLER) { ScriptApp.deleteTrigger(t); n++; }
    });
    return n;
  }

  /** ルームを確かめてから、毎日9時台の予約を作る（前の予約は消す） */
  function start() {
    token();
    var me = api('get', '/me');
    if (String(me.account_id) !== AI_ACCOUNT_ID) {
      throw new Error('鍵が AI業務通知のものではありません（' + me.name + '）。TRM_storeToken からやり直してください');
    }
    var roomMembers = [];
    [roomId(), errorRoomId()].forEach(function (id, i) {
      var ids = (api('get', '/rooms/' + id + '/members') || []).map(function (m) { return String(m.account_id); });
      if (ids.indexOf(String(me.account_id)) < 0) throw new Error('AI業務通知がルーム ' + id + ' に入っていません');
      if (i === 0) roomMembers = ids;
    });
    var outside = people(book()).filter(function (p) { return p.enabled && roomMembers.indexOf(p.id) < 0; })
      .map(function (p) { return p.name; });
    removeTriggers();
    ScriptApp.newTrigger(HANDLER).timeBased().everyDays(1).atHour(9).inTimezone(TZ).create();
    return log('予約を作りました（毎日9時台に動き、土日・会社の休みの日は送りません）' +
      (outside.length ? '\n送り先のルームに入っていない人：' + outside.join('・') : ''));
  }

  function stop() { return log('止めました（予約を ' + removeTriggers() + ' 件消しました）'); }

  return { run: run, preview: preview, storeToken: storeToken, start: start, stop: stop };
})();

function TRM_preview() { return TRM_APP.preview(); }
function TRM_storeToken() { return TRM_APP.storeToken(); }
function TRM_start() { return TRM_APP.start(); }
function TRM_stop() { return TRM_APP.stop(); }
function TRM_run() { return TRM_APP.run(); }
