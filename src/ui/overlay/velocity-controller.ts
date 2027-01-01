import { MediaController } from "../../core/media-controller";
import {
  DEFAULT_ADVANCE_SECONDS,
  DEFAULT_REWIND_SECONDS,
  DEFAULT_STEP,
  formatRate,
  NORMAL_SPEED,
} from "../../core/constants";
import { clamp } from "../../utils/clamp";
import { DragHandler, DragPosition } from "./drag-handler";

const FULLSCREEN_SAFE_TOP_PX = 72;
const FULLSCREEN_SAFE_LEFT_PX = 16;
const PLAYER_SAFE_TOP_PX = 52;
const PLAYER_SAFE_LEFT_PX = 16;
const PLAYER_SAFE_MIN_HEIGHT_PX = 240;
const DEFAULT_CORNER_THRESHOLD = 0.05;

export interface OverlayConfig {
  opacity?: number;
  customCss?: string;
  speedStep?: number;
  rewindSeconds?: number;
  advanceSeconds?: number;
  shortcutHints?: {
    rewind?: string;
    slower?: string;
    faster?: string;
    advance?: string;
    reset?: string;
    toggle?: string;
  };
  onDismiss?: () => void;
}

const OVERLAY_STYLE = `
:host {
  all: initial !important;
  display: block !important;
  position: absolute !important;
  top: var(--velocity-top, 0px) !important;
  left: var(--velocity-left, 0px) !important;
  right: auto !important;
  bottom: auto !important;
  margin: 0 !important;
  transform: none !important;
  z-index: 2147483647 !important;
  font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif !important;
  font-size: 13px !important;
  line-height: 1.4 !important;
  user-select: none !important;
  -webkit-user-select: none !important;
  pointer-events: auto !important;
  touch-action: none !important;
}

:host([data-hidden="true"]) {
  display: none !important;
}

#controller {
  display: inline-flex;
  align-items: center;
  position: relative;
  top: 0;
  left: 0;
  margin: 0;
  background: rgba(10, 12, 16, 0.84);
  backdrop-filter: blur(10px);
  -webkit-backdrop-filter: blur(10px);
  border: 1px solid rgba(255, 255, 255, 0.14);
  color: #f8fafc;
  border-radius: 999px;
  padding: 4px 8px;
  cursor: default;
  white-space: nowrap;
  opacity: var(--velocity-idle-opacity, 0.55);
  box-sizing: border-box;
  transition: opacity 0.2s ease, border-color 0.2s ease, box-shadow 0.2s ease;
  box-shadow: 0 2px 12px rgba(0, 0, 0, 0.45);
}

#controller:hover,
#controller:focus-within,
#controller.expanded,
#controller.dragging,
#controller.active-feedback {
  opacity: 0.94 !important;
  border-color: rgba(255, 255, 255, 0.22);
  box-shadow: 0 4px 16px rgba(0, 0, 0, 0.55);
}

#controller.dragging {
  cursor: grabbing;
}

.draggable {
  cursor: grab;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  min-width: 3.2em;
  height: 22px;
  text-align: center;
  vertical-align: middle;
  box-sizing: border-box;
  touch-action: none;
  font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif;
  font-size: 12.5px;
  font-weight: 700;
  font-variant-numeric: tabular-nums;
  color: #f8fafc;
  padding: 0 3px;
  transition: color 0.18s ease, text-shadow 0.18s ease;
}

.draggable::after {
  content: "×";
  font-size: 11px;
  font-weight: 600;
  opacity: 0.55;
  margin-left: 1px;
}

.draggable.modified {
  color: #7dd3fc;
}

.draggable:active {
  cursor: grabbing;
}

#controls {
  display: inline-flex;
  vertical-align: middle;
  align-items: center;
  gap: 2px;
  max-width: 0;
  opacity: 0;
  overflow: hidden;
  pointer-events: none;
  margin-left: 0;
  transition: max-width 0.22s cubic-bezier(0.16, 1, 0.3, 1), opacity 0.16s ease, margin-left 0.22s cubic-bezier(0.16, 1, 0.3, 1);
}

#controller:hover #controls,
#controller:focus-within #controls,
#controller.expanded #controls,
#controller.dragging #controls {
  max-width: 180px;
  opacity: 1;
  pointer-events: auto;
  margin-left: 5px;
}

.ctrl-divider {
  width: 1px;
  height: 14px;
  background: rgba(255, 255, 255, 0.16);
  margin: 0 3px;
  flex-shrink: 0;
}

button.ctrl-btn {
  opacity: 0.86;
  cursor: pointer;
  color: #e2e8f0;
  background: transparent;
  font-weight: 600;
  border-radius: 999px;
  width: 22px;
  height: 22px;
  padding: 0;
  border: 0;
  margin: 0;
  transition: background 0.15s ease, color 0.15s ease, opacity 0.15s ease, transform 0.1s ease;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  box-sizing: border-box;
  flex-shrink: 0;
}

button.ctrl-btn svg {
  width: 13px;
  height: 13px;
  pointer-events: none;
}

button.ctrl-btn:focus {
  outline: 0;
}

button.ctrl-btn:focus-visible {
  outline: 2px solid #38e1ff;
  outline-offset: 1px;
  opacity: 1;
}

button.ctrl-btn:hover {
  opacity: 1;
  background: rgba(255, 255, 255, 0.14);
  color: #ffffff;
}

button.ctrl-btn:active {
  background: rgba(56, 225, 255, 0.28);
  color: #ffffff;
  transform: scale(0.92);
}

button.ctrl-btn.rw {
  color: #cbd5e1;
  opacity: 0.78;
}

button.ctrl-btn.rw:hover {
  opacity: 1;
  color: #ffffff;
}

button.ctrl-btn.close-btn {
  color: #94a3b8;
  opacity: 0.72;
}

button.ctrl-btn.close-btn svg {
  width: 12px;
  height: 12px;
}

button.ctrl-btn.close-btn:hover {
  background: rgba(239, 68, 68, 0.85);
  color: #ffffff;
  opacity: 1;
}

.rate-badge.highlight {
  color: #38e1ff !important;
  text-shadow: 0 0 8px rgba(56, 225, 255, 0.75) !important;
}
`;

