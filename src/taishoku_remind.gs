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

  return {
    findColumns: findColumns, normalizeName: normalizeName, toRecords: toRecords,
    selectTargets: selectTargets, sendDay: sendDay
  };
})();
