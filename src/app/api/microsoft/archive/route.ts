import { NextRequest, NextResponse } from "next/server";
import { createDecipheriv, createCipheriv, randomBytes } from "node:crypto";
import { createClient } from "@supabase/supabase-js";
import { authorizeOwner } from "@/lib/owner-auth";

function decrypt(value:string,keyHex:string){
 const key=Buffer.from(keyHex,"hex");if(key.length!==32)throw new Error("Cheia OneDrive nu este validă.");
 const [iv,tag,data]=value.split(".");if(!iv||!tag||!data)throw new Error("Tokenurile OneDrive sunt incomplete.");
 const d=createDecipheriv("aes-256-gcm",key,Buffer.from(iv,"base64url"));d.setAuthTag(Buffer.from(tag,"base64url"));
 return Buffer.concat([d.update(Buffer.from(data,"base64url")),d.final()]).toString("utf8");
}
function encrypt(value:string,keyHex:string){
 const key=Buffer.from(keyHex,"hex");const iv=randomBytes(12);const c=createCipheriv("aes-256-gcm",key,iv);
 const out=Buffer.concat([c.update(value,"utf8"),c.final()]);return [iv,c.getAuthTag(),out].map(v=>v.toString("base64url")).join(".");
}
function graphPath(path:string){return path.split("/").map(encodeURIComponent).join("/");}
export async function POST(request:NextRequest){
 const auth=await authorizeOwner(request);if(!auth.ok)return NextResponse.json({error:auth.error},{status:auth.status});
 try{
  const body=await request.json();const relative=String(body?.path||"");const xml=String(body?.xml||"");
  if(!/^(primite|emise)\/[A-Za-z0-9._/-]{1,900}\.xml$/i.test(relative)||relative.split("/").some((p:string)=>!p||p==="."||p===".."))return NextResponse.json({error:"Calea documentului nu este validă."},{status:400});
  if(!xml.trim()||xml.length>45*1024*1024)return NextResponse.json({error:"Conținutul XML lipsește sau depășește limita de 45 MB."},{status:400});
  const base=relative.startsWith("primite/")?"Primite/":"Emise/";
  const onedrivePath="SERVICE ELECTRIC/e-Factura/"+base+relative.slice(relative.indexOf("/")+1);
  const supabaseUrl=process.env.NEXT_PUBLIC_SUPABASE_URL,serviceKey=process.env.SUPABASE_SERVICE_ROLE_KEY;
  const encryptionKey=process.env.MICROSOFT_TOKEN_ENCRYPTION_KEY,clientId=process.env.MICROSOFT_CLIENT_ID;
  const tenantId=process.env.MICROSOFT_TENANT_ID,clientSecret=process.env.MICROSOFT_CLIENT_SECRET;
  if(!supabaseUrl||!serviceKey||!encryptionKey||!clientId||!tenantId||!clientSecret)throw new Error("Lipsesc setările securizate OneDrive.");
  const supabase=createClient(supabaseUrl,serviceKey,{auth:{persistSession:false,autoRefreshToken:false}});
  const {data:row,error}=await supabase.from("microsoft_onedrive_credentials").select("*").eq("id",true).maybeSingle();
  if(error)throw new Error("Nu am putut citi conexiunea OneDrive.");
  if(!row?.refresh_token_enc) return NextResponse.json({error:"OneDrive nu este conectat."},{status:409});
  let access=decrypt(row.access_token_enc,encryptionKey),refresh=decrypt(row.refresh_token_enc,encryptionKey);
  if(!row.expires_at||new Date(row.expires_at).getTime()<Date.now()+120000){
   const form=new URLSearchParams({client_id:clientId,client_secret:clientSecret,grant_type:"refresh_token",refresh_token:refresh,scope:"openid profile offline_access User.Read Files.ReadWrite"});
   const rr=await fetch("https://login.microsoftonline.com/"+tenantId+"/oauth2/v2.0/token",{method:"POST",headers:{"Content-Type":"application/x-www-form-urlencoded"},body:form,cache:"no-store",signal:AbortSignal.timeout(25000)});
   const t=await rr.json();if(!rr.ok||!t.access_token){console.error("OneDrive refresh rejected",JSON.stringify({status:rr.status,error:t.error,error_codes:t.error_codes,trace_id:t.trace_id}));return NextResponse.json({error:"Sesiunea OneDrive a expirat. Reconectează contul din Setări."},{status:401});}
   access=t.access_token;refresh=t.refresh_token||refresh;
   const {error:updateError}=await supabase.from("microsoft_onedrive_credentials").update({access_token_enc:encrypt(access,encryptionKey),refresh_token_enc:encrypt(refresh,encryptionKey),expires_at:new Date(Date.now()+Number(t.expires_in||3600)*1000).toISOString(),scope:t.scope||row.scope,updated_at:new Date().toISOString()}).eq("id",true);
   if(updateError)throw new Error("Nu am putut reînnoi sesiunea OneDrive.");
  }
  const segments=onedrivePath.split("/");let parent="";
  for(const segment of segments.slice(0,-1)){
   const current=parent?parent+"/"+segment:segment;
   const lookup=await fetch("https://graph.microsoft.com/v1.0/me/drive/root:/"+graphPath(current),{headers:{Authorization:"Bearer "+access},cache:"no-store",signal:AbortSignal.timeout(25000)});
   if(lookup.ok){parent=current;continue;}
   if(lookup.status!==404)throw new Error("Nu am putut verifica folderul OneDrive ("+lookup.status+").");
   const parentEndpoint=parent?"https://graph.microsoft.com/v1.0/me/drive/root:/"+graphPath(parent)+":/children":"https://graph.microsoft.com/v1.0/me/drive/root/children";
   const created=await fetch(parentEndpoint,{method:"POST",headers:{Authorization:"Bearer "+access,"Content-Type":"application/json"},body:JSON.stringify({name:segment,folder:{}, "@microsoft.graph.conflictBehavior":"fail"}),cache:"no-store",signal:AbortSignal.timeout(25000)});
   if(!created.ok&&created.status!==409)throw new Error("Nu am putut crea folderul "+segment+" în OneDrive.");
   parent=current;
  }
  const endpoint="https://graph.microsoft.com/v1.0/me/drive/root:/"+graphPath(onedrivePath);
  const existing=await fetch(endpoint,{headers:{Authorization:"Bearer "+access},cache:"no-store",signal:AbortSignal.timeout(25000)});
  if(existing.ok){const item=await existing.json();return NextResponse.json({ok:true,alreadyExists:true,path:onedrivePath,size:item.size||0});}
  if(existing.status!==404)throw new Error("Verificarea arhivei OneDrive a eșuat ("+existing.status+").");
  const upload=await fetch(endpoint+":/content",{method:"PUT",headers:{Authorization:"Bearer "+access,"Content-Type":"application/xml"},body:xml,cache:"no-store",signal:AbortSignal.timeout(60000)});
  const item=await upload.json().catch(()=>null);
  if(!upload.ok||!item?.id){console.error("OneDrive invoice upload failed",upload.status,item?.error?.code||"unknown");throw new Error("OneDrive nu a putut salva XML-ul documentului.");}
  return NextResponse.json({ok:true,alreadyExists:false,path:onedrivePath,size:item.size||xml.length},{headers:{"Cache-Control":"no-store"}});
 }catch(e:any){console.error("OneDrive archive upload error",e?.message||"unknown");return NextResponse.json({error:e?.message||"Arhivarea OneDrive a eșuat."},{status:500});}
}
