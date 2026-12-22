import { useEffect, useRef, useState, type ReactNode } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { ArrowDown, ArrowUp, Check, ChevronDown, ChevronRight, CircleCheck, CircleHelp, CircleX, LoaderCircle, Pencil, Plus, Trash2, X } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { CollapsibleCard } from "@/components/ui/card";
import { Dialog, DialogContent } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Select } from "@/components/ui/select";
import {
  deletePixelKey,
  fetchPixelSettings,
  PIXEL_SETTINGS_QUERY_KEY,
  reorderPixelKeys,
  savePixelKey,
  savePixelPreferences,
  testAllPixelKeys,
  type PixelKeyMetadata,
  type PixelSettingsPayload,
} from "@/lib/api/pixel";
import { verifyEditPinFn } from "@/lib/api/profile";
import { askEditPin } from "@/lib/edit-pin";
import { PIXEL_KEY_PROVIDERS, usePixelStore, type PixelKeyProvider } from "@/lib/pixel-store";
import { useProfile } from "@/lib/use-profile";

function isPixelKeyProvider(value: string): value is PixelKeyProvider {
  return PIXEL_KEY_PROVIDERS.some((item) => item.value === value);
}

type KeyEditorProps = {
  initialName: string;
  initialValue: string;
  initialProvider: PixelKeyProvider | "";
  requireKey: boolean;
  savingLabel: string;
  existingKeys?: PixelKeyMetadata[];
  onSave: (name: string, value: string | undefined, provider: PixelKeyProvider) => void;
  onCancel: () => void;
};

type PixelKeyCheckResult = Awaited<ReturnType<typeof testAllPixelKeys>>["results"][number];

const LATEST_CHECK_REPORT_KEY = "pixel-api-latest-check-report";
const STATUS_MAX_AGE_MS = 3 * 24 * 60 * 60 * 1000;

type LatestCheckReport = {
  checkedAt: string;
  results: PixelKeyCheckResult[];
};

function isFreshTimestamp(value: string | null | undefined, now = Date.now()) {
  if (!value) return false;
  const timestamp = new Date(value).getTime();
  return Number.isFinite(timestamp) && now - timestamp < STATUS_MAX_AGE_MS;
}

function persistLatestCheckReport(report: LatestCheckReport) {
  window.localStorage.setItem(LATEST_CHECK_REPORT_KEY, JSON.stringify(report));
}

function clearLatestCheckReport() {
  window.localStorage.removeItem(LATEST_CHECK_REPORT_KEY);
}

function suggestKeyName(provider: PixelKeyProvider, existingKeys: PixelKeyMetadata[]): string {
  const providerLabel = PIXEL_KEY_PROVIDERS.find((item) => item.value === provider)?.label ?? provider;
  const count = existingKeys.filter((k) => k.provider === provider).length;
  return `${providerLabel} ${count + 1}`;
}

function ProviderGroup({
  label,
  count,
  canMoveUp,
  canMoveDown,
  onMove,
  children,
}: {
  label: string;
  count: number;
  canMoveUp: boolean;
  canMoveDown: boolean;
  onMove: (direction: "up" | "down") => void;
  children: ReactNode;
}) {
  const [open, setOpen] = useState(false);
  return (
    <section className="overflow-hidden rounded-xl border border-border/70">
      <div className="flex items-center">
        <button
          type="button"
          className="flex min-w-0 flex-1 items-center justify-between px-4 py-3 text-left text-sm font-semibold hover:bg-muted/50"
          aria-expanded={open}
          onClick={() => setOpen((current) => !current)}
        >
          <span>{label} ({count})</span>
          <ChevronDown className={`h-4 w-4 text-muted-foreground transition-transform ${open ? "rotate-180" : ""}`} />
        </button>
        <span className="flex items-center gap-1 pr-2">
          <Button
            type="button"
            size="icon"
            variant="ghost"
            aria-label={`Di chuyển ${label} lên`}
            disabled={!canMoveUp}
            onClick={(event) => {
              event.stopPropagation();
              onMove("up");
            }}
          >
            <ArrowUp />
          </Button>
          <Button
            type="button"
            size="icon"
            variant="ghost"
            aria-label={`Di chuyển ${label} xuống`}
            disabled={!canMoveDown}
            onClick={(event) => {
              event.stopPropagation();
              onMove("down");
            }}
          >
            <ArrowDown />
          </Button>
        </span>
      </div>
      {open && <div className="space-y-2 border-t border-border/70 p-3">{children}</div>}
    </section>
  );
}

