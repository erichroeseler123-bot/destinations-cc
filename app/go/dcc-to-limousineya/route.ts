import { NextRequest } from "next/server";
import { handleOutboundDccToYaHandoff } from "@/lib/dcc/network/yaHandoffServer";

export function GET(request: NextRequest) {
  return handleOutboundDccToYaHandoff(request, "limousineya");
}
