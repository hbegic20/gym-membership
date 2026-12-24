const FIRST_NAMES = [
  'Alex',
  'Blake',
  'Casey',
  'Dana',
  'Elliot',
  'Frankie',
  'Glenn',
  'Harper',
  'Indy',
  'Jamie',
  'Kai',
  'Logan',
  'Morgan',
  'Noel',
  'Owen',
  'Parker',
  'Quinn',
  'Riley',
  'Sam',
  'Taylor',
] as const;

const LAST_NAMES = [
  'Adams',
  'Baker',
  'Carter',
  'Dixon',
  'Evans',
  'Foster',
  'Grant',
  'Hayes',
  'Irving',
  'Jensen',
  'Keller',
  'Lawson',
  'Mason',
  'Nolan',
  'Porter',
  'Reed',
  'Shaw',
  'Turner',
  'Walsh',
  'Young',
] as const;

export type Random = () => number;

export function seededRandom(seed: number): Random {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let value = state;
    value = Math.imul(value ^ (value >>> 15), value | 1);
    value ^= value + Math.imul(value ^ (value >>> 7), value | 61);
    return ((value ^ (value >>> 14)) >>> 0) / 4_294_967_296;
  };
}

export function pick<T>(random: Random, items: readonly T[]): T {
  const item = items[Math.floor(random() * items.length)];
  if (item === undefined) {
    throw new Error('Cannot pick from an empty list');
  }
  return item;
}

export function between(random: Random, min: number, max: number): number {
  return min + Math.floor(random() * (max - min + 1));
}

export function personName(random: Random): string {
  return `${pick(random, FIRST_NAMES)} ${pick(random, LAST_NAMES)}`;
}
