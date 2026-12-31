// Where each photo goes on the joined picture. Pure sums, no drawing.
export type JoinLayout = 'stack' | 'row' | 'card';
type Size = { width: number; height: number };

const GAP = 24;
const LONGEST = 1600;
// An A4 page and an ID card (85.6 x 54 mm) at 300 dots per inch.
const A4 = { width: 2480, height: 3508 };
const CARD = { long: 1011, short: 638, gap: 120 };
/** More than this would not fit on the page at true size. */
export const MOST_CARDS = 3;

const sum = (values: number[]) =>
  values.reduce((total, value) => total + value, 0);

export function looksLikeCards(sizes: Size[]) {
  return (
    sizes.length >= 2 &&
    sizes.length <= MOST_CARDS &&
    sizes.every(({ width, height }) => {
      const shape = Math.max(width, height) / Math.min(width, height);
      return shape > 1.45 && shape < 1.75;
    })
  );
}

function stack(sizes: Size[]) {
  const width = Math.min(LONGEST, Math.max(...sizes.map((size) => size.width)));
  let y = 0;
  const places = sizes.map((size) => {
    const height = (size.height * width) / size.width;
    const place = { x: 0, y, width, height };
    y += height + GAP;
    return place;
  });
  return { width, height: y - GAP, places };
}

function row(sizes: Size[]) {
  // The same as a stack, turned on its side.
  const turned = stack(
    sizes.map(({ width, height }) => ({ width: height, height: width })),
  );
  return {
    width: turned.height,
    height: turned.width,
    places: turned.places.map((p) => ({
      x: p.y,
      y: p.x,
      width: p.height,
      height: p.width,
    })),
  };
}

function cards(sizes: Size[]) {
  const fitted = sizes.map(({ width, height }) => {
    const wide = width >= height;
    const scale = Math.min(
      (wide ? CARD.long : CARD.short) / width,
      (wide ? CARD.short : CARD.long) / height,
    );
    return { width: width * scale, height: height * scale };
  });
  let y =
    (A4.height -
      sum(fitted.map((size) => size.height)) -
      CARD.gap * (sizes.length - 1)) /
    2;
  const places = fitted.map((size) => {
    const place = { x: (A4.width - size.width) / 2, y, ...size };
    y += size.height + CARD.gap;
    return place;
  });
  return { ...A4, places };
}

export function joinLayout(sizes: Size[], wanted?: JoinLayout) {
  const allWide = sizes.every(({ width, height }) => width >= height);
  // A photo added later can be one too many for true card size.
  const fits = wanted !== 'card' || sizes.length <= MOST_CARDS;
  const layout = (fits && wanted) || (allWide ? 'stack' : 'row');
  const page = { stack, row, card: cards }[layout](sizes);
  // Keep within what phones can draw.
  const scale = Math.min(
    1,
    4096 / Math.max(page.width, page.height),
    Math.sqrt(16_000_000 / (page.width * page.height)),
  );
  const fit = (value: number) => Math.round(value * scale);
  return {
    layout,
    width: fit(page.width),
    height: fit(page.height),
    places: page.places.map((p) => ({
      x: fit(p.x),
      y: fit(p.y),
      width: fit(p.width),
      height: fit(p.height),
    })),
  };
}
