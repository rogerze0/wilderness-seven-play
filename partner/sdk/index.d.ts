import type { DuplexVoice, VoiceOptions } from './voice.js';
export type { DuplexVoice, VoiceEvent, VoiceOptions, VoiceProvider, GameSceneEvent, VoiceState } from './voice.js';
export type JsonObject = Record<string, unknown>;
export interface Profile {
    companionName: string;
    userNickname: string;
    preferences: Record<string, string>;
}
export interface Goal {
    type: string;
    description: string;
    parameters: JsonObject;
}
export interface GoalView {
    version: number;
    goal: Goal;
}
export interface Candidate {
    id: string;
    type: string;
    description: string;
    parameters: JsonObject;
}
export interface StateUpdate {
    version: number;
    roundId: string;
    world: JsonObject;
    candidates: Candidate[];
}
export interface Decision {
    requestId: string;
    actionId: string;
    stateVersion: number;
    goalVersion: number;
    roundId: string;
    candidate: Candidate;
    expiresAt: number;
    modelMode: "mock" | "live";
}
export interface MessageReply {
    requestId: string;
    reply: string;
    goal: GoalView;
    modelMode: "mock" | "live";
}
export interface SessionView {
    sessionId: string;
    gameId: string;
    gameVersion: string;
    companionId: string;
    expiresAt: number;
    usedCalls: number;
    maxCalls: number;
    stateVersion: number;
    goal: GoalView;
    profile: Profile;
    avatar: JsonObject;
    modelMode: "mock" | "live";
}
export interface Bootstrap {
    baseUrl: string;
    sessionId: string;
    sessionToken: string;
    avatar?: JsonObject;
}
export interface ClientOptions extends Bootstrap {
    timeoutMs?: number;
    fetch?: typeof globalThis.fetch;
}
export interface GameDefinition {
    name: string;
    version: string;
    instructions: string;
    actionTypes: string[];
    goalTypes: string[];
}
export interface PlayRuntime {
    modelMode: "mock" | "live";
    chatModel: string;
    decisionModel: string;
    requestTimeoutMs: number;
    stateTtlMs: number;
    actionTtlMs: number;
    minCallIntervalMs: number;
    maxSessionCalls: number;
    maxSharedDailyCalls: number;
    maxSessionsPerDay: number;
}
export interface PlayOptions {
    baseUrl: string;
    game: GameDefinition;
    profile?: Profile;
    avatar?: JsonObject;
    timeoutMs?: number;
    fetch?: typeof globalThis.fetch;
    signal?: AbortSignal;
}
export type ActionStatus = "STARTED" | "COMPLETED" | "FAILED" | "CANCELLED";
export interface RequestOptions {
    signal?: AbortSignal;
}
export declare class PartnerError extends Error {
    code: string;
    status: number;
    retryable: boolean;
    traceId?: string | undefined;
    requestId?: string | undefined;
    constructor(code: string, message: string, status?: number, retryable?: boolean, traceId?: string | undefined, requestId?: string | undefined);
}
/** No login or service key: create an isolated play session and keep its token inside the client. */
export declare function connectPlay(options: PlayOptions): Promise<{
    client: PartnerClient;
    runtime: PlayRuntime;
}>;
/** Keep this object in memory. It never persists the session token or exposes platform/provider credentials. */
export declare class PartnerClient {
    #private;
    readonly sessionId: string;
    readonly avatar: JsonObject;
    constructor(options: ClientOptions);
    get stateVersion(): number;
    get goalVersion(): number;
    static requestId(): string;
    getSession(options?: RequestOptions): Promise<SessionView>;
    uploadState(state: StateUpdate, options?: RequestOptions): Promise<{
        version: number;
        receivedAt: number;
    }>;
    setGoal(goal: Goal, expectedVersion?: number, options?: RequestOptions): Promise<GoalView>;
    decide(options?: RequestOptions & {
        requestId?: string;
        stateVersion?: number;
        goalVersion?: number;
    }): Promise<Decision>;
    chat(text: string, options?: RequestOptions & {
        requestId?: string;
    }): Promise<MessageReply>;
    /** Also check roundId, live collisions/reachability and your game's own action-id ledger before execution. */
    canExecute(decision: Decision, now?: number): boolean;
    reportAction(actionId: string, status: ActionStatus, detail?: string, options?: RequestOptions): Promise<{
        actionId: string;
        status: ActionStatus;
        detail: string;
    }>;
    startVoice(options?: VoiceOptions): Promise<DuplexVoice>;
    close(options?: RequestOptions): Promise<void>;
}
export interface UnityInstance {
    SendMessage(object: string, method: string, value: string): void;
}
/** App supplies bootstrap to this trusted H5 function; do not accept arbitrary cross-origin window messages. */
export declare function installUnityBridge(unity: UnityInstance, bootstrap: ClientOptions): {
    client: PartnerClient;
    dispatch(json: string, receiver: string): Promise<void>;
};
