'use client';

import React, { useEffect, useState } from 'react';
import { useWorkspace } from '@/components/providers/workspace-provider';
import { CreateAdButton } from '../create-ad-button';
import { PlacementPreviews } from '../placement-previews';
import styles from '../advertise.module.css';

export function AdEditor() {
  const { accountName, sessionChecked } = useWorkspace();
  const [businessName, setBusinessName] = useState('');
  const [image, setImage] = useState<File | null>(null);
  const [imageUrl, setImageUrl] = useState('');
  const [imageError, setImageError] = useState('');

  useEffect(() => {
    if (!image) {
      setImageUrl('');
      return;
    }
    const url = URL.createObjectURL(image);
    setImageUrl(url);
    return () => URL.revokeObjectURL(url);
  }, [image]);

  if (!sessionChecked) return <p role="status">Checking your sign-in…</p>;
  if (accountName === null) return <CreateAdButton inEditor />;

  return (
    <>
      <fieldset className={styles.editorFields}>
        <legend>Ad details</legend>
        <label>
          Business name
          <input
            type="text"
            name="businessName"
            autoComplete="organization"
            value={businessName}
            onChange={(event) => setBusinessName(event.target.value)}
          />
        </label>
        <label>
          Destination link
          <input
            type="url"
            name="destination"
            placeholder="https://example.com"
            pattern="https://.+"
            aria-describedby="destination-help"
          />
        </label>
        <p id="destination-help">
          Use the HTTPS page people should visit after clicking your ad.
        </p>
        <label>
          Ad image
          <input
            type="file"
            name="creative"
            accept="image/jpeg,image/png,image/webp"
            onChange={(event) => {
              const file = event.target.files?.[0] ?? null;
              if (
                file &&
                !['image/jpeg', 'image/png', 'image/webp'].includes(file.type)
              ) {
                setImageError('Choose a JPG, PNG, or WebP image.');
                setImage(null);
                event.target.value = '';
                return;
              }
              setImageError('');
              setImage(file);
            }}
          />
        </label>
        {imageError && <p role="alert">{imageError}</p>}
        <p>Preview only. Your image stays in this tab.</p>
      </fieldset>
      <PlacementPreviews
        creative={
          imageUrl
            ? { url: imageUrl, alt: businessName.trim() || 'Your ad image' }
            : undefined
        }
      />
    </>
  );
}
