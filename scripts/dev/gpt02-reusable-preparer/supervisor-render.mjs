// Offline compatibility fixture only. Never reads custody, opens a connection,
// writes a deployed supervisor or authorizes execution. Caller supplies tested
// source bytes, and must review/pair the candidate with the exact DB release.
import { createHash } from 'node:crypto';

const digest = s => createHash('sha256').update(s, 'utf8').digest('hex');
export const BASELINE_SHA256 = '80647d0b3ff713df717fe5e420780364177592d58ab648fc9718de3a23741852';
export const FIXTURE_SHA256 = '015c3a4b1af6dbb3dbbdcd644ab3fed7827287c0bcc99cd85cfff5324def19b9';
export const OLD_BODY_SHA256 = 'b096bd1a8258d685f0053e528b35e729ecb4eccc459aea05679e25939800cb33';
export const NEW_BODY_SHA256 = '7c32684219dd9c83397dd0298b4d65655557c09dd3324c130dffe3845ba9902b';

function replaceExactlyOnce(source, before, after) {
  if (source.split(before).length !== 2) throw Error('RELOCK_RENDER_ANCHOR_MISMATCH');
  return source.replace(before, after);
}

export function renderReusableRelockSupervisor(baseline, fixtureSql) {
  if (typeof baseline !== 'string' || digest(baseline) !== BASELINE_SHA256)
    throw Error('RELOCK_RENDER_BASELINE_MISMATCH');
  if (typeof fixtureSql !== 'string' || digest(fixtureSql) !== FIXTURE_SHA256)
    throw Error('RELOCK_RENDER_FIXTURE_MISMATCH');
  const parts = fixtureSql.split('$function$');
  if (parts.length !== 3 || digest(parts[1]) !== NEW_BODY_SHA256)
    throw Error('RELOCK_RENDER_BODY_MISMATCH');
  // Not a permissive list: the old SQL is deliberately NOT accepted by the
  // candidate. All ACL, owner, role, search_path, timeout and lane guards remain.
  const pinned = replaceExactlyOnce(baseline, OLD_BODY_SHA256, NEW_BODY_SHA256);
  return replaceExactlyOnce(pinned,
    "typeof row?.canary_active!=='boolean' ||",
    "row?.canary_active!==false ||");
}
