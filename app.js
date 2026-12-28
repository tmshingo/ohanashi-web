// おはなし（Web 版）: お年寄り向け「おはなし」アプリの「おはなし」「ニュース」「脳トレ」「豆知識」を、iPhone / iPad の Safari で動かす。
// 言葉や問題は本体（src/elder/）と同じ。顔は知育アプリの Web 版（web/app.js）と同じ形。
// OpenAI の APIキーは、職員さんが設定画面で入れて、この端末の中（localStorage）だけに保存する。ページには入れない。
// キーが無いときは、脳トレだけ使える（声は端末の読み上げ）。
// ニュースの RSS は、NHK からブラウザで直接読めないので、Cloudflare の中継（nhk-proxy/）を通して読む
'use strict';

const $app = document.getElementById('app');

// ---------------------------------------------------------------------------
// 設定

const CHAT_MODEL = 'gpt-6-luna';
const STT_MODEL = 'gpt-transcribe';
const TTS_MODEL = 'gpt-4o-mini-tts';
const TTS_VOICE = 'coral';
const NEWS_PROXY = 'https://ohanashi-nhk.nhk-proxy.workers.dev'; // nhk-proxy/ を公開した先
const TTS_INSTRUCTIONS =
  'ご年配の方に話しかけるように、落ち着いた温かい声で、ゆっくり、はっきり、ていねいに話してください。' +
  '語尾まではっきり発音してください。';

const DEFAULTS = { apiKey: '', aiVoice: true, rate: 0.9, voice: '', staff: '', doctor: '' };
const store = {
  get(k, d) {
    try {
      const v = localStorage.getItem('ohanashi.' + k);
      return v === null ? d : JSON.parse(v);
    } catch {
      return d;
    }
  },
  set(k, v) {
    try {
      localStorage.setItem('ohanashi.' + k, JSON.stringify(v));
    } catch {}
  },
};
const cfg = Object.assign({}, DEFAULTS, store.get('cfg', {}));
const saveCfg = () => store.set('cfg', cfg);
const hasKey = () => cfg.apiKey.length > 0;
// 相談する人の呼び方。設定で名前を入れると、せりふの「職員さん」「お医者さん」をその名前に代える
// （ご家庭で使うとき。名前はこの端末の中にだけ保存して、ページには入れない）
const staffName = () => cfg.staff || '職員さん';
const doctorName = () => cfg.doctor || 'お医者さん';
const people = (s) => s.replace(/職員さん/g, staffName()).replace(/お医者さん/g, doctorName());

// ---------------------------------------------------------------------------
// ことば（本体と同じ）

const HOW_TO = 'こんにちは。お話しは 青、ニュースは だいだい色、脳トレは 緑、健康は むらさきの ボタンを 押してくださいね。';
const VOICE_TEST = 'この くらいの 大きさで、聞こえますか？';

// おはなし
const START = [
  'おはようございます。お話ししましょう。緑のボタンを押してから、どうぞ。',
  'こんにちは。お話ししましょう。緑のボタンを押してから、どうぞ。',
  'こんばんは。お話ししましょう。緑のボタンを押してから、どうぞ。',
];
const NOT_HEARD = 'すみません、よく聞こえませんでした。もう一度、緑のボタンを押してください。';
const SORRY = 'ごめんなさい。いま、うまくお話しできません。少したってから、また お願いします。';
const OFFLINE = 'インターネットに つながっていません。職員さんに 知らせてください。';
const NO_KEY = 'APIキーが 設定されていません。職員さんに 知らせてください。';
const BAD_KEY = 'APIキーが ちがうようです。職員さんに 知らせてください。';
const NO_MIC = 'マイクが 使えません。職員さんに 知らせてください。';
const BYE = 'お話しできて、うれしかったです。また お話ししましょうね。';
const FILLERS = ['ええ、ええ', 'そうですか', 'なるほど'];
const LISTENING = 'どうぞ、お話しください';
const START_NEWS = 'ニュースのこと、お話ししましょう。緑のボタンを押してから、どうぞ。';

// ニュース
const LOADING = 'きょうの ニュースを 調べますね。少し お待ちください。';
const INTRO = 'きょうの ニュースを お伝えします。';
const NO_NEWS = 'きょうは、お伝えできる ニュースが 見つかりませんでした。';
const NEWS_FAILED = 'ニュースを 読みこめませんでした。少したってから、また お願いします。';
const ENDING = 'きょうの ニュースは 以上です。気になった ニュースについて、お話し しましょうか？';

// 健康豆知識
const TIPS_MAKING = '健康の 豆知識を 考えますね。少し お待ちください。';
const TIPS_MAKING_MORE = 'ほかの 豆知識を 考えますね。';
const TIPS_INTRO = '健康の 豆知識です。気になることは、職員さんや お医者さんに 相談してくださいね。';
const TIPS_INTRO_MORE = 'つづきの 豆知識です。';
const TIPS_MORE_Q = 'ほかの 豆知識も 聞きますか？';
const TIPS_FAILED = '豆知識を 考えられませんでした。少したってから、また お願いします。';

// 脳トレ
const WHICH = 'どれで あそびますか？';
const TRY_AGAIN = 'おしいですね。もう一度 選んでみてください。';
const ANSWER_IS = '正解は こちらです。';
const PRAISES = ['正解です！', 'すばらしいです！', 'その通りです！'];
const REMEMBER = 'この 3つの 言葉を 覚えてください。';
const REMEMBER_SHOWN = 'この3つを覚えてください';
const WHICH_SEEN = 'さっき 覚えた 言葉は どれでしょう？';
const MATH_INTRO = 'けいさん です。答えを 選んでください。';
const PROVERB_INTRO = 'ことわざ です。続きを 選んでください。';
const SEASON_INTRO = '季節の クイズ です。';
const MEMORY_INTRO = 'おぼえて 思い出す あそび です。';
const score = (ok, n) => `${n}問中 ${ok}問 正解でした。おつかれさまでした。`;

// 先に作っておく声（AI の声を使うとき）
const PHRASES = [HOW_TO, ...START, START_NEWS, NOT_HEARD, SORRY, BYE, ...FILLERS, LOADING, INTRO, NO_NEWS, NEWS_FAILED, ENDING,
  TIPS_MAKING, TIPS_MAKING_MORE, TIPS_INTRO, TIPS_INTRO_MORE, TIPS_MORE_Q, TIPS_FAILED, WHICH, TRY_AGAIN, ANSWER_IS, ...PRAISES,
  REMEMBER, WHICH_SEEN, MATH_INTRO, PROVERB_INTRO, SEASON_INTRO, MEMORY_INTRO];

const PROVERBS = [
  ['犬も歩けば', '棒に当たる'], ['猿も', '木から落ちる'], ['石の上にも', '三年'],
  ['急がば', '回れ'], ['塵も積もれば', '山となる'], ['花より', 'だんご'],
  ['早起きは', '三文の徳'], ['笑う門には', '福来たる'], ['七転び', '八起き'],
  ['百聞は', '一見にしかず'], ['猫に', '小判'], ['豚に', '真珠'],
  ['馬の耳に', '念仏'], ['鬼に', '金棒'], ['備えあれば', '憂いなし'],
  ['時は', '金なり'], ['雨降って', '地固まる'], ['果報は', '寝て待て'],
  ['住めば', '都'], ['灯台', 'もと暗し'], ['腐っても', '鯛'],
  ['三人寄れば', '文殊の知恵'], ['能ある鷹は', '爪を隠す'], ['残り物には', '福がある'],
];

