import { NextRequest, NextResponse } from "next/server";
import { createDecipheriv } from "node:crypto";
import { inflateRawSync } from "node:zlib";
import { createClient } from "@supabase/supabase-js";
import { authorizeOwner } from "@/lib/owner-auth";

function decryptToken(value:string,keyHex:string){
 const [iv,tag,data]=value.split(".");const key=Buffer.from(keyHex,"hex");
 if(key.length!==32||!iv||!tag||!data)throw new Error("Configurația de criptare ANAF este invalidă.");
 const d=createDecipheriv("aes-256-gcm",key,Buffer.from(iv,"base64url"));d.setAuthTag(Buffer.from(tag,"base64url"));
 return Buffer.concat([d.update(Buffer.from(data,"base64url")),d.final()]).toString("utf8");
}
function unzipXml(zip:Buffer){
 let eocd=-1;for(let i=zip.length-22;i>=Math.max(0,zip.length-65558);i--){if(zip.readUInt32LE(i)===0x06054b50){eocd=i;break;}}
 if(eocd<0)throw new Error("ANAF nu a returnat o arhivă ZIP validă.");
 const count=zip.readUInt16LE(eocd+10);let offset=zip.readUInt32LE(eocd+16);const files:{name:string,xml:string}[]=[];
 for(let i=0;i<count;i++){
  if(zip.readUInt32LE(offset)!==0x02014b50)break;
  const method=zip.readUInt16LE(offset+10),size=zip.readUInt32LE(offset+20),nl=zip.readUInt16LE(offset+28),el=zip.readUInt16LE(offset+30),cl=zip.readUInt16LE(offset+32),lo=zip.readUInt32LE(offset+42);
  const name=zip.subarray(offset+46,offset+46+nl).toString("utf8");
  if(name.toLowerCase().endsWith(".xml")){
   const lnl=zip.readUInt16LE(lo+26),lel=zip.readUInt16LE(lo+28),start=lo+30+lnl+lel,packed=zip.subarray(start,start+size);
   const raw=method===0?packed:method===8?inflateRawSync(packed):null;
   if(raw)files.push({name,xml:raw.toString("utf8")});
  }
  offset+=46+nl+el+cl;
 }
 if(!files.length)throw new Error("Arhiva ANAF nu conține fișiere XML.");
 return files;
}
export async function GET(request:NextRequest){
 const auth=await authorizeOwner(request);if(!auth.ok)return NextResponse.json({error:auth.error},{status:auth.status});
 const invoiceId=request.nextUrl.searchParams.get("invoiceId")||"";
 if(!/^[0-9a-f-]{36}$/i.test(invoiceId))return NextResponse.json({error:"ID factură invalid."},{status:400});
 const token=(request.headers.get("authorization")||"").replace(/^Bearer\\s+/i,"");
 const secret=process.env.ANAF_STORAGE_SECRET,key=process.env.ANAF_TOKEN_ENCRYPTION_KEY,url=process.env.NEXT_PUBLIC_SUPABASE_URL,anon=process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
 if(!token||!secret||!key||!url||!anon)return NextResponse.json({error:"Lipsesc setările securizate ANAF."},{status:401});
 try{
  const db=createClient(url,anon,{global:{headers:{Authorization:"Bearer "+token}},auth:{persistSession:false,autoRefreshToken:false}});
  const {data:invoice,error}=await db.rpc("app_get_invoice",{p_id:invoiceId});
  if(error||!invoice?.id_descarcare_anaf||String(invoice.status_anaf).toLowerCase()!=="ok")return NextResponse.json({error:"Factura nu este confirmată de ANAF sau nu are index de descărcare."},{status:409});
  const {data:credentials,error:credError}=await db.rpc("get_anaf_oauth_tokens",{p_secret:secret});
  if(credError||!credentials?.[0]?.access_token_enc)return NextResponse.json({error:"Autorizarea ANAF nu este disponibilă."},{status:401});
  if(credentials[0].expires_at&&new Date(credentials[0].expires_at).getTime()<=Date.now()+60000)return NextResponse.json({error:"Token ANAF expirat. Reconectează certificatul."},{status:401});
  const access=decryptToken(credentials[0].access_token_enc,key);
  const endpoint=new URL("https://api.anaf.ro/prod/FCTEL/rest/descarcare");endpoint.searchParams.set("id",String(invoice.id_descarcare_anaf));
  const response=await fetch(endpoint,{headers:{Authorization:"Bearer "+access,Accept:"application/zip, application/octet-stream" },cache:"no-store",signal:AbortSignal.timeout(45000)});
  const bytes=Buffer.from(await response.arrayBuffer());
  if(!response.ok)return NextResponse.json({error:"ANAF nu a permis descărcarea arhivei (HTTP "+response.status+")."},{status:502});
  const files=unzipXml(bytes);
  const invoiceXml=files.find(f=>/<(?:[\\w.-]+:)?(?:Invoice|CreditNote)\\b/i.test(f.xml))?.xml||files[0].xml;
  const signature=files.find(f=>f.xml!==invoiceXml)?.xml||"";
  const {error:saveError}=await db.rpc("app_save_anaf_outbound_archive",{p_id:invoiceId,p_xml:invoiceXml,p_signature:signature,p_zip_base64:bytes.toString("base64")});
  if(saveError)return NextResponse.json({error:"Arhiva a fost descărcată, dar salvarea în dosarul facturii a eșuat."},{status:500});
  return new NextResponse(bytes,{headers:{"Content-Type":"application/zip","Content-Disposition":'attachment; filename="e-Factura-ANAF-'+String(invoice.serie||"SE")+'-'+String(invoice.numar||"factura")+'.zip"',"Cache-Control":"no-store"}});
 }catch(e:any){return NextResponse.json({error:e?.name==="TimeoutError"?"ANAF nu a răspuns în timp util.":e?.message||"Nu am putut arhiva răspunsul ANAF."},{status:502});}
}
