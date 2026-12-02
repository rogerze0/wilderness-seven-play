export class DuplexVoice {
    get supportsGameEvents() { return this.listening && this.sceneSupport; }
    get supportsLiveContext() { return this.listening && this.liveSupport; }
    constructor(options, notify) {
        this.options = options;
        this.notify = notify;
        this.playing = new Map();
        this.playbacks = new Map();
        this.retired = new Set();
        this.playAt = 0;
        this.lastResponseId = '';
        this.ended = false;
        this.listening = false;
        this.sceneSupport = false;
        this.liveSupport = false;
        this.lastStateSentAt = -Infinity;
        this.stateVersion = 0;
        this.pendingScenes = [];
        this.muted = false;
    }
    /** Called by PartnerClient from an explicit user gesture. */
    async open(url, token) {
        try {
            if (this.options.provider !== undefined && !['seeduplex', 'moss-live'].includes(this.options.provider))
                throw new Error('INVALID_VOICE_PROVIDER');
            if (this.options.persona !== undefined && (typeof this.options.persona !== 'string' || this.options.persona.length > 4000))
                throw new Error('INVALID_PERSONA');
            if (this.options.greeting !== undefined && (typeof this.options.greeting !== 'string' || this.options.greeting.length > 100))
                throw new Error('INVALID_GREETING');
            if (this.options.provider === 'moss-live' && this.options.greeting?.trim())
                throw new Error('VOICE_GREETING_UNAVAILABLE');
            this.audio = new AudioContext();
            await this.audio.resume();
            const stream = this.options.input ?? await navigator.mediaDevices.getUserMedia({
                audio: { channelCount: 1, echoCancellation: true, noiseSuppression: true }, video: false
            });
            if (!this.options.input)
                this.microphone = stream;
            if (this.ended) {
                this.microphone?.getTracks().forEach(track => track.stop());
                throw new Error('VOICE_CLOSED');
            }
            if (!stream.getAudioTracks().some(track => track.readyState === 'live'))
                throw new Error('VOICE_NO_INPUT');
            const context = this.audio;
            await context.audioWorklet.addModule(this.options.workletUrl ?? new URL('./voice-worklet.js', import.meta.url));
            if (this.ended)
                throw new Error('VOICE_CLOSED');
            this.node = new AudioWorkletNode(context, 'partner-duplex-capture', {
                channelCount: 1, channelCountMode: 'explicit', numberOfInputs: 1, numberOfOutputs: 1
            });
            context.createMediaStreamSource(stream).connect(this.node);
            const silence = context.createGain();
            silence.gain.value = 0;
            this.node.connect(silence).connect(context.destination);
            this.node.port.onmessage = ({ data }) => {
                if (this.listening && !this.muted && this.socket?.readyState === WebSocket.OPEN) {
                    if (this.socket.bufferedAmount > 32000) {
                        this.fail('VOICE_INPUT_BACKLOG');
                        return;
                    }
                    this.socket.send(data);
                }
            };
            await new Promise((resolve, reject) => {
                this.rejectStart = reject;
                const ws = this.socket = new WebSocket(url);
                this.startupTimer = setTimeout(() => this.fail('VOICE_HANDSHAKE_TIMEOUT'), 18000);
                ws.onopen = () => ws.send(JSON.stringify({ type: 'start', token, persona: this.options.persona,
                    provider: this.options.provider, greeting: this.options.greeting }));
                ws.onmessage = message => {
                    if (this.ended)
                        return;
                    try {
                        const e = JSON.parse(message.data);
                        if (e.type === 'ready') {
                            const requested = this.options.provider ?? 'seeduplex';
                            // Old servers did not echo the provider. Only the historical Seeduplex default is safe there.
                            const actual = e.provider ?? (requested === 'seeduplex' ? 'seeduplex' : undefined);
                            if (actual !== requested) {
                                this.fail('VOICE_PROVIDER_MISMATCH');
                                return;
                            }
                            const sceneProvider = e.sceneProvider === 'moss-live' || e.sceneProvider === 'seeduplex' ? e.sceneProvider : null;
                            clearTimeout(this.startupTimer);
                            this.rejectStart = undefined;
                            this.listening = true;
                            this.sceneSupport = e.gameEvents === true && (requested === 'moss-live' ? sceneProvider === 'moss-live' : sceneProvider === null || sceneProvider === 'seeduplex');
                            this.liveSupport = actual === 'seeduplex' && e.liveContext === true;
                            resolve();
                            this.notify({ type: 'ready', gameEvents: this.sceneSupport, provider: actual, sceneProvider, liveContext: this.liveSupport });
                        }
                        else if (e.type === 'audio') {
                            this.play(e.pcm, e.responseId, e.source === 'game_event' ? e.eventId : undefined, e.playback, e.roundId);
                        }
                        else if (e.type === 'audio_done') {
                            if (!this.retired.has(e.responseId)) {
                                const p = this.playbacks.get(e.responseId) ?? { turnId: e.turnId, done: false };
                                p.done = true;
                                this.playbacks.set(e.responseId, p);
                                this.completePlayback(e.responseId);
                            }
                        }
                        else if (e.type === 'interrupted') {
                            if (e.turnId && !this.playbacks.has(e.responseId))
                                this.playbacks.set(e.responseId, { turnId: e.turnId, done: false });
                            this.remember(e.responseId);
                            this.silence(e.responseId);
                            this.notify({ type: 'interrupted', responseId: e.responseId });
                        }
                        else if (e.type === 'error') {
                            if (e.fatal === false)
                                this.notify(e);
                            else
                                this.fail(e.code);
                        }
                        else if (['transcript', 'reply', 'goal', 'game-event-result'].includes(e.type))
                            this.notify(e);
                    }
                    catch {
                        this.fail('VOICE_INVALID_EVENT');
                    }
                };
                ws.onclose = () => { if (!this.ended)
                    this.fail('VOICE_DISCONNECTED'); };
                ws.onerror = () => this.fail('VOICE_CONNECTION_FAILED');
            });
            return this;
        }
        catch (error) {
            this.close();
            throw error;
        }
    }
    reportGameEvent(event) {
        if (!this.supportsGameEvents)
            throw new Error('GAME_EVENTS_UNAVAILABLE');
        const { eventId, kind, roundId, stateVersion, fact } = event;
        const idPattern = /^[A-Za-z0-9_-]{1,64}$/;
        if (typeof eventId !== 'string' || !idPattern.test(eventId) || typeof roundId !== 'string' || !idPattern.test(roundId)
            || typeof kind !== 'string' || !/^[A-Za-z0-9_.-]{1,64}$/.test(kind) || !Number.isSafeInteger(stateVersion)
            || stateVersion < 1 || typeof fact !== 'string' || !fact.trim() || fact.length > 600)
            throw new Error('INVALID_GAME_EVENT');
        const scene = { eventId, kind, roundId, stateVersion, fact };
        if (this.pendingState?.version === stateVersion && this.pendingState.roundId === roundId) {
            if (this.pendingScenes.length >= 8)
                throw new Error('GAME_EVENT_BACKLOG');
            this.pendingScenes.push(scene);
            return;
        }
        if (this.stateVersion && (this.sentState?.version !== stateVersion || this.sentState.roundId !== roundId))
            throw new Error('STALE_VOICE_STATE');
        this.socket.send(JSON.stringify({ type: 'game_event', ...scene }));
    }
    /** Coalesces rapid updates to the newest snapshot; sends at most once per second. */
    reportVoiceState(state) {
        if (!this.supportsLiveContext)
            throw new Error('LIVE_CONTEXT_UNAVAILABLE');
        if (!state || !Number.isSafeInteger(state.version) || state.version < 1
            || typeof state.roundId !== 'string' || !/^[A-Za-z0-9_-]{1,64}$/.test(state.roundId)
            || !state.world || typeof state.world !== 'object' || Array.isArray(state.world))
            throw new Error('INVALID_VOICE_STATE');
        let world;
        try {
            world = JSON.stringify(state.world);
        }
        catch {
            throw new Error('INVALID_VOICE_STATE');
        }
        if (typeof world !== 'string' || world.length > 8000 || !world.startsWith('{'))
            throw new Error('INVALID_VOICE_STATE');
        if (state.version <= this.stateVersion)
            throw new Error('STALE_VOICE_STATE');
        this.stateVersion = state.version;
        // Events belong to their exact snapshot. Never rebind an old fact to a newer round/version.
        const stale = this.pendingScenes;
        this.pendingScenes = [];
        this.pendingState = { version: state.version, roundId: state.roundId, world: JSON.parse(world) };
        const delay = Math.max(0, 1000 - (Date.now() - this.lastStateSentAt));
        if (!delay)
            this.sendVoiceState();
        else if (!this.stateTimer)
            this.stateTimer = setTimeout(() => this.sendVoiceState(), delay);
        for (const event of stale)
            this.notify({ type: 'game-event-result', eventId: event.eventId, accepted: false, reason: 'stale_state', terminal: true });
    }
    sendVoiceState() {
        clearTimeout(this.stateTimer);
        this.stateTimer = undefined;
        if (this.pendingState && this.supportsLiveContext && this.socket?.readyState === WebSocket.OPEN) {
            this.socket.send(JSON.stringify({ type: 'voice_state', ...this.pendingState }));
            this.lastStateSentAt = Date.now();
            this.sentState = this.pendingState;
            for (const scene of this.pendingScenes)
                this.socket.send(JSON.stringify({ type: 'game_event', ...scene }));
        }
        this.pendingState = undefined;
        this.pendingScenes = [];
    }
    play(pcm, id, eventId, receipt, roundId) {
        const ctx = this.audio;
        if (!ctx || this.retired.has(id))
            return;
        if (receipt && (receipt.runId !== id || typeof receipt.turnId !== 'string' || typeof receipt.chunkId !== 'string'))
            throw new Error('Invalid playback receipt');
        if (receipt && !this.playbacks.has(id)) {
            if (this.playbacks.size >= 128)
                throw new Error('Playback backlog');
            this.playbacks.set(id, { turnId: receipt.turnId, done: false });
        }
        this.lastResponseId = id;
        const raw = atob(pcm);
        if (!raw.length || raw.length % 2 || raw.length > 576000)
            throw new Error('Invalid PCM');
        const buffer = ctx.createBuffer(1, raw.length / 2, 24000);
        const values = buffer.getChannelData(0);
        for (let i = 0; i < values.length; i++) {
            const u = raw.charCodeAt(2 * i) | (raw.charCodeAt(2 * i + 1) << 8);
            values[i] = (u >= 32768 ? u - 65536 : u) / 32768;
        }
        const source = ctx.createBufferSource();
        source.buffer = buffer;
        source.connect(ctx.destination);
        source.onended = () => {
            if (!this.playing.delete(source))
                return;
            source.disconnect();
            if (receipt)
                this.receipt('playback_chunk', receipt);
            this.completePlayback(id);
        };
        this.playAt = Math.max(ctx.currentTime, this.playAt);
        if (this.playAt - ctx.currentTime > 15) {
            this.fail('VOICE_OUTPUT_BACKLOG');
            return;
        }
        this.playing.set(source, { id, startAt: this.playAt, duration: buffer.duration, receipt });
        source.start(this.playAt);
        this.playAt += buffer.duration;
        this.notify({ type: 'audio', responseId: id, samples: values.length,
            ...(eventId ? { source: 'game_event', eventId, roundId } : {}) });
    }
    receipt(type, fields) {
        if (!this.ended && this.socket?.readyState === WebSocket.OPEN)
            this.socket.send(JSON.stringify({ type, ...fields }));
    }
    completePlayback(id) {
        const p = this.playbacks.get(id);
        if (p?.done && ![...this.playing.values()].some(s => s.id === id)) {
            this.receipt('playback_complete', { runId: id, turnId: p.turnId });
            this.playbacks.delete(id);
            this.remember(id);
        }
    }
    remember(id) {
        if (!id || this.retired.has(id))
            return;
        if (this.retired.size >= 4096) {
            if (!this.ended)
                this.fail('VOICE_REPLY_LIMIT');
            return;
        }
        this.retired.add(id);
    }
    silence(id) {
        const progress = new Map();
        for (const [source, playing] of this.playing) {
            if (id && id !== playing.id)
                continue;
            const elapsed = Math.max(0, Math.min(playing.duration, (this.audio?.currentTime ?? 0) - playing.startAt));
            if (playing.receipt && elapsed >= playing.duration)
                this.receipt('playback_chunk', playing.receipt);
            else if (!progress.has(playing.id))
                progress.set(playing.id, elapsed * 1000);
            this.remember(playing.id);
            this.playing.delete(source);
            source.onended = null;
            source.stop();
            source.disconnect();
        }
        for (const [runId, p] of this.playbacks) {
            if (id && id !== runId)
                continue;
            this.receipt('playback_stopped', { runId, turnId: p.turnId, playedMs: progress.get(runId) ?? 0 });
            this.playbacks.delete(runId);
        }
        if (!this.playing.size)
            this.playAt = 0;
    }
    interrupt() {
        this.remember(this.lastResponseId);
        this.silence();
        if (this.listening)
            this.socket?.send(JSON.stringify({ type: 'interrupt' }));
    }
    setMuted(muted) {
        if (!this.listening || this.muted === muted)
            return;
        this.muted = muted;
        this.socket?.send(JSON.stringify({ type: muted ? 'mute' : 'unmute' }));
    }
    fail(code) {
        if (this.ended)
            return;
        this.rejectStart?.(new Error(code));
        try {
            this.notify({ type: 'error', code });
        }
        finally {
            this.close();
        }
    }
    close() {
        if (this.ended)
            return;
        this.ended = true;
        this.listening = false;
        clearTimeout(this.startupTimer);
        clearTimeout(this.stateTimer);
        this.pendingState = undefined;
        this.pendingScenes = [];
        this.rejectStart?.(new Error('VOICE_CLOSED'));
        this.rejectStart = undefined;
        this.silence();
        this.node?.port.close();
        this.node?.disconnect();
        this.microphone?.getTracks().forEach(track => track.stop());
        this.socket?.close();
        if (this.audio && this.audio.state !== 'closed')
            void this.audio.close().catch(() => { });
        this.notify({ type: 'closed' });
    }
}
