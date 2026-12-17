// Lists accounts whose emails differ only by capitals or spaces, i.e. the
// same person with two accounts. Read-only: it changes nothing.
//
// The 17 Dec 2026 migration lower-cases every stored email except where
// that would clash with another account; any such pair is left untouched
// for an Admin to resolve (usually by deactivating the newer one). Run:
//   npx tsx scripts/find-duplicate-emails.ts
import { prisma } from "../lib/prisma";

async function main() {
  const rows = await prisma.$queryRaw<{ normalized: string; ids: string[]; emails: string[] }[]>`
    SELECT lower(btrim("email")) AS normalized,
           array_agg("id" ORDER BY "createdAt") AS ids,
           array_agg("email" ORDER BY "createdAt") AS emails
    FROM "User"
    GROUP BY lower(btrim("email"))
    HAVING count(*) > 1
  `;
  if (rows.length === 0) {
    console.log("No duplicate emails. Every email has exactly one account.");
    return;
  }
  console.log(`${rows.length} email(s) have more than one account (oldest first):`);
  for (const row of rows) console.log(`- ${row.normalized}: ${row.emails.join(", ")} (ids ${row.ids.join(", ")})`);
}

main()
  .catch((err) => {
    console.error(err);
    process.exitCode = 1;
  })
  .finally(() => prisma.$disconnect());
