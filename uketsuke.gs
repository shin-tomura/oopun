/**
 * 箱庭小駅伝SS オープン大会の受付(Google Apps Script)
 *
 * Google フォームでエントリーの文字列(EKO1- で始まる)を受け付け、締め切ると「まとめた文」を作ります。
 * 大会のページ(index.html)は、このスクリプトをウェブアプリとして公開したアドレスから、受付の状態とまとめた文を読みます。
 * アプリのコードは入っていません。レースの計算は、まとめた文を読んだそれぞれのアプリがします。
 *
 * 決まり
 *   - 受付は毎月第2日曜の12時から20時まで(日本時間。5分ごとの見回りで開くので、始まりは数分遅れます)。何番目の日曜かはスクリプト プロパティの SHUU で変えられます。
 *     休む月は YASUMI に書きます。
 *   - 先着30チーム。30チームに達したら、受付だけを止めます(満員。まとめた文は、締め切りの時刻に作って出します。
 *     満員のあいだに回答を消して30チームを下回ったら、受付を開け直します)。
 *   - 同じ文字列は1つにまとめます。先着の順番は、最初に出したときのままです(出し直しても変わりません)。
 *   - 締め切りの時刻を過ぎて出した・出し直した回答は使いません(このスクリプトは5分ごとに動くので、フォームが閉じるのは
 *     少し遅れることがあります)。
 *   - 2チームに満たなければ不成立です。
 *   - まとめた文は「【オープン大会：2026年12月13日 公式】」の1行と、前の回までの記録の文字列(あれば)と、エントリーの文字列を
 *     1行ずつ並べたものです。
 *   - 歴代記録:締め切るときに KEKKA_URL の結果のページ(kekka.html)を読み、その名札が前の回と同じなら、ページの
 *     「この大会までの記録」の文字列を取って覚え、まとめた文に入れます(前の回の結果のページを上げ忘れたら、それより前の
 *     記録のまま続けます)。試しの回は、覚えた記録を変えません。三大駅伝の結果のページなら、駅伝ごとの記録の文字列(3つ)を
 *     全部覚えて、まとめた文に1行ずつ入れます(アプリが区間の数で駅伝ごとに振り分けます)。
 *   - これまでの大会:1時間に1回 KEKKA_URL の結果のページを読み、このスクリプトが締め切った公式の回(試しの回と不成立の回は
 *     除く)のページなら、成績とまとめた文をスプレッドシート(junbi() が作る「これまでの大会」)に1回1行で貯めます。大会の
 *     ページの「これまでの大会」の欄は、ここから読みます。同じ回のページを置き直すと、その行を書き直します。
 *     ページに出したくない回は、行を消さずに「出さない」の列に印を付けます(1時間以内にページから消えます。消した行は、
 *     その回の結果のページが置いてあるあいだは取り込み直されます)。すぐ取り込みたいときは torikomi() を動かします。
 *     成績は、1つのコースの駅伝(形の番号1)と三大駅伝(形の番号2。優勝は三大駅伝ポイントの1位で、「優勝タイム」の列は点)を
 *     取り込みます。「回」は、このスクリプトが公式の回を締め切った順(KAKO)で数えます(kirokuKesu で記録をやり直しても、
 *     数え直しません)。
 *   - フォームの説明は、junbi() がフォームを初めて作るときだけ書きます(フォームの画面で直した説明が、junbi() を動かし直しても
 *     消えないように)。
 *
 * スクリプト プロパティ(プロジェクトの設定 → スクリプト プロパティ)
 *   NAFUDA      名札の日付の後ろに付ける言葉(例: 公式)。空なら日付だけ。
 *   SHUU        毎月何番目の日曜に開くか(1〜4。空なら2)。
 *   YASUMI      休む月(例: 2027-01,2027-05)。カンマで区切ります。
 *   SHITAMESHI  試しの回(例: 2026-12-04 15:00/2026-12-04 15:30。日本時間)。あるあいだは、毎月の日程の代わりにこの時刻で開きます。
 *   KEKKA_URL   結果のページのアドレス(例: https://ユーザー名.github.io/リポジトリ名/kekka.html)。空なら記録を引き継ぎません。
 *   FORM_ID・FORM_URL・KAI_*・JOTAI・KAKO・REKIDAI_ID など   このスクリプトが書きます(手で変えないでください)。
 *
 * はじめに一度だけ: junbi() を動かします(フォームと「これまでの大会」のスプレッドシートを作り、5分ごとに動くトリガーを付けます)。
 * やめるとき: teishi() を動かします(トリガーを外し、フォームを閉じます)。
 * 記録を第1回からやり直すとき: kirokuKesu() を動かします。
 * スクリプトを直して貼り直したときは、junbi() をもう一度動かします(許可を聞かれたら許可します)。
 */

