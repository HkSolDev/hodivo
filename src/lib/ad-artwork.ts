import { createHash } from 'node:crypto';
import {
  chmod,
  constants,
  copyFile,
  mkdir,
  readFile,
  rm,
  writeFile,
} from 'node:fs/promises';
import {
  copyR2Object,
  R2CopyError,
  requestR2Object,
  resolveR2Config,
} from './r2-client.js';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

export const adUuid =
  /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;

// The file of a campaign's first image, and of every campaign that was never edited.
const FIRST_CAMPAIGN_FILE = 'artwork.json';

// Each edited image gets its own file, named in the campaign's creative.
export function campaignArtworkFile(creative: unknown): string {
  return creative !== null &&
    typeof creative === 'object' &&
    'artworkFile' in creative &&
    typeof creative.artworkFile === 'string'
    ? creative.artworkFile
    : FIRST_CAMPAIGN_FILE;
}

export function isArtworkFile(
  kind: ArtworkKind,
  file: unknown,
): file is string {
  return (
    typeof file === 'string' &&
    (adUuid.test(file) || (kind === 'campaign' && file === FIRST_CAMPAIGN_FILE))
  );
}

export function adArtworkDirectory(
  kind: 'draft' | 'campaign',
  authUserId: string,
  id: string,
) {
  if (!adUuid.test(id)) throw new Error('Invalid artwork ID.');
  // Keep campaign snapshots outside draft expiry cleanup.
  const owner = createHash('sha256').update(authUserId).digest('hex');
  const root =
    kind === 'draft'
      ? 'hodivo-local-ad-artwork'
      : 'hodivo-local-campaign-artwork';
  return join(tmpdir(), root, owner, id);
}

type ArtworkKind = 'draft' | 'campaign';

export function adArtworkPrefix(kind: ArtworkKind, owner: string, id: string) {
  if (!adUuid.test(id)) throw new Error('Invalid artwork ID.');
  return `${kind}/${createHash('sha256').update(owner).digest('hex')}/${id}/`;
}

function privateR2Config() {
  const bucket = process.env.AD_ARTWORK_R2_BUCKET?.trim();
  const accessKeyId = process.env.AD_ARTWORK_R2_ACCESS_KEY_ID?.trim();
  const secretAccessKey = process.env.AD_ARTWORK_R2_SECRET_ACCESS_KEY?.trim();
  if (!bucket && !accessKeyId && !secretAccessKey) return null;
  if (!bucket || !accessKeyId || !secretAccessKey)
    throw new Error('Incomplete private artwork R2 configuration.');
  if (bucket === process.env.R2_BUCKET?.trim())
    throw new Error('Artwork requires a separate private bucket.');
  return resolveR2Config(process.env, { bucket, accessKeyId, secretAccessKey });
}

export async function readAdDraftArtwork(
  owner: string,
  id: string,
  revision: string,
) {
  if (!adUuid.test(revision)) throw new Error('Invalid artwork revision.');
  const config = privateR2Config();
  if (config) {
    const result = await requestR2Object(
      config,
      'GET',
      adArtworkPrefix('draft', owner, id) + revision,
    );
    if (result.ok) return result.text();
    if (result.status !== 404) throw new Error('Could not read draft artwork.');
  }
  // Existing local drafts can still be resumed on their original API host.
  return readFile(
    join(adArtworkDirectory('draft', owner, id), revision),
    'utf8',
  );
}

export async function writeAdArtwork(
  kind: ArtworkKind,
  owner: string,
  id: string,
  revision: string,
  artwork: string,
) {
  if (!isArtworkFile(kind, revision))
    throw new Error('Invalid artwork revision.');
  const config = privateR2Config();
  if (config) {
    const result = await requestR2Object(
      config,
      'PUT',
      adArtworkPrefix(kind, owner, id) + revision,
      artwork,
    );
    if (!result.ok) throw new Error('Could not save artwork.');
    return;
  }
  const directory = adArtworkDirectory(kind, owner, id);
  await mkdir(directory, { recursive: true, mode: 0o700 });
  await writeFile(join(directory, revision), artwork, {
    flag: 'wx',
    mode: 0o600,
  });
}

export async function readAdCampaignArtwork(
  owner: string,
  id: string,
  revision = FIRST_CAMPAIGN_FILE,
) {
  if (!isArtworkFile('campaign', revision))
    throw new Error('Invalid artwork revision.');
  const config = privateR2Config();
  if (config) {
    const result = await requestR2Object(
      config,
      'GET',
      adArtworkPrefix('campaign', owner, id) + revision,
    );
    if (result.ok) return result.text();
    if (result.status !== 404)
      throw new Error('Could not read campaign artwork.');
  }
  return readFile(
    join(adArtworkDirectory('campaign', owner, id), revision),
    'utf8',
  );
}

