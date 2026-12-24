import React from 'react';
import { ArrowRight, Flame, MapPin } from 'lucide-react';

export default function HotSalesSection({ items, imagesForListing, onOpen }) {
  if (!items.length) return null;

  return (
    <section
      aria-labelledby="hot-sales-heading"
      className="mb-7 overflow-hidden rounded-3xl bg-gradient-to-br from-slate-950 via-slate-900 to-orange-950 p-4 shadow-xl shadow-orange-950/10 sm:p-6"
    >
      <div className="mb-4 flex flex-wrap items-end justify-between gap-3">
        <div>
          <span className="inline-flex items-center gap-1.5 rounded-full bg-rose-600 px-2.5 py-1 text-[10px] font-black uppercase tracking-wider text-white">
            <Flame size={12} fill="currentColor" /> Hot Sales
          </span>
          <h2 id="hot-sales-heading" className="mt-2 text-xl font-black tracking-tight text-white sm:text-2xl">
            Deals worth a closer look
          </h2>
        </div>
        <p className="text-xs font-medium text-orange-100/75">Handpicked on Kinmel</p>
      </div>

      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-3">
        {items.map((item, index) => {
          const image = imagesForListing(item)[0];
          const href = `/listing/${encodeURIComponent(item.id)}`;
          const openListing = (event) => onOpen(event, item);

          return (
            <article
              key={item.id}
              className="overflow-hidden rounded-2xl border border-white/10 bg-white shadow-lg shadow-black/20"
            >
              <a
                href={href}
                onClick={openListing}
                aria-label={`View ${item.title}`}
                className="group relative block h-44 overflow-hidden bg-slate-200 sm:h-48"
              >
                {image ? (
                  <img
                    src={image}
                    alt={item.title}
                    loading={index === 0 ? 'eager' : 'lazy'}
                    decoding="async"
                    className="hot-sale-image h-full w-full object-cover transition-transform duration-500 group-hover:scale-105"
                  />
                ) : (
                  <div className="flex h-full items-center justify-center bg-gradient-to-br from-orange-100 to-amber-200 text-orange-800">
                    <Flame size={34} />
                  </div>
                )}
                <span className="absolute left-3 top-3 inline-flex items-center gap-1 rounded-lg bg-rose-600 px-2.5 py-1 text-[9px] font-black uppercase tracking-wider text-white shadow-md">
                  <Flame size={11} fill="currentColor" /> Hot Sale
                </span>
              </a>

              <div className="p-4">
                <p className="text-lg font-black text-orange-700">
                  NPR {Number(item.price || 0).toLocaleString('en-IN')}
                </p>
                <h3 className="mt-0.5 line-clamp-1 text-sm font-bold text-slate-900">
                  <a href={href} onClick={openListing} className="hover:text-orange-700">
                    {item.title}
                  </a>
                </h3>
                <p className="mt-1 flex items-center gap-1 text-xs text-slate-500">
                  <MapPin size={13} className="shrink-0 text-orange-600" />
                  <span className="truncate">{item.city || 'Nepal'}</span>
                </p>
                <a
                  href={href}
                  onClick={openListing}
                  className="mt-3 inline-flex items-center gap-1.5 rounded-xl bg-orange-600 px-3.5 py-2 text-xs font-bold text-white transition hover:bg-orange-700"
                >
                  View details <ArrowRight size={14} />
                </a>
              </div>
            </article>
          );
        })}
      </div>
    </section>
  );
}
