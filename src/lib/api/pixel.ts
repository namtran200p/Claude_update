import { createServerFn } from "@tanstack/react-start";
import { getRequest } from "@tanstack/react-start/server";
import { z } from "zod";
import { authMiddleware } from "@/lib/auth/middleware";
import { getSql } from "@/lib/db";
import type { AIKeyProvider, GeminiKeyStatus, PixelKeyProvider, SearchKeyProvider } from "@/lib/pixel-store";

const providerSchema = z.enum(["gemini", "groq", "openrouter", "tavily", "jina"]);
const keyIdSchema = z.string().min(1).max(100);
const SHARED_OWNER = "shared";
const MAX_CONCURRENT_KEY_CHECKS = 5;
const isAIProvider = (provider: PixelKeyProvider): provider is AIKeyProvider =>
  provider === "gemini" || provider === "groq" || provider === "openrouter";
const isSearchProvider = (provider: PixelKeyProvider): provider is SearchKeyProvider =>
  provider === "tavily" || provider === "jina";
export const PIXEL_SETTINGS_QUERY_KEY = ["pixel-settings"] as const;

export type PixelKeyMetadata = {
  id: string;
  provider: PixelKeyProvider;
  name: string;
  status: GeminiKeyStatus;
  checkedAt: string | null;
  hint: string;
  sortOrder: number;
};

export type PixelSettingsPayload = {
  keys: PixelKeyMetadata[];
  mandatoryRules: string;
  memories: string;
};

export type PixelStreamDone = {
  conversationId: string;
  answer: string;
  memorySuggestion?: string;
  sources?: { title: string; url: string; publishedDate?: string }[];
};

export async function streamPixelMessage({
  data,
  signal,
  onChunk,
}: {
  data: {
    conversationId?: string;
    prompt: string;
    portfolioContext: string;
    portfolioSymbols: string[];
    forceWebSearch?: boolean;
  };
  signal?: AbortSignal;
  onChunk: (text: string) => void;
}): Promise<PixelStreamDone> {
  const { getBearerToken } = await import("@/lib/auth/client");
  const bearerToken = getBearerToken();
  const response = await fetch("/api/pixel-stream", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      ...(bearerToken ? { Authorization: `Bearer ${bearerToken}` } : {}),
    },
    body: JSON.stringify(data),
    signal,
  });
  if (!response.ok) {
    const result = await response.json().catch(() => null) as { message?: string } | null;
    throw new Error(result?.message || `Không gửi được yêu cầu tới AI (${response.status}).`);
  }
  const reader = response.body?.getReader();
  if (!reader) throw new Error("Không nhận được stream phản hồi.");

  const decoder = new TextDecoder();
  let buffer = "";
  let done: PixelStreamDone | undefined;
  const processBlock = (block: string) => {
    const lines = block.split("\n");
    const event = lines.find((line) => line.startsWith("event:"))?.slice(6).trim();
    const payload = lines
      .filter((line) => line.startsWith("data:"))
      .map((line) => line.slice(5).trimStart())
      .join("\n");
    if (!event || !payload) return;
    const parsed = JSON.parse(payload) as {
      text?: string;
      message?: string;
      conversationId?: string;
      answer?: string;
      memorySuggestion?: string;
      sources?: PixelStreamDone["sources"];
    };
    if (event === "chunk" && parsed.text) {
      onChunk(parsed.text);
    } else if (event === "error") {
      throw new Error(parsed.message || "Không thể kết nối tới AI.");
    } else if (
      event === "done"
      && typeof parsed.conversationId === "string"
      && typeof parsed.answer === "string"
    ) {
      done = {
        conversationId: parsed.conversationId,
        answer: parsed.answer,
        ...(parsed.memorySuggestion
          ? { memorySuggestion: parsed.memorySuggestion }
          : {}),
        ...(parsed.sources ? { sources: parsed.sources } : {}),
      };
    }
  };

  while (true) {
    const { done: readerDone, value } = await reader.read();
    buffer += decoder.decode(value, { stream: !readerDone });
    buffer = buffer.replace(/\r\n/g, "\n");
    let boundary = buffer.indexOf("\n\n");
    while (boundary >= 0) {
      processBlock(buffer.slice(0, boundary));
      buffer = buffer.slice(boundary + 2);
      boundary = buffer.indexOf("\n\n");
    }
    if (readerDone) {
      if (buffer.trim()) processBlock(buffer);
      break;
    }
  }
  if (!done) throw new Error("AI kết thúc stream nhưng không trả dữ liệu hoàn tất.");
  return done;
}

