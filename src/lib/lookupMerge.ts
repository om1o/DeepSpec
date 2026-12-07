import type { ChatMessage, Lookup } from "../types";
import { withLatestInspection } from "./partInspection";

export function withMergedChatHistory(local: Lookup, remoteHistory: ChatMessage[]): Lookup {
  if (!remoteHistory.length) return local;
  const messagesById = new Map([...remoteHistory, ...local.chatHistory].map((message) => [message.id, message]));
  const timestamp = (message: ChatMessage) => Date.parse(message.timestamp) || 0;
  const chatHistory = [...messagesById.values()].sort((a, b) => timestamp(a) - timestamp(b));
  return { ...local, chatHistory };
}

export function mergeCloudLookup(local: Lookup, remote: Lookup): Lookup {
  // Keep the local cloudRevision: this merge retains local analysis/feedback.
  // Adopting the remote revision would authorize stale fields to overwrite it.
  const merged = withLatestInspection(local, remote);
  // Device photos are durable. Cached cloud URLs expire, so use the newly
  // signed URL when available without replacing a photo with the cloud fallback.
  const refresh = (current: string, incoming?: string) => /^https?:\/\//i.test(current) && incoming && /^https?:\/\//i.test(incoming) ? incoming : current;
  // A cover frame can also contain the cached brand placeholder. Recover that
  // frame while preserving device pixels and the intentional empty cutouts below.
  const frameImage = !/^(data:|blob:)/i.test(local.frame.imageBase64) && /^https?:\/\//i.test(remote.frame.imageBase64)
    ? remote.frame.imageBase64 : local.frame.imageBase64;
  const sameSelection = (a: Pick<Lookup, "focusBox" | "focusMode" | "selectedPart">, b: Pick<Lookup, "focusBox" | "focusMode" | "selectedPart">) => JSON.stringify(a.focusBox) === JSON.stringify(b.focusBox) && a.focusMode === b.focusMode
    && JSON.stringify(a.selectedPart) === JSON.stringify(b.selectedPart);
  const sameSelectedPart = JSON.stringify(local.selectedPart) === JSON.stringify(remote.selectedPart);
  return { ...merged,
    frame: { ...local.frame, imageBase64: frameImage },
    ...(local.photos ? { photos: local.photos.map((photo) => {
      if (photo.id === local.selectedPart?.cropPhotoId && !sameSelectedPart) return photo;
      const match = remote.photos?.find((p) => p.id === photo.id && p.capturedAt === photo.capturedAt);
      return { ...photo, imageBase64: refresh(photo.imageBase64, match?.imageBase64) };
    }) } : {}),
    ...(local.isolatedObjects ? { isolatedObjects: local.isolatedObjects.map((object) => {
      const matches = remote.isolatedObjects?.filter((o) => o.name === object.name && o.category === object.category
        && o.primary === object.primary && o.correctedAt === object.correctedAt && sameSelection(o, object));
      return { ...object, isolatedImageBase64: refresh(object.isolatedImageBase64, matches?.length === 1 ? matches[0].isolatedImageBase64 : undefined) };
    }) } : {}),
    ...(local.isolatedImageBase64 !== undefined ? { isolatedImageBase64: refresh(local.isolatedImageBase64, sameSelection(local, remote) ? remote.isolatedImageBase64 : undefined) } : {}),
  };
}
