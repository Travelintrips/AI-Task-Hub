# Source-only validator for the observed systemd DynamicUser POSIX ACL.
# Never reads or outputs credential payloads.
import os
import stat
import struct
import sys

def exact_acl(raw, perm, uid):
    if len(raw) != 44 or raw[:4] != struct.pack("<I", 2):
        return False
    entries = [struct.unpack_from("<HHI", raw, i) for i in range(4, len(raw), 8)]
    invalid = 0xffffffff
    return entries == [(1, perm, invalid), (2, perm, uid), (4, 0, invalid),
                       (16, perm, invalid), (32, 0, invalid)]

def protected_fd(fd, mode, perm, directory, uid):
    s = os.fstat(fd)
    return ((stat.S_ISDIR(s.st_mode) if directory else
             stat.S_ISREG(s.st_mode) and s.st_nlink == 1)
            and s.st_uid == 0 and s.st_gid == 0
            and stat.S_IMODE(s.st_mode) == mode
            and bool(os.fstatvfs(fd).f_flag & os.ST_RDONLY)
            and exact_acl(os.getxattr(fd, "system.posix_acl_access"), perm, uid))

def main():
    uid = os.geteuid()
    if uid == 0 or len(sys.argv) != 1:
        return 1
    if not protected_fd(3, 0o550, 5, True, uid):
        return 1
    if not protected_fd(4, 0o440, 4, False, uid):
        return 1
    # The passed descriptors must refer to the same read-only credential fs.
    if os.fstat(3).st_dev != os.fstat(4).st_dev:
        return 1
    return 0

if __name__ == "__main__":
    try:
        sys.exit(main())
    except (OSError, ValueError, struct.error):
        sys.exit(1)
