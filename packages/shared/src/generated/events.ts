/** Generated from contracts/events/image-optimize.v1.schema.json — do not edit. */
export interface ImageOptimizeEventV1 {
  version: 1;
  path: string;
  kind: "avatars" | "products" | "chat";
  filename: string;
  traceparent?: string;
}

export const IMAGE_OPTIMIZE_EVENT_VERSION = 1 as const;

export function validateImageOptimizeEvent(event: ImageOptimizeEventV1): boolean {
  return (
    event.version === IMAGE_OPTIMIZE_EVENT_VERSION &&
    event.path.length > 0 && !event.path.includes('..') &&
    (event.kind === 'avatars' || event.kind === 'products' || event.kind === 'chat') &&
    event.filename.length > 0 && event.path.split('/').pop() === event.filename
  );
}
