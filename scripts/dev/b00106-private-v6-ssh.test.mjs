// Source-only guard regression: no SSH, database, namespaces or model calls.
import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';

const script=readFileSync(new URL('./b00106-ssh-review-private-v6.sh',import.meta.url),'utf8');
const caller=readFileSync(new URL('./b00106-ssh-review-capture-once.mjs',import.meta.url),'utf8');

test('SSH preflight and one-shot receiver use the same pinned private network path',()=>{
 assert.match(caller,/b00106-ssh-review-private-v6\.sh/);
 assert.match(caller,/preflight \x27:\x27receive /);
 assert.doesNotMatch(caller,/b00106-ssh-review-receiver\.mjs \x27\+gitSha/);
 assert.match(script,/CONTAINER=ai-task-development/);
 assert.match(script,/DB_NETWORK=b00106-dev-postgres-v6/);
 assert.match(script,/^\[\[ \$\(id -u\) == 0 && \$\(uname -s\) == Linux \]\]/m);
 assert.match(script,/git -C "\$REPO" rev-parse HEAD/);
 assert.match(script,/git -C "\$REPO" status --porcelain=v1 --untracked-files=all/);
 assert.match(script,/docker inspect "\$CONTAINER" --format '\{\{\.State\.Pid\}\}'/);
 assert.match(script,/nsenter -t "\$pid" -n node scripts\/dev\/b00106-ssh-review-host-preflight\.mjs/);
 assert.match(script,/nsenter -t "\$pid" -n env/);
 assert.match(script,/node scripts\/dev\/b00106-ssh-review-receiver\.mjs/);
});
test('temporary mount and DNS never change the host resolver or route permanently',()=>{
 assert.match(script,/unshare --mount --propagation private/);
 assert.match(script,/nameserver 127\.0\.0\.11/);
 assert.match(script,/mount --bind "\$tmp" "\$\(readlink -f \/etc\/resolv\.conf\)"/);
 assert.match(script,/trap 'rm -f "\$tmp"' EXIT/);
 assert.doesNotMatch(script,/ip -6 route add|iptables|ip6tables|resolvectl|nmcli|docker network create/);
 assert.doesNotMatch(script,/chmod 777|chown.*\/etc\/resolv/);
});
test('receiver inherits only DEV source-only flags and keeps OTP/worker off',()=>{
 assert.match(script,/NODE_ENV=development APP_ENV=development/);
 assert.match(script,/B00106_SINGLE_OPENCLAW_REVIEW_ENABLED=true/);
 assert.match(script,/B00106_CONFIRMED_CONSENT_STAGE_ENABLED=false/);
 assert.doesNotMatch(script,/B00106_OWNER_OTP_ISSUE_ENABLED=true/);
 assert.doesNotMatch(script,/AI_TASK_DEV_B00106_POSTNATIVE_CLAIM_ENABLED=true/);
 assert.doesNotMatch(script,/B00106_WORKER_EXECUTE_ENABLED=true/);
 assert.match(caller,/REPLAY_BLOCK_NOT_INDEPENDENTLY_PROVEN/);
});
