/** Local-only collector-card export. No network calls except loading imageUrl. */
const CARD_WIDTH = 1050;
const SIGNATURE_HEIGHT = 282;
const MAX_NAME_GRAPHEMES = 24;
const FONT_WAIT_MS = 2500;
const IMAGE_WAIT_MS = 15000;
const SERIF = '"Noto Serif TC", "Source Han Serif TC", "Songti TC", "PMingLiU", "MingLiU", "Apple Color Emoji", "Segoe UI Emoji", serif';
const SANS = '"Noto Sans TC", "PingFang TC", "Microsoft JhengHei", sans-serif';
const INK = '#344b60';
const MUTED = '#61788a';
const SILVER = '#a8b8c3';

function cleanText(value) {
  const text = String(value ?? '').slice(0, 16000);
  const wellFormed = typeof text.toWellFormed === 'function' ? text.toWellFormed() : text;
  return wellFormed.normalize('NFC')
    .replace(/[\u0000-\u001f\u007f-\u009f\u200b\u200e\u200f\u202a-\u202e\u2060\u2066-\u2069\ufeff]/g, ' ')
    .replace(/\s+/gu, ' ').trim();
}

function graphemes(text) {
  if (typeof Intl !== 'undefined' && typeof Intl.Segmenter === 'function') {
    const segmenter = new Intl.Segmenter('zh-Hant', { granularity: 'grapheme' });
    return Array.from(segmenter.segment(text), item => item.segment);
  }
  // Keep combining marks, emoji modifiers, flags and ZWJ sequences together.
  const result = [];
  let joinNext = false;
  let regionalCount = 0;
  for (const point of Array.from(text)) {
    const regional = /[\u{1f1e6}-\u{1f1ff}]/u.test(point);
    const extension = /[\p{Mark}\uFE0E\uFE0F\u{1f3fb}-\u{1f3ff}\u{e0020}-\u{e007f}]/u.test(point);
    if (result.length && (extension || joinNext || point === '\u200d' || (regional && regionalCount % 2 === 1))) {
      result[result.length - 1] += point;
    } else {
      result.push(point);
    }
    joinNext = point === '\u200d';
    regionalCount = regional ? regionalCount + 1 : 0;
  }
  return result;
}

function limitedText(value, limit) {
  return graphemes(cleanText(value)).slice(0, limit).join('').trim();
}

function collectorName(value) {
  return limitedText(value, MAX_NAME_GRAPHEMES) || '收藏者';
}

async function waitForFonts() {
  if (!document.fonts?.ready) return;
  let timer;
  await Promise.race([
    Promise.resolve(document.fonts.ready).catch(() => undefined),
    new Promise(resolve => { timer = setTimeout(resolve, FONT_WAIT_MS); }),
  ]);
  clearTimeout(timer);
}

function loadCardImage(imageUrl) {
  return new Promise((resolve, reject) => {
    let url;
    try {
      if (!String(imageUrl ?? '').trim()) throw new Error('missing URL');
      url = new URL(String(imageUrl), document.baseURI);
      if (!['http:', 'https:', 'blob:', 'data:'].includes(url.protocol)) throw new Error('unsupported URL');
    } catch {
      reject(new Error('找不到收藏卡圖片，請重新選擇角色後再試一次。'));
      return;
    }
    const image = new Image();
    let timer;
    const finish = (error) => {
      clearTimeout(timer);
      image.onload = null;
      image.onerror = null;
      if (error) reject(error);
      else resolve(image);
    };
    image.crossOrigin = 'anonymous';
    image.decoding = 'async';
    image.onload = () => {
      if (!image.naturalWidth || !image.naturalHeight) {
        finish(new Error('收藏卡圖片內容不完整，請重新整理後再試一次。'));
      } else {
        finish();
      }
    };
    image.onerror = () => finish(new Error('收藏卡圖片載入失敗。請確認圖片網址可用；跨網站圖片需要允許 CORS 存取。'));
    timer = setTimeout(() => {
      finish(new Error('收藏卡圖片載入逾時，請確認網路連線後再試一次。'));
      image.src = '';
    }, IMAGE_WAIT_MS);
    image.src = url.href;
  });
}

function setFont(context, size, family = SERIF, weight = 400) {
  context.font = `${weight} ${size}px ${family}`;
}

