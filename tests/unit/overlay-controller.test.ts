import { describe, it, expect, vi, beforeEach } from "vitest";
import { VelocityControllerElement } from "@/ui/overlay/velocity-controller";
import { MediaController } from "@/core/media-controller";
import { DragHandler } from "@/ui/overlay/drag-handler";
import { FullscreenObserver } from "@/observers/fullscreen-observer";

describe("Overlay UI & VelocityControllerElement", () => {
  let video: HTMLVideoElement;
  let container: HTMLDivElement;
  let controller: MediaController;

  beforeEach(() => {
    container = document.createElement("div");
    Object.defineProperty(container, "getBoundingClientRect", {
      value: () => ({ left: 0, top: 0, width: 800, height: 450 }),
      configurable: true,
    });
    document.body.appendChild(container);

    video = document.createElement("video");
    Object.defineProperty(video, "duration", { value: 120, writable: true, configurable: true });
    container.appendChild(video);

    controller = new MediaController(video, 1.0);
  });

  it("instantiates custom element and attaches controller", () => {
    const overlay = new VelocityControllerElement();
    container.appendChild(overlay);

    overlay.attachController(controller, container, { xRatio: 0.05, yRatio: 0.1 });
    expect(overlay.style.left).toBe("40px"); // 0.05 * 800
    expect(overlay.style.top).toBe("45px"); // 0.1 * 450
    expect(overlay.style.getPropertyValue("--velocity-left")).toBe("40px");
    expect(overlay.style.getPropertyValue("--velocity-top")).toBe("45px");

    overlay.destroy();
  });

  it("updates rate display when controller rate changes", () => {
    const overlay = new VelocityControllerElement();
    container.appendChild(overlay);
    overlay.attachController(controller, container);

    overlay.updateRateDisplay(2.2);
    // @ts-expect-error - testing internal rateBadge textContent
    expect(overlay.rateBadge.textContent).toBe("2.20");

    controller.setRate(2.0);
    overlay.updateRateDisplay(controller.desiredRate);
    // @ts-expect-error - testing internal rateBadge textContent
    expect(overlay.rateBadge.textContent).toBe("2.00");
    overlay.destroy();
  });

  it("renders rate badge on the left followed by controls on the right", () => {
    const overlay = new VelocityControllerElement();
    container.appendChild(overlay);
    overlay.attachController(controller, container);

    // @ts-expect-error - internal pillElem inspection
    const pill = overlay.pillElem as HTMLDivElement;
    expect(pill.id).toBe("controller");
    expect(pill.children.length).toBe(2);

    // Child 0 is rateBadge (.draggable)
    expect(pill.children[0].className).toContain("draggable");
    // Child 1 is controlsGroup (#controls)
    expect(pill.children[1].id).toBe("controls");

    const buttons = pill.children[1].querySelectorAll("button");
    const actions = Array.from(buttons).map((b) => b.getAttribute("data-action"));
    expect(actions).toEqual(["rewind", "slower", "faster", "advance", "close"]);

    overlay.destroy();
  });

  it("resets rate on rateBadge double-click", () => {
    const overlay = new VelocityControllerElement();
    container.appendChild(overlay);
    controller.setRate(2.5);
    overlay.attachController(controller, container);

    expect(controller.desiredRate).toBe(2.5);

    // @ts-expect-error - internal rateBadge
    overlay.rateBadge.dispatchEvent(new MouseEvent("dblclick", { bubbles: true }));
    expect(controller.desiredRate).toBe(1.0);

    overlay.destroy();
  });

  it("adjusts speed on mouse wheel event after hover dwell gate", () => {
    const overlay = new VelocityControllerElement();
    container.appendChild(overlay);
    controller.setRate(1.0);
    overlay.attachController(controller, container);

    // @ts-expect-error - internal pillElem
    const pill = overlay.pillElem as HTMLDivElement;

    // Enter hover
    pill.dispatchEvent(new MouseEvent("mouseenter"));
    // @ts-expect-error - simulate dwell timestamp
    overlay.hoverStart = performance.now() - 400; // > 300ms

    // Wheel up: increases speed
    pill.dispatchEvent(
      new WheelEvent("wheel", {
        deltaY: -100,
        deltaMode: WheelEvent.DOM_DELTA_PIXEL,
        bubbles: true,
        cancelable: true,
      })
    );
    expect(controller.desiredRate).toBe(1.1);

    // Immediate rapid wheel down is throttled to prevent runaway rates
    pill.dispatchEvent(
      new WheelEvent("wheel", {
        deltaY: 100,
        deltaMode: WheelEvent.DOM_DELTA_PIXEL,
        bubbles: true,
        cancelable: true,
      })
    );
    expect(controller.desiredRate).toBe(1.1); // Unchanged due to 120ms cooldown

    // Wheel down after cooldown window expires
    // @ts-expect-error - simulate throttle elapsed
    overlay.lastWheelStep = performance.now() - 200;
    pill.dispatchEvent(
      new WheelEvent("wheel", {
        deltaY: 100,
        deltaMode: WheelEvent.DOM_DELTA_PIXEL,
        bubbles: true,
        cancelable: true,
      })
    );
    expect(controller.desiredRate).toBe(1.0);
    overlay.destroy();
  });

  it("handles overlay visibility toggling", () => {
    const overlay = new VelocityControllerElement();
    container.appendChild(overlay);

    overlay.setVisible(false);
    expect(overlay.getAttribute("data-hidden")).toBe("true");

    overlay.setVisible(true);
    expect(overlay.hasAttribute("data-hidden")).toBe(false);

    overlay.destroy();
  });

  it("persists position to storage on drag end", () => {
    const overlay = new VelocityControllerElement();
    container.appendChild(overlay);
    overlay.attachController(controller, container, { xRatio: 0.1, yRatio: 0.1 });

    const saveSpy = vi.fn();
    window.addEventListener("velocity:storage:save-position", saveSpy);

    // @ts-expect-error - internal pillElem
    const pill = overlay.pillElem as HTMLDivElement;
    pill.dispatchEvent(new MouseEvent("pointerdown", { button: 0, clientX: 40, clientY: 45, bubbles: true, composed: true }));
    pill.dispatchEvent(new MouseEvent("pointermove", { clientX: 240, clientY: 135, bubbles: true, composed: true }));
    pill.dispatchEvent(new MouseEvent("pointerup", { clientX: 240, clientY: 135, bubbles: true, composed: true }));

    expect(saveSpy).toHaveBeenCalledTimes(1);
    const detail = saveSpy.mock.calls[0][0].detail;
    expect(detail.xRatio).toBeCloseTo(0.25);
    expect(detail.yRatio).toBeCloseTo(0.2);
    expect(overlay.style.left).toBe("200px");
    expect(overlay.style.top).toBe("90px");

    window.removeEventListener("velocity:storage:save-position", saveSpy);
    overlay.destroy();
  });

  it("applies a saved position to an existing overlay", () => {
    const overlay = new VelocityControllerElement();
    container.appendChild(overlay);
    overlay.attachController(controller, container, { xRatio: 0.1, yRatio: 0.1 });

    overlay.setPosition({ xRatio: 0.5, yRatio: 0.4 });
    expect(overlay.style.left).toBe("400px");
    expect(overlay.style.top).toBe("180px");

    overlay.destroy();
  });

  it("ends drag when pointerup lands outside the overlay", () => {
    const overlay = new VelocityControllerElement();
    container.appendChild(overlay);
    overlay.attachController(controller, container, { xRatio: 0.1, yRatio: 0.1 });

    const saveSpy = vi.fn();
    window.addEventListener("velocity:storage:save-position", saveSpy);

    // @ts-expect-error - internal pillElem
    const pill = overlay.pillElem as HTMLDivElement;
    pill.dispatchEvent(new MouseEvent("pointerdown", { button: 0, clientX: 40, clientY: 45, bubbles: true, composed: true }));
    window.dispatchEvent(new MouseEvent("pointermove", { clientX: 240, clientY: 135, bubbles: true }));
    window.dispatchEvent(new MouseEvent("pointerup", { clientX: 240, clientY: 135, bubbles: true }));

    expect(saveSpy).toHaveBeenCalledTimes(1);
    expect(pill.classList.contains("dragging")).toBe(false);

    window.removeEventListener("velocity:storage:save-position", saveSpy);
    overlay.destroy();
  });

  it("does not start a drag on a zero-size container", () => {
    const zero = document.createElement("div");
    Object.defineProperty(zero, "getBoundingClientRect", {
      value: () => ({ left: 0, top: 0, width: 0, height: 0 }),
      configurable: true,
    });

    const overlay = new VelocityControllerElement();
    zero.appendChild(overlay);
    overlay.attachController(controller, zero, { xRatio: 0.1, yRatio: 0.1 });

    const saveSpy = vi.fn();
    window.addEventListener("velocity:storage:save-position", saveSpy);

    // @ts-expect-error - internal pillElem
    const pill = overlay.pillElem as HTMLDivElement;
    pill.dispatchEvent(new MouseEvent("pointerdown", { button: 0, clientX: 10, clientY: 10, bubbles: true, composed: true }));
    window.dispatchEvent(new MouseEvent("pointermove", { clientX: 100, clientY: 100, bubbles: true }));
    window.dispatchEvent(new MouseEvent("pointerup", { clientX: 100, clientY: 100, bubbles: true }));

    expect(saveSpy).not.toHaveBeenCalled();
    expect(overlay.style.left).not.toContain("NaN");
    expect(overlay.style.left).toBe("0px");
    expect(overlay.style.top).toBe("0px");

    window.removeEventListener("velocity:storage:save-position", saveSpy);
    overlay.destroy();
  });

  it("pins default top-left anchor below fullscreen header chrome", () => {
    const fsContainer = document.createElement("div");
    Object.defineProperty(fsContainer, "getBoundingClientRect", {
      value: () => ({ left: 0, top: 0, width: 1920, height: 1080 }),
      configurable: true,
    });
    document.body.appendChild(fsContainer);

    const origFs = Object.getOwnPropertyDescriptor(document, "fullscreenElement");
    Object.defineProperty(document, "fullscreenElement", {
      value: fsContainer,
      configurable: true,
    });

    const overlay = new VelocityControllerElement();
    fsContainer.appendChild(overlay);
    overlay.attachController(controller, fsContainer, { xRatio: 0.02, yRatio: 0.02 });

    expect(overlay.style.left).toBe("38px"); // 0.02 * 1920
    expect(overlay.style.top).toBe("72px"); // clamped below fullscreen title bar

    // Custom dragged position outside default corner is respected verbatim
    overlay.setPosition({ xRatio: 0.2, yRatio: 0.1 });
    expect(overlay.style.left).toBe("384px");
    expect(overlay.style.top).toBe("108px");

    if (origFs) {
      Object.defineProperty(document, "fullscreenElement", origFs);
    } else {
      Object.defineProperty(document, "fullscreenElement", { value: null, configurable: true });
    }
    overlay.destroy();
    fsContainer.remove();
  });

  it("applies safe top clearance for full-viewport iframe players even without fullscreenElement", () => {
    const origW = window.innerWidth;
    const origH = window.innerHeight;
    Object.defineProperty(window, "innerWidth", { value: 1920, configurable: true });
    Object.defineProperty(window, "innerHeight", { value: 1080, configurable: true });

    const vpContainer = document.createElement("div");
    Object.defineProperty(vpContainer, "getBoundingClientRect", {
      value: () => ({ left: 0, top: 0, width: 1920, height: 1080 }),
      configurable: true,
    });
    document.body.appendChild(vpContainer);

    const overlay = new VelocityControllerElement();
    vpContainer.appendChild(overlay);
    overlay.attachController(controller, vpContainer, { xRatio: 0.02, yRatio: 0.02 });

    expect(overlay.style.left).toBe("38px");
    expect(overlay.style.top).toBe("72px");

    Object.defineProperty(window, "innerWidth", { value: origW, configurable: true });
    Object.defineProperty(window, "innerHeight", { value: origH, configurable: true });
    overlay.destroy();
    vpContainer.remove();
  });

  it("applies safe top clearance for non-fullscreen players at default corner", () => {
    const overlay = new VelocityControllerElement();
    container.appendChild(overlay);
    // container is 800x450; 0.02 ratio would be (16, 9) without safe clearance
    overlay.attachController(controller, container, { xRatio: 0.02, yRatio: 0.02 });

    expect(overlay.style.left).toBe("16px");
    expect(overlay.style.top).toBe("52px");

    // Dragged position outside default corner is respected verbatim
    overlay.setPosition({ xRatio: 0.1, yRatio: 0.1 });
    expect(overlay.style.left).toBe("80px");
    expect(overlay.style.top).toBe("45px");

    overlay.destroy();
  });

  it("does not apply non-fullscreen safe top offset to compact players under 240px tall", () => {
    const compact = document.createElement("div");
    Object.defineProperty(compact, "getBoundingClientRect", {
      value: () => ({ left: 0, top: 0, width: 320, height: 180 }),
      configurable: true,
    });
    document.body.appendChild(compact);

    const overlay = new VelocityControllerElement();
    compact.appendChild(overlay);
    overlay.attachController(controller, compact, { xRatio: 0.02, yRatio: 0.02 });

    expect(overlay.style.left).toBe("6px");
    expect(overlay.style.top).toBe("4px");

    overlay.destroy();
    compact.remove();
  });

  it("clamps overlay coordinates inside container bounds using pill dimensions", () => {
    const overlay = new VelocityControllerElement();
    container.appendChild(overlay);
    // @ts-expect-error - internal pillElem mock
    Object.defineProperty(overlay.pillElem, "getBoundingClientRect", {
      value: () => ({ left: 0, top: 0, width: 60, height: 32 }),
      configurable: true,
    });

    overlay.attachController(controller, container, { xRatio: 0.95, yRatio: 0.95 });
    expect(overlay.style.left).toBe("740px"); // 800 - 60
    expect(overlay.style.top).toBe("418px"); // 450 - 32

    overlay.destroy();
  });

  it("applies opacity, custom CSS, step sizes, tooltips, and onDismiss callback", () => {
    const overlay = new VelocityControllerElement();
    const onDismiss = vi.fn();
    container.appendChild(overlay);
    overlay.attachController(controller, container);
    overlay.applyConfig({
      opacity: 0.45,
      customCss: "#controller { border-radius: 6px; }",
      speedStep: 0.25,
      rewindSeconds: 5,
      advanceSeconds: 15,
      shortcutHints: { rewind: "Q", slower: "A", faster: "D", advance: "E", reset: "R", toggle: "V" },
      onDismiss,
    });

    expect(overlay.style.getPropertyValue("--velocity-idle-opacity")).toBe("0.45");
    // @ts-expect-error - internal customStyleElem inspection
    expect(overlay.customStyleElem.textContent).toContain("border-radius: 6px");
    // @ts-expect-error - internal button inspection
    expect(overlay.rewindBtn.title).toContain("Rewind 5s (Q)");
    // @ts-expect-error - internal button inspection
    expect(overlay.slowerBtn.title).toContain("−0.25× (A)");

    // Clicking inside the SVG child triggers the button action via closest("[data-action]")
    // @ts-expect-error - internal button inspection
    const fasterSvg = overlay.fasterBtn.querySelector("svg")!;
    fasterSvg.dispatchEvent(new MouseEvent("click", { bubbles: true, cancelable: true }));
    expect(controller.desiredRate).toBe(1.25);

    // Rate badge marks non-1.00 speeds as modified
    overlay.updateRateDisplay(1.25);
    // @ts-expect-error - internal rateBadge inspection
    expect(overlay.rateBadge.classList.contains("modified")).toBe(true);
    overlay.updateRateDisplay(1.0);
    // @ts-expect-error - internal rateBadge inspection
    expect(overlay.rateBadge.classList.contains("modified")).toBe(false);

    // Close button triggers onDismiss
    // @ts-expect-error - internal closeBtn inspection
    overlay.closeBtn.dispatchEvent(new MouseEvent("click", { bubbles: true, cancelable: true }));
    expect(overlay.getAttribute("data-hidden")).toBe("true");
    expect(onDismiss).toHaveBeenCalledTimes(1);

    overlay.destroy();
  });
});

describe("DragHandler", () => {
  it("initializes with bounded normalized coordinates", () => {
    const elem = document.createElement("div");
    const container = document.createElement("div");

    const drag = new DragHandler(elem, () => container, { xRatio: 0.1, yRatio: 0.2 });
    expect(drag.getPosition()).toEqual({ xRatio: 0.1, yRatio: 0.2 });

    // Extreme bounds are clamped to max 0.95
    drag.setPosition({ xRatio: 1.5, yRatio: -0.5 });
    expect(drag.getPosition()).toEqual({ xRatio: 0.95, yRatio: 0 });

    drag.destroy();
  });
});

describe("FullscreenObserver", () => {
  it("triggers callback on document fullscreen events", () => {
    const callback = vi.fn();
    const observer = new FullscreenObserver(callback);

    document.dispatchEvent(new Event("fullscreenchange"));
    expect(callback).toHaveBeenCalledWith(false, null);

    observer.destroy();
    document.dispatchEvent(new Event("fullscreenchange"));
    expect(callback).toHaveBeenCalledTimes(1);
  });
});
