import { NextRequest, NextResponse } from "next/server";
import { randomBytes } from "node:crypto";
import { authorizeOwner } from "@/lib/owner-auth";

export async function GET(request: NextRequest) {
  const auth = await authorizeOwner(request);
  if (!auth.ok) return NextResponse.json({ error: auth.error }, { status: auth.status });
  const clientId = process.env.MICROSOFT_CLIENT_ID;
  const tenantId = process.env.MICROSOFT_TENANT_ID;
  const redirectUri = process.env.MICROSOFT_REDIRECT_URI;
  if (!clientId || !tenantId || !redirectUri) {
    return NextResponse.json({ error: "Lipsesc setările Microsoft din Vercel Production." }, { status: 500 });
  }
  const state = randomBytes(32).toString("hex");
  const url = new URL(`https://login.microsoftonline.com/${tenantId}/oauth2/v2.0/authorize`);
  url.searchParams.set("client_id", clientId);
  url.searchParams.set("response_type", "code");
  url.searchParams.set("redirect_uri", redirectUri);
  url.searchParams.set("response_mode", "query");
  url.searchParams.set("scope", "openid profile offline_access User.Read Files.ReadWrite");
  url.searchParams.set("state", state);
  if (request.nextUrl.searchParams.get("format") === "json") { const response = NextResponse.json({ url: url.toString() }); response.cookies.set("microsoft_oauth_state", state, { httpOnly: true, secure: true, sameSite: "lax", path: "/api/microsoft/callback", maxAge: 600 }); response.headers.set("Cache-Control", "no-store"); return response; }
  const response = NextResponse.redirect(url);
  response.cookies.set("microsoft_oauth_state", state, { httpOnly: true, secure: true, sameSite: "lax", path: "/api/microsoft/callback", maxAge: 600 });
  response.headers.set("Cache-Control", "no-store");
  return response;
}
