import { createFileRoute } from "@tanstack/react-router";
import { getRequest } from "@tanstack/react-start/server";
import { z } from "zod";
import { assertSameSiteRequest } from "@/lib/auth/isolation.server";
import { requireUserId, UnauthorizedError } from "@/lib/auth/verify.server";
import {
  persistPixelExchange,
  preparePixelChat,
  updatePixelKeyStatus,
} from "@/lib/pixel-chat.server";
import { streamWithKeys } from "@/lib/pixel-ai.server";

const requestSchema = z.object({
  conversationId: z.string().min(1).max(100).optional(),
  prompt: z.string().trim().min(1).max(5_000),
  portfolioContext: z.string().max(60_000),
  portfolioSymbols: z.array(z.string().max(20)).max(100),
  forceWebSearch: z.boolean().optional(),
});

function sseEvent(
  encoder: TextEncoder,
  event: "chunk" | "done" | "error",
  data: unknown,
): Uint8Array {
  return encoder.encode(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`);
}

export const Route = createFileRoute("/api/pixel-stream")({
  server: {
    handlers: {
      POST: async ({ request }) => {
        try {
          assertSameSiteRequest();
          await requireUserId();
        } catch (error) {
          const status = error instanceof UnauthorizedError ? 401 : 403;
          return Response.json(
            { message: error instanceof Error ? error.message : "Không xác thực được yêu cầu." },
            { status },
          );
        }

        const body = await request.json().catch(() => null);
        const parsed = requestSchema.safeParse(body);
        if (!parsed.success) {
          return Response.json(
            { message: "Dữ liệu chat không hợp lệ." },
            { status: 400 },
          );
        }

        const signal = getRequest().signal;
        const encoder = new TextEncoder();
        const stream = new ReadableStream<Uint8Array>({
          start: async (controller) => {
            try {
              const prepared = await preparePixelChat(parsed.data, signal);
              const reply = await streamWithKeys({
                keys: prepared.aiKeys,
                prompt: parsed.data.prompt,
                portfolioContext: parsed.data.portfolioContext,
                mandatoryRules: prepared.mandatoryRules,
                memories: prepared.memories,
                history: prepared.history,
                webSources: prepared.webSources,
                webSearchPerformed: prepared.webSearchPerformed,
                webSearchTimedOut: prepared.webSearchTimedOut,
                signal,
                onChunk: (text) => {
                  controller.enqueue(sseEvent(encoder, "chunk", { text }));
                },
                onKeyStatus: updatePixelKeyStatus,
              });
              controller.enqueue(
                sseEvent(encoder, "done", {
                  conversationId: prepared.conversationId,
                  answer: reply.answer,
                  ...(reply.memorySuggestion
                    ? { memorySuggestion: reply.memorySuggestion }
                    : {}),
                  ...(prepared.webSources.length
                    ? {
                        sources: prepared.webSources.map(
                          ({ title, url, publishedDate }) => ({
                            title,
                            url,
                            ...(publishedDate ? { publishedDate } : {}),
                          }),
                        ),
                      }
                    : {}),
                }),
              );
              controller.close();
              void persistPixelExchange({
                conversationId: prepared.conversationId,
                prompt: parsed.data.prompt,
                answer: reply.answer,
                webSources: prepared.webSources,
              }).catch((error) => {
                console.error("[pixel-stream] không lưu được hội thoại", error);
              });
            } catch (error) {
              if (signal.aborted) {
                controller.close();
                return;
              }
              controller.enqueue(
                sseEvent(encoder, "error", {
                  message:
                    error instanceof Error
                      ? error.message
                      : "Không thể kết nối tới AI.",
                }),
              );
              controller.close();
            }
          },
        });

        return new Response(stream, {
          headers: {
            "Content-Type": "text/event-stream; charset=utf-8",
            "Cache-Control": "no-cache, no-transform",
            Connection: "keep-alive",
            "X-Accel-Buffering": "no",
          },
        });
      },
    },
  },
});
