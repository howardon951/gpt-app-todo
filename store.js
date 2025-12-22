import { createClient } from "@supabase/supabase-js";
import { createHash } from "node:crypto";

const supabaseUrl = process.env.SUPABASE_URL ?? "";
const supabaseKey = process.env.SUPABASE_SECRET_KEY ?? "";

const ensureSupabaseConfig = () => {
  if (!supabaseUrl || !supabaseKey) {
    throw new Error("Missing SUPABASE_URL or SUPABASE_SECRET_KEY");
  }
};

const supabase = (() => {
  ensureSupabaseConfig();
  return createClient(supabaseUrl, supabaseKey, {
    auth: { persistSession: false },
  });
})();

const requireConversationOwner = async (conversationId, userId) => {
  const { data, error } = await supabase
    .from("conversations")
    .select("id,user_id")
    .eq("id", conversationId)
    .eq("user_id", userId)
    .maybeSingle();

  if (error) throw error;
  if (!data) throw new Error("Conversation not found or access denied");
  return data;
};

export const supabaseStore = {
  verifyUserId: async (userId) => {
    const { data, error } = await supabase.auth.admin.getUserById(userId);
    if (error) throw error;
    return data?.user ?? null;
  },

  getConversation: async ({ conversationId, userId }) => {
    const { data, error } = await supabase
      .from("conversations")
      .select("*")
      .eq("id", conversationId)
      .eq("user_id", userId)
      .maybeSingle();

    if (error) throw error;
    if (!data) throw new Error("Conversation not found or access denied");
    return data;
  },

  createConversation: async ({ userId, title }) => {
    const { data, error } = await supabase
      .from("conversations")
      .insert({ user_id: userId, title })
      .select("*")
      .single();

    if (error) throw error;
    return data;
  },

  addMessage: async ({ conversationId, userId, role, content }) => {
    await requireConversationOwner(conversationId, userId);

    const { data, error } = await supabase
      .from("messages")
      .insert({
        conversation_id: conversationId,
        role,
        content,
      })
      .select("*")
      .single();

    if (error) throw error;
    return data;
  },

  listMessages: async ({ conversationId, userId, limit = 50 }) => {
    await requireConversationOwner(conversationId, userId);

    const { data, error } = await supabase
      .from("messages")
      .select("*")
      .eq("conversation_id", conversationId)
      .order("created_at", { ascending: true })
      .limit(limit);

    if (error) throw error;
    return data ?? [];
  },

  insertPage: async ({ conversationId, userId, sourceUrl, html, summary }) => {
    await requireConversationOwner(conversationId, userId);

    const { data, error } = await supabase
      .from("pages")
      .insert({
        conversation_id: conversationId,
        user_id: userId,
        source_url: sourceUrl,
        html,
        summary,
      })
      .select("*")
      .single();

    if (error) throw error;
    return data;
  },

  listPages: async ({ conversationId, userId }) => {
    await requireConversationOwner(conversationId, userId);

    const { data, error } = await supabase
      .from("pages")
      .select("id,source_url,created_at")
      .eq("conversation_id", conversationId)
      .eq("user_id", userId)
      .order("created_at", { ascending: false });

    if (error) throw error;
    return data ?? [];
  },

  getPage: async ({ pageId, userId }) => {
    const { data, error } = await supabase
      .from("pages")
      .select("*")
      .eq("id", pageId)
      .eq("user_id", userId)
      .single();

    if (error) throw error;
    return data;
  },
};

export const createToolResult = (message, structuredContent = {}) => ({
  content: message ? [{ type: "text", text: message }] : [],
  structuredContent,
});

const DEDUPE_TTL_MS = 3000;
const recentCalls = new Map();

const makeDedupeKey = (toolName, args) => {
  const payload = JSON.stringify(args ?? {});
  const hash = createHash("sha256")
    .update(`${toolName}|${payload}`)
    .digest("hex");
  return `${toolName}:${hash}`;
};

export const withDedupe = (toolName, handler) => async (args) => {
  const key = makeDedupeKey(toolName, args);
  const cached = recentCalls.get(key);

  if (cached && cached.expiresAt > Date.now()) {
    return cached.result;
  }

  const result = await handler(args);
  recentCalls.set(key, { result, expiresAt: Date.now() + DEDUPE_TTL_MS });
  return result;
};
