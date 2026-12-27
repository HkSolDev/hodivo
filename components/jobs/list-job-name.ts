// Home rows are read at a glance, so reference numbers go. Pages and SEO keep them.
export function listJobName(name: string): string {
  const plain = name
    .replace(
      /\b(?:advt|advertisement)\b\.?\s*(?:no\b\.?\s*)?[\w-]*\d[\w./-]*\s*[—–,:-]?\s*/gi,
      '',
    )
    // Two slashes mark a file reference; "[10th/12th Pass]" is a detail to keep.
    .replace(/\s*\[([^\]]*)\]/g, (whole, inner: string) =>
      /\d/.test(inner) && inner.split('/').length > 2 ? '' : whole,
    )
    .replace(/\s*\(\s*\)|\s*\[\s*\]/g, '')
    .trim();
  return plain || name;
}