const SAIDAI = 30; // 走るチームの数の上限
const HAJIME_JI = 12; // 受付の始まり(時。日本時間)
const OWARI_JI = 20; // 受付の終わり(時。日本時間)
const JISA = 9 * 60 * 60 * 1000; // 日本時間と協定世界時の差(ミリ秒)
const ATAMA = /^\s*(EKO1-[A-Za-z0-9_-]+)\s*$/; // エントリーの文字列
const KIRE = 7000; // まとめた文を、プロパティに分けて書くときの1つの長さ
const SEL = 45000; // まとめた文を、スプレッドシートのセルに分けて書くときの1つの長さ(1つのセルは5万字まで)
const ICHI_JIKAN = 60 * 60 * 1000; // これまでの大会を取り込む間(ミリ秒)
// これまでの大会のスプレッドシートの列(まとめた文は「まとめた文」の列から右へ分けて書く)
const REKIDAI_MIDASHI = ['回', '名札', '開催日', 'チーム数', '優勝チーム', '優勝タイム', '出さない', '取り込んだ日時', '成績', 'まとめた文'];
const R_KAI = 1;
const R_NAFUDA = 2;
const R_HI = 3;
const R_N = 4;
const R_YUUSHOU = 5;
const R_TIME = 6;
const R_DASANAI = 7;
const R_TORIKONDA = 8;
const R_SEISEKI = 9;
const R_MATOME = 10;

function props_() {
  return PropertiesService.getScriptProperties();
}

/**
 * フォームの受付を[b]にする(今と同じときは書かない)。
 * Google フォームは、今と同じ値を書き直すと「フォームを更新するデータが無効です」(Invalid data updating form)で
 * 止まることがあるため(junbi を2回目に動かしたとき、閉じているフォームの「受付を止めているときの文」でなった)。
 */
function uketsukeKaeru_(form, b) {
  if (form.isAcceptingResponses() !== b) form.setAcceptingResponses(b);
}

/** はじめに一度だけ動かす: フォームを作り、トリガーを付ける */
function junbi() {
  const p = props_();
  let formId = p.getProperty('FORM_ID');
  let form;
  if (formId) {
    form = FormApp.openById(formId);
  } else {
    form = FormApp.create('箱庭小駅伝SS オープン大会 エントリー');
    const validation = FormApp.createParagraphTextValidation()
      .requireTextMatchesPattern('\\s*EKO1-[A-Za-z0-9_-]+\\s*')
      .setHelpText('「EKO1-」で始まるエントリーの文字列を、そのまま貼ってください。')
      .build();
    form.addParagraphTextItem().setTitle('エントリーの文字列').setRequired(true).setValidation(validation);
    // 説明は、フォームを初めて作るときだけ書く(主催者がフォームの画面で直した説明(太字など)が、junbi を動かし直しても
    // 消えないように。前は動かすたびに書き直していた)
    form.setDescription(
      'オープン大会の画面の「エントリーの文字列をコピー」でコピーした文字列を、そのまま貼ってください。\n' +
        '送るには Google アカウントへのログインが要ります(メールアドレスは集めません)。締め切りまでは、出し直せます。\n' +
        'エントリーはお一人1チームまでです。アカウントを変えての複数のエントリーはご遠慮ください。見つけたときは、主催者が除くことがあります。'
    );
    formId = form.getId();
    p.setProperty('FORM_ID', formId);
  }
  form.setLimitOneResponsePerUser(true);
  form.setAllowResponseEdits(true);
  form.setCollectEmail(false);
  form.setShowLinkToRespondAgain(false);
  form.setConfirmationMessage('受け付けました。締め切りのあと、大会のページの「まとめた文」をアプリで読んでください。');
  // 受付を止めているときの文(同じなら書かない。閉じているフォームに同じ文を書くと止まるため。上の uketsukeKaeru_)
  const shimeBun = '今は受け付けていません。開く日時は、X などでご確認ください。';
  if (form.getCustomClosedFormMessage() !== shimeBun) {
    try {
      form.setCustomClosedFormMessage(shimeBun);
    } catch (e) {
      Logger.log('受付を止めているときの文を書き換えられませんでした(フォームの「回答」のタブで直せます): ' + e);
    }
  }
  // 受付中のほかは(満員も)、受付を止めておく
  if (p.getProperty('JOTAI') !== 'uketsuke') uketsukeKaeru_(form, false);
  p.setProperty('FORM_URL', form.getPublishedUrl());
  // これまでの大会のスプレッドシート(なければ作る)
  let ss;
  const rid = p.getProperty('REKIDAI_ID');
  if (rid) {
    ss = SpreadsheetApp.openById(rid);
  } else {
    ss = SpreadsheetApp.create('箱庭小駅伝SS オープン大会 これまでの大会');
    const sh = ss.getSheets()[0];
    sh.setName('これまでの大会');
    sh.getRange(1, 1, 1, REKIDAI_MIDASHI.length).setValues([REKIDAI_MIDASHI]);
    sh.setFrozenRows(1);
    p.setProperty('REKIDAI_ID', ss.getId());
  }
  // 5分ごとに動くトリガー(なければ付ける)
  const aru = ScriptApp.getProjectTriggers().some((t) => t.getHandlerFunction() === 'junkai');
  if (!aru) ScriptApp.newTrigger('junkai').timeBased().everyMinutes(5).create();
  Logger.log('フォームの編集: ' + form.getEditUrl());
  Logger.log('フォームの回答: ' + form.getPublishedUrl());
  Logger.log('これまでの大会: ' + ss.getUrl());
}