function KeyEditor({
  initialName,
  initialValue,
  initialProvider,
  requireKey,
  savingLabel,
  existingKeys = [],
  onSave,
  onCancel,
}: KeyEditorProps) {
  const [name, setName] = useState(initialName);
  const [value, setValue] = useState(initialValue);
  const [provider, setProvider] = useState<PixelKeyProvider | "">(initialProvider);
  const needsKey = requireKey || (initialProvider !== "" && provider !== initialProvider);
  const canSave = Boolean(provider && name.trim() && (value.trim() || !needsKey));

  return (
    <form
      className="grid gap-3 rounded-xl border border-border/70 bg-background/50 p-3 sm:grid-cols-[minmax(0,0.9fr)_minmax(0,1fr)_minmax(0,1.4fr)_auto] sm:items-end"
      onSubmit={(event) => {
        event.preventDefault();
        if (!provider || !name.trim() || (needsKey && !value.trim())) return;
        onSave(name.trim(), value.trim() || undefined, provider);
      }}
    >
      <label className="grid gap-1 text-xs text-muted-foreground">
        Nhà cung cấp
        <Select
          value={provider}
          placeholder="Chọn nhà cung cấp"
          onValueChange={(next) => {
            if (isPixelKeyProvider(next)) {
              setProvider(next);
              setName(suggestKeyName(next, existingKeys));
            }
          }}
          options={PIXEL_KEY_PROVIDERS}
        />
      </label>
      <label className="grid gap-1 text-xs text-muted-foreground">
        Tên
        <Input
          aria-label="Tên API key"
          autoComplete="off"
          placeholder="Tên dễ nhớ"
          value={name}
          onChange={(event) => setName(event.target.value)}
          required
        />
      </label>
      <label className="grid gap-1 text-xs text-muted-foreground">
        API key
        <Input
          aria-label={`${provider || "AI"} API key`}
          autoComplete="new-password"
          placeholder={provider ? (needsKey ? `Dán ${provider} API key` : "Để trống nếu giữ key hiện tại") : "Chọn nhà cung cấp trước"}
          type="password"
          value={value}
          onChange={(event) => setValue(event.target.value)}
          required={needsKey}
        />
      </label>
      <div className="flex h-10 items-center gap-1">
        <Button type="submit" disabled={!canSave}>
          <Check /> {savingLabel}
        </Button>
        <Button type="button" size="icon" variant="ghost" aria-label="Hủy" onClick={onCancel}>
          <X />
        </Button>
      </div>
    </form>
  );
}

