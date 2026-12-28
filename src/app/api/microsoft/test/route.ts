import { NextRequest, NextResponse } from "next/server";
import { createDecipheriv, createCipheriv, randomBytes } from "node:crypto";
import { createClient } from "@supabase/supabase-js";
import { authorizeOwner } from "@/lib/owner-auth";

export const runtime = "nodejs";

function decrypt(value: string, keyHex: string) {
  const key = Buffer.from(keyHex, "hex");
  if (key.length !== 32) throw new Error("Cheia de criptare OneDrive nu este validă.");
  const [ivPart, tagPart, dataPart] = value.split(".");
  if (!ivPart || !tagPart || !dataPart) throw new Error("Datele criptate OneDrive sunt incomplete.");
  const decipher = createDecipheriv("aes-256-gcm", key, Buffer.from(ivPart, "base64url"));
  decipher.setAuthTag(Buffer.from(tagPart, "base64url"));
  return Buffer.concat([decipher.update(Buffer.from(dataPart, "base64url")), decipher.final()]).toString("utf8");
}

function encrypt(value: string, keyHex: string) {
  const key = Buffer.from(keyHex, "hex");
  if (key.length !== 32) throw new Error("Cheia de criptare OneDrive nu este validă.");
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", key, iv);
  const encrypted = Buffer.concat([cipher.update(value, "utf8"), cipher.final()]);
  return [iv, cipher.getAuthTag(), encrypted].map(v => v.toString("base64url")).join(".");
}

async function graph(accessToken: string, path: string, init: RequestInit = {}) {
  const response = await fetch("https://graph.microsoft.com/v1.0" + path, {
    ...init,
    headers: { Authorization: "Bearer " + accessToken, ...(init.body ? { "Content-Type": "application/json" } : {}), ...(init.headers || {}) },
    cache: "no-store",
    signal: AbortSignal.timeout(25000)
  });
  const data = response.status === 204 ? null : await response.json().catch(() => null);
  return { response, data };
}

