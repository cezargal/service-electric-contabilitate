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
function attr(xml: string, tag: string, name: string) {
  const match=xml.match(new RegExp("<(?:[\\w.-]+:)?" + tag + "\\b([^>]*)>","i"));
  return match?.[1]?.match(new RegExp("(?:^|\\s)" + name + "=[\"']([^\"']+)[\"']","i"))?.[1]||"";
}

export async function GET(request: NextRequest) {
  const authorization=await authorizeOwner(request);
  if(!authorization.ok)return NextResponse.json({error:authorization.error},{status:authorization.status});
  const invoiceId=request.nextUrl.searchParams.get("invoiceId")||"";
  if(!/^[0-9a-f-]{36}$/i.test(invoiceId))return NextResponse.json({error:"ID factură invalid."},{status:400});
  const token=(request.headers.get("authorization")||"").replace(/^Bearer\\s+/i,"");
  const secret=process.env.ANAF_STORAGE_SECRET,key=process.env.ANAF_TOKEN_ENCRYPTION_KEY,url=process.env.NEXT_PUBLIC_SUPABASE_URL,anon=process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
  if(!token||!secret||!key||!url||!anon)return NextResponse.json({error:"Lipsesc setările securizate ANAF."},{status:401});
  try{
    const db=createClient(url,anon,{global:{headers:{Authorization:"Bearer "+token}},auth:{persistSession:false,autoRefreshToken:false}});
    const {data:invoice,error:invoiceError}=await db.rpc("app_get_invoice",{p_id:invoiceId});
    if(invoiceError||!invoice?.id_incarcare_anaf)return NextResponse.json({error:"Factura nu are index de încărcare ANAF."},{status:404});
    const {data:rows,error:tokenError}=await db.rpc("get_anaf_oauth_tokens",{p_secret:secret});
    if(tokenError||!rows?.[0]?.access_token_enc)return NextResponse.json({error:"Autorizarea ANAF nu este disponibilă."},{status:401});
    if(rows[0].expires_at&&new Date(rows[0].expires_at).getTime()<=Date.now()+60000)return NextResponse.json({error:"Token ANAF expirat. Reconectează certificatul."},{status:401});
    const access=decryptToken(rows[0].access_token_enc,key);
    const endpoint=new URL("https://api.anaf.ro/prod/FCTEL/rest/stareMesaj");
    endpoint.searchParams.set("id_incarcare",String(invoice.id_incarcare_anaf));
    const response=await fetch(endpoint,{headers:{Authorization:"Bearer "+access,Accept:"application/xml, text/xml" },cache:"no-store",signal:AbortSignal.timeout(30000)});
    const xml=await response.text();
    if(!response.ok)return NextResponse.json({error:"ANAF a răspuns cu HTTP "+response.status+" la verificarea stării."},{status:502});
    const status=attr(xml,"header","stare").toLowerCase();
    const downloadId=attr(xml,"header","id_descarcare");
    if(!["ok","nok","in prelucrare"].includes(status)){
      const message=xml.match(/errorMessage=["']([^"']+)/i)?.[1]||"ANAF nu a returnat un status recunoscut.";
      return NextResponse.json({error:message,raw:xml.slice(0,1000)},{status:502});
    }
    const {error:saveError}=await db.rpc("app_update_anaf_outbound_status",{p_id:invoiceId,p_status:status,p_download_id:downloadId||null});
    if(saveError)return NextResponse.json({error:"ANAF a returnat statusul "+status+", dar actualizarea locală a eșuat."},{status:500});
    return NextResponse.json({success:true,status,indexIncarcare:invoice.id_incarcare_anaf,downloadId:downloadId||null,message:status==="ok"?"Factura a fost validată și procesată de ANAF.":status==="nok"?"ANAF a respins factura. Descarcă răspunsul pentru detalii.":"Factura este încă în prelucrare."},{headers:{"Cache-Control":"no-store"}});
  }catch(error:any){
    return NextResponse.json({error:error?.name==="TimeoutError"?"ANAF nu a răspuns în timp util.":error?.message||"Nu am putut verifica statusul ANAF."},{status:502});
  }
}
