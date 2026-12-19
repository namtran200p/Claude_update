import { Cell, Pie, PieChart, ResponsiveContainer, Tooltip } from "recharts";
import { displayMoney } from "@/lib/display";
import { useUiStore } from "@/lib/ui-store";

/**
 * Phần VẼ biểu đồ tròn VPS / SSI (dùng Recharts).
 * Tách riêng để BrokerPieChart tải file này trễ (lazy-load).
 */

const PIE_COLORS: Record<string, string> = {
  VPS: "var(--app-chart-stock)",
  SSI: "var(--app-chart-bank)",
};

export default function BrokerPieChartCanvas({
  slices,
  usdVnd,
}: {
  slices: { key: string; label: string; value: number; pct: number }[];
  usdVnd: number;
}) {
  const currency = useUiStore((s) => s.currency);
  return (
    <ResponsiveContainer width="100%" height="100%">
          <PieChart>
            <Pie
              data={slices}
              dataKey="value"
              nameKey="label"
              cx="50%"
              cy="50%"
              innerRadius={52}
              outerRadius={78}
              paddingAngle={slices.length > 1 ? 3 : 0}
              stroke="var(--app-surface)"
              strokeWidth={3}
            >
              {slices.map((r) => (
                <Cell key={r.key} fill={PIE_COLORS[r.key] ?? "var(--app-navy)"} />
              ))}
            </Pie>
            <Tooltip
              wrapperStyle={{ zIndex: 30 }}
              content={({ active, payload }) => {
                if (!active || !payload?.length) return null;
                const p = payload[0].payload as { label: string; value: number; pct: number };
                return (
                                    <div className="rounded-lg border border-border bg-background px-3 py-2.5 text-sm text-foreground shadow-lg">
                    <p className="font-semibold">{p.label}</p>
                    <p className="mt-1 font-mono text-sm font-medium tabular-nums">
                      {displayMoney(p.value, currency, usdVnd)}
                    </p>
                    <p className="mt-0.5 text-xs font-medium text-foreground">{p.pct.toFixed(1)}%</p>
                  </div>
                );
              }}
            />
          </PieChart>
        </ResponsiveContainer>
  );
}
