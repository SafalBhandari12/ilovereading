import { memo, useEffect, useRef, useState } from 'react';
import { getAsset } from '../storage/assets';

const watched = new Map<Element, () => void>();
let observer: IntersectionObserver | undefined;

/** One observer for all covers. Calls back once, when the element comes near the window. */
function whenNear(element: Element, onNear: () => void) {
  observer ??= new IntersectionObserver((entries) => {
    for (const { target, isIntersecting } of entries) if (isIntersecting) watched.get(target)?.();
  }, { rootMargin: '600px' });
  watched.set(element, onNear);
  observer.observe(element);
  return () => {
    watched.delete(element);
    observer?.unobserve(element);
  };
}

const paletteCount = 8;

/** The same book always gets the same colour. */
const colourOf = (id: string) => Number.parseInt(id.slice(0, 6), 16) % paletteCount;

/** The cover of a book as a picture. Its title is always written beside it, so it says nothing to screen readers. */
export const Cover = memo(function Cover({ bookId, coverId, title, author }: {
  bookId: string;
  coverId: string | null;
  title: string;
  author: string | null;
}) {
  const frame = useRef<HTMLSpanElement>(null);
  const [picture, setPicture] = useState<{ coverId: string; url: string }>();

  useEffect(() => {
    if (!coverId || !frame.current) return;
    let url: string | undefined;
    let isGone = false;
    const stop = whenNear(frame.current, () => {
      stop();
      getAsset(coverId).then((asset) => {
        if (isGone || !asset) return;
        url = URL.createObjectURL(asset.blob);
        setPicture({ coverId, url });
      }, () => undefined);
    });
    return () => {
      isGone = true;
      stop();
      if (url) URL.revokeObjectURL(url);
    };
  }, [coverId]);

  const url = picture && picture.coverId === coverId ? picture.url : null;
  return (
    <span ref={frame} className="library-cover" data-colour={url ? undefined : colourOf(bookId)} aria-hidden="true">
      {url
        ? <img src={url} alt="" decoding="async" draggable={false} />
        : <span className="library-cover-words"><span dir="auto">{title}</span>{author && <span dir="auto">{author}</span>}</span>}
    </span>
  );
});
