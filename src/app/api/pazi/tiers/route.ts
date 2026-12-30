import { NextRequest } from "next/server";
import { handleTiersGet, handleTiersPut, handleTiersMatch } from "@/lib/artie/handlers/tiers";

export const dynamic = "force-dynamic";

export const GET = () => handleTiersGet("pazi");
export const PUT = (req: NextRequest) => handleTiersPut("pazi", req);
export const POST = (req: NextRequest) => handleTiersMatch("pazi", req);
