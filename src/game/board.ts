import type { BoardSpace, PropertyGroup } from './types';

const benchmarkAreaM2 = 100;
type City = { name: string; country: string; flag: string; group: PropertyGroup; valuePerSqmEur: number };
const cities: City[] = [
  { name: 'Kuala Lumpur', country: 'Malaysia', flag: '🇲🇾', group: 'evergreen', valuePerSqmEur: 2400 },
  { name: 'Cape Town', country: 'South Africa', flag: '🇿🇦', group: 'evergreen', valuePerSqmEur: 2600 },
  { name: 'Barcelona', country: 'Spain', flag: '🇪🇸', group: 'ice', valuePerSqmEur: 9300 },
  { name: 'Dubai', country: 'United Arab Emirates', flag: '🇦🇪', group: 'ice', valuePerSqmEur: 9600 },
  { name: 'Bangkok', country: 'Thailand', flag: '🇹🇭', group: 'ice', valuePerSqmEur: 10400 },
  { name: 'Amsterdam', country: 'Netherlands', flag: '🇳🇱', group: 'berry', valuePerSqmEur: 10500 },
  { name: 'Madrid', country: 'Spain', flag: '🇪🇸', group: 'berry', valuePerSqmEur: 11100 },
  { name: 'Athens', country: 'Greece', flag: '🇬🇷', group: 'berry', valuePerSqmEur: 11700 },
  { name: 'Berlin', country: 'Germany', flag: '🇩🇪', group: 'candle', valuePerSqmEur: 11800 },
  { name: 'Mumbai', country: 'India', flag: '🇮🇳', group: 'candle', valuePerSqmEur: 11900 },
  { name: 'San Francisco', country: 'United States', flag: '🇺🇸', group: 'candle', valuePerSqmEur: 13800 },
  { name: 'Los Angeles', country: 'United States', flag: '🇺🇸', group: 'pine', valuePerSqmEur: 14100 },
  { name: 'Miami', country: 'United States', flag: '🇺🇸', group: 'pine', valuePerSqmEur: 14200 },
  { name: 'Lisbon', country: 'Portugal', flag: '🇵🇹', group: 'pine', valuePerSqmEur: 14200 },
  { name: 'Rome', country: 'Italy', flag: '🇮🇹', group: 'midnight', valuePerSqmEur: 14400 },
  { name: 'Milan', country: 'Italy', flag: '🇮🇹', group: 'midnight', valuePerSqmEur: 15000 },
  { name: 'Singapore', country: 'Singapore', flag: '🇸🇬', group: 'midnight', valuePerSqmEur: 17800 },
  { name: 'Paris', country: 'France', flag: '🇫🇷', group: 'aurora', valuePerSqmEur: 18300 },
  { name: 'London', country: 'United Kingdom', flag: '🇬🇧', group: 'aurora', valuePerSqmEur: 18800 },
  { name: 'Sydney', country: 'Australia', flag: '🇦🇺', group: 'aurora', valuePerSqmEur: 19700 },
  { name: 'New York', country: 'United States', flag: '🇺🇸', group: 'gold', valuePerSqmEur: 25800 },
  { name: 'Hong Kong', country: 'Hong Kong', flag: '🇭🇰', group: 'gold', valuePerSqmEur: 36700 },
];

// Benchmark: the June 2025 Savills prime-market €/m² index, expressed as a
// rounded 100 m² home. Monthly rent uses the 3.2% average prime yield.
const roundTo = (value: number, step: number) => Math.round(value / step) * step;
const citySpaces = cities.map((city, index): BoardSpace => {
  const price = roundTo(city.valuePerSqmEur * benchmarkAreaM2, 10_000);
  return { id: index, ...city, kind: 'property', benchmarkAreaM2, price, rent: roundTo(price * 0.032 / 12, 100), buildCost: roundTo(price * 0.05, 5_000), description: `A 100 m² prime-home benchmark in ${city.name}, based on Savills Research pricing.` };
});
const propertyByName = new Map(citySpaces.map(space => [space.name, space]));
type Special = { kind: 'special'; name: string; card?: 'chance' | 'community'; tax?: number; description?: string };
const special = (name: string, card?: Special['card'], tax?: number, description?: string): Special => ({ kind: 'special', name, card, tax, description });
const perimeter: (string | Special)[] = [
  'START', 'Kuala Lumpur', 'Cape Town', special('City Postcards', 'chance'), 'Barcelona', 'Continental Rail', 'Dubai', 'Bangkok', special('World Neighbours Fund', 'community'), 'Amsterdam',
  'Jail / Just Visiting', 'Madrid', 'Athens', 'Global Energy', 'Berlin', 'Coastal Express', 'Mumbai', special('City Postcards', 'chance'), 'San Francisco', 'Los Angeles',
  'Free Parking', 'Miami', 'Lisbon', special('Travel Levy', undefined, 100_000), 'Rome', 'Eurostar', 'Milan', 'Singapore', special('World Neighbours Fund', 'community'), 'Paris',
  'Go to Jail', 'London', 'Sydney', 'Global Energy', 'New York', special('Property Duty', undefined, 75_000), 'Pacific Air', 'Hong Kong', special('City Postcards', 'chance'), special('World Neighbours Fund', 'community'),
];
const transportNames = new Set(['Continental Rail', 'Coastal Express', 'Eurostar', 'Pacific Air']);
export const BOARD: BoardSpace[] = perimeter.map((entry, id) => {
  if (typeof entry !== 'string') {
    return { id, name: entry.name, kind: entry.tax ? 'tax' : entry.card ?? 'chance', tax: entry.tax, description: entry.description };
  }
  if (entry === 'START') return { id, name: 'World Square', kind: 'start', description: 'Collect €200,000 when you pass.' };
  if (entry === 'Jail / Just Visiting') return { id, name: entry, kind: 'jail' };
  if (entry === 'Free Parking') return { id, name: entry, kind: 'free' };
  if (entry === 'Go to Jail') return { id, name: entry, kind: 'go-to-jail' };
  const city = propertyByName.get(entry);
  if (city) return { ...city, id };
  if (transportNames.has(entry)) return { id, name: entry, kind: 'transport', price: 1_000_000, rent: 32_000, description: 'A high-speed connection across the world-city network.' };
  if (entry === 'Global Energy') return { id, name: entry, kind: 'utility', price: 750_000, description: 'Powers homes and businesses across the network.' };
  return { id, name: entry, kind: 'chance' };
});

export const GROUP_SPACES: Record<PropertyGroup, number[]> = Object.fromEntries((['evergreen','ice','berry','candle','pine','midnight','aurora','gold'] as PropertyGroup[]).map(group => [group, BOARD.filter(space => space.group === group).map(space => space.id)])) as Record<PropertyGroup, number[]>;
export const GROUP_COLORS: Record<PropertyGroup, string> = { evergreen: '#8a9b55', ice: '#64a7b9', berry: '#bd6572', candle: '#d49443', pine: '#3f9278', midnight: '#587aa5', aurora: '#8e72b1', gold: '#d7b762' };

export function boardSpace(id: number) { return BOARD[id]; }
