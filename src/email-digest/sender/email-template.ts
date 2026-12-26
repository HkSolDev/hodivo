import type { Picked } from './pick-items.js';
import type { Wording } from './write-email.js';

const escape = (value: string) =>
  value.replace(
    /[&<>"']/g,
    (char) =>
      ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[
        char
      ]!,
  );

function label(item: Picked): string {
  if (item.reason === 'CLOSING') return `Closing ${item.closingDate}: `;
  return item.closingDate ? `Apply by ${item.closingDate}: ` : '';
}

export function renderEmail(input: {
  name: string;
  wording: Wording;
  updates: Picked[];
  alsoTry: { title: string; url: string }[];
}): { html: string; text: string } {
  const greeting = input.name.trim() ? `Hello ${input.name.trim()},` : 'Hello,';
  const rows = input.updates.map((item) => ({
    title: `${label(item)}${item.title}`,
    url: item.url,
  }));
  const footer = 'You get this because you signed up on Hodivo.';
  const htmlList = (list: { title: string; url: string }[]) =>
    `<ul>${list.map((row) => `<li style="margin-bottom:10px"><a href="${escape(row.url)}">${escape(row.title)}</a></li>`).join('')}</ul>`;
  const textList = (list: { title: string; url: string }[]) =>
    list.map((row) => `- ${row.title}\n  ${row.url}`).join('\n');

  return {
    html: `<div style="font-family:Arial,sans-serif;max-width:600px;line-height:1.5">
<p>${escape(greeting)}</p><p>${escape(input.wording.intro)}</p>
${htmlList(rows)}
<h3>Also try</h3>${htmlList(input.alsoTry)}
<p style="color:#666;font-size:12px">${footer}</p></div>`,
    text: `${greeting}\n\n${input.wording.intro}\n\n${textList(rows)}\n\nAlso try\n${textList(input.alsoTry)}\n\n${footer}`,
  };
}
