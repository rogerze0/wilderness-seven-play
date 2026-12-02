import type { GoalView } from './index.js';
export interface GameSceneEvent {
    eventId: string;
    kind: string;
    roundId: string;
    stateVersion: number;
    fact: string;
}
/** Read-only voice context. Its version is independent of the action snapshot version. */
export interface VoiceState {
    version: number;
    roundId: string;
    world: Record<string, unknown>;
}
export type VoiceProvider = 'seeduplex' | 'moss-live';
export type VoiceEvent = {
    type: 'ready';
    gameEvents: boolean;
    provider: VoiceProvider;
    sceneProvider: VoiceProvider | null;
    liveContext: boolean;
} | {
    type: 'closed';
} | {
    type: 'transcript' | 'reply';
    text: string;
    source?: 'game_event';
    eventId?: string;
    roundId?: string;
} | {
    type: 'interrupted';
    responseId: string;
} | {
    type: 'audio';
    responseId: string;
    samples: number;
    source?: 'game_event';
    eventId?: string;
    roundId?: string;
} | {
    type: 'game-event-result';
    eventId: string;
    accepted: boolean;
    reason: string;
    terminal?: boolean;
} | {
    type: 'goal';
    goal: GoalView;
    commandId?: string;
    previousGoal?: GoalView;
    roundId?: string;
} | {
    type: 'error';
    code: string;
    fatal?: boolean;
    message?: string;
    providerCode?: string;
};
export interface VoiceOptions {
    /** Realtime conversation provider. Omit to use Seeduplex. Credentials stay on the server. */
    provider?: VoiceProvider;
    /** Verbatim persona for this connection, up to 4000 UTF-16 units. */
    persona?: string;
    /** Optional Seeduplex greeting, up to 100 UTF-16 units. Omit on reconnect. */
    greeting?: string;
    /** Optional host-provided input. The caller owns and stops its tracks. */
    input?: MediaStream;
    onEvent?: (event: VoiceEvent) => void;
    workletUrl?: string | URL;
}
export declare class DuplexVoice {
    private options;
    private notify;
    private socket?;
    private audio?;
    private microphone?;
    private node?;
    private playing;
    private playbacks;
    private retired;
    private playAt;
    private lastResponseId;
    private ended;
    private listening;
    private sceneSupport;
    get supportsGameEvents(): boolean;
    private liveSupport;
    get supportsLiveContext(): boolean;
    private stateTimer?;
    private pendingState?;
    private lastStateSentAt;
    private stateVersion;
    private sentState?;
    private pendingScenes;
    private muted;
    private rejectStart?;
    private startupTimer?;
    constructor(options: VoiceOptions, notify: (event: VoiceEvent) => void);
    /** Called by PartnerClient from an explicit user gesture. */
    open(url: string, token: string): Promise<this>;
    reportGameEvent(event: GameSceneEvent): void;
    /** Coalesces rapid updates to the newest snapshot; sends at most once per second. */
    reportVoiceState(state: VoiceState): void;
    private sendVoiceState;
    private play;
    private receipt;
    private completePlayback;
    private remember;
    private silence;
    interrupt(): void;
    setMuted(muted: boolean): void;
    private fail;
    close(): void;
}
