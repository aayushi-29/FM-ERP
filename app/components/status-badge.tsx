import { statusBadgeClass, statusLabel } from "@/lib/ui/format";

// One badge for every status code in the app, so "ON_HOLD", "PENDING" etc.
// always read as plain words with a colour that matches their meaning.
export function StatusBadge({ status }: { status: string | null | undefined }) {
  return <span className={statusBadgeClass(status)}>{statusLabel(status)}</span>;
}
