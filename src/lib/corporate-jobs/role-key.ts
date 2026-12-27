// "Front-end Developer" and "frontend developer" are one role. "+" and "#" stay,
// so C, C++ and C# remain three.
// ponytail: different words for one role (Engineer, Developer) stay apart. The
// automation is given the existing names; add aliases here if that is not enough.
export function roleKey(name: string): string {
  return name
    .normalize('NFKC')
    .toLowerCase()
    .replace(/[^\p{L}\p{M}\p{N}+#]/gu, '');
}
