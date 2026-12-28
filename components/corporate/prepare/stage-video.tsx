'use client';

// Loads the YouTube player iframe only after the learner clicks to play.
import { useCallback, useState } from 'react';
import { durationText, TIER_LABELS } from '@/lib/corporate/prepare';
import type { CorporateStageVideo } from '@/lib/corporate/types';
import { Icon } from '../shared/icons';

// Government courses have a language instead of a channel and reason.
type Video = Pick<
  CorporateStageVideo,
  'youtubeId' | 'title' | 'durationSeconds' | 'thumbnailUrl' | 'tier'
> &
  (Pick<CorporateStageVideo, 'channelTitle' | 'why'> | { note: string });

export function StageVideo({ video }: { video: Video }) {
  const [playing, setPlaying] = useState(false);
  const duration = durationText(video.durationSeconds);
  // The play button goes away, so move focus to the player. Closing its stage
  // removes the player, or the sound would carry on out of sight.
  const player = useCallback((frame: HTMLIFrameElement | null) => {
    const stage = frame?.closest('details');
    if (!frame || !stage) return;
    frame.focus();
    const stop = () => {
      if (!stage.open) setPlaying(false);
    };
    stage.addEventListener('toggle', stop);
    return () => stage.removeEventListener('toggle', stop);
  }, []);

  return (
    <article className="corp-video-card">
      <div className="corp-video-media">
        {playing ? (
          <iframe
            ref={player}
            className="corp-video-frame"
            src={`https://www.youtube-nocookie.com/embed/${encodeURIComponent(video.youtubeId)}?autoplay=1&playsinline=1&rel=0`}
            title={video.title}
            allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture; web-share; fullscreen"
            // YouTube refuses to play without knowing which site asks.
            referrerPolicy="strict-origin-when-cross-origin"
            allowFullScreen
          />
        ) : (
          <button
            type="button"
            className="corp-video-poster"
            onClick={() => setPlaying(true)}
            aria-label={`Play ${video.title}`}
          >
            <img
              src={video.thumbnailUrl}
              alt=""
              loading="lazy"
              referrerPolicy="no-referrer"
            />
            <span className="corp-video-play" aria-hidden="true">
              <Icon name="play" size={22} filled />
            </span>
            {duration && (
              <span className="corp-video-duration">{duration}</span>
            )}
          </button>
        )}
      </div>
      <div className="corp-video-info">
        <span className="corp-video-tier" data-tier={video.tier}>
          {TIER_LABELS[video.tier]}
        </span>
        <p className="corp-video-title">{video.title}</p>
        <p className="corp-video-meta">
          {'note' in video
            ? video.note
            : `${video.channelTitle} · ${video.why}`}
        </p>
        {/* Liking, subscribing and comments only work on YouTube itself. */}
        <a
          className="corp-text-link"
          href={`https://www.youtube.com/watch?v=${encodeURIComponent(video.youtubeId)}`}
          target="_blank"
          rel="noopener noreferrer"
        >
          Watch on YouTube
        </a>
      </div>
    </article>
  );
}
