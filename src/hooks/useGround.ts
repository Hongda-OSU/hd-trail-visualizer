// A park's picture of the ground for the look its map is shown in:
// terrain shading under the dark look, an aerial photo under the
// satellite one. Read from disk when first wanted and kept for the few
// parks opened last.
import { useEffect, useMemo, useState } from "react";
import { api, type Ground } from "../api";
import type { GroundPicture } from "../map/basemap";
import { forest, type GroundKind, type MapStyle } from "../map/styles";
import type { Park } from "../map/types";

/** Pictures kept: both kinds of the last two parks. */
const KEEP = 4;
const urls = new Map<string, string>();

/** An object URL of the picture; `stamp` tells a re-downloaded one from the one before. */
async function pictureUrl(parkId: string, kind: GroundKind, stamp: string): Promise<string> {
  const key = `${parkId}:${kind}:${stamp}`;
  const kept = urls.get(key);
  if (kept) {
    // Used last, dropped last.
    urls.delete(key);
    urls.set(key, kept);
    return kept;
  }
  const bytes = await api.groundPicture(parkId, kind);
  const url = URL.createObjectURL(new Blob([bytes], { type: "image/jpeg" }));
  urls.set(key, url);
  for (const [old, oldUrl] of urls) {
    if (urls.size <= KEEP) break;
    urls.delete(old);
    URL.revokeObjectURL(oldUrl);
  }
  return url;
}

/**
 * The look to draw `park` in and the picture to lay under it. The
 * satellite look without an aerial photo, or until it is read, is the
 * dark look; any look without its picture draws on its paper.
 */
export function useGround(park: Park, picked: MapStyle): { look: MapStyle; ground?: GroundPicture } {
  const [info, setInfo] = useState<{ park: Park; ground: Ground | null } | null>(null);
  const [picture, setPicture] = useState<{ park: Park; kind: GroundKind; href: string } | null>(null);

  useEffect(() => {
    let live = true;
    api.groundInfo(park.id).then(
      (ground) => live && setInfo({ park, ground }),
      () => live && setInfo({ park, ground: null }),
    );
    return () => {
      live = false;
    };
  }, [park]);

  const has = info?.park === park ? info.ground : null;
  const want = picked.ground?.kind;
  let kind: GroundKind | undefined;
  if (has && want) {
    if (want === "aerial" && has.aerial) kind = "aerial";
    else if (has.relief) kind = "relief";
  }
  const stamp = has?.fetchedAt;

  useEffect(() => {
    if (!kind || !stamp) return;
    let live = true;
    pictureUrl(park.id, kind, stamp).then(
      (href) => live && setPicture({ park, kind, href }),
      // A picture that cannot be read is as one the park never had.
      () => undefined,
    );
    return () => {
      live = false;
    };
  }, [park, kind, stamp]);

  const ready = picture && picture.park === park && picture.kind === kind ? picture : null;
  const look = want === "aerial" && ready?.kind !== "aerial" ? forest : picked;
  const href = ready && look.ground?.kind === ready.kind ? ready.href : undefined;
  const bbox = has?.bbox;
  const ground = useMemo(() => (href && bbox ? { href, bbox } : undefined), [href, bbox]);
  return { look, ground };
}
