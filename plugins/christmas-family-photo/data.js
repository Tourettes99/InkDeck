import { photoUrl } from '../../server/src/photos.js';

export default async function fetchData() {
  return {
    photoDataUrl: photoUrl('christmas.jpg'),
    loadedAt: new Date().toISOString(),
  };
}
