import { describe, it, expect, vi } from "vitest";
import { SilenceDetector } from "@/utils/silence-detector";
import { AudioBooster } from "@/utils/audio-boost";
import { isCrossOriginTainted, MediaAudioGraph } from "@/utils/audio-graph";
import { MediaRegistry } from "@/core/media-registry";
import { SelectionManager } from "@/core/selection-manager";
import { ActionHandler } from "@/core/action-handler";

describe("SilenceDetector", () => {
  it("initializes with default options and starts/stops cleanly", () => {
    const video = document.createElement("video");
    const onSilenceChange = vi.fn();

    const detector = new SilenceDetector(video, {
      thresholdDb: -40,
      minSilenceMs: 300,
      checkIntervalMs: 50,
      onSilenceChange,
    });

    detector.start();
    detector.stop();
    detector.destroy();

    expect(onSilenceChange).not.toHaveBeenCalled();
  });

  it("handles media controller toggleSilenceSkip state transitions", () => {
    const video = document.createElement("video");
    const registry = new MediaRegistry();
    const ctrl = registry.register(video, 1.25);

    expect(ctrl.silenceSkipEnabled).toBe(false);

    // Toggle on
    ctrl.toggleSilenceSkip(true);
    expect(ctrl.silenceSkipEnabled).toBe(true);

    // Toggle off
    ctrl.toggleSilenceSkip(false);
    expect(ctrl.silenceSkipEnabled).toBe(false);

    ctrl.destroy();
  });

  it("dispatches silence.skip.toggle via ActionHandler", () => {
    const video = document.createElement("video");
    const registry = new MediaRegistry();
    const ctrl = registry.register(video, 1.5);
    const selection = new SelectionManager(registry);

    let executed = false;
    const handler = new ActionHandler(selection, {
      onActionExecuted: (action) => {
        if (action.type === "silence.skip.toggle") {
          executed = true;
        }
      },
    });

    handler.execute({ type: "silence.skip.toggle", enabled: true });
    expect(ctrl.silenceSkipEnabled).toBe(true);
    expect(executed).toBe(true);

    ctrl.destroy();
  });

  it("shares a single AudioContext & MediaElementAudioSourceNode between AudioBooster and SilenceDetector", () => {
    const createSourceSpy = vi.fn(() => ({ connect: vi.fn(), disconnect: vi.fn() }));
    const createGainSpy = vi.fn(() => ({ gain: { value: 1 }, connect: vi.fn(), disconnect: vi.fn() }));
    const createAnalyserSpy = vi.fn(() => ({
      fftSize: 256,
      getFloatTimeDomainData: vi.fn(),
      connect: vi.fn(),
      disconnect: vi.fn(),
    }));
    const closeSpy = vi.fn().mockResolvedValue(undefined);

    class MockAudioContext {
      state = "running";
      destination = {};
      createMediaElementSource = createSourceSpy;
      createGain = createGainSpy;
      createAnalyser = createAnalyserSpy;
      resume = vi.fn().mockResolvedValue(undefined);
      close = closeSpy;
    }

    const orig = (window as unknown as { AudioContext?: unknown }).AudioContext;
    (window as unknown as { AudioContext?: unknown }).AudioContext = MockAudioContext;

    try {
      const video = document.createElement("video");
      const booster = new AudioBooster(video);
      const detector = new SilenceDetector(video, { onSilenceChange: vi.fn() });

      booster.setGain(2.0);
      detector.start();

      expect(createSourceSpy).toHaveBeenCalledTimes(1);
      expect(createGainSpy).toHaveBeenCalledTimes(1);
      expect(createAnalyserSpy).toHaveBeenCalledTimes(1);

      // Destroying only one consumer keeps the shared graph alive
      booster.destroy();
      expect(closeSpy).not.toHaveBeenCalled();

      // Destroying the last consumer tears down the shared graph cleanly
      detector.destroy();
      expect(closeSpy).toHaveBeenCalledTimes(1);
    } finally {
      (window as unknown as { AudioContext?: unknown }).AudioContext = orig;
      MediaAudioGraph.forElement(document.createElement("video")).destroy();
    }
  });

  it("detects tainted cross-origin media without CORS", () => {
    const video = document.createElement("video");
    video.setAttribute("src", "https://cdn.other-domain.example/video.mp4");
    expect(isCrossOriginTainted(video)).toBe(true);

    video.crossOrigin = "anonymous";
    expect(isCrossOriginTainted(video)).toBe(false);

    const blobVideo = document.createElement("video");
    blobVideo.setAttribute("src", "blob:https://example.com/123");
    expect(isCrossOriginTainted(blobVideo)).toBe(false);
  });

  it("does not overwrite manual speed change made during silence skip", () => {
    const video = document.createElement("video");
    const registry = new MediaRegistry();
    const ctrl = registry.register(video, 1.25);

    ctrl.toggleSilenceSkip(true);
    // Simulate detector triggering silence
    // @ts-expect-error - testing internal callback
    ctrl.silenceDetector.options.onSilenceChange(true);
    expect(ctrl.desiredRate).toBe(3.0);

    // User manually adjusts speed during silence
    ctrl.setRate(1.5, "extension");
    expect(ctrl.desiredRate).toBe(1.5);

    // Silence ends -> manual 1.5x MUST be preserved
    // @ts-expect-error - testing internal callback
    ctrl.silenceDetector.options.onSilenceChange(false);
    expect(ctrl.desiredRate).toBe(1.5);

    ctrl.destroy();
  });
});