/** 今すぐ、結果のページ(KEKKA_URL)を「これまでの大会」に取り込む(ふだんは1時間に1回、勝手に取り込みます) */
function torikomi() {
  const lock = LockService.getScriptLock();
  if (!lock.tryLock(30000)) return;
  try {
    rekidaiTorikomi_(props_());
  } finally {
    lock.releaseLock();
  }
}

/** やめるとき: トリガーを外し、フォームを閉じる */
function teishi() {
  for (const t of ScriptApp.getProjectTriggers()) {
    if (t.getHandlerFunction() === 'junkai') ScriptApp.deleteTrigger(t);
  }
  const formId = props_().getProperty('FORM_ID');
  if (formId) uketsukeKaeru_(FormApp.openById(formId), false);
}

/** 試しの回のあとなどに: 受付の状態とまとめた文を消す(フォームの回答も消す) */
function kesu() {
  const p = props_();
  const formId = p.getProperty('FORM_ID');
  if (formId) {
    const form = FormApp.openById(formId);
    uketsukeKaeru_(form, false);
    form.deleteAllResponses();
  }
  for (const k of Object.keys(p.getProperties())) {
    if (/^(KAI_|JOTAI|KAZU|HAJIMETE|MATOME)/.test(k)) p.deleteProperty(k);
  }
}

/** 記録を第1回からやり直す(覚えた記録と、前の回の名札を消す) */
function kirokuKesu() {
  const p = props_();
  for (const k of Object.keys(p.getProperties())) {
    if (/^(KIROKU|MAE_NAFUDA)/.test(k)) p.deleteProperty(k);
  }
}

/** 締め切ったあとに回答を消したときなどに: 今の回のまとめた文を作り直す(まとめた文が変わると、レースも変わります) */
function tsukurinaoshi() {
  const p = props_();
  if (!p.getProperty('KAI_ID')) return;
  shimeru_(FormApp.openById(p.getProperty('FORM_ID')), p);
}

// ---------------- 日程 ----------------

/** 日本時間の年・月(0から)・日・時から、ミリ秒(協定世界時) */
function jst_(y, m, d, h, mi) {
  return Date.UTC(y, m, d, h, mi || 0) - JISA;
}

/** ミリ秒から、日本時間の年・月(0から)・日 */
function jstHi_(ms) {
  const d = new Date(ms + JISA);
  return { y: d.getUTCFullYear(), m: d.getUTCMonth(), d: d.getUTCDate() };
}

/** 毎月何番目の日曜に開くか(スクリプト プロパティの SHUU。1〜4。空や外れた値なら2) */
function shuu_() {
  const n = Number(props_().getProperty('SHUU') || '2');
  return n >= 1 && n <= 4 ? Math.floor(n) : 2;
}

