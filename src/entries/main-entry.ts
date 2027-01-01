import { SettingsV1 } from "../storage/schema";
import { DEFAULT_SETTINGS } from "../storage/defaults";
import { SiteRuleEngine } from "../core/site-rule-engine";
import { MediaRegistry } from "../core/media-registry";
import { MediaController } from "../core/media-controller";
import { SelectionManager } from "../core/selection-manager";
import { ActionHandler, MediaAction } from "../core/action-handler";
import { ShortcutBinding, ShortcutManager } from "../core/shortcut-manager";
import { IntentClassifier } from "../core/intent-classifier";
import { MediaObserver } from "../observers/media-observer";
import { SpeedArbiter } from "../core/speed-arbiter";
import { formatRate, MIN_SPEED, MIN_OVERLAY_WIDTH, MIN_OVERLAY_HEIGHT } from "../core/constants";
import {
  OverlayConfig,
  VelocityControllerElement,
  registerVelocityController,
} from "../ui/overlay/velocity-controller";
import { HUDToastElement, registerHUDToast } from "../ui/overlay/hud-toast";
import { FullscreenObserver } from "../observers/fullscreen-observer";
import { SiteHandlerRegistry } from "../sites/registry";
import { YouTubeHandler } from "../sites/youtube";
import { NetflixHandler } from "../sites/netflix";

function formatHintKey(binding?: ShortcutBinding): string {
  if (!binding || !binding.enabled) return "";
  const parts: string[] = [];
  if (binding.ctrl) parts.push("Ctrl");
  if (binding.alt) parts.push("Alt");
  if (binding.shift) parts.push("Shift");
  if (binding.meta) parts.push("Cmd");
  parts.push(binding.code.replace(/^Key/, "").replace(/^Digit/, ""));
  return parts.join("+");
}

class VelocityMainRuntime {
  private settings: SettingsV1 = DEFAULT_SETTINGS;
  private siteRuleEngine = new SiteRuleEngine(this.settings);
  private mediaRegistry = new MediaRegistry();
  private selectionManager = new SelectionManager(this.mediaRegistry);
  private intentClassifier = new IntentClassifier();
  private actionHandler: ActionHandler;
  private shortcutManager: ShortcutManager;
  private mediaObserver: MediaObserver;
  private fullscreenObserver: FullscreenObserver;
  private siteHandlerRegistry = new SiteHandlerRegistry();

  private arbiters = new WeakMap<HTMLMediaElement, SpeedArbiter>();
  private overlays = new WeakMap<HTMLMediaElement, VelocityControllerElement>();
  private toasts = new WeakMap<HTMLMediaElement, HUDToastElement>();
  private userDismissedOverlays = new WeakSet<HTMLMediaElement>();
  private lastOverlayEnabled: boolean | null = null;
  private lastStartHidden: boolean | null = null;
  private lastPosition: { xRatio: number; yRatio: number } | null = null;

  constructor() {
    registerVelocityController();
    registerHUDToast();

    this.siteHandlerRegistry.register(new YouTubeHandler());
    this.siteHandlerRegistry.register(new NetflixHandler());

    this.actionHandler = new ActionHandler(this.selectionManager, {
      onOverlayToggle: () => this.toggleAllOverlays(),
      onActionExecuted: (action, targetController) => this.handleActionExecuted(action, targetController),
      onPiPResult: (entered, targetController) => {
        const toast = this.toasts.get(targetController.media);
        if (!toast) return;
        if (entered === true) {
          toast.show("PiP On", "🖼️");
        } else if (entered === false) {
          toast.show("PiP Off", "🖼️");
        } else {
          toast.show("PiP Unavailable", "⚠️");
        }
      },
    });

    this.shortcutManager = new ShortcutManager(
      this.actionHandler,
      this.resolveEffectiveShortcuts(this.settings)
    );

    this.mediaObserver = new MediaObserver({
      onMediaFound: (el) => this.handleMediaFound(el),
      onMediaRemoved: (el) => this.handleMediaRemoved(el),
    });

    this.fullscreenObserver = new FullscreenObserver((isFullscreen, fsElem) => {
      this.handleFullscreenChange(isFullscreen, fsElem);
    });
  }

