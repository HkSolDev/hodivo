// The Hodivo logo and name, drawn on every share picture.
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';

export async function shareBrand(size: number) {
  const logo = await readFile(join(process.cwd(), 'app/icon.png'));
  return (
    <div style={{ display: 'flex', alignItems: 'center', gap: size / 3 }}>
      <img
        src={`data:image/png;base64,${logo.toString('base64')}`}
        alt=""
        width={size}
        height={size}
        style={{ borderRadius: size / 4.5 }}
      />
      <div style={{ display: 'flex', fontSize: size * 0.65 }}>Hodivo</div>
    </div>
  );
}