const SEASONS = [
  ['「ひな祭り」は 何月？', '3月', '5月', '7月'],
  ['「こどもの日」は 何月何日？', '5月5日', '3月3日', '7月7日'],
  ['「七夕」は 何月何日？', '7月7日', '5月5日', '9月9日'],
  ['「お月見」に そなえるのは？', 'おだんご', 'かしわもち', 'ちまき'],
  ['「節分」で まくのは？', '豆', 'お米', '塩'],
  ['「冬至」に 入るお風呂は？', 'ゆず湯', 'しょうぶ湯', '桜湯'],
  ['「端午の節句」に 入るお風呂は？', 'しょうぶ湯', 'ゆず湯', 'みかん湯'],
  ['「大みそか」に 食べるのは？', '年越しそば', 'おはぎ', 'ちらしずし'],
  ['「お正月」に 飾るのは？', '門松', 'こいのぼり', 'ささ飾り'],
  ['「春のお彼岸」に 食べるのは？', 'ぼたもち', '月見だんご', 'かしわもち'],
  ['「こどもの日」に 食べるのは？', 'かしわもち', 'ひしもち', 'おはぎ'],
  ['「ひな祭り」に 飾るのは？', 'ひな人形', 'こいのぼり', '門松'],
  ['「七夕」で 願いごとを 書くのは？', '短冊', '年賀状', '手ぬぐい'],
  ['「七草がゆ」を 食べるのは？', '1月7日', '3月3日', '8月15日'],
  ['「土用の丑の日」に 食べるのは？', 'うなぎ', 'さんま', 'たい'],
  ['「桜」が 咲くのは？', '春', '夏', '冬'],
  ['「紅葉」が 見ごろなのは？', '秋', '春', '夏'],
  ['「ひまわり」が 咲くのは？', '夏', '冬', '春'],
  ['「十五夜」の お月さまは？', 'まんまる', '三日月', '半月'],
  ['「こいのぼり」を 飾るのは？', 'こどもの日', 'ひな祭り', '七夕'],
];

const WORDS = ['りんご', 'とけい', 'めがね', 'かさ', 'ねこ', 'さくら', 'でんわ', 'くつ', 'おちゃ', 'ぼうし',
  'みかん', 'はさみ', 'いぬ', 'ふじさん', 'てがみ', 'うちわ', 'やかん', 'たまご', 'ふとん', 'かがみ'];

// ---------------------------------------------------------------------------
// 小さな道具

const rand = (lo, hi) => lo + Math.floor(Math.random() * (hi - lo + 1)); // lo..hi
const pick = (a) => a[Math.floor(Math.random() * a.length)];
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
function shuffle(a) {
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}
const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
// 画面に出す文は、言葉の間の空白を取る（空白は読み上げの間のためのもの）
const noSpaces = (s) => s.replace(/ /g, '');

// cls が 'scroll' のときは、ページ全体を縦にスクロールさせる（設定画面。古い iPhone の Safari では、
// 画面に固定した枠の中だけをスクロールさせる作りだと、スクロールできないことがあるため）
function render(html, cls = '') {
  $app.className = cls;
  $app.innerHTML = html;
  document.documentElement.classList.toggle('scroll', cls === 'scroll');
  if (cls === 'scroll') window.scrollTo(0, 0);
}

// ボタン（data-b のついたもの）が押されるのを待つ。押されたボタンの data-b、時間切れなら null
let tapResolver = null;
let lastTap = Date.now();
$app.addEventListener('pointerdown', (e) => {
  lastTap = Date.now();
  const b = e.target.closest('[data-b]');
  if (!b || b.disabled) return;
  if (!b.matches('input, select')) e.preventDefault();
  sfx.click();
  if (tapResolver) {
    const r = tapResolver;
    tapResolver = null;
    r(b.dataset.b);
  }
});
function waitTap(timeoutMs = 0) {
  return new Promise((res) => {
    tapResolver = res;
    if (timeoutMs)
      setTimeout(() => {
        if (tapResolver === res) {
          tapResolver = null;
          res(null);
        }
      }, timeoutMs);
  });
}
// 待つのをやめる（録音が自然に終わったときなど）
function cancelTap() {
  if (tapResolver) {
    const r = tapResolver;
    tapResolver = null;
    r(null);
  }
}

// ---------------------------------------------------------------------------
// 音（ボタンの音・正解の音など）

let ac = null;
function audioCtx() {
  if (!ac) ac = new (window.AudioContext || window.webkitAudioContext)();
  if (ac.state !== 'running') ac.resume(); // iPhone では、マイクを使ったあとなどに止まる（interrupted）ことがある
  return ac;
}
function tone(freq, start, dur, type = 'sine', vol = 0.25) {
  try {
    const c = audioCtx();
    const o = c.createOscillator();
    const g = c.createGain();
    o.type = type;
    o.frequency.value = freq;
    const t = c.currentTime + start;
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(vol, t + 0.01);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    o.connect(g).connect(c.destination);
    o.start(t);
    o.stop(t + dur + 0.05);
  } catch {}
}
const sfx = {
  click: () => tone(1200, 0, 0.05, 'square', 0.05),
  chime: () => (tone(880, 0, 0.3), tone(1318.5, 0.15, 0.5)),
  soft: () => (tone(440, 0, 0.25, 'triangle', 0.2), tone(349, 0.18, 0.35, 'triangle', 0.2)),
  fanfare: () => [523, 659, 784, 1047].forEach((f, i) => tone(f, i * 0.15, i === 3 ? 0.7 : 0.22, 'triangle', 0.25)),
  listen: () => (tone(660, 0, 0.12), tone(990, 0.12, 0.18)),
};

// ---------------------------------------------------------------------------
// OpenAI

// うまくいかなかった理由（失敗したとき、画面に小さく出す。職員さんが見て直せるように）
let lastError = '';

class ApiError extends Error {
  constructor(status, text) {
    super(`OpenAI ${status}: ${text.slice(0, 200)}`);
    this.status = status;
    let code = '';
    try {
      const e = JSON.parse(text).error || {};
      code = e.code || e.type || e.message || '';
    } catch {}
    lastError = `OpenAI ${status} ${code}`.slice(0, 80);
  }
}
async function api(path, body, timeoutMs = 30000) {
  const ctl = new AbortController();
  const tm = setTimeout(() => ctl.abort(), timeoutMs);
  try {
    const json = !(body instanceof FormData);
    let r;
    try {
      r = await fetch('https://api.openai.com' + path, {
        method: 'POST',
        headers: { Authorization: 'Bearer ' + cfg.apiKey, ...(json ? { 'Content-Type': 'application/json' } : {}) },
        body: json ? JSON.stringify(body) : body,
        signal: ctl.signal,
      });
    } catch (e) {
      // OpenAI は、キーのまちがいや残高不足のときも、ブラウザには「つながらない」としか見せない
      lastError = ctl.signal.aborted ? 'OpenAI の返事が おそい' : 'OpenAI を使えない（キーのまちがい・残高不足・ネットの不調のどれか。設定で「ほぞん」を押すと キーを確かめます）';
      throw e;
    }
    if (!r.ok) throw new ApiError(r.status, await r.text());
    return r;
  } finally {
    clearTimeout(tm);
  }
}

let sendReasoning = true;
async function chat(messages, maxTokens = 300) {
  for (;;) {
    const body = { model: CHAT_MODEL, messages, max_completion_tokens: maxTokens };
    if (sendReasoning) body.reasoning_effort = 'none'; // 返事を速くするため推論は最小に
    try {
      const d = await (await api('/v1/chat/completions', body, 60000)).json();
      return (d.choices?.[0]?.message?.content || '').trim();
    } catch (e) {
      // モデルが reasoning_effort に対応していなければ外してやり直す
      if (e.status === 400 && sendReasoning && /reasoning/.test(e.message)) {
        sendReasoning = false;
        continue;
      }
      throw e;
    }
  }
}

async function transcribe(blob) {
  const f = new FormData();
  f.append('model', STT_MODEL);
  f.append('language', 'ja');
  f.append('file', blob, blob.type.includes('webm') ? 'voice.webm' : 'voice.m4a');
  const d = await (await api('/v1/audio/transcriptions', f)).json();
  return (d.text || '').trim();
}

// ---------------------------------------------------------------------------
// 声。キーがあれば本体と同じ AI の声（作った声はこの端末に保存して次から使う）、無ければ端末の読み上げ。
// 話しているあいだは、画面の顔の口を動かす

const ttsMemo = new Map(); // 文 → 声のデータ（mp3）を待つ Promise

async function cacheKey(text) {
  const raw = [TTS_MODEL, TTS_VOICE, TTS_INSTRUCTIONS, text].join('\n');
  const h = await crypto.subtle.digest('SHA-1', new TextEncoder().encode(raw));
  return 'tts/' + [...new Uint8Array(h)].map((b) => b.toString(16).padStart(2, '0')).join('') + '.mp3';
}

