import { act, createElement, useLayoutEffect, type ReactNode } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach } from "vitest";

export { act };
(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
const roots = new Map<HTMLElement, Root>();

export function render(element: ReactNode) {
  const container = document.createElement("div");
  document.body.append(container);
  const root = createRoot(container);
  roots.set(container, root);
  act(() => root.render(element));
  return {
    container,
    rerender(next: ReactNode) { act(() => root.render(next)); },
    unmount() {
      if (!roots.delete(container)) return;
      act(() => root.unmount());
      container.remove();
    },
  };
}
export function cleanup() {
  for (const [container, root] of roots) {
    act(() => root.unmount());
    container.remove();
  }
  roots.clear();
}
afterEach(cleanup);

export function renderHook<T>(read: () => T) {
  const result = { current: undefined as T };
  function Probe() {
    const value = read();
    useLayoutEffect(() => { result.current = value; });
    return null;
  }
  const view = render(createElement(Probe));
  return { result, rerender() { view.rerender(createElement(Probe)); }, unmount: view.unmount };
}

function dispatch(target: EventTarget, event: Event) {
  let accepted = false;
  act(() => { accepted = target.dispatchEvent(event); });
  return accepted;
}
export const fireEvent = {
  click(target: EventTarget, init: MouseEventInit = {}) {
    return dispatch(target, new MouseEvent("click", { bubbles: true, cancelable: true, ...init }));
  },
  keyDown(target: EventTarget, init: KeyboardEventInit = {}) {
    return dispatch(target, new KeyboardEvent("keydown", { bubbles: true, cancelable: true, ...init }));
  },
  wheel(target: EventTarget, init: WheelEventInit = {}) {
    return dispatch(target, new WheelEvent("wheel", { bubbles: true, cancelable: true, ...init }));
  },
  pointerEnter(target: EventTarget, init: PointerEventInit = {}) {
    const Pointer = typeof PointerEvent === "function" ? PointerEvent : MouseEvent;
    // React derives onPointerEnter from the bubbling pointerover event.
    dispatch(target, new Pointer("pointerenter", { bubbles: false, cancelable: false, ...init }));
    return dispatch(target, new Pointer("pointerover", { bubbles: true, cancelable: true, ...init }));
  },
};

type Text = string | RegExp;
const normalize = (text: string) => text.replace(/\s+/g, " ").trim();
function matches(value: string, expected: Text) {
  if (expected instanceof RegExp) { expected.lastIndex = 0; return expected.test(normalize(value)); }
  return normalize(value) === normalize(expected);
}
function unique(elements: HTMLElement[], description: string): HTMLElement {
  if (elements.length !== 1) throw new Error(`Expected one ${description}, found ${elements.length}`);
  return elements[0]!;
}
function namedBy(element: HTMLElement) {
  const by = element.getAttribute("aria-labelledby");
  return by ? by.split(/\s+/).map((id) => document.getElementById(id)?.textContent ?? "").join(" ")
    : element.getAttribute("aria-label") ?? element.textContent ?? "";
}
function exposed(element: HTMLElement) {
  for (let node: HTMLElement | null = element; node; node = node.parentElement) {
    if (node.hidden || node.getAttribute("aria-hidden") === "true") return false;
    const style = getComputedStyle(node);
    if (style.display === "none" || style.visibility === "hidden") return false;
  }
  return true;
}
function buttons(options: { name?: Text } = {}) {
  return [...document.body.querySelectorAll<HTMLElement>("button, [role='button']")].filter((element) =>
    (element.getAttribute("role") ?? "button") === "button" && exposed(element)
    && (options.name === undefined || matches(namedBy(element), options.name)));
}
function texts(text: Text) {
  // Text queries keep hidden matches, so duplicate output still fails uniqueness.
  return [...document.body.querySelectorAll<HTMLElement>("*")].filter((element) =>
    !["SCRIPT", "STYLE"].includes(element.tagName) && matches([...element.childNodes]
      .filter((node) => node.nodeType === Node.TEXT_NODE).map((node) => node.textContent ?? "").join(""), text));
}
export const screen = {
  getByRole<T extends HTMLElement = HTMLElement>(role: "button", options: { name?: Text } = {}): T {
    return unique(buttons(options), `${role} named ${String(options.name)}`) as T;
  },
  getAllByRole(role: "button", options: { name?: Text } = {}) {
    const found = buttons(options);
    if (!found.length) throw new Error(`No ${role} named ${String(options.name)}`);
    return found;
  },
  queryByRole(role: "button", options: { name?: Text } = {}) {
    const found = buttons(options);
    if (found.length > 1) throw new Error(`Ambiguous ${role} named ${String(options.name)}`);
    return found[0] ?? null;
  },
  getByText(text: Text) { return unique(texts(text), `text ${String(text)}`); },
  getAllByText(text: Text) {
    const found = texts(text);
    if (!found.length) throw new Error(`No text ${String(text)}`);
    return found;
  },
  getByTestId(id: string) {
    return unique([...document.body.querySelectorAll<HTMLElement>("[data-testid]")]
      .filter((element) => element.getAttribute("data-testid") === id), `test id ${id}`);
  },
};

export async function waitFor<T>(assertion: () => T | Promise<T>, options: { timeout?: number; interval?: number } = {}): Promise<T> {
  const end = Date.now() + (options.timeout ?? 1000);
  const interval = options.interval ?? 50;
  for (;;) {
    try { return await assertion(); }
    catch (error) { if (Date.now() >= end) throw error; }
    await act(async () => { await new Promise((resolve) => setTimeout(resolve, Math.min(interval, Math.max(0, end - Date.now())))); });
  }
}
