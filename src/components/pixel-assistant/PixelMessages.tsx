import type { ReactNode } from "react";
import { Check, LoaderCircle } from "lucide-react";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";

export type PixelSource = {
  title: string;
  url: string;
  publishedDate?: string;
};

export type PixelMessage = {
  id: string;
  role: "pixel" | "user";
  text: string;
  choices?: string[];
  quizAnswer?: number;
  quizExplanation?: string;
  selectedChoice?: number;
  memorySuggestion?: string;
  memorySaved?: boolean;
  sources?: PixelSource[];
};

function renderInlineFormatting(text: string): ReactNode[] {
  return text.split(/(\*\*.+?\*\*|`[^`]+`)/g).map((part, index) => {
    if (part.startsWith("**") && part.endsWith("**")) {
      return <strong key={index}>{part.slice(2, -2)}</strong>;
    }
    if (part.startsWith("`") && part.endsWith("`")) {
      return (
        <code
          key={index}
          className="rounded bg-background/70 px-1 py-0.5 text-[0.9em]"
        >
          {part.slice(1, -1)}
        </code>
      );
    }
    return part;
  });
}

function renderPixelMessageText(text: string): ReactNode {
  return text
    .trim()
    .split(/\n\s*\n/)
    .map((block, blockIndex) => {
      const heading = block.match(/^#{1,3}\s+(.+)$/);
      if (heading) {
        return (
          <p key={blockIndex} className="font-semibold">
            {renderInlineFormatting(heading[1] ?? "")}
          </p>
        );
      }

      const lines = block.split(/\r?\n/);
      if (lines.every((line) => /^\s*[-*+]\s+/.test(line))) {
        return (
          <ul key={blockIndex} className="list-disc space-y-1 pl-5">
            {lines.map((line, lineIndex) => (
              <li key={lineIndex}>
                {renderInlineFormatting(line.replace(/^\s*[-*+]\s+/, ""))}
              </li>
            ))}
          </ul>
        );
      }
      if (lines.every((line) => /^\s*\d+[.)]\s+/.test(line))) {
        return (
          <ol key={blockIndex} className="list-decimal space-y-1 pl-5">
            {lines.map((line, lineIndex) => (
              <li key={lineIndex}>
                {renderInlineFormatting(line.replace(/^\s*\d+[.)]\s+/, ""))}
              </li>
            ))}
          </ol>
        );
      }
      return (
        <p key={blockIndex} className="whitespace-pre-wrap">
          {lines.map((line, lineIndex) => (
            <span key={lineIndex}>
              {lineIndex > 0 ? <br /> : null}
              {renderInlineFormatting(line)}
            </span>
          ))}
        </p>
      );
    });
}

type PixelMessagesProps = {
  messages: PixelMessage[];
  sending: boolean;
  savingMemoryId: string | null;
  onChoose: (
    message: PixelMessage,
    index: number,
    choice: string,
  ) => Promise<void>;
  onConfirmMemorySuggestion: (message: PixelMessage) => Promise<void>;
  onDismissMemorySuggestion: (message: PixelMessage) => void;
};

export function PixelMessages({
  messages,
  sending,
  savingMemoryId,
  onChoose,
  onConfirmMemorySuggestion,
  onDismissMemorySuggestion,
}: PixelMessagesProps) {
  return messages.map((message) => (
    <div
      key={message.id}
      className={cn(
        "flex",
        message.role === "user" ? "justify-end" : "justify-start",
      )}
    >
      <div
        className={cn(
          "max-w-[92%] rounded-2xl px-3 py-2",
          message.role === "user"
            ? "bg-primary text-primary-foreground"
            : "bg-muted/70",
        )}
      >
        <div
          className={cn(
            "space-y-2",
            message.role === "pixel"
              ? "text-sm leading-6"
              : "whitespace-pre-wrap text-xs leading-5",
          )}
        >
          {message.role === "pixel"
            ? renderPixelMessageText(message.text)
            : message.text}
        </div>
        {message.sources && message.sources.length > 0 && (
          <div className="mt-2 border-t border-border/60 pt-2">
            <p className="mb-1 text-[10px] font-semibold text-muted-foreground">
              Nguồn web
            </p>
            <ul className="space-y-1">
              {message.sources.map((source, index) => (
                <li key={source.url} className="text-[11px] leading-4">
                  <a
                    href={source.url}
                    target="_blank"
                    rel="noreferrer"
                    className="text-primary underline-offset-2 hover:underline"
                  >
                    [{index + 1}] {source.title}
                  </a>
                  {source.publishedDate ? (
                    <span className="ml-1 text-muted-foreground">
                      · {source.publishedDate}
                    </span>
                  ) : null}
                </li>
              ))}
            </ul>
          </div>
        )}
        {message.memorySuggestion && (
          <div className="mt-2 rounded-xl border border-primary/20 bg-card/80 p-2.5">
            <p className="text-[11px] font-semibold text-primary">
              Gợi ý ghi nhớ
            </p>
            <p className="mt-1 whitespace-pre-wrap text-xs leading-5">
              {message.memorySuggestion}
            </p>
            <div className="mt-2 flex gap-2">
              <Button
                type="button"
                size="sm"
                className="h-8 px-2.5 text-xs"
                disabled={savingMemoryId !== null}
                onClick={() => void onConfirmMemorySuggestion(message)}
              >
                {savingMemoryId === message.id ? (
                  <LoaderCircle className="animate-spin" />
                ) : (
                  <Check />
                )}
                Lưu ghi nhớ
              </Button>
              <Button
                type="button"
                size="sm"
                variant="ghost"
                className="h-8 px-2.5 text-xs"
                disabled={savingMemoryId !== null}
                onClick={() => onDismissMemorySuggestion(message)}
              >
                Bỏ qua
              </Button>
            </div>
          </div>
        )}
        {message.memorySaved && (
          <p className="mt-2 flex items-center gap-1 text-[11px] text-profit">
            <Check className="h-3.5 w-3.5" />
            Đã lưu vào ghi nhớ
          </p>
        )}
        {message.choices && (
          <div className="mt-2 flex flex-wrap gap-1.5">
            {message.choices.map((choice, index) => (
              <button
                key={choice}
                type="button"
                disabled={
                  sending ||
                  (message.quizAnswer !== undefined &&
                    message.selectedChoice !== undefined)
                }
                onClick={() => void onChoose(message, index, choice)}
                className={cn(
                  "rounded-full border border-border bg-card px-2.5 py-1 text-left text-xs transition hover:border-primary/50 hover:bg-primary/5 disabled:cursor-default disabled:opacity-70",
                  message.quizAnswer !== undefined &&
                    message.selectedChoice === index &&
                    (index === message.quizAnswer
                      ? "border-profit text-profit"
                      : "border-loss text-loss"),
                )}
              >
                {choice}
              </button>
            ))}
          </div>
        )}
      </div>
    </div>
  ));
}
