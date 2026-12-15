const popupSelector = [
  ".ant-select-dropdown",
  ".ant-dropdown",
  ".ant-picker-dropdown",
  ".ant-cascader-dropdown",
].join(",");

function canScroll(element: HTMLElement, deltaY: number) {
  const { overflowY } = getComputedStyle(element);
  if (overflowY !== "auto" && overflowY !== "scroll") return false;
  if (element.scrollHeight <= element.clientHeight) return false;
  return deltaY < 0
    ? element.scrollTop > 0
    : Math.ceil(element.scrollTop + element.clientHeight) <
        element.scrollHeight;
}

/**
 * Keeps wheel scrolling inside an open dropdown. CSS `overscroll-behavior`
 * only holds a list that can scroll itself; a short list, or one already at
 * its end, would otherwise hand the wheel to the page behind it, and some
 * browsers do that even for scrollable lists. Returns a cleanup function.
 */
export function containPopupScroll(root: Document = document) {
  const onWheel = (event: WheelEvent) => {
    if (!(event.target instanceof Element) || event.deltaY === 0) return;
    const popup = event.target.closest<HTMLElement>(popupSelector);
    if (!popup) return;
    for (
      let element: HTMLElement | null =
        event.target instanceof HTMLElement
          ? event.target
          : event.target.parentElement;
      element && popup.contains(element);
      element = element.parentElement
    ) {
      if (canScroll(element, event.deltaY)) return;
    }
    event.preventDefault();
  };
  root.addEventListener("wheel", onWheel, { capture: true, passive: false });
  return () => root.removeEventListener("wheel", onWheel, { capture: true });
}
