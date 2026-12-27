import { readFile } from "node:fs/promises";
import {
  readVpsStorageOwnerPublicKeyLocally,
  signVpsStoragePermitLocally,
} from "./owner-sign-permit.mjs";

const [modeOrPayload, ...rest] = process.argv.slice(2);
const keyPath = process.env.VPS_STORAGE_OWNER_PRIVATE_KEY_FILE;

if (!keyPath) {
  process.stderr.write("VPS_STORAGE_OWNER_PRIVATE_KEY_FILE must point to the Owner-local key file\n");
  process.exitCode = 2;
} else if (modeOrPayload === "--export-public-key" && rest.length === 0) {
  try {
    const publicIdentity = await readVpsStorageOwnerPublicKeyLocally(keyPath);
    process.stdout.write(JSON.stringify(publicIdentity) + "\n");
  } catch (error) {
    process.stderr.write(String(error?.message || "public key export failed") + "\n");
    process.exitCode = 1;
  }
} else if (modeOrPayload && rest.length === 0) {
  try {
    const payload = JSON.parse(await readFile(modeOrPayload, "utf8"));
    const envelope = await signVpsStoragePermitLocally(payload, keyPath);
    process.stdout.write(JSON.stringify(envelope) + "\n");
  } catch (error) {
    process.stderr.write(String(error?.message || "permit signing failed") + "\n");
    process.exitCode = 1;
  }
} else {
  process.stderr.write("Usage: VPS_STORAGE_OWNER_PRIVATE_KEY_FILE=/owner/local/key.pem node owner-sign-permit-cli.mjs --export-public-key | permit-payload.json\n");
  process.exitCode = 2;
}