function createSvgIcon(paths: string[], viewBox = "0 0 24 24", strokeWidth = "2.2"): SVGSVGElement {
  const ns = "http://www.w3.org/2000/svg";
  const svg = document.createElementNS(ns, "svg");
  svg.setAttribute("viewBox", viewBox);
  svg.setAttribute("fill", "none");
  svg.setAttribute("stroke", "currentColor");
  svg.setAttribute("stroke-width", strokeWidth);
  svg.setAttribute("stroke-linecap", "round");
  svg.setAttribute("stroke-linejoin", "round");
  svg.setAttribute("aria-hidden", "true");

  for (const d of paths) {
    const path = document.createElementNS(ns, "path");
    path.setAttribute("d", d);
    svg.appendChild(path);
  }
  return svg;
}

export class VelocityControllerElement extends HTMLElement {
  private readonly shadow: ShadowRoot;
  private customStyleElem!: HTMLStyleElement;
  private pillElem!: HTMLDivElement;
  private rateBadge!: HTMLSpanElement;
  private controlsGroup!: HTMLSpanElement;
  private rewindBtn!: HTMLButtonElement;
  private slowerBtn!: HTMLButtonElement;
  private fasterBtn!: HTMLButtonElement;
  private advanceBtn!: HTMLButtonElement;
  private closeBtn!: HTMLButtonElement;
  private dragHandler: DragHandler | null = null;
  private controller: MediaController | null = null;
  private resizeObserver: ResizeObserver | null = null;
  private currentPosition: DragPosition = { xRatio: 0.02, yRatio: 0.02 };
  private container: HTMLElement | null = null;
  private highlightTimer: number | null = null;
  private feedbackTimer: number | null = null;
  private hoverStart = 0;
  private lastWheelStep = 0;
  private isDragging = false;
  private speedStep = DEFAULT_STEP;
  private rewindSeconds = DEFAULT_REWIND_SECONDS;
  private advanceSeconds = DEFAULT_ADVANCE_SECONDS;
  private shortcutHints: NonNullable<OverlayConfig["shortcutHints"]> = {
    rewind: "Z",
    slower: "S",
    faster: "D",
    advance: "X",
    reset: "R",
    toggle: "V",
  };
  private onDismissCallback?: () => void;

