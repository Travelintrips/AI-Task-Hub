import { readFile } from "node:fs/promises";
import { signVpsStoragePermitLocally } from "./owner-sign-permit.mjs";

const [payloadPath] = process.argv.slice(2);
const keyPath = process.env.VPS_STORAGE_OWNER_PRIVATE_KEY_FILE;

if (!payloadPath || !keyPath) {
  process.stderr.write("Usage: VPS_STORAGE_OWNER_PRIVATE_KEY_FILE=/owner/local/key.pem node owner-sign-permit-cli.mjs permit-payload.json\n");
  process.exitCode = 2;
} else {
  try {
    const payload = JSON.parse(await readFile(payloadPath, "utf8"));
    const envelope = await signVpsStoragePermitLocally(payload, keyPath);
    process.stdout.write(JSON.stringify(envelope) + "\n");
  } catch (error) {
    process.stderr.write(String(error?.message || "permit signing failed") + "\n");
    process.exitCode = 1;
  }
}
