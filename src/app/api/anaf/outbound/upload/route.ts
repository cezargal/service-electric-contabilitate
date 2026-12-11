import { NextRequest, NextResponse } from "next/server";
import { createDecipheriv } from "node:crypto";
import { createClient } from "@supabase/supabase-js";
import { authorizeOwner } from "@/lib/owner-auth";

function decryptToken(value: string, keyHex: string) {
  const [ivPart, tagPart, dataPart] = value.split(".");
  const key = Buffer.from(keyHex, "hex");
  if (key.length !== 32 || !ivPart || !tagPart || !dataPart) throw new Error("Configurația de criptare ANAF este invalidă.");
  const decipher = createDecipheriv("aes-256-gcm", key, Buffer.from(ivPart, "base64url"));
  decipher.setAuthTag(Buffer.from(tagPart, "base64url"));
  return Buffer.concat([decipher.update(Buffer.from(dataPart, "base64url")), decipher.final()]).toString("utf8");
}

function xmlAttr(xml: string, tag: string, attr: string) {
  const tagMatch = xml.match(new RegExp("<(?:[\\w.-]+:)?" + tag + "\\b([^>]*)>", "i"));
  return tagMatch?.[1]?.match(new RegExp("(?:^|\\s)" + attr + "=[\"']([^\"']+)[\"']", "i"))?.[1] || "";
}

export async function POST(request: NextRequest) {
  const authorization = await authorizeOwner(request);
  if (!authorization.ok) return NextResponse.json({ error: authorization.error }, { status: authorization.status });
  try {
    const body = await request.json();
    const invoiceId = String(body?.invoiceId || "");
    if (!/^[0-9a-f-]{36}$/i.test(invoiceId)) return NextResponse.json({ error: "ID factură invalid." }, { status: 400 });

    const token = (request.headers.get("authorization") || "").replace(/^Bearer\\s+/i, "");
    if (!token) return NextResponse.json({ error: "Sesiune invalidă." }, { status: 401 });

    // Rebuild and revalidate the exact XML immediately before upload. No cached preview is trusted.
    const previewResponse = await fetch(new URL("/api/anaf/outbound/preview", request.url), {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: "Bearer " + token },
      body: JSON.stringify({ invoiceId }),
      cache: "no-store",
      signal: AbortSignal.timeout(30000),
    });
    const preview = await previewResponse.json();
    if (!previewResponse.ok) return NextResponse.json({ error: preview?.error || "Nu am putut pregăti XML-ul." }, { status: previewResponse.status });
    if (!preview?.validation?.valid) return NextResponse.json({ error: "Transmiterea este blocată: XML-ul nu a trecut validarea ANAF.", validation: preview?.validation }, { status: 422 });

    const storageSecret = process.env.ANAF_STORAGE_SECRET;
    const encryptionKey = process.env.ANAF_TOKEN_ENCRYPTION_KEY;
    const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL;
    const supabaseAnonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
    if (!storageSecret || !encryptionKey || !supabaseUrl || !supabaseAnonKey) return NextResponse.json({ error: "Lipsesc setările securizate pentru ANAF." }, { status: 500 });

    const supabase = createClient(supabaseUrl, supabaseAnonKey, { global: { headers: { Authorization: "Bearer " + token } }, auth: { persistSession: false, autoRefreshToken: false } });
    const { data: invoice, error: invoiceError } = await supabase.rpc("app_get_invoice", { p_id: invoiceId });
    if (invoiceError || !invoice) return NextResponse.json({ error: "Factura nu a putut fi citită." }, { status: 404 });
    if (invoice.xml_e_factura || invoice.id_incarcare_anaf || invoice.id_descarcare_anaf || invoice.trimisa_anaf_la) return NextResponse.json({ error: "Factura are deja o transmitere SPV înregistrată. Nu o retransmitem automat." }, { status: 409 });

    const { data: credentials, error: credentialError } = await supabase.rpc("get_anaf_oauth_tokens", { p_secret: storageSecret });
    if (credentialError || !credentials?.[0]?.access_token_enc) return NextResponse.json({ error: "Autorizarea ANAF nu este disponibilă. Reconectează certificatul." }, { status: 401 });
    if (credentials[0].expires_at && new Date(credentials[0].expires_at).getTime() <= Date.now() + 60000) return NextResponse.json({ error: "Tokenul ANAF a expirat sau expiră în curând. Reconectează certificatul ANAF înainte de transmitere." }, { status: 401 });
    const accessToken = decryptToken(credentials[0].access_token_enc, encryptionKey);
    const cif = "43594993";
    const endpoint = preview.isB2C ? "uploadb2c" : "upload";
    const uploadUrl = new URL("https://api.anaf.ro/prod/FCTEL/rest/" + endpoint);
    uploadUrl.searchParams.set("standard", "UBL");
    uploadUrl.searchParams.set("cif", cif);
    const response = await fetch(uploadUrl, {
      method: "POST",
      headers: { Authorization: "Bearer " + accessToken, "Content-Type": "text/plain; charset=utf-8", Accept: "application/xml, text/xml, application/json" },
      body: preview.xml,
      cache: "no-store",
      signal: AbortSignal.timeout(45000),
    });
    const responseText = await response.text();
    const index = xmlAttr(responseText, "header", "index_incarcare") || (() => { try { return String(JSON.parse(responseText)?.index_incarcare || ""); } catch { return ""; } })();
    const executionStatus = xmlAttr(responseText, "header", "ExecutionStatus");
    if (!response.ok || !index || executionStatus === "1" || /<Errors\\b/i.test(responseText)) {
      const errorText = responseText.match(/errorMessage=["']([^"']+)/i)?.[1] || responseText.replace(/<[^>]+>/g, " ").replace(/\\s+/g, " ").trim().slice(0, 900) || "ANAF nu a confirmat încărcarea.";
      return NextResponse.json({ error: "ANAF nu a acceptat încărcarea: " + errorText, anafHttpStatus: response.status }, { status: 502 });
    }

    const { error: saveError } = await supabase.rpc("app_save_anaf_outbound_upload", {
      p_id: invoiceId, p_index: index, p_xml: preview.xml, p_status: "in prelucrare",
    });
    if (saveError) {
      console.error("ANAF upload succeeded but local persistence failed", { invoiceId, index, error: saveError.message });
      return NextResponse.json({ success: false, uploaded: true, indexIncarcare: index, warning: "ANAF a primit factura, dar salvarea indexului în aplicație a eșuat. Nu retrimite factura; păstrează acest index și contactează suportul." }, { status: 202 });
    }
    return NextResponse.json({ success: true, uploaded: true, indexIncarcare: index, status: "in prelucrare", invoiceId: preview.invoiceId, message: "ANAF a primit factura. Urmează verificarea stării procesării." }, { headers: { "Cache-Control": "no-store" } });
  } catch (error: any) {
    console.error("ANAF outbound upload error", error?.message || "unknown");
    return NextResponse.json({ error: error?.name === "TimeoutError" ? "ANAF nu a răspuns în timp util. Verifică statusul înainte de orice retransmitere." : error?.message || "Nu am putut transmite factura." }, { status: 502 });
  }
}
