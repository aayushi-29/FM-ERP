"use client";

import { useRouter } from "next/navigation";
import { broadcastSignOut } from "@/app/components/idle-logout";

export function SignOutButton() {
  const router = useRouter();

  async function handleSignOut() {
    await fetch("/api/auth/logout", { method: "POST" });
    // Other open tabs follow this one to the login page.
    broadcastSignOut("manual");
    router.push("/login");
    router.refresh();
  }

  return <button onClick={handleSignOut}>Sign out</button>;
}
