import type { BillingMonth } from "@/lib/dashboard/billing-series";
import { niceScale } from "@/lib/dashboard/billing-series";
import { formatMoney } from "@/lib/ui/format";

// 17 Dec 2026: server-rendered bar chart (plain SVG, no chart library),
// invoiced vs received per month. A visually hidden table carries the same
// numbers for screen readers.

const W = 640;
const H = 240;
const PAD = { top: 12, right: 8, bottom: 28, left: 58 };

function compactMoney(value: number): string {
  if (value === 0) return "₹0";
  return new Intl.NumberFormat("en-IN", {
    style: "currency",
    currency: "INR",
    notation: "compact",
    minimumFractionDigits: 0,
    maximumFractionDigits: 1,
  }).format(value);
}

export function BillingChart({ series, title = "Invoiced vs received" }: { series: BillingMonth[]; title?: string }) {
  const totalInvoiced = series.reduce((s, m) => s + m.invoiced, 0);
  const totalReceived = series.reduce((s, m) => s + m.received, 0);
  const peak = Math.max(0, ...series.map((m) => Math.max(m.invoiced, m.received)));
  const { max, ticks } = niceScale(peak);
  const plotW = W - PAD.left - PAD.right;
  const plotH = H - PAD.top - PAD.bottom;
  const group = plotW / Math.max(series.length, 1);
  const barW = Math.min(26, group * 0.3);
  const y = (v: number) => PAD.top + plotH - (v / max) * plotH;
  const first = series[0]?.label ?? "";
  const last = series[series.length - 1]?.label ?? "";

  return (
    <section className="glass glass-sm glass-card fm-section fm-chart-card" aria-labelledby="fm-billing-chart-title">
      <div className="fm-row-between fm-chart-head">
        <div>
          <h3 id="fm-billing-chart-title">{title}</h3>
          <p className="fm-li-meta">
            Last {series.length} months, {first} to {last}
          </p>
        </div>
        <dl className="fm-chart-legend">
          <div>
            <dt>
              <span className="fm-chart-key fm-chart-key-invoiced" aria-hidden="true" /> Invoiced
            </dt>
            <dd>{formatMoney(totalInvoiced)}</dd>
          </div>
          <div>
            <dt>
              <span className="fm-chart-key fm-chart-key-received" aria-hidden="true" /> Received
            </dt>
            <dd>{formatMoney(totalReceived)}</dd>
          </div>
        </dl>
      </div>

      {peak === 0 ? (
        <p className="fm-empty">No invoices or payments in the last {series.length} months yet.</p>
      ) : (
        <svg className="fm-chart" viewBox={`0 0 ${W} ${H}`} aria-hidden="true" focusable="false">
          {ticks.map((t) => (
            <g key={t}>
              <line className="fm-chart-grid" x1={PAD.left} x2={W - PAD.right} y1={y(t)} y2={y(t)} />
              <text className="fm-chart-axis" x={PAD.left - 8} y={y(t) + 4} textAnchor="end">
                {compactMoney(t)}
              </text>
            </g>
          ))}
          {series.map((m, i) => {
            const cx = PAD.left + group * i + group / 2;
            return (
              <g key={m.key}>
                <rect
                  className="fm-chart-bar fm-chart-bar-invoiced"
                  x={cx - barW - 2}
                  y={y(m.invoiced)}
                  width={barW}
                  height={Math.max(0, PAD.top + plotH - y(m.invoiced))}
                  rx={4}
                >
                  <title>{`${m.label}: invoiced ${formatMoney(m.invoiced)}`}</title>
                </rect>
                <rect
                  className="fm-chart-bar fm-chart-bar-received"
                  x={cx + 2}
                  y={y(m.received)}
                  width={barW}
                  height={Math.max(0, PAD.top + plotH - y(m.received))}
                  rx={4}
                >
                  <title>{`${m.label}: received ${formatMoney(m.received)}`}</title>
                </rect>
                <text className="fm-chart-axis" x={cx} y={H - 8} textAnchor="middle">
                  {m.label}
                </text>
              </g>
            );
          })}
          <line className="fm-chart-baseline" x1={PAD.left} x2={W - PAD.right} y1={y(0)} y2={y(0)} />
        </svg>
      )}

      <table className="fm-sr-only">
        <caption>{title}, by month</caption>
        <thead>
          <tr>
            <th scope="col">Month</th>
            <th scope="col">Invoiced</th>
            <th scope="col">Received</th>
          </tr>
        </thead>
        <tbody>
          {series.map((m) => (
            <tr key={m.key}>
              <th scope="row">{m.label}</th>
              <td>{formatMoney(m.invoiced)}</td>
              <td>{formatMoney(m.received)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </section>
  );
}
