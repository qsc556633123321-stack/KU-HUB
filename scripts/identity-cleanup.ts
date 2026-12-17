import { getPool, closeDb } from "../src/platform/db";
import { retireMembers } from "../src/identity/member";
async function cleanup() {
  const retired = await retireMembers();
  for (const table of ["ku_pending", "ku_grants", "ku_objects"]) {
    await getPool().query("delete from " + table + " where expires_at<now()");
  }
  console.log({ retired });
}
cleanup()
  .catch(() => {
    console.error("Identity maintenance failed");
    process.exitCode = 1;
  })
  .finally(closeDb);