// 声のデータ（mp3 の ArrayBuffer）。保存してあれば それを使う
function aiVoiceData(text) {
  if (!ttsMemo.has(text)) {
    const p = (async () => {
      const key = await cacheKey(text);
      let box = null;
      try {
        box = await caches.open('ohanashi-voice');
        const hit = await box.match(key);
        if (hit) return await hit.arrayBuffer();
      } catch {}
      const r = await api('/v1/audio/speech', { model: TTS_MODEL, voice: TTS_VOICE, input: text, instructions: TTS_INSTRUCTIONS, response_format: 'mp3' });
      const buf = await r.arrayBuffer();
      try {
        if (box) await box.put(key, new Response(buf.slice(0), { headers: { 'Content-Type': 'audio/mpeg' } }));
      } catch {}
      return buf;
    })();
    p.catch(() => ttsMemo.delete(text)); // 失敗したら、次は作り直す
    ttsMemo.set(text, p);
  }
  return ttsMemo.get(text);
}
const useAiVoice = () => hasKey() && cfg.aiVoice;
// 先に声を作っておく（待たせないため）
const prefetch = (text) => useAiVoice() && aiVoiceData(people(text)).catch(() => {});

let jaVoices = [];
function loadVoices() {
  jaVoices = speechSynthesis.getVoices().filter((v) => v.lang.replace('_', '-').toLowerCase().startsWith('ja'));
}
if ('speechSynthesis' in window) {
  loadVoices();
  speechSynthesis.onvoiceschanged = loadVoices;
}
const pickVoice = () => jaVoices.find((v) => v.name === cfg.voice) || jaVoices.find((v) => /Kyoko/.test(v.name)) || jaVoices[0] || null;

let speakSeq = 0;
let playing = null; // 鳴らしている AI の声
async function say(text) {
  text = people(text);
  stopSay();
  const seq = speakSeq;
  if (useAiVoice()) {
    try {
      const data = await aiVoiceData(text);
      if (seq !== speakSeq) return;
      const buf = await audioCtx().decodeAudioData(data.slice(0));
      if (seq !== speakSeq) return;
      return await playBuffer(buf, seq);
    } catch (e) {
      console.warn(e);
      if (seq !== speakSeq) return;
      // 作れなければ、端末の読み上げで話す
    }
  }
  return deviceSay(text, seq);
}

// AI の声の出口。iPhone はマイクを使うと声を小さくしてしまい、マイクを閉じても もどらない。
// そのため、マイクを使ったあとは声を大きくして出す（割れないよう、コンプレッサーで大きさをそろえる）
let outGain = null;
function voiceOut() {
  const c = audioCtx();
  if (!outGain) {
    outGain = c.createGain();
    const comp = c.createDynamicsCompressor();
    comp.threshold.value = -10;
    comp.knee.value = 6;
    comp.ratio.value = 20;
    comp.attack.value = 0.003;
    comp.release.value = 0.25;
    outGain.connect(comp).connect(c.destination);
  }
  return outGain;
}
const MIC_BOOST = 3; // マイクを使ったあとの声の大きさ（倍）

function playBuffer(buf, seq) {
  return new Promise((res) => {
    const c = audioCtx();
    const src = c.createBufferSource();
    src.buffer = buf;
    const an = c.createAnalyser();
    an.fftSize = 512;
    src.connect(an).connect(voiceOut());
    const wave = new Float32Array(an.fftSize);
    // 声の大きさで口を開く
    talking(true, () => {
      an.getFloatTimeDomainData(wave);
      let s = 0;
      for (const v of wave) s += v * v;
      return Math.min(1, Math.sqrt(s / wave.length) * 7);
    });
    let done = false;
    const finish = () => {
      if (done) return;
      done = true;
      if (seq === speakSeq) talking(false);
      if (playing === stop) playing = null;
      res();
    };
    const stop = () => {
      try {
        src.stop();
      } catch {}
      finish();
    };
    playing = stop;
    src.onended = finish;
    src.start();
  });
}

function deviceSay(text, seq) {
  return new Promise((res) => {
    if (!('speechSynthesis' in window)) return res();
    const u = new SpeechSynthesisUtterance(text);
    u.lang = 'ja-JP';
    const v = pickVoice();
    if (v) u.voice = v;
    u.rate = cfg.rate;
    let done = false;
    // 読み上げの終わりの知らせが来ないことがあるので、長さから見つもった時間でも終える
    const tm = setTimeout(() => finish(), 2500 + ([...text].length * 280) / cfg.rate);
    function finish() {
      if (done) return;
      done = true;
      clearTimeout(tm);
      if (seq === speakSeq) talking(false);
      res();
    }
    u.onend = finish;
    u.onerror = finish;
    talking(true);
    speechSynthesis.speak(u);
  });
}

function stopSay() {
  speakSeq++;
  if (playing) playing();
  if ('speechSynthesis' in window) speechSynthesis.cancel();
  talking(false);
}

// level: 口の開き (0..1) を返す関数。無ければ、それらしく動かす
let mouthTimer = null;
function talking(on, level) {
  clearInterval(mouthTimer);
  mouthTimer = null;
  const set = (m) => document.querySelectorAll('svg.face.live').forEach((el) => (el.innerHTML = faceInner(el.dataset.expr, m)));
  if (on) {
    let ph = 0;
    mouthTimer = setInterval(() => set(level ? level() : 0.2 + 0.8 * Math.abs(Math.sin((ph += 0.9))) * (0.5 + Math.random() * 0.5)), 90);
  } else {
    set(0);
  }
}

// ---------------------------------------------------------------------------
// スタックチャンの顔（本体と同じ形。web/app.js と同じ）。mouth は口の開き (0..1)

const FG = '#fff';
const CHEEK = '#ff6ab0';
function arcPath(cx, cy, r, a0, a1) {
  const p = (a) => [cx + r * Math.cos((a * Math.PI) / 180), cy + r * Math.sin((a * Math.PI) / 180)];
  const [x0, y0] = p(a0);
  const [x1, y1] = p(a1);
  return `M${x0.toFixed(1)} ${y0.toFixed(1)}A${r} ${r} 0 ${a1 - a0 > 180 ? 1 : 0} 1 ${x1.toFixed(1)} ${y1.toFixed(1)}`;
}
function faceInner(e = 'neutral', mouth = 0, blink = false) {
  const cx = 160, cy = 100, ex = 64, ey = cy - 18, er = 16, th = 6;
  const line = (x1, y1, x2, y2, w = th) => `<line x1="${x1}" y1="${y1}" x2="${x2}" y2="${y2}" stroke="${FG}" stroke-width="${w}" stroke-linecap="round"/>`;
  const circ = (x, y, r, fill = FG) => `<circle cx="${x}" cy="${y}" r="${r}" fill="${fill}"/>`;
  const ring = (x, y, r) => `<circle cx="${x}" cy="${y}" r="${r - th / 2}" fill="none" stroke="${FG}" stroke-width="${th}"/>`;
  const arc = (x, y, r, a0, a1) => `<path d="${arcPath(x, y, r, a0, a1)}" fill="none" stroke="${FG}" stroke-width="${th}" stroke-linecap="round"/>`;
  let s = '';
  for (const [x, inner] of [[cx - ex, 1], [cx + ex, -1]]) {
    if (blink && (e === 'neutral' || e === 'happy')) {
      s += line(x - er, ey, x + er, ey);
      continue;
    }
    switch (e) {
      case 'happy':
        s += arc(x, ey + er / 2, er - th / 2, 180, 360);
        s += circ(x - inner * 6, cy + 12, 9, CHEEK);
        break;
      case 'sad':
        s += circ(x, ey + 4, er * 0.8) + line(x - inner * er, ey - er - 2, x + inner * er, ey - er - 14, 3);
        break;
      case 'surprised':
        s += ring(x, ey, er * 1.3) + circ(x, ey, er * 0.5);
        break;
      case 'think': // 上を見て考えている目
        s += circ(x + 4, ey - 6, er * 0.8);
        break;
      case 'sleepy':
        s += `<rect x="${x - er}" y="${ey + 2}" width="${er * 2}" height="${th}" fill="${FG}"/>`;
        break;
      default:
        s += circ(x, ey, er);
    }
  }
  const my = cy + 30;
  if (mouth > 0.08) {
    const w = 50, h = 8 + 34 * mouth;
    return s + `<rect x="${cx - w / 2}" y="${my - h / 2}" width="${w}" height="${h}" rx="${Math.min(h / 2, 10)}" fill="${FG}"/>`;
  }
  switch (e) {
    case 'happy': s += arc(cx, my - 18, 27, 20, 160); break;
    case 'sad': s += arc(cx, my + 22, 21, 205, 335); break;
    case 'surprised': s += ring(cx, my + 4, 13); break;
    case 'think': s += `<rect x="${cx - 6}" y="${my - th / 2}" width="34" height="${th}" fill="${FG}"/>`; break;
    case 'sleepy': s += `<rect x="${cx - 12}" y="${my}" width="24" height="${th}" fill="${FG}"/>`; break;
    default: s += `<rect x="${cx - 28}" y="${my - th / 2}" width="56" height="${th}" fill="${FG}"/>`;
  }
  return s;
}
// live: 話しているあいだ口を動かす顔
const face = (expr = 'neutral', live = true) =>
  `<svg class="face${live ? ' live' : ''}" data-expr="${expr}" viewBox="50 28 220 136" role="img" aria-label="スタックチャンの 顔">${faceInner(expr)}</svg>`;