  private resolveEffectiveShortcuts(settings: SettingsV1): ShortcutBinding[] {
    return settings.shortcuts.map((b) => {
      if (b.id === "seek.rewind" && b.action.type === "seek.relative") {
        return { ...b, action: { type: "seek.relative", seconds: -settings.rewindSeconds } };
      }
      if (b.id === "seek.advance" && b.action.type === "seek.relative") {
        return { ...b, action: { type: "seek.relative", seconds: settings.advanceSeconds } };
      }
      return b;
    });
  }

  private buildOverlayConfig(media?: HTMLMediaElement): OverlayConfig {
    const byId = new Map(this.settings.shortcuts.map((b) => [b.id, b]));
    return {
      opacity: this.settings.overlay.opacity,
      customCss: this.settings.overlay.customCss,
      speedStep: this.settings.speedStep,
      rewindSeconds: this.settings.rewindSeconds,
      advanceSeconds: this.settings.advanceSeconds,
      shortcutHints: {
        rewind: formatHintKey(byId.get("seek.rewind")),
        slower: formatHintKey(byId.get("speed.decrease")),
        faster: formatHintKey(byId.get("speed.increase")),
        advance: formatHintKey(byId.get("seek.advance")),
        reset: formatHintKey(byId.get("speed.reset")),
        toggle: formatHintKey(byId.get("overlay.toggle")),
      },
      onDismiss: media
        ? () => {
            this.userDismissedOverlays.add(media);
          }
        : undefined,
    };
  }

  init(): void {
    this.bindBridgeListeners();
    this.shortcutManager.attach();
    this.mediaObserver.observe();
    // Dispatch ready event to isolated world bridge
    window.dispatchEvent(new CustomEvent("velocity:main:ready"));
  }
  private bindBridgeListeners(): void {
    window.addEventListener("velocity:settings:init", (e: Event) => {
      const customEvt = e as CustomEvent<SettingsV1>;
      if (customEvt.detail) {
        this.applySettings(customEvt.detail);
      }
    });

    window.addEventListener("velocity:settings:update", (e: Event) => {
      const customEvt = e as CustomEvent<SettingsV1>;
      if (customEvt.detail) {
        this.applySettings(customEvt.detail);
      }
    });

    window.addEventListener("velocity:action:execute", (e: Event) => {
      const customEvt = e as CustomEvent<MediaAction>;
      if (customEvt.detail) {
        this.actionHandler.execute(customEvt.detail);
      }
    });

    window.addEventListener("velocity:status:query", (e: Event) => {
      const customEvt = e as CustomEvent<{ nonce: string }>;
      const nonce = customEvt.detail?.nonce;
      if (!nonce) return;

      const activeCtrl = this.selectionManager.getActiveController();
      const allControllers = this.mediaRegistry.getAll();

      window.dispatchEvent(
        new CustomEvent(`velocity:status:reply:${nonce}`, {
          detail: {
            hasMedia: allControllers.length > 0,
            mediaCount: allControllers.length,
            activeRate: activeCtrl ? activeCtrl.desiredRate : this.settings.defaultSpeed,
            activeMuted: activeCtrl ? activeCtrl.media.muted : false,
            activePaused: activeCtrl ? activeCtrl.media.paused : true,
            audioGain: activeCtrl ? activeCtrl.getAudioGain() : 1.0,
            silenceSkipEnabled: activeCtrl ? activeCtrl.silenceSkipEnabled : false,
            preservesPitch: activeCtrl ? activeCtrl.preservesPitch : true,
          },
        })
      );
    });
  }

  private applySettings(newSettings: SettingsV1): void {
    this.settings = newSettings;
    this.siteRuleEngine.updateSettings(newSettings);
    this.actionHandler.setDefaults({
      speedStep: newSettings.speedStep,
      preferredSpeed: newSettings.preferredSpeed,
    });
    this.shortcutManager.setShortcuts(this.resolveEffectiveShortcuts(newSettings));
    const siteConfig = this.siteRuleEngine.resolveSiteConfig(window.location);

    const startHidden = Boolean(newSettings.startHidden);
    const overlaySettingChanged =
      this.lastOverlayEnabled === null ||
      this.lastOverlayEnabled !== siteConfig.overlayEnabled ||
      this.lastStartHidden !== startHidden;
    const positionChanged =
      this.lastPosition === null ||
      Math.abs(this.lastPosition.xRatio - newSettings.overlay.position.xRatio) > 0.0001 ||
      Math.abs(this.lastPosition.yRatio - newSettings.overlay.position.yRatio) > 0.0001;

    this.lastOverlayEnabled = siteConfig.overlayEnabled;
    this.lastStartHidden = startHidden;
    this.lastPosition = { ...newSettings.overlay.position };

    for (const ctrl of this.mediaRegistry.getAll()) {
      const arbiter = this.arbiters.get(ctrl.media);
      if (arbiter) {
        arbiter.fightAutomaticResets = newSettings.compatibility.fightAutomaticRateReset;
      }

      const overlay = this.overlays.get(ctrl.media);
      if (overlay) {
        overlay.applyConfig(this.buildOverlayConfig(ctrl.media));

        if (!siteConfig.overlayEnabled) {
          overlay.setVisible(false);
        } else if (overlaySettingChanged && !this.userDismissedOverlays.has(ctrl.media)) {
          overlay.setVisible(!startHidden);
        }

        if (positionChanged) {
          overlay.setPosition(newSettings.overlay.position);
        }
      }
    }
  }

