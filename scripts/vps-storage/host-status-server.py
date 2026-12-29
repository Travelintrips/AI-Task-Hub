#!/usr/bin/env python3
"""Unix-domain status-only server. No deletion or host resource operation."""
import argparse
import os
import socket
import stat
from pathlib import Path
import importlib.util
_protocol_path = Path(__file__).with_name('host-status-protocol.py')
_spec = importlib.util.spec_from_file_location('host_status_protocol', _protocol_path)
_protocol = importlib.util.module_from_spec(_spec)
_spec.loader.exec_module(_protocol)
response_for_bytes = _protocol.response_for_bytes
encode_response = _protocol.encode_response
_trust_path = Path(__file__).with_name('host-trust-config.py')
_trust_spec = importlib.util.spec_from_file_location('host_trust_config', _trust_path)
_trust = importlib.util.module_from_spec(_trust_spec)
_trust_spec.loader.exec_module(_trust)
load_trust_config = _trust.load_trust_config
DEFAULT_TRUST_CONFIG = _trust.DEFAULT_TRUST_CONFIG

MAX_RESPONSE_BYTES = 2048

def handle_client(conn, allowed_uids, trust_config_state='missing'):
    if not hasattr(socket, 'SO_PEERCRED'):
        raise RuntimeError('SO_PEERCRED is required on this Linux host')
    creds = conn.getsockopt(socket.SOL_SOCKET, socket.SO_PEERCRED, 12)
    _pid = int.from_bytes(creds[0:4], byteorder='little', signed=True)
    peer_uid = int.from_bytes(creds[4:8], byteorder='little', signed=False)
    data = conn.recv(1025)
    response = response_for_bytes(data, peer_uid, allowed_uids, trust_config_state)
    encoded = encode_response(response)
    if len(encoded) > MAX_RESPONSE_BYTES:
        raise RuntimeError('internal response size limit exceeded')
    conn.sendall(encoded)

def serve(socket_path, allowed_uids, trust_config_state='missing', socket_gid=0):
    path = Path(socket_path)
    parent = path.parent
    parent_stat = parent.lstat()
    if not stat.S_ISDIR(parent_stat.st_mode) or parent_stat.st_uid != 0 or stat.S_IMODE(parent_stat.st_mode) != 0o750:
        raise RuntimeError('socket parent must be root-owned mode 0750')
    if path.exists() or path.is_symlink():
        raise RuntimeError('refusing to replace existing socket path')
    server = socket.socket(socket.AF_UNIX, socket.SOCK_STREAM)
    try:
        server.bind(str(path))
        os.chown(path, 0, socket_gid, follow_symlinks=False)
        os.chmod(path, 0o660, follow_symlinks=False)
        server.listen(8)
        while True:
            conn, _ = server.accept()
            with conn:
                handle_client(conn, allowed_uids, trust_config_state)
    finally:
        server.close()

def main():
    parser = argparse.ArgumentParser()
    parser.add_argument('--socket-path', required=True)
    parser.add_argument('--allowed-uids', required=True)
    parser.add_argument('--socket-gid', type=int, default=0)
    parser.add_argument('--trust-config-path', default=DEFAULT_TRUST_CONFIG)
    args = parser.parse_args()
    allowed = {int(x) for x in args.allowed_uids.split(',') if x}
    if not allowed or any(x < 0 for x in allowed):
        raise SystemExit('at least one non-negative allowed UID is required')
    if args.socket_gid < 0:
        raise SystemExit('socket GID must be non-negative')
    try:
        trust = load_trust_config(args.trust_config_path)
        trust_state = 'valid' if trust['environment'] == 'CST-DEV' else 'missing'
    except Exception:
        # Fail closed. Do not expose trust-file contents or parser details.
        trust_state = 'missing'
    serve(args.socket_path, allowed, trust_config_state=trust_state, socket_gid=args.socket_gid)

if __name__ == '__main__':
    main()
