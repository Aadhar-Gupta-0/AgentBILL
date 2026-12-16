// Moves the desk's mock ledgers (and with them the payment memory) into
// .state/archive/<time>/ so the next desk start begins with an empty ledger.
// Nothing is deleted. Use before a judged run so rehearsal payments cannot
// mark a judge's invoice as already paid.  Usage: npm run ledger:archive
import { existsSync, mkdirSync, readdirSync, renameSync } from "node:fs";
import { join } from "node:path";

const dir = ".state";
const files = existsSync(dir)
  ? readdirSync(dir).filter((f) =>
      /^(desk-ledger|desk-ledger-fixture|mock-bank)\.db(-wal|-shm|-journal)?$/.test(
        f,
      ),
    )
  : [];
if (!files.length)
  console.log(
    "No ledger to archive. The next run starts with an empty payment memory.",
  );
else {
  const to = join(
    dir,
    "archive",
    new Date().toISOString().replace(/[:.]/g, "-"),
  );
  mkdirSync(to, { recursive: true });
  for (const f of files) renameSync(join(dir, f), join(to, f));
  console.log(
    `Archived ${files.join(", ")} to ${to}. Stop the desk first if it is running.`,
  );
}
