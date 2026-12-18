// Last-resort recovery for two-step sign-in (lib/auth/two-step.ts): turns it
// off for one account, for when an admin, usually the Root admin, has lost
// both their authenticator app and their backup codes. Another admin can't
// do this for the Root admin from the Users page, so it needs someone with
// access to the database settings. It signs the account out everywhere and
// writes an audit entry. The password is unchanged. Run:
//   npx tsx scripts/reset-two-step.ts admin@gmail.com
import { prisma } from "../lib/prisma";
import { clearTwoStep } from "../lib/auth/two-step";
import { logAudit } from "../lib/audit";

async function main() {
  const email = process.argv[2]?.trim().toLowerCase();
  if (!email) {
    console.error("Usage: npx tsx scripts/reset-two-step.ts <email>");
    process.exit(1);
  }
  const user = await prisma.user.findUnique({ where: { email }, select: { id: true, totpEnabledAt: true } });
  if (!user) {
    console.error(`No account with the email ${email}.`);
    process.exit(1);
  }
  if (!user.totpEnabledAt) {
    console.log(`Two-step sign-in is already off for ${email}. Nothing changed.`);
    return;
  }
  await prisma.$transaction(async (tx) => {
    await clearTwoStep(user.id, tx);
    await tx.session.deleteMany({ where: { userId: user.id } });
    await logAudit(
      { actorId: null, action: "auth.two_step_reset", targetType: "User", targetId: user.id, after: { email, via: "script" } },
      tx
    );
  });
  console.log(`Two-step sign-in is now off for ${email}. They can sign in with their password and set it up again.`);
}

main()
  .catch((err) => {
    console.error(err instanceof Error ? err.message : err);
    process.exitCode = 1;
  })
  .finally(() => prisma.$disconnect());
