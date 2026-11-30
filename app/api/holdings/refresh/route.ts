import { NextResponse } from "next/server";
import { assertDatabaseUrl } from "@/lib/config/env";
import { requireApiUserId } from "@/lib/auth/api-auth";
import { handleApiError } from "@/lib/utils/api-utils";
import { refreshHoldingPrices } from "@/lib/data/holdings-data";
import { revalidateFinancePages } from "@/lib/utils/revalidate-pages";

export const runtime = "nodejs";

/** Re-price every holding now, ignoring the 5-minute reuse window. */
export async function POST() {
  try {
    assertDatabaseUrl();
    const auth = await requireApiUserId();
    if (auth.unauthorized) return auth.unauthorized;

    const result = await refreshHoldingPrices(auth.userId, { maxAgeMs: 0 });
    revalidateFinancePages();
    return NextResponse.json(result);
  } catch (error) {
    return handleApiError(error);
  }
}