  constructor() {
    super();
    this.shadow = this.attachShadow({ mode: "closed" });
    this.applyPositionPx(0, 0);
    this.render();
  }

  private render(): void {
    const style = document.createElement("style");
    style.textContent = OVERLAY_STYLE;

    this.customStyleElem = document.createElement("style");
    this.customStyleElem.id = "velocity-custom-css";

    this.pillElem = document.createElement("div");
    this.pillElem.id = "controller";
    this.pillElem.className = "velocity-controller";

    // Draggable rate badge on the left
    this.rateBadge = document.createElement("span");
    this.rateBadge.className = "draggable rate-badge";
    this.rateBadge.setAttribute("data-action", "drag");
    this.rateBadge.textContent = "1.00";

    // Controls group expanding smoothly to the right on hover / focus-within
    this.controlsGroup = document.createElement("span");
    this.controlsGroup.id = "controls";
    this.controlsGroup.className = "controls-group";

    this.rewindBtn = document.createElement("button");
    this.rewindBtn.type = "button";
    this.rewindBtn.className = "ctrl-btn rw";
    this.rewindBtn.setAttribute("data-action", "rewind");
    this.rewindBtn.appendChild(createSvgIcon(["M11 17l-5-5 5-5", "M18 17l-5-5 5-5"], "0 0 24 24", "2.1"));

    this.slowerBtn = document.createElement("button");
    this.slowerBtn.type = "button";
    this.slowerBtn.className = "ctrl-btn";
    this.slowerBtn.setAttribute("data-action", "slower");
    this.slowerBtn.appendChild(createSvgIcon(["M5 12h14"], "0 0 24 24", "2.4"));

    this.fasterBtn = document.createElement("button");
    this.fasterBtn.type = "button";
    this.fasterBtn.className = "ctrl-btn";
    this.fasterBtn.setAttribute("data-action", "faster");
    this.fasterBtn.appendChild(createSvgIcon(["M12 5v14", "M5 12h14"], "0 0 24 24", "2.4"));

    this.advanceBtn = document.createElement("button");
    this.advanceBtn.type = "button";
    this.advanceBtn.className = "ctrl-btn rw";
    this.advanceBtn.setAttribute("data-action", "advance");
    this.advanceBtn.appendChild(createSvgIcon(["M13 17l5-5-5-5", "M6 17l5-5-5-5"], "0 0 24 24", "2.1"));

    const divider = document.createElement("span");
    divider.className = "ctrl-divider";
    divider.setAttribute("aria-hidden", "true");

    this.closeBtn = document.createElement("button");
    this.closeBtn.type = "button";
    this.closeBtn.className = "ctrl-btn close-btn";
    this.closeBtn.setAttribute("data-action", "close");
    this.closeBtn.appendChild(createSvgIcon(["M18 6L6 18", "M6 6l12 12"], "0 0 24 24", "2.2"));

    this.controlsGroup.appendChild(this.rewindBtn);
    this.controlsGroup.appendChild(this.slowerBtn);
    this.controlsGroup.appendChild(this.fasterBtn);
    this.controlsGroup.appendChild(this.advanceBtn);
    this.controlsGroup.appendChild(divider);
    this.controlsGroup.appendChild(this.closeBtn);

    // Speed badge first, then controls group
    this.pillElem.appendChild(this.rateBadge);
    this.pillElem.appendChild(this.controlsGroup);

    this.shadow.appendChild(style);
    this.shadow.appendChild(this.customStyleElem);
    this.shadow.appendChild(this.pillElem);

    this.refreshTooltips();
    this.setupInteractions();
  }

