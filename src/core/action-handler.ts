import { MediaController } from "./media-controller";
import { SelectionManager } from "./selection-manager";
import { DEFAULT_STEP, NORMAL_SPEED, DEFAULT_PREFERRED_SPEED } from "./constants";

export type MediaAction =
  | { type: "speed.increase"; step?: number }
  | { type: "speed.decrease"; step?: number }
  | { type: "speed.set"; value: number }
  | { type: "speed.reset"; target?: number }
  | { type: "speed.preferred.toggle"; preferred?: number }
  | { type: "seek.relative"; seconds: number }
  | { type: "overlay.toggle" }
  | { type: "marker.set" }
  | { type: "marker.jump" }
  | { type: "audio.boost.increase"; step?: number }
  | { type: "audio.boost.decrease"; step?: number }
  | { type: "audio.boost.set"; value: number }
  | { type: "pitch.toggle" }
  | { type: "pip.toggle" }
  | { type: "silence.skip.toggle"; enabled?: boolean };

export interface ActionDefaults {
  speedStep: number;
  preferredSpeed: number;
}

export interface ActionHandlerCallbacks {
  onOverlayToggle?: () => void;
  onActionExecuted?: (action: MediaAction, targetController: MediaController | null) => void;
  onPiPResult?: (entered: boolean | null, targetController: MediaController) => void;
}

export class ActionHandler {
  private readonly selectionManager: SelectionManager;
  private readonly callbacks: ActionHandlerCallbacks;
  private defaults: ActionDefaults = {
    speedStep: DEFAULT_STEP,
    preferredSpeed: DEFAULT_PREFERRED_SPEED,
  };

  constructor(selectionManager: SelectionManager, callbacks: ActionHandlerCallbacks = {}) {
    this.selectionManager = selectionManager;
    this.callbacks = callbacks;
  }

  setDefaults(defaults: Partial<ActionDefaults>): void {
    if (typeof defaults.speedStep === "number" && Number.isFinite(defaults.speedStep)) {
      this.defaults.speedStep = defaults.speedStep;
    }
    if (typeof defaults.preferredSpeed === "number" && Number.isFinite(defaults.preferredSpeed)) {
      this.defaults.preferredSpeed = defaults.preferredSpeed;
    }
  }

  /**
   * Executes a normalized MediaAction. Returns true if handled.
   */
  execute(action: MediaAction): boolean {
    if (action.type === "overlay.toggle") {
      this.callbacks.onOverlayToggle?.();
      this.callbacks.onActionExecuted?.(action, null);
      return true;
    }

    const controller = this.selectionManager.getActiveController();
    if (!controller || controller.destroyed) {
      return false;
    }

    switch (action.type) {
      case "speed.increase":
        controller.increaseRate(action.step ?? this.defaults.speedStep);
        break;
      case "speed.decrease":
        controller.decreaseRate(action.step ?? this.defaults.speedStep);
        break;
      case "speed.set":
        controller.setRate(action.value, "extension");
        break;
      case "speed.reset":
        controller.resetRate(action.target ?? NORMAL_SPEED);
        break;
      case "speed.preferred.toggle":
        controller.togglePreferredRate(action.preferred ?? this.defaults.preferredSpeed);
        break;
      case "seek.relative":
        controller.seekBy(action.seconds);
        break;
      case "marker.set":
        controller.setMarker();
        break;
      case "marker.jump":
        controller.jumpToMarker();
        break;
      case "audio.boost.increase":
        controller.increaseAudioGain(action.step ?? 0.2);
        break;
      case "audio.boost.decrease":
        controller.decreaseAudioGain(action.step ?? 0.2);
        break;
      case "audio.boost.set":
        controller.setAudioGain(action.value);
        break;
      case "pitch.toggle":
        controller.togglePitch();
        break;
      case "pip.toggle": {
        const wasInPiP =
          typeof document !== "undefined" && document.pictureInPictureElement === controller.media;
        controller
          .togglePictureInPicture()
          .then((entered) => {
            if (entered) {
              this.callbacks.onPiPResult?.(true, controller);
            } else if (wasInPiP) {
              this.callbacks.onPiPResult?.(false, controller);
            } else {
              this.callbacks.onPiPResult?.(null, controller);
            }
          })
          .catch(() => {
            this.callbacks.onPiPResult?.(null, controller);
          });
        break;
      }
      case "silence.skip.toggle":
        controller.toggleSilenceSkip(action.enabled);
        break;
      default:
        return false;
    }

    this.callbacks.onActionExecuted?.(action, controller);
    return true;
  }
}