export async function POST(request: NextRequest) {
  const auth = await authorizeOwner(request);
  if (!auth.ok) return NextResponse.json({ error: auth.error }, { status: auth.status });

  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
  const encryptionKey = process.env.MICROSOFT_TOKEN_ENCRYPTION_KEY;
  const clientId = process.env.MICROSOFT_CLIENT_ID;
  const tenantId = process.env.MICROSOFT_TENANT_ID;
  const clientSecret = process.env.MICROSOFT_CLIENT_SECRET;
  if (!url || !serviceKey || !encryptionKey || !clientId || !tenantId || !clientSecret) {
    return NextResponse.json({ error: "Lipsesc setări securizate pentru testul OneDrive." }, { status: 500 });
  }

  try {
    const supabase = createClient(url, serviceKey, { auth: { persistSession: false, autoRefreshToken: false } });
    const { data: row, error: readError } = await supabase.from("microsoft_onedrive_credentials").select("*").eq("id", true).maybeSingle();
    if (readError) throw new Error("Nu am putut citi conexiunea OneDrive: " + readError.message);
    if (!row?.refresh_token_enc) return NextResponse.json({ error: "OneDrive nu este conectat. Reia autorizarea din Setări." }, { status: 409 });

    let accessToken = decrypt(row.access_token_enc, encryptionKey);
    let refreshToken = decrypt(row.refresh_token_enc, encryptionKey);
    if (!row.expires_at || new Date(row.expires_at).getTime() < Date.now() + 120000) {
      const tokenBody = new URLSearchParams({
        client_id: clientId, client_secret: clientSecret, grant_type: "refresh_token",
        refresh_token: refreshToken, scope: "openid profile offline_access User.Read Files.ReadWrite"
      });
      const tokenResponse = await fetch(`https://login.microsoftonline.com/${tenantId}/oauth2/v2.0/token`, {
        method: "POST", headers: { "Content-Type": "application/x-www-form-urlencoded" },
        body: tokenBody, cache: "no-store", signal: AbortSignal.timeout(25000)
      });
      const tokens = await tokenResponse.json();
      if (!tokenResponse.ok || !tokens.access_token) {
        console.error("OneDrive refresh failed", JSON.stringify({ status: tokenResponse.status, error: tokens.error, error_codes: tokens.error_codes, trace_id: tokens.trace_id }));
        return NextResponse.json({ error: "Sesiunea Microsoft a expirat. Reconectează OneDrive din Setări." }, { status: 401 });
      }
      accessToken = tokens.access_token;
      refreshToken = tokens.refresh_token || refreshToken;
      const { error: updateError } = await supabase.from("microsoft_onedrive_credentials").update({
        access_token_enc: encrypt(accessToken, encryptionKey),
        refresh_token_enc: encrypt(refreshToken, encryptionKey),
        expires_at: new Date(Date.now() + Number(tokens.expires_in || 3600) * 1000).toISOString(),
        scope: tokens.scope || row.scope, updated_at: new Date().toISOString()
      }).eq("id", true);
      if (updateError) throw new Error("Nu am putut actualiza tokenurile OneDrive: " + updateError.message);
    }

    async function ensureFolder(parentPath: string, folderName: string) {
      const encodedPath = parentPath ? `${parentPath}/${folderName}` : folderName;
      const lookup = await graph(accessToken, `/me/drive/root:/${encodedPath.split("/").map(encodeURIComponent).join("/")}`);
      if (lookup.response.ok && lookup.data?.id) return lookup.data.id as string;
      if (lookup.response.status !== 404) throw new Error("Verificarea folderului OneDrive a eșuat (" + lookup.response.status + ").");
      const parentEndpoint = parentPath
        ? `/me/drive/root:/${parentPath.split("/").map(encodeURIComponent).join("/") }:/children`
        : "/me/drive/root/children";
      const created = await graph(accessToken, parentEndpoint, {
        method: "POST",
        body: JSON.stringify({ name: folderName, folder: {}, "@microsoft.graph.conflictBehavior": "fail" })
      });
      if (created.response.ok && created.data?.id) return created.data.id as string;
      if (created.response.status === 409) {
        const retry = await graph(accessToken, `/me/drive/root:/${encodedPath.split("/").map(encodeURIComponent).join("/")}`);
        if (retry.response.ok && retry.data?.id) return retry.data.id as string;
      }
      throw new Error("Nu am putut crea folderul " + folderName + " în OneDrive.");
    }

    await ensureFolder("", "SERVICE ELECTRIC");
    await ensureFolder("SERVICE ELECTRIC", "e-Factura");
    await ensureFolder("SERVICE ELECTRIC/e-Factura", "Primite");
    await ensureFolder("SERVICE ELECTRIC/e-Factura", "Emise");
    await ensureFolder("SERVICE ELECTRIC/e-Factura", "Test");

    const testXml = '<?xml version="1.0" encoding="UTF-8"?><TestOneDrive><Aplicatie>SERVICE ELECTRIC</Aplicatie><Scop>Verificare conexiune si arhivare</Scop><Data>' + new Date().toISOString() + '</Data></TestOneDrive>';
    const filePath = "SERVICE ELECTRIC/e-Factura/Test/onedrive-connection-test.xml";
    const upload = await fetch("https://graph.microsoft.com/v1.0/me/drive/root:/" + filePath.split("/").map(encodeURIComponent).join("/") + ":/content", {
      method: "PUT",
      headers: { Authorization: "Bearer " + accessToken, "Content-Type": "application/xml" },
      body: testXml, cache: "no-store", signal: AbortSignal.timeout(25000)
    });
    const uploaded = await upload.json().catch(() => null);
    if (!upload.ok || !uploaded?.id) {
      console.error("OneDrive test upload failed", upload.status, uploaded?.error?.code || "unknown");
      throw new Error("Folderele au fost pregătite, dar fișierul XML de test nu a putut fi încărcat.");
    }
    return NextResponse.json({
      ok: true,
      message: "Conexiunea OneDrive funcționează. Folderele au fost create/verificate și XML-ul de test a fost încărcat.",
      folder: "SERVICE ELECTRIC/e-Factura",
      file: filePath,
      fileSize: uploaded.size
    }, { headers: { "Cache-Control": "no-store" } });
  } catch (error: any) {
    console.error("OneDrive test failed", error?.message || "unknown");
    return NextResponse.json({ error: error?.message || "Testul OneDrive a eșuat." }, { status: 500 });
  }
}
