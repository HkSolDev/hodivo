// Never empty, so the database's unique rules also cover jobs with no city.
// ponytail: spelling variants ("Bengaluru", "Bangalore") make two keys. Map
// known aliases here if duplicates show up.
export function locationKey(
  countryCode: string | null,
  region: string | null,
  city: string | null,
): string {
  if (!countryCode && !region && !city) return 'remote';
  return [countryCode, region, city]
    .map((part) => (part ?? '').trim().toLowerCase())
    .join('|');
}
