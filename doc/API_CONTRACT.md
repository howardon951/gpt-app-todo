# API Contract（草案）

本應用流程為 ChatGPT -> MCP -> Supabase。已確認由 MCP Server 端呼叫 LLM 生成 HTML；前端若需要 REST 介面可保留 API。

## MCP 工具契約（建議）

### 0) login_flow
Input
```json
{
  "text": "小幫手，幫我做行銷頁",
  "user_id": "uuid",
  "conversation_id": "uuid (可選)"
}
```
Output (未登入)
```json
{
  "action": "login_required"
}
```
Output (登入失敗)
```json
{
  "action": "login_failed"
}
```
Output (建立新對話)
```json
{
  "action": "conversation_created",
  "conversation": {
    "id": "uuid"
  }
}
```

### 1) create_conversation
Input
```json
{
  "title": "我的商品行銷頁"
}
```
Output
```json
{
  "id": "uuid",
  "title": "我的商品行銷頁",
  "created_at": "2026-01-01T12:00:00Z"
}
```

### 2) add_message
Input
```json
{
  "conversation_id": "uuid",
  "role": "user",
  "content": "我想主打性價比，對象是學生。"
}
```
Output
```json
{
  "id": "uuid",
  "conversation_id": "uuid",
  "role": "user",
  "content": "...",
  "created_at": "2026-01-01T12:01:00Z"
}
```

### 3) generate_page
Input
```json
{
  "conversation_id": "uuid",
  "source_url": "https://example.com/product/123",
  "page_content": "（可選）已抓取的網頁摘要"
}
```
Output
```json
{
  "page_id": "uuid",
  "share_url": "https://yourdomain.com/p/uuid"
}
```

## REST API（可選）

## 1) 建立對話
**POST** `/api/conversations`

Request
```json
{
  "title": "我的商品行銷頁"
}
```

Response
```json
{
  "id": "uuid",
  "title": "我的商品行銷頁",
  "created_at": "2026-01-01T12:00:00Z"
}
```

## 2) 新增訊息
**POST** `/api/messages`

Request
```json
{
  "conversation_id": "uuid",
  "role": "user",
  "content": "我想主打性價比，對象是學生。"
}
```

Response
```json
{
  "id": "uuid",
  "conversation_id": "uuid",
  "role": "user",
  "content": "...",
  "created_at": "2026-01-01T12:01:00Z"
}
```

## 3) 生成行銷頁
**POST** `/api/generate`

Request
```json
{
  "conversation_id": "uuid",
  "source_url": "https://example.com/product/123"
}
```

Response
```json
{
  "page_id": "uuid",
  "share_url": "https://yourdomain.com/p/uuid"
}
```

## 4) 公開頁面讀取
**GET** `/p/{page_id}`

Response (text/html)
```
<html>...</html>
```

## 錯誤回應
```json
{
  "error": {
    "code": "FETCH_FAILED",
    "message": "無法抓取該網址內容，請提供關鍵資訊"
  }
}
```

## 生成流程說明
1. 後端讀取 conversation + messages
2. web tool 抓取 source_url
3. 組合 prompt，呼叫 MCP LLM
4. 驗證/消毒 HTML
5. 存入 Supabase pages
6. 回傳 share_url
