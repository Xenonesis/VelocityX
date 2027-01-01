import { MediaAudioGraph } from "./audio-graph";

interface LegacyMediaPitch extends HTMLMediaElement {
  mozPreservesPitch?: boolean;
  webkitPreservesPitch?: boolean;
}

/**
 * Web Audio API based gain amplifier allowing audio boost up to 5.0x (500%).
 * Shares a single per-element MediaAudioGraph with SilenceDetector to avoid collisions.
 */
export class AudioBooster {
  private readonly graph: MediaAudioGraph;
  private currentGain = 1.0;
  private retained = false;

  constructor(media: HTMLMediaElement) {
    this.graph = MediaAudioGraph.forElement(media);
  }

  /**
   * Sets the audio volume multiplier (1.0 = 100% normal, 5.0 = 500% max boost).
   */
  setGain(multiplier: number): void {
    const clamped = Math.max(1.0, Math.min(5.0, multiplier));
    this.currentGain = clamped;

    if (clamped <= 1.0 && !this.graph.isInitialized()) {
      return; // Do not initialize Web Audio graph unnecessarily for normal volume
    }

    if (!this.retained) {
      this.graph.retain();
      this.retained = true;
    }

    if (!this.graph.ensureInitialized()) {
      return;
    }

    const gainNode = this.graph.getGainNode();
    if (gainNode) {
      gainNode.gain.value = clamped;
    }
    this.graph.resumeIfSuspended();
  }

  getGain(): number {
    return this.currentGain;
  }

  destroy(): void {
    if (this.retained) {
      this.retained = false;
      this.graph.release();
    }
  }
}

/**
 * Sets pitch preservation on media element across browser prefixes.
 */
export function setMediaPreservesPitch(media: HTMLMediaElement, preserves: boolean): void {
  try {
    media.preservesPitch = preserves;
  } catch {
    // Ignored in restricted environments
  }

  const legacy = media as LegacyMediaPitch;
  if ("mozPreservesPitch" in legacy) {
    legacy.mozPreservesPitch = preserves;
  }
  if ("webkitPreservesPitch" in legacy) {
    legacy.webkitPreservesPitch = preserves;
  }
}