// Copies the selected draft image revision to a campaign file inside R2
// without downloading it through the API, falls back to local disk for legacy drafts
// when R2 returns NoSuchKey, and uses an exclusive local file copy when R2 is not configured.
export async function copyAdDraftArtworkToCampaign(
  owner: string,
  draftId: string,
  revision: string,
  campaignId: string,
  file = FIRST_CAMPAIGN_FILE,
): Promise<void> {
  if (!adUuid.test(revision) || !isArtworkFile('campaign', file))
    throw new Error('Invalid artwork revision.');
  const sourceKey = adArtworkPrefix('draft', owner, draftId) + revision;
  const destinationKey = adArtworkPrefix('campaign', owner, campaignId) + file;
  const config = privateR2Config();
  if (config) {
    try {
      await copyR2Object(config, sourceKey, destinationKey);
      return;
    } catch (err) {
      if (
        err instanceof R2CopyError &&
        err.status === 404 &&
        (!err.code || err.code === 'NoSuchKey')
      ) {
        // Legacy local drafts can still be promoted from their original API host.
        const artwork = await readFile(
          join(adArtworkDirectory('draft', owner, draftId), revision),
          'utf8',
        );
        await writeAdArtwork('campaign', owner, campaignId, file, artwork);
        return;
      }
      throw err;
    }
  }
  const srcPath = join(adArtworkDirectory('draft', owner, draftId), revision);
  const destDir = adArtworkDirectory('campaign', owner, campaignId);
  const destPath = join(destDir, file);
  await mkdir(destDir, { recursive: true, mode: 0o700 });
  await copyFile(srcPath, destPath, constants.COPYFILE_EXCL);
  await chmod(destPath, 0o600);
}

export async function removeAdArtworkRevision(
  kind: ArtworkKind,
  owner: string,
  id: string,
  revision: string,
): Promise<void> {
  if (!isArtworkFile(kind, revision))
    throw new Error('Invalid artwork revision.');
  const config = privateR2Config();
  if (config) {
    const removed = await requestR2Object(
      config,
      'DELETE',
      adArtworkPrefix(kind, owner, id) + revision,
    );
    if (!removed.ok && removed.status !== 404)
      throw new Error(`Could not remove ${kind} artwork.`);
  }
  await rm(join(adArtworkDirectory(kind, owner, id), revision), {
    force: true,
  });
}

export async function removeAdArtwork(
  kind: ArtworkKind,
  owner: string,
  id: string,
) {
  const config = privateR2Config();
  if (config) {
    const prefix = adArtworkPrefix(kind, owner, id);
    if (kind === 'campaign') {
      // Only campaigns that were never saved are removed here, so there is no
      // edited image to find.
      const removed = await requestR2Object(
        config,
        'DELETE',
        prefix + FIRST_CAMPAIGN_FILE,
      );
      if (!removed.ok && removed.status !== 404)
        throw new Error('Could not remove campaign artwork.');
    } else {
      await removeDraftObjects(config, prefix);
    }
  }
  await rm(adArtworkDirectory(kind, owner, id), {
    recursive: true,
    force: true,
  });
}

async function removeDraftObjects(
  config: NonNullable<ReturnType<typeof privateR2Config>>,
  prefix: string,
) {
  // Leave time for the expiry transaction to finish after the R2 requests.
  const signal = AbortSignal.timeout(7000);
  // Deleting each page lets the next request start at the first remaining key.
  while (true) {
    const listed = await requestR2Object(
      config,
      'GET',
      '',
      undefined,
      new URLSearchParams({
        'list-type': '2',
        prefix,
      }),
      signal,
    );
    if (!listed.ok) throw new Error('Could not list draft artwork.');
    const xml = await listed.text();
    if (!xml.includes('<ListBucketResult'))
      throw new Error('Invalid artwork listing.');
    const keys = [...xml.matchAll(/<Key>([^<]+)<\/Key>/g)].map(
      (entry) => entry[1],
    );
    if (!keys.length) return;
    for (const key of keys) {
      if (!key.startsWith(prefix) || !adUuid.test(key.slice(prefix.length)))
        throw new Error('Unexpected artwork key.');
      const removed = await requestR2Object(
        config,
        'DELETE',
        key,
        undefined,
        undefined,
        signal,
      );
      if (!removed.ok && removed.status !== 404)
        throw new Error('Could not remove draft artwork.');
    }
  }
}

export const AD_DRAFT_LIFETIME_MS = 7 * 24 * 60 * 60 * 1000;

export function getAdDraftCutoff() {
  return new Date(Date.now() - AD_DRAFT_LIFETIME_MS);
}

export function isLocalAdvertiserEnabled() {
  return (
    process.env.NODE_ENV === 'development' &&
    process.env.HODIVO_LOCAL_AUTH === '1'
  );
}

export function isAdDraftsEnabled() {
  if (isLocalAdvertiserEnabled()) return true;
  if (process.env.AD_DRAFTS_ENABLED !== '1') return false;
  try {
    return privateR2Config() !== null;
  } catch {
    return false;
  }
}
