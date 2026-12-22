import { randomUUID } from "node:crypto";
import { getSql } from "@/lib/db";
import type {
  AIKeyProvider,
  PixelKeyProvider,
  SearchKeyProvider,
} from "@/lib/pixel-store";
import type {
  PixelHistoryMessage,
  PlainAIKey,
} from "@/lib/pixel-ai.server";
import type { PixelWebSource } from "@/lib/pixel-search.server";

const SHARED_OWNER = "shared";
const WEB_SEARCH_TIMEOUT_MS = 10_000;
const CHAT_HISTORY_ROWS = 3;

const isAIProvider = (provider: PixelKeyProvider): provider is AIKeyProvider =>
  provider === "gemini" || provider === "groq" || provider === "openrouter";

const isSearchProvider = (
  provider: PixelKeyProvider,
): provider is SearchKeyProvider =>
  provider === "tavily" || provider === "jina";

export type PixelChatRequest = {
  conversationId?: string;
  prompt: string;
  portfolioContext: string;
  portfolioSymbols: string[];
  forceWebSearch?: boolean;
};

export type PreparedPixelChat = {
  conversationId: string;
  aiKeys: PlainAIKey[];
  history: PixelHistoryMessage[];
  mandatoryRules: string;
  memories: string;
  webSources: PixelWebSource[];
  webSearchPerformed: boolean;
  webSearchTimedOut: boolean;
};

export async function preparePixelChat(
  data: PixelChatRequest,
  signal: AbortSignal,
): Promise<PreparedPixelChat> {
  signal.throwIfAborted();
  const sql = await getSql();
  const keyRows = await sql`
    select id, provider, name, key_ciphertext, key_nonce, key_auth_tag
    from pixel_ai_keys where user_id = ${SHARED_OWNER} and status != 'inactive'
    order by sort_order, created_at
  `;
  const aiRows = keyRows.filter((row) =>
    isAIProvider(String((row as Record<string, unknown>).provider) as PixelKeyProvider),
  );
  if (aiRows.length === 0) {
    throw new Error("Chưa có API key AI đang hoạt động. Hãy thêm key trong Cài đặt.");
  }

  const conversationId = data.conversationId ?? randomUUID();
  if (data.conversationId) {
    const existing = await sql`
      select id from pixel_conversations
      where id = ${conversationId} and user_id = ${SHARED_OWNER}
    `;
    if (existing.length === 0) throw new Error("Không tìm thấy hội thoại.");
  }

  const [preferences, historyRows] = await Promise.all([
    sql`select mandatory_rules, memories from pixel_preferences where user_id = ${SHARED_OWNER}`,
    sql`
      select role, content from pixel_messages
      where conversation_id = ${conversationId} and user_id = ${SHARED_OWNER}
      order by created_at desc, id desc limit ${CHAT_HISTORY_ROWS}
    `,
  ]);
  const { decryptSecret } = await import("@/lib/pixel-encryption.server");
  const decryptedKeys = keyRows.map((row) => {
    const value = row as Record<string, unknown>;
    return {
      id: String(value.id),
      provider: String(value.provider) as PixelKeyProvider,
      name: String(value.name),
      value: decryptSecret({
        ciphertext: String(value.key_ciphertext),
        nonce: String(value.key_nonce),
        authTag: String(value.key_auth_tag),
      }),
    };
  });
  const aiKeys = decryptedKeys.filter(
    (key): key is typeof key & { provider: AIKeyProvider } =>
      isAIProvider(key.provider),
  );
  const searchKeys = decryptedKeys.filter(
    (key): key is typeof key & { provider: SearchKeyProvider } =>
      isSearchProvider(key.provider),
  );
  const searchResults = await import("@/lib/pixel-search.server");
  const needsWebSearch =
    data.forceWebSearch === true ||
    searchResults.isWebSearchNeeded(data.prompt);
  let webSearchTimedOut = false;
  let webSources: PixelWebSource[] = [];
  if (needsWebSearch) {
    try {
      webSources = await searchResults.searchPixelWeb(
        searchKeys,
        searchResults.buildPixelSearchQuery(data.prompt, data.portfolioSymbols),
        signal,
        WEB_SEARCH_TIMEOUT_MS,
      );
    } catch (error) {
      if (!(error instanceof searchResults.PixelSearchTimeoutError)) throw error;
      webSearchTimedOut = true;
    }
  }

  const prefs = preferences[0];
  return {
    conversationId,
    aiKeys,
    history: [
      ...historyRows.reverse().map((row) => ({
        role: String(row.role) as "user" | "pixel",
        content: String(row.content),
      })),
      { role: "user", content: data.prompt },
    ],
    mandatoryRules: String(prefs?.mandatory_rules ?? ""),
    memories: String(prefs?.memories ?? ""),
    webSources,
    webSearchPerformed: needsWebSearch && !webSearchTimedOut,
    webSearchTimedOut,
  };
}

export async function updatePixelKeyStatus(
  keyId: string,
  active: boolean,
): Promise<void> {
  const sql = await getSql();
  await sql`
    update pixel_ai_keys set status = ${active ? "active" : "inactive"},
      checked_at = now(), updated_at = now()
    where id = ${keyId} and user_id = ${SHARED_OWNER}
  `;
}

export async function persistPixelExchange({
  conversationId,
  prompt,
  answer,
  webSources,
}: {
  conversationId: string;
  prompt: string;
  answer: string;
  webSources: PixelWebSource[];
}): Promise<void> {
  const sql = await getSql();
  const storedAnswer = webSources.length
    ? `${answer}\n\nNguồn tham khảo:\n${webSources
        .map(
          (source, index) =>
            `[${index + 1}] ${source.title} — ${source.url}`,
        )
        .join("\n")}`
    : answer;
  await sql.transaction(async (tx) => {
    await tx`
      insert into pixel_conversations (id, user_id, title)
      values (${conversationId}, ${SHARED_OWNER}, ${prompt.slice(0, 80)})
      on conflict (id, user_id) do nothing
    `;
    await tx`
      insert into pixel_messages (id, conversation_id, user_id, role, content)
      values
        (${randomUUID()}, ${conversationId}, ${SHARED_OWNER}, 'user', ${prompt}),
        (${randomUUID()}, ${conversationId}, ${SHARED_OWNER}, 'pixel', ${storedAnswer})
    `;
    await tx`
      update pixel_conversations set updated_at = now()
      where id = ${conversationId} and user_id = ${SHARED_OWNER}
    `;
  });
}
