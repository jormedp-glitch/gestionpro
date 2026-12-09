// lib/domain/video.ts
//
// Helper para embeber videos de YouTube de forma segura (Ronda 4). Solo se
// embebe si el link es de youtube.com o youtu.be; si no, no se embebe.

/** Extrae el id de un video de YouTube; null si el link no es de YouTube. */
export function youtubeId(url: string | null | undefined): string | null {
  if (!url) return null;
  let parsed: URL;
  try {
    parsed = new URL(url.trim());
  } catch {
    return null;
  }
  if (parsed.protocol !== "https:" && parsed.protocol !== "http:") return null;
  const host = parsed.hostname.replace(/^www\./i, "").toLowerCase();

  if (host === "youtu.be") {
    const id = parsed.pathname.split("/").filter(Boolean)[0];
    return esIdValido(id) ? id : null;
  }
  if (host === "youtube.com" || host === "m.youtube.com") {
    if (parsed.pathname === "/watch") {
      const id = parsed.searchParams.get("v");
      return esIdValido(id) ? id : null;
    }
    const partes = parsed.pathname.split("/").filter(Boolean);
    if (partes[0] === "embed" || partes[0] === "shorts" || partes[0] === "v") {
      const id = partes[1];
      return esIdValido(id) ? id : null;
    }
  }
  return null;
}

/** Un id de YouTube tiene 11 caracteres alfanuméricos, `-` o `_`. */
function esIdValido(id: string | null | undefined): id is string {
  return typeof id === "string" && /^[A-Za-z0-9_-]{11}$/.test(id);
}

/** URL de embed sin cookies para el modal. */
export function youtubeEmbedUrl(id: string): string {
  return `https://www.youtube-nocookie.com/embed/${encodeURIComponent(id)}?autoplay=1&rel=0`;
}
