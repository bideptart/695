// Minimal ambient typings for mic-recorder-to-mp3 (no upstream .d.ts, same
// convention as src/types/jssip.d.ts for another untyped dependency).
// Shape confirmed against node_modules/mic-recorder-to-mp3/dist/index.js:
// start() requests the mic and resolves with the raw MediaStream; stop()
// tears down the mic/AudioContext and returns `this` for chaining;
// getMp3() flushes the LAME encoder and resolves [mp3Buffer, mp3Blob].
declare module 'mic-recorder-to-mp3' {
  export default class MicRecorder {
    constructor(config?: { bitRate?: number; startRecordingAt?: number; deviceId?: string });
    start(): Promise<MediaStream>;
    stop(): this;
    getMp3(): Promise<[Int8Array[], Blob]>;
  }
}
