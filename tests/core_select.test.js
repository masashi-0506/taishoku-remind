const { test } = require('node:test');
const assert = require('node:assert/strict');
const { loadGs, plain } = require('./helpers');
const C = loadGs().TRM_CORE;
const HEAD = ['自動\nステータス','所属','スタッフコード','スタッフ氏名','担当営業','担当SM','派遣先名','決定日','契約開始日','契約満了日','接触日','危険度','退職予定日','実退職日','退職理由','紹介料','紹介','備考'];
const ymd = d => d.toISOString().slice(0, 10);
const D = s => new Date(s + 'T00:00:00Z');

test('findColumns は見出しの文字で列を探す', () => {
  assert.deepEqual(plain(C.findColumns(HEAD)), { code: 2, name: 3, sm: 5, company: 6, retire: 13, intro: 16, note: 17 });
});
test('findColumns は列が足されてずれても読める', () => {
  const c = C.findColumns(['追加'].concat(HEAD));
  assert.equal(c.intro, 17); assert.equal(c.note, 18);
});
test('findColumns は見出しが無ければ止める', () => {
  assert.throws(() => C.findColumns(HEAD.map(h => h === '紹介' ? '紹介可否' : h)), /見出しが見つかりません：紹介/);
});
test('normalizeName は 髙 と空白をそろえる', () => {
  assert.equal(C.normalizeName(' 髙木　'), '高木');
  assert.equal(C.normalizeName('野元 香名'), '野元香名');
});
// 行の並び：values（生の値）と displays（見えている文字）を同じ形で作る
function sheet(rows) {
  const values = rows.map(r => { const a = new Array(18).fill(''); Object.entries(r).forEach(([k, v]) => a[k] = v); return a; });
  const displays = values.map(a => a.map(v => v instanceof Date ? ymd(v).replace(/-/g, '/') : String(v)));
  return { values, displays };
}
test('toRecords は日付の実退職日だけを拾い、氏名が空の行を飛ばす', () => {
  const { values, displays } = sheet([
    { 2: 'a00001', 3: '見本 太郎', 5: '野元', 6: '○○工業', 13: D('2026-10-31') },
    { 3: '' },
    { 2: 'a00002', 3: '見本 花子', 5: '高橋', 13: '2026/10/31' },
  ]);
  const r = C.toRecords(values, displays, C.findColumns(HEAD), ymd, 4);
  assert.equal(r.length, 2);
  assert.equal(r[0].row, 4); assert.equal(r[0].retireYmd, '2026-10-31');
  assert.equal(r[1].row, 6); assert.equal(r[1].retireYmd, '');
});
test('selectTargets は今月の退職で、紹介か備考が空の人だけ', () => {
  const rec = (o) => Object.assign({ row: 4, code: 'a0', name: '見本', sm: '野元', company: '', intro: '', note: '', retireYmd: '' }, o);
  const t = C.selectTargets([
    rec({ name: '月初', retireYmd: '2026-10-01' }),
    rec({ name: '月末', retireYmd: '2026-10-31', intro: '可' }),
    rec({ name: '先月', retireYmd: '2026-09-30' }),
    rec({ name: '来月', retireYmd: '2026-11-01' }),
    rec({ name: '文字', retireYmd: '' }),
    rec({ name: '済み', retireYmd: '2026-10-15', intro: '不可', note: '理由' }),
    rec({ name: '備考だけ', retireYmd: '2026-10-15', note: '理由' }),
  ], '2026-10-14');
  assert.deepEqual(plain(t.map(x => [x.name, x.missing])), [['月初', '紹介・備考'], ['月末', '備考'], ['備考だけ', '紹介']]);
});
test('空白だけの紹介・備考は空とみなす', () => {
  const { values, displays } = sheet([{ 3: '見本', 13: D('2026-10-20'), 16: ' ', 17: '　' }]);
  const t = C.selectTargets(C.toRecords(values, displays, C.findColumns(HEAD), ymd, 4), '2026-10-14');
  assert.equal(t[0].missing, '紹介・備考');
});
test('sendDay は土日と会社の休みに送らない', () => {
  assert.deepEqual(plain(C.sendDay('2026-10-17', '')), { send: false, reason: '土日' });   // 土
  assert.deepEqual(plain(C.sendDay('2026-10-18', '')), { send: false, reason: '土日' });   // 日
  assert.deepEqual(plain(C.sendDay('2026-10-14', '2026-10-13, 2026-10-14')), { send: false, reason: '会社の休み' });
  assert.deepEqual(plain(C.sendDay('2026-10-14', '')), { send: true, reason: '' });       // 水
});
