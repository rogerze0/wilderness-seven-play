class PartnerCapture extends AudioWorkletProcessor {
    constructor() {
        super(...arguments);
        this.frame = new Int16Array(320);
        this.index = 0;
        this.phase = 0;
        this.sum = 0;
        this.count = 0;
    }
    process(inputs) {
        const mono = inputs[0]?.[0];
        if (!mono)
            return true;
        for (const sample of mono) {
            this.sum += sample;
            this.count++;
            this.phase += 16000;
            if (this.phase < sampleRate)
                continue;
            this.phase -= sampleRate;
            const amplitude = Math.max(-1, Math.min(1, this.sum / this.count));
            this.frame[this.index++] = Math.round(amplitude * (amplitude < 0 ? 32768 : 32767));
            this.sum = 0;
            this.count = 0;
            if (this.index === this.frame.length) {
                this.port.postMessage(this.frame.buffer, [this.frame.buffer]);
                this.frame = new Int16Array(320);
                this.index = 0;
            }
        }
        return true;
    }
}
registerProcessor('partner-duplex-capture', PartnerCapture);
export {};
