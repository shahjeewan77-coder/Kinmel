import React, { useEffect, useRef, useState } from 'react';
import { fetchAndConvertHeicToJpeg, isHeicImage } from '../imageUtils.js';

export default function ListingImage({ src, alt = '', className = '', ...imageProps }) {
  const [imageSrc, setImageSrc] = useState(src);
  const [isConverting, setIsConverting] = useState(false);
  const [hasError, setHasError] = useState(false);
  const conversionStarted = useRef(false);
  const objectUrl = useRef(null);
  const activeSource = useRef(src);
  const isMounted = useRef(true);
  activeSource.current = src;

  useEffect(() => {
    isMounted.current = true;
    setImageSrc(src);
    setIsConverting(false);
    setHasError(false);
    conversionStarted.current = false;

    return () => {
      isMounted.current = false;
      if (objectUrl.current) {
        URL.revokeObjectURL(objectUrl.current);
        objectUrl.current = null;
      }
    };
  }, [src]);

  const handleError = async () => {
    if (isHeicImage(src) && !conversionStarted.current) {
      conversionStarted.current = true;
      setIsConverting(true);
      try {
        const jpegBlob = await fetchAndConvertHeicToJpeg(src);
        if (!isMounted.current || activeSource.current !== src) return;
        objectUrl.current = URL.createObjectURL(jpegBlob);
        setImageSrc(objectUrl.current);
        setIsConverting(false);
      } catch (error) {
        console.error('Unable to convert HEIC listing image.', error);
        if (isMounted.current && activeSource.current === src) {
          setIsConverting(false);
          setHasError(true);
        }
      }
      return;
    }

    console.error(`Unable to load listing image: ${src}`);
    setHasError(true);
  };

  if (isConverting || hasError) {
    return (
      <div
        className={`${className} ${isConverting ? 'animate-pulse bg-slate-200' : 'bg-slate-100'}`}
        role="img"
        aria-label={alt || (isConverting ? 'Loading image' : 'Image unavailable')}
      />
    );
  }

  return (
    <img
      {...imageProps}
      src={imageSrc}
      alt={alt}
      className={className}
      onError={handleError}
    />
  );
}