function KeyRow({
  item,
  allKeys,
  checkStatus,
  checkTimestamp,
  statusNow,
  canMoveUp,
  canMoveDown,
  onMove,
  onUpdate,
  onDelete,
}: {
  item: PixelKeyMetadata;
  allKeys: PixelKeyMetadata[];
  checkStatus?: PixelKeyMetadata["status"] | null;
  checkTimestamp: string | null;
  statusNow: number;
  canMoveUp: boolean;
  canMoveDown: boolean;
  onMove: (direction: "up" | "down") => void;
  onUpdate: (id: string, name: string, value: string | undefined, provider: PixelKeyProvider) => void;
  onDelete: (id: string) => void;
}) {
  const [editing, setEditing] = useState(false);
  const hasFreshReport = isFreshTimestamp(checkTimestamp, statusNow);
  const statusValue = checkStatus !== undefined
    ? hasFreshReport
      ? checkStatus === null ? "untested" : checkStatus
      : undefined
    : item.status === "untested"
      ? item.checkedAt === null
        ? "untested"
        : isFreshTimestamp(item.checkedAt, statusNow)
          ? "untested"
          : undefined
      : isFreshTimestamp(item.checkedAt, statusNow)
        ? item.status
        : undefined;
  const status = statusValue === "active"
    ? { label: "Đang hoạt động", className: "text-profit", icon: <CircleCheck className="h-4 w-4" /> }
    : statusValue === "inactive"
      ? { label: "Không hoạt động", className: "text-loss", icon: <CircleX className="h-4 w-4" /> }
      : statusValue === "untested"
        ? { label: "Chưa kiểm tra", className: "text-muted-foreground", icon: <CircleHelp className="h-4 w-4" /> }
        : null;

  if (editing) {
    return (
      <KeyEditor
        initialName={item.name}
        initialValue=""
        initialProvider={item.provider}
        requireKey={false}
        savingLabel="Lưu"
        existingKeys={allKeys}
        onCancel={() => setEditing(false)}
        onSave={(name, value, nextProvider) => {
          onUpdate(item.id, name, value, nextProvider);
          setEditing(false);
        }}
      />
    );
  }

  return (
    <div className={`flex flex-wrap items-center gap-x-3 gap-y-2 rounded-lg border border-border/50 bg-background/30 px-3 py-2 ${statusValue === "active" ? "border-l-2 border-l-profit" : statusValue === "inactive" ? "border-l-2 border-l-loss" : ""}`}>
      <div className="min-w-0 flex-1">
        <div className="flex flex-wrap items-center gap-2">
          <span className="truncate text-sm font-medium">{item.name}</span>
          {status && (
            <span
              className={`inline-flex items-center ${status.className}`}
              role="img"
              aria-label={status.label}
              title={status.label}
            >
              {status.icon}
            </span>
          )}
        </div>
        <p className="mt-0.5 font-mono text-xs text-muted-foreground">{item.hint}</p>
      </div>
      <Button
        type="button"
        size="icon"
        variant="ghost"
        aria-label={`Di chuyển ${item.name} lên`}
        disabled={!canMoveUp}
        onClick={() => onMove("up")}
      >
        <ArrowUp />
      </Button>
      <Button
        type="button"
        size="icon"
        variant="ghost"
        aria-label={`Di chuyển ${item.name} xuống`}
        disabled={!canMoveDown}
        onClick={() => onMove("down")}
      >
        <ArrowDown />
      </Button>
      <Button type="button" size="icon" variant="ghost" aria-label={`Sửa ${item.name}`} onClick={() => setEditing(true)}>
        <Pencil />
      </Button>
      <Button type="button" size="icon" variant="ghost" aria-label={`Xóa ${item.name}`} onClick={() => onDelete(item.id)}>
        <Trash2 className="text-destructive" />
      </Button>
    </div>
  );
}

