import { SiteHandler } from "./base-handler";
import { MediaController } from "../core/media-controller";
import { matchesDomainPattern } from "../utils/domain";
import { RateSource } from "../core/constants";
export class YouTubeHandler implements SiteHandler {
  readonly name = "YouTube";
  private readonly mediaControllers = new WeakMap<HTMLMediaElement, AbortController>();
  private readonly activeAbortControllers = new Set<AbortController>();
  private readonly holdingMedia = new WeakSet<HTMLMediaElement>();
  private isPointerHolding = false;

  matches(location: Location): boolean {
    return matchesDomainPattern("youtube.com", location.hostname);
  }

  getMediaContainer(media: HTMLMediaElement): HTMLElement | null {
    // Look for YouTube's dedicated player shell
    const playerShell = media.closest(
      "#movie_player, .html5-video-player, ytd-player, .ytd-player"
    );
    if (playerShell instanceof HTMLElement) {
      return playerShell;
    }
    return (media.parentElement || media.parentNode) as HTMLElement | null;
  }

  onMediaAdded(media: HTMLMediaElement, controller: MediaController): void {
    this.cleanupMedia(media);
    const ac = new AbortController();
    this.mediaControllers.set(media, ac);
    this.activeAbortControllers.add(ac);
    const { signal } = ac;

    // 1. YouTube press-and-hold 2x speed feature tracking (scoped per media element)
    const shell = this.getMediaContainer(media) ?? media;
    shell.addEventListener(
      "pointerdown",
      (e: Event) => {
        if (controller.destroyed) return;
        if (e instanceof MouseEvent && e.button !== 0) return;
        this.holdingMedia.add(media);
        this.isPointerHolding = true;
      },
      { signal, passive: true }
    );

    const onPointerRelease = () => {
      this.holdingMedia.delete(media);
      this.isPointerHolding = false;
    };
    window.addEventListener("pointerup", onPointerRelease, { signal, passive: true });
    window.addEventListener("pointercancel", onPointerRelease, { signal, passive: true });

    // 2. YouTube SPA navigation handler
    window.addEventListener(
      "yt-navigate-finish",
      () => {
        if (controller.destroyed) {
          this.cleanupMedia(media);
          return;
        }
        try {
          if (media.isConnected && !controller.destroyed) {
            setTimeout(() => {
              if (!controller.destroyed && media.isConnected && media.playbackRate !== controller.desiredRate) {
                controller.setRate(controller.desiredRate, "restored");
              }
            }, 100);
          }
        } catch {
          // Safe fallback
        }
      },
      { signal }
    );
  }

  classifyRateChange(_event: Event, media: HTMLMediaElement): RateSource | undefined {
    // If user is holding mouse down on player, YouTube engages temporary 2x
    if ((this.holdingMedia.has(media) || this.isPointerHolding) && media.playbackRate === 2.0) {
      return "temporary-hold";
    }
    return undefined;
  }

  cleanupMedia(media: HTMLMediaElement): void {
    const existing = this.mediaControllers.get(media);
    if (existing) {
      existing.abort();
      this.activeAbortControllers.delete(existing);
      this.mediaControllers.delete(media);
    }
    this.holdingMedia.delete(media);
  }

  cleanup(): void {
    for (const ac of this.activeAbortControllers) {
      ac.abort();
    }
    this.activeAbortControllers.clear();
    this.isPointerHolding = false;
  }
}
