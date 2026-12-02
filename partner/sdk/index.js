var __classPrivateFieldSet = (this && this.__classPrivateFieldSet) || function (receiver, state, value, kind, f) {
    if (kind === "m") throw new TypeError("Private method is not writable");
    if (kind === "a" && !f) throw new TypeError("Private accessor was defined without a setter");
    if (typeof state === "function" ? receiver !== state || !f : !state.has(receiver)) throw new TypeError("Cannot write private member to an object whose class did not declare it");
    return (kind === "a" ? f.call(receiver, value) : f ? f.value = value : state.set(receiver, value)), value;
};
var __classPrivateFieldGet = (this && this.__classPrivateFieldGet) || function (receiver, state, kind, f) {
    if (kind === "a" && !f) throw new TypeError("Private accessor was defined without a getter");
    if (typeof state === "function" ? receiver !== state || !f : !state.has(receiver)) throw new TypeError("Cannot read private member from an object whose class did not declare it");
    return kind === "m" ? f : kind === "a" ? f.call(receiver) : f ? f.value : state.get(receiver);
};
var _PartnerClient_instances, _PartnerClient_base, _PartnerClient_token, _PartnerClient_fetch, _PartnerClient_timeout, _PartnerClient_stateVersion, _PartnerClient_goalVersion, _PartnerClient_closed, _PartnerClient_started, _PartnerClient_voice, _PartnerClient_voiceStarting, _PartnerClient_closing, _PartnerClient_request;
export class PartnerError extends Error {
    constructor(code, message, status = 0, retryable = false, traceId, requestId) {
        super(message);
        this.code = code;
        this.status = status;
        this.retryable = retryable;
        this.traceId = traceId;
        this.requestId = requestId;
        this.name = "PartnerError";
    }
}
function normalizeBaseUrl(baseUrl) {
    const url = new URL(baseUrl);
    if (url.username || url.password || url.search || url.hash ||
        (url.protocol !== "https:" && !(url.protocol === "http:" && ["localhost", "127.0.0.1", "[::1]"].includes(url.hostname))))
        throw new Error("baseUrl must use HTTPS (HTTP is allowed only on loopback)");
    return url.href.replace(/\/$/, "");
}
/** No login or service key: create an isolated play session and keep its token inside the client. */
export async function connectPlay(options) {
    const base = normalizeBaseUrl(options.baseUrl);
    const timeout = options.timeoutMs ?? 10000;
    if (timeout <= 0 || !Number.isFinite(timeout))
        throw new Error("timeoutMs must be positive");
    const controller = new AbortController();
    const abort = () => controller.abort();
    options.signal?.addEventListener("abort", abort, { once: true });
    if (options.signal?.aborted)
        controller.abort();
    const timer = setTimeout(abort, timeout);
    const fetcher = options.fetch ?? globalThis.fetch.bind(globalThis);
    try {
        const response = await fetcher(`${base}/v1/play/sessions`, {
            method: "POST", headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ game: options.game, profile: options.profile, avatar: options.avatar ?? {} }),
            signal: controller.signal, credentials: "omit", cache: "no-store", redirect: "error"
        });
        let body;
        try {
            body = await response.json();
        }
        catch {
            throw new PartnerError("INVALID_RESPONSE", "试玩入口返回了无效响应", response.status);
        }
        if (!response.ok)
            throw new PartnerError(body.code ?? "HTTP_ERROR", body.message ?? "创建试玩会话失败", response.status, body.retryable === true, body.traceId);
        const runtime = body.runtime;
        if (!runtime || !Number.isFinite(runtime.requestTimeoutMs) || runtime.requestTimeoutMs <= 0)
            throw new PartnerError("INVALID_RESPONSE", "试玩入口缺少有效运行配置", response.status);
        const client = new PartnerClient({ ...body.session, baseUrl: base, fetch: fetcher, timeoutMs: runtime.requestTimeoutMs });
        return { client, runtime };
    }
    catch (error) {
        if (error instanceof PartnerError)
            throw error;
        if (controller.signal.aborted)
            throw new PartnerError("REQUEST_ABORTED", "创建试玩会话已中断", 0, true);
        throw new PartnerError("NETWORK_ERROR", "无法创建试玩会话，请检查服务地址和网络", 0, true);
    }
    finally {
        clearTimeout(timer);
        options.signal?.removeEventListener("abort", abort);
    }
}
/** Keep this object in memory. It never persists the session token or exposes platform/provider credentials. */
export class PartnerClient {
    constructor(options) {
        _PartnerClient_instances.add(this);
        _PartnerClient_base.set(this, void 0);
        _PartnerClient_token.set(this, void 0);
        _PartnerClient_fetch.set(this, void 0);
        _PartnerClient_timeout.set(this, void 0);
        _PartnerClient_stateVersion.set(this, 0);
        _PartnerClient_goalVersion.set(this, 0);
        _PartnerClient_closed.set(this, false);
        _PartnerClient_started.set(this, new Set());
        _PartnerClient_voice.set(this, void 0);
        _PartnerClient_voiceStarting.set(this, false);
        _PartnerClient_closing.set(this, false);
        const base = normalizeBaseUrl(options.baseUrl);
        if (!/^[a-zA-Z0-9-]{36}$/.test(options.sessionId) || !/^[A-Za-z0-9_-]{32,128}$/.test(options.sessionToken))
            throw new Error("Invalid game session bootstrap");
        __classPrivateFieldSet(this, _PartnerClient_base, base, "f");
        __classPrivateFieldSet(this, _PartnerClient_token, options.sessionToken, "f");
        this.sessionId = options.sessionId;
        this.avatar = options.avatar ?? {};
        __classPrivateFieldSet(this, _PartnerClient_fetch, options.fetch ?? globalThis.fetch.bind(globalThis), "f");
        __classPrivateFieldSet(this, _PartnerClient_timeout, options.timeoutMs ?? 10000, "f");
        if (__classPrivateFieldGet(this, _PartnerClient_timeout, "f") <= 0 || !Number.isFinite(__classPrivateFieldGet(this, _PartnerClient_timeout, "f")))
            throw new Error("timeoutMs must be positive");
    }
    get stateVersion() { return __classPrivateFieldGet(this, _PartnerClient_stateVersion, "f"); }
    get goalVersion() { return __classPrivateFieldGet(this, _PartnerClient_goalVersion, "f"); }
    static requestId() {
        const bytes = new Uint8Array(16);
        globalThis.crypto.getRandomValues(bytes);
        return Array.from(bytes, b => b.toString(16).padStart(2, "0")).join("");
    }
    async getSession(options = {}) {
        const result = await __classPrivateFieldGet(this, _PartnerClient_instances, "m", _PartnerClient_request).call(this, "GET", "", undefined, options);
        __classPrivateFieldSet(this, _PartnerClient_stateVersion, Math.max(__classPrivateFieldGet(this, _PartnerClient_stateVersion, "f"), result.stateVersion), "f");
        __classPrivateFieldSet(this, _PartnerClient_goalVersion, Math.max(__classPrivateFieldGet(this, _PartnerClient_goalVersion, "f"), result.goal.version), "f");
        return result;
    }
    async uploadState(state, options = {}) {
        const result = await __classPrivateFieldGet(this, _PartnerClient_instances, "m", _PartnerClient_request).call(this, "PUT", "/state", state, options);
        __classPrivateFieldSet(this, _PartnerClient_stateVersion, Math.max(__classPrivateFieldGet(this, _PartnerClient_stateVersion, "f"), result.version), "f");
        return result;
    }
    async setGoal(goal, expectedVersion = __classPrivateFieldGet(this, _PartnerClient_goalVersion, "f"), options = {}) {
        const result = await __classPrivateFieldGet(this, _PartnerClient_instances, "m", _PartnerClient_request).call(this, "PUT", "/goal", { expectedVersion, goal }, options);
        __classPrivateFieldSet(this, _PartnerClient_goalVersion, Math.max(__classPrivateFieldGet(this, _PartnerClient_goalVersion, "f"), result.version), "f");
        return result;
    }
    decide(options = {}) {
        const requestId = options.requestId ?? PartnerClient.requestId();
        return __classPrivateFieldGet(this, _PartnerClient_instances, "m", _PartnerClient_request).call(this, "POST", "/decisions", { requestId,
            stateVersion: options.stateVersion ?? __classPrivateFieldGet(this, _PartnerClient_stateVersion, "f"), goalVersion: options.goalVersion ?? __classPrivateFieldGet(this, _PartnerClient_goalVersion, "f") }, options, requestId);
    }
    async chat(text, options = {}) {
        const requestId = options.requestId ?? PartnerClient.requestId();
        const result = await __classPrivateFieldGet(this, _PartnerClient_instances, "m", _PartnerClient_request).call(this, "POST", "/messages", { requestId, text }, options, requestId);
        __classPrivateFieldSet(this, _PartnerClient_goalVersion, Math.max(__classPrivateFieldGet(this, _PartnerClient_goalVersion, "f"), result.goal.version), "f");
        return result;
    }
    /** Also check roundId, live collisions/reachability and your game's own action-id ledger before execution. */
    canExecute(decision, now = Date.now()) {
        return !__classPrivateFieldGet(this, _PartnerClient_closed, "f") && !__classPrivateFieldGet(this, _PartnerClient_started, "f").has(decision.actionId) && decision.expiresAt > now &&
            decision.stateVersion === __classPrivateFieldGet(this, _PartnerClient_stateVersion, "f") && decision.goalVersion === __classPrivateFieldGet(this, _PartnerClient_goalVersion, "f");
    }
    async reportAction(actionId, status, detail = "", options = {}) {
        const result = await __classPrivateFieldGet(this, _PartnerClient_instances, "m", _PartnerClient_request).call(this, "POST", `/actions/${encodeURIComponent(actionId)}/events`, { status, detail }, options);
        if (status === "STARTED" || status === "CANCELLED")
            __classPrivateFieldGet(this, _PartnerClient_started, "f").add(actionId);
        return result;
    }
    async startVoice(options = {}) {
        if (__classPrivateFieldGet(this, _PartnerClient_closed, "f") || __classPrivateFieldGet(this, _PartnerClient_closing, "f"))
            throw new Error('SESSION_CLOSED');
        if (__classPrivateFieldGet(this, _PartnerClient_voiceStarting, "f") || __classPrivateFieldGet(this, _PartnerClient_voice, "f"))
            throw new Error('VOICE_ALREADY_OPEN');
        __classPrivateFieldSet(this, _PartnerClient_voiceStarting, true, "f");
        const { DuplexVoice } = await import('./voice.js').finally(() => { __classPrivateFieldSet(this, _PartnerClient_voiceStarting, false, "f"); });
        if (__classPrivateFieldGet(this, _PartnerClient_closed, "f") || __classPrivateFieldGet(this, _PartnerClient_closing, "f"))
            throw new Error('SESSION_CLOSED');
        const voice = new DuplexVoice(options, event => {
            if (event.type === 'closed' && __classPrivateFieldGet(this, _PartnerClient_voice, "f") === voice)
                __classPrivateFieldSet(this, _PartnerClient_voice, undefined, "f");
            if (event.type === 'goal')
                __classPrivateFieldSet(this, _PartnerClient_goalVersion, Math.max(__classPrivateFieldGet(this, _PartnerClient_goalVersion, "f"), event.goal.version), "f");
            options.onEvent?.(event);
        });
        __classPrivateFieldSet(this, _PartnerClient_voice, voice, "f");
        const url = new URL(__classPrivateFieldGet(this, _PartnerClient_base, "f") + '/v1/sessions/' + this.sessionId + '/voice');
        url.protocol = url.protocol === 'https:' ? 'wss:' : 'ws:';
        return voice.open(url.href, __classPrivateFieldGet(this, _PartnerClient_token, "f"));
    }
    async close(options = {}) {
        __classPrivateFieldSet(this, _PartnerClient_closing, true, "f");
        __classPrivateFieldGet(this, _PartnerClient_voice, "f")?.close();
        if (__classPrivateFieldGet(this, _PartnerClient_closed, "f"))
            return;
        try {
            await __classPrivateFieldGet(this, _PartnerClient_instances, "m", _PartnerClient_request).call(this, "DELETE", "", undefined, options);
        }
        finally {
            __classPrivateFieldSet(this, _PartnerClient_closed, true, "f");
            __classPrivateFieldSet(this, _PartnerClient_token, "", "f");
        }
    }
}
_PartnerClient_base = new WeakMap(), _PartnerClient_token = new WeakMap(), _PartnerClient_fetch = new WeakMap(), _PartnerClient_timeout = new WeakMap(), _PartnerClient_stateVersion = new WeakMap(), _PartnerClient_goalVersion = new WeakMap(), _PartnerClient_closed = new WeakMap(), _PartnerClient_started = new WeakMap(), _PartnerClient_voice = new WeakMap(), _PartnerClient_voiceStarting = new WeakMap(), _PartnerClient_closing = new WeakMap(), _PartnerClient_instances = new WeakSet(), _PartnerClient_request = async function _PartnerClient_request(method, suffix, body, options, requestId) {
    if (__classPrivateFieldGet(this, _PartnerClient_closed, "f"))
        throw new PartnerError("SESSION_CLOSED", "游戏会话已关闭", 401, false, undefined, requestId);
    const controller = new AbortController();
    const abort = () => controller.abort();
    options.signal?.addEventListener("abort", abort, { once: true });
    if (options.signal?.aborted)
        controller.abort();
    const timer = setTimeout(abort, __classPrivateFieldGet(this, _PartnerClient_timeout, "f"));
    try {
        const response = await __classPrivateFieldGet(this, _PartnerClient_fetch, "f").call(this, `${__classPrivateFieldGet(this, _PartnerClient_base, "f")}/v1/sessions/${this.sessionId}${suffix}`, {
            method, headers: { "Authorization": `Bearer ${__classPrivateFieldGet(this, _PartnerClient_token, "f")}`, ...(body === undefined ? {} : { "Content-Type": "application/json" }) },
            body: body === undefined ? undefined : JSON.stringify(body), signal: controller.signal,
            credentials: "omit", cache: "no-store", redirect: "error"
        });
        if (response.status === 204)
            return undefined;
        let data;
        try {
            data = await response.json();
        }
        catch {
            throw new PartnerError("INVALID_RESPONSE", "服务返回了无效响应", response.status, false, undefined, requestId);
        }
        if (!response.ok)
            throw new PartnerError(String(data.code ?? "HTTP_ERROR"), String(data.message ?? "请求失败"), response.status, data.retryable === true, String(data.traceId ?? ""), requestId);
        return data;
    }
    catch (error) {
        if (error instanceof PartnerError)
            throw error;
        const code = controller.signal.aborted ? "REQUEST_ABORTED" : "NETWORK_ERROR";
        throw new PartnerError(code, "请求中断或网络不可用；重试时沿用 requestId", 0, true, undefined, requestId);
    }
    finally {
        clearTimeout(timer);
        options.signal?.removeEventListener("abort", abort);
    }
};
/** App supplies bootstrap to this trusted H5 function; do not accept arbitrary cross-origin window messages. */
export function installUnityBridge(unity, bootstrap) {
    const client = new PartnerClient(bootstrap);
    return {
        client,
        async dispatch(json, receiver) {
            let id = "";
            try {
                const request = JSON.parse(json);
                id = String(request.id ?? "");
                const payload = JSON.parse(request.payloadJson || "{}");
                let result;
                switch (request.operation) {
                    case "getSession":
                        result = await client.getSession();
                        break;
                    case "uploadState":
                        result = await client.uploadState(payload);
                        break;
                    case "setGoal":
                        result = await client.setGoal(payload.goal, payload.expectedVersion);
                        break;
                    case "decide":
                        result = await client.decide(payload);
                        break;
                    case "chat":
                        result = await client.chat(payload.text, payload);
                        break;
                    case "reportAction":
                        result = await client.reportAction(payload.actionId, payload.status, payload.detail);
                        break;
                    case "close":
                        result = await client.close();
                        break;
                    default: throw new PartnerError("UNKNOWN_OPERATION", "不支持的 SDK 操作");
                }
                unity.SendMessage(receiver, "OnPartnerReply", JSON.stringify({ id, ok: true, payloadJson: JSON.stringify(result ?? null) }));
            }
            catch (error) {
                const e = error instanceof PartnerError ? error : new PartnerError("BRIDGE_ERROR", "桥接请求格式错误");
                unity.SendMessage(receiver, "OnPartnerReply", JSON.stringify({ id, ok: false,
                    payloadJson: JSON.stringify({ code: e.code, message: e.message, status: e.status, requestId: e.requestId }) }));
            }
        }
    };
}