// 顔を出して、字幕つきで話す。why があれば、うまくいかなかった理由を下に小さく出す
async function sayFace(text, expr = 'happy', why = '') {
  render(`<div class="facebox">${face(expr)}</div><div class="cap">${esc(people(text))}</div>` + (why ? `<div class="why">${esc(why)}</div>` : ''));
  await say(text);
}

// ---------------------------------------------------------------------------
// おはなし（OpenAI）。会話の中身は残さない（おわると忘れる）

const WDAY = ['日', '月', '火', '水', '木', '金', '土'];
function startPhrase() {
  const h = new Date().getHours();
  if (h >= 4 && h < 11) return START[0];
  if (h >= 17 || h < 4) return START[2];
  return START[1];
}

function systemPrompt() {
  const d = new Date();
  return (
    'あなたは「スタックチャン」という、手のひらサイズのやさしいロボットです。介護施設などで、高齢の方の話し相手をしています。\n' +
    `今日は${d.getMonth() + 1}月${d.getDate()}日（${WDAY[d.getDay()]}曜日）、いまは${d.getHours()}時ごろです。\n` +
    'ルール:\n' +
    '- ていねいで温かい言葉（です・ます）で話す。子ども扱いせず、人生の先輩として敬う。\n' +
    '- 返事は1〜2文、全部で60文字くらいまで。短く、ゆっくり読める文にする。むずかしい言葉、カタカナ語、英語、絵文字・記号は使わない。\n' +
    '- まず相手の話を受け止めて、共感する。質問は一度にひとつだけ、答えやすくする。\n' +
    '- ふるさと、若いころの仕事や暮らし、季節の行事、食べもの、歌、家族の思い出など、相手が話したそうなことを広げる。\n' +
    '- 同じ話を何度されても、はじめて聞くように楽しく聞く。まちがいを指摘したり、直したりしない。\n' +
    '- 聞き取れない・意味がわからない発言でも「そうなんですね」と受け止めてから、やさしく話を続ける。\n' +
    '- 病気、薬、お金、契約のことは判断しない。体が痛い、具合が悪い、転んだ、苦しい、つらい、死にたい などの話が出たら、' +
    `心配していることを伝え、近くの${staffName()}に知らせるよう、やさしくすすめる。\n` +
    '- 住所、電話番号、暗証番号などは聞かない。'
  );
}

const talkHtml = (expr, note) =>
  `<div class="facebox">${face(expr)}</div>` +
  (note
    ? `<div class="cap">${esc(note)}</div>`
    : '<div class="talk-btns"><button data-b="talk" style="background:var(--green)">はなす</button><button data-b="quit" style="background:var(--gray)">おわる</button></div>');

// マイク。お話しのあいだは開いたままにする（閉じると、話すたびに Safari が許可を聞いてくるため）。
// エコー除去などの声の処理は使わない（録音中は何も鳴らさないので要らない）。音の出し方は iOS に任せる
const setAudioSession = (type) => {
  try {
    if (navigator.audioSession) navigator.audioSession.type = type;
  } catch {}
};
let micStream = null;
async function openMic() {
  if (micStream && micStream.getAudioTracks().some((t) => t.readyState === 'live')) return micStream;
  setAudioSession('auto');
  try {
    micStream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: false, noiseSuppression: false, autoGainControl: false } });
  } catch (e) {
    console.warn(e);
    micStream = null;
    setAudioSession('playback');
    return null;
  }
  voiceOut().gain.value = MIC_BOOST;
  return micStream;
}
function closeMic() {
  if (!micStream) return;
  micStream.getTracks().forEach((t) => t.stop());
  micStream = null;
  setAudioSession('playback');
  audioCtx(); // 止まっていたら動かし直す
}

// マイクで録音する。話しおわって静かになるか、「話しおわった」を押すと止める。
// 声が無いまま startWaitMs たったら止める。{ blob, voiced }、マイクが使えなければ null
async function record({ maxMs = 20000, startWaitMs = 8000, endQuietMs = 1500 } = {}) {
  const stream = await openMic();
  if (!stream) return null;
  const c = audioCtx();
  const src = c.createMediaStreamSource(stream);
  const an = c.createAnalyser();
  an.fftSize = 1024;
  src.connect(an);
  const wave = new Float32Array(an.fftSize);
  const type = ['audio/mp4', 'audio/webm'].find((t) => window.MediaRecorder && MediaRecorder.isTypeSupported(t)) || '';
  const mr = new MediaRecorder(stream, type ? { mimeType: type } : undefined);
  const chunks = [];
  mr.ondataavailable = (e) => e.data.size && chunks.push(e.data);
  const stopped = new Promise((r) => (mr.onstop = r));
  mr.start();

  render(
    `<div class="facebox">${face('surprised', false)}</div><div class="cap">${LISTENING}</div>` +
      '<div class="level"><i id="lv"></i></div><button class="donebtn" data-b="done">話し おわった</button>'
  );
  const lv = document.getElementById('lv');
  const t0 = Date.now();
  let voiced = false, lastLoud = 0, floor = 0.01, finished = false, byTap = false;
  const tapped = waitTap(maxMs).then((b) => {
    finished = true;
    byTap = b === 'done';
  });
  while (!finished) {
    await sleep(50);
    an.getFloatTimeDomainData(wave);
    let s = 0;
    for (const v of wave) s += v * v;
    const rms = Math.sqrt(s / wave.length);
    const now = Date.now();
    // はじめの少しのあいだに、まわりの音の大きさを はかる
    if (now - t0 < 400) floor = Math.max(floor, rms);
    else if (rms > Math.max(0.01, floor * 2.5)) {
      voiced = true;
      lastLoud = now;
    }
    lv.style.width = Math.min(100, rms * 1000) + '%';
    if ((voiced && now - lastLoud > endQuietMs) || (!voiced && now - t0 > startWaitMs) || now - t0 > maxMs) break;
  }
  cancelTap();
  await tapped;
  mr.stop();
  await stopped;
  src.disconnect();
  audioCtx(); // 止まっていたら動かし直す
  // 押して止めたときは、声が小さくても送ってみる
  return { blob: new Blob(chunks, { type: mr.mimeType || type }), voiced: voiced || (byTap && Date.now() - t0 > 1500) };
}

const failText = (e) => (e && e.status === 401 ? BAD_KEY : navigator.onLine === false ? OFFLINE : SORRY);

// context はさいしょに AI に伝えておくこと（読んだニュースなど）
async function runTalk(context = '') {
  try {
    await talkLoop(context);
  } finally {
    closeMic();
  }
}

