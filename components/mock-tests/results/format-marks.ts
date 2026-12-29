export function formatMarks(scaled: number, scale: number): string {
  if (scale === 3 && scaled % 3 !== 0) {
    const absolute = Math.abs(scaled);
    const whole = Math.floor(absolute / 3);
    return `${scaled < 0 ? '−' : ''}${whole || ''}${absolute % 3 === 1 ? '⅓' : '⅔'}`;
  }
  const value = scaled / scale;
  return Number.isInteger(value)
    ? String(value)
    : value.toFixed(2).replace(/\.?0+$/, '');
}
