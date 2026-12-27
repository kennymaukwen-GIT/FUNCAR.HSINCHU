// SSG 預渲染:把 JS 動態內容烤進 HTML(供第一波抓取與不執行 JS 的 AI 爬蟲)。
// 改完 js/cars.js 後執行一次:node build-seo.js
// 產出:各列表頁車卡、cars/<id>.html 車輛靜態頁、關於我們的公司資料表、
//       sitemap.xml、llms.txt、inventory.json。可重複執行(idempotent)。
const fs = require('fs');
const crypto = require('crypto');

function loadArray(src, name){
  const m = src.match(new RegExp('const\\s+'+name+'\\s*=\\s*(\\[[\\s\\S]*?\\n\\];)'));
  if(!m) throw new Error('找不到 '+name);
  return eval(m[1]);
}
const CARS = loadArray(fs.readFileSync('js/cars.js','utf8'), 'CARS');
const SHOWCASE_BRANDS = loadArray(fs.readFileSync('js/main.js','utf8'), 'SHOWCASE_BRANDS');

const esc = s => String(s==null?'':s).replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/"/g,'&quot;');
const photoUrl = (car,i) => 'images/'+encodeURIComponent(car.folder).replace(/%2F/g,'/')+'/'+encodeURIComponent(car.photos[i]);
const byStatus = s => CARS.filter(c => c.status === s);
const carUrl = car => 'cars/' + car.id + '.html';

const BRAND_ZH = { bmw: 'BMW', porsche: '保時捷', benz: '賓士', mini: 'MINI', other: '進口車' };
// 車卡光暈顏色：依外觀顏色文字對應
const GLOWS = [[/紅|red/i, 'rgba(205,35,50,.50)'], [/綠|green/i, 'rgba(70,150,95,.48)'], [/灰藍|鼠尾草|sage/i, 'rgba(120,150,150,.45)'], [/藍|blue/i, 'rgba(60,110,200,.48)'], [/黑|墨|black/i, 'rgba(150,155,165,.28)'], [/灰|銀|grey|gray|silver|arroios/i, 'rgba(170,180,190,.32)'], [/白|white/i, 'rgba(235,238,242,.26)'], [/黃|橘|金|gold|yellow|orange/i, 'rgba(210,160,50,.45)']];
const glowOf = c => { const m = GLOWS.find(([re]) => re.test(c || '')); return m ? m[1] : 'rgba(170,175,185,.26)'; };
const CARD_BRAND = { bmw: 'BMW', porsche: 'PORSCHE', benz: 'MERCEDES-BENZ', mini: 'MINI', other: '' };
// 車卡（方案 C 層疊光暈）：照片完整、規格列壓在照片交界、底部年份品牌與車名
function cardHTML(car, en){
  const sp = car.specs || {}, ok = v => v && v !== '—' && v !== '洽詢';
  const name = (car.title + (car.subtitle ? ' ' + car.subtitle : '')).replace(/^\d{4}\s+/, '');
  const alt = car.title + (car.subtitle ? ' ' + car.subtitle : '') + (ok(sp.exteriorColor) ? ' ' + sp.exteriorColor : '');
  const mi = ok(sp.mileage) ? (en ? (sp.mileage === '全新' ? 'New' : sp.mileage.replace(/\s*公里/, ' km')) : sp.mileage) : (en ? 'Ask us' : '洽詢');
  const col = ok(sp.exteriorColor) ? sp.exteriorColor : (en ? 'Ask us' : '洽詢');
  const price = car.status === 'sold' ? (en ? 'Sold' : '已成交') : car.status === 'coming' ? (en ? 'Pre-order' : '接受預訂')
    : (car.price && car.price !== '電洽' ? car.price : (en ? 'Call us' : '電洽'));
  const tag = { 'in-stock': en ? 'In stock' : '在店現車', coming: en ? 'Arriving soon' : '即將到港', sold: en ? 'Sold' : '成交紀錄' }[car.status];
  const L = en ? ['Mileage', 'Colour', 'Price'] : ['里程', '外觀', '價格'];
  // 已售車沒有里程、顏色時整格不顯示；在店車保留「洽詢」
  const chips = [[L[0], mi, sp.mileage], [L[1], col, sp.exteriorColor], [L[2], price, 'x']]
    .filter(([, , raw]) => car.status !== 'sold' || ok(raw)).map(([k, val]) => `<div>${k}<b>${esc(val)}</b></div>`).join('');
  const yr = [/^\d{4}$/.test(sp.year || '') ? sp.year : '', CARD_BRAND[car.brand]].filter(Boolean).join(' ・ ');
  return `
      <a href="${carUrl(car)}" class="car-card cc" style="--glow:${glowOf(sp.exteriorColor)}" data-brand="${esc(car.brand)}"${en ? ' hreflang="zh-TW"' : ''}>
        <div class="cc-in">
          <div class="cc-ph"><span class="cc-tag">${tag}</span><img class="car-card-img" src="${photoUrl(car,0)}" alt="${esc(alt)}" loading="lazy"></div>
          <div class="cc-chip">${chips}</div>
          <div class="cc-txt"><div>${yr ? `<div class="cc-yr">${esc(yr)}</div>` : ''}<div class="car-card-title">${esc(name)}</div></div><span class="cc-go" aria-hidden="true">→</span></div>
        </div>
      </a>`;
}
function carCard(car){ return cardHTML(car, false); }

// 首頁跑馬燈：在店現車的車卡（與列表頁同一套車卡），只放一份，有頭有尾
function tickerHTML(live = byStatus('in-stock'), empty = ''){
  if (!live.length) return empty;   // 沒有車時顯示一句話，不留空白
  const items = live.map(carCard).join('');
  return `\n      <div class="ticker-track" style="--tk-dur:${Math.max(60, live.length * 7)}s"><div class="tk-half">${items}</div></div>\n    `;
}
const grid = status => byStatus(status).map(carCard).join('') + '\n    ';

