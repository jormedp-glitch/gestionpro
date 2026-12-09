// lib/domain/video.test.ts
//
// Validación y extracción de ids de YouTube para embeber sin cookies.

import { describe, expect, it } from "vitest";
import { youtubeEmbedUrl, youtubeId } from "./video";

describe("youtubeId", () => {
  it("acepta youtu.be, watch, embed y shorts", () => {
    expect(youtubeId("https://youtu.be/dQw4w9WgXcQ")).toBe("dQw4w9WgXcQ");
    expect(youtubeId("https://www.youtube.com/watch?v=dQw4w9WgXcQ")).toBe(
      "dQw4w9WgXcQ",
    );
    expect(youtubeId("https://www.youtube.com/embed/dQw4w9WgXcQ")).toBe(
      "dQw4w9WgXcQ",
    );
    expect(youtubeId("https://youtube.com/shorts/dQw4w9WgXcQ")).toBe(
      "dQw4w9WgXcQ",
    );
  });

  it("rechaza links que no son de YouTube o ids inválidos", () => {
    expect(youtubeId("https://vimeo.com/123")).toBeNull();
    expect(youtubeId("https://youtube.com/watch?v=corto")).toBeNull();
    expect(youtubeId("no-es-url")).toBeNull();
    expect(youtubeId(null)).toBeNull();
    expect(youtubeId("")).toBeNull();
  });
});

describe("youtubeEmbedUrl", () => {
  it("usa youtube-nocookie y autoplay", () => {
    expect(youtubeEmbedUrl("dQw4w9WgXcQ")).toBe(
      "https://www.youtube-nocookie.com/embed/dQw4w9WgXcQ?autoplay=1&rel=0",
    );
  });
});