export type PixelConversationSummary = {
  id: string;
  title: string;
  updatedAt: string;
  messageCount: number;
};

export type PixelConversationMessage = {
  id: string;
  role: "user" | "pixel";
  content: string;
  createdAt: string;
};

function maskKey(value: string) {
  const text = value.trim();
  if (text.length <= 8) return "••••••••";
  return `${text.slice(0, 4)}••••${text.slice(-4)}`;
}

async function hintFromRow(row: Record<string, unknown>, rawKey?: string) {
  if (rawKey) return maskKey(rawKey);
  if (!row.key_ciphertext || !row.key_nonce || !row.key_auth_tag) return "••••••••";
  const { decryptSecret } = await import("@/lib/pixel-encryption.server");
  return maskKey(
    decryptSecret({
      ciphertext: String(row.key_ciphertext),
      nonce: String(row.key_nonce),
      authTag: String(row.key_auth_tag),
    }),
  );
}

async function mapKey(row: Record<string, unknown>, rawKey?: string): Promise<PixelKeyMetadata> {
  return {
    id: String(row.id),
    provider: String(row.provider) as PixelKeyProvider,
    name: String(row.name),
    status: String(row.status) as GeminiKeyStatus,
    checkedAt: row.checked_at == null ? null : String(row.checked_at),
    hint: await hintFromRow(row, rawKey),
    sortOrder: Number(row.sort_order ?? 0),
  };
}

export const fetchPixelSettings = createServerFn({ method: "GET" })
  .middleware([authMiddleware])
  .handler(async (): Promise<PixelSettingsPayload> => {
    const sql = await getSql();
    const [keys, preferences] = await Promise.all([
      sql`select id, provider, name, status, checked_at, sort_order, key_ciphertext, key_nonce, key_auth_tag from pixel_ai_keys where user_id = ${SHARED_OWNER} order by sort_order, created_at`,
      sql`select mandatory_rules, memories from pixel_preferences where user_id = ${SHARED_OWNER}`,
    ]);
    return {
      keys: await Promise.all(keys.map((row) => mapKey(row as Record<string, unknown>))),
      mandatoryRules: String(preferences[0]?.mandatory_rules ?? ""),
      memories: String(preferences[0]?.memories ?? ""),
    };
  });

export const savePixelKey = createServerFn({ method: "POST" })
  .middleware([authMiddleware])
  .validator(z.object({
    id: keyIdSchema.optional(),
    provider: providerSchema,
    name: z.string().trim().min(1).max(80),
    key: z.string().trim().max(500).optional(),
  }))
  .handler(async ({ data }): Promise<PixelKeyMetadata> => {
    const sql = await getSql();
    const { randomUUID } = await import("node:crypto");
    const id = data.id ?? randomUUID();
    const existing = data.id
      ? await sql`select id, provider from pixel_ai_keys where id = ${id} and user_id = ${SHARED_OWNER}`
      : [];

    if (data.id && existing.length === 0) {
      throw new Error("Không tìm thấy API key cần cập nhật.");
    }
    if (existing.length > 0 && !data.key) {
      if (String(existing[0]?.provider) !== data.provider) {
        throw new Error("Cần nhập API key mới khi đổi nhà cung cấp.");
      }
      const rows = await sql`
        update pixel_ai_keys set name = ${data.name}, updated_at = now()
        where id = ${id} and user_id = ${SHARED_OWNER}
        returning id, provider, name, status, checked_at, sort_order, key_ciphertext, key_nonce, key_auth_tag
      `;
      return await mapKey(rows[0] as Record<string, unknown>);
    }
    if (!data.key) throw new Error("Hãy nhập API key.");

    const { encryptSecret } = await import("@/lib/pixel-encryption.server");
    const encrypted = encryptSecret(data.key);
    const rows = existing.length > 0
      ? await sql`
          update pixel_ai_keys
          set provider = ${data.provider}, name = ${data.name},
              key_ciphertext = ${encrypted.ciphertext}, key_nonce = ${encrypted.nonce},
              key_auth_tag = ${encrypted.authTag}, status = 'untested',
              checked_at = null, updated_at = now()
          where id = ${id} and user_id = ${SHARED_OWNER}
          returning id, provider, name, status, checked_at, sort_order, key_ciphertext, key_nonce, key_auth_tag
        `
      : await sql`
          insert into pixel_ai_keys
            (id, user_id, provider, name, key_ciphertext, key_nonce, key_auth_tag, sort_order)
          values
            (${id}, ${SHARED_OWNER}, ${data.provider}, ${data.name},
             ${encrypted.ciphertext}, ${encrypted.nonce}, ${encrypted.authTag},
             (select coalesce(max(sort_order), -1) + 1 from pixel_ai_keys where user_id = ${SHARED_OWNER}))
          returning id, provider, name, status, checked_at, sort_order, key_ciphertext, key_nonce, key_auth_tag
        `;
    return await mapKey(rows[0] as Record<string, unknown>);
  });

