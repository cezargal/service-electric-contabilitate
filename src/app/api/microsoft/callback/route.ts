import { NextRequest, NextResponse } from "next/server";
import { createCipheriv, randomBytes } from "node:crypto";
import { createClient } from "@supabase/supabase-js";

function encrypt(value: string, keyHex: string) {
  const key = Buffer.from(keyHex, "hex");
  if (key.length !== 32) throw new Error("MICROSOFT_TOKEN_ENCRYPTION_KEY trebuie să aibă 64 caractere hex.");
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", key, iv);
  const encrypted = Buffer.concat([cipher.update(value, "utf8"), cipher.final()]);
  return [iv, cipher.getAuthTag(), encrypted].map((v) => v.toString("base64url")).join(".");
}

function resultPage(message: string, ok = false) {
  const safe = message.replace(/[&<>"]/g, c => ({ "&":"&amp;", "<":"&lt;", ">":"&gt;", '"':"&quot;" }[c]!));
  return new NextResponse(`<!doctype html><html lang="ro"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>OneDrive</title><body style="font:16px system-ui;background:#f3f6fa;padding:32px;color:#172033"><main style="max-width:560px;margin:8vh auto;background:white;padding:32px;border-radius:18px"><h1>${ok ? "OneDrive conectat" : "Conectarea OneDrive nu a fost finalizată"}</h1><p>${safe}</p><a href="/">Înapoi în aplicație</a></main></body></html>`, { status: ok ? 200 : 400, headers: { "Content-Type":"text/html; charset=utf-8", "Cache-Control":"no-store" } });
}

export async function GET(request: NextRequest) {
  const expected = request.cookies.get("microsoft_oauth_state")?.value;
  const state = request.nextUrl.searchParams.get("state");
  const code = request.nextUrl.searchParams.get("code");
  const error = request.nextUrl.searchParams.get("error");
  const finish = (r: NextResponse) => {
    r.cookies.set("microsoft_oauth_state", "", { httpOnly:true, secure:true, sameSite:"lax", path:"/api/microsoft/callback", maxAge:0 });
    return r;
  };
  if (error) return finish(resultPage("Microsoft a refuzat autorizarea: " + (request.nextUrl.searchParams.get("error_description") || error)));
  if (!expected || !state || state !== expected) return finish(resultPage("Sesiunea de autorizare nu este validă. Reia conectarea din aplicație."));
  if (!code) return finish(resultPage("Microsoft nu a returnat codul de autorizare."));
  const clientId = process.env.MICROSOFT_CLIENT_ID;
  const tenantId = process.env.MICROSOFT_TENANT_ID;
  const clientSecret = process.env.MICROSOFT_CLIENT_SECRET;
  const redirectUri = process.env.MICROSOFT_REDIRECT_URI;
  const encryptionKey = process.env.MICROSOFT_TOKEN_ENCRYPTION_KEY;
  const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!clientId || !tenantId || !clientSecret || !redirectUri || !encryptionKey || !supabaseUrl || !serviceKey) {
    return finish(resultPage("Lipsesc variabilele securizate Microsoft/Supabase din Vercel. Nu s-au salvat tokenuri."));
  }
  try {
    const body = new URLSearchParams({ client_id:clientId, client_secret:clientSecret, grant_type:"authorization_code", code, redirect_uri:redirectUri, scope:"openid profile offline_access User.Read Files.ReadWrite" });
    const tokenRes = await fetch(`https://login.microsoftonline.com/${tenantId}/oauth2/v2.0/token`, { method:"POST", headers:{ "Content-Type":"application/x-www-form-urlencoded" }, body, cache:"no-store", signal:AbortSignal.timeout(25000) });
    const tokens = await tokenRes.json();
    if (!tokenRes.ok || !tokens.access_token || !tokens.refresh_token) {
      console.error("Microsoft OAuth token exchange failed", JSON.stringify({status:tokenRes.status,error:tokens.error||"invalid_response",error_codes:tokens.error_codes||[],suberror:tokens.suberror||null,trace_id:tokens.trace_id||null,correlation_id:tokens.correlation_id||null,error_description:tokens.error_description||null}));
      return finish(resultPage("Microsoft nu a emis tokenurile. Verifică Redirect URI și secretul aplicației."));
    }
    const graphRes = await fetch("https://graph.microsoft.com/v1.0/me/drive", { headers:{ Authorization:"Bearer " + tokens.access_token }, cache:"no-store" });
    const drive = await graphRes.json();
    if (!graphRes.ok || !drive.id) return finish(resultPage("Autorizarea a reușit, dar OneDrive nu a putut fi identificat."));
    const supabase = createClient(supabaseUrl, serviceKey, { auth:{ persistSession:false, autoRefreshToken:false } });
    const { error: saveError } = await supabase.schema("contabilitate").from("microsoft_onedrive_credentials").upsert({
      id: true, drive_id: drive.id, drive_type: drive.driveType || null,
      access_token_enc: encrypt(tokens.access_token, encryptionKey),
      refresh_token_enc: encrypt(tokens.refresh_token, encryptionKey),
      expires_at: new Date(Date.now() + Number(tokens.expires_in || 3600) * 1000).toISOString(),
      scope: tokens.scope || null, connected_at: new Date().toISOString()
    }, { onConflict:"id" });
    if (saveError) {
      console.error("Microsoft token storage failed", saveError.message);
      return finish(resultPage("OneDrive a fost autorizat, dar salvarea securizată a eșuat."));
    }
    return finish(resultPage("OneDrive Business a fost conectat și identificat. Tokenurile sunt salvate criptat; următorul pas este testul de creare folder și încărcare fișier.", true));
  } catch (e) {
    console.error("Microsoft OAuth callback error", e);
    return finish(resultPage("A apărut o eroare tehnică la conectarea OneDrive. Reia procesul."));
  }
}