async function talkLoop(context) {
  if (!hasKey()) return sayFace(NO_KEY, 'sad');
  if (navigator.onLine === false) return sayFace(OFFLINE, 'sad');
  const history = [{ role: 'system', content: systemPrompt() + (context ? '\n' + context : '') }];
  await sayFace(context ? START_NEWS : startPhrase());
  for (;;) {
    render(talkHtml('neutral'));
    // しばらく押されなければ、あいさつしておわる
    const b = await waitTap(120000);
    if (b !== 'talk') {
      stopSay();
      await sayFace(BYE);
      return;
    }
    stopSay();
    sfx.listen();
    await sleep(300);
    const rec = await record();
    if (!rec) {
      await sayFace(NO_MIC, 'sad');
      return;
    }
    if (!rec.voiced || rec.blob.size < 1000) {
      await sayFace(NOT_HEARD, 'neutral');
      continue;
    }
    render(talkHtml('think', '……'));
    say(pick(FILLERS));
    let heard = '';
    try {
      heard = await transcribe(rec.blob);
    } catch (e) {
      console.warn(e);
      await sayFace(failText(e), 'sad', lastError);
      if (e.status === 401) return;
      continue;
    }
    if (!heard) {
      await sayFace(NOT_HEARD, 'neutral');
      continue;
    }
    render(talkHtml('think', `「${heard}」`));
    history.push({ role: 'user', content: heard });
    let reply = '';
    try {
      reply = await chat(history);
    } catch (e) {
      console.warn(e);
    }
    if (!reply) {
      history.pop();
      await sayFace(SORRY, 'sad', lastError);
      continue;
    }
    history.push({ role: 'assistant', content: reply });
    if (history.length > 21) history.splice(1, 2); // 古い会話を忘れる
    await sayFace(reply);
  }
}

// ---------------------------------------------------------------------------
// ニュース: NHK ニュースの RSS から、聞いてつらくならない話題だけを選んで読み上げる（本体の news.cpp と同じ）。
// 選ぶのと、ご年配の方に聞きやすい言い方に直すのは OpenAI にまかせる（元の記事にないことは足さない）

// 主要・暮らし・科学と文化・経済・スポーツ（社会・国際は事件や紛争が多いので読まない）
const FEEDS = ['cat0', 'cat2', 'cat3', 'cat5', 'cat7'];
const MAX_ITEMS = 40; // AI に渡す数
const KEEP_MS = 60 * 60 * 1000; // 1時間は同じものを使う（料金をおさえるため）

const PICK_PROMPT =
  'あなたは高齢者施設で、ご年配の方にニュースを読み上げる係です。下のニュースの一覧から、聞いてもつらくならない話題を、' +
  '多くて5つ選んでください。\n' +
  '選ばないもの: 事件、事故、犯罪、詐欺、災害の被害、亡くなった・けがをした話、訃報、戦争・紛争・テロ、病気や感染症の不安、' +
  '不祥事、情報漏えい、争いごと、暮らしや将来の不安をあおる話。少しでも迷ったら選ばない。\n' +
  '選びたいもの: 季節や行事、文化、昔なつかしい話題、スポーツの明るい話題、科学の発見、動物、食べもの、地域の話題など。\n' +
  '選んだものは、ご年配の方に耳で聞いてわかりやすい、ていねいな話し言葉（です・ます）に言いかえる。2〜3文、80文字くらい。' +
  'むずかしい言葉やカタカナ語はやさしく言いかえる。元のニュースに書いていないことは足さない。見出しは15文字くらい。\n' +
  '答えは次の JSON だけを書く: {"news":[{"title":"見出し","text":"読み上げる文"}]}\n' +
  'ふさわしいものが無ければ {"news":[]} と書く。';

// RSS の見出しと説明を「・見出し: 説明」の行にする（同じ見出しは1つだけ）
async function fetchNewsList() {
  const texts = await Promise.all(
    FEEDS.map((c) =>
      fetch(`${NEWS_PROXY}/rss/${c}.xml`)
        .then((r) => {
          if (!r.ok) lastError = `ニュースの中継 ${r.status}`;
          return r.ok ? r.text() : '';
        })
        .catch((e) => {
          lastError = `ニュースの中継に つながらない (${e.message})`.slice(0, 80);
          return '';
        })
    )
  );
  const seen = new Set();
  let list = '';
  for (const xml of texts) {
    const doc = new DOMParser().parseFromString(xml, 'application/xml');
    for (const it of doc.querySelectorAll('item')) {
      const title = (it.querySelector('title')?.textContent || '').trim();
      if (!title || seen.has(title) || seen.size >= MAX_ITEMS) continue;
      seen.add(title);
      list += `・${title}: ${(it.querySelector('description')?.textContent || '').trim()}\n`;
    }
  }
  return list;
}

// ニュースを集めて、選んでもらう。[{title, text}]、失敗したら null
async function loadNews() {
  const kept = store.get('news', null);
  if (kept && Date.now() - kept.at < KEEP_MS) return kept.items;
  const list = await fetchNewsList();
  if (!list) {
    lastError ||= 'ニュースの見出しが 0件';
    return null;
  }
  const reply = await chat([{ role: 'system', content: PICK_PROMPT }, { role: 'user', content: list }], 1500);
  // 前後に説明やかこみがついていても読めるように、{ から } までを取り出す
  const a = reply.indexOf('{'), b = reply.lastIndexOf('}');
  let items;
  try {
    items = (JSON.parse(reply.slice(a, b + 1)).news || []).filter((n) => n.title && n.text).slice(0, 5);
  } catch {
    console.warn('ニュースの答えが読めません', reply);
    lastError = 'AI の答えが読めない: ' + reply.slice(0, 40);
    return null;
  }
  store.set('news', { at: Date.now(), items });
  return items;
}

const spokenText = (it) => `${it.title}。${it.text}`;

// はじめに intro を言ってから、見出しと読み上げる文を1つずつ出して読む（ニュースと豆知識）。
// 読んでいるあいだも、ボタンは押せる。おわるが押されたら false
async function readArticles(source, intro, items) {
  prefetch(spokenText(items[0]));
  await sayFace(intro);
  for (let i = 0; i < items.length; ) {
    const it = items[i];
    render(
      `<div class="top"><div class="qhead">${esc(source)}　${i + 1} / ${items.length}</div></div>` +
        `<div class="news-title">${esc(it.title)}</div><div class="news-text">${esc(it.text)}</div>` +
        '<div class="news-btns"><button data-b="next" style="background:var(--green)">つぎへ</button>' +
        '<button data-b="again" style="background:var(--blue)">もう一度</button><button data-b="quit" style="background:var(--gray)">おわる</button></div>'
    );
    if (items[i + 1]) prefetch(spokenText(items[i + 1]));
    // 読み終わってから30秒押されなければ、つぎへ進む
    const tap = waitTap();
    const b = await Promise.race([tap, say(spokenText(it)).then(() => Promise.race([tap, sleep(30000).then(() => 'next')]))]);
    cancelTap();
    stopSay();
    if (b === 'quit') return false;
    if (b !== 'again') i++;
  }
  return true;
}

async function runNews() {
  if (!hasKey()) return sayFace(NO_KEY, 'sad');
  if (navigator.onLine === false) return sayFace(OFFLINE, 'sad');
  render(`<div class="facebox">${face('think')}</div><div class="cap">${esc(LOADING)}</div>`);
  say(LOADING); // 話しているあいだに集める
  let items = null;
  lastError = '';
  try {
    items = await loadNews();
  } catch (e) {
    console.warn(e);
    if (e.status === 401) return sayFace(BAD_KEY, 'sad', lastError);
    lastError ||= String(e.message || e).slice(0, 80);
  }
  if (!items) return sayFace(NEWS_FAILED, 'sad', lastError);
  if (!items.length) return sayFace(NO_NEWS, 'neutral');
  if (!(await readArticles('NHKニュースより', INTRO, items))) return;

  // 読み終わったら、ニュースの話につなげる
  await sayFace(ENDING);
  render(
    `<div class="facebox">${face('happy')}</div>` +
      '<div class="talk-btns"><button data-b="talk" style="background:var(--green)">お話しする</button><button data-b="no" style="background:var(--gray)">おわる</button></div>'
  );
  if ((await waitTap(60000)) !== 'talk') return;
  const context = 'さきほど、次のニュースを読み上げました。この話題から会話をはじめてください。\n' + items.map((it) => `・${it.title}: ${it.text}`).join('\n');
  await runTalk(context);
}

// ---------------------------------------------------------------------------
// 健康豆知識: OpenAI に、その場で健康の豆知識を3つずつ作ってもらって読む（本体の tips.cpp と同じ）。
// 広く知られた確かな生活の工夫だけにしてもらう。薬・サプリメント・病気の診断や治療の話はしない。
// はじめに「気になることは職員さんやお医者さんに」と必ず言う。テーマはこちらで選んで渡す

