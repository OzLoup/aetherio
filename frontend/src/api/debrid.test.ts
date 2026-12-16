import { describe, expect, it, vi } from "vitest";

const post = vi.fn(async (_url: string, body: { hashes: string[] }) => ({
  data: { connected: true, items: Object.fromEntries(body.hashes.map((h) => [h, { ready: true }])) },
}));
vi.mock("./client", () => ({ api: { post } }));

const { torrentsStatus, STATUS_BATCH } = await import("./debrid");

describe("torrentsStatus", () => {
  it("splits big lists into batches the server accepts and merges the replies", async () => {
    const hashes = Array.from({ length: 650 }, (_, i) => i.toString(16).padStart(40, "0"));
    const res = await torrentsStatus([...hashes, hashes[0]]);
    expect(post).toHaveBeenCalledTimes(3);
    for (const call of post.mock.calls) expect(call[1].hashes.length).toBeLessThanOrEqual(STATUS_BATCH);
    expect(Object.keys(res.items)).toHaveLength(650);
    expect(res.connected).toBe(true);
  });
});
