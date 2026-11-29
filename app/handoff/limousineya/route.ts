import { NextRequest } from "next/server";
import { handleInboundYaToDccHandoff } from "@/lib/dcc/network/yaHandoffServer";

export const dynamic = "force-dynamic";

export function GET(request: NextRequest) {
  return handleInboundYaToDccHandoff(request, "limousineya");
}