/** 年[y]・月[m](0から)の第[n]日曜の日 */
function nichiyou_(y, m, n) {
  for (let d = 1; d <= 7; d++) {
    if (new Date(Date.UTC(y, m, d)).getUTCDay() === 0) return d + (n - 1) * 7;
  }
  return 1;
}

/** 名札(「2026年12月13日 公式」) */
function nafuda_(y, m, d, soe) {
  const n = props_().getProperty('NAFUDA') || '';
  return (soe || '') + y + '年' + (m + 1) + '月' + d + '日' + (n ? ' ' + n : '');
}

/** 試しの回(SHITAMESHI。なければnull) */
function shitameshi_() {
  const s = props_().getProperty('SHITAMESHI');
  if (!s) return null;
  const r = /^\s*(\d{4})-(\d{1,2})-(\d{1,2})\s+(\d{1,2}):(\d{2})\s*\/\s*(\d{4})-(\d{1,2})-(\d{1,2})\s+(\d{1,2}):(\d{2})\s*$/.exec(s);
  if (!r) return null;
  const n = r.slice(1).map(Number);
  const hajime = jst_(n[0], n[1] - 1, n[2], n[3], n[4]);
  const owari = jst_(n[5], n[6] - 1, n[7], n[8], n[9]);
  return { id: 'shitameshi-' + s.trim(), hajime: hajime, owari: owari, nafuda: nafuda_(n[0], n[1] - 1, n[2], '試し ') };
}

/** 終わりが[ima]より後の、いちばん近い回(試しの回があればそれ。なければnull) */
function tsugiNoKai_(ima) {
  const sh = shitameshi_();
  if (sh) return sh.owari > ima ? sh : null;
  const yasumi = (props_().getProperty('YASUMI') || '').split(',').map((x) => x.trim()).filter((x) => x);
  const shuu = shuu_();
  const h = jstHi_(ima);
  for (let i = 0; i < 24; i++) {
    const y = h.y + Math.floor((h.m + i) / 12);
    const m = (h.m + i) % 12;
    if (yasumi.indexOf(y + '-' + String(m + 1).padStart(2, '0')) >= 0) continue;
    const d = nichiyou_(y, m, shuu);
    const owari = jst_(y, m, d, OWARI_JI);
    if (owari <= ima) continue;
    return { id: y + '-' + String(m + 1).padStart(2, '0') + '-' + String(d).padStart(2, '0'), hajime: jst_(y, m, d, HAJIME_JI), owari: owari, nafuda: nafuda_(y, m, d) };
  }
  return null;
}

// ---------------- 5分ごとに動く ----------------

function junkai() {
  const lock = LockService.getScriptLock();
  if (!lock.tryLock(30000)) return;
  try {
    const p = props_();
    const formId = p.getProperty('FORM_ID');
    if (!formId) return;
    const ima = Date.now();
    const jotai = p.getProperty('JOTAI');
    if (jotai === 'uketsuke' || jotai === 'manin') {
      const form = FormApp.openById(formId);
      if (ima >= Number(p.getProperty('KAI_OWARI'))) {
        shimeru_(form, p);
      } else {
        const n = kazoeru_(form, p);
        if (jotai === 'uketsuke' && n >= SAIDAI) {
          // 満員：受付だけ止める(まとめた文は、締め切りの時刻に作る。早く結果を観られないように)
          uketsukeKaeru_(form, false);
          p.setProperty('JOTAI', 'manin');
        } else if (jotai === 'manin' && n < SAIDAI) {
          // 満員のあいだに回答を消して30チームを下回ったら、受付を開け直す
          uketsukeKaeru_(form, true);
          p.setProperty('JOTAI', 'uketsuke');
        }
      }
      return;
    }
    const k = tsugiNoKai_(ima);
    if (k && ima >= k.hajime && ima < k.owari && p.getProperty('KAI_ID') !== k.id) {
      hiraku_(FormApp.openById(formId), p, k);
      return;
    }
    // これまでの大会(1時間に1回。受付のあいだは見ない)
    if (ima - Number(p.getProperty('REKIDAI_MITA') || '0') >= ICHI_JIKAN) rekidaiTorikomi_(p);
  } finally {
    lock.releaseLock();
  }
}