export function PixelSettings() {
  const qc = useQueryClient();
  const { data: profile } = useProfile();
  const { data, isPending } = useQuery({
    queryKey: PIXEL_SETTINGS_QUERY_KEY,
    queryFn: () => fetchPixelSettings(),
    refetchInterval: 10_000,
  });
  const legacyKeys = usePixelStore((state) => state.keys);
  const removeLegacyKey = usePixelStore((state) => state.removeKey);
  const migrationStarted = useRef(false);
  const [mandatoryRules, setMandatoryRules] = useState("");
  const [memories, setMemories] = useState("");
  const [preferenceStatus, setPreferenceStatus] = useState<"saved" | "saving" | "error">("saved");
  const [adding, setAdding] = useState(false);
  const [testingAll, setTestingAll] = useState(false);
  const [lastCheckResults, setLastCheckResults] = useState<PixelKeyCheckResult[]>([]);
  const [reportCheckedAt, setReportCheckedAt] = useState<string | null>(null);
  const [reportOpen, setReportOpen] = useState(false);
  const [statusNow, setStatusNow] = useState(() => Date.now());
  const [unlocked, setUnlocked] = useState(false);
  const [editingSection, setEditingSection] = useState<"api" | "rules" | null>(null);
  const saveKeyMut = useMutation({
    mutationFn: (input: Parameters<typeof savePixelKey>[0]) => savePixelKey(input),
    onSuccess: (key) => {
      qc.setQueryData<PixelSettingsPayload>(PIXEL_SETTINGS_QUERY_KEY, (current) => current
        ? {
            ...current,
            keys: current.keys.some((item) => item.id === key.id)
              ? current.keys.map((item) => item.id === key.id ? key : item)
              : [...current.keys, key],
          }
        : current);
    },
    onError: (error: Error) => toast.error(error.message || "Không lưu được API key"),
  });
  const saveLegacyKey = saveKeyMut.mutateAsync;
  const deleteKeyMut = useMutation({
    mutationFn: (input: Parameters<typeof deletePixelKey>[0]) => deletePixelKey(input),
    onSuccess: (_result, input) => {
      qc.setQueryData<PixelSettingsPayload>(PIXEL_SETTINGS_QUERY_KEY, (current) => current
        ? { ...current, keys: current.keys.filter((item) => item.id !== input.data.id) }
        : current);
      toast.success("Đã xóa API key");
    },
    onError: (error: Error) => toast.error(error.message || "Không xóa được API key"),
  });
  const reorderKeysMut = useMutation({
    mutationFn: (ids: string[]) => reorderPixelKeys({ data: { ids } }),
    onSuccess: (_result, ids) => {
      qc.setQueryData<PixelSettingsPayload>(PIXEL_SETTINGS_QUERY_KEY, (current) => current
        ? {
            ...current,
            keys: ids.map((id, sortOrder) => {
              const key = current.keys.find((item) => item.id === id);
              return key ? { ...key, sortOrder } : null;
            }).filter((key): key is PixelKeyMetadata => key !== null),
          }
        : current);
    },
    onError: (error: Error) => toast.error(error.message || "Không thay đổi được thứ tự API key"),
  });
  const savePrefMut = useMutation({
    mutationFn: (input: Parameters<typeof savePixelPreferences>[0]) => savePixelPreferences(input),
    onSuccess: (updated) => {
      qc.setQueryData(PIXEL_SETTINGS_QUERY_KEY, updated);
      setPreferenceStatus("saved");
      toast.success("Đã lưu quy tắc Pixel");
    },
    onError: (error: Error) => {
      setPreferenceStatus("error");
      toast.error(error.message || "Không lưu được quy tắc Pixel");
    },
  });

  useEffect(() => {
    try {
      const raw = window.localStorage.getItem(LATEST_CHECK_REPORT_KEY);
      if (!raw) return;
      const report = JSON.parse(raw) as LatestCheckReport;
      if (
        typeof report.checkedAt !== "string"
        || !Array.isArray(report.results)
        || !Number.isFinite(new Date(report.checkedAt).getTime())
      ) {
        clearLatestCheckReport();
        return;
      }
      setReportCheckedAt(report.checkedAt);
      setLastCheckResults(report.results);
    } catch (error) {
      clearLatestCheckReport();
      toast.error(error instanceof Error ? error.message : "Không đọc được báo cáo kiểm tra API");
    }
  }, []);

  useEffect(() => {
    const interval = window.setInterval(() => setStatusNow(Date.now()), 60_000);
    return () => window.clearInterval(interval);
  }, []);

  useEffect(() => {
    if (!data) return;
    setMandatoryRules(data.mandatoryRules);
    setMemories(data.memories);
  }, [data]);

  useEffect(() => {
    if (!data || migrationStarted.current || legacyKeys.length === 0) return;
    migrationStarted.current = true;
    void (async () => {
      let moved = 0;
      for (const legacy of legacyKeys) {
        try {
          await saveLegacyKey({
            data: {
              provider: legacy.provider ?? "gemini",
              name: legacy.name,
              key: legacy.value,
            },
          });
          removeLegacyKey(legacy.id);
          moved += 1;
        } catch (error) {
          toast.error(error instanceof Error ? error.message : "Không thể đồng bộ API key cũ");
          break;
        }
      }
      if (moved > 0) toast.success(`Đã mã hóa và đồng bộ ${moved} API key cũ`);
    })();
  }, [data, legacyKeys, removeLegacyKey, saveLegacyKey]);

  function deleteKey(id: string) {
    if (!window.confirm("Xóa vĩnh viễn API key dùng chung này? Các tài khoản khác cũng sẽ mất key này.")) return;
    deleteKeyMut.mutate({ data: { id } });
  }

  async function openSection(section: "api" | "rules") {
    if (!unlocked) {
      if (!profile?.hasEditPin) {
        toast.error("Hãy tạo mã bảo vệ ở mục Mã bảo vệ trước");
        return;
      }
      const pin = await askEditPin();
      if (!pin) return;
      try {
        const result = await verifyEditPinFn({ data: { pin } });
        if (!result.valid) {
          toast.error("Mã bảo vệ không đúng");
          return;
        }
      } catch (error) {
        toast.error(error instanceof Error ? error.message : "Không xác minh được mã bảo vệ");
        return;
      }
      setUnlocked(true);
    }
    setEditingSection(section);
  }

  function closeEditor() {
    setEditingSection(null);
    setAdding(false);
  }

  const keys = data?.keys ?? [];

  return (
    <div className="grid gap-4">
      <CollapsibleCard title="Pixel Assistant" defaultOpen={false} className="settings-panel">
        <div className="divide-y divide-border/70">
          <div className="flex flex-wrap items-end justify-between gap-3 py-4 first:pt-1">
            <div className="min-w-0">
              <p className="text-sm font-semibold">API</p>
              <p className="mt-1 text-xs text-muted-foreground">
                {isPending
                  ? "Đang tải…"
                  : keys.length > 0
                    ? `${keys.length} API key đã lưu`
                    : "Chưa có API key"}
              </p>
            </div>
            <Button type="button" size="sm" onClick={() => void openSection("api")}>
              <Pencil className="h-3.5 w-3.5" /> Chỉnh sửa
            </Button>
          </div>
          <div className="flex flex-wrap items-end justify-between gap-3 py-4 last:pb-1">
            <div className="min-w-0">
              <p className="text-sm font-semibold">Quy tắc</p>
              <p className="mt-1 text-xs text-muted-foreground">
                Quy tắc bắt buộc và thông tin lưu trữ
              </p>
            </div>
            <Button type="button" size="sm" onClick={() => void openSection("rules")}>
              <Pencil className="h-3.5 w-3.5" /> Chỉnh sửa
            </Button>
          </div>
        </div>
      </CollapsibleCard>

      <Dialog
        open={editingSection !== null}
        onOpenChange={(open) => {
          if (!open) closeEditor();
        }}
      >
        <DialogContent
          title={editingSection === "api" ? "API" : "Quy tắc"}
          className="max-w-3xl"
        >
          {editingSection === "api" ? (() => {
            const providerValues = keys.reduce<PixelKeyProvider[]>((acc, key) => {
              if (!acc.includes(key.provider)) acc.push(key.provider);
              return acc;
            }, []);
            const grouped = providerValues.reduce<Record<string, PixelKeyMetadata[]>>((acc, provider) => {
              acc[provider] = keys.filter((key) => key.provider === provider);
              return acc;
            }, {});
            const moveProvider = (provider: PixelKeyProvider, direction: "up" | "down") => {
              const providerIndex = providerValues.indexOf(provider);
              const nextIndex = direction === "up" ? providerIndex - 1 : providerIndex + 1;
              if (nextIndex < 0 || nextIndex >= providerValues.length) return;
              const nextProviderValues = [...providerValues];
              [nextProviderValues[providerIndex], nextProviderValues[nextIndex]] =
                [nextProviderValues[nextIndex], nextProviderValues[providerIndex]];
              reorderKeysMut.mutate(nextProviderValues.flatMap((item) => grouped[item].map((key) => key.id)));
            };
            const moveKey = (provider: PixelKeyProvider, keyId: string, direction: "up" | "down") => {
              const providerKeys = grouped[provider];
              const keyIndex = providerKeys.findIndex((key) => key.id === keyId);
              const nextIndex = direction === "up" ? keyIndex - 1 : keyIndex + 1;
              if (nextIndex < 0 || nextIndex >= providerKeys.length) return;
              const nextProviderKeys = [...providerKeys];
              [nextProviderKeys[keyIndex], nextProviderKeys[nextIndex]] =
                [nextProviderKeys[nextIndex], nextProviderKeys[keyIndex]];
              const nextGrouped = { ...grouped, [provider]: nextProviderKeys };
              reorderKeysMut.mutate(providerValues.flatMap((item) => nextGrouped[item].map((key) => key.id)));
            };
            return (
            <div className="space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <Button type="button" size="sm" variant="outline" onClick={() => setAdding((current) => !current)}>
                  {adding ? <X /> : <Plus />}{adding ? "Đóng" : "Thêm key"}
                </Button>
                <div className="flex items-center gap-1">
                  {keys.length > 0 && (
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      disabled={testingAll}
                      onClick={async () => {
                        setTestingAll(true);
                        try {
                          const { results } = await testAllPixelKeys();
                          const checkedAt = new Date().toISOString();
                          setLastCheckResults(results);
                          setReportCheckedAt(checkedAt);
                          persistLatestCheckReport({ checkedAt, results });
                          await qc.invalidateQueries({ queryKey: PIXEL_SETTINGS_QUERY_KEY });
                          const active = results.filter((r) => r.status === "active").length;
                          const inactive = results.filter((r) => r.status === "inactive").length;
                          const failed = results.filter((r) => r.status === null);
                          if (active === results.length) toast.success(`Tất cả ${active} key đều hoạt động`);
                          else {
                            const failedNames = failed.map((result) => {
                              const keyName = keys.find((key) => key.id === result.id)?.name ?? result.id;
                              return `${keyName}: ${result.error ?? "không xác định được nguyên nhân"}`;
                            });
                            toast.error(
                              `${active} hoạt động, ${inactive} không hoạt động, ${failed.length} chưa kiểm tra được`,
                              failedNames.length ? { description: failedNames.join(" · ") } : undefined,
                            );
                          }
                        } catch (error) {
                          toast.error(error instanceof Error ? error.message : "Không thể kiểm tra");
                        } finally {
                          setTestingAll(false);
                        }
                      }}
                    >
                      {testingAll ? <LoaderCircle className="animate-spin" /> : <CircleCheck />} Kiểm tra
                    </Button>
                  )}
                  <Button
                    type="button"
                    size="icon"
                    variant="outline"
                    aria-label="Xem báo cáo kiểm tra API"
                    disabled={lastCheckResults.length === 0}
                    onClick={() => setReportOpen(true)}
                  >
                    <ChevronRight />
                  </Button>
                </div>
              </div>
              {adding && (
                <KeyEditor
                  initialName=""
                  initialValue=""
                  initialProvider=""
                  requireKey
                  savingLabel="Thêm"
                  existingKeys={keys}
                  onCancel={() => setAdding(false)}
                  onSave={(name, value, provider) => {
                    if (!value) return;
                    saveKeyMut.mutate(
                      { data: { provider, name, key: value } },
                      { onSuccess: () => { setAdding(false); toast.success("Đã mã hóa và chia sẻ API key cho các tài khoản"); } },
                    );
                  }}
                />
              )}
              {isPending && <p className="text-sm text-muted-foreground">Đang tải API key…</p>}
              {providerValues.map((providerValue, providerIndex) => {
                const providerKeys = grouped[providerValue];
                const providerLabel = PIXEL_KEY_PROVIDERS.find((p) => p.value === providerValue)?.label ?? providerValue;
                return (
                  <ProviderGroup
                    key={providerValue}
                    label={providerLabel}
                    count={providerKeys.length}
                    canMoveUp={providerIndex > 0}
                    canMoveDown={providerIndex < providerValues.length - 1}
                    onMove={(direction) => moveProvider(providerValue, direction)}
                  >
                    {providerKeys.map((item, keyIndex) => (
                      <KeyRow
                        key={item.id}
                        item={item}
                        allKeys={keys}
                        checkStatus={lastCheckResults.find((result) => result.id === item.id)?.status}
                        checkTimestamp={reportCheckedAt}
                        statusNow={statusNow}
                        canMoveUp={keyIndex > 0}
                        canMoveDown={keyIndex < providerKeys.length - 1}
                        onMove={(direction) => moveKey(providerValue, item.id, direction)}
                        onUpdate={(id, name, value, provider) => saveKeyMut.mutate({ data: { id, name, key: value, provider } })}
                        onDelete={deleteKey}
                      />
                    ))}
                  </ProviderGroup>
                );
              })}
              {!isPending && keys.length === 0 && !adding && (
                <p className="rounded-xl border border-dashed border-border/70 px-4 py-6 text-center text-sm text-muted-foreground">
                  Chưa có key. Thêm Gemini/Groq/OpenRouter để chat, và Tavily/Jina để Pixel tra cứu web khi cần.
                </p>
              )}
            </div>
            );
          })() : (
            <div className="space-y-4">
              <label className="block space-y-2">
                <span className="text-sm font-medium">Quy tắc bắt buộc</span>
                <span className="block text-xs text-muted-foreground">Gửi kèm mỗi lần hỏi Pixel</span>
                <textarea
                  value={mandatoryRules}
                  onChange={(event) => {
                    setMandatoryRules(event.target.value);
                    setPreferenceStatus("saved");
                  }}
                  maxLength={12000}
                  rows={5}
                  className="w-full resize-y rounded-md border border-input bg-background px-3 py-2 text-sm outline-none focus-visible:ring-2 focus-visible:ring-ring"
                  placeholder="Ví dụ: Trả lời bằng tiếng Việt, nêu rõ khi thiếu dữ liệu…"
                />
              </label>
              <label className="block space-y-2">
                <span className="text-sm font-medium">Thông tin lưu trữ</span>
                <span className="block text-xs text-muted-foreground">Pixel dùng khi câu hỏi liên quan hoặc bạn hỏi về ghi nhớ</span>
                <textarea
                  value={memories}
                  onChange={(event) => {
                    setMemories(event.target.value);
                    setPreferenceStatus("saved");
                  }}
                  maxLength={12000}
                  rows={5}
                  className="w-full resize-y rounded-md border border-input bg-background px-3 py-2 text-sm outline-none focus-visible:ring-2 focus-visible:ring-ring"
                  placeholder="Thông tin bạn muốn Pixel ghi nhớ…"
                />
              </label>
              <div className="flex items-center justify-end gap-2">
                <p className="mr-auto text-xs text-muted-foreground" aria-live="polite">
                  {preferenceStatus === "saving" ? "Đang lưu…" : preferenceStatus === "error" ? "Chưa lưu được" : "Có thể lưu lại"}
                </p>
                <Button
                  type="button"
                  size="sm"
                  disabled={savePrefMut.isPending}
                  onClick={() => {
                    setPreferenceStatus("saving");
                    savePrefMut.mutate({ data: { mandatoryRules, memories } });
                  }}
                >
                  {savePrefMut.isPending ? <LoaderCircle className="animate-spin" /> : <Check />} Lưu
                </Button>
              </div>
            </div>
          )}
        </DialogContent>
      </Dialog>
      <Dialog open={reportOpen} onOpenChange={setReportOpen}>
        <DialogContent title="Báo cáo kiểm tra API" className="max-w-xl">
          {lastCheckResults.length === 0 ? (
            <p className="text-sm text-muted-foreground">Chưa có kết quả kiểm tra.</p>
          ) : (
            <div className="space-y-3">
              <p className="text-xs text-muted-foreground">
                Kiểm tra lúc: {reportCheckedAt ? new Date(reportCheckedAt).toLocaleString("vi-VN") : "Không rõ"}
              </p>
              <div className="flex flex-wrap gap-2 text-xs">
                <span className="rounded-full bg-profit/10 px-2.5 py-1 text-profit">
                  {lastCheckResults.filter((result) => result.status === "active").length} hoạt động
                </span>
                <span className="rounded-full bg-loss/10 px-2.5 py-1 text-loss">
                  {lastCheckResults.filter((result) => result.status === "inactive").length} không hoạt động
                </span>
                <span className="rounded-full bg-muted px-2.5 py-1 text-muted-foreground">
                  {lastCheckResults.filter((result) => result.status === null).length} chưa kiểm tra được
                </span>
              </div>
              <div className="space-y-2">
                {lastCheckResults.map((result) => {
                  const key = keys.find((item) => item.id === result.id);
                  const statusLabel = result.status === "active"
                    ? "Hoạt động"
                    : result.status === "inactive"
                      ? "Không hoạt động"
                      : "Không kiểm tra được";
                  return (
                    <div key={result.id} className="rounded-lg border border-border/70 px-3 py-2">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <span className="text-sm font-medium">{key?.name ?? result.id}</span>
                        <span className={`text-xs ${result.status === "active" ? "text-profit" : result.status === "inactive" ? "text-loss" : "text-muted-foreground"}`}>
                          {statusLabel}
                        </span>
                      </div>
                      {key && <p className="mt-1 text-xs text-muted-foreground">{key.provider}</p>}
                      {result.error && <p className="mt-1 text-xs text-loss">{result.error}</p>}
                    </div>
                  );
                })}
              </div>
            </div>
          )}
        </DialogContent>
      </Dialog>
    </div>
  );
}