import { describe, expect, it, vi } from "vitest";
import { getOwnNegocios } from "@/lib/auth/dal";
import { requireNegocio } from "./negocio";

const { maybeSingle, inFilter } = vi.hoisted(() => ({
  maybeSingle: vi.fn(),
  inFilter: vi.fn().mockReturnThis(),
}));

vi.mock("@/lib/supabase/server", () => ({
  createClient: () => ({
    auth: { getUser: () => ({ data: { user: { id: "member" } } }) },
    from: () => ({
      select: vi.fn().mockReturnThis(),
      eq: vi.fn().mockReturnThis(),
      in: inFilter,
      order: () => ({ data: [] }),
      maybeSingle,
    }),
  }),
}));

describe("private business availability", () => {
  it("limits the member's panel query to the active business types", async () => {
    await getOwnNegocios();
    expect(inFilter).toHaveBeenCalledWith("rubro", [
      "profesor",
      "peluqueria",
      "servicio_tecnico",
    ]);
  });

  it.each(["gimnasio", "veterinaria", "unknown"])(
    "treats a direct link for %s as not found regardless of slug",
    async (rubro) => {
      maybeSingle.mockResolvedValue({ data: { id: "business", rubro } });
      await expect(requireNegocio("any-name")).rejects.toMatchObject({
        digest: "NEXT_HTTP_ERROR_FALLBACK;404",
      });
    },
  );

  it("opens the same slug for a professor with membership", async () => {
    const business = { id: "business", rubro: "profesor" };
    maybeSingle
      .mockResolvedValueOnce({ data: business })
      .mockResolvedValueOnce({ data: { negocio_id: business.id } });
    await expect(requireNegocio("any-name")).resolves.toEqual(business);
  });
});