/** 回[k]の受付を始める(前の回の回答とまとめた文は消す) */
function hiraku_(form, p, k) {
  form.deleteAllResponses();
  for (const key of Object.keys(p.getProperties())) {
    if (/^(HAJIMETE|MATOME)/.test(key)) p.deleteProperty(key);
  }
  p.setProperties({
    KAI_ID: k.id,
    KAI_HAJIME: String(k.hajime),
    KAI_OWARI: String(k.owari),
    KAI_NAFUDA: k.nafuda,
    JOTAI: 'uketsuke',
    KAZU: '0',
  });
  uketsukeKaeru_(form, true);
}

/** 受け付けた回答を、先着の順に(同じ文字列は1つ。締め切りの時刻より後に出したものは除く) */
function narabu_(form, p) {
  const hajimete = JSON.parse(p.getProperty('HAJIMETE') || '{}');
  const owari = Number(p.getProperty('KAI_OWARI') || '0');
  const ima = Date.now();
  let kawatta = false;
  const l = [];
  for (const r of form.getResponses()) {
    const id = r.getId();
    const ts = r.getTimestamp().getTime();
    if (!(id in hajimete)) {
      hajimete[id] = Math.min(ts, ima);
      kawatta = true;
    }
    if (ts > owari + 59 * 1000) continue;
    const ir = r.getItemResponses();
    if (ir.length === 0) continue;
    const m = ATAMA.exec(String(ir[0].getResponse()));
    if (!m) continue;
    l.push({ moji: m[1], jun: hajimete[id], ts: ts });
  }
  if (kawatta) p.setProperty('HAJIMETE', JSON.stringify(hajimete));
  l.sort((a, b) => a.jun - b.jun || a.ts - b.ts);
  const deta = [];
  for (const x of l) {
    if (deta.indexOf(x.moji) < 0) deta.push(x.moji);
  }
  return deta;
}

/** 今のチームの数を数えて覚える */
function kazoeru_(form, p) {
  const n = narabu_(form, p).length;
  p.setProperty('KAZU', String(Math.min(n, SAIDAI)));
  return n;
}

/** 長い文[s]を、名前[mei]_0・_1…と [mei]_N に分けて書く(前のものは消す) */
function nagaiKaku_(p, mei, s) {
  for (const key of Object.keys(p.getProperties())) {
    if (key.indexOf(mei + '_') === 0) p.deleteProperty(key);
  }
  if (!s) return;
  const kire = {};
  let n = 0;
  for (let i = 0; i < s.length; i += KIRE) {
    kire[mei + '_' + n] = s.substring(i, i + KIRE);
    n++;
  }
  kire[mei + '_N'] = String(n);
  p.setProperties(kire);
}

/** 分けて書いた長い文を読む(なければ'') */
function nagaiYomu_(p, mei) {
  const all = p.getProperties();
  const n = Number(all[mei + '_N'] || '0');
  let s = '';
  for (let i = 0; i < n; i++) s += all[mei + '_' + i] || '';
  return s;
}

/** 結果のページ(KEKKA_URL)の中身(data)を読む(なければ・読めなければnull) */
function kekkaYomu_(p) {
  const url = p.getProperty('KEKKA_URL');
  if (!url) return null;
  try {
    const r = UrlFetchApp.fetch(url + (url.indexOf('?') < 0 ? '?' : '&') + 't=' + Date.now(), { muteHttpExceptions: true, followRedirects: true });
    if (r.getResponseCode() !== 200) return null;
    const m = /<script type="application\/json" id="data">([\s\S]*?)<\/script>/.exec(r.getContentText('UTF-8'));
    if (!m) return null;
    const d = JSON.parse(m[1]);
    return d && typeof d === 'object' ? d : null;
  } catch (e) {
    Logger.log('結果のページを読めませんでした: ' + e);
    return null;
  }
}

/**
 * 結果のページを読み、名札が前の回と同じなら、この回までの記録の文字列を覚える(試しの回では呼ばない)。
 * 三大駅伝の結果のページ(oopun.sandai)は、駅伝ごとの記録の文字列(oopun.kiroku。走る順に3つ)を改行でつないで覚える
 * (まとめた文に1行ずつ入り、読んだアプリが区間の数で駅伝ごとに振り分ける)。1つのコースのページは kiroku.moji の1つ
 */
