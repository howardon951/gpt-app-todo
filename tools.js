import { z } from "zod";
import { createToolResult, supabaseStore, withDedupe } from "./store.js";

const OPENAI_API_KEY = process.env.OPENAI_API_KEY ?? "";
const OPENAI_MODEL = process.env.OPENAI_MODEL ?? "gpt-4o-mini";

const SYSTEM_PROMPT = `你是行銷頁產生器。請根據提供的「商品資訊」與「使用者需求」輸出完整 HTML。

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

輸出只能是 HTML，不能包含多餘說明文字。`;

const ALLOWED_TAGS = new Set([
  "html",
  "head",
  "body",
  "meta",
  "title",
  "style",
  "section",
  "div",
  "h1",
  "h2",
  "h3",
  "p",
  "ul",
  "ol",
  "li",
  "a",
  "img",
  "strong",
  "em",
  "span",
]);

const ALLOWED_ATTRS = {
  a: new Set(["href", "target", "rel"]),
  img: new Set(["src", "alt", "loading"]),
  meta: new Set(["charset", "name", "content"]),
  html: new Set(["lang"]),
};

const truncate = (text, max) => {
  if (!text) return "";
  return text.length > max ? `${text.slice(0, max)}...` : text;
};

const stripHtml = (html) =>
  html
    .replace(/<script[\s\S]*?>[\s\S]*?<\/script>/gi, " ")
    .replace(/<style[\s\S]*?>[\s\S]*?<\/style>/gi, " ")
    .replace(/<[^>]+>/g, " ")
    .replace(/\s+/g, " ")
    .trim();

const sanitizeHtml = (html) => {
  if (!html) return "";

  let cleaned = html
    .replace(/<script[\s\S]*?>[\s\S]*?<\/script>/gi, "")
    .replace(/\son\w+\s*=\s*("[^"]*"|'[^']*'|[^\s>]+)/gi, "")
    .replace(/(href|src)\s*=\s*("[^"]*"|'[^']*'|[^\s>]+)/gi, (match, attr, value) => {
      if (/javascript:/i.test(value)) return "";
      return `${attr}=${value}`;
    });

  cleaned = cleaned.replace(
    /<\/?([a-zA-Z0-9-]+)(\s[^>]*)?>/g,
    (match, tagName, attrText = "") => {
      const tag = tagName.toLowerCase();
      const isClosing = match.startsWith("</");

      if (!ALLOWED_TAGS.has(tag)) return "";
      if (isClosing) return `</${tag}>`;

      const allowed = ALLOWED_ATTRS[tag];
      if (!allowed || allowed.size === 0) {
        return `<${tag}>`;
      }

      const attrs = [];
      attrText.replace(
        /([a-zA-Z0-9-:]+)\s*=\s*("[^"]*"|'[^']*'|[^\s>]+)/g,
        (_, name, value) => {
          const lower = name.toLowerCase();
          if (!allowed.has(lower)) return "";
          if ((lower === "href" || lower === "src") && /javascript:/i.test(value)) {
            return "";
          }
          attrs.push(`${lower}=${value}`);
          return "";
        }
      );

      return attrs.length ? `<${tag} ${attrs.join(" ")}>` : `<${tag}>`;
    }
  );

  return cleaned.trim();
};

const buildConversationContext = (messages, limit = 20) => {
  const recent = messages.slice(-limit);
  return recent.map((m) => `${m.role}: ${m.content}`).join("\n");
};

const fetchPageText = async (sourceUrl) => {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 8000);

  try {
    const response = await fetch(sourceUrl, { signal: controller.signal });
    if (!response.ok) {
      throw new Error(`Fetch failed with status ${response.status}`);
    }
    const html = await response.text();
    return truncate(stripHtml(html), 8000);
  } finally {
    clearTimeout(timeout);
  }
};

const buildUserPrompt = ({ sourceUrl, pageContent, conversationContext }) => {
  return `source_url: ${sourceUrl}\n\n商品資訊（抓取整理）：\n${pageContent}\n\n使用者需求描述（摘要）：\n${conversationContext}`;
};

const extractOutputText = (data) => {
  if (!data) return "";
  if (typeof data.output_text === "string") return data.output_text;
  if (Array.isArray(data.output)) {
    const chunks = [];
    for (const item of data.output) {
      const content = item?.content ?? [];
      for (const part of content) {
        if (part?.text) chunks.push(part.text);
      }
    }
    return chunks.join("");
  }
  return "";
};

