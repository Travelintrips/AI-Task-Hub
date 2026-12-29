import { closeSync, constants, fstatSync, openSync, readSync } from "node:fs";

export const VPS_CREDENTIAL_DIR = "/run/cst-dev-vps-storage-credentials";
export const VPS_DSN_FILE = VPS_CREDENTIAL_DIR + "/reader.dsn";
export const VPS_CA_FILE = VPS_CREDENTIAL_DIR + "/reader-ca.pem";
export const VPS_UID_FILE = VPS_CREDENTIAL_DIR + "/google-uids";
export const VPS_INVENTORY_FILE = "/run/cst-dev-vps-storage/inventory.json";

/** Fixed root-owned, group-readable files; no arbitrary paths or ambient fallback. */
export function readVpsCredential(path: string): string | null {
  if (![VPS_DSN_FILE, VPS_CA_FILE, VPS_UID_FILE].includes(path)) return null;
  const max = path === VPS_CA_FILE ? 65536 : 4096;
  let fd: number | undefined;
  try {
    fd = openSync(path, constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK);
    const st = fstatSync(fd);
    if (!st.isFile() || st.uid !== 0 || st.gid !== 1000 || st.nlink !== 1 ||
        (st.mode & 0o7777) !== 0o640 || st.size < 1 || st.size > max) return null;
    const buf = Buffer.alloc(max + 1);
    let n = 0;
    while (n < buf.length) {
      const add = readSync(fd, buf, n, buf.length - n, null);
      if (!add) break;
      n += add;
    }
    const after = fstatSync(fd);
    if (n !== st.size || after.size !== st.size || after.mtimeMs !== st.mtimeMs ||
        after.ctimeMs !== st.ctimeMs) return null;
    return buf.subarray(0, n).toString("utf8");
  } catch { return null; }
  finally { if (fd !== undefined) closeSync(fd); }
}