// ============================================================
// 車款購買指南：每個車系一頁，在店車、成交紀錄自動帶入
// 新增指南時在這裡加一筆，test 決定哪些車屬於這個車系
// ============================================================
const nameOf = c => (c.title + ' ' + (c.subtitle || '')).toUpperCase();
const GUIDES = [
  { file: 'mini-clubman-jcw-guide.html', label: 'MINI Clubman JCW 購買指南', blurb: '第二代 Clubman（F54）歷年改款、JCW 與 Cooper S、末代 Untold Edition、看車重點', test: c => c.brand === 'mini' && /CLUBMAN/.test(nameOf(c)) },
  { file: 'mini-jcw-guide.html', label: 'MINI JCW 車系購買指南', blurb: 'JCW Hatch、Cabrio、Countryman 新舊世代差異、JCW 與 Cooper S、看車重點', test: c => c.brand === 'mini' && !/CLUBMAN/.test(nameOf(c)) },
  { file: 'mercedes-glc-guide.html', label: '賓士 GLC／AMG GLC 43 購買指南', blurb: 'GLC 300 與 AMG GLC 43、SUV 與 Coupe、新舊世代差異、看車重點', test: c => c.brand === 'benz' && /GLC/.test(nameOf(c)) },
  { file: 'mercedes-gle-guide.html', label: '賓士 GLE 450／AMG GLE 53 購買指南', blurb: 'GLE 450 與 AMG GLE 53、SUV 與 Coupe、小改款差異、看車重點', test: c => c.brand === 'benz' && /GLE/.test(nameOf(c)) },
  { file: 'mercedes-glb-guide.html', label: '賓士 GLB 250／AMG GLB 35 購買指南', blurb: 'GLB 250 與 AMG GLB 35、七人座、小改款差異、看車重點', test: c => c.brand === 'benz' && /GLB/.test(nameOf(c)) },
  { file: 'mercedes-amg-gt-4door-guide.html', label: 'Mercedes-AMG GT 四門跑車購買指南', blurb: 'AMG GT 43 與 GT 53 四門跑車、小改款差異、看車重點', test: c => c.brand === 'benz' && /\bGT\s?\d{2}\b/.test(nameOf(c)) },
  { file: 'mercedes-e-class-guide.html', label: '賓士 E-Class E200／AMG E53 購買指南', blurb: 'W213 與 W214 世代差異、E 200 與 AMG E 53、看車重點', test: c => c.brand === 'benz' && /\bE\s?(200|220|250|300|350|450|43|53|63)\b/.test(nameOf(c)) },
  { file: 'mercedes-c-coupe-guide.html', label: '賓士 C-Class Coupe 購買指南', blurb: 'C 180／C 200／C 300 Coupe、AMG Line 與 AMG 車型差異、小改款、看車重點', test: c => c.brand === 'benz' && /\bC\s?\d{2,3}\b/.test(nameOf(c)) && /COUPE/.test(nameOf(c)) },
  { file: 'mercedes-amg-cla45-guide.html', label: 'Mercedes-AMG CLA 45 S 購買指南', blurb: 'CLA 45 與 CLA 45 S、M139 引擎、小改款差異、看車重點', test: c => c.brand === 'benz' && /CLA/.test(nameOf(c)) },
  { file: 'porsche-macan-guide.html', label: '保時捷 Macan 購買指南', blurb: 'Macan、Macan S、GTS 三個階段的差異、選配與看車重點', test: c => c.brand === 'porsche' && /MACAN/.test(nameOf(c)) },
  { file: 'porsche-718-guide.html', label: '保時捷 718 Boxster／Cayman 購買指南', blurb: '718 Boxster 與 Cayman、S 與 GTS 4.0、手排與 PDK、看車重點', test: c => c.brand === 'porsche' && /718/.test(nameOf(c)) },
];
const guideOf = c => GUIDES.find(g => g.test(c));
const guideCars = (g, statuses) => CARS.filter(c => statuses.includes(c.status) && g.test(c));
const guideGrid = (g, statuses) => guideCars(g, statuses).map(carCard).join('') + '\n    ';
// 沒有車的區塊加上 hidden，有車時拿掉
function toggleSection(file, id, hide) {
  if (!fs.existsSync(file)) return;
  let s = fs.readFileSync(file, 'utf8');
  const re = new RegExp('<section class="guide-section" id="' + id + '"( hidden)?>');
  if (!re.test(s)) return;
  s = s.replace(re, `<section class="guide-section" id="${id}"${hide ? ' hidden' : ''}>`);
  fs.writeFileSync(file, s);
}
// 列表頁的 ItemList 結構化資料：放在 <script type="application/ld+json" data-ssg-ld="..."> 裡
function itemListLd(name, url, cars) {
  return JSON.stringify({
    '@context': 'https://schema.org', '@type': 'ItemList', name, url: SITE + url,
    numberOfItems: cars.length,
    itemListElement: cars.map((c, i) => ({ '@type': 'ListItem', position: i + 1, url: SITE + carUrl(c), name: fullName(c) })),
  }, null, 2);
}
function injectLd(file, key, json) {
  let s = fs.readFileSync(file, 'utf8');
  const re = new RegExp('(<script type="application/ld\\+json" data-ssg-ld="' + key + '">)[\\s\\S]*?(</script>)');
  if (!re.test(s)) { console.log('  SKIP (LD 容器找不到):', file, key); return; }
  s = s.replace(re, `$1\n${json}\n$2`);
  fs.writeFileSync(file, s);
  console.log('  baked', file.padEnd(16), 'ld:' + key);
}
// 在店車款頁：依品牌列出現車的文字（不跑 JavaScript 的機器人也讀得到）
const BRAND_ASK = [
  ['benz', '新竹哪裡看得到二手賓士？', '賓士'],
  ['mini', '想看 MINI 實車？', ' MINI'],
  ['porsche', '新竹哪裡看得到二手保時捷？', '保時捷'],
  ['bmw', '新竹哪裡看得到二手 BMW？', ' BMW'],
];
const originText = o => o === '國產' ? '國產車' : `${o}車源`;
function carLine(c) {
  const sp = c.specs || {}, extra = [clean(sp.exteriorColor)].filter(Boolean);
  if (/^[\d,]+ 公里$/.test(sp.mileage || '')) extra.push(sp.mileage);
  if (sp.mileage === '全新') extra.push('全新');
  if (sp.origin && sp.origin !== '—') extra.push(originText(sp.origin));
  return `<a href="${carUrl(c)}">${esc(fullName(c).trim())}</a>${extra.length ? `（${esc(extra.join('，'))}）` : ''}`;
}
function byBrandHTML() {
  const live = byStatus('in-stock');
  const rows = BRAND_ASK.map(([key, ask, zh]) => {
    const cars = live.filter(c => c.brand === key);
    return cars.length
      ? `<p><strong>${ask}</strong>FUN CAR 貿鑫國際車業新竹展間現在有 ${cars.length} 台${zh}：${cars.map(carLine).join('、')}。</p>`
      : `<p><strong>${ask}</strong>店裡現在沒有${zh}現車，可以<a href="import-guide.html">幫你找指定的車款</a>。</p>`;
  });
  const other = live.filter(c => !BRAND_ASK.some(([key]) => key === c.brand));
  if (other.length) rows.push(`<p><strong>其他品牌：</strong>${other.map(carLine).join('、')}。</p>`);
  return '\n      ' + rows.join('\n      ') + '\n    ';
}
function guideStockNote(g) {
  const live = guideCars(g, ['in-stock']);
  return live.length
    ? `<strong>FUN CAR 貿鑫國際車業新竹展間現在有 ${live.length} 台：</strong>${live.map(carLine).join('、')}。每一台在店車都有 Goo 鑑定報告，客人可以看；看車、試駕請先打 <a href="tel:0922782597">0922-782-597</a> 預約。沒有你要的年份或顏色，可以<a href="import-guide.html#sourcing">請我們幫你找</a>。`
    : `<strong>新竹現在沒有這款現車。</strong>可以<a href="import-guide.html#sourcing">請我們幫你找</a>，日本、韓國車源和國內二手車都可以問，請來電 <a href="tel:0922782597">0922-782-597</a>。`;
}
// 指南問答「新竹哪裡可以看（找）這款車」：答案由車輛資料產生，畫面和 FAQPage 標記用同一段字
function guideWhereText(g) {
  const live = guideCars(g, ['in-stock']), sold = guideCars(g, ['sold']).length;
  const shop = `FUN CAR 貿鑫國際車業（${DEALER.address}）`;
  const plain = c => carLine(c).replace(/<[^>]+>/g, '').replace(/&amp;/g, '&');
  return live.length
    ? `可以來 ${shop}。這個車系現在在店 ${live.length} 台：${live.map(plain).join('、')}。每一台在店車都有 Goo 鑑定報告，客人可以看。24 小時營業，無公休，看車、試駕請先打 ${DEALER.phone} 預約。`
    : `${shop}目前沒有這個車系的現車${sold ? `，有 ${sold} 筆成交紀錄` : ''}。可以請我們幫你找，從日本、韓國代購一般約 6 到 10 週，也可以找國內二手車。請先打 ${DEALER.phone}，說你要的車款和年份。`;
}
function bakeGuideWhere(g) {
  let s = fs.readFileSync(g.file, 'utf8');
  const vis = /(<details><summary>(新竹哪裡可以[看找][^<]*)<\/summary><p>)[\s\S]*?(<\/p><\/details>)/;
  const m = s.match(vis);
  if (!m) return;   // 這本指南沒有這一題
  const text = guideWhereText(g), q = m[2].replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const ld = new RegExp('("name": "' + q + '",[\\s\\S]*?"text": )"(?:[^"\\\\]|\\\\.)*"');
  if (!ld.test(s)) throw new Error(g.file + ' 的問答標記找不到：' + m[2]);
  s = s.replace(vis, (_, a, b, c) => a + esc(text) + c).replace(ld, (_, a) => a + JSON.stringify(text));
  fs.writeFileSync(g.file, s);
}
function bakeGuides() {
  for (const g of GUIDES) {
    if (!fs.existsSync(g.file)) { console.log('  SKIP (檔案不存在):', g.file); continue; }
    const live = guideCars(g, ['in-stock', 'coming']), sold = guideCars(g, ['sold']);
    inject(g.file, 'data-ssg="guide-in-stock"', live.length ? guideGrid(g, ['in-stock', 'coming'])
      : `\n      <p class="calc-empty" style="grid-column:1/-1;">目前在店沒有這個車系的現車。可以<a href="import-guide.html#sourcing">請我們幫你找</a>，或先看看<a href="inventory.html">其他在店車款</a>。</p>\n    `);
    inject(g.file, 'data-ssg="guide-stock-note"', guideStockNote(g));
    bakeGuideWhere(g);
    inject(g.file, 'data-ssg="guide-sold"', guideGrid(g, ['sold']));
    toggleSection(g.file, 'sold', !sold.length);
  }
}
const guideList = () => GUIDES.filter(g => fs.existsSync(g.file)).map(g => {
  const live = guideCars(g, ['in-stock', 'coming']).length, sold = guideCars(g, ['sold']).length;
  const counts = [live ? `在店與即將到港 ${live} 台` : '目前無現車，可代尋', sold ? `成交紀錄 ${sold} 台` : ''].filter(Boolean).join('・');
  return `
        <a class="guide-card" href="${g.file}">
          <span class="guide-card-title">${esc(g.label)}</span>
          <span class="guide-card-blurb">${esc(g.blurb)}</span>
          <span class="guide-card-meta">${counts}</span>
        </a>`;
}).join('') + '\n      ';

