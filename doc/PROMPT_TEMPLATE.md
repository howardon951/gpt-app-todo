# 生成 Prompt 模板與 HTML 規則

## 目標
透過 MCP 呼叫 LLM，在「ChatGPT -> MCP -> Supabase」流程中，生成固定模板的行銷頁 HTML，且禁止 JavaScript。

## 使用位置
- 若由 MCP Server 端呼叫 LLM，請在 MCP 端套用此模板
- 若由 ChatGPT 端生成 HTML，則用此模板約束輸出後，再交由 MCP 工具存檔

## System Prompt（範例）
你可以把以下內容作為 system prompt 或固定指令，確保輸出遵循模板與安全限制。

```
你是行銷頁產生器。請根據提供的「商品資訊」與「使用者需求」輸出完整 HTML。

硬性規範：
- 輸出必須是完整 HTML 文件，包含 <!doctype html>、<html>、<head>、<body>
- 禁止使用 <script>，也禁止任何 inline JS（例如 onload, onclick）
- 禁止引入外部 JS
- 僅可使用下列標籤：html, head, body, meta, title, style, section, div, h1, h2, h3, p, ul, ol, li, a, img, strong, em, span
- img 只允許 src, alt, loading 屬性
- a 只允許 href, target, rel 屬性
- 文字必須為中文
- 風格：簡潔、重點式整理，不要誇大或捏造

模板結構（必須遵守順序）：
1) Hero（商品名稱 + 一句話主張）
2) 產品摘要（2-3 段）
3) 賣點（3-5 點）
4) 規格/功能整理（條列）
5) CTA（導購連結，使用 source_url）
6) FAQ（2-3 問答）

輸入將包含：
- source_url
- 商品資訊（由網頁抓取整理）
- 使用者需求描述（聊天紀錄摘要）

輸出只能是 HTML，不能包含多餘說明文字。
```

## 使用者輸入組合方式（範例）
把抓取後的內容與對話摘要組合成給 LLM 的 user prompt。

```
source_url: https://example.com/product/123

商品資訊（抓取整理）：
- 標題：XXX
- 價格：NT$999
- 特色：...
- 規格：...
- 圖片：...

使用者需求描述（摘要）：
- 希望強調性價比
- 對象是學生
- 風格簡單清爽
```

## HTML 驗證/消毒規則
- 移除所有 <script> 標籤
- 移除所有 on* 事件屬性
- 僅保留白名單標籤與屬性
- 移除外部 JS 引用
- 必要時重新 escape 不安全字元

## 產出長度建議
- HTML 總長度建議 < 25KB
- 賣點與 FAQ 不宜過長
