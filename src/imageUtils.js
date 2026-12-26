const heicConversionsInFlight = new Map();

export function isHeicImage(image) {
  const name = typeof image === 'string' ? image : image?.name || '';
  const type = typeof image === 'string' ? '' : image?.type || '';
  return /\.hei[cf](?:$|[?#])/i.test(name) || /^image\/hei[cf]/i.test(type);
}

export async function convertHeicToJpeg(blob) {
  const { default: heic2any } = await import('heic2any');
  const converted = await heic2any({
    blob,
    toType: 'image/jpeg',
    quality: 0.82,
  });
  const jpegBlob = Array.isArray(converted) ? converted[0] : converted;
  if (!(jpegBlob instanceof Blob)) {
    throw new Error('HEIC conversion did not return an image.');
  }
  return jpegBlob;
}

export async function fetchAndConvertHeicToJpeg(url) {
  let conversion = heicConversionsInFlight.get(url);
  if (!conversion) {
    conversion = (async () => {
      const response = await fetch(url);
      if (!response.ok) {
        throw new Error(`Failed to fetch HEIC image (${response.status}).`);
      }
      return convertHeicToJpeg(await response.blob());
    })();
    heicConversionsInFlight.set(url, conversion);
  }

  try {
    return await conversion;
  } finally {
    if (heicConversionsInFlight.get(url) === conversion) {
      heicConversionsInFlight.delete(url);
    }
  }
}