export const deletePixelKey = createServerFn({ method: "POST" })
  .middleware([authMiddleware])
  .validator(z.object({ id: keyIdSchema }))
  .handler(async ({ data }): Promise<{ deleted: true }> => {
    const sql = await getSql();
    const rows = await sql`
      delete from pixel_ai_keys where id = ${data.id} and user_id = ${SHARED_OWNER}
      returning id
    `;
    if (rows.length === 0) throw new Error("Không tìm thấy API key cần xóa.");
    return { deleted: true };
  });

export const reorderPixelKeys = createServerFn({ method: "POST" })
  .middleware([authMiddleware])
  .validator(z.object({
    ids: z.array(keyIdSchema).max(100).refine(
      (ids) => new Set(ids).size === ids.length,
      "Danh sách thứ tự API key bị trùng.",
    ),
  }))
  .handler(async ({ data }): Promise<{ reordered: true }> => {
    const sql = await getSql();
    const rows = await sql`
      select id from pixel_ai_keys where user_id = ${SHARED_OWNER}
    `;
    const currentIds = rows.map((row) => String(row.id));
    if (data.ids.length !== currentIds.length || data.ids.some((id) => !currentIds.includes(id))) {
      throw new Error("Danh sách thứ tự API key không khớp với dữ liệu hiện tại.");
    }
    await sql.transaction(async (tx) => {
      for (const [sortOrder, id] of data.ids.entries()) {
        await tx`
          update pixel_ai_keys set sort_order = ${sortOrder}, updated_at = now()
          where id = ${id} and user_id = ${SHARED_OWNER}
        `;
      }
    });
    return { reordered: true };
  });

export const testAllPixelKeys = createServerFn({ method: "POST" })
  .middleware([authMiddleware])
  .handler(async (): Promise<{
    results: { id: string; status: GeminiKeyStatus | null; checkedAt: string | null; error?: string }[];
  }> => {
    const sql = await getSql();
    const rows = await sql`
      select id, provider, key_ciphertext, key_nonce, key_auth_tag
      from pixel_ai_keys where user_id = ${SHARED_OWNER} order by sort_order, created_at
    `;
    if (rows.length === 0) return { results: [] };
    const { decryptSecret } = await import("@/lib/pixel-encryption.server");
    const results = new Array<{ id: string; status: GeminiKeyStatus | null; checkedAt: string | null; error?: string }>(rows.length);
    let nextIndex = 0;
    const checkNextKey = async () => {
      while (nextIndex < rows.length) {
        const index = nextIndex;
        nextIndex += 1;
        const row = rows[index] as Record<string, unknown>;
        const id = String(row.id);
        try {
          const provider = String(row.provider) as PixelKeyProvider;
          const key = decryptSecret({
            ciphertext: String(row.key_ciphertext),
            nonce: String(row.key_nonce),
            authTag: String(row.key_auth_tag),
          });
          const active = isAIProvider(provider)
            ? await (await import("@/lib/pixel-ai.server")).checkAIKey(provider, key)
            : isSearchProvider(provider)
              ? await (await import("@/lib/pixel-search.server")).checkSearchKey(provider, key)
              : false;
          const checkedAt = new Date().toISOString();
          const status: GeminiKeyStatus = active ? "active" : "inactive";
          await sql`
            update pixel_ai_keys set status = ${status}, checked_at = ${checkedAt}, updated_at = now()
            where id = ${id} and user_id = ${SHARED_OWNER}
          `;
          results[index] = { id, status, checkedAt };
        } catch (error) {
          const errorMessage = error instanceof Error ? error.message : "Không xác định được nguyên nhân";
          try {
            await sql`
              update pixel_ai_keys set status = 'untested', checked_at = now(), updated_at = now()
              where id = ${id} and user_id = ${SHARED_OWNER}
            `;
          } catch (updateError) {
            results[index] = {
              id,
              status: null,
              checkedAt: null,
              error: `${errorMessage} · Không lưu được trạng thái kiểm tra: ${
                updateError instanceof Error ? updateError.message : "Không xác định được nguyên nhân"
              }`,
            };
            continue;
          }
          results[index] = {
            id,
            status: null,
            checkedAt: null,
            error: errorMessage,
          };
        }
      }
    };
    await Promise.all(
      Array.from(
        { length: Math.min(MAX_CONCURRENT_KEY_CHECKS, rows.length) },
        () => checkNextKey(),
      ),
    );
    return { results };
  });

