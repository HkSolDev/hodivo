// One card can stand for the same title in several cities, and they may differ.
// Pay and work mode are shown only when every city agrees; the flags let the
// page say "Varies by city" instead of the untrue "Not stated".
import type { CardRow } from './job-card.js';

type Card = Omit<CardRow, 'salaryMin' | 'salaryMax'> & {
  salaryMin: number | null;
  salaryMax: number | null;
};

const pay = (card: Card) =>
  JSON.stringify([
    card.salaryMin,
    card.salaryMax,
    card.salaryCurrency,
    card.salaryPeriod,
  ]);
const mode = (card: Card) => JSON.stringify([card.workMode, card.remoteScope]);

export function toSharedCard<T extends Card>(first: T, all: Card[]) {
  const payVaries = all.some((card) => pay(card) !== pay(first));
  const workModeVaries = all.some((card) => mode(card) !== mode(first));
  return {
    ...first,
    ...(payVaries && {
      salaryMin: null,
      salaryMax: null,
      salaryCurrency: null,
      salaryPeriod: null,
    }),
    ...(workModeVaries && { workMode: null, remoteScope: null }),
    payVaries,
    workModeVaries,
  };
}
