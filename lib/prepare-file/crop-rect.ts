// The crop box, as fractions of the photo (0 to 1), so screen size never matters.
export type Rect = {
  left: number;
  top: number;
  right: number;
  bottom: number;
};

export type Handle = 'nw' | 'ne' | 'sw' | 'se' | 'move';

export const FULL: Rect = { left: 0, top: 0, right: 1, bottom: 1 };

const SMALLEST = 0.05;

const clamp = (value: number, min: number, max: number) =>
  Math.min(max, Math.max(min, value));
// Keeps sums such as 0.95 from drifting to 0.9500000000000001.
const tidy = (value: number) => Math.round(value * 1e6) / 1e6;

export function dragRect(
  { left, top, right, bottom }: Rect,
  handle: Handle,
  dx: number,
  dy: number,
): Rect {
  if (handle === 'move') {
    const x = clamp(dx, -left, 1 - right);
    const y = clamp(dy, -top, 1 - bottom);
    return {
      left: tidy(left + x),
      top: tidy(top + y),
      right: tidy(right + x),
      bottom: tidy(bottom + y),
    };
  }
  const west = handle === 'nw' || handle === 'sw';
  const north = handle === 'nw' || handle === 'ne';
  return {
    left: west ? tidy(clamp(left + dx, 0, right - SMALLEST)) : left,
    top: north ? tidy(clamp(top + dy, 0, bottom - SMALLEST)) : top,
    right: west ? right : tidy(clamp(right + dx, left + SMALLEST, 1)),
    bottom: north ? bottom : tidy(clamp(bottom + dy, top + SMALLEST, 1)),
  };
}

export function toPixels(rect: Rect, width: number, height: number) {
  return {
    x: Math.round(rect.left * width),
    y: Math.round(rect.top * height),
    width: Math.max(1, Math.round((rect.right - rect.left) * width)),
    height: Math.max(1, Math.round((rect.bottom - rect.top) * height)),
  };
}

/** The box around four found corners; null when there is nothing sensible to cut. */
export function boundsOf(
  corners: { x: number; y: number }[],
  width: number,
  height: number,
): Rect | null {
  const x = corners.map((point) => point.x / width);
  const y = corners.map((point) => point.y / height);
  const rect = {
    left: tidy(clamp(Math.min(...x), 0, 1)),
    top: tidy(clamp(Math.min(...y), 0, 1)),
    right: tidy(clamp(Math.max(...x), 0, 1)),
    bottom: tidy(clamp(Math.max(...y), 0, 1)),
  };
  const area = (rect.right - rect.left) * (rect.bottom - rect.top);
  // A tiny box is a wrong guess; almost the whole photo leaves nothing to cut.
  return area < 0.1 || area > 0.97 ? null : rect;
}