function balancedNameLines(context, units) {
  let best = [units.join('')];
  let bestWidth = Infinity;
  for (let index = 1; index < units.length; index += 1) {
    const lines = [units.slice(0, index).join('').trim(), units.slice(index).join('').trim()];
    if (!lines[0] || !lines[1]) continue;
    const width = Math.max(...lines.map(line => context.measureText(line).width));
    if (width < bestWidth) {
      best = lines;
      bestWidth = width;
    }
  }
  return best;
}

function fitName(context, name, maxWidth) {
  for (let size = 64; size >= 44; size -= 2) {
    setFont(context, size);
    if (context.measureText(name).width <= maxWidth) return { lines: [name], size };
  }
  const units = graphemes(name);
  for (let size = 52; size >= 20; size -= 1) {
    setFont(context, size);
    const lines = balancedNameLines(context, units);
    if (lines.every(line => context.measureText(line).width <= maxWidth)) return { lines, size };
  }
  // maxWidth on fillText below is also a final guard for unusual font metrics.
  return { lines: balancedNameLines(context, units), size: 20 };
}

function wrapMetadata(context, text, maxWidth, maxLines = 2) {
  const units = graphemes(text);
  const lines = [];
  let index = 0;
  while (index < units.length && lines.length < maxLines) {
    let line = '';
    while (index < units.length) {
      const candidate = line + units[index];
      if (line && context.measureText(candidate).width > maxWidth) break;
      line = candidate;
      index += 1;
    }
    lines.push(line.trim());
  }
  if (index < units.length) {
    const tail = graphemes(lines[lines.length - 1]);
    while (tail.length && context.measureText(tail.join('') + '…').width > maxWidth) tail.pop();
    lines[lines.length - 1] = tail.join('').trimEnd() + '…';
  }
  return lines;
}

function drawRule(context, x1, x2, y) {
  context.beginPath();
  context.moveTo(x1, y);
  context.lineTo(x2, y);
  context.stroke();
}

function drawDiamond(context, x, y) {
  context.beginPath();
  context.moveTo(x, y - 5);
  context.lineTo(x + 5, y);
  context.lineTo(x, y + 5);
  context.lineTo(x - 5, y);
  context.closePath();
  context.stroke();
}

function drawTrackedText(context, text, centerX, y, tracking) {
  const letters = Array.from(text);
  const width = letters.reduce((sum, letter) => sum + context.measureText(letter).width, 0) + tracking * (letters.length - 1);
  let x = centerX - width / 2;
  context.textAlign = 'left';
  for (const letter of letters) {
    context.fillText(letter, x, y);
    x += context.measureText(letter).width + tracking;
  }
  context.textAlign = 'center';
}

function drawSignature(context, top, { playerName, characterName, playTime }) {
  context.save();
  context.beginPath();
  context.rect(0, top, CARD_WIDTH, SIGNATURE_HEIGHT);
  context.clip();
  const background = context.createLinearGradient(0, top, CARD_WIDTH, top + SIGNATURE_HEIGHT);
  background.addColorStop(0, '#f7f5ef');
  background.addColorStop(0.52, '#faf9f4');
  background.addColorStop(1, '#eef1f1');
  context.fillStyle = background;
  context.fillRect(0, top, CARD_WIDTH, SIGNATURE_HEIGHT);
  context.strokeStyle = SILVER;
  context.lineWidth = 1;
  drawRule(context, 48, CARD_WIDTH - 48, top + 18.5);

  context.textAlign = 'center';
  context.textBaseline = 'alphabetic';
  context.fillStyle = INK;
  setFont(context, 22);
  drawTrackedText(context, '專屬收藏', CARD_WIDTH / 2, top + 51, 5);
  context.fillStyle = MUTED;
  setFont(context, 12, SANS);
  drawTrackedText(context, 'COLLECTED BY', CARD_WIDTH / 2, top + 76, 3.4);

  const name = collectorName(playerName);
  const layout = fitName(context, name, 840);
  setFont(context, layout.size);
  context.fillStyle = INK;
  const nameBaselines = layout.lines.length === 1 ? [top + 160] : [top + 127, top + 183];
  layout.lines.forEach((line, index) => context.fillText(line, CARD_WIDTH / 2, nameBaselines[index], 840));

  const nameWidth = Math.min(840, Math.max(...layout.lines.map(line => context.measureText(line).width)));
  const leftEnd = Math.max(76, Math.min(218, (CARD_WIDTH - nameWidth) / 2 - 28));
  context.strokeStyle = SILVER;
  const ornamentY = top + 143.5;
  drawDiamond(context, 60, ornamentY);
  drawRule(context, 76, leftEnd, ornamentY);
  drawDiamond(context, CARD_WIDTH - 60, ornamentY);
  drawRule(context, CARD_WIDTH - leftEnd, CARD_WIDTH - 76, ornamentY);

  const character = limitedText(characterName, 40);
  const time = limitedText(playTime, 400);
  const metadata = [character, time].filter(Boolean).join('　｜　');
  if (metadata) {
    context.fillStyle = MUTED;
    setFont(context, 20, SANS);
    const lines = wrapMetadata(context, metadata, 900);
    const baselines = lines.length === 1 ? [top + 239] : [top + 224, top + 252];
    lines.forEach((line, index) => context.fillText(line, CARD_WIDTH / 2, baselines[index], 900));
  }
  context.restore();
}

function encodePng(canvas) {
  return new Promise((resolve, reject) => {
    try {
      canvas.toBlob(blob => {
        if (blob) resolve(blob);
        else reject(new Error('收藏卡圖片轉存失敗，請稍後再試一次。'));
      }, 'image/png');
    } catch (error) {
      reject(new Error(error?.name === 'SecurityError'
        ? '收藏卡圖片的來源不允許下載。請使用同網站圖片，或設定圖片伺服器的 CORS 權限。'
        : '收藏卡圖片轉存失敗，請重新整理頁面後再試一次。'));
    }
  });
}

/**
 * Keeps the entire source card, scaled proportionally to 1050px wide, then
 * extends its bottom by 282px. Player input never leaves this browser.
 * @param {{imageUrl:string, playerName?:string, characterName?:string, serial?:string, playTime?:string}} options
 * @returns {Promise<Blob>} A PNG Blob (not a print-ready file).
 */
export async function createCollectorCardBlob(options = {}) {
  if (typeof document === 'undefined' || typeof Image === 'undefined') {
    throw new Error('請在瀏覽器中開啟頁面後，再下載收藏卡。');
  }
  const [image] = await Promise.all([loadCardImage(options.imageUrl), waitForFonts()]);
  const imageHeight = image.naturalHeight * CARD_WIDTH / image.naturalWidth;
  if (imageHeight > 16000) throw new Error('收藏卡圖片比例異常，請重新選擇角色後再試一次。');
  const footerTop = Math.ceil(imageHeight);
  const canvas = document.createElement('canvas');
  canvas.width = CARD_WIDTH;
  canvas.height = footerTop + SIGNATURE_HEIGHT;
  const context = canvas.getContext('2d');
  if (!context) throw new Error('目前瀏覽器無法製作收藏卡，請更新瀏覽器後再試一次。');
  context.fillStyle = '#f7f5ef';
  context.fillRect(0, 0, canvas.width, canvas.height);
  context.imageSmoothingEnabled = true;
  context.imageSmoothingQuality = 'high';
  // Destination-only drawImage uses every source pixel; no crop or overlay.
  context.drawImage(image, 0, 0, CARD_WIDTH, imageHeight);
  drawSignature(context, footerTop, options);
  return encodePng(canvas);
}

function filenamePart(value, fallback) {
  const safe = limitedText(value, 48)
    .replace(/[<>:"/\\|?*\u0000-\u001f\u007f]/g, '-')
    .replace(/\s*-\s*/g, '-').replace(/-+/g, '-')
    .replace(/[. ]+$/g, '').trim();
  return safe || fallback;
}

function boundedFilename(stem) {
  // A short emoji sequence can be many bytes. Stay below common 255-byte limits.
  const encoder = new TextEncoder();
  let result = '';
  for (const unit of graphemes(stem)) {
    if (encoder.encode(result + unit).length > 220) break;
    result += unit;
  }
  return (result.replace(/[. -]+$/g, '') || '收藏卡') + '.png';
}

/** Create a PNG, trigger a normal browser download, and retain the Blob for sharing. */
export async function downloadCollectorCard(options = {}) {
  const blob = await createCollectorCardBlob(options);
  const filename = boundedFilename([
    '塑料溫室',
    filenamePart(options.characterName, '角色卡'),
    filenamePart(collectorName(options.playerName), '收藏者'),
    options.serial ? filenamePart(options.serial, '收藏') : '',
  ].filter(Boolean).join('-'));
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = filename;
  anchor.style.display = 'none';
  (document.body || document.documentElement).append(anchor);
  try {
    anchor.click();
  } finally {
    anchor.remove();
    // Leave enough time for Safari and slow devices to start consuming the URL.
    setTimeout(() => URL.revokeObjectURL(url), 60000);
  }
  return { blob, filename };
}
