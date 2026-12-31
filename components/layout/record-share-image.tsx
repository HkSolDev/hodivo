import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { ImageResponse } from 'next/og';
import { isJobDepartmentLogoPath } from '../../frontend/job-department-logo';
import { shareBrand } from './share-brand';

export async function recordShareImage(
  title: string,
  department?: string | null,
  path?: string | null,
): Promise<ImageResponse> {
  let logo: string | undefined;
  if (isJobDepartmentLogoPath(path)) {
    const bytes = await readFile(join(process.cwd(), 'public', path)).catch(
      () => undefined,
    );
    if (bytes) {
      const mime = path.endsWith('.png') ? 'image/png' : 'image/jpeg';
      logo = `data:${mime};base64,${bytes.toString('base64')}`;
    }
  }

  const brand = await shareBrand(64);
  return new ImageResponse(
    <div
      style={{
        display: 'flex',
        flexDirection: 'column',
        justifyContent: 'center',
        width: '100%',
        height: '100%',
        background: '#f5f5f7',
        color: '#1d1d1f',
        padding: 80,
      }}
    >
      <div
        style={{
          display: 'flex',
          alignItems: 'center',
          gap: 20,
          color: '#0051d5',
          fontSize: 34,
        }}
      >
        {logo ? (
          <img
            src={logo}
            alt=""
            width={72}
            height={72}
            style={{ objectFit: 'contain' }}
          />
        ) : null}
        {department?.slice(0, 120)}
      </div>
      <div style={{ fontSize: 64, marginTop: 28, fontWeight: 700 }}>
        {title.slice(0, 180)}
      </div>
      <div style={{ display: 'flex', marginTop: 40 }}>{brand}</div>
    </div>,
    { width: 1200, height: 630 },
  );
}
