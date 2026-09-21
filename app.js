import { maleQuestions, femaleQuestions, characters, routeCharacterOrder, scoreAnswers, submissionEndpoint, buildSubmissionPayload } from './quiz-data.js';
import { downloadCollectorCard } from './card-export.js';

const CARD_ART = {
  '朴珍珠': { image: 'art/01-piao-zhenzhu.webp', serial: 'PG-001 / 006' },
  '劉憲永': { image: 'art/02-liu-xianyong.webp?v=20260922-head3', serial: 'PG-002 / 006' },
  '劉明朗': { image: 'art/03-liu-minglang.webp', serial: 'PG-003 / 006' },
  '鄭宰賀': { image: 'art/04-zheng-zaihe.webp', serial: 'PG-004 / 006' },
  '鄭卓英': { image: 'art/05-zheng-zhuoying.webp', serial: 'PG-005 / 006' },
  '崔昭賢': { image: 'art/06-cui-zhaoxian.webp', serial: 'PG-006 / 006' },
};
const freshState = () => ({ stage: 'home', playerName: '', playTime: '', route: null, answers: [], index: 0, results: [], message: '', submission: 'idle', submissionText: '' });
let state = freshState();
let musicOn = false;
let saveBusy = false;
let toastTimer;
let submissionController;
const main = document.querySelector('#main');
const dialog = document.querySelector('#art-dialog');
const dialogContent = document.querySelector('#dialog-content');
const audio = document.querySelector('#soundtrack');
const escapeHTML = value => String(value ?? '').replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;').replaceAll(String.fromCharCode(34), '&quot;').replaceAll("'", '&#39;');
const graphemes = value => typeof Intl.Segmenter === 'function' ? Array.from(new Intl.Segmenter('zh-Hant', { granularity: 'grapheme' }).segment(value), item => item.segment) : Array.from(value);
const clean = value => String(value ?? '').normalize('NFC').replace(/[\u0000-\u001f\u007f-\u009f\u200b\u200e\u200f\u202a-\u202e\u2060\u2066-\u2069\ufeff]/g, ' ').replace(/\s+/gu, ' ').trim();
const profileName = () => state.playerName || '溫室訪客';
const questions = () => state.route === 'male' ? maleQuestions : femaleQuestions;
const arrow = `<span class='arrow' aria-hidden='true'>⟶</span>`;

