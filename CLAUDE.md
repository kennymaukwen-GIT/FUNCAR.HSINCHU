# FUN CAR 貿鑫國際車業官網：工作規則

純靜態網站（HTML + CSS + JS），推到 `main` 後 Vercel 自動部署到 https://www.funcar-hsinchu.com.tw/ 。
資料夾結構與新增車輛的完整步驟見 README.md。

## 車輛資料和照片由 firstglance 後台管理（負責人指示，2026-12-30 起）

- **Claude 不可直接修改車輛資料和車輛照片**，本檔和 README 其他段落提到的上架、下架、改價、標已售出、換照片步驟都以這一條為準。
- 不改的檔案：`js/cars.js`、`data/equipment.json`、`images/cars/` 底下的照片。車子的資料有錯，告訴負責人，請他到 firstglance 後台改。
- 官網的其他文字和版面照舊由 Claude 處理。改完仍要執行 `node build-seo.js`（它只讀車輛資料，重新產生網頁）。
- 後台可能隨時更新網站，改檔和推送前先 `git fetch origin main` 並合併最新內容；自動產生的檔案有衝突時，合併後重新執行 `node build-seo.js`。

## 修改網站的固定流程

1. （車輛資料和照片由後台管理，見上一段）資料放在 `js/cars.js`；車頁的馬力、扭力、排氣量、重點配備與完整配備清單在 `data/equipment.json`（以車輛 id 對應，沒有資料的車會顯示一般規格表）。里程以 `js/cars.js` 為準。照片放 `images/cars/<品牌>/<車輛id>/`，依顯示順序命名 `01.jpg`、`02.jpg`…，`01.jpg` 是封面。
2. 改完執行 `node build-seo.js`。它會更新列表頁車卡、`cars/<id>.html` 車輛靜態頁、關於頁的公司資料表、`sitemap.xml`、`llms.txt`、`inventory.json`。
   - 不要手動修改 `cars/` 底下的 HTML、`sitemap.xml`、`llms.txt`、`inventory.json`，下次建置會被覆蓋。
   - `data/lastmod.json` 記每個網址的最後修改日期，由程式自動更新（內容有變才換日期），要一起提交，不要刪。
   - 車款指南「新竹哪裡可以看／找…現車？」的答案由程式依車輛資料產生，不要手改。
3. 改到 `css/style.css`、`js/main.js`、`js/cars.js` 時，把所有 HTML 裡對應的 `?v=` 版本號加 1。
4. 推送前用 `python3 server.py` 在本機啟動，並用瀏覽器實測：0 破圖、0 JavaScript 錯誤。
5. 推送到 `main` 後，確認該 commit 在 GitHub 上的 Vercel 狀態為 success。

## 上線方式（網站負責人已同意）

- **日常小改動直接推 `main`**：改公司資料、修錯字。測試通過就推。
- **大改動先推分支、開 PR**：改版面或樣式、改 `js/main.js` 或 `build-seo.js` 的邏輯、大範圍 SEO 調整、新增頁面、改 `vercel.json`。等 Vercel 預覽網址給負責人確認後才合併。
- 不確定屬於哪一類時，當作大改動處理。

## 公司資料

- 集中在 `build-seo.js` 開頭的 `DEALER` 設定，改一次全站同步：登記名稱、統一編號、地址、電話、營業時間、Google 地圖、8891 連結、Google 評分。
- 名稱、地址、電話、營業時間必須全站一致，也要和 Google 商家、8891、臉書一致。
- 頁尾、首頁商家結構化資料裡也寫有營業時間，修改時要一起改。

## 內容原則

- `data/equipment.json` 的文字會直接顯示給客人看，不要寫「待確認」「FB 原文作」這類內部註記。
- 車輛規格、價格、車源、鑑定內容只寫有根據的事實。不確定的欄位填 `'—'`，網站會顯示「洽詢」。
- 馬力寫引擎馬力，不要把 48V 電動輔助的馬力加進去（例：GLC 43 寫 421，不寫 435；GLC 300 寫 258，不寫 281）。同一款車在車頁和指南的數字要一致。
- 「韓規、加規、美規、滿配」這類規格字眼，只有確認該車符合時才能使用。
- 不要把 Google 或其他平台的評分寫進結構化資料的 aggregateRating 或 review，評分只用一般文字呈現。
- 新車要拿到 Goo 鑑定報告，才可以把 `status` 設成 `'in-stock'`，因為在店車的頁面會自動寫「這台車有 Goo 鑑定報告，客人可以看」。
- 車源寫「日本、韓國與國內二手車」，不寫美規、加規、歐規車源。買車頁不寫法規。
- `specs.origin` 會顯示在車頁，也決定車出現在哪一頁：`'總代理'`、`'國產'`、`'國內'` 的在店車在 `used-cars.html`，其他（`'韓國'`、`'日本'`、`'—'`）在 `import-guide.html`。車源要負責人確認過才填。
- `import-guide.html`、`services.html`、`used-cars.html` 的「重點整理」在 HTML 裡要排在跑馬燈前面，畫面順序由 `.cars-first` 控制，不要對調。
- 已售車輛不要刪除，把 `status` 改成 `'sold'`、`price` 改成 `'已售出'`，車輛頁會自動變成成交紀錄。

## 轉址

`vercel.json` 設定了舊網址的永久轉址：`car-detail.html?id=<車輛id>` 轉到 `cars/<車輛id>.html`，`models.html` 與 `contact.html` 轉到 `about.html#contact`，`incoming.html` 轉到 `inventory.html#coming`，`import-tax-calculator.html` 轉到 `import-guide.html`。不要刪除。