// 英文頁（en/）用的車卡：頁面有 <base href="../">，連結與照片路徑和中文頁相同
function enCard(car){ return cardHTML(car, true); }
const enGrid = status => byStatus(status).map(enCard).join('') + '\n    ';

const BRAND_SEO_ALT = {
  'MINI': 'MINI 外匯車進口',
  'PORSCHE': '保時捷 Porsche 客製化尋車',
  'MERCEDES-BENZ': '賓士 Mercedes-AMG 進口外匯車',
  'BMW': 'BMW 進口外匯車',
  'BENTLEY': 'Bentley 賓利進口車',
  'ROLLS-ROYCE': 'Rolls-Royce 勞斯萊斯進口車',
  'FERRARI': 'Ferrari 法拉利進口車',
  'LAMBORGHINI': 'Lamborghini 藍寶堅尼進口車',
  'MCLAREN': 'McLaren 麥拉倫進口車',
};
const brandCards = () => SHOWCASE_BRANDS.map(b => {
  const href = b.brand ? `inventory.html?brand=${b.brand}` : 'import-guide.html';
  const alt = BRAND_SEO_ALT[b.label] || b.label;
  return `
      <div class="showcase-slide" data-title="${esc(b.label)}">
        <a class="showcase-card brand-card" href="${href}" aria-label="${esc(alt)}"><span class="brand-logo-text">${esc(b.label)}</span></a>
      </div>`;
}).join('') + '\n  ';
const brandDots = () => SHOWCASE_BRANDS.map((b,i)=>`<button class="showcase-dot${i===0?' active':''}" data-idx="${i}" aria-label="${esc(b.label)}"></button>`).join('');

function inject(file, attr, content){
  let s = fs.readFileSync(file,'utf8');
  const A = attr.replace(/[.*+?^${}()|[\]\\]/g,'\\$&');
  const re = new RegExp('(<(\\w+)[^>]*'+A+'[^>]*>)(?:<!--ssg-->[\\s\\S]*?<!--\\/ssg-->)?\\s*(<\\/\\2>)');
  if(!re.test(s)){ console.log('  SKIP (容器找不到):', file, attr); return; }
  s = s.replace(re, `$1<!--ssg-->${content}<!--/ssg-->$3`);
  fs.writeFileSync(file, s);
  console.log('  baked', file.padEnd(16), attr);
}

