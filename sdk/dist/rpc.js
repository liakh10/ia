/** A minimal Solana JSON-RPC reader (fetch only; from @pof/sdk). Pass your own RPC URL; no API of ours is involved. */
import { encodeBase58 } from "./base58.js";
import { fromBase64 as b64 } from "./bytes.js";
export class RpcError extends Error {
    code;
    constructor(message, code) {
        super(message);
        this.code = code;
    }
}
export class Rpc {
    url;
    opts;
    id = 0;
    constructor(url, opts = {}) {
        this.url = url;
        this.opts = opts;
    }
    get commitment() {
        return this.opts.commitment ?? "confirmed";
    }
    async call(method, params) {
        const f = this.opts.fetch ?? fetch;
        const ctl = typeof AbortController !== "undefined" ? new AbortController() : undefined;
        const t = ctl ? setTimeout(() => ctl.abort(), this.opts.timeoutMs ?? 20_000) : undefined;
        try {
            const res = await f(this.url, {
                method: "POST",
                headers: { "content-type": "application/json", ...this.opts.headers },
                body: JSON.stringify({ jsonrpc: "2.0", id: ++this.id, method, params }),
                signal: ctl?.signal,
            });
            if (!res.ok)
                throw new RpcError(`RPC ${method} HTTP ${res.status}`, res.status);
            const j = await res.json();
            if (j.error)
                throw new RpcError(`RPC ${method}: ${j.error.message}`, j.error.code);
            return j.result;
        }
        finally {
            if (t)
                clearTimeout(t);
        }
    }
    async getSlot(commitment) {
        return this.call("getSlot", [{ commitment: commitment ?? this.commitment }]);
    }
    toAccount(address, v) {
        if (!v)
            return null;
        return { address, owner: v.owner, lamports: v.lamports, data: b64(v.data[0]) };
    }
    async getAccount(address) {
        const r = await this.call("getAccountInfo", [address, { encoding: "base64", commitment: this.commitment }]);
        return this.toAccount(address, r?.value);
    }
    async getAccounts(addresses) {
        const out = [];
        for (let i = 0; i < addresses.length; i += 100) {
            const chunk = addresses.slice(i, i + 100);
            const r = await this.call("getMultipleAccounts", [chunk, { encoding: "base64", commitment: this.commitment }]);
            r.value.forEach((v, j) => out.push(this.toAccount(chunk[j], v)));
        }
        return out;
    }
    async getSignaturesForAddress(address, opts = {}) {
        return this.call("getSignaturesForAddress", [
            address, { limit: opts.limit ?? 1000, before: opts.before, commitment: this.commitment === "processed" ? "confirmed" : this.commitment },
        ]);
    }
    async getTransactionLogs(signature) {
        const r = await this.call("getTransaction", [signature, { encoding: "json", maxSupportedTransactionVersion: 1, commitment: this.commitment === "processed" ? "confirmed" : this.commitment }]);
        return r?.meta?.logMessages ?? null;
    }
    async getTransaction(signature) {
        const r = await this.call("getTransaction", [signature, { encoding: "json", maxSupportedTransactionVersion: 1, commitment: this.commitment === "processed" ? "confirmed" : this.commitment }]);
        if (!r)
            return null;
        return { signature, slot: r.slot, blockTime: r.blockTime ?? null, err: r.meta?.err ?? null, logs: r.meta?.logMessages ?? [] };
    }
    async getLatestBlockhash() {
        const r = await this.call("getLatestBlockhash", [{ commitment: this.commitment }]);
        return r.value;
    }
    async getAccountsWithSlot(addresses) {
        const accounts = [];
        let slot = 0;
        if (!addresses.length)
            return { slot: await this.getSlot(), accounts };
        for (let i = 0; i < addresses.length; i += 100) {
            const chunk = addresses.slice(i, i + 100);
            const r = await this.call("getMultipleAccounts", [chunk, { encoding: "base64", commitment: this.commitment }]);
            slot = Math.max(slot, r.context?.slot ?? 0);
            r.value.forEach((v, j) => accounts.push(this.toAccount(chunk[j], v)));
        }
        return { slot: slot || (await this.getSlot()), accounts };
    }
    /** Every matching account: getProgramAccountsV2 page by page, the older method when a node has no pages. Never a partial list. */
    async scan(programId, filters) {
        const base = { encoding: "base64", commitment: this.commitment, filters };
        const seen = new Map();
        const add = (list) => list.forEach((x) => seen.set(x.pubkey, this.toAccount(x.pubkey, x.account)));
        let key = null;
        let slot = null;
        try {
            for (let n = 0; n < 1000; n++) {
                const r = await this.call("getProgramAccountsV2", [programId, { ...base, limit: 1000, ...(key ? { paginationKey: key } : {}) }]);
                const box = r?.value && !Array.isArray(r.value) ? r.value : r;
                const list = Array.isArray(r) ? r : box?.accounts ?? box?.value;
                if (!Array.isArray(list))
                    throw new RpcError("getProgramAccountsV2: unknown answer");
                add(list);
                const at = r?.context?.slot;
                if (typeof at === "number")
                    slot = slot === null ? at : Math.min(slot, at);
                const next = box?.paginationKey ?? r?.paginationKey ?? null;
                if (!next)
                    return { slot, accounts: [...seen.values()] };
                if (next === key)
                    throw new RpcError("getProgramAccountsV2: the same page twice");
                key = next;
            }
            throw new RpcError("getProgramAccountsV2: the list did not end");
        }
        catch (e) {
            if (key || !(e?.code === -32601 || e?.code === -32010 || e?.code === 403 || /not served|method not found|personal token/i.test(String(e?.message))))
                throw e;
        }
        const r = await this.call("getProgramAccounts", [programId, { ...base, withContext: true }]);
        add(Array.isArray(r) ? r : r.value);
        return { slot: Array.isArray(r) ? null : r.context?.slot ?? null, accounts: [...seen.values()] };
    }
    async getProgramAccountsWithSlot(programId, filters) {
        const before = await this.getSlot(); // never newer than the list
        const r = await this.scan(programId, filters);
        return { slot: r.slot ?? before, accounts: r.accounts };
    }
    async getProgramAccounts(programId, filters) {
        return (await this.scan(programId, filters)).accounts;
    }
}
export function memcmp(offset, bytes) {
    return { memcmp: { offset, bytes: encodeBase58(bytes) } };
}
