const structuredLine =
  /[=+×÷<>^≈→$]| [*/−] |\b(?:[a-zA-Z]|\d+) - |^\w+[/*]\w+$| {2}|^\s|^where, /;
const numericRow = /^[a-zA-Z]+ (?!\d{4}$)\d+(?: \d+)*$/;
// In a letter series the "?" is the missing item, so its space stays.
const letterSeries =
  /(?:^|: *)(?:(?:[A-Z]{1,6} +){2,}|(?:[a-z]{2,3} +){3,})\? *$/;
const code =
  /^(?:return|import|export|const|var|def)\b|^(?:if|while|for)\s*\(|^SELECT .+ FROM\b|\bprogram is executed\b/m;
const structuredText =
  /[\\`{}|\t]|\b(?:poem|poetry|stanza|verse|list[-– ]I)\b|^(?:column|list) [a-z0-9]\b|\bdialogue(?:\s|:|$)|^[a-z]+: .*\r?\n[a-z]+: /im;
const label = /^(?:[a-z]\d*|[ivxlcdm]+|\d+)[.):]|^[a-z](?:[\w ]{0,23}\w)?: /i;
const instruction =
  /^(?:Which|What|How|Select|Choose|Identify|Consider|Read)\b/;
// "Statement I All rivers…" starts a statement; "Statement I is…" may be a wrap.
const statementHeading = /^Statement *\(?[IVX\d]+\)? +[A-Z]/;
const unfinished =
  /\b(?:and|or|of|in|on|at|the|from|to|by|for|with|under|between|during|as|that|while|does|are|is|into)$/i;

// PDF extraction leaves LaTeX escapes: "12\\,cm³", "9\\%", "\\{1/6\\}".
export function stripTexEscapes(text: string): string {
  return text.replace(/\\,/g, ' ').replace(/\\([%{}])/g, '$1');
}

export function cleanMockQuestionText(text: string): string {
  const prose = stripTexEscapes(text).replace(
    /(\r?\n)?^[ \t]*SubQuestion No *: *\d+ *(?:\r?\n|$)/gm,
    (label, before: string = '', at: number, all: string) => {
      // Add the blank line only when neither side of the label already has one.
      const blank =
        all[at - 1] === '\n' || /^\r?\n/.test(all.slice(at + label.length));
      return before && !blank ? before + before : before;
    },
  );
  // In structured material the spacing itself can carry meaning.
  if (
    code.test(prose) ||
    structuredText.test(prose) ||
    /^match the following\b/i.test(prose)
  )
    return prose;

  const parts = prose.split(/(\r?\n)/);
  let result = '';
  let canWrap = false;
  let previous = '';
  for (let i = 0; i < parts.length; i += 2) {
    const line = parts[i];
    const structured =
      structuredLine.test(line) ||
      numericRow.test(line) ||
      letterSeries.test(line);
    const clean = structured
      ? line
      : line.replace(
          /([a-zA-Z][a-zA-Z’”]|\d[’”])(?<!\b(?:character|symbol|operator|wildcard|sign)) +([,.?;])(?=\s|$|['”’])/gi,
          '$1$2',
        );
    const join: boolean =
      canWrap &&
      !structured &&
      !label.test(clean) &&
      !instruction.test(clean) &&
      !statementHeading.test(clean) &&
      (/^(?:[a-z]{2,}|a |\([A-Z]{2,}\))/.test(clean) ||
        (/\bstatement$/i.test(previous) && /^[IVX]+ is /.test(clean)) ||
        (unfinished.test(previous) && /^(?:[A-Z][a-z]+|\d|₹\d)/.test(clean)) ||
        (/\b(?:the|that|does)$/i.test(previous) &&
          /^[A-Z]{2,}\b/.test(clean)) ||
        (/[A-Z][a-z]+,?$/.test(previous) &&
          /^[A-Z][a-z]+/.test(clean) &&
          // A lone word is more likely an option or heading than a wrap.
          !/^[A-Z][a-z]+$/.test(clean)));
    if (i && !join) result += parts[i - 1];
    if (join && !previous.endsWith('-')) result += ' ';
    result += clean;
    previous = clean;
    // Short lines may be verse. A joined line can carry on across several wraps.
    canWrap =
      !structured &&
      (join || clean.length >= 50) &&
      /(?:[a-zA-Z0-9%],?|[a-z]-|\([A-Z]{2,}\)|\(\d+\)_*|\),|,”)$/.test(clean);
  }
  return result;
}
