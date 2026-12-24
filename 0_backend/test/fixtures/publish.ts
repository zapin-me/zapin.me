// Publishes one note through the real nostr-tools pool, then stays alive long
// enough for late relay failures to surface. Run as a child process so an
// unhandled rejection shows up as a non-zero exit code, as it would in
// production.
import { generateSecretKey, SimplePool } from "nostr-tools";
import { sendNostrEvent } from "../../src/services/_nostr";

(async () => {
  const note = await sendNostrEvent({
    sk: generateSecretKey(),
    content: "gm",
    pool: new SimplePool(),
  });
  console.log(`NOTE=${note ? note.id : null}`);
  setTimeout(() => {
    console.log("ALIVE");
    process.exit(0);
  }, 1000);
})();
