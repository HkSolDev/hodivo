import { ImageResponse } from 'next/og';
import { shareBrand } from '../../components/layout/share-brand';

export const dynamic = 'force-static';

// The picture shown when a Hodivo link is shared. It paints the moment a
// visitor is in, which people remember better than a list of features.
export async function GET() {
  const brand = await shareBrand(88);
  return new ImageResponse(
    <div
      style={{
        display: 'flex',
        flexDirection: 'column',
        justifyContent: 'space-between',
        width: '100%',
        height: '100%',
        background: '#f5f5f7',
        color: '#1d1d1f',
        padding: 80,
      }}
    >
      {brand}
      <div style={{ display: 'flex', flexDirection: 'column', gap: 24 }}>
        <div style={{ display: 'flex', fontSize: 80, lineHeight: 1.15 }}>
          Last date tonight? Be ready to apply.
        </div>
        <div style={{ display: 'flex', fontSize: 36, color: '#0051d5' }}>
          Find the job · Prepare free · Get your photo ready
        </div>
      </div>
      <div style={{ display: 'flex', fontSize: 30, color: '#6e6e73' }}>
        Government and corporate jobs · Mock tests · Past papers · Typing
      </div>
    </div>,
    { width: 1200, height: 630 },
  );
}