function steps(active) {
  return `<div class='steps' aria-label='測驗步驟'>${['留名', '選路', '作答', '收藏'].map((text, index) => `${index ? '<i aria-hidden=true></i>' : ''}<span class='${index === active ? 'active' : ''}' ${index === active ? "aria-current='step'" : ''}>${String(index + 1).padStart(2, '0')} ${text}</span>`).join('')}</div>`;
}
function topbar(active, action = 'back') {
  return `<div class='stage-top'><button class='back' data-action='${action}'><span aria-hidden='true'>←</span> ${action === 'home' ? '回到入口' : '上一步'}</button>${steps(active)}</div>`;
}
function homeView() {
  return `<div class='view-enter'><section class='hero' aria-labelledby='page-title'>
    <div class='hero-copy'><p class='eyebrow'><span class='diamond' aria-hidden='true'></span>BGLARP · 角色收藏心測</p>
      <h1 id='page-title' tabindex='-1'>塑料溫室</h1><p class='hero-en'>PLASTIC GREENHOUSE</p>
      <h2 class='hero-subtitle'>在光與雨之間，<br>遇見與你共鳴的角色。</h2>
      <p class='hero-description'>沿著心裡的答案，走進六個不同的故事。<br>測驗結束，留下一張寫有你名字的收藏卡。</p>
      <div class='hero-actions'><button class='primary' data-action='start'>走進溫室 ${arrow}</button><button class='text-button' data-action='gallery'>先看看收藏卡</button></div>
      <p class='hero-meta'><span>六位角色</span><span>約 3 分鐘</span><span>專屬姓名卡</span></p>
    </div>
    <div class='card-fan' aria-label='新版角色收藏卡'>
      <img class='fan-card fan-left' src='${CARD_ART['劉憲永'].image}' alt='劉憲永收藏卡' width='1049' height='1499'>
      <img class='fan-card fan-right' src='${CARD_ART['崔昭賢'].image}' alt='崔昭賢，鏡內外兩位女性的收藏卡' width='1049' height='1499'>
      <img class='fan-card fan-main' src='${CARD_ART['朴珍珠'].image}' alt='朴珍珠，雨後溫室收藏卡' width='1049' height='1499' fetchpriority='high'>
      <p class='fan-caption'>每一次相遇，都值得收藏</p>
    </div>
  </section><div class='visit-intro'><span class='small-rule' aria-hidden='true'></span><p>選擇沒有標準答案。<br>讓你的偏好，帶你找到故事裡的位置。</p><span class='small-rule' aria-hidden='true'></span></div></div>`;
}
function infoView() {
  return `<section class='stage view-enter'>${topbar(0, 'home')}<div class='panel info-layout'><div class='info-art'><p>這一張收藏，<br>以你的名字落款。</p></div>
    <form class='info-form' id='visitor-form'><p class='eyebrow'>YOUR NAME, YOUR STORY</p><h1 id='page-title' tabindex='-1'>留下你的名字</h1><p class='support-copy'>用你喜歡的稱呼，為這次相遇留下記號。</p>
      <label class='field' for='player-name'><span class='field-label'>玩家姓名・暱稱 <span>PLAYER NAME</span></span><input id='player-name' name='playerName' value='${escapeHTML(state.playerName)}' autocomplete='nickname' placeholder='例如：小夏' required maxlength='512' aria-describedby='name-help name-error'><small id='name-help'>最多 24 個字，會印在你的專屬收藏卡上。</small></label>
      <label class='field' for='play-time'><span class='field-label'>遊玩時間・選填 <span>PLAY TIME</span></span><input id='play-time' name='playTime' value='${escapeHTML(state.playTime)}' placeholder='例如：9/28 晚上 7 點' maxlength='80' autocomplete='off'></label>
      <p id='name-error' class='field-error' role='alert'></p><button type='submit' class='primary wide'>選擇我的路線 ${arrow}</button>
      <p class='fine-print'>姓名用於收藏卡；完成後，可自行選擇是否把結果傳給主持人。</p>
    </form></div></section>`;
}
function routeView() {
  return `<section class='stage view-enter'>${topbar(1)}<div class='route-intro'><p class='eyebrow'>CHOOSE YOUR PATH</p><h1 id='page-title' tabindex='-1'>想走進哪一種故事？</h1><p class='support-copy'>選擇想體驗的角色路線，依自己的偏好作答。</p></div>
    <div class='route-grid'>${[['male', '男角路線', '劉憲永', maleQuestions], ['female', '女角路線', '朴珍珠', femaleQuestions]].map(([route, label, name, list]) => `<button class='panel route-card' data-action='route' data-route='${route}' aria-label='選擇${label}'><div class='route-art'><img src='${CARD_ART[name].image}' alt='' width='1049' height='1499'></div><div class='route-copy'><p class='eyebrow'>${route === 'male' ? 'PATH I' : 'PATH II'} · ${list.length} QUESTIONS</p><h2>${label}</h2><p>${routeCharacterOrder[route].map(escapeHTML).join('<br>')}</p><span class='route-next'>開始這段旅程 ${arrow}</span></div></button>`).join('')}</div></section>`;
}
function quizView() {
  const list = questions();
  const question = list[state.index];
  const selected = state.answers[state.index];
  const progress = Math.round(state.index / list.length * 100);
  const final = state.index === list.length - 1;
  return `<section class='stage view-enter'>${topbar(2)}<div class='quiz-layout'><aside class='quiz-aside'><p class='eyebrow'>PLASTIC GREENHOUSE</p><h2>慢慢選，<br>聽見心裡的答案。</h2><p class='aside-quote'>這裡沒有對錯，<br>只有更靠近你的選擇。</p><div class='progress-block'><div class='progress-caption'><span>${state.route === 'male' ? '男角' : '女角'}路線</span><span>${String(state.index + 1).padStart(2, '0')} / ${String(list.length).padStart(2, '0')}</span></div><div class='progress-track' role='progressbar' aria-label='作答進度' aria-valuenow='${state.index}' aria-valuemin='0' aria-valuemax='${list.length}'><div class='progress-fill' style='width:${progress}%'></div></div></div></aside>
    <div class='panel question-panel'><div class='question-meta'><span>QUESTION ${String(state.index + 1).padStart(2, '0')}</span><span>選擇最貼近你的答案</span></div><h1 id='page-title' tabindex='-1'>${escapeHTML(question.question)}</h1>
      <div class='answer-options' role='group' aria-labelledby='page-title'>${question.options.map((option, index) => `<button class='answer' data-action='answer' data-option='${index}' aria-pressed='${selected === index}'><span class='answer-no'>${String(index + 1).padStart(2, '0')}</span><span class='answer-text'>${escapeHTML(option.text)}</span><span class='answer-mark' aria-hidden='true'>${selected === index ? '✓' : ''}</span></button>`).join('')}</div>
      <div class='question-footer'><button class='text-button' data-action='back'>${state.index ? '返回上一題' : '重選路線'}</button><button class='primary' data-action='next' ${Number.isInteger(selected) ? '' : 'disabled'}>${final ? '查看我的收藏卡' : '下一題'} ${arrow}</button></div>
    </div></div></section>`;
}
function personalCard(name, personalized = true) {
  const art = CARD_ART[name];
  const length = graphemes(profileName()).length;
  const size = length > 12 ? 18 : length > 8 ? 22 : 26;
  return `<figure class='personal-card'><img src='${art.image}' alt='${escapeHTML(name)}完整角色收藏卡' width='1049' height='1499'>${personalized ? `<figcaption class='owner-plaque'><p class='owner-label'><b>專屬收藏</b>COLLECTED BY</p><p class='owner-name' style='--name-size:${size}px'>${escapeHTML(profileName())}</p><p class='owner-meta'>${escapeHTML(name)} · ${art.serial}${state.playTime ? `<span>${escapeHTML(state.playTime)}</span>` : ''}</p></figcaption>` : ''}</figure>`;
}
function resultView() {
  const first = state.results[0];
  const art = CARD_ART[first.name];
  return `<section class='result-stage view-enter'><div class='result-heading'><p class='eyebrow'>A STORY WITH YOUR NAME</p><h1 id='page-title' tabindex='-1'>${escapeHTML(profileName())}<span>的溫室收藏</span></h1><p>這一次，你的選擇映出了這個角色的模樣。</p></div><div class='result-layout'>
    <div class='collection-column'>${personalCard(first.name)}<div class='card-save'><button class='primary' data-action='download' data-name='${escapeHTML(first.name)}'>儲存我的姓名卡 <span aria-hidden='true'>↓</span></button><button class='secondary' data-action='preview' data-name='${escapeHTML(first.name)}'>放大欣賞</button></div><p class='save-note'>完整卡面與姓名落款，一起收藏。<br>也可以把這張卡傳給同行的朋友。</p></div>
    <div class='result-detail'><p class='match-label'>與你最有共鳴的角色</p><div class='match-title'><div><h2>${escapeHTML(first.name)}</h2><span class='match-serial'>${art.serial}</span></div><div class='match-percentage'><strong>${first.percentage}<span style='font-size:.5em'>%</span></strong><small>偏好占比</small></div></div>
      <p class='character-description'>${escapeHTML(characters[first.name].description)}</p>
      <section class='result-ranks' aria-labelledby='ranks-title'><h3 class='section-label' id='ranks-title'>你的三種共鳴 <span>YOUR REFLECTIONS</span></h3>${state.results.map(item => `<button class='rank-item' data-action='preview' data-name='${escapeHTML(item.name)}' aria-label='欣賞${escapeHTML(item.name)}收藏卡，偏好占比${item.percentage}%'><img src='${CARD_ART[item.name].image}' alt='' width='1049' height='1499' loading='lazy'><span><span class='rank-name'>${escapeHTML(item.name)}</span><span class='rank-bar'><i style='--percent:${item.percentage}%'></i></span></span><span class='rank-score'>${item.percentage}%</span></button>`).join('')}<p class='fine-print'>依本次選擇計算，供選角參考。點選角色可欣賞完整卡面。</p></section>
      <form class='submission' id='submission-form'><h3>把心裡的話，留給主持人</h3><p class='support-copy'>有特別在意的偏好、雷點，或想補充的事，都可以寫在這裡。</p><label class='field' for='player-message'><span class='field-label'>想補充的話・選填 <span>A NOTE FOR YOUR GM</span></span><textarea id='player-message' name='message' placeholder='例如：比較重視友情線，希望能多一點情感互動。' maxlength='1500' rows='3' ${state.submission === 'sent' ? 'disabled' : ''}>${escapeHTML(state.message)}</textarea></label><button class='primary' type='submit' ${state.submission === 'sending' || state.submission === 'sent' ? 'disabled' : ''}>${state.submission === 'sent' ? '已傳送給主持人' : state.submission === 'sending' ? '正在傳送…' : '傳送結果給主持人'}</button><p class='fine-print'>按下傳送，才會送出姓名、遊玩時間、配對結果與補充內容。</p><p class='submission-status ${state.submission === 'error' ? 'error' : ''}' role='status'>${escapeHTML(state.submissionText)}</p></form>
    </div></div><div class='result-bottom'><button class='text-button' data-action='restart'>再測一次</button><a href='https://www.bglarp.com/scripts/${encodeURIComponent('塑料溫室')}' target='_blank' rel='noopener noreferrer'>查看劇本介紹 ↗</a></div></section>`;
}
function render(focus = true) {
  const views = { home: homeView, info: infoView, route: routeView, quiz: quizView, result: resultView };
  main.innerHTML = views[state.stage]();
  document.body.dataset.stage = state.stage;
  if (focus) {
    window.scrollTo({ top: 0, behavior: 'instant' });
    document.querySelector('#page-title')?.focus({ preventScroll: true });
  }
}
function navigate(stage) { state.stage = stage; render(); }
function goBack() {
  if (state.stage === 'info') navigate('home');
  else if (state.stage === 'route') navigate('info');
  else if (state.stage === 'quiz' && state.index > 0) { state.index--; render(); }
  else if (state.stage === 'quiz') navigate('route');
}
function toast(message) {
  const element = document.querySelector('#toast');
  clearTimeout(toastTimer); element.textContent = message; element.classList.add('visible');
  toastTimer = setTimeout(() => element.classList.remove('visible'), 4200);
}
async function toggleMusic() {
  if (musicOn) { audio.pause(); musicOn = false; }
  else {
    try { audio.volume = .25; await audio.play(); musicOn = true; }
    catch { toast('目前無法播放音樂，仍可繼續測驗。'); return; }
  }
  document.querySelector('#sound-toggle').setAttribute('aria-pressed', String(musicOn));
  document.querySelector('#sound-label').textContent = musicOn ? '音樂開' : '音樂關';
}
function showDialog() {
  if (!dialog.open) { dialog.showModal(); document.body.style.overflow = 'hidden'; }
  dialog.querySelector('.dialog-shell').scrollTop = 0;
}
function showGallery() {
  dialogContent.innerHTML = `<div class='dialog-heading'><p class='eyebrow'>SIX STORIES, ONE COLLECTION</p><h2 id='dialog-title'>溫室裡的六次相遇</h2><p>點選卡片，放大欣賞完整畫作。</p></div><div class='gallery-grid'>${Object.entries(CARD_ART).map(([name, art]) => `<button class='gallery-card' data-action='gallery-card' data-name='${escapeHTML(name)}'><img src='${art.image}' alt='${escapeHTML(name)}收藏卡' width='1049' height='1499' loading='lazy'><span>${escapeHTML(name)}<small>${art.serial}</small></span></button>`).join('')}</div>`;
  showDialog();
}
function previewCard(name, fromGallery = false) {
  if (!CARD_ART[name]) return;
  dialogContent.innerHTML = `<div class='dialog-heading'><p class='eyebrow'>PLASTIC GREENHOUSE</p><h2 id='dialog-title'>${escapeHTML(name)}</h2></div><div class='dialog-card'>${fromGallery ? `<button class='dialog-back' data-action='gallery'>← 回到六張收藏</button>` : ''}${personalCard(name, Boolean(state.playerName))}${state.playerName ? `<div class='dialog-actions'><button class='primary' data-action='download' data-name='${escapeHTML(name)}'>儲存這張姓名卡 <span aria-hidden='true'>↓</span></button></div>` : ''}</div>`;
  showDialog();
}
async function saveCard(name, button) {
  if (saveBusy || !CARD_ART[name]) return;
  saveBusy = true;
  const oldText = button.textContent; button.disabled = true; button.textContent = '正在製作收藏卡…';
  try {
    await downloadCollectorCard({ imageUrl: new URL(CARD_ART[name].image, window.location.href).href, playerName: profileName(), characterName: name, serial: CARD_ART[name].serial, playTime: state.playTime });
    toast('姓名卡已準備好，請查看瀏覽器的下載。');
  } catch (error) { toast(error.message || '暫時無法儲存，請稍後再試。'); }
  finally { saveBusy = false; button.disabled = false; button.textContent = oldText; }
}
function updateSubmissionUI() {
  const form = document.querySelector('#submission-form');
  if (!form) return;
  const button = form.querySelector('button');
  button.disabled = state.submission === 'sending' || state.submission === 'sent';
  button.textContent = state.submission === 'sent' ? '已傳送給主持人' : state.submission === 'sending' ? '正在傳送…' : '重新傳送結果';
  form.querySelector('textarea').disabled = state.submission === 'sent' || state.submission === 'sending';
  const status = form.querySelector('.submission-status');
  status.textContent = state.submissionText;
  status.classList.toggle('error', state.submission === 'error');
}
async function sendResults(form) {
  if (state.stage !== 'result' || ['sent', 'sending'].includes(state.submission)) return;
  const submittingState = state;
  state.message = form.elements.message.value.trim();
  state.submission = 'sending'; state.submissionText = '';
  updateSubmissionUI();
  const controller = new AbortController();
  submissionController = controller;
  const timer = setTimeout(() => controller.abort(), 20000);
  try {
    const response = await fetch(submissionEndpoint, { method: 'POST', headers: { 'Content-Type': 'text/plain;charset=utf-8' }, body: JSON.stringify(buildSubmissionPayload({ playerName: state.playerName, playTime: state.playTime, route: state.route, results: state.results, message: state.message })), signal: controller.signal });
    if (!response.ok) throw new Error('HTTP ' + response.status);
    const body = await response.text();
    if (body.trim().startsWith('{')) {
      let receipt;
      try { receipt = JSON.parse(body); } catch { /* Legacy endpoint may return plain text. */ }
      if (receipt?.status === 'error' || receipt?.success === false) throw new Error('Submission rejected');
    }
    if (state === submittingState) { state.submission = 'sent'; state.submissionText = '已送出這次的選角偏好，謝謝你的分享。'; }
  } catch {
    if (state === submittingState) { state.submission = 'error'; state.submissionText = '目前未能確認送出。你可以稍後重試，或下載姓名卡傳給主持人。'; }
  } finally { clearTimeout(timer); if (submissionController === controller) submissionController = null; if (state === submittingState) updateSubmissionUI(); }
}
function handleAction(event) {
  const button = event.target.closest('button[data-action]');
  if (!button || button.disabled) return;
  const { action, name } = button.dataset;
  if (action === 'start') navigate('info');
  else if (action === 'home') navigate('home');
  else if (action === 'back') goBack();
  else if (action === 'route') { state.route = button.dataset.route; state.answers = []; state.index = 0; navigate('quiz'); }
  else if (action === 'answer') {
    state.answers[state.index] = Number(button.dataset.option);
    main.querySelectorAll('.answer').forEach(option => {
      const selected = option === button; option.setAttribute('aria-pressed', String(selected));
      option.querySelector('.answer-mark').textContent = selected ? '✓' : '';
    });
    main.querySelector('[data-action=next]').disabled = false;
  } else if (action === 'next') {
    if (!Number.isInteger(state.answers[state.index])) return;
    if (state.index < questions().length - 1) { state.index++; render(); }
    else { state.results = scoreAnswers(state.route, state.answers); navigate('result'); }
  } else if (action === 'gallery') showGallery();
  else if (action === 'gallery-card') previewCard(name, true);
  else if (action === 'preview') previewCard(name);
  else if (action === 'download') saveCard(name, button);
  else if (action === 'restart') { submissionController?.abort(); state = freshState(); navigate('home'); }
}
main.addEventListener('click', handleAction);
dialogContent.addEventListener('click', handleAction);
main.addEventListener('submit', event => {
  event.preventDefault();
  if (event.target.id === 'visitor-form') {
    const nameInput = event.target.elements.playerName;
    const name = clean(nameInput.value);
    if (!name) { document.querySelector('#name-error').textContent = '請留下一個你喜歡的稱呼。'; nameInput.focus(); return; }
    if (graphemes(name).length > 24) { document.querySelector('#name-error').textContent = '名字最多 24 個字，請稍微縮短。'; nameInput.focus(); return; }
    state.playerName = name; state.playTime = clean(event.target.elements.playTime.value); navigate('route');
  } else if (event.target.id === 'submission-form') sendResults(event.target);
});
main.addEventListener('input', event => { if (event.target.id === 'player-message') state.message = event.target.value; });
document.querySelector('#sound-toggle').addEventListener('click', toggleMusic);
dialog.querySelector('.dialog-close').addEventListener('click', () => dialog.close());
dialog.addEventListener('click', event => { if (event.target === dialog) dialog.close(); });
dialog.addEventListener('close', () => { document.body.style.overflow = ''; });
render(false);