function kirokuToru_(p) {
  const mae = p.getProperty('MAE_NAFUDA');
  if (!mae) return;
  const d = kekkaYomu_(p);
  if (!d || !d.oopun || d.oopun.nafuda !== mae) return;
  const l = d.oopun.sandai && Array.isArray(d.oopun.kiroku) ? d.oopun.kiroku : [d.kiroku && d.kiroku.moji];
  const moji = l.filter((x) => typeof x === 'string' && /^EKK1-[A-Za-z0-9_-]+$/.test(x));
  if (moji.length > 0) nagaiKaku_(p, 'KIROKU', moji.join('\n'));
}

/** 締め切って、まとめた文を作る */
function shimeru_(form, p) {
  // 満員のあとや作り直しでは、もう閉じている
  uketsukeKaeru_(form, false);
  const deta = narabu_(form, p).slice(0, SAIDAI);
  p.setProperty('KAZU', String(deta.length));
  if (deta.length < 2) {
    nagaiKaku_(p, 'MATOME', '');
    p.setProperty('JOTAI', 'fuseiritsu');
    return;
  }
  const shitameshi = (p.getProperty('KAI_ID') || '').indexOf('shitameshi-') === 0;
  // 前の回の結果のページから記録を取る(試しの回では、覚えた記録を変えない)
  if (!shitameshi) kirokuToru_(p);
  const kiroku = nagaiYomu_(p, 'KIROKU');
  const matome = ['【オープン大会：' + p.getProperty('KAI_NAFUDA') + '】']
    .concat(kiroku ? [kiroku] : [])
    .concat(deta)
    .join('\n');
  nagaiKaku_(p, 'MATOME', matome);
  p.setProperty('JOTAI', 'shimekiri');
  // 次の回が、この回の結果のページから記録を取れるように(試しの回は覚えない)
  if (!shitameshi) p.setProperty('MAE_NAFUDA', p.getProperty('KAI_NAFUDA'));
  // これまでの大会に取り込める回として覚える(試しの回と不成立の回は覚えない。作り直しで2度は足さない)
  if (!shitameshi) {
    const kako = JSON.parse(p.getProperty('KAKO') || '[]');
    const nafuda = p.getProperty('KAI_NAFUDA');
    if (!kako.some((x) => x.n === nafuda)) {
      kako.push({ n: nafuda, h: Number(p.getProperty('KAI_HAJIME') || '0') });
      p.setProperty('KAKO', JSON.stringify(kako));
    }
  }
}

// ---------------- これまでの大会 ----------------

/** これまでの大会のシート(なければnull) */
function rekidaiShiito_(p) {
  const id = p.getProperty('REKIDAI_ID');
  if (!id) return null;
  try {
    return SpreadsheetApp.openById(id).getSheets()[0];
  } catch (e) {
    Logger.log('これまでの大会のスプレッドシートを開けませんでした: ' + e);
    return null;
  }
}

/** 「出さない」の列に印があるか(チェックボックスなら true、文字なら空と FALSE 以外) */
function dasanai_(v) {
  if (v === true) return true;
  const s = String(v == null ? '' : v).trim();
  return s !== '' && s.toUpperCase() !== 'FALSE';
}

/** 秒[s]を「5:23:45」の形に */
function jikan_(s) {
  const n = Math.max(0, Math.floor(Number(s) || 0));
  return Math.floor(n / 3600) + ':' + String(Math.floor((n % 3600) / 60)).padStart(2, '0') + ':' + String(n % 60).padStart(2, '0');
}

/** ミリ秒から「2026-12-13」(日本時間) */
function hiMoji_(ms) {
  const h = jstHi_(ms);
  return h.y + '-' + String(h.m + 1).padStart(2, '0') + '-' + String(h.d).padStart(2, '0');
}

/** シートの全部の行(見出しを除く。値の配列) */
function rekidaiGyou_(sh) {
  const n = sh.getLastRow();
  const w = sh.getLastColumn();
  if (n < 2 || w < R_MATOME) return [];
  return sh.getRange(2, 1, n - 1, w).getValues();
}

/** 行[g]のまとめた文(「まとめた文」の列から右をつなぐ) */
function rekidaiMatome_(g) {
  return g.slice(R_MATOME - 1).map((x) => String(x == null ? '' : x)).join('');
}

/**
 * 成績[s]の優勝チームの名前(m)と、「優勝タイム」の列の字(time)と、チーム数(n)。取り込める形でなければnull。
 * 形の番号1は1つのコースの駅伝(総合タイムの順。t)、2は三大駅伝(三大駅伝ポイントの順。s。「優勝タイム」の列は点。
 * 駅伝ごとの成績は eki に、形の番号1と同じ形で入っている)
 */