  private handleActionExecuted(action: MediaAction, targetController: MediaController | null): void {
    if (!targetController) return;
    const toast = this.toasts.get(targetController.media);
    if (!toast) return;

    switch (action.type) {
      case "speed.increase":
      case "speed.decrease":
      case "speed.set":
      case "speed.reset":
      case "speed.preferred.toggle": {
        const rateStr = formatRate(targetController.desiredRate);
        toast.show(`${rateStr}×`, "");
        break;
      }
      case "seek.relative": {
        const sign = action.seconds >= 0 ? "+" : "";
        toast.show(`${sign}${action.seconds}s`, "⏩");
        break;
      }
      case "marker.set": {
        toast.show("Marker Set", "📍");
        break;
      }
      case "marker.jump": {
        toast.show("Jumped to Marker", "🎯");
        break;
      }
      case "audio.boost.increase":
      case "audio.boost.decrease":
      case "audio.boost.set": {
        const gainPct = Math.round(targetController.getAudioGain() * 100);
        toast.show(`Gain: ${gainPct}%`, "🔊");
        break;
      }
      case "pitch.toggle": {
        const pitch = targetController ? targetController.preservesPitch : true;
        toast.show(pitch ? "Pitch Preserved" : "Natural Pitch", "🎵");
        break;
      }
      case "pip.toggle":
        // Handled asynchronously in onPiPResult once the browser resolves the request
        break;
      case "silence.skip.toggle": {
        const enabled = targetController ? targetController.silenceSkipEnabled : false;
        toast.show(enabled ? "Silence Skip On" : "Silence Skip Off", "⏩");
        break;
      }
    }
  }

  private handleMediaFound(media: HTMLMediaElement): void {
    if (this.mediaRegistry.get(media)) return;
    if (media.tagName.toLowerCase() === "audio" && this.settings.audioBoolean === false) {
      return;
    }

    const siteConfig = this.siteRuleEngine.resolveSiteConfig(window.location);
    if (!siteConfig.enabled) return;
    const arbiter = new SpeedArbiter(
      siteConfig.initialSpeed,
      this.settings.compatibility.fightAutomaticRateReset
    );
    this.arbiters.set(media, arbiter);

    const siteHandler = this.siteHandlerRegistry.findHandler(window.location);

    const controller = this.mediaRegistry.register(media, siteConfig.initialSpeed, {
      onRateChange: (ctrl, observedRate, source) => {
        const siteSource = siteHandler?.classifyRateChange?.(new Event("ratechange"), ctrl.media);
        const isUserIntent = this.intentClassifier.isRecentInteraction();
        const fromExtension = source === "extension";

        const decision = arbiter.observeRateChange(observedRate, isUserIntent, fromExtension, siteSource);

        if (decision.type === "restore") {
          ctrl.setRate(decision.rate, "restored");
        } else if (decision.type === "accept") {
          if (
            siteConfig.rememberSpeed &&
            decision.source !== "site-automatic" &&
            decision.source !== "temporary-hold" &&
            decision.rate >= MIN_SPEED
          ) {
            window.dispatchEvent(
              new CustomEvent("velocity:storage:save-last-speed", {
                detail: { speed: decision.rate, domain: window.location.hostname },
              })
            );
          }
        }

        const overlay = this.overlays.get(media);
        overlay?.updateRateDisplay(ctrl.desiredRate);
      },
      onDestroy: (ctrl) => {
        const overlay = this.overlays.get(ctrl.media);
        overlay?.destroy();
        const toast = this.toasts.get(ctrl.media);
        toast?.destroy();
        this.overlays.delete(ctrl.media);
        this.toasts.delete(ctrl.media);
        this.arbiters.delete(ctrl.media);
        this.userDismissedOverlays.delete(ctrl.media);
      },
    });

    // Notify site handler
    siteHandler?.onMediaAdded?.(media, controller);

    // Mount toast for visual feedback
    this.mountToast(media);

    // Mount overlay if eligible
    if (siteConfig.overlayEnabled && this.isEligibleForOverlay(media)) {
      const overlay = this.mountOverlay(media, controller);
      if (this.settings.startHidden && overlay) {
        overlay.setVisible(false);
      }
    }
  }

