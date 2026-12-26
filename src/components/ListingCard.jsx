import React, { useEffect, useRef, useState } from 'react';
import { ArrowRight, Edit3, MapPin, Trash2 } from 'lucide-react';
import { getListingStatus } from '../listingUtils.js';
import { slugify } from '../seo.js';
import ListingImage from './ListingImage';

export function ImageSlider({ images, heightClass = 'h-40 md:h-48' }) {
  const [currentIndex, setCurrentIndex] = useState(0);
  const [isVisible, setIsVisible] = useState(false);
  const sliderRef = useRef(null);
  const validImages = images && images.length > 0
    ? images
    : ['https://images.unsplash.com/photo-1523275335684-37898b6baf30'];

  useEffect(() => {
    const slider = sliderRef.current;
    if (!slider) return;

    if (!('IntersectionObserver' in window)) {
      setIsVisible(true);
      return;
    }

    const observer = new IntersectionObserver(([entry]) => {
      setIsVisible(entry.isIntersecting);
    }, { rootMargin: '100px' });
    observer.observe(slider);

    return () => observer.disconnect();
  }, []);

  useEffect(() => {
    if (validImages.length <= 1 || !isVisible) return;
    const interval = setInterval(() => {
      setCurrentIndex((previous) => (previous + 1) % validImages.length);
    }, 4000);
    return () => clearInterval(interval);
  }, [validImages.length, isVisible]);

  const handleBoxClick = (event) => {
    event.stopPropagation();
    if (validImages.length > 1) {
      setCurrentIndex((previous) => (previous + 1) % validImages.length);
    }
  };

  return (
    <div
      ref={sliderRef}
      onClick={handleBoxClick}
      className={`relative ${heightClass} bg-gray-100 overflow-hidden cursor-pointer group`}
    >
      <ListingImage
        src={validImages[currentIndex]}
        alt="Listing slide"
        loading="lazy"
        decoding="async"
        className="h-full w-full object-cover transition-transform duration-500 group-hover:scale-105"
      />
      {validImages.length > 1 && (
        <div className="absolute bottom-2 right-2 bg-black/75 text-white text-[10px] px-2 py-0.5 rounded-full font-bold opacity-80 group-hover:opacity-100 transition shadow">
          📷 {currentIndex + 1}/{validImages.length} (Click for Next)
        </div>
      )}
    </div>
  );
}

export default function ListingCard({
  item,
  images,
  canModify,
  canDelete,
  isEditor,
  onOpen,
  onLocationClick,
  onEdit,
  onDelete,
}) {
  const { isSold, isUnavailable } = getListingStatus(item);
  const isNegotiable = item.negotiable ?? true;

  return (
    <article
      className={`listing-card group flex flex-col justify-between overflow-hidden rounded-2xl border border-slate-200/80 bg-white shadow-sm transition duration-200 hover:-translate-y-0.5 hover:border-slate-300 hover:shadow-xl hover:shadow-slate-900/[0.08] ${isUnavailable ? 'opacity-80' : ''}`}
    >
      <div>
        <div className="relative">
          <ImageSlider images={images} heightClass="h-48 md:h-56" />
          {item.is_urgent && (
            <span className="absolute left-3 top-3 z-10 rounded-lg bg-rose-600 px-2.5 py-1 text-[9px] font-extrabold uppercase tracking-wide text-white shadow-sm">
              Urgent
            </span>
          )}
          <span className={`absolute right-3 top-3 z-10 rounded-lg px-2.5 py-1 text-[9px] font-bold shadow-sm backdrop-blur-md ${isNegotiable ? 'bg-white/95 text-slate-700' : 'bg-slate-900/90 text-white'}`}>
            {isNegotiable ? 'Negotiable' : 'Fixed'}
          </span>
          {isUnavailable && (
            <div className="pointer-events-none absolute inset-0 z-20 flex items-center justify-center bg-black/40">
              <span className="rounded-full bg-red-600 px-3 py-1 text-xs font-black uppercase tracking-wider text-white shadow-lg">
                {isSold ? 'SOLD' : 'UNAVAILABLE'}
              </span>
            </div>
          )}
        </div>
        <div className="p-4">
          <div className="mb-1 text-lg font-extrabold tracking-tight text-slate-900">
            Rs. {item.price?.toLocaleString()}
          </div>
          <h3 className="mb-1 line-clamp-2 text-sm font-bold leading-5 text-slate-800 md:text-[15px]">
            <a
              href={`/listing/${encodeURIComponent(item.id)}`}
              onClick={(event) => onOpen(event, item)}
              className="hover:text-orange-700"
            >
              {item.title}
            </a>
          </h3>
          <p className="line-clamp-2 min-h-10 text-xs leading-5 text-slate-500">{item.description}</p>
        </div>
      </div>
      <div className="flex items-center justify-between border-t border-slate-100 px-4 pb-3.5 pt-3 text-xs text-slate-500">
        {item.city ? (
          <a
            href={`/location/${slugify(item.city)}`}
            onClick={(event) => onLocationClick(event, item.city)}
            className="flex min-w-0 items-center font-medium hover:text-orange-700"
          >
            <MapPin size={13} className="mr-1.5 shrink-0 text-orange-600" />
            <span className="truncate">{item.city}</span>
          </a>
        ) : (
          <span className="flex min-w-0 items-center font-medium">
            <MapPin size={13} className="mr-1.5 shrink-0 text-orange-600" />
            <span className="truncate">Nepal</span>
          </span>
        )}
        <div className="ml-2 flex shrink-0 items-center gap-2">
          {canModify && (
            <div className="flex items-center gap-1">
              {isEditor && (
                <button onClick={() => onEdit(item)} className="rounded-lg bg-blue-50 p-1.5 text-blue-600 transition hover:bg-blue-100" title="Edit">
                  <Edit3 size={12} />
                </button>
              )}
              {canDelete && (
                <button onClick={(event) => onDelete(event, item)} className="rounded-lg bg-rose-50 p-1.5 text-rose-600 transition hover:bg-rose-100" title="Delete">
                  <Trash2 size={12} />
                </button>
              )}
            </div>
          )}
          <a
            href={`/listing/${encodeURIComponent(item.id)}`}
            onClick={(event) => onOpen(event, item)}
            className="flex items-center gap-1 text-[11px] font-bold text-orange-700"
          >
            Details <ArrowRight size={13} />
          </a>
        </div>
      </div>
    </article>
  );
}