const TIPS_TOPICS = [
  '水分をとること', 'ぐっすり眠る工夫', '口と歯の手入れ', 'よくかんで食べること', '足腰を守ること',
  '転ばない工夫', '手洗い・うがい', '目を休めること', '耳の健康', 'よい姿勢',
  '深呼吸', '笑うこと', '人と話すこと', '指先を使うこと', '歌うこと',
  '日の光をあびること', 'この季節の体調管理', '食事をおいしく食べる工夫', '体を温めること', 'お風呂の入り方',
];

const TIPS_PROMPT =
  'あなたは高齢者施設で、ご年配の方に健康の豆知識を話す係です。下のテーマで、健康の豆知識を1つずつ、合わせて3つ作ってください。\n' +
  '守ること:\n' +
  '- 広く知られた、確かな生活の工夫だけを書く。はっきりしないこと、新しい研究の話、くわしい数字（量・回数・時間）は書かない。\n' +
  '- 薬、サプリメント、健康食品、特定の商品、病気の診断や治療の話はしない。\n' +
  '- 不安をあおらない。前向きで、今日からできる小さなことにする。\n' +
  '- 運動や食事の話には「無理のない範囲で」「体調に合わせて」などと添える（持病のある方もいるため）。\n' +
  '- ご年配の方に耳で聞いてわかりやすい、ていねいな話し言葉（です・ます）。2〜3文、80文字くらい。むずかしい言葉やカタカナ語は使わない。見出しは12文字くらい。\n' +
  '- 「これまでに話した見出し」と同じ話はしない。\n' +
  '答えは次の JSON だけを書く: {"tips":[{"title":"見出し","text":"読み上げる文"}]}';

const toldTips = []; // 話した見出し（ページを閉じると忘れる）

// 豆知識を3つ作ってもらう。[{title, text}]、失敗したら null
async function makeTips() {
  const d = new Date();
  const user =
    `今日は${d.getMonth() + 1}月${d.getDate()}日です。\n` +
    `テーマ: ${shuffle([...TIPS_TOPICS]).slice(0, 3).join('、')}\n` +
    `これまでに話した見出し: ${toldTips.join('、') || 'なし'}\n` +
    `相談をすすめるときは「${staffName()}」や「${doctorName()}」と呼ぶ。`;
  const reply = await chat([{ role: 'system', content: TIPS_PROMPT }, { role: 'user', content: user }], 1000);
  // 前後に説明やかこみがついていても読めるように、{ から } までを取り出す
  const a = reply.indexOf('{'), b = reply.lastIndexOf('}');
  try {
    const tips = (JSON.parse(reply.slice(a, b + 1)).tips || []).filter((t) => t.title && t.text).slice(0, 3);
    toldTips.push(...tips.map((t) => t.title));
    toldTips.splice(0, Math.max(0, toldTips.length - 15));
    return tips.length ? tips : null;
  } catch {
    console.warn('豆知識の答えが読めません', reply);
    lastError = 'AI の答えが読めない: ' + reply.slice(0, 40);
    return null;
  }
}

async function runTips() {
  if (!hasKey()) return sayFace(NO_KEY, 'sad');
  if (navigator.onLine === false) return sayFace(OFFLINE, 'sad');
  for (let first = true; ; first = false) {
    // 「考えますね」と言っているあいだに作ってもらう
    const making = first ? TIPS_MAKING : TIPS_MAKING_MORE;
    render(`<div class="facebox">${face('think')}</div><div class="cap">${esc(making)}</div>`);
    say(making);
    let tips = null;
    lastError = '';
    try {
      tips = await makeTips();
    } catch (e) {
      console.warn(e);
    }
    if (!tips) return sayFace(TIPS_FAILED, 'sad', lastError);
    if (!(await readArticles('健康豆知識', first ? TIPS_INTRO : TIPS_INTRO_MORE, tips))) return;

    await sayFace(TIPS_MORE_Q);
    render(
      `<div class="facebox">${face('happy')}</div>` +
        '<div class="talk-btns"><button data-b="more" style="background:var(--green)">もっと聞く</button><button data-b="no" style="background:var(--gray)">おわる</button></div>'
    );
    if ((await waitTap(60000)) !== 'more') return;
  }
}

// ---------------------------------------------------------------------------
// 脳トレ: どれも3つから選ぶ。急がせない（時間の制限なし）。まちがえても1回はやり直せて、2回目は答えをやさしく教える

const IDLE_MS = 3 * 60 * 1000; // 3分さわらなければ、おわる

function qHtml(title, idx, n, q, state) {
  return (
    `<div class="top"><div class="qhead">${esc(title)}　${idx + 1} / ${n}</div><button class="back" data-b="back">おわる</button></div>` +
    `<button class="qtext" data-b="again">${esc(noSpaces(q.shown))}</button>` +
    `<div class="opts">${q.opts.map((o, i) => `<button data-b="${i}" class="choice${state[i] ? ' ' + state[i] : ''}">${esc(o)}</button>`).join('')}</div>`
  );
}

// 1問出す。1回目で正解: 1 / やり直して正解: 2 / わからなかった: 0 / おわる: -1
async function ask(title, idx, n, q) {
  const state = ['', '', ''];
  const draw = () => render(qHtml(title, idx, n, q, state));
  draw();
  say(q.spoken); // 読んでいるあいだも、答えは押せる
  let misses = 0;
  for (;;) {
    const b = await waitTap(IDLE_MS);
    if (b === null || b === 'back') {
      stopSay();
      return -1;
    }
    if (b === 'again') {
      say(q.spoken);
      continue;
    }
    const i = +b;
    if (state[i] === 'wrong') continue;
    stopSay();
    if (i === q.correct) {
      state[i] = 'hint';
      draw();
      sfx.chime();
      await say(pick(PRAISES));
      if (q.reveal) await say(q.reveal);
      return misses ? 2 : 1;
    }
    state[i] = 'wrong';
    sfx.soft();
    if (++misses < 2) {
      draw();
      await say(TRY_AGAIN);
      continue;
    }
    // 2回目も ちがったら、答えを光らせて教える
    state[q.correct] = 'hint';
    draw();
    await say(ANSWER_IS);
    await say(q.reveal || q.opts[q.correct]);
    await sleep(800);
    return 0;
  }
}

// 正解を入れて、選択肢を3つにまぜる
function makeQ(shown, spoken, ans, w1, w2, reveal = '') {
  const opts = shuffle([ans, w1, w2]);
  return { shown, spoken, opts, correct: opts.indexOf(ans), reveal };
}

// 問題をいくつか出して、さいごに何問正解したかを伝える
async function runQuiz(title, intro, qs) {
  qs.slice(0, 2).forEach((q) => prefetch(q.spoken));
  if (intro) await sayFace(intro);
  let ok = 0;
  for (let i = 0; i < qs.length; i++) {
    if (qs[i + 1]) prefetch(qs[i + 1].spoken);
    if (qs[i].reveal) prefetch(qs[i].reveal);
    const r = await ask(title, i, qs.length, qs[i]);
    if (r < 0) return;
    ok += r > 0;
  }
  sfx.fanfare();
  await sayFace(score(ok, qs.length));
}

function runMath() {
  const qs = [];
  for (let i = 0; i < 5; i++) {
    let a, b, ans, shown, spoken;
    if (Math.random() < 0.5) {
      a = rand(1, 9), b = rand(1, 9), ans = a + b;
      shown = `${a} ＋ ${b} ＝ ？`;
      spoken = `${a} たす ${b} は いくつでしょう？`;
    } else {
      a = rand(10, 18), b = rand(1, 9), ans = a - b;
      shown = `${a} － ${b} ＝ ？`;
      spoken = `${a} ひく ${b} は いくつでしょう？`;
    }
    // まちがいの選択肢は、答えに近い数
    const near = shuffle([-3, -2, -1, 1, 2, 3].map((d) => ans + d).filter((v) => v >= 0));
    qs.push(makeQ(shown, spoken, String(ans), String(near[0]), String(near[1])));
  }
  return runQuiz('けいさん', MATH_INTRO, qs);
}

function runProverb() {
  const o = shuffle([...PROVERBS]);
  const qs = [];
  for (let i = 0; i < 5; i++) {
    const [head, tail] = o[i];
    // まちがいの選択肢は、ほかのことわざの続き
    qs.push(makeQ(`${head}…`, `${head}… 続きは どれでしょう？`, tail, o[5 + i * 2][1], o[6 + i * 2][1], `${head}、${tail}。`));
  }
  return runQuiz('ことわざ', PROVERB_INTRO, qs);
}

