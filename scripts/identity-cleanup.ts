import { closeDb } from "../src/platform/db";
import { maintain } from "../src/identity/maintenance";
maintain(true)
  .then(console.log)
  .catch(() => {
    console.error("Identity maintenance failed");
    process.exitCode = 1;
  })
  .finally(closeDb);