  private refreshTooltips(): void {
    const h = this.shortcutHints;
    const hintSuffix = (key?: string) => (key ? ` (${key})` : "");

    const resetLabel = h.reset ? `double-click or ${h.reset} to reset` : "double-click to reset";
    this.rateBadge.title = `Speed — drag to move, ${resetLabel}`;
    this.rateBadge.setAttribute("aria-label", `Playback speed. ${resetLabel} to 1.00`);

    this.rewindBtn.title = `Rewind ${this.rewindSeconds}s${hintSuffix(h.rewind)}`;
    this.rewindBtn.setAttribute("aria-label", `Rewind ${this.rewindSeconds} seconds`);

    this.slowerBtn.title = `Slow down −${this.speedStep.toFixed(2)}×${hintSuffix(h.slower)}`;
    this.slowerBtn.setAttribute("aria-label", "Decrease playback speed");

    this.fasterBtn.title = `Speed up +${this.speedStep.toFixed(2)}×${hintSuffix(h.faster)}`;
    this.fasterBtn.setAttribute("aria-label", "Increase playback speed");

    this.advanceBtn.title = `Advance ${this.advanceSeconds}s${hintSuffix(h.advance)}`;
    this.advanceBtn.setAttribute("aria-label", `Advance ${this.advanceSeconds} seconds`);

    this.closeBtn.title = `Hide overlay${hintSuffix(h.toggle)}`;
    this.closeBtn.setAttribute("aria-label", `Hide controller${hintSuffix(h.toggle)}`);
  }

  private setupInteractions(): void {
    // 1. Button click actions and bubbling prevention
    this.pillElem.addEventListener("click", (e: MouseEvent) => {
      e.stopPropagation();
      const target = e.target as Element | null;
      if (!target || !this.controller) return;

      const actionEl = target.closest?.("[data-action]");
      const action = actionEl?.getAttribute("data-action");
      if (!action || action === "drag") return;

      e.preventDefault();

      switch (action) {
        case "rewind":
          this.controller.seekBy(-this.rewindSeconds);
          break;
        case "slower":
          this.controller.decreaseRate(this.speedStep);
          break;
        case "faster":
          this.controller.increaseRate(this.speedStep);
          break;
        case "advance":
          this.controller.seekBy(this.advanceSeconds);
          break;
        case "close":
          this.setVisible(false);
          this.onDismissCallback?.();
          break;
      }
    });

    this.pillElem.addEventListener("mousedown", (e: MouseEvent) => {
      e.stopPropagation();
    });

    // 2. Double-click on speed indicator resets speed to 1.00
    this.rateBadge.addEventListener("dblclick", (e: MouseEvent) => {
      e.stopPropagation();
      e.preventDefault();
      this.controller?.resetRate();
    });

    // 3. Mouse wheel speed adjustment with hover dwell gate & trackpad filtering
    const HOVER_DWELL_MS = 300;
    const TOUCHPAD_THRESHOLD = 50;
    const WHEEL_THROTTLE_MS = 120;

    this.pillElem.addEventListener("mouseenter", () => {
      this.hoverStart = performance.now();
    });

    this.pillElem.addEventListener("mouseleave", () => {
      this.hoverStart = 0;
    });

    this.pillElem.addEventListener(
      "wheel",
      (e: WheelEvent) => {
        // Ignore pinch zoom
        if (e.ctrlKey) return;

        // Reject wheel events before hover dwell threshold is reached
        if (performance.now() - this.hoverStart < HOVER_DWELL_MS) return;

        // Filter out tiny trackpad scrolling
        if (
          e.deltaMode === WheelEvent.DOM_DELTA_PIXEL &&
          Math.abs(e.deltaY) < TOUCHPAD_THRESHOLD
        ) {
          return;
        }

        // Throttle wheel stepping to prevent runaway rates from momentum scrolling
        const now = performance.now();
        if (now - this.lastWheelStep < WHEEL_THROTTLE_MS) {
          e.preventDefault();
          e.stopPropagation();
          return;
        }
        this.lastWheelStep = now;

        e.preventDefault();
        e.stopPropagation();

        if (!this.controller) return;

        if (e.deltaY < 0) {
          this.controller.increaseRate(this.speedStep);
        } else {
          this.controller.decreaseRate(this.speedStep);
        }
      },
      { passive: false }
    );
  }