  private handleMediaRemoved(media: HTMLMediaElement): void {
    const ctrl = this.mediaRegistry.get(media);
    if (ctrl) {
      ctrl.destroy();
    }
  }

  private isEligibleForOverlay(media: HTMLMediaElement): boolean {
    if (media.tagName.toLowerCase() === "audio") return false;
    const rect = media.getBoundingClientRect();
    if (
      (rect.width > 0 && rect.width < MIN_OVERLAY_WIDTH) ||
      (rect.height > 0 && rect.height < MIN_OVERLAY_HEIGHT)
    ) {
      return false; // Skip tiny trackers or thin banner strips
    }
    return true;
  }

  private resolveSafeContainer(media: HTMLMediaElement): HTMLElement | null {
    const siteHandler = this.siteHandlerRegistry.findHandler(window.location);
    const preferred = siteHandler?.getMediaContainer?.(media);
    let candidate = (preferred || media.parentElement || media.parentNode) as HTMLElement | null;
    const mediaRect = media.getBoundingClientRect();

    // Skip wrappers that cannot form a reliable containing block (e.g. display: contents / inline / collapsed)
    while (candidate && candidate !== document.documentElement) {
      if (!(candidate instanceof HTMLElement)) break;
      const computed = window.getComputedStyle(candidate);
      const isNonBox = computed.display === "contents" || computed.display === "inline";
      const rect = candidate.getBoundingClientRect();
      const isCollapsedAroundVisibleMedia =
        mediaRect.width > 10 && mediaRect.height > 10 && (rect.width < 1 || rect.height < 1);

      if (!isNonBox && !isCollapsedAroundVisibleMedia) {
        if (computed.position === "static") {
          candidate.style.position = "relative";
        }
        return candidate;
      }

      candidate = candidate.parentElement;
    }

    return null;
  }

  private mountOverlay(media: HTMLMediaElement, controller: MediaController): VelocityControllerElement | null {
    if (this.overlays.has(media)) return this.overlays.get(media) ?? null;

    const container = this.resolveSafeContainer(media);
    if (!container) return null;

    const overlay = new VelocityControllerElement();
    overlay.applyConfig(this.buildOverlayConfig(media));
    container.appendChild(overlay);

    overlay.attachController(controller, container, this.settings.overlay.position);
    this.overlays.set(media, overlay);
    return overlay;
  }
  private mountToast(media: HTMLMediaElement): HUDToastElement | null {
    if (this.toasts.has(media)) return this.toasts.get(media) ?? null;
    const container = this.resolveSafeContainer(media);
    if (!container) return null;

    const toast = new HUDToastElement();
    container.appendChild(toast);
    this.toasts.set(media, toast);
    return toast;
  }


  private toggleAllOverlays(): void {
    for (const ctrl of this.mediaRegistry.getAll()) {
      const overlay = this.overlays.get(ctrl.media);
      if (overlay) {
        const isHidden = overlay.getAttribute("data-hidden") === "true";
        if (isHidden) {
          this.userDismissedOverlays.delete(ctrl.media);
        } else {
          this.userDismissedOverlays.add(ctrl.media);
        }
        overlay.setVisible(isHidden);
      }
    }
  }

  private handleFullscreenChange(_isFullscreen: boolean, _fsElem: Element | null): void {
    const refreshPositions = () => {
      for (const ctrl of this.mediaRegistry.getAll()) {
        const overlay = this.overlays.get(ctrl.media);
        if (overlay) {
          overlay.updatePositionStyles();
        }
      }
    };

    refreshPositions();
    if (typeof window.requestAnimationFrame === "function") {
      window.requestAnimationFrame(refreshPositions);
    }
  }
}

// Start main world runtime
const runtime = new VelocityMainRuntime();
runtime.init();
