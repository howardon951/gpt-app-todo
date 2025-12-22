# 技術文件（Technical Spec）- AI 行銷頁產生器 v1

## 系統概覽
使用者登入後建立對話，貼上商品網址並點擊生成。後端使用 web tool 抓取內容後，透過 MCP 呼叫 LLM 產出固定模板 HTML，存入 Supabase，並回傳分享網址。

## 現有專案結構（對齊）
- `server.js`：MCP Server，提供 `/mcp` 端點
- `tools.js`：註冊 MCP 工具（目前為 Todo）
- `store.js`：記憶體資料存放（Todo）
- 目前尚未串接 Supabase，也沒有行銷頁生成流程

## 改造策略（ChatGPT -> MCP -> Supabase）
- 將 MCP 工具改為「對話/頁面生成/存檔」用途
- MCP Server 直接寫入 Supabase（取代記憶體 store）
- HTML 生成由 MCP 工具內部呼叫 LLM（已確認為本方案）

## 架構
- 前端：對話介面、生成按鈕、分享網址
- MCP Server（本專案）：提供對話/生成/存檔工具
- Supabase：Auth + Database（Storage 可選）

## MCP 工具清單（建議）
- `login_flow`：處理「小幫手」關鍵字觸發、登入檢查、建立對話
- `create_conversation`：建立對話並回傳 id
- `add_message`：新增訊息
- `generate_page`：抓取網址內容、生成 HTML、寫入 pages
- `list_pages`：列出某對話的頁面版本（可選）
- `get_page`：取得指定 page 的 HTML（可選）

## 生成資料來源策略
- 優先使用 ChatGPT 的 web tool 抓取網頁內容，再交由 MCP 工具生成與存檔
- 若 web tool 不可用，MCP Server 可用 `fetch` 做簡易抓取（fallback）

## 資料模型（Supabase）
### conversations
- id (uuid, pk)
- user_id (uuid, fk auth.users)
- title (text)
- created_at (timestamp)

### messages
- id (uuid, pk)
- conversation_id (uuid, fk)
- role (text: user/assistant)
- content (text)
- created_at (timestamp)

### pages
- id (uuid, pk)              // page-id
- conversation_id (uuid, fk)
- user_id (uuid)
- source_url (text)
- html (text)                 // 或存 Storage，這裡保存路徑
- summary (text, optional)
- created_at (timestamp)

## 環境變數（MCP Server）
- `SUPABASE_URL`
- `SUPABASE_SECRET_KEY`
- `OPENAI_API_KEY`
- `OPENAI_MODEL`（可選）
- `MCP_PORT`（可選，預設 8787）

## RLS 建議
- conversations：僅 owner 可讀寫
- messages：僅 owner 可讀寫
- pages：owner 可讀寫；公開閱讀走 API 或 view

## 生成流程
1. 使用者點擊「生成」
2. 後端取得 conversation 訊息與 source_url
3. web tool 抓取網址內容
4. 後端整理關鍵商品資訊
5. MCP LLM 產出固定模板 HTML
6. 驗證/消毒輸出（無 JS、白名單標籤）
7. 新增 pages 紀錄
8. 回傳分享網址 `/p/{page_id}`

## 關鍵字觸發流程（小幫手）
1. 前端偵測輸入是否包含「小幫手」
2. 呼叫 MCP `login_flow`，帶入 text、user_id、conversation_id（若有）
3. 若未登入：回傳 `login_required`
4. 若 user_id 無效：回傳 `login_failed`
5. 若未有對話：建立對話並回傳 conversation_id
6. 後續訊息改用 `add_message` / `generate_page`

> `login_flow` 會使用 Supabase Auth Admin API 驗證 user_id 是否存在。

## 固定模板（範例）
- Hero：商品名稱 + 短 slogan
- 產品摘要
- 賣點（3–5 點）
- 規格/功能整理
- CTA（導購連結）
- FAQ（可選）

## 輸出限制
- 禁止 `<script>`
- 禁止 inline JS（如 on* handlers）
- 限制外部資源
- 僅允許安全 HTML 標籤

## API 端點（草案）
- POST `/api/conversations`
- POST `/api/messages`
- POST `/api/generate`
  - body: conversation_id, source_url
  - returns: page_id, share_url
- GET `/p/{page_id}`（公開閱讀）

## 錯誤處理
- 網址抓取失敗：回傳提示，請使用者補關鍵資訊
- LLM 輸出不合格：可重試一次或提示重新生成

## 安全
- HTML 存前消毒
- URL 格式驗證與簡單 allowlist
- 生成 API 限速

## 版本策略
- 每次生成都新增 pages 紀錄
- pages 透過 conversation_id 保留歷史
