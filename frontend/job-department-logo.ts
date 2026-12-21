export function isJobDepartmentLogoPath(value: unknown): value is string {
  return (
    typeof value === 'string' &&
    /^\/job-logos\/[a-z0-9][a-z0-9-]{0,79}\.(?:png|jpg)$/.test(value)
  );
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
