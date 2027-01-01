interface CustomWindowAudio extends Window {
  AudioContext?: typeof AudioContext;
  webkitAudioContext?: typeof AudioContext;
}

/**
 * Returns true if the media element loads a cross-origin http(s) URL without CORS enabled.
 * Routing such elements through Web Audio createMediaElementSource() outputs silence per spec.
 */
export function isCrossOriginTainted(media: HTMLMediaElement): boolean {
  const src = media.currentSrc || media.getAttribute("src") || "";
  if (!src) return false;
  if (src.startsWith("data:") || src.startsWith("blob:") || src.startsWith("file:")) {
    return false;
  }
  if (media.crossOrigin === "anonymous" || media.crossOrigin === "use-credentials") {
    return false;
  }
  try {
    const parsed = new URL(src, window.location.href);
    if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
      return false;
    }
    return parsed.origin !== window.location.origin;
  } catch {
    return false;
  }
}

/**
 * Shared per-element Web Audio graph so AudioBooster and SilenceDetector
 * never collide by calling createMediaElementSource() twice on the same element.
 *
 * Chain: MediaElementAudioSourceNode -> GainNode -> AnalyserNode -> destination
 */
export class MediaAudioGraph {
  private static readonly instances = new WeakMap<HTMLMediaElement, MediaAudioGraph>();

  private readonly media: HTMLMediaElement;
  private audioCtx: AudioContext | null = null;
  private sourceNode: MediaElementAudioSourceNode | null = null;
  private gainNode: GainNode | null = null;
  private analyserNode: AnalyserNode | null = null;
  private initFailed = false;
  private refCount = 0;

  private constructor(media: HTMLMediaElement) {
    this.media = media;
  }

  static forElement(media: HTMLMediaElement): MediaAudioGraph {
    let existing = MediaAudioGraph.instances.get(media);
    if (!existing) {
      existing = new MediaAudioGraph(media);
      MediaAudioGraph.instances.set(media, existing);
    }
    return existing;
  }

  ensureInitialized(): boolean {
    if (this.audioCtx && this.gainNode && this.analyserNode) {
      return true;
    }
    if (this.initFailed) {
      return false;
    }
    if (isCrossOriginTainted(this.media)) {
      this.initFailed = true;
      console.warn(
        "[Velocity] Skipping Web Audio graph on cross-origin media without CORS to prevent muted output."
      );
      return false;
    }
    try {
      const win = window as CustomWindowAudio;
      const AudioCtx = win.AudioContext || win.webkitAudioContext;
      if (!AudioCtx) {
        this.initFailed = true;
        return false;
      }

      const ctx = new AudioCtx();
      const source = ctx.createMediaElementSource(this.media);
      const gain = ctx.createGain();
      const analyser = ctx.createAnalyser();
      analyser.fftSize = 256;

      source.connect(gain);
      gain.connect(analyser);
      analyser.connect(ctx.destination);

      this.audioCtx = ctx;
      this.sourceNode = source;
      this.gainNode = gain;
      this.analyserNode = analyser;
      return true;
    } catch (err) {
      this.initFailed = true;
      console.warn("[Velocity] Shared Web Audio graph init warning:", err);
      return false;
    }
  }

  getGainNode(): GainNode | null {
    return this.gainNode;
  }

  getAnalyserNode(): AnalyserNode | null {
    return this.analyserNode;
  }

  resumeIfSuspended(): void {
    if (this.audioCtx && this.audioCtx.state === "suspended") {
      this.audioCtx.resume().catch(() => {});
    }
  }

  isInitialized(): boolean {
    return this.audioCtx !== null;
  }

  retain(): void {
    this.refCount++;
  }

  release(): void {
    this.refCount = Math.max(0, this.refCount - 1);
    if (this.refCount === 0) {
      this.destroy();
    }
  }

  destroy(): void {
    try {
      this.analyserNode?.disconnect();
      this.gainNode?.disconnect();
      this.sourceNode?.disconnect();
      if (this.audioCtx && this.audioCtx.state !== "closed") {
        this.audioCtx.close().catch(() => {});
      }
    } catch {
      // Cleanup safety
    }
    this.audioCtx = null;
    this.sourceNode = null;
    this.gainNode = null;
    this.analyserNode = null;
    this.initFailed = false;
    this.refCount = 0;
    MediaAudioGraph.instances.delete(this.media);
  }
}