function seisekiYuushou_(s) {
  if (!s) return null;
  if (s.v === 1 && Array.isArray(s.t) && s.t.length >= 2) return { m: String(s.t[0].m || ''), time: jikan_(s.t[0].s), n: s.t.length };
  if (s.v === 2 && Array.isArray(s.s) && s.s.length >= 2 && Array.isArray(s.eki)) {
    return { m: String(s.s[0].m || ''), time: (Number(s.s[0].p) || 0) + '点', n: s.s.length };
  }
  return null;
}

/** 成績(JSON の字)[js]のコースの名前(三大駅伝は形の番号2。1つのコースは区間の数から。分からなければ'') */
function koosuMei_(js) {
  try {
    const s = JSON.parse(js);
    if (s.v === 2) return '三大駅伝';
    const n = Array.isArray(s.km) ? s.km.length : 0;
    return n === 10 ? '正月駅伝' : n === 8 ? '11月駅伝' : n === 6 ? '10月駅伝' : '';
  } catch (e) {
    return '';
  }
}

/**
 * 結果のページを読み、このスクリプトが締め切った公式の回のページなら、成績とまとめた文をシートに書く(同じ回の行があれば、
 * 中身が変わったときだけ書き直す。「出さない」の印はそのまま)。最後に、ページに出す一覧を作り直す。
 * 「回」は、公式の回を締め切った順(KAKO の何番目か)。結果のページの成績の kai(アプリの歴代記録の第何回か)は、記録を
 * やり直すと1から数え直しになるので使わない
 */
function rekidaiTorikomi_(p) {
  p.setProperty('REKIDAI_MITA', String(Date.now()));
  const sh = rekidaiShiito_(p);
  if (!sh) return;
  try {
    const d = kekkaYomu_(p);
    const nafuda = d && d.oopun && d.oopun.nafuda;
    const kako = JSON.parse(p.getProperty('KAKO') || '[]');
    const kaiBan = kako.findIndex((x) => x.n === nafuda) + 1;
    const kai = kaiBan > 0 ? kako[kaiBan - 1] : null;
    const s = d && d.oopun && d.oopun.seiseki;
    const yuushou = seisekiYuushou_(s);
    const matome = d && d.live && typeof d.live.moji === 'string' ? d.live.moji : '';
    if (kai && yuushou) {
      const seiseki = JSON.stringify(s);
      if (seiseki.length <= SEL) {
        const gyou = rekidaiGyou_(sh);
        let i = gyou.findIndex((g) => String(g[R_NAFUDA - 1]) === nafuda);
        if (
          i < 0 ||
          String(gyou[i][R_KAI - 1]) !== String(kaiBan) ||
          String(gyou[i][R_SEISEKI - 1]) !== seiseki ||
          rekidaiMatome_(gyou[i]) !== matome
        ) {
          const kire = [];
          for (let j = 0; j < matome.length; j += SEL) kire.push(matome.substring(j, j + SEL));
          if (kire.length === 0) kire.push('');
          const r = i < 0 ? sh.getLastRow() + 1 : i + 2;
          const dasanai = i < 0 ? false : gyou[i][R_DASANAI - 1];
          const v = [kaiBan, nafuda, hiMoji_(kai.h), Number(s.n) || yuushou.n, yuushou.m, yuushou.time, dasanai, new Date(), seiseki].concat(kire);
          // 前の行のまとめた文の残り(前より短くなったとき)を消す
          if (i >= 0 && gyou[i].length > v.length) sh.getRange(r, v.length + 1, 1, gyou[i].length - v.length).clearContent();
          // 名札・開催日・優勝タイム・成績・まとめた文は、文字のまま入れる(日付や時刻として読まれないように)
          sh.getRange(r, R_NAFUDA, 1, 2).setNumberFormat('@');
          sh.getRange(r, R_TIME).setNumberFormat('@');
          sh.getRange(r, R_SEISEKI, 1, v.length - R_SEISEKI + 1).setNumberFormat('@');
          sh.getRange(r, 1, 1, v.length).setValues([v]);
          if (i < 0) sh.getRange(r, R_DASANAI).insertCheckboxes();
        }
      } else {
        Logger.log('成績が長すぎるので取り込みませんでした: ' + nafuda);
      }
    }
    rekidaiIchiranKaku_(p, sh);
  } catch (e) {
    Logger.log('これまでの大会に取り込めませんでした: ' + e);
  }
}