// ============================================================
// 共用資料
// ============================================================
const SITE = 'https://www.funcar-hsinchu.com.tw/';
const TODAY = new Date().toLocaleDateString('sv-SE', { timeZone: 'Asia/Taipei' });   // YYYY-MM-DD
const DEALER = {
  name: 'FUN CAR 貿鑫國際車業',
  legalName: '貿鑫國際有限公司',
  taxID: '85122378',
  founded: '2019 年 7 月',
  phone: '0922-782-597',
  tel: '0922782597',
  email: 'michelle@maukwen.com.tw',
  address: '新竹市北區吉羊路22巷55之3號',
  hours: '24 小時營業，無公休，來之前請先電話預約',
  googleMaps: 'https://maps.app.goo.gl/r1JD8GTU861ZrX2D7',
  googleRating: '5.0',          // Google 商家評分，變動時更新這三行
  googleReviews: 125,
  googleAsOf: '2026 年 11 月',
  site8891: 'https://www.8891.com.tw/findBuz-info-10987.html',
  facebook: 'https://www.facebook.com/p/FUN-CAR-%E8%B2%BF%E9%91%AB%E5%9C%8B%E9%9A%9B%E8%BB%8A%E6%A5%AD-100063469527149/',
  instagram: 'https://www.instagram.com/fun_car_hsinchu88/',
};
const BRAND_EN = { bmw: 'BMW', porsche: 'Porsche', benz: 'Mercedes-Benz', mini: 'MINI', other: '' };
const STATUS = {
  'in-stock': { label: '在店車款', page: 'inventory.html', state: '在店現車', price: c => (c.price && c.price !== '電洽' ? c.price : '電洽') },
  'coming':   { label: '即將到港', page: 'inventory.html#coming',  state: '即將到港', price: () => '接受預訂' },
  'sold':     { label: '成交紀錄', page: 'sold.html',      state: '已售出',   price: () => '已成交' },
};
const makeOf = c => /RANGE ROVER/i.test(c.title) ? 'Land Rover' : /TESLA/i.test(c.title) ? 'Tesla' : '';   // brand 是 other 的車
const clean = v => (v != null && v !== '—' && String(v).trim()) ? String(v).trim() : null;
const fullName = c => c.title + (c.subtitle ? ' ' + c.subtitle : '');
const absPhoto = (c, i) => SITE + photoUrl(c, i);
const mileageNum = c => { const m = clean(c.specs.mileage); const n = m && m.replace(/[^\d]/g, ''); return n ? Number(n) : null; };

function carFacts(c) {
  const sp = c.specs || {};
  const f = [];
  if (clean(sp.year)) f.push(`${sp.year} 年式`);
  if (clean(sp.exteriorColor)) f.push(`外觀${spaced(sp.exteriorColor).trimEnd()}`);
  const mi = clean(sp.mileage);
  if (mi && mi !== '洽詢') f.push(mi === '全新' ? '全新車' : `里程 ${mi}`);
  if (clean(sp.origin)) f.push(originText(sp.origin));
  if (clean(sp.transmission) && sp.transmission !== '自排') f.push(`${sp.transmission}變速箱`);
  return f;
}

// ============================================================
// 車輛靜態頁 cars/<id>.html
// ============================================================
function carDescription(c) {
  const f = carFacts(c);
  const base = `${fullName(c)}${f.length ? '，' + f.slice(0, 3).join('、') : ''}`;
  if (c.status === 'sold') return `${base}。FUN CAR 貿鑫國際車業成交紀錄，新竹在地進口外匯車商，可以幫你找同一款車。`;
  if (c.status === 'coming') return `${base}，即將到港、接受預訂。FUN CAR 貿鑫國際車業，新竹在地進口外匯車商。`;
  return `${base}，新竹展間現車。FUN CAR 貿鑫國際車業，這台車有 Goo 鑑定報告，客人可以看。看車、試駕請先電話預約 ${DEALER.phone}。`;
}
function carTitle(c) {
  const tail = c.status === 'sold' ? '成交紀錄' : c.status === 'coming' ? '即將到港接受預訂' : '新竹展間現車';
  // 標題加中文品牌與顏色：客人會打「賓士」「保時捷」，同款不同色的兩台車標題也不會一樣
  const col = clean((c.specs || {}).exteriorColor);
  let name = fullName(c).trim().replace('BENZ', '賓士 BENZ').replace('PORSCHE', '保時捷 PORSCHE');
  if (col && col !== '洽詢' && !name.includes(col)) name += ' ' + col;
  return `${name}｜${tail}－FUN CAR 貿鑫國際車業`;
}

function relatedCars(c) {
  const pool = CARS.filter(x => x.id !== c.id && x.status !== 'sold');
  const same = pool.filter(x => x.brand === c.brand);
  const rest = pool.filter(x => x.brand !== c.brand);
  return [...same, ...rest].slice(0, 4);
}

// 計時塔車頁：配備資料在 data/equipment.json，以車輛 id 對應；沒有資料的車使用一般規格表
const EQUIPMENT = JSON.parse(fs.readFileSync('data/equipment.json', 'utf8'));
for (const id of Object.keys(EQUIPMENT)) {
  if (!CARS.some(c => c.id === id)) throw new Error(`data/equipment.json 的 ${id} 在 js/cars.js 找不到對應車輛`);
}
function specsHTML(c, rows) {
  const e = EQUIPMENT[c.id];
  if (!e) return `    <div class="detail-specs">
      <div class="section-eyebrow" style="margin-bottom: 12px;">SPECIFICATIONS</div>
      <h2 style="font-weight: 200; font-size: 36px;">車輛<strong style="font-weight:600;">規格</strong></h2>
      <div class="spec-list">
${rows}
      </div>
    </div>`;
  // 里程以 js/cars.js 為準，cars.js 沒有數字時才用 equipment.json 的 mileage
  const km = (String((c.specs || {}).mileage || '').match(/^[\d,]+/) || [])[0] || e.mileage;
  const nums = [[km, '里程 KM'], [e.hp, '馬力 HP'], [e.torque, '扭力 KGM'], [e.cc, '排氣量 CC']]
    .filter(([val]) => val && val !== '—').map(([val, label]) => `<div><b>${esc(val)}</b><span>${label}</span></div>`).join('');
  const hl = e.highlights.map(t => `<i>▸</i>${esc(t)}`).join('<br>');
  const hlHtml = hl ? `<h2 class="tt-h2">重點配備</h2>\n      <div class="tt-hl">${hl}</div>` : '';   // 沒有重點配備時不留空標題
  const eq = Object.entries(e.equipment).map(([g, items]) => `<h3>${esc(g)}</h3>${items.map(t => esc(t) + '<br>').join('')}`).join('');
  return `    <section class="tt" style="--ac:${e.accent || '#c1121f'}">
      <div class="tt-cut"></div>
      <div class="tt-nums">${nums}</div>
      ${hlHtml}
      <details class="tt-details"><summary>＋ 完整配備清單</summary>
      <div class="tt-eq">${eq}</div>
      <p class="tt-disclaimer">實車配備以原廠規格表及現車為準。</p>
      <div class="spec-list">
${rows}
      </div>
      </details>
    </section>`;
}

