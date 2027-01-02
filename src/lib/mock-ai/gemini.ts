// The one place that talks to the model.

export type Turn = { role: 'user' | 'model'; text: string };

export type Generate = (input: {
  system?: string;
  turns: Turn[];
  json?: boolean;
}) => Promise<string>;

export const aiModel = (env: NodeJS.ProcessEnv = process.env) =>
  env.MOCK_AI_MODEL?.trim() || 'gemini-3.8-flash';

export function geminiGenerate(
  env: NodeJS.ProcessEnv = process.env,
): Generate | null {
  const key = env.GEMINI_API_KEY?.split(',')[0]?.trim();
  if (!key) return null;
  return async ({ system, turns, json }) => {
    const model = encodeURIComponent(aiModel(env));
    const response = await fetch(
      `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent`,
      {
        method: 'POST',
        headers: { 'content-type': 'application/json', 'x-goog-api-key': key },
        signal: AbortSignal.timeout(45_000),
        body: JSON.stringify({
          ...(system
            ? { systemInstruction: { parts: [{ text: system }] } }
            : {}),
          contents: turns.map((turn) => ({
            role: turn.role,
            parts: [{ text: turn.text }],
          })),
          // A ceiling on cost. It also counts the model's thinking, so it sits
          // well above the length the prompts ask for.
          generationConfig: json
            ? { responseMimeType: 'application/json', maxOutputTokens: 8192 }
            : { maxOutputTokens: 4096 },
        }),
      },
    );
    if (!response.ok) throw new Error(`Model returned ${response.status}.`);
    const data = (await response.json()) as {
      candidates?: { content?: { parts?: { text?: string }[] } }[];
    };
    const reply = data.candidates?.[0]?.content?.parts
      ?.map((part) => part.text ?? '')
      .join('')
      .trim();
    if (!reply) throw new Error('Model returned no text.');
    return reply;
  };
}
