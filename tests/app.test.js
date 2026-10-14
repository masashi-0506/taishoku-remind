const { test } = require('node:test');
const assert = require('node:assert/strict');
const { loadGs, plain } = require('./helpers');
const { fakeGas } = require('./fake_gas');
// 見本：今月退職で空の人が2人（野口・不明）。送り先 372792909、エラー 450349792
test('平日は1通だけ送り、済んだ日を残す', () => {
  const g = fakeGas({ today: '2026-10-14' });
  const ctx = loadGs(g.globals);
  assert.equal(ctx.TRM_run(), '送った：2人');
  assert.equal(g.sent.length, 1);
  assert.match(g.sent[0].url, /\/rooms\/372792909\/messages$/);
  assert.match(g.sent[0].body, /【退職者の入力のお願い】/);
  assert.equal(g.scriptProps.TRM_LAST_DONE, '2026-10-14');
  assert.equal(ctx.TRM_run(), '今日は済み');
  assert.equal(g.sent.length, 1);
});
test('土日と HOLIDAYS の日は送らない', () => {
  for (const [today, holidays, want] of [['2026-10-17', '', '送らない日：土日'], ['2026-10-14', '2026-10-14', '送らない日：会社の休み']]) {
    const g = fakeGas({ today, holidays });
    assert.equal(loadGs(g.globals).TRM_run(), want);
    assert.equal(g.sent.length, 0);
  }
});
test('対象がいなければ送らず、済んだ日だけ残す', () => {
  const g = fakeGas({ today: '2026-10-14', allFilled: true });
  assert.equal(loadGs(g.globals).TRM_run(), '対象なし');
  assert.equal(g.sent.length, 0);
  assert.equal(g.scriptProps.TRM_LAST_DONE, '2026-10-14');
});
test('preview は送らず、済んだ日も変えない（土日でも文面を作る）', () => {
  const g = fakeGas({ today: '2026-10-17' });
  const out = loadGs(g.globals).TRM_preview();
  assert.match(out, /本番では送らない日：土日/);
  assert.match(out, /【退職者の入力のお願い】/);
  assert.equal(g.sent.length, 0);
  assert.equal(g.scriptProps.TRM_LAST_DONE, undefined);
});
test('Chatwork が 500 を返したら、済んだ日を残さずエラーのルームへ', () => {
  const g = fakeGas({ today: '2026-10-14', http: (url) => /372792909/.test(url) ? { code: 500, body: 'x' } : { code: 200, body: '{}' } });
  loadGs(g.globals).TRM_run();
  assert.equal(g.scriptProps.TRM_LAST_DONE, undefined);
  const err = g.sent.find(s => /\/rooms\/450349792\/messages$/.test(s.url));
  assert.match(err.body, /^【退職者の入力リマインド】うまく動きませんでした：/);
  assert.doesNotMatch(err.body, /見本/);
});
test('見出しが無ければ送らずエラーのルームへ', () => {
  const g = fakeGas({ today: '2026-10-14', renameHeader: ['紹介', '紹介可否'] });
  loadGs(g.globals).TRM_run();
  assert.equal(g.sent.length, 1);
  assert.match(g.sent[0].body, /見出しが見つかりません：紹介/);
});
test('鍵が無ければ動かない（エラーを送れないので投げて Google のメールに任せる）', () => {
  const g = fakeGas({ today: '2026-10-14', noToken: true });
  assert.throws(() => loadGs(g.globals).TRM_run(), /鍵/);
});
test('storeToken は形を確かめてユーザー プロパティへ移し、設定の画面から消す', () => {
  const g = fakeGas({ noToken: true, scriptProps: { TRM_AI_TOKEN: ' abcdefghij0123456789ABCDEF \n' } });
  loadGs(g.globals).TRM_storeToken();
  assert.equal(g.userProps.TRM_AI_TOKEN, 'abcdefghij0123456789ABCDEF');
  assert.equal(g.scriptProps.TRM_AI_TOKEN, undefined);
  const bad = fakeGas({ noToken: true, scriptProps: { TRM_AI_TOKEN: '"abcdefghij0123456789ABCD"' } }); // scan-secrets: sample（試験用の偽の鍵）
  assert.match(loadGs(bad.globals).TRM_storeToken(), /鍵の形ではありません。設定の画面からは消しました/);
  assert.equal(bad.userProps.TRM_AI_TOKEN, undefined);
  assert.equal(bad.scriptProps.TRM_AI_TOKEN, undefined);  // 形が違っても、社員が見える場所に残さない
});
test('start は2つのルームを確かめてから予約を1つだけ作る。stop で消える', () => {
  const g = fakeGas({ today: '2026-10-14' });
  const ctx = loadGs(g.globals);
  ctx.TRM_start(); ctx.TRM_start();
  assert.deepEqual(plain(g.triggers.map(t => [t.handler, t.hour, t.tz])), [['TRM_run', 9, 'Asia/Tokyo']]);
  ctx.TRM_stop();
  assert.equal(g.triggers.length, 0);
});
test('AI業務通知がルームにいなければ start は予約を作らない', () => {
  const g = fakeGas({ today: '2026-10-14', notMemberOf: '450349792' });
  assert.throws(() => loadGs(g.globals).TRM_start(), /450349792/);
  assert.equal(g.triggers.length, 0);
});
test('スクリプト プロパティ TRM_ROOM_ID があれば、そちらへ送る', () => {
  const g = fakeGas({ today: '2026-10-14', scriptProps: { TRM_ROOM_ID: '999' } });
  loadGs(g.globals).TRM_run();
  assert.match(g.sent[0].url, /\/rooms\/999\/messages$/);
});

test('start は鍵が AI業務通知のものでなければ止める', () => {
  const g = fakeGas({ today: '2026-10-14', meId: 999 });
  assert.throws(() => loadGs(g.globals).TRM_start(), /AI業務通知のものではありません/);
  assert.equal(g.triggers.length, 0);
});
test('順番待ちが取れなければ、送らずにエラーのルームへ知らせる', () => {
  const g = fakeGas({ today: '2026-10-14', lockBusy: true });
  loadGs(g.globals).TRM_run();
  assert.equal(g.sent.length, 1);
  assert.match(g.sent[0].url, /\/rooms\/450349792\/messages$/);
  assert.match(g.sent[0].body, /ほかの動きが終わらず/);
  assert.equal(g.scriptProps.TRM_LAST_DONE, undefined);
});