export const savePixelPreferences = createServerFn({ method: "POST" })
  .middleware([authMiddleware])
  .validator(z.object({
    mandatoryRules: z.string().max(12_000).optional(),
    memories: z.string().max(12_000).optional(),
  }).refine((value) => value.mandatoryRules !== undefined || value.memories !== undefined))
  .handler(async ({ data }): Promise<PixelSettingsPayload> => {
    const sql = await getSql();
    await sql`
      insert into pixel_preferences (user_id, mandatory_rules, memories)
      values (${SHARED_OWNER}, ${data.mandatoryRules ?? ""}, ${data.memories ?? ""})
      on conflict (user_id) do update set
        mandatory_rules = coalesce(${data.mandatoryRules ?? null}, pixel_preferences.mandatory_rules),
        memories = coalesce(${data.memories ?? null}, pixel_preferences.memories),
        updated_at = now()
    `;
    const [keys, preferences] = await Promise.all([
      sql`select id, provider, name, status, checked_at, sort_order, key_ciphertext, key_nonce, key_auth_tag from pixel_ai_keys where user_id = ${SHARED_OWNER} order by sort_order, created_at`,
      sql`select mandatory_rules, memories from pixel_preferences where user_id = ${SHARED_OWNER}`,
    ]);
    return {
      keys: await Promise.all(keys.map((row) => mapKey(row as Record<string, unknown>))),
      mandatoryRules: String(preferences[0]?.mandatory_rules ?? ""),
      memories: String(preferences[0]?.memories ?? ""),
    };
  });

export const savePixelMemorySuggestion = createServerFn({ method: "POST" })
  .middleware([authMiddleware])
  .validator(z.object({
    suggestion: z.string().trim().min(1).max(500).refine((value) => !/[\r\n]/.test(value)),
  }))
  .handler(async ({ data }): Promise<{ memories: string }> => {
    const sql = await getSql();
    const rows = await sql`
      insert into pixel_preferences (user_id, memories)
      values (${SHARED_OWNER}, ${data.suggestion})
      on conflict (user_id) do update set
        memories = case
          when position(E'\n' || excluded.memories || E'\n' in E'\n' || pixel_preferences.memories || E'\n') = 0
            then concat_ws(E'\n', nullif(pixel_preferences.memories, ''), excluded.memories)
          else pixel_preferences.memories
        end,
        updated_at = now()
      where position(E'\n' || excluded.memories || E'\n' in E'\n' || pixel_preferences.memories || E'\n') > 0
        or length(pixel_preferences.memories) + length(excluded.memories)
          + case when pixel_preferences.memories = '' then 0 else 1 end <= 12000
      returning memories
    `;
    if (rows.length === 0) throw new Error("Phần ghi nhớ đã đạt giới hạn 12.000 ký tự. Hãy xóa bớt nội dung rồi thử lại.");
    return { memories: String(rows[0]?.memories ?? "") };
  });

export const fetchPixelConversations = createServerFn({ method: "GET" })
  .middleware([authMiddleware])
  .handler(async (): Promise<PixelConversationSummary[]> => {
    const sql = await getSql();
    const rows = await sql`
      select c.id, c.title, c.updated_at, count(m.id)::int as message_count
      from pixel_conversations c
      left join pixel_messages m on m.conversation_id = c.id and m.user_id = c.user_id
      where c.user_id = ${SHARED_OWNER}
      group by c.id, c.title, c.updated_at
      order by c.updated_at desc
    `;
    return rows.map((row) => ({
      id: String(row.id),
      title: String(row.title),
      updatedAt: String(row.updated_at),
      messageCount: Number(row.message_count ?? 0),
    }));
  });

