import { isMediaElement } from "../utils/media";

export interface MediaObserverCallbacks {
  onMediaFound: (element: HTMLMediaElement) => void;
  onMediaRemoved?: (element: HTMLMediaElement) => void;
}

export class MediaObserver {
  private observer: MutationObserver | null = null;
  private readonly callbacks: MediaObserverCallbacks;
  private readonly observedRoots = new WeakSet<Node>();
  private isObserving = false;

  constructor(callbacks: MediaObserverCallbacks) {
    this.callbacks = callbacks;
  }

  /**
   * Scans existing media in root and attaches MutationObserver for newly added subtrees.
   */
  observe(root: Node = document): void {
    if (this.isObserving) return;
    this.isObserving = true;

    this.observer = new MutationObserver((records) => {
      for (const record of records) {
        for (let i = 0; i < record.addedNodes.length; i++) {
          const node = record.addedNodes[i];
          if (node.nodeType !== Node.ELEMENT_NODE && node.nodeType !== Node.DOCUMENT_FRAGMENT_NODE) {
            continue;
          }
          this.discoverMediaInSubtree(node);
        }

        if (this.callbacks.onMediaRemoved) {
          for (let i = 0; i < record.removedNodes.length; i++) {
            const node = record.removedNodes[i];
            if (node.nodeType !== Node.ELEMENT_NODE && node.nodeType !== Node.DOCUMENT_FRAGMENT_NODE) {
              continue;
            }
            this.handleRemovedSubtree(node);
          }
        }
      }
    });

    this.attachToRoot(root);
    this.discoverMediaInSubtree(root);
  }

  private attachToRoot(root: Node): void {
    if (!this.observer || this.observedRoots.has(root)) return;
    try {
      this.observer.observe(root, {
        childList: true,
        subtree: true,
      });
      this.observedRoots.add(root);
    } catch (err) {
      console.warn("[Velocity] MutationObserver failed to attach:", err);
    }
  }

  private discoverMediaInSubtree(node: Node): void {
    if (isMediaElement(node)) {
      this.callbacks.onMediaFound(node);
    }

    if (node instanceof Element && node.shadowRoot) {
      this.attachToRoot(node.shadowRoot);
      this.discoverMediaInSubtree(node.shadowRoot);
    }

    if (node instanceof Element && node.childElementCount === 0) {
      return;
    }

    if (node instanceof Element || node instanceof Document || node instanceof DocumentFragment) {
      const descendants = node.querySelectorAll("video, audio");
      for (let i = 0; i < descendants.length; i++) {
        const descendant = descendants[i];
        if (isMediaElement(descendant)) {
          this.callbacks.onMediaFound(descendant);
        }
      }

      // Inspect shadow hosts via TreeWalker without allocating a full NodeList on every mutation
      if (typeof document.createTreeWalker === "function") {
        const walker = document.createTreeWalker(node, NodeFilter.SHOW_ELEMENT);
        let current = walker.nextNode();
        while (current) {
          if (current instanceof Element && current.shadowRoot) {
            this.attachToRoot(current.shadowRoot);
            this.discoverMediaInSubtree(current.shadowRoot);
          }
          current = walker.nextNode();
        }
      }
    }
  }

  private handleRemovedSubtree(node: Node): void {
    if (isMediaElement(node)) {
      this.callbacks.onMediaRemoved?.(node);
    }

    if (node instanceof Element && node.shadowRoot) {
      this.handleRemovedSubtree(node.shadowRoot);
    }

    if (node instanceof Element && node.childElementCount === 0) {
      return;
    }

    if (node instanceof Element || node instanceof DocumentFragment) {
      const descendants = node.querySelectorAll("video, audio");
      for (let i = 0; i < descendants.length; i++) {
        const descendant = descendants[i];
        if (isMediaElement(descendant)) {
          this.callbacks.onMediaRemoved?.(descendant);
        }
      }
    }
  }

  disconnect(): void {
    if (!this.isObserving) return;
    this.isObserving = false;
    this.observer?.disconnect();
    this.observer = null;
  }
}
