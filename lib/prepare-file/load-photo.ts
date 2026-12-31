// Decodes a photo the way it was taken (camera rotation applied).
export const loadPhoto = (file: Blob) =>
  createImageBitmap(file, { imageOrientation: 'from-image' });
