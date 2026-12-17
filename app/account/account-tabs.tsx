import Link from "next/link";

// 17 Dec 2026: the two Account security pages (password, two-step) link to
// each other, so each is easy to find from the other.
export function AccountTabs({ current, showTwoStep }: { current: "password" | "two-step"; showTwoStep: boolean }) {
  if (!showTwoStep) return null;
  const tabs = [
    { key: "password", href: "/account/password", label: "Password" },
    { key: "two-step", href: "/account/two-step", label: "Two-step sign-in" },
  ] as const;
  return (
    <nav className="fm-account-tabs" aria-label="Account security">
      {tabs.map((t) => (
        <Link key={t.key} href={t.href} aria-current={t.key === current ? "page" : undefined}>
          {t.label}
        </Link>
      ))}
    </nav>
  );
}
