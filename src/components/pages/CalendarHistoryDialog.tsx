import type { Dispatch, SetStateAction } from "react";
import { Dialog, DialogContent } from "@/components/ui/dialog";
import { formatViDayMonth } from "@/engine/dates";
import type { CalendarEvent } from "@/engine/calendar";

type CalendarHistoryDialogProps = {
  open: boolean;
  onOpenChange: Dispatch<SetStateAction<boolean>>;
  historyYears: {
    year: string;
    items: { ev: CalendarEvent; occur: string }[];
  }[];
  collapsedYears: Record<string, boolean>;
  setCollapsedYears: Dispatch<SetStateAction<Record<string, boolean>>>;
  goToDate: (iso: string) => void;
};

export function CalendarHistoryDialog({
  open: historyOpen,
  onOpenChange: setHistoryOpen,
  historyYears,
  collapsedYears,
  setCollapsedYears,
  goToDate,
}: CalendarHistoryDialogProps) {
  return (
    <Dialog open={historyOpen} onOpenChange={setHistoryOpen}>
      <DialogContent
        title="Lịch sử sự kiện"
        className="max-w-xl bg-white border-[#E2E8F0] dark:border-[#334155] dark:bg-[#354969]"
      >
        {historyYears.length === 0 ? (
          <p className="rounded-xl border border-dashed border-[#94A3B8] bg-[#CDD5DF] px-3 py-6 text-center text-sm text-[#64748B] dark:border-[#334155] dark:bg-[#0F172A] dark:text-[#94A3B8]">
            Chưa có sự kiện trước giờ.
          </p>
        ) : (
          <div className="space-y-4">
            {historyYears.map((group) => {
              const byDate = group.items.reduce<
                Record<string, typeof group.items>
              >((acc, item) => {
                acc[item.occur] ??= [];
                acc[item.occur].push(item);
                return acc;
              }, {});
              const isCollapsed = !!collapsedYears[group.year];

              return (
                <section key={group.year} className="relative last:mb-0">
                  <div className="relative flex items-center gap-2 pl-1">
                    <div className="absolute left-0 top-1/2 h-px w-5 -translate-y-1/2 bg-[#CBD5E1] dark:bg-[#334155]" />
                    <div className="absolute left-[calc(100%-0.2rem)] top-1/2 h-px w-4 -translate-y-1/2 bg-[#CBD5E1] dark:bg-[#334155]" />
                    <button
                      type="button"
                      onClick={() =>
                        setCollapsedYears((prev) => ({
                          ...prev,
                          [group.year]: !prev[group.year],
                        }))
                      }
                      className="relative z-10 flex items-center rounded-xl border border-[#0F172A] bg-[#0F172A] px-3 py-2 text-left shadow-sm transition hover:bg-[#1E293B] dark:border-[#94A3B8] dark:bg-[#354969] dark:hover:bg-[#475569]"
                    >
                      <span className="text-[11px] font-bold tabular-nums tracking-[0.14em] text-white dark:text-white">
                        {group.year}
                      </span>
                    </button>
                  </div>

                  {!isCollapsed && (
                    <div className="relative mt-2 ml-4 border-l border-[#CBD5E1] pl-3 dark:border-[#334155]">
                      {Object.entries(byDate).map(([date, items]) => (
                        <div key={date} className="pb-6 last:pb-0">
                          <div className="flex items-center gap-2 text-[11px] font-semibold tabular-nums tracking-[0.08em] text-[#475569] dark:text-[#94A3B8]">
                            <span className="inline-block h-2 w-2 rounded-full bg-[#94A3B8] dark:bg-[#64748B]" />
                            <span>{formatViDayMonth(date)}</span>
                          </div>

                          <div className="mt-1 ml-4 border-l border-[#E2E8F0] pl-3 dark:border-[#334155]">
                            {items.map(({ ev, occur }) => (
                              <button
                                key={`${ev.id}:${occur}`}
                                type="button"
                                onClick={() => {
                                  goToDate(occur);
                                  setHistoryOpen(false);
                                }}
                                className="group block w-full py-1 text-left transition hover:text-[#0F172A] dark:hover:text-white"
                              >
                                <span className="block text-xs leading-5 text-[#0F172A] transition group-hover:text-[#0F172A] dark:text-white dark:group-hover:text-white">
                                  {ev.title}
                                  {ev.yearly ? " · hàng năm" : ""}
                                </span>
                              </button>
                            ))}
                          </div>
                        </div>
                      ))}
                    </div>
                  )}
                </section>
              );
            })}
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
}