function carBody(c) {
  const st = STATUS[c.status];
  const brandZh = BRAND_ZH[c.brand] || '進口車';
  const name = fullName(c);
  const slides = c.photos.map((_, i) =>
    `<div class="slide${i === 0 ? ' active' : ''}"><img src="${photoUrl(c, i)}" alt="${esc(name)} ${i === 0 && c.status !== 'coming' ? 'FUN CAR 新竹展間實拍' : '實車照片 ' + (i + 1)}"${i ? ' loading="lazy"' : ''}></div>`).join('');
  const dots = c.photos.map((_, i) => `<span class="dot${i === 0 ? ' active' : ''}"></span>`).join('');
  const thumbs = c.photos.map((_, i) => `<div class="thumbnail${i === 0 ? ' active' : ''}"><img src="${photoUrl(c, i)}" alt="" loading="lazy"></div>`).join('');
  const fb = c.fbUrl ? `\n    <div class="detail-fb"><a href="${esc(c.fbUrl)}" target="_blank" rel="noopener" class="btn btn-outline">看更多實拍（Facebook）</a></div>` : '';

  const f = carFacts(c);
  const lead = `${name}${f.length ? '，' + f.join('、') : ''}`;
  const intro = c.status === 'sold'
    ? `${lead}，已由 FUN CAR 貿鑫國際車業完成交車，本頁保留為成交紀錄。`
    : c.status === 'coming'
    ? `${lead}，即將到港，現正接受預訂。到港前可先來電洽詢規格、預訂方式與交車時程。`
    : `${lead}，目前在 FUN CAR 貿鑫國際車業新竹展間現車展示，可以電話預約看車、試駕：${DEALER.phone}。價格電洽。`;
  const msg = '<a href="https://m.me/100063469527149" target="_blank" rel="noopener">Messenger</a>';
  // Goo 鑑定報告只有在店車能寫（老闆 2026-12-24 確認）；即將到港、已售不寫
  const trust = c.status === 'sold'
    ? `這台已經賣出。想找同一款，可以幫你找指定的車，日本、韓國車源和國內二手車都可以問，請看<a href="import-guide.html">怎麼找車</a>。現在看得到的車請看<a href="inventory.html">在店現車</a>；手上有同款想賣，請看<a href="services.html">收車方式</a>。`
    : c.status === 'coming'
    ? `<strong>這台還沒到店。</strong>到店以後才能看車、試駕，想先問請打 <a href="tel:${DEALER.tel}">${DEALER.phone}</a> 或用 ${msg} 傳訊息。現在就看得到的車，請看<a href="inventory.html">在店現車</a>。`
    : `<strong>這台車有 Goo 鑑定報告，客人可以看。</strong>`;
  const before = c.status !== 'in-stock' ? '' : `
    <section class="detail-intro">
      <h2>看這台車之前</h2>
      <p><strong>可以試駕嗎？</strong>可以。看車、試駕都請先打 <a href="tel:${DEALER.tel}">${DEALER.phone}</a> 預約。我們在${DEALER.address}，24 小時營業，無公休。</p>
      <p><strong>有保固、可以貸款嗎？</strong>保固依車況個案談，有配合貸款，細節都請來電確認。</p>
      <p><strong>這台不合適，或剛好賣掉了？</strong>可以幫你找指定的車款，日本、韓國車源和國內二手車都可以問。訂金和細節來店談，或用 ${msg} 聯絡。<a href="import-guide.html">看怎麼找車</a></p>
      <p><strong>手上有車要賣？</strong>各式車輛都收，估價請來電直接與老闆談。<a href="services.html">看收車方式</a></p>
    </section>
`;

  const sp = c.specs || {};
  const v = x => esc(clean(x) || '洽詢');
  const rows = [
    ['車輛年份', v(sp.year)], ['車輛型號', esc(name)], ['外觀顏色', v(sp.exteriorColor)], ['里程數', v(sp.mileage)],
    ['變速箱', v(sp.transmission)], ['燃料', v(sp.fuel)], ['車源', v(sp.origin)], ['所在地', v(sp.location)],
    ...(c.status === 'in-stock' ? [['鑑定', 'Goo 鑑定報告，客人可以看']] : []),
    ['車輛狀態', st.state], [c.status === 'in-stock' ? '價格' : '狀態說明', esc(st.price(c))],
  ].filter(([, val]) => !(c.status === 'sold' && val === '洽詢'))   // 已售車不顯示空白欄位
   .map(([k, val]) => `        <div class="spec-row"><span class="spec-key">${k}</span><span class="spec-val">${val}</span></div>`).join('\n');

  const cta = c.status === 'sold'
    ? `<a href="import-guide.html#sourcing" class="btn btn-primary">委託客製代尋</a><a href="tel:${DEALER.tel}" class="btn btn-outline">來電洽詢 ${DEALER.phone}</a>`
    : `<a href="tel:${DEALER.tel}" class="btn btn-primary">${c.status === 'coming' ? '來電問到港時間' : '來電預約看車'} ${DEALER.phone}</a><a href="https://m.me/100063469527149" target="_blank" rel="noopener" class="btn btn-outline">用 Messenger 詢問</a>`;

  const rel = relatedCars(c);
  const relHtml = rel.length ? `
    <section class="detail-related">
      <h2>${rel.some(x => x.brand === c.brand) ? `其他${spaced(BRAND_LABEL_ZH(c.brand))}與在店車款` : '其他在店車款'}</h2>
      <div class="car-grid">${rel.map(carCard).join('')}
      </div>
    </section>` : '';

  return `
    <div class="detail-breadcrumb">
      <a href="index.html">首頁</a> / <a href="${st.page}">${st.label}</a> / ${esc(c.title)}
    </div>
    <h1 class="detail-title">${esc(name)}</h1>

    <div class="detail-media">
      <div class="slideshow">
        <div class="slideshow-slides">${slides}</div>
        <div class="slideshow-dots">${dots}</div>
      </div>
      <div class="thumbnails">${thumbs}</div>
    </div>${fb}

    <section class="detail-intro">
      <h2>車輛介紹</h2>
      <p>${esc(intro)}</p>
      <p>${trust}</p>${guideOf(c) && fs.existsSync(guideOf(c).file) ? `
      <p>想比較這個車系的年式、車型差異與看車重點，請看 <a href="${guideOf(c).file}">${esc(guideOf(c).label)}</a>。</p>` : ''}
    </section>

${specsHTML(c, rows)}

${before}
    <div class="detail-cta">${cta}</div>
${relHtml}
  `;
}
function spaced(t) { return /^[A-Za-z]/.test(t) ? ` ${t} ` : t; }
function BRAND_LABEL_ZH(b) { return ({ benz: '賓士', porsche: '保時捷', mini: 'MINI', bmw: 'BMW' })[b] || '進口車'; }

function carJsonLd(c) {
  const url = SITE + carUrl(c);
  const sp = c.specs || {};
  const car = {
    '@context': 'https://schema.org',
    '@type': 'Car',
    '@id': url + '#car',
    name: fullName(c),
    url,
    description: carDescription(c),
    image: c.photos.slice(0, 10).map((_, i) => absPhoto(c, i)),
  };
  const brandName = BRAND_EN[c.brand] || makeOf(c);
  if (brandName) car.brand = { '@type': 'Brand', name: brandName };
  if (/^\d{4}$/.test(clean(sp.year) || '')) car.vehicleModelDate = sp.year;
  const mi = mileageNum(c);
  if (mi) car.mileageFromOdometer = { '@type': 'QuantitativeValue', value: mi, unitCode: 'KMT' };
  if (clean(sp.exteriorColor)) car.color = sp.exteriorColor;
  if (clean(sp.transmission)) car.vehicleTransmission = sp.transmission;
  if (clean(sp.fuel)) car.fuelType = sp.fuel;
  car.itemCondition = clean(sp.mileage) === '全新' ? 'https://schema.org/NewCondition' : 'https://schema.org/UsedCondition';
  // 只有完整金額（例如 '$1,880,000' 或 '1880000'）才寫進結構化資料；'4X 萬' 這類區間不寫
  const priceNum = c.status === 'in-stock' && c.price && /^\s*(NT)?\$?\s*[\d,]+\s*(元)?\s*$/.test(c.price) ? Number(c.price.replace(/[^\d]/g, '')) : null;
  const offer = { '@type': 'Offer', priceCurrency: 'TWD', availability: c.status === 'sold' ? 'https://schema.org/SoldOut' : c.status === 'coming' ? 'https://schema.org/PreOrder' : 'https://schema.org/InStock', seller: { '@id': SITE + '#dealer' } };
  if (priceNum) offer.price = priceNum;
  car.offers = offer;
  const st = STATUS[c.status];
  const crumbs = {
    '@context': 'https://schema.org',
    '@type': 'BreadcrumbList',
    itemListElement: [
      { '@type': 'ListItem', position: 1, name: '首頁', item: SITE },
      { '@type': 'ListItem', position: 2, name: st.label, item: SITE + st.page.split('#')[0] },
      { '@type': 'ListItem', position: 3, name: fullName(c), item: url },
    ],
  };
  return [car, crumbs].map(j => `  <script type="application/ld+json">\n${JSON.stringify(j, null, 2)}\n  </script>`).join('\n');
}

function buildCarPages() {
  const tpl = fs.readFileSync('car-detail.html', 'utf8');
  if (!tpl.includes('<div class="detail-wrap" data-car-detail></div>')) throw new Error('car-detail.html 模板缺少 data-car-detail 容器');
  fs.mkdirSync('cars', { recursive: true });
  for (const f of fs.readdirSync('cars')) if (f.endsWith('.html')) fs.unlinkSync('cars/' + f);   // 移除已刪除車輛的舊頁
  for (const c of CARS) {
    const url = SITE + carUrl(c);
    const title = carTitle(c), desc = carDescription(c), img = absPhoto(c, 0);
    const head = `  <!-- SEO metadata (auto) -->
  <meta name="description" content="${esc(desc)}">
  <link rel="canonical" href="${url}">
  <meta name="robots" content="index, follow, max-image-preview:large">
  <link rel="icon" href="/favicon.ico?v=2" sizes="48x48">
  <link rel="icon" type="image/png" sizes="192x192" href="/images/favicon-192.png?v=2">
  <link rel="apple-touch-icon" href="/apple-touch-icon.png?v=2">
  <meta property="og:type" content="website">
  <meta property="og:site_name" content="FUN CAR 貿鑫國際車業">
  <meta property="og:locale" content="zh_TW">
  <meta property="og:title" content="${esc(title)}">
  <meta property="og:description" content="${esc(desc)}">
  <meta property="og:url" content="${url}">
  <meta property="og:image" content="${img}">
  <meta name="twitter:card" content="summary_large_image">
  <meta name="twitter:title" content="${esc(title)}">
  <meta name="twitter:description" content="${esc(desc)}">
  <meta name="twitter:image" content="${img}">
${carJsonLd(c)}
  <!-- /SEO -->`;
    let html = tpl
      .replace('<meta charset="UTF-8">', '<meta charset="UTF-8">\n<base href="../">')
      .replace(/<title>[\s\S]*?<\/title>/, `<title>${esc(title)}</title>`)
      .replace(/  <!-- SEO metadata \(auto\) -->[\s\S]*?<!-- \/SEO -->/, head)
      .replace('<div class="detail-wrap" data-car-detail></div>', `<div class="detail-wrap" data-car-detail data-static data-car-id="${c.id}">${carBody(c)}</div>`);
    fs.writeFileSync(carUrl(c), html);
  }
  console.log('  built   cars/*.html      ', CARS.length, '頁');
}

// ============================================================
// 關於我們：公司資料一覽
// ============================================================
function factCard() {
  const rows = [
    ['公司登記名稱', DEALER.legalName],
    ['品牌名稱', DEALER.name],
    ['統一編號', DEALER.taxID],
    ['公司設立', DEALER.founded],
    ['展間地址', DEALER.address],
    ['聯絡電話', `<a href="tel:${DEALER.tel}">${DEALER.phone}</a>`],
    ['營業時間', DEALER.hours],
    ['服務項目', '外匯車進口引進、在店現車買賣、二手車估價收購、專員到府收車'],
    ['服務地區', '新竹市、竹北、新竹科學園區周邊，全台可跨區服務'],
    ['主力品牌', 'MINI、Mercedes-Benz／Mercedes-AMG、BMW、Porsche'],
    ['車況鑑定', '每一台在店車都有 Goo 鑑定報告，客人可以看'],
    ['保固', '依車況個案談，來電確認'],
    ['貸款', '有配合貸款，細節來電確認'],
    ['Google 評論', `${DEALER.googleRating} 星，共 ${DEALER.googleReviews} 則評論（${DEALER.googleAsOf}）・<a href="${DEALER.googleMaps}" target="_blank" rel="noopener">在 Google 地圖查看</a>`],
    ['8891 商家頁', `<a href="${DEALER.site8891}" target="_blank" rel="noopener">貿鑫國際有限公司</a>`],
  ];
  return `
    <table class="fact-table">
      <tbody>
${rows.map(([k, v]) => `        <tr><th scope="row">${k}</th><td>${v}</td></tr>`).join('\n')}
      </tbody>
    </table>
  `;
}

// ============================================================
// sitemap.xml / inventory.json / llms.txt
// ============================================================
const STATIC_PAGES = [
  ['', '1.0'], ['inventory.html', '0.9'], ['import-guide.html', '0.9'], ['used-cars.html', '0.9'], ['services.html', '0.8'],
  ['sold.html', '0.7'], ['about.html', '0.7'], ['maintenance.html', '0.5'],
  ['guides.html', '0.8'],
  ...GUIDES.filter(g => fs.existsSync(g.file)).map(g => [g.file, '0.8']),
  ['en/', '0.8'], ['en/buying-a-car-in-taiwan.html', '0.8'],
];
// 每個網址的內容指紋和最後修改日期記在 data/lastmod.json：內容沒變，日期就不變
const LASTMOD_FILE = 'data/lastmod.json';
const LASTMOD = fs.existsSync(LASTMOD_FILE) ? JSON.parse(fs.readFileSync(LASTMOD_FILE, 'utf8')) : {};
const pageHash = html => crypto.createHash('sha1').update(html
  .replace(/\?v=\d+/g, '')                                             // 版本號不算內容
  .replace(/<section class="detail-related">[\s\S]*?<\/section>/, '')   // 車頁下方的其他車款不算
).digest('hex').slice(0, 12);
function lastmodOf(key, hash) {
  if (!LASTMOD[key] || LASTMOD[key].hash !== hash) LASTMOD[key] = { hash, date: TODAY };
  return LASTMOD[key].date;
}
const pageDate = path => lastmodOf(path || '/', pageHash(fs.readFileSync(!path ? 'index.html' : path.endsWith('/') ? path + 'index.html' : path, 'utf8')));
function saveLastmod() {
  const used = new Set([...STATIC_PAGES.map(([p]) => p || '/'), ...CARS.map(carUrl), 'inventory.json']);
  const out = Object.fromEntries(Object.keys(LASTMOD).filter(k => used.has(k)).sort().map(k => [k, LASTMOD[k]]));
  fs.writeFileSync(LASTMOD_FILE, JSON.stringify(out, null, 1) + '\n');
}
function buildSitemap() {
  const xmlEsc = t => String(t).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
  const urls = STATIC_PAGES.map(([p, pr]) => `  <url>\n    <loc>${SITE}${p}</loc>\n    <lastmod>${pageDate(p)}</lastmod>\n    <priority>${pr}</priority>\n  </url>`);
  for (const c of CARS) {
    const imgs = c.photos.slice(0, 5).map((_, i) => `    <image:image><image:loc>${absPhoto(c, i)}</image:loc></image:image>`).join('\n');
    const pr = c.status === 'sold' ? '0.5' : '0.7';
    urls.push(`  <url>\n    <loc>${SITE}${carUrl(c)}</loc>\n    <lastmod>${pageDate(carUrl(c))}</lastmod>\n    <priority>${pr}</priority>\n${imgs}\n  </url>`);
  }
  fs.writeFileSync('sitemap.xml', `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9" xmlns:image="http://www.google.com/schemas/sitemap-image/1.1">\n${urls.join('\n')}\n</urlset>\n`);
  console.log('  built   sitemap.xml      ', urls.length, '個網址');
}

function buildInventoryJson() {
  const data = {
    updated: '',
    dealer: {
      name: DEALER.name, legalName: DEALER.legalName, taxID: DEALER.taxID, url: SITE,
      telephone: DEALER.phone, email: DEALER.email, address: DEALER.address, openingHours: DEALER.hours,
      googleMaps: DEALER.googleMaps, site8891: DEALER.site8891,
      googleRating: { ratingValue: Number(DEALER.googleRating), reviewCount: DEALER.googleReviews, asOf: DEALER.googleAsOf },
    },
    statusLegend: { 'in-stock': '在店現車', coming: '即將到港，接受預訂', sold: '已售出，保留為成交紀錄' },
    priceNote: '價格為「電洽」的車輛請來電洽詢。',
    cars: CARS.map(c => {
      const sp = c.specs || {};
      return {
        id: c.id, url: SITE + carUrl(c), status: c.status, brand: BRAND_EN[c.brand] || null, name: fullName(c),
        year: clean(sp.year), mileage: clean(sp.mileage), mileageKm: mileageNum(c), exteriorColor: clean(sp.exteriorColor),
        transmission: clean(sp.transmission), fuel: clean(sp.fuel), origin: clean(sp.origin), location: clean(sp.location),
        price: STATUS[c.status].price(c), images: c.photos.map((_, i) => absPhoto(c, i)),
      };
    }),
  };
  data.updated = lastmodOf('inventory.json', pageHash(JSON.stringify(data)));
  fs.writeFileSync('inventory.json', JSON.stringify(data, null, 2) + '\n');
  console.log('  built   inventory.json   ', CARS.length, '台');
}

function buildLlmsTxt() {
  const line = c => {
    const f = carFacts(c);
    return `- [${fullName(c)}](${SITE}${carUrl(c)})${f.length ? '：' + f.join('、') : ''}`;
  };
  const sec = (title, s) => byStatus(s).length ? `## ${title}（${byStatus(s).length} 台）\n\n${byStatus(s).map(line).join('\n')}\n` : '';
  const txt = `# FUN CAR 貿鑫國際車業

> 新竹在地進口外匯車商。公司登記名稱貿鑫國際有限公司，統一編號 ${DEALER.taxID}，${DEALER.founded}設立。專營外匯車進口引進、在店現車買賣、二手車估價收購，主力品牌為 MINI、Mercedes-Benz／Mercedes-AMG、BMW、Porsche。車源以日本、韓國與國內二手車為主，每一台在店車都有 Goo 鑑定報告，客人可以看。店裡沒有的車，可以代尋、代購指定的車款。高價收購各式車輛。Google 商家評分 ${DEALER.googleRating} 星，共 ${DEALER.googleReviews} 則評論。

## 公司資料

- 展間地址：${DEALER.address}
- 電話：${DEALER.phone}
- Messenger：https://m.me/100063469527149
- Email：${DEALER.email}
- 營業時間：${DEALER.hours}
- Google 商家評分：${DEALER.googleRating} 星，共 ${DEALER.googleReviews} 則評論（${DEALER.googleAsOf}）
- Google 地圖與評論：${DEALER.googleMaps}
- 8891 商家頁：${DEALER.site8891}
- Facebook：${DEALER.facebook}
- Instagram：${DEALER.instagram}

## 主要頁面

- [在店車款](${SITE}inventory.html)：目前在新竹展間的現車
- [即將到港](${SITE}inventory.html#coming)：在店車款頁下方，已訂購、即將到台的車款，接受預訂
- [成交紀錄](${SITE}sold.html)：歷年成交紀錄
- [買外匯車・代購](${SITE}import-guide.html)：看現車、從國外找指定的車（日本、韓國車源）
- [買中古車・二手車](${SITE}used-cars.html)：國內二手車買賣，進口車、國產車都有；在店車都有 Goo 鑑定報告
- [車款購買指南總覽](${SITE}guides.html)：各車系的世代差異、規格、看車重點，附在店車與成交紀錄
- [高價收車](${SITE}services.html)：高價收購各式車輛，BMW、賓士、保時捷、MINI 都可以估價
- [保養資訊](${SITE}maintenance.html)：進口車保養建議
- [關於與聯絡](${SITE}about.html)：主要品牌、Goo 鑑定報告、公司資料、地址、電話、地圖

## English pages

- [FUN CAR in English](${SITE}en/)：Import and used car dealer in Hsinchu for international residents; cars in stock, phone and LINE in English
- [Buying a car in Taiwan as a foreigner](${SITE}en/buying-a-car-in-taiwan.html)：documents, registration, driver's licence, insurance, annual taxes, selling when you leave Taiwan

## 車款購買指南

${GUIDES.filter(g => fs.existsSync(g.file)).map(g => `- [${g.label}](${SITE}${g.file})：${g.blurb}`).join('\n')}

## 機器可讀資料

- [完整車輛資料 inventory.json](${SITE}inventory.json)：所有車輛的狀態、規格、價格說明與照片網址，每次網站更新時同步產生（最後更新 ${LASTMOD['inventory.json'].date}）

${sec('在店現車', 'in-stock')}
${sec('即將到港', 'coming')}
${sec('成交紀錄', 'sold')}`.replace(/\n{3,}/g, '\n\n');
  fs.writeFileSync('llms.txt', txt.trimEnd() + '\n');
  console.log('  built   llms.txt');
}

// ============================================================
// 執行
// ============================================================
console.log('SSG 預渲染中…');
inject('index.html',      'data-showcase="in-stock"', brandCards());
inject('index.html',      'data-showcase-dots',       brandDots());
inject('index.html',      'data-car-grid="sold"',     grid('sold'));
inject('index.html',      'data-ssg="ticker"',        tickerHTML());
inject('inventory.html',  'data-car-grid="in-stock"', grid('in-stock'));
inject('sold.html',       'data-car-grid="sold"',     grid('sold'));
inject('inventory.html',  'data-ssg="inventory-coming"', grid('coming'));
inject('inventory.html',  'data-filter-count',        `共 ${byStatus('in-stock').length} 輛`);
inject('inventory.html',  'data-ssg="inventory-by-brand"', byBrandHTML());
// 國內車的車源寫法：在店的放中古車頁；其他車源（韓國、日本、'—'）放外匯車頁
const LOCAL_ORIGINS = ['總代理', '國產', '國內'];
const isLocal = c => LOCAL_ORIGINS.includes((c.specs || {}).origin);
// 買外匯車頁：全店台數，並說明國內中古車放在另一頁
const buyLive = byStatus('in-stock');
const buyLocal = buyLive.filter(isLocal);
const buyCount = [['benz', '賓士'], ['bmw', 'BMW'], ['porsche', '保時捷'], ['mini', 'MINI']].map(([b, zh]) => [zh, buyLive.filter(c => c.brand === b).length])
  // 其他品牌也要算進去，加起來才等於全店台數
  .concat(Object.entries(buyLive.filter(c => c.brand === 'other').reduce((n, c) => { const k = makeOf(c) || '其他品牌'; n[k] = (n[k] || 0) + 1; return n; }, {})))
  .filter(x => x[1]).map(x => x.join(' ') + ' 台').join('、');
inject('import-guide.html', 'data-ssg="buy-stock-note"', `<strong>現車：</strong><a href="inventory.html">全店現在在店 ${buyLive.length} 台</a>，其中${buyCount}。${buyLocal.length ? `國內中古車 ${buyLocal.length} 台放在<a href="used-cars.html#stock">買中古車</a>那一頁。` : ''}`);
// 內頁最上面的跑馬燈：中古車頁放國內車，外匯車頁放其他在店車，賣車頁放成交紀錄
inject('used-cars.html',    'data-ssg="ticker-used"',   tickerHTML(buyLocal, '<p class="ticker-empty">現在店裡沒有國內中古車的現車。可以<a href="#find">請我們幫你找</a>，或先看<a href="inventory.html">全部在店車款</a>。</p>'));
inject('used-cars.html',    'data-ssg="used-note"',     buyLocal.length ? '這幾台是國內的中古車，賣掉就會換。' : '');
inject('import-guide.html', 'data-ssg="ticker-import"', tickerHTML(buyLive.filter(c => !isLocal(c))));
inject('services.html',     'data-ssg="ticker-sold"',   tickerHTML(byStatus('sold')));
inject('about.html',      'data-fact-card',           factCard());
bakeGuides();
inject('guides.html',     'data-ssg="guide-list"',    guideList());
injectLd('inventory.html', 'inventory', itemListLd('FUN CAR 貿鑫國際車業 在店與即將到港車款', 'inventory.html', [...byStatus('in-stock'), ...byStatus('coming')]));
injectLd('sold.html',      'sold',      itemListLd('FUN CAR 貿鑫國際車業 成交紀錄', 'sold.html', byStatus('sold')));
inject('en/index.html',   'data-ssg="en-in-stock"',   enGrid('in-stock'));
inject('en/index.html',   'data-ssg="en-coming"',     enGrid('coming'));
buildCarPages();
buildSitemap();
buildInventoryJson();
buildLlmsTxt();
saveLastmod();
console.log('完成。in-stock:'+byStatus('in-stock').length+' sold:'+byStatus('sold').length+' coming:'+byStatus('coming').length+' brands:'+SHOWCASE_BRANDS.length);