const generateHtmlWithOpenAI = async ({ sourceUrl, pageContent, conversationContext }) => {
  if (!OPENAI_API_KEY) {
    throw new Error("Missing OPENAI_API_KEY");
  }

  const userPrompt = buildUserPrompt({ sourceUrl, pageContent, conversationContext });

  const response = await fetch("https://api.openai.com/v1/responses", {
    method: "POST",
    headers: {
      Authorization: `Bearer ${OPENAI_API_KEY}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      model: OPENAI_MODEL,
      input: [
        { role: "system", content: [{ type: "text", text: SYSTEM_PROMPT }] },
        { role: "user", content: [{ type: "text", text: userPrompt }] },
      ],
      temperature: 0.5,
    }),
  });

  if (!response.ok) {
    const detail = await response.text();
    throw new Error(`OpenAI API error: ${response.status} ${detail}`);
  }

  const data = await response.json();
  const output = extractOutputText(data);
  if (!output) {
    throw new Error("Empty model output");
  }

  return output;
};

export const registerResources = () => {};

export const registerTools = (server) => {
  server.registerTool(
    "login_flow",
    {
      title: "Login Flow",
      description:
        "Handle the keyword trigger flow for starting a conversation and checking login.",
      inputSchema: {
        text: z.string().min(1).describe("User input text"),
        user_id: z.string().uuid().describe("User ID (from auth)"),
        conversation_id: z.string().optional().describe("Conversation ID"),
      },
    },
    withDedupe("login_flow", async ({ text, user_id, conversation_id }) => {
      if (!text.includes("小幫手")) {
        return createToolResult("No assistant trigger.", {
          action: "noop",
        });
      }

      if (!user_id) {
        return createToolResult("請先登入後再使用小幫手。", {
          action: "login_required",
        });
      }

      let user = null;
      try {
        user = await supabaseStore.verifyUserId(user_id);
      } catch (error) {
        return createToolResult("登入失敗，請確認使用者。", {
          action: "login_failed",
        });
      }

      if (!user) {
        return createToolResult("登入失敗，請確認使用者。", {
          action: "login_failed",
        });
      }

      if (!conversation_id) {
        const conversation = await supabaseStore.createConversation({
          userId: user_id,
          title: "小幫手對話",
        });

        return createToolResult("已建立新的對話。", {
          action: "conversation_created",
          conversation,
        });
      }

      const conversation = await supabaseStore.getConversation({
        conversationId: conversation_id,
        userId: user_id,
      });

      return createToolResult("對話已存在。", {
        action: "conversation_ready",
        conversation_id: conversation.id,
      });
    })
  );

  server.registerTool(
    "create_conversation",
    {
      title: "Create Conversation",
      description: "Create a new conversation for a user.",
      inputSchema: {
        user_id: z.string().min(1).describe("User ID"),
        title: z.string().optional().describe("Conversation title"),
      },
    },
    withDedupe("create_conversation", async ({ user_id, title }) => {
      const conversation = await supabaseStore.createConversation({
        userId: user_id,
        title: title?.trim() || "Untitled",
      });

      return createToolResult("Conversation created.", {
        conversation,
      });
    })
  );

  server.registerTool(
    "add_message",
    {
      title: "Add Message",
      description: "Add a message to a conversation.",
      inputSchema: {
        user_id: z.string().min(1).describe("User ID"),
        conversation_id: z.string().min(1).describe("Conversation ID"),
        role: z.enum(["user", "assistant"]).describe("Message role"),
        content: z.string().min(1).describe("Message content"),
      },
    },
    withDedupe("add_message", async ({ user_id, conversation_id, role, content }) => {
      const message = await supabaseStore.addMessage({
        conversationId: conversation_id,
        userId: user_id,
        role,
        content,
      });

      return createToolResult("Message added.", { message });
    })
  );

  server.registerTool(
    "generate_page",
    {
      title: "Generate Page",
      description: "Generate a marketing page HTML from a conversation and source URL.",
      inputSchema: {
        user_id: z.string().min(1).describe("User ID"),
        conversation_id: z.string().min(1).describe("Conversation ID"),
        source_url: z.string().url().describe("Source URL"),
        page_content: z.string().optional().describe("Optional fetched page content"),
      },
    },
    withDedupe(
      "generate_page",
      async ({ user_id, conversation_id, source_url, page_content }) => {
        const messages = await supabaseStore.listMessages({
          conversationId: conversation_id,
          userId: user_id,
          limit: 50,
        });

        const conversationContext = truncate(
          buildConversationContext(messages),
          4000
        );

        const pageContent = page_content
          ? truncate(page_content, 8000)
          : await fetchPageText(source_url);

        const rawHtml = await generateHtmlWithOpenAI({
          sourceUrl: source_url,
          pageContent,
          conversationContext,
        });

        const safeHtml = sanitizeHtml(rawHtml);

        const page = await supabaseStore.insertPage({
          conversationId: conversation_id,
          userId: user_id,
          sourceUrl: source_url,
          html: safeHtml,
          summary: null,
        });

        return createToolResult("Page generated.", {
          page_id: page.id,
          source_url: page.source_url,
          created_at: page.created_at,
        });
      }
    )
  );

  server.registerTool(
    "list_pages",
    {
      title: "List Pages",
      description: "List generated pages for a conversation.",
      inputSchema: {
        user_id: z.string().min(1).describe("User ID"),
        conversation_id: z.string().min(1).describe("Conversation ID"),
      },
    },
    withDedupe("list_pages", async ({ user_id, conversation_id }) => {
      const pages = await supabaseStore.listPages({
        conversationId: conversation_id,
        userId: user_id,
      });

      return createToolResult("Pages listed.", { pages });
    })
  );

  server.registerTool(
    "get_page",
    {
      title: "Get Page",
      description: "Get a generated page by page_id.",
      inputSchema: {
        user_id: z.string().min(1).describe("User ID"),
        page_id: z.string().min(1).describe("Page ID"),
      },
    },
    withDedupe("get_page", async ({ user_id, page_id }) => {
      const page = await supabaseStore.getPage({ pageId: page_id, userId: user_id });
      return createToolResult("Page retrieved.", { page });
    })
  );
};
