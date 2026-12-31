// Which size-limit buttons to offer, and the limit to start with, for the chosen files.
const all: [number, string][] = [
  [20, 'Signature'],
  [50, 'Photo'],
  [100, 'ID card'],
  [200, 'Certificate'],
  [500, ''],
];

export function limitsFor(
  fileCount: number,
  pdfSource: boolean,
  separate = false,
) {
  if (pdfSource) return { presets: all, suggested: 50 };
  // Each photo gets its own limit.
  if (fileCount > 1 && separate) {
    const presets: [number, string][] = [
      [50, ''],
      [100, ''],
      [200, ''],
      [500, ''],
    ];
    return { presets, suggested: 200 };
  }
  // Several photos share one PDF, so single-document names and tiny sizes mislead.
  if (fileCount > 1) {
    const presets: [number, string][] = [
      [100, ''],
      [200, ''],
      [500, ''],
    ];
    return { presets, suggested: 500 };
  }
  return { presets: all.slice(0, 4), suggested: 50 };
}
