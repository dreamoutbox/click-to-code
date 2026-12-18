import { isPositiveInteger, type SourceLocation } from "@click-to-code/protocol";
import type { SourceResolver } from "./source-resolver.js";

interface Vue3ComponentInstance {
  type?: {
    __file?: unknown;
  };
  parent?: Vue3ComponentInstance | null;
}

interface Vue2ComponentInstance {
  $options?: {
    __file?: unknown;
  };
  $parent?: Vue2ComponentInstance | null;
}

interface VueDomElement extends Element {
  __vueParentComponent?: Vue3ComponentInstance | null;
  __vue__?: Vue2ComponentInstance | null;
  __vnode?: {
    loc?: {
      start?: {
        line?: unknown;
        column?: unknown;
      };
    };
  };
}

const MAX_COMPONENT_DEPTH = 30;
const DEFAULT_VUE_LINE = 1;

/**
 * Walks Vue 3 component parent chain to extract `__file` injected by `@vitejs/plugin-vue`.
 *
 * @param start - Vue 3 component instance on the DOM node.
 * @returns File path string or null.
 */
function findVue3File(start: Vue3ComponentInstance): string | null {
  let cursor: Vue3ComponentInstance | null | undefined = start;
  for (let depth = 0; depth < MAX_COMPONENT_DEPTH && cursor; depth += 1) {
    const file = cursor.type?.__file;
    if (typeof file === "string" && file.trim().length > 0) {
      return file.trim();
    }
    cursor = cursor.parent;
  }
  return null;
}

/**
 * Walks Vue 2 component parent chain to extract `$options.__file`.
 *
 * @param start - Vue 2 component instance on the DOM node.
 * @returns File path string or null.
 */
function findVue2File(start: Vue2ComponentInstance): string | null {
  let cursor: Vue2ComponentInstance | null | undefined = start;
  for (let depth = 0; depth < MAX_COMPONENT_DEPTH && cursor; depth += 1) {
    const file = cursor.$options?.__file;
    if (typeof file === "string" && file.trim().length > 0) {
      return file.trim();
    }
    cursor = cursor.$parent;
  }
  return null;
}

/**
 * Resolves source locations from Vue 2/3 dev-mode `__file` metadata.
 */
export class VueComponentResolver implements SourceResolver {
  public readonly name = "vue-component";

  /**
   * Inspects `element` and its ancestors for Vue component instances carrying `__file`.
   *
   * @param element - Starting DOM element.
   * @returns Resolved SourceLocation or null.
   */
  public resolve(element: Element): SourceLocation | null {
    let current: Element | null = element;
    while (current !== null) {
      const vueEl = current as VueDomElement;
      const file =
        (vueEl.__vueParentComponent ? findVue3File(vueEl.__vueParentComponent) : null) ??
        (vueEl.__vue__ ? findVue2File(vueEl.__vue__) : null);

      if (file !== null) {
        const lineCandidate = vueEl.__vnode?.loc?.start?.line;
        const colCandidate = vueEl.__vnode?.loc?.start?.column;
        const location: SourceLocation = {
          file,
          line: isPositiveInteger(lineCandidate) ? lineCandidate : DEFAULT_VUE_LINE,
        };
        if (isPositiveInteger(colCandidate)) {
          location.column = colCandidate;
        }
        return location;
      }

      current = current.parentElement;
    }
    return null;
  }
}
