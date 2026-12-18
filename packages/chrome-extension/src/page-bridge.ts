import { BridgeEvent, PROBE_ATTRIBUTE } from "./bridge-event.js";
import { createDefaultResolverChain, type ResolverChain } from "./resolvers/resolver-chain.js";
import type { ResolvedSource } from "./resolvers/source-resolver.js";

interface ResolveRequestDetail {
  requestId: string;
  probeId: string;
}

interface ResolveResponseDetail {
  requestId: string;
  location: ResolvedSource | null;
}

/**
 * Installs the MAIN-world listener that resolves DOM elements tagged with
 * `PROBE_ATTRIBUTE` using framework internals (React fiber, Vue __file) and
 * `data-source` attributes.
 *
 * @param targetWindow - Page window object (injectable for jsdom tests).
 * @param chain - Resolver chain to run (defaults to built-in chain).
 * @returns Teardown function that removes the listener.
 */
export function installPageBridge(
  targetWindow: Window & typeof globalThis = window,
  chain: ResolverChain = createDefaultResolverChain(),
): () => void {
  const handleRequest = (event: Event): void => {
    const customEvent = event as CustomEvent<ResolveRequestDetail>;
    const detail = customEvent.detail;
    if (!detail || typeof detail.requestId !== "string" || typeof detail.probeId !== "string") {
      return;
    }

    const selector = `[${PROBE_ATTRIBUTE}="${CSS.escape(detail.probeId)}"]`;
    const element = targetWindow.document.querySelector(selector);
    const location = element ? chain.resolve(element) : null;

    const response: ResolveResponseDetail = {
      requestId: detail.requestId,
      location,
    };

    targetWindow.dispatchEvent(
      new targetWindow.CustomEvent<ResolveResponseDetail>(BridgeEvent.ResolveResponse, {
        detail: response,
      }),
    );
  };

  targetWindow.addEventListener(BridgeEvent.ResolveRequest, handleRequest);
  return () => {
    targetWindow.removeEventListener(BridgeEvent.ResolveRequest, handleRequest);
  };
}

// Auto-install when loaded into a real browser page's MAIN world.
if (typeof window !== "undefined" && typeof document !== "undefined") {
  installPageBridge(window);
}