/** ページに出す一覧(「出さない」を除き、開催日の順。コースの名前も)を作り直して覚える */
function rekidaiIchiranKaku_(p, sh) {
  const l = rekidaiGyou_(sh)
    .filter((g) => String(g[R_NAFUDA - 1]) && String(g[R_SEISEKI - 1]) && !dasanai_(g[R_DASANAI - 1]))
    .map((g) => ({
      kai: Number(g[R_KAI - 1]) || 0,
      koosu: koosuMei_(String(g[R_SEISEKI - 1])),
      nafuda: String(g[R_NAFUDA - 1]),
      hi: String(g[R_HI - 1]),
      n: Number(g[R_N - 1]) || 0,
      yuushou: String(g[R_YUUSHOU - 1]),
      time: String(g[R_TIME - 1]),
    }));
  l.sort((a, b) => (a.hi < b.hi ? -1 : a.hi > b.hi ? 1 : a.kai - b.kai));
  nagaiKaku_(p, 'RICHIRAN', JSON.stringify(l));
}

// ---------------- 大会のページから読む(JSONP) ----------------

function doGet(e) {
  const cb = (e && e.parameter && e.parameter.callback) || '';
  // これまでの大会の1回分(名札[rekidai]の成績とまとめた文。「出さない」の回は返さない)
  const rekidai = (e && e.parameter && e.parameter.rekidai) || '';
  if (rekidai) return kaesu_(cb, rekidaiKai_(rekidai));
  const p = props_().getProperties();
  const ima = Date.now();
  const jotai = p.JOTAI || 'nashi';
  const o = { jotai: jotai, saidai: SAIDAI, ima: ima };
  if (p.KAI_ID) {
    o.kai = { nafuda: p.KAI_NAFUDA, hajime: Number(p.KAI_HAJIME), owari: Number(p.KAI_OWARI) };
    o.kazu = Number(p.KAZU || '0');
  }
  if (jotai === 'uketsuke') o.form = p.FORM_URL || '';
  if (jotai === 'shimekiri') {
    const n = Number(p.MATOME_N || '0');
    let s = '';
    for (let i = 0; i < n; i++) s += p['MATOME_' + i] || '';
    o.matome = s;
  }
  if (jotai !== 'uketsuke' && jotai !== 'manin') {
    // 締め切りの時刻より前の回(作り直しなど)は、次の回にしない
    let k = tsugiNoKai_(ima);
    if (k && k.id === p.KAI_ID) k = tsugiNoKai_(k.owari);
    if (k) o.tsugi = { nafuda: k.nafuda, hajime: k.hajime, owari: k.owari };
  }
  // これまでの大会の一覧(開催日の順)
  const rn = Number(p.RICHIRAN_N || '0');
  let rs = '';
  for (let i = 0; i < rn; i++) rs += p['RICHIRAN_' + i] || '';
  try {
    o.rekidai = rs ? JSON.parse(rs) : [];
  } catch (err) {
    o.rekidai = [];
  }
  return kaesu_(cb, o);
}

/** これまでの大会の1回分(名札[nafuda]。なければ・出さない回なら { nai: true }) */
function rekidaiKai_(nafuda) {
  const sh = rekidaiShiito_(props_());
  if (!sh) return { nai: true };
  const g = rekidaiGyou_(sh).filter((x) => String(x[R_NAFUDA - 1]) === nafuda && !dasanai_(x[R_DASANAI - 1]))[0];
  if (!g) return { nai: true };
  try {
    return { nafuda: nafuda, hi: String(g[R_HI - 1]), seiseki: JSON.parse(String(g[R_SEISEKI - 1])), matome: rekidaiMatome_(g) };
  } catch (e) {
    return { nai: true };
  }
}

/** [o]を JSONP(コールバック[cb]があれば)か JSON で返す */
function kaesu_(cb, o) {
  const json = JSON.stringify(o);
  if (/^[A-Za-z_$][0-9A-Za-z_$]{0,40}$/.test(cb)) {
    return ContentService.createTextOutput(cb + '(' + json + ');').setMimeType(ContentService.MimeType.JAVASCRIPT);
  }
  return ContentService.createTextOutput(json).setMimeType(ContentService.MimeType.JSON);
}
