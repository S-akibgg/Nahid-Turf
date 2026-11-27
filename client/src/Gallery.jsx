import { useEffect, useMemo, useRef, useState } from 'react';
import { api, apiBase } from './api.js';
import { GALLERY_ITEMS as FALLBACK_ITEMS } from './heroSlides.js';
import './gallery.css';

const AUTO_PREVIEW_MS = 5200;
const mediaUrl = (url) => (typeof url === 'string' && url.startsWith('/api/') ? apiBase() + url : url);

const fallback = (e) => {
  e.currentTarget.onerror = null;
  e.currentTarget.src = '/turf-placeholder.svg';
};

function matchesCategory(item, category) {
  return category === 'All' || item.categories.includes(category);
}

export default function GalleryPage() {
  const [filter, setFilter] = useState('All');
  const [index, setIndex] = useState(0);
  const [playing, setPlaying] = useState(true);
  const [progressKey, setProgressKey] = useState(0);
  const [lightboxIndex, setLightboxIndex] = useState(null);
  const closeButtonRef = useRef(null);
  // Files dropped into client/public/media/gallery/ are served by /api/gallery.
  // Keep the built-in items as a fallback if that folder is empty or unreachable.
  const [items, setItems] = useState(FALLBACK_ITEMS);

  useEffect(() => {
    let cancelled = false;
    api('/gallery').then((r) => {
      if (!cancelled && Array.isArray(r?.items) && r.items.length) setItems(r.items);
    }).catch(() => {});
    return () => { cancelled = true; };
  }, []);

  const categories = useMemo(() => {
    const extra = [];
    for (const item of items) {
      for (const c of item.categories || []) {
        if (!['Photos', 'Videos'].includes(c) && !extra.includes(c)) extra.push(c);
      }
    }
    return [
      'All',
      ...(items.some((item) => item.type === 'photo') ? ['Photos'] : []),
      ...(items.some((item) => item.type === 'video') ? ['Videos'] : []),
      ...extra,
    ];
  }, [items]);

  useEffect(() => {
    if (filter !== 'All' && !categories.includes(filter)) setFilter('All');
  }, [categories, filter]);

  const filteredItems = useMemo(
    () => items.filter((item) => matchesCategory(item, filter)),
    [items, filter]
  );

  useEffect(() => {
    setIndex(0);
    setProgressKey((k) => k + 1);
  }, [filter]);

  useEffect(() => {
    if (!filteredItems.length) return;
    if (index >= filteredItems.length) setIndex(0);
  }, [filteredItems, index]);

  const activeItem = filteredItems[index] || filteredItems[0] || null;

  useEffect(() => {
    if (!playing || filteredItems.length <= 1 || lightboxIndex !== null) return undefined;
    const id = window.setTimeout(() => {
      setIndex((i) => (i + 1) % filteredItems.length);
      setProgressKey((k) => k + 1);
    }, AUTO_PREVIEW_MS);
    return () => window.clearTimeout(id);
  }, [playing, index, filteredItems.length, lightboxIndex, progressKey]);

  const goTo = (nextIndex) => {
    if (!filteredItems.length) return;
    const total = filteredItems.length;
    const normalized = ((nextIndex % total) + total) % total;
    setIndex(normalized);
    setProgressKey((k) => k + 1);
  };

  const openLightbox = (itemId) => {
    const i = filteredItems.findIndex((item) => item.id === itemId);
    if (i >= 0) setLightboxIndex(i);
  };

  const closeLightbox = () => setLightboxIndex(null);

  const lightboxItem = lightboxIndex === null ? null : filteredItems[lightboxIndex] || null;

  useEffect(() => {
    if (lightboxIndex === null) return undefined;
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    const onKeyDown = (e) => {
      if (e.key === 'Escape') closeLightbox();
      if (e.key === 'ArrowRight') setLightboxIndex((i) => (i === null ? 0 : (i + 1) % filteredItems.length));
      if (e.key === 'ArrowLeft') setLightboxIndex((i) => (i === null ? 0 : (i - 1 + filteredItems.length) % filteredItems.length));
    };
    window.addEventListener('keydown', onKeyDown);
    const id = window.setTimeout(() => closeButtonRef.current?.focus(), 0);
    return () => {
      document.body.style.overflow = prevOverflow;
      window.removeEventListener('keydown', onKeyDown);
      window.clearTimeout(id);
    };
  }, [lightboxIndex, filteredItems.length]);

  return (
    <section id="gallery" className="gallerySec galleryPage" aria-labelledby="galleryTitle">
      <div className="galleryHead">
        <span className="galleryKicker">Under the lights</span>
        <h2 id="galleryTitle">Matchday, <em>frame by frame.</em></h2>
        <p>
          Photos, videos, and match highlights from Nahid Turf — browse the showcase,
          filter the collection, and open any moment for a closer look.
        </p>
      </div>

      <div className="galleryShowcase card" aria-label="Auto-preview showcase">
        {activeItem ? (
          <>
            <div className="galleryPreviewStage">
              <div key={activeItem.id + '-' + progressKey} className="galleryPreviewMedia">
                {activeItem.type === 'video' ? (
                  <video
                    src={mediaUrl(activeItem.src)}
                    poster={mediaUrl(activeItem.poster)}
                    muted
                    autoPlay
                    loop
                    playsInline
                    preload="metadata"
                    aria-label={activeItem.title}
                  />
                ) : (
                  <img src={mediaUrl(activeItem.src)} alt={activeItem.title} onError={fallback} />
                )}
              </div>
              <div className="galleryPreviewOverlay">
                <span className="galleryPreviewBadge">
                  {activeItem.type === 'video' ? 'Video highlight' : 'Photo'}
                </span>
                <div className="galleryPreviewCopy">
                  <h3>{activeItem.title}</h3>
                  <p>{activeItem.caption}</p>
                </div>
              </div>
              <button
                type="button"
                className="galleryPreviewOpen"
                onClick={() => openLightbox(activeItem.id)}
                aria-label={`Open ${activeItem.title} in lightbox`}
              >
                View larger
              </button>
            </div>

            <div className="galleryPreviewBar" aria-hidden="true">
              <span
                key={`bar-${activeItem.id}-${progressKey}-${playing ? 'play' : 'pause'}-${lightboxIndex === null ? 'open' : 'modal'}`}
                className={playing && filteredItems.length > 1 && lightboxIndex === null ? 'run' : 'paused'}
                style={{ animationDuration: `${AUTO_PREVIEW_MS}ms` }}
              />
            </div>

            <div className="galleryPreviewControls">
              <div className="galleryPreviewMeta">
                <b>{String(index + 1).padStart(2, '0')}</b>
                <span>/ {String(filteredItems.length).padStart(2, '0')}</span>
              </div>
              <div className="galleryControlButtons" role="group" aria-label="Showcase controls">
                <button type="button" onClick={() => goTo(index - 1)} aria-label="Previous item">Previous</button>
                <button
                  type="button"
                  className="primary"
                  onClick={() => setPlaying((p) => !p)}
                  aria-pressed={!playing}
                  aria-label={playing ? 'Pause auto-preview' : 'Play auto-preview'}
                >
                  {playing ? 'Pause' : 'Play'}
                </button>
                <button type="button" onClick={() => goTo(index + 1)} aria-label="Next item">Next</button>
              </div>
            </div>
          </>
        ) : (
          <p className="galleryEmpty">No items in this category yet.</p>
        )}
      </div>

      <div className="galleryFilters" role="group" aria-label="Gallery categories">
        {categories.map((category) => (
          <button
            key={category}
            type="button"
            className={'galleryFilterBtn' + (filter === category ? ' active' : '')}
            onClick={() => setFilter(category)}
            aria-pressed={filter === category}
          >
            {category}
          </button>
        ))}
      </div>

      <div className="galleryGrid galleryCardGrid">
        {filteredItems.map((item) => (
          <button
            key={item.id}
            type="button"
            className={'galleryCard' + (activeItem?.id === item.id ? ' current' : '')}
            onClick={() => openLightbox(item.id)}
          >
            <span className="galleryCardMedia">
              {item.type === 'video' ? (
                <>
                  <video src={mediaUrl(item.src)} poster={mediaUrl(item.poster)} muted playsInline preload="metadata" />
                  <span className="galleryPlayBadge" aria-hidden="true">▶</span>
                </>
              ) : (
                <img src={mediaUrl(item.src)} alt="" loading="lazy" onError={fallback} />
              )}
            </span>
            <span className="galleryCardBody">
              <span className="galleryCardType">{item.type === 'video' ? 'Video' : 'Photo'}</span>
              <span className="galleryCardTitle">{item.title}</span>
              <span className="galleryCardCaption">{item.caption}</span>
              <span className="galleryCardTags">
                {item.categories.map((c) => (
                  <span key={c} className="galleryTag">{c}</span>
                ))}
              </span>
            </span>
          </button>
        ))}
      </div>

      {lightboxItem && (
        <div className="galleryLightbox" role="dialog" aria-modal="true" aria-label={lightboxItem.title} onClick={closeLightbox}>
          <div className="galleryLightboxInner" onClick={(e) => e.stopPropagation()}>
            <div className="galleryLightboxTop">
              <div>
                <p className="galleryLightboxType">{lightboxItem.type === 'video' ? 'Video highlight' : 'Photo'}</p>
                <h3>{lightboxItem.title}</h3>
              </div>
              <button ref={closeButtonRef} type="button" className="galleryLightboxClose" onClick={closeLightbox} aria-label="Close lightbox">
                ×
              </button>
            </div>
            <div className="galleryLightboxMedia">
              {lightboxItem.type === 'video' ? (
                <video src={mediaUrl(lightboxItem.src)} poster={mediaUrl(lightboxItem.poster)} controls autoPlay playsInline />
              ) : (
                <img src={mediaUrl(lightboxItem.src)} alt={lightboxItem.title} onError={fallback} />
              )}
            </div>
            <div className="galleryLightboxBottom">
              <p>{lightboxItem.caption}</p>
              <div className="galleryLightboxNav">
                <button type="button" onClick={() => setLightboxIndex((i) => (i - 1 + filteredItems.length) % filteredItems.length)}>
                  Previous
                </button>
                <span>{lightboxIndex + 1} / {filteredItems.length}</span>
                <button type="button" onClick={() => setLightboxIndex((i) => (i + 1) % filteredItems.length)}>
                  Next
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </section>
  );
}