  /**
   * Applies live user settings (opacity, custom CSS, step sizes, shortcut tooltips, dismiss hook).
   */
  applyConfig(config: OverlayConfig): void {
    if (typeof config.opacity === "number" && Number.isFinite(config.opacity)) {
      const clamped = clamp(config.opacity, 0.1, 1.0);
      this.style.setProperty("--velocity-idle-opacity", String(clamped));
    }
    if (typeof config.customCss === "string") {
      this.customStyleElem.textContent = config.customCss.slice(0, 10000);
    }
    if (typeof config.speedStep === "number" && Number.isFinite(config.speedStep)) {
      this.speedStep = clamp(config.speedStep, 0.01, 5.0);
    }
    if (typeof config.rewindSeconds === "number" && Number.isFinite(config.rewindSeconds)) {
      this.rewindSeconds = Math.max(1, Math.round(config.rewindSeconds));
    }
    if (typeof config.advanceSeconds === "number" && Number.isFinite(config.advanceSeconds)) {
      this.advanceSeconds = Math.max(1, Math.round(config.advanceSeconds));
    }
    if (config.shortcutHints) {
      this.shortcutHints = { ...this.shortcutHints, ...config.shortcutHints };
    }
    if (config.onDismiss) {
      this.onDismissCallback = config.onDismiss;
    }
    this.refreshTooltips();
  }

  /**
   * Connects this overlay element to a target MediaController and parent container.
   */
  attachController(
    controller: MediaController,
    container: HTMLElement,
    initialPos: DragPosition = { xRatio: 0.02, yRatio: 0.02 }
  ): void {
    this.controller = controller;
    this.currentPosition = initialPos;
    this.container = container;

    this.updateRateDisplay(controller.desiredRate);

    // Setup drag handling
    this.dragHandler?.destroy();
    this.dragHandler = new DragHandler(
      this.pillElem,
      () => this.resolveContainer(),
      initialPos,
      {
        onDragStart: () => {
          this.isDragging = true;
          this.pillElem.classList.add("dragging");
        },
        onDrag: (pos) => {
          this.currentPosition = pos;
          this.updatePositionStyles();
        },
        onDragEnd: (pos) => {
          this.isDragging = false;
          this.pillElem.classList.remove("dragging");
          this.currentPosition = pos;
          this.updatePositionStyles();
          window.dispatchEvent(
            new CustomEvent("velocity:storage:save-position", { detail: pos })
          );
        },
      }
    );

    // Initial position update
    this.updatePositionStyles();

    // Setup ResizeObserver on container to adjust positioning on resize
    try {
      this.resizeObserver?.disconnect();
      this.resizeObserver = new ResizeObserver(() => {
        this.updatePositionStyles();
      });
      this.resizeObserver.observe(container);
    } catch {
      // Safe fallback if ResizeObserver is not available
    }
  }

  updateRateDisplay(rate: number): void {
    if (this.rateBadge) {
      this.rateBadge.textContent = formatRate(rate);
      this.rateBadge.classList.toggle("modified", Math.abs(rate - NORMAL_SPEED) >= 0.01);

      // Briefly highlight rate change and elevate pill opacity for clear feedback
      this.rateBadge.classList.add("highlight");
      this.pillElem?.classList.add("active-feedback");
      clearTimeout(this.highlightTimer ?? undefined);
      clearTimeout(this.feedbackTimer ?? undefined);
      this.highlightTimer = window.setTimeout(() => {
        this.rateBadge.classList.remove("highlight");
      }, 500);
      this.feedbackTimer = window.setTimeout(() => {
        this.pillElem?.classList.remove("active-feedback");
      }, 1200);
    }
  }