export const fetchPixelConversation = createServerFn({ method: "POST" })
  .middleware([authMiddleware])
  .validator(z.object({ id: keyIdSchema }))
  .handler(async ({ data }): Promise<{ id: string; title: string; messages: PixelConversationMessage[] }> => {
    const sql = await getSql();
    const conversations = await sql`
      select id, title from pixel_conversations where id = ${data.id} and user_id = ${SHARED_OWNER}
    `;
    if (conversations.length === 0) throw new Error("Không tìm thấy hội thoại.");
    const messages = await sql`
      select id, role, content, created_at from pixel_messages
      where conversation_id = ${data.id} and user_id = ${SHARED_OWNER}
      order by created_at, id
    `;
    return {
      id: data.id,
      title: String(conversations[0]?.title),
      messages: messages.map((row) => ({
        id: String(row.id),
        role: String(row.role) as "user" | "pixel",
        content: String(row.content),
        createdAt: String(row.created_at),
      })),
    };
  });

export const deletePixelConversations = createServerFn({ method: "POST" })
  .middleware([authMiddleware])
  .validator(z.object({ ids: z.array(keyIdSchema).min(1).max(100) }))
  .handler(async ({ data }): Promise<{ deleted: number }> => {
    const sql = await getSql();
    const rows = await sql`
      delete from pixel_conversations
      where user_id = ${SHARED_OWNER} and id = any(${data.ids})
      returning id
    `;
    return { deleted: rows.length };
  });

export const savePixelExchange = createServerFn({ method: "POST" })
  .middleware([authMiddleware])
  .validator(z.object({
    conversationId: keyIdSchema.optional(),
    prompt: z.string().trim().min(1).max(5000),
    answer: z.string().trim().min(1).max(10000),
  }))
  .handler(async ({ data }): Promise<{ conversationId: string }> => {
    const sql = await getSql();
    const { randomUUID } = await import("node:crypto");
    const conversationId = data.conversationId ?? randomUUID();
    if (data.conversationId) {
      const existing = await sql`
        select id from pixel_conversations where id = ${conversationId} and user_id = ${SHARED_OWNER}
      `;
      if (existing.length === 0) throw new Error("Không tìm thấy hội thoại.");
    }
    await sql.transaction(async (tx) => {
      await tx`
        insert into pixel_conversations (id, user_id, title)
        values (${conversationId}, ${SHARED_OWNER}, ${data.prompt.slice(0, 80)})
        on conflict (id, user_id) do nothing
      `;
      await tx`
        insert into pixel_messages (id, conversation_id, user_id, role, content)
        values
          (${randomUUID()}, ${conversationId}, ${SHARED_OWNER}, 'user', ${data.prompt}),
          (${randomUUID()}, ${conversationId}, ${SHARED_OWNER}, 'pixel', ${data.answer})
      `;
      await tx`
        update pixel_conversations set updated_at = now()
        where id = ${conversationId} and user_id = ${SHARED_OWNER}
      `;
    });
    return { conversationId };
  });

export const sendPixelMessage = createServerFn({ method: "POST" })
  .middleware([authMiddleware])
  .validator(z.object({
    conversationId: keyIdSchema.optional(),
    prompt: z.string().trim().min(1).max(5000),
    portfolioContext: z.string().max(60_000),
    portfolioSymbols: z.array(z.string().max(20)).max(100),
    forceWebSearch: z.boolean().optional(),
  }))
  .handler(async ({ data }): Promise<{
    conversationId: string;
    answer: string;
    memorySuggestion?: string;
    sources?: { title: string; url: string; publishedDate?: string }[];
  }> => {
    const signal = getRequest().signal;
    const {
      preparePixelChat,
      persistPixelExchange,
      updatePixelKeyStatus,
    } = await import("@/lib/pixel-chat.server");
    const prepared = await preparePixelChat(data, signal);
    const { askWithKeys } = await import("@/lib/pixel-ai.server");
    const reply = await askWithKeys({
      keys: prepared.aiKeys,
      prompt: data.prompt,
      portfolioContext: data.portfolioContext,
      mandatoryRules: prepared.mandatoryRules,
      memories: prepared.memories,
      history: prepared.history,
      webSources: prepared.webSources,
      webSearchPerformed: prepared.webSearchPerformed,
      webSearchTimedOut: prepared.webSearchTimedOut,
      signal,
      onKeyStatus: updatePixelKeyStatus,
    });
    signal.throwIfAborted();
    await persistPixelExchange({
      conversationId: prepared.conversationId,
      prompt: data.prompt,
      answer: reply.answer,
      webSources: prepared.webSources,
    });
    return {
      conversationId: prepared.conversationId,
      answer: reply.answer,
      ...(reply.memorySuggestion ? { memorySuggestion: reply.memorySuggestion } : {}),
      ...(prepared.webSources.length ? { sources: prepared.webSources.map(({ title, url, publishedDate }) => ({ title, url, ...(publishedDate ? { publishedDate } : {}) })) } : {}),
    };
  });
