# Edge Function 生成流程（Supabase）

## 目標
透過 Supabase Edge Function 實作「生成行銷頁」流程，串接 ChatGPT -> MCP -> Supabase，並回傳分享網址。

> 已確認「MCP Server 直接生成並寫入 Supabase」為主要方案；本文件保留 Edge Function 作為 API 層的替代方案。

## 觸發方式
- 前端呼叫 `POST /api/generate`（轉發到 Supabase Edge Function）

## 高階流程
1. 驗證使用者身份（JWT）
2. 讀取 conversation + messages
3. 使用 web tool 抓取 source_url
4. 整理商品資訊與對話摘要
5. 呼叫 MCP Server 或 LLM 生成 HTML
6. 檢查/消毒 HTML（移除 JS）
7. 寫入 pages 表（新增一筆）
8. 回傳 `page_id` + `share_url`

## 詳細步驟

### 1) Auth 驗證
- 從 `Authorization: Bearer <token>` 解析 JWT
- 驗證 `auth.uid()`
- 失敗回傳 401

### 2) 讀取對話與訊息
- `conversation_id` 驗證是否屬於使用者
- 讀取 messages（可限制最近 N 筆）

### 3) 網址抓取（web tool）
- 對 `source_url` 做格式驗證
- 呼叫 web tool 抓取內容
- 失敗：回傳錯誤 `FETCH_FAILED` 並提示補資料

### 4) 商品資訊整理
- 從抓取內容擷取：標題、價格、規格、特色、圖片
- 若資訊不足，保留空值，避免捏造

### 5) 呼叫 MCP LLM 生成 HTML
可採二擇一：
- 方案 A：Edge Function 直接呼叫 LLM（需模型 API key）
- 方案 B：Edge Function 呼叫 MCP Server 的 `generate_page` 工具

不論方案，皆需使用固定 prompt 與輸出限制（無 JS）。

### 6) HTML 安全檢查
- 移除 `<script>`
- 移除 `on*` 事件
- 僅保留白名單標籤與屬性

### 7) 寫入 Supabase
- `pages.insert({ conversation_id, user_id, source_url, html, summary })`

### 8) 回傳結果
- `page_id` + `share_url`

## 錯誤處理策略
- Auth 失敗：401
- RLS 擋下：403
- URL 抓取失敗：400（FETCH_FAILED）
- LLM 生成失敗：500（GEN_FAILED）
- HTML 驗證失敗：500（HTML_INVALID）

## 伪代碼（示意）
```
const { conversation_id, source_url } = await req.json()
const user = await verifyJwt(req)

const convo = await db.conversations.find(conversation_id, user.id)
const messages = await db.messages.list(conversation_id)

const pageContent = await webTool.fetch(source_url)
if (!pageContent) return error("FETCH_FAILED")

const summary = summarize(pageContent, messages)
const html = await generateHtml({ summary, source_url }) // LLM 或 MCP

const safeHtml = sanitize(html)
const page = await db.pages.insert({ ... })

return { page_id: page.id, share_url: `/p/${page.id}` }
```