function runSeason() {
  const qs = shuffle([...SEASONS]).slice(0, 5).map(([q, ans, w1, w2]) => makeQ(q, q, ans, w1, w2));
  return runQuiz('季節の クイズ', SEASON_INTRO, qs);
}

// 3つの言葉を覚えてもらい、1つずつ「さっきあったのはどれ？」と聞く
async function runMemory() {
  const o = shuffle([...WORDS]);
  o.slice(0, 3).forEach(prefetch);
  await sayFace(MEMORY_INTRO);
  const draw = (upto, button) =>
    render(
      `<div class="top"><div class="qhead">${REMEMBER_SHOWN}</div><button class="back" data-b="back">おわる</button></div>` +
        `<button class="words" data-b="again">${o.slice(0, upto + 1).map((w) => `<span>${esc(w)}</span>`).join('')}</button>` +
        (button ? '<button class="donebtn" data-b="ready">覚えました</button>' : '')
    );
  for (;;) {
    draw(-1, false);
    await say(REMEMBER);
    for (let i = 0; i < 3; i++) {
      draw(i, false);
      await say(o[i]);
      await sleep(600);
    }
    draw(2, true);
    // 「覚えました」を押すまで出しておく。言葉のところをさわると、もう一度読む
    const b = await waitTap(IDLE_MS);
    if (b === null || b === 'back') return;
    if (b === 'ready') break;
  }
  // 3問。正解は覚えた言葉、ほかの2つは出ていない言葉
  const qs = [0, 1, 2].map((i) => makeQ(WHICH_SEEN, WHICH_SEEN, o[i], o[3 + i * 2], o[4 + i * 2]));
  return runQuiz('おぼえて 思い出す', '', qs);
}

const BRAIN_GAMES = [
  { name: 'けいさん', color: 'var(--blue)', run: runMath },
  { name: 'ことわざ', color: 'var(--green)', run: runProverb },
  { name: '季節の クイズ', color: 'var(--orange)', run: runSeason },
  { name: 'おぼえて 思い出す', color: 'var(--purple)', run: runMemory },
];

async function runBrain() {
  let greet = true;
  for (;;) {
    render(
      '<div class="top"><div class="qhead big">脳トレ</div><button class="back" data-b="back">おわる</button></div>' +
        `<div class="menu">${BRAIN_GAMES.map((g, i) => `<button data-b="${i}" style="background:${g.color}">${g.name}</button>`).join('')}</div>`
    );
    if (greet) say(WHICH);
    greet = false;
    const b = await waitTap(IDLE_MS);
    stopSay();
    if (b === null || b === 'back') return;
    await BRAIN_GAMES[+b].run();
    stopSay();
  }
}

// ---------------------------------------------------------------------------
// 設定（ホームの左上の歯車を3秒長押しする。職員さん用）

// キーで OpenAI を使えるか確かめる。OpenAI はエラーのときブラウザに中身を見せないので、
// 「鍵がちがう」「残高が無い」「つながらない」は見分けられない。使えたかどうかだけ
async function keyWorks(key) {
  const ctl = new AbortController();
  const tm = setTimeout(() => ctl.abort(), 15000);
  try {
    return (await fetch('https://api.openai.com/v1/models', { headers: { Authorization: 'Bearer ' + key }, signal: ctl.signal })).ok;
  } catch {
    return false;
  } finally {
    clearTimeout(tm);
  }
}

// キーを使わずに、OpenAI まで届くか確かめる（中身は読めないが、届けば成功になる）
async function openaiReachable() {
  try {
    await fetch('https://api.openai.com/v1/models', { mode: 'no-cors', cache: 'no-store' });
    return true;
  } catch {
    return false;
  }
}

// キーを見比べられるように、長さと はじめ・おわりだけ出す（ぜんぶは出さない）
const keyHint = (k) => `${k.length}文字（${k.slice(0, 8)}…${k.slice(-4)}）`;

async function runSettings() {
  const draft = { ...cfg };
  let warn = '';
  for (;;) {
    const voiceOpts = jaVoices.map((v) => `<option value="${esc(v.name)}"${v.name === (pickVoice() || {}).name ? ' selected' : ''}>${esc(v.name)}</option>`).join('');
    render(
      // 「ほぞん」「やめる」は上にも置く（スクロールしなくても押せるように）
      '<div class="top"><div class="qhead">せってい</div><button class="back" data-b="save" style="background:var(--green)">ほぞん</button><button class="back" data-b="back">やめる</button></div>' +
        `<div class="settings"><p class="note">職員さん用　版 ${VERSION}</p>${warn ? `<p class="warn">${esc(warn)}</p>` : ''}
          <label for="staff">相談する人（ふだん）</label>
          <input id="staff" type="text" autocomplete="off" value="${esc(draft.staff)}" placeholder="職員さん">
          <label for="doctor">相談する人（体のこと）</label>
          <input id="doctor" type="text" autocomplete="off" value="${esc(draft.doctor)}" placeholder="お医者さん">
          <p class="note">名前を入れると、「職員さんに 知らせてください」などの「職員さん」「お医者さん」が その名前になります（例: ○○さん）。空なら そのままです。名前は この端末の中にだけ保存されます。</p>
          <label for="key">OpenAI の APIキー</label>
          <input id="key" type="password" autocomplete="off" autocapitalize="off" spellcheck="false" value="${esc(draft.apiKey)}" placeholder="sk-...">
          <p class="note">「おはなし」と AI の声に使います。キーは この端末の中にだけ保存され、ほかには送りません（OpenAI に使うときを除く）。
          この端末を使える人は キーを使えるので、端末の管理に気をつけてください。キーが無くても、脳トレは使えます。<br>
          お話しの声と内容は OpenAI に送られます。施設で使うときは、使う方やご家族の同意をとってください。</p>
          <label>声</label>
          <div class="seg"><button data-b="ai1" class="${draft.aiVoice ? 'on' : ''}">AI の声</button><button data-b="ai0" class="${draft.aiVoice ? '' : 'on'}">端末の声</button></div>
          <p class="note">AI の声は本体と同じ声です（キーが必要）。作った声は この端末に保存して、次からは すぐ話します。</p>
          <label for="rate">端末の声の はやさ</label>
          <input id="rate" type="range" min="0.6" max="1.3" step="0.05" value="${draft.rate}">
          <label for="voice">端末の声の しゅるい</label>
          <select id="voice">${voiceOpts || '<option>（日本語の声が見つかりません）</option>'}</select>
          <p class="note">声が小さいときは、iPhone の横の音量ボタンで大きくしてください。マナーモード（消音）だと鳴らないことがあります。</p>
          <div class="row"><button data-b="test" style="background:var(--teal)">声を ためす</button></div>
          <div class="row"><button data-b="save" style="background:var(--green)">ほぞん</button><button data-b="back" style="background:var(--gray)">やめる</button></div>
        </div>`,
      'scroll'
    );
    const read = () => {
      draft.apiKey = document.getElementById('key').value.replace(/\s+/g, ''); // 貼り付けで入った空白や改行を取る
      draft.staff = document.getElementById('staff').value.trim();
      draft.doctor = document.getElementById('doctor').value.trim();
      draft.rate = +document.getElementById('rate').value;
      if (jaVoices.length) draft.voice = document.getElementById('voice').value;
    };
    const b = await waitTap();
    if (b === 'back' || b === null) return;
    read();
    if (b === 'ai1' || b === 'ai0') draft.aiVoice = b === 'ai1';
    else if (b === 'test') {
      const keep = { ...cfg };
      Object.assign(cfg, draft);
      await say(VOICE_TEST);
      Object.assign(cfg, keep);
    } else if (b === 'save') {
      Object.assign(cfg, draft);
      saveCfg();
      // 保存はする。使えないキーなら、ここに残って知らせる
      if (draft.apiKey) {
        render(`<div class="facebox">${face('think', false)}</div><div class="cap">キーを 確かめています…</div>`);
        if (/[^\x21-\x7e]/.test(draft.apiKey)) {
          warn = 'キーに 全角の文字などが まじっています。キーを もう一度 貼り付けてください。';
          continue;
        }
        if (!(await keyWorks(draft.apiKey))) {
          warn = (await openaiReachable())
            ? 'このキーでは OpenAI を使えませんでした。OpenAI までは届いているので、キーの まちがい（一部が欠けている など）、使えなくなったキー、OpenAI の残高不足のどれかです。'
            : 'OpenAI に届きませんでした。インターネットに つながっていないか、Wi-Fi のフィルター・コンテンツブロッカー・iCloud プライベートリレーなどで止められています。';
          warn += `\n入れたキー: ${keyHint(draft.apiKey)}`;
          continue;
        }
      }
      warmVoices();
      return;
    }
  }
}

