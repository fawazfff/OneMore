// Video storage adapter. Today it wraps Workers KV, because KV works on the
// free plan with no payment method on the account. To move to R2 later,
// write an R2VideoStorage with the same three methods and swap the
// constructor call in src/index.js. Nothing else changes.

export class KvVideoStorage {
  constructor(kv) {
    this.kv = kv;
  }

  async put(key, arrayBuffer, contentType) {
    await this.kv.put(key, arrayBuffer, { metadata: { contentType } });
  }

  async get(key) {
    const { value, metadata } = await this.kv.getWithMetadata(key, { type: "arrayBuffer" });
    if (!value) return null;
    return { body: value, contentType: metadata?.contentType || "video/mp4" };
  }

  async delete(key) {
    await this.kv.delete(key);
  }
}

export const MAX_VIDEO_BYTES = 20 * 1024 * 1024; // 20MB, stated in the UI before upload
