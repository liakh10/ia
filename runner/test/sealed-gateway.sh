# Sourced by e2e.sh (IA_E2E_AFTER_CHAIN) once the runner's validator is up with the Apostille program loaded (sealed.sh sets that up):
# Apostille config + an active Grade B lab notary + a tab on this chain, the gateway reading tabs from the chain, the first reservation,
# then the IA_APOSTILLE_* settings for e2e.mjs. The gateway is stopped by the EXIT trap, before the chain.
sealed_rpc=http://127.0.0.1:54899
sealed_port=${IA_APOSTILLE_PORT:-5897}
node $here/sealed-setup.mjs chain $IA_SEALED_RUN $IA_SEALED_AP $sealed_rpc $here/.run/authority.json
source $IA_SEALED_RUN/env.sh
APOSTILLE_LAB=1 APOSTILLE_GRADE=B APOSTILLE_PORT=$sealed_port APOSTILLE_PROGRAM_ID=$ap_program APOSTILLE_NOTARY_KEY=$IA_SEALED_RUN/notary.json \
APOSTILLE_DATA=$IA_SEALED_RUN/data APOSTILLE_RPCS=$sealed_rpc APOSTILLE_MIN_RPCS=1 APOSTILLE_BATCH_SLOTS=${IA_APOSTILLE_BATCH_SLOTS:-25} \
APOSTILLE_TABS=chain APOSTILLE_BUDGET_USD=${IA_APOSTILLE_BUDGET_USD:-0.3} APOSTILLE_BUDGET_AGENT=ia-dogfood \
APOSTILLE_BUDGET_PURPOSE="ia runner e2e sealed" \
  nohup node $IA_SEALED_AP/gateway/bin/gateway.mjs > $IA_SEALED_RUN/gateway.out 2>&1 &
sealed_gw=$!
stopgw() { kill $sealed_gw 2>/dev/null || true; for i in {1..20}; do kill -0 $sealed_gw 2>/dev/null || break; sleep 0.5; done; }
trap 'stopgw; stopchain' EXIT
for i in {1..100}; do
  curl -sf http://127.0.0.1:$sealed_port/healthz 2>/dev/null | grep -q '"slot":[1-9]' && break
  kill -0 $sealed_gw 2>/dev/null || { echo "gateway exited"; tail -20 $IA_SEALED_RUN/gateway.out; exit 1; }
  sleep 0.3
done
echo "gateway up on 127.0.0.1:$sealed_port (pid $sealed_gw), tabs from the chain, data $IA_SEALED_RUN/data"
node $here/sealed-setup.mjs reserve $IA_SEALED_RUN $IA_SEALED_AP $sealed_rpc http://127.0.0.1:$sealed_port
export IA_APOSTILLE_BASE=http://127.0.0.1:$sealed_port IA_APOSTILLE_TAB="$(<$IA_SEALED_RUN/tab.token)" IA_APOSTILLE_DATA=$IA_SEALED_RUN/data
export IA_APOSTILLE_PROGRAM=$ap_program IA_APOSTILLE_DOMAIN=$ap_domain