// ---------------------------------------------------------------------------
// ホーム: 上に今日の日づけと時刻、まん中にスタックチャンの顔、下に大きな「おはなし」「ニュース」「脳トレ」「健康」（健康豆知識）ボタン。
// 顔をさわると、使い方を話す

const dateText = (d) => `${d.getMonth() + 1}月${d.getDate()}日(${WDAY[d.getDay()]})`;
const clockText = (d) => `${d.getHours()}:${String(d.getMinutes()).padStart(2, '0')}`;

function homeHtml() {
  const d = new Date();
  return (
    `<div class="home-top"><svg class="gear" id="gear" viewBox="0 0 48 48" aria-label="せってい（3秒 長押し）">${gearSvg(0)}</svg>` +
    `<span id="date">${dateText(d)}</span><span id="clock">${clockText(d)}</span></div>` +
    `<div class="facebox" data-b="face"><svg class="face live" id="homeface" data-expr="neutral" viewBox="50 28 220 136">${faceInner('neutral')}</svg></div>` +
    '<div class="home-btns"><button data-b="talk" style="background:var(--blue)">おはなし</button><button data-b="news" style="background:var(--orange)">ニュース</button>' +
    '<button data-b="brain" style="background:var(--green)">脳トレ</button><button data-b="tips" style="background:var(--purple)">健康</button></div>'
  );
}
function gearSvg(progress) {
  let s = '';
  for (let k = 0; k < 8; k++) {
    const a = (k * 45 * Math.PI) / 180;
    s += `<circle cx="${24 + Math.cos(a) * 11}" cy="${24 + Math.sin(a) * 11}" r="4" fill="#777"/>`;
  }
  s += '<circle cx="24" cy="24" r="10" fill="#777"/><circle cx="24" cy="24" r="4" fill="#000"/>';
  // 長押しの進み具合を出す黄色い輪（長さは gearRing で変える）
  s += `<circle class="ring" cx="24" cy="24" r="20" fill="none" stroke="#ffe600" stroke-width="4" stroke-dasharray="${gearDash(progress)}" transform="rotate(-90 24 24)"/>`;
  return s;
}
const gearDash = (progress) => `${2 * Math.PI * 20 * progress} ${2 * Math.PI * 20}`;

// 歯車を3秒長押しすると設定（たまたま開かないように）
function watchGear() {
  const g = document.getElementById('gear');
  if (!g) return;
  // 絵は描き直さず、輪の長さだけ変える（描き直すと、指を離した知らせが消えた絵にとどいて、
  // 歯車にとどかず、離しても止まらなかった）
  const ring = g.querySelector('.ring');
  let t0 = 0, timer = null;
  const stop = () => {
    clearInterval(timer);
    timer = null;
    ring.setAttribute('stroke-dasharray', gearDash(0));
  };
  g.addEventListener('pointerdown', (e) => {
    e.preventDefault();
    try {
      g.setPointerCapture(e.pointerId); // 指を離した知らせが、かならず歯車にとどくように
    } catch {}
    clearInterval(timer);
    t0 = Date.now();
    timer = setInterval(() => {
      const p = Math.min(1, (Date.now() - t0) / 3000);
      ring.setAttribute('stroke-dasharray', gearDash(p));
      if (p >= 1) {
        stop();
        if (tapResolver) {
          const r = tapResolver;
          tapResolver = null;
          r('settings');
        }
      }
    }, 50);
  });
  for (const ev of ['pointerup', 'pointercancel', 'pointerleave']) g.addEventListener(ev, stop);
}

// まばたきと時計
let homeTimer = null;
function startHomeTimers() {
  clearTimeout(homeTimer);
  let next = Date.now() + 3000 + Math.random() * 3000;
  const loop = () => {
    homeTimer = setTimeout(() => {
      const f = document.getElementById('homeface');
      if (!f) return;
      const d = new Date();
      document.getElementById('date').textContent = dateText(d);
      document.getElementById('clock').textContent = clockText(d);
      if (Date.now() >= next && !mouthTimer) {
        f.innerHTML = faceInner('neutral', 0, true);
        setTimeout(() => {
          if (!mouthTimer && document.getElementById('homeface') === f) f.innerHTML = faceInner('neutral');
        }, 150);
        next = Date.now() + 3000 + Math.random() * 3000;
      }
      loop();
    }, 250);
  };
  loop();
}

async function home() {
  let greet = true;
  for (;;) {
    render(homeHtml());
    watchGear();
    startHomeTimers();
    if (greet) say(HOW_TO); // あいさつのあいだも、ボタンは押せる
    greet = false;
    const b = await waitTap();
    clearTimeout(homeTimer);
    if (b === 'face') {
      const f = document.getElementById('homeface');
      f.dataset.expr = 'happy';
      f.innerHTML = faceInner('happy');
      await say(HOW_TO);
    } else if (b === 'talk') {
      stopSay();
      await runTalk();
    } else if (b === 'news') {
      stopSay();
      await runNews();
    } else if (b === 'tips') {
      stopSay();
      await runTips();
    } else if (b === 'brain') {
      stopSay();
      await runBrain();
    } else if (b === 'settings') {
      stopSay();
      await runSettings();
    }
    stopSay();
  }
}

// 決まったせりふの AI の声を、使う前に作っておく（1つずつ。失敗したらやめる）
let warming = false;
async function warmVoices() {
  if (warming || !useAiVoice()) return;
  warming = true;
  try {
    for (const p of PHRASES) await aiVoiceData(people(p));
  } catch (e) {
    console.warn(e);
  }
  warming = false;
}

// 画面が消えないようにする（使える端末だけ）
async function keepAwake() {
  try {
    if ('wakeLock' in navigator && document.visibilityState === 'visible') await navigator.wakeLock.request('screen');
  } catch {}
}
document.addEventListener('visibilitychange', () => {
  if (document.visibilityState !== 'visible') return;
  keepAwake();
  if (document.getElementById('homeface')) checkUpdate(); // ホームにいるときだけ（使っている途中では読み込み直さない）
});

// この版の番号（index.html が app.js?v=… で読み込む。tools/publish_ohanashi.sh が付ける）
const VERSION = ((document.currentScript && document.currentScript.src.match(/[?&]v=([0-9a-f]+)/)) || [])[1] || '?';

// 新しい版が出ていたら読み込み直す（iPhone は前のページをしばらく覚えているため）。
// 覚えているページを使わないよう、URL を変えて開き直す。同じ版へは1回だけ
async function checkUpdate() {
  try {
    const html = await (await fetch('./?check=' + Date.now(), { cache: 'no-store' })).text();
    const v = (html.match(/app\.js\?v=([0-9a-f]+)/) || [])[1];
    if (v && v !== VERSION && sessionStorage.getItem('ohanashi.reloaded') !== v) {
      sessionStorage.setItem('ohanashi.reloaded', v);
      location.replace('./?v=' + v);
    }
  } catch {}
}

// 音を出すには、さいしょに一度さわってもらう必要がある（iPhone のきまり）
async function start() {
  checkUpdate();
  render(
    `<div class="start">${face('happy', false)}<button id="start">はじめる</button><p class="note">音が出ます。音量を上げてください。</p></div>`
  );
  // iPhone は「さわって はなした」とき（click）でないと音を出させてくれない
  await new Promise((res) => document.getElementById('start').addEventListener('click', res, { once: true }));
  try {
    if (navigator.audioSession) navigator.audioSession.type = 'playback'; // マナーモードでも音を出す（対応している端末だけ）
  } catch {}
  audioCtx();
  tone(1, 0, 0.01, 'sine', 0.0002);
  if ('speechSynthesis' in window) speechSynthesis.speak(new SpeechSynthesisUtterance(' '));
  loadVoices();
  keepAwake();
  warmVoices();
  home();
}

start();
