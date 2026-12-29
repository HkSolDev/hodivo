// Every "<" is escaped, so text from a notice cannot close the <script> tag.
export function jsonLdHtml(data: unknown): string {
  return JSON.stringify(data).replace(/</g, '\\u003c');
}
