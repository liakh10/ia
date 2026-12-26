#!/bin/zsh
# The runner's end to end with every model call sealed by a local Apostille gateway (flagship3 SPEC §13 rollout track 1, "dogfood").
# Local only, ONE validator: the runner's own (e2e.sh: its lock, its ports, max 3 validators on the machine) with a snapshot of the
# Apostille program's quick build loaded next to ia. Once the chain is up, sealed-gateway.sh (sourced by e2e.sh) makes the Apostille
# side real: config with the chain's genesis hash as the cluster domain, a throwaway Grade B lab notary (proposed, activated), a tab
# opened on chain with a session-key token (TAB-2), the gateway reading tabs from the chain with the lab budget guard (Haiku 5.5 only),
# and the first reservation (402 tab_reserve, then GET /reserve + reserve through @apostille/sdk). e2e.mjs then runs with
# IA_APOSTILLE_BASE / IA_APOSTILLE_TAB, and its apostille check verifies every receipt with the SDK, program id and domain pinned.
# Everything started here is stopped by e2e.sh's EXIT trap (gateway first, then the validator; the lock is released).
#   zsh runner/test/sealed.sh --paid (IA_E2E_MODELS default: anthropic/claude-haiku-5-5,enrol/scripted-careful-1)
# Only real model calls can be sealed, so without --paid there is nothing to run: it says so, opens no key and starts nothing.
set -e
if [[ " $* " != *" --paid "* ]]; then echo "SKIPPED: sealing the runner's model calls needs real calls. With them: zsh runner/test/sealed.sh --paid, at most \$0.30 a day. No key was opened, nothing was started"; exit 0; fi
export IA_BUDGET_USD=0.3 IA_APOSTILLE_BUDGET_USD=0.3
echo "PAID RUN: Claude Haiku, at most \$0.30 a day (the adapters' budget guard and the gateway's own refuse a call that could pass it)"
here=${0:A:h}
sol=${here:h:h:h}
ap=$sol/apostille
[[ -f $sol/_x/ia/STOP ]] && { echo "STOP file present: not running"; exit 1; }
[[ -f $ap/sdk/dist/index.js ]] || { echo "no $ap/sdk/dist: build the SDK first"; exit 1; }
[[ -f $ap/program/target/quick/apostille.so ]] || { echo "no Apostille quick build ($ap/program/target/quick/apostille.so)"; exit 1; }
port=${IA_APOSTILLE_PORT:-5897}
if lsof -nP -iTCP:$port -sTCP:LISTEN >/dev/null 2>&1; then echo "port $port in use: set IA_APOSTILLE_PORT"; exit 1; fi
run=$sol/scratchpad/ia-apostille/$(date +%Y%m%d-%H%M%S)
mkdir -p $run $here/.run
cp $ap/program/target/quick/apostille.so $here/.run/apostille.so
id=$(solana-keygen pubkey $ap/program/target/deploy/apostille-keypair.json)
idl=$(node -e "console.log(JSON.parse(require('fs').readFileSync('$ap/program/idl/apostille.json','utf8')).address)")
[[ $id == $idl ]] || { echo "the Apostille program keypair ($id) is not the IDL's address ($idl)"; exit 1; }

export IA_SEALED_RUN=$run IA_SEALED_AP=$ap IA_APOSTILLE_PORT=$port
export IA_CHAIN_EXTRA_PROGRAM="$id $here/.run/apostille.so" IA_E2E_AFTER_CHAIN=$here/sealed-gateway.sh
export ANTHROPIC_API_KEY="$(<$HOME/.config/anthropic/api_key)"
export IA_E2E_MODELS=${IA_E2E_MODELS:-anthropic/claude-haiku-5-5,enrol/scripted-careful-1}
export IA_BUDGET_AGENT=${IA_BUDGET_AGENT:-ia-dogfood}
set +e
zsh $here/e2e.sh --paid
code=$?
set -e
cp $here/.run/e2e-summary.json $run/ 2>/dev/null || true
echo "$(date '+%Y-%m-%d %H:%M:%S') sealed e2e=$(cat $here/.run/result-e2e.txt 2>/dev/null) run=$run" >> $here/.run/runs.txt
exit $code
