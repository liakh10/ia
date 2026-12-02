#!/bin/zsh
# The runner's end to end with every model call sealed by a local Apostille gateway (flagship3 SPEC §13 rollout track 1, "dogfood").
# Local only: the Apostille gateway part's validator (apostille/gateway/test/chain/chain.sh: RPC 42899, its lock, max 3 validators) is the
# gateway's clock; a throwaway Grade B lab notary key and a lab tab (tab file + session-key token) are made in the run dir; the gateway
# runs with the lab budget guard (Haiku 5.5 only); then runner/test/e2e.sh (its own validator and lock) runs with IA_APOSTILLE_BASE and
# IA_APOSTILLE_TAB, and its apostille check verifies every receipt with @apostille/sdk. Everything this script started is stopped.
#   zsh runner/test/sealed.sh        (IA_E2E_MODELS default: anthropic/claude-haiku-5-5,enrol/scripted-careful-1)
set -e
here=${0:A:h}
sol=${here:h:h:h}
ap=$sol/apostille
[[ -f $sol/_x/ia/STOP ]] && { echo "STOP file present: not running"; exit 1; }
[[ -f $ap/sdk/dist/index.js ]] || { echo "no $ap/sdk/dist: build the SDK first"; exit 1; }
run=$sol/scratchpad/ia-apostille/$(date +%Y%m%d-%H%M%S)
mkdir -p $run
port=${IA_APOSTILLE_PORT:-5897}
program=$(node -e "console.log(JSON.parse(require('fs').readFileSync('$ap/program/test/vectors.json','utf8')).program_id)")
gwpid=
cleanup() {
  [[ -n $gwpid ]] && { kill $gwpid 2>/dev/null || true; for i in {1..20}; do kill -0 $gwpid 2>/dev/null || break; sleep 0.5; done; }
  zsh $ap/gateway/test/chain/chain.sh stop || true
}
trap cleanup EXIT
if lsof -nP -iTCP:$port -sTCP:LISTEN >/dev/null 2>&1; then echo "port $port in use: set IA_APOSTILLE_PORT"; exit 1; fi

zsh $ap/gateway/test/chain/chain.sh start

# a throwaway lab notary key, a funded lab tab and its session-key token (nothing is printed but public keys)
node --input-type=module - $run $program $ap/sdk/dist/index.js <<'EOF'
import fs from 'node:fs';
import crypto from 'node:crypto';
const [run, programId, sdkPath] = process.argv.slice(2);
const sdk = await import(sdkPath);
const seedOf = k => k.export({ format: 'der', type: 'pkcs8' }).subarray(16);
const pubOf = k => crypto.createPublicKey(k).export({ format: 'der', type: 'spki' }).subarray(12);
const nk = crypto.generateKeyPairSync('ed25519').privateKey;
fs.writeFileSync(`${run}/notary.json`, JSON.stringify([...seedOf(nk), ...pubOf(nk)]), { mode: 0o600 });
const sk = crypto.generateKeyPairSync('ed25519').privateKey;
const tab = sdk.encodeBase58(crypto.randomBytes(32));
fs.mkdirSync(`${run}/data`, { recursive: true });
fs.writeFileSync(`${run}/tabs.json`, JSON.stringify({ [tab]: { session_key_hash: await sdk.sessionKeyHash(new Uint8Array(pubOf(sk))), deposit: '1000000000', settled: '0', daily_cap: '500000000', exempt_until_slot: '0' } }));
const token = await sdk.makeTabToken({ programId, tab, expiresSlot: 10_000_000, sessionSecretKey: new Uint8Array(seedOf(sk)) });
fs.writeFileSync(`${run}/tab.token`, token, { mode: 0o600 });
console.log(`lab notary ${sdk.encodeBase58(new Uint8Array(pubOf(nk)))}, lab tab ${tab}`);
EOF

APOSTILLE_LAB=1 APOSTILLE_GRADE=B APOSTILLE_PORT=$port APOSTILLE_PROGRAM_ID=$program APOSTILLE_NOTARY_KEY=$run/notary.json \
APOSTILLE_DATA=$run/data APOSTILLE_RPCS=http://127.0.0.1:42899 APOSTILLE_MIN_RPCS=1 APOSTILLE_BATCH_SLOTS=${IA_APOSTILLE_BATCH_SLOTS:-25} \
APOSTILLE_TABS_FILE=$run/tabs.json APOSTILLE_BUDGET_USD=${IA_APOSTILLE_BUDGET_USD:-0.5} APOSTILLE_BUDGET_AGENT=ia-dogfood \
APOSTILLE_BUDGET_PURPOSE="ia runner e2e sealed" \
  nohup node $ap/gateway/bin/gateway.mjs > $run/gateway.out 2>&1 &
gwpid=$!
for i in {1..100}; do
  curl -sf http://127.0.0.1:$port/healthz 2>/dev/null | grep -q '"slot":[1-9]' && break
  kill -0 $gwpid 2>/dev/null || { echo "gateway exited"; tail -20 $run/gateway.out; exit 1; }
  sleep 0.3
done
echo "gateway up on 127.0.0.1:$port (pid $gwpid), data $run/data"

export ANTHROPIC_API_KEY="$(<$HOME/.config/anthropic/api_key)"
export IA_APOSTILLE_BASE=http://127.0.0.1:$port IA_APOSTILLE_TAB="$(<$run/tab.token)" IA_APOSTILLE_DATA=$run/data IA_APOSTILLE_PROGRAM=$program
export IA_E2E_MODELS=${IA_E2E_MODELS:-anthropic/claude-haiku-5-5,enrol/scripted-careful-1}
export IA_BUDGET_AGENT=${IA_BUDGET_AGENT:-ia-dogfood} IA_BUDGET_USD=${IA_BUDGET_USD:-0.5}
set +e
zsh $here/e2e.sh
code=$?
set -e
cp $here/.run/e2e-summary.json $run/ 2>/dev/null || true
echo "$(date '+%Y-%m-%d %H:%M:%S') sealed e2e=$(cat $here/.run/result-e2e.txt 2>/dev/null) run=$run" >> $here/.run/runs.txt
exit $code
