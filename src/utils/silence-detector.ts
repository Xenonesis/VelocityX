import { MediaAudioGraph } from "./audio-graph";

export interface SilenceDetectorOptions {
  thresholdDb?: number; // default -45 dB
  minSilenceMs?: number; // default 500ms
  checkIntervalMs?: number; // default 50ms
  onSilenceChange: (isSilent: boolean) => void;
}

export class SilenceDetector {
  private readonly media: HTMLMediaElement;
  private readonly graph: MediaAudioGraph;
  private readonly options: Required<SilenceDetectorOptions>;
  private timerId: number | null = null;
  private silentSince: number | null = null;
  private currentlySilent = false;
  private retained = false;
  private destroyed = false;

  constructor(media: HTMLMediaElement, options: SilenceDetectorOptions) {
    this.media = media;
    this.graph = MediaAudioGraph.forElement(media);
    this.options = {
      thresholdDb: options.thresholdDb ?? -45,
      minSilenceMs: options.minSilenceMs ?? 500,
      checkIntervalMs: options.checkIntervalMs ?? 50,
      onSilenceChange: options.onSilenceChange,
    };
  }

  start(): void {
    if (this.destroyed || this.timerId !== null) return;
    if (!this.retained) {
      this.graph.retain();
      this.retained = true;
    }
    this.graph.ensureInitialized();
    this.timerId = window.setInterval(() => this.checkAudioLevel(), this.options.checkIntervalMs);
  }

  stop(): void {
    if (this.timerId !== null) {
      window.clearInterval(this.timerId);
      this.timerId = null;
    }
    this.silentSince = null;
    if (this.currentlySilent) {
      this.currentlySilent = false;
      this.options.onSilenceChange(false);
    }
  }

  private checkAudioLevel(): void {
    const analyserNode = this.graph.getAnalyserNode();
    if (this.destroyed || !analyserNode || this.media.paused) {
      return;
    }

    this.graph.resumeIfSuspended();

    const dataArray = new Float32Array(analyserNode.fftSize);
    analyserNode.getFloatTimeDomainData(dataArray);

    let sumSquares = 0;
    for (let i = 0; i < dataArray.length; i++) {
      const sample = dataArray[i];
      sumSquares += sample * sample;
    }

    const rms = Math.sqrt(sumSquares / dataArray.length);
    const db = rms > 0.00001 ? 20 * Math.log10(rms) : -100;
    const isQuiet = db < this.options.thresholdDb;

    const now = Date.now();
    if (isQuiet) {
      if (this.silentSince === null) {
        this.silentSince = now;
      } else if (!this.currentlySilent && now - this.silentSince >= this.options.minSilenceMs) {
        this.currentlySilent = true;
        this.options.onSilenceChange(true);
      }
    } else {
      this.silentSince = null;
      if (this.currentlySilent) {
        this.currentlySilent = false;
        this.options.onSilenceChange(false);
      }
    }
  }

  destroy(): void {
    this.destroyed = true;
    this.stop();
    if (this.retained) {
      this.retained = false;
      this.graph.release();
    }
  }
}
