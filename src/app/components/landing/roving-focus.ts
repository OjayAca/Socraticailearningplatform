/**
 * Computes the next active index for a roving-focus composite widget
 * (`tablist` or `radiogroup`) in response to keyboard navigation keys.
 *
 * @param key - Keyboard event key string.
 * @param currentIndex - Currently focused/active item index.
 * @param itemCount - Total number of items in the composite widget.
 * @param orientation - Navigation axis (`"horizontal"` or `"vertical"`).
 * @returns Next item index to focus/select, or `null` if the key is unhandled.
 */
export function getNextRovingIndex(
  key: string,
  currentIndex: number,
  itemCount: number,
  orientation: "horizontal" | "vertical",
): number | null {
  if (itemCount <= 0) {
    return null;
  }

  const nextKey = orientation === "horizontal" ? "ArrowRight" : "ArrowDown";
  const prevKey = orientation === "horizontal" ? "ArrowLeft" : "ArrowUp";

  if (key === nextKey) {
    return (currentIndex + 1) % itemCount;
  }
  if (key === prevKey) {
    return (currentIndex - 1 + itemCount) % itemCount;
  }
  if (key === "Home") {
    return 0;
  }
  if (key === "End") {
    return itemCount - 1;
  }

  return null;
}
