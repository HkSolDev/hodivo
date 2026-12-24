export function isJobDepartmentLogoPath(value: unknown): value is string {
  return (
    typeof value === 'string' &&
    /^\/job-logos\/[a-z0-9][a-z0-9-]{0,79}\.(?:png|jpg)$/.test(value)
  );
}

export function isJobDepartmentLogoUrl(value: unknown): value is string {
  if (isJobDepartmentLogoPath(value)) return true;
  if (typeof value !== 'string') return false;
  try {
    const url = new URL(value);
    const host = url.hostname.toLowerCase().replace(/\.+$/, '');
    return (
      url.protocol === 'https:' &&
      !url.username &&
      !url.password &&
      host.includes('.') &&
      !host.includes(':') &&
      !/^[0-9.]+$/.test(host) &&
      host !== 'localhost' &&
      !host.endsWith('.localhost') &&
      !host.endsWith('.local') &&
      !host.endsWith('.internal') &&
      !host.endsWith('.test')
    );
  } catch {
    return false;
  }
}

// Only add exact keys with reviewed issuer evidence and bundled assets.
const recruitmentIssuerLogos = new Map<string, string>();
const paperExamIssuerLogos = new Map<string, string>();

export function recruitmentIssuerLogo(issuerKey?: string): string | undefined {
  return issuerKey ? recruitmentIssuerLogos.get(issuerKey) : undefined;
}

export function paperExamIssuerLogo(examKey: string): string | undefined {
  return paperExamIssuerLogos.get(examKey);
}
