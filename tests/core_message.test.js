const { test } = require('node:test');
const assert = require('node:assert/strict');
const { loadGs, plain } = require('./helpers');
const C = loadGs().TRM_CORE;
const PEOPLE = C.parsePeople([
  ['担当者', '役割', 'Chatwork_ID', 'ルームID', '有効'],
  ['石田', '部長', '100', '372792909', true],
  ['村上', '担当者', '200', '372792909', 'TRUE'],
  ['野口', '担当者', '300', '372792909', true],
  ['高田', '担当者', '400\n', '372792909', true],
  ['新井', '担当者', '500', '372792909', false],
  ['', '', '', '', false],
]);
const T = (o) => Object.assign({ row: 4, code: 'a00000', name: '見本 太郎', sm: '野口', company: '○○工業', intro: '', note: '', retireYmd: '2026-10-31', missing: '紹介・備考' }, o);
const URL = 'https://docs.google.com/spreadsheets/d/1FckzOkJZy1pwP5n7Ra60M86NFGMCOwaoJzcbPSCDZQI/edit?gid=1595668154';

test('parsePeople は番号の改行を除き、空の行を飛ばす', () => {
  assert.equal(PEOPLE.length, 5);
  assert.equal(PEOPLE[3].id, '400');
  assert.equal(PEOPLE[4].enabled, false);
});
test('groupBySm は 髙田 を 高田 にまとめ、表の順・退職日の順に並べる', () => {
  const g = C.groupBySm([T({ sm: '髙田', row: 9 }), T({ sm: '野口', retireYmd: '2026-10-31', row: 5 }), T({ sm: '野口', retireYmd: '2026-10-15', row: 7 })], PEOPLE);
  assert.deepEqual(plain(g.map(x => [x.person.name, x.unknown, x.items.map(i => i.row)])), [['野口', false, [7, 5]], ['高田', false, [9]]]);
});
test('空・知らない名前・有効でない人は部長の「不明」の組へ', () => {
  const g = C.groupBySm([T({ sm: '' }), T({ sm: '山田' }), T({ sm: '新井' }), T({ sm: '石田' })], PEOPLE);
  assert.deepEqual(plain(g.map(x => [x.person.name, x.unknown, x.items.length])), [['石田', false, 1], ['石田', true, 3]]);
});
test('不明の人がいて部長がいなければ止める', () => {
  assert.throws(() => C.groupBySm([T({ sm: '山田' })], PEOPLE.filter(p => p.role !== '部長')), /有効な部長がいません/);
});
test('buildMessage は設計書の形で書く', () => {
  const g = C.groupBySm([
    T({ code: 'a00000', name: '見本 太郎', company: '○○工業', retireYmd: '2026-10-31', missing: '紹介・備考' }),
    T({ code: 'a00001', name: '見本 花子', company: '△△商事', retireYmd: '2026-10-15', missing: '備考' }),
    T({ sm: '村上', code: 'a00002', name: '見本 次郎', company: '□□樹脂', retireYmd: '2026-10-30', missing: '紹介' }),
  ], PEOPLE);
  assert.equal(C.buildMessage(g, URL), [
    '[To:200]村上さん',
    '[To:300]野口さん',
    '【退職者の入力のお願い】',
    '今月退職の方で「紹介」か「備考」が空です。入力をお願いします。',
    '',
    '■ 村上さん（1人）',
    '・a00002 見本 次郎（□□樹脂／10/30退職）…紹介が空',
    '■ 野口さん（2人）',
    '・a00001 見本 花子（△△商事／10/15退職）…備考が空',
    '・a00000 見本 太郎（○○工業／10/31退職）…紹介・備考が空',
    '',
    'シート：' + URL,
    '（入力が済むと、次の日から出なくなります）',
  ].join('\n'));
});
test('不明の組は部長あて・見出しを変え、担当SM欄を書きそえる。同じ人の [To] は1回', () => {
  const m = C.buildMessage(C.groupBySm([T({ sm: '石田' }), T({ sm: '', code: '', company: '' }), T({ sm: '山田' })], PEOPLE), URL);
  assert.equal(m.split('\n').filter(l => l.startsWith('[To:')).length, 1);
  assert.match(m, /■ 担当SM が空・不明（石田さん、確認をお願いします）（2人）/);
  assert.match(m, /・見本 太郎（10\/31退職）…紹介・備考が空（担当SM：空）/);
  assert.match(m, /…紹介・備考が空（担当SM：山田）/);
});

test('Chatwork_ID が空の人は外し、その人の担当分は部長の「不明」の組へ', () => {
  const people = C.parsePeople([['担当者', '役割', 'Chatwork_ID', 'ルームID', '有効'], ['石田', '部長', '100', '', true], ['村上', '担当者', '', '', true]]);
  const g = C.groupBySm([T({ sm: '村上' })], people);
  assert.deepEqual(plain(g.map(x => [x.person.name, x.unknown])), [['石田', true]]);
  assert.match(C.buildMessage(g, URL), /^\[To:100\]石田さん\n/);
});
test('部長の番号が空なら止める', () => {
  const people = C.parsePeople([['担当者', '役割', 'Chatwork_ID', 'ルームID', '有効'], ['石田', '部長', '', '', true]]);
  assert.throws(() => C.groupBySm([T({ sm: '山田' })], people), /有効な部長がいません/);
});
