// Decides the file list after the user picks or drops more files.
import { isPdf } from './file-types';

export function addFiles(current: File[], selected: File[]) {
  // A PDF is prepared on its own, so it cannot join a set of photos.
  return [...current, ...selected].some(isPdf)
    ? selected
    : [...current, ...selected];
}
