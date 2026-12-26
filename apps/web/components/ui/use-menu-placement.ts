"use client";

import { useLayoutEffect, type RefObject } from "react";

// Inline menus must fit the surrounding scroller as well as the window.
// Portalled SelectMenu lists use Radix collision handling instead.
export function useMenuPlacement(
  open: boolean,
  trigger: RefObject<HTMLElement | null>,
  panel: RefObject<HTMLElement | null>,
) {
  useLayoutEffect(() => {
    const field = trigger.current;
    const menu = panel.current;
    if (!open || !field || !menu) return;
    const viewport = window.visualViewport;
    const preferAbove =
      menu.getBoundingClientRect().bottom <= field.getBoundingClientRect().top;
    const limit = parseFloat(getComputedStyle(menu).maxHeight) || 320;
    const bounds: HTMLElement[] = [];
    for (
      let node = menu.parentElement;
      node && node !== document.body;
      node = node.parentElement
    ) {
      if (/auto|scroll|hidden|clip/.test(getComputedStyle(node).overflowY))
        bounds.push(node);
    }

    const fit = () => {
      const rect = field.getBoundingClientRect();
      let top = viewport?.offsetTop ?? 0;
      let bottom = top + (viewport?.height ?? window.innerHeight);
      let left = viewport?.offsetLeft ?? 0;
      let right = left + (viewport?.width ?? window.innerWidth);
      for (const node of bounds) {
        const box = node.getBoundingClientRect();
        top = Math.max(top, box.top);
        bottom = Math.min(bottom, box.bottom);
        left = Math.max(left, box.left);
        right = Math.min(right, box.right);
      }
      const before = rect.top - top - 10;
      const after = bottom - rect.bottom - 10;
      const needed = Math.min(limit, menu.scrollHeight + 2);
      const above =
        (preferAbove ? before : after) >= needed ? preferAbove : before > after;
      menu.style.top = above ? "auto" : "calc(100% + 5px)";
      menu.style.bottom = above ? "calc(100% + 5px)" : "auto";
      menu.style.maxHeight =
        Math.max(0, Math.min(limit, above ? before : after)) + "px";
      menu.style.translate = "";
      const box = menu.getBoundingClientRect();
      const shift = Math.max(
        left + 4 - box.left,
        Math.min(0, right - 4 - box.right),
      );
      if (shift) menu.style.translate = shift + "px";
    };
    fit();
    window.addEventListener("resize", fit);
    viewport?.addEventListener("resize", fit);
    for (const node of bounds) node.addEventListener("scroll", fit);
    return () => {
      window.removeEventListener("resize", fit);
      viewport?.removeEventListener("resize", fit);
      for (const node of bounds) node.removeEventListener("scroll", fit);
    };
  }, [open, trigger, panel]);
}
