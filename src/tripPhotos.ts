// Editing a trip's photos, as pure functions over immutable arrays like
// the steps in tripEdit. A photo with no place yet is in the list but
// not on the map or in the file, as a step without a line is.
import type { BBox, LngLat, Photo } from "./map/types";

/** A photo as the editor holds it. */
export interface EditPhoto extends Omit<Photo, "lngLat"> {
  /** None until it is given a place on the map. */
  lngLat?: LngLat;
  /** It says it was taken somewhere off the map, so it waits for a place; never saved. */
  offMap?: boolean;
}

/** A copy made of a picked file, and where the file says it was taken. */
export interface Picked {
  file: string;
  width: number;
  height: number;
  lngLat: LngLat | null;
}

/** On the map and in the file: it has a place. */
export function placed(p: EditPhoto): p is EditPhoto & Photo {
  return !!p.lngLat;
}

/**
 * Photos for copies just made, in the order picked; a copy's name
 * without `.jpg` is its id. One taken outside `frame`, the map's edges,
 * waits for a place like one that says nothing of where it was taken.
 */
export function newPhotos(picked: Picked[], frame: BBox): EditPhoto[] {
  const [w, s, e, n] = frame;
  return picked.map(({ file, width, height, lngLat }) => {
    const photo: EditPhoto = { id: file.replace(/\.jpg$/, ""), file, width, height };
    if (!lngLat) return photo;
    if (lngLat[0] < w || lngLat[0] > e || lngLat[1] < s || lngLat[1] > n) return { ...photo, offMap: true };
    return { ...photo, lngLat };
  });
}

/** Gives photo `id` its place, or another; a stamp that was dragged stays where it was put. */
export function placePhoto(photos: EditPhoto[], id: string, at: LngLat): EditPhoto[] {
  return photos.map((p) => {
    if (p.id !== id) return p;
    const photo: EditPhoto = { ...p, lngLat: at };
    delete photo.offMap;
    return photo;
  });
}

/** Puts the middle of photo `id`'s stamp at `at`; only a photo with a place has a stamp. */
export function moveStamp(photos: EditPhoto[], id: string, at: LngLat): EditPhoto[] {
  return photos.map((p) => (p.id === id && placed(p) ? { ...p, stampAt: at } : p));
}

export function deletePhoto(photos: EditPhoto[], id: string): EditPhoto[] {
  return photos.filter((p) => p.id !== id);
}

export function setCaption(photos: EditPhoto[], id: string, caption: string): EditPhoto[] {
  return photos.map((p) => (p.id === id ? { ...p, caption } : p));
}

/** Photos as they were before the last change, keeping what is written on them now, as undoTo does for notes. */
export function undoPhotos(previous: EditPhoto[], current: EditPhoto[]): EditPhoto[] {
  if (previous === current) return current;
  const now = new Map(current.map((p) => [p.id, p]));
  return previous.map((p) => {
    const written = now.get(p.id);
    if (!written || written.caption === p.caption) return p;
    const photo = { ...p };
    if (written.caption === undefined) delete photo.caption;
    else photo.caption = written.caption;
    return photo;
  });
}

/** The photos as they are saved: those with a place, without editor fields. */
export function savedPhotos(photos: EditPhoto[]): Photo[] {
  return photos.filter(placed).map((p) => {
    const photo: Photo = { id: p.id, file: p.file, width: p.width, height: p.height, lngLat: p.lngLat };
    if (p.stampAt) photo.stampAt = p.stampAt;
    if (p.caption?.trim()) photo.caption = p.caption;
    return photo;
  });
}