  private applyPositionPx(leftPx: number, topPx: number): void {
    const leftVal = `${leftPx}px`;
    const topVal = `${topPx}px`;
    // Custom properties drive :host !important rules so `all: initial !important` cannot override positioning
    this.style.setProperty("--velocity-left", leftVal);
    this.style.setProperty("--velocity-top", topVal);
    this.style.left = leftVal;
    this.style.top = topVal;
  }

  updatePositionStyles(): void {
    const container = this.resolveContainer();
    if (!container) return;
    const rect = container.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) {
      // Explicit top-left pin prevents flex/grid-centered parents from dropping :host in the middle
      this.applyPositionPx(0, 0);
      return;
    }

    let leftPx = Math.round(this.currentPosition.xRatio * rect.width);
    let topPx = Math.round(this.currentPosition.yRatio * rect.height);

    // Keep the default top-left anchor below player header/title chrome
    const isDefaultTopLeft =
      this.currentPosition.xRatio <= DEFAULT_CORNER_THRESHOLD &&
      this.currentPosition.yRatio <= DEFAULT_CORNER_THRESHOLD;
    if (isDefaultTopLeft && !this.isDragging) {
      if (this.isFullViewportContainer(container, rect)) {
        leftPx = Math.max(leftPx, FULLSCREEN_SAFE_LEFT_PX);
        topPx = Math.max(topPx, FULLSCREEN_SAFE_TOP_PX);
      } else if (rect.height >= PLAYER_SAFE_MIN_HEIGHT_PX) {
        leftPx = Math.max(leftPx, PLAYER_SAFE_LEFT_PX);
        topPx = Math.max(topPx, PLAYER_SAFE_TOP_PX);
      }
    }

    // Clamp inside container bounds so the pill never overflows off-edge
    const pillRect = this.pillElem?.getBoundingClientRect();
    if (pillRect && pillRect.width > 0 && pillRect.height > 0) {
      const maxLeft = Math.max(0, Math.round(rect.width - pillRect.width));
      const maxTop = Math.max(0, Math.round(rect.height - pillRect.height));
      leftPx = clamp(leftPx, 0, maxLeft);
      topPx = clamp(topPx, 0, maxTop);
    } else {
      leftPx = Math.max(0, leftPx);
      topPx = Math.max(0, topPx);
    }

    this.applyPositionPx(leftPx, topPx);
  }

  private isFullViewportContainer(container: HTMLElement, rect: DOMRectReadOnly | DOMRect): boolean {
    const doc = document as Document & { webkitFullscreenElement?: Element | null };
    const fsElem = doc.fullscreenElement ?? doc.webkitFullscreenElement ?? null;
    if (fsElem && (fsElem === container || fsElem.contains(container))) {
      return true;
    }
    return (
      rect.height >= 500 &&
      window.innerWidth > 0 &&
      window.innerHeight > 0 &&
      rect.width >= window.innerWidth * 0.95 &&
      rect.height >= window.innerHeight * 0.95
    );
  }

  setPosition(pos: DragPosition): void {
    this.currentPosition = pos;
    this.dragHandler?.setPosition(pos);
    this.updatePositionStyles();
  }

  private resolveContainer(): HTMLElement | null {
    const parent = this.parentElement;
    if (parent instanceof HTMLElement) {
      this.container = parent;
    }
    return this.container;
  }

  setVisible(visible: boolean): void {
    if (visible) {
      this.removeAttribute("data-hidden");
    } else {
      this.setAttribute("data-hidden", "true");
    }
  }

  destroy(): void {
    clearTimeout(this.highlightTimer ?? undefined);
    clearTimeout(this.feedbackTimer ?? undefined);
    this.dragHandler?.destroy();
    this.dragHandler = null;
    this.resizeObserver?.disconnect();
    this.resizeObserver = null;
    this.controller = null;
    this.container = null;
    this.remove();
  }
}

export function registerVelocityController(): void {
  const registry =
    typeof window !== "undefined"
      ? window.customElements
      : typeof customElements !== "undefined"
      ? customElements
      : null;
  if (registry && !registry.get("velocity-controller")) {
    registry.define("velocity-controller", VelocityControllerElement);
  }
}

registerVelocityController();
