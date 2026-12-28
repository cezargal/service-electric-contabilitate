"use client";
import { Fragment, useEffect, useMemo, useRef, useState } from "react";
import { supabase } from "@/lib/supabase";
import InventoryRegister from "./inventory-register";
import InventoryBook from "./inventory-book";
import ConsumptionVoucher from "./consumption-voucher";

type Client={id:string;tip_client:string;denumire:string;cui?:string;nr_reg_com?:string;adresa?:string;email?:string;telefon?:string};
type Line={denumire:string;descriere:string;cantitate:number;unitate:string;pret_unitar:number;cota_tva:number;catalog_id?:string;catalog_type?:"servicii"|"manopera"|"produse"};
type Invoice={id:string;serie:string;numar:number;data_document:string;client_id?:string|null;client_denumire:string;client_cui?:string;client_adresa?:string;tip_document?:string;avans_disponibil?:number;avans_total_regularizat?:number;total_avans_regularizat_pe_factura?:number;total:number;status:string;status_anaf?:string|null;xml_e_factura?:string|null;id_descarcare_anaf?:string|null;id_incarcare_anaf?:string|null;trimisa_anaf_la?:string|null;total_incasat?:number;rest_de_plata?:number;status_incasare?:"achitata"|"partial"|"neachitata"};
const money=(n:number)=>new Intl.NumberFormat("ro-RO",{style:"currency",currency:"RON"}).format(n||0);
const moneyInCurrency=(n:number,currency="RON")=>{const code=String(currency||"RON").trim().toUpperCase();try{return new Intl.NumberFormat("ro-RO",{style:"currency",currency:code}).format(Number(n)||0)}catch{return new Intl.NumberFormat("ro-RO",{maximumFractionDigits:2}).format(Number(n)||0)+" "+(code||"RON")}};
const dateIso=(d:Date)=>d.toISOString().slice(0,10);
const orthodoxEaster=(year:number)=>{const a=year%4,b=year%7,c=year%19,d=(19*c+15)%30,e=(2*a+4*b-d+34)%7,total=d+e+114,month=Math.floor(total/31),day=total%31+1;const easter=new Date(Date.UTC(year,month-1,day));easter.setUTCDate(easter.getUTCDate()+(year>=2100?14:13));return easter};
const romanianHolidays=(year:number)=>{const dates=new Set([year+"-01-01",year+"-01-02",year+"-01-06",year+"-01-07",year+"-01-24",year+"-05-01",year+"-06-01",year+"-08-15",year+"-11-30",year+"-12-01",year+"-12-25",year+"-12-26"]);const easter=orthodoxEaster(year);for(const offset of [-2,1,50]){const holiday=new Date(easter);holiday.setUTCDate(holiday.getUTCDate()+offset);dates.add(dateIso(holiday))}return dates};
const addRomanianWorkingDays=(value:string,count:number)=>{const parts=value.split("-");if(parts.length!==3||parts[0].length!==4||parts[1].length!==2||parts[2].length!==2||parts.some(part=>Array.from(part).some(ch=>ch<"0"||ch>"9")))return "";const date=new Date(value+"T00:00:00Z");let added=0;while(added<count){date.setUTCDate(date.getUTCDate()+1);const iso=dateIso(date),day=date.getUTCDay();if(day!==0&&day!==6&&!romanianHolidays(date.getUTCFullYear()).has(iso))added++}return dateIso(date)};
const eFacturaDeadline=(issueDate:string,taxPointDate:string)=>{const fromIssue=addRomanianWorkingDays(issueDate,5);const parts=taxPointDate.split("-").map(Number);if(parts.length!==3||!parts[0]||!parts[1]||!parts[2])return fromIssue;const invoiceIssueLimit=dateIso(new Date(Date.UTC(parts[0],parts[1],15)));const fromLegalIssueLimit=addRomanianWorkingDays(invoiceIssueLimit,5);return fromIssue&&fromLegalIssueLimit?(fromIssue<fromLegalIssueLimit?fromIssue:fromLegalIssueLimit):fromIssue||fromLegalIssueLimit};
const formatDate=(value:string)=>{if(!value)return "—";const [y,m,d]=value.slice(0,10).split("-").map(Number);return new Intl.DateTimeFormat("ro-RO",{timeZone:"Europe/Bucharest",day:"2-digit",month:"2-digit",year:"numeric"}).format(new Date(Date.UTC(y,m-1,d)))};
const today=()=>{const parts=new Intl.DateTimeFormat("en-GB",{timeZone:"Europe/Bucharest",year:"numeric",month:"2-digit",day:"2-digit"}).formatToParts(new Date());const part=(type:string)=>parts.find(x=>x.type===type)?.value||"";return part("year")+"-"+part("month")+"-"+part("day")};
export default function Home(){
 const [session,setSession]=useState<any>(null),[loading,setLoading]=useState(true),[tab,setTab]=useState("dashboard"),[error,setError]=useState(""),[notice,setNotice]=useState("");
 const [mfaState,setMfaState]=useState<"checking"|"setup"|"challenge"|"ready"|"error">("checking"),[mfaFactorId,setMfaFactorId]=useState(""),[mfaQr,setMfaQr]=useState(""),[mfaSecret,setMfaSecret]=useState(""),[mfaCode,setMfaCode]=useState(""),[mfaBusy,setMfaBusy]=useState(false),[mfaError,setMfaError]=useState("");
 const [mfaRetry,setMfaRetry]=useState(0);
 const [companyProfile,setCompanyProfile]=useState<any>({});const [invoicePrefs,setInvoicePrefs]=useState<any>({model_factura:"modern",termen_plata_zile:0,text_subsol:"",transmitere_spv:"manual"});const [settingsLoading,setSettingsLoading]=useState(false),[settingsSaving,setSettingsSaving]=useState(false);
 const [microsoftConnectBusy,setMicrosoftConnectBusy]=useState(false),[microsoftConnectError,setMicrosoftConnectError]=useState("");
 const [microsoftTestBusy,setMicrosoftTestBusy]=useState(false),[microsoftTestMessage,setMicrosoftTestMessage]=useState("");
 const [clients,setClients]=useState<Client[]>([]),[invoices,setInvoices]=useState<Invoice[]>([]);
 const [clientId,setClientId]=useState(""),[clientName,setClientName]=useState(""),[cui,setCui]=useState(""),[reg,setReg]=useState(""),[address,setAddress]=useState(""),[email,setEmail]=useState(""),[phone,setPhone]=useState("");
 const [date,setDate]=useState(""),[serviceDate,setServiceDate]=useState(""),[due,setDue]=useState(""),[notes,setNotes]=useState("");
 const [invoiceType,setInvoiceType]=useState<"factura"|"avans">("factura"),[selectedAdvanceIds,setSelectedAdvanceIds]=useState<string[]>([]);
 const [lines,setLines]=useState<Line[]>([{denumire:"Servicii",descriere:"",cantitate:1,unitate:"buc",pret_unitar:0,cota_tva:0}]);
 const [current,setCurrent]=useState<any>(null),[loginEmail,setLoginEmail]=useState(""),[loginPass,setLoginPass]=useState("");
 const [invoiceTemplate,setInvoiceTemplate]=useState<"classic"|"corporate">("classic");
 const [newClient,setNewClient]=useState({denumire:"",cui:"",nr_reg_com:"",adresa:"",email:"",telefon:"",tip_client:"firma"});
 const [clientEditingId,setClientEditingId]=useState("");
 const [clientAnafLoading,setClientAnafLoading]=useState(false),[clientAnafMessage,setClientAnafMessage]=useState("");
 const [clientDeleteBusyId,setClientDeleteBusyId]=useState("");
 const [deleteInvoiceBusyId,setDeleteInvoiceBusyId]=useState("");
 const [deletedInvoices,setDeletedInvoices]=useState<any[]>([]),[editInvoice,setEditInvoice]=useState<any>(null),[editHeader,setEditHeader]=useState<any>({}),[editLines,setEditLines]=useState<any[]>([]),[editSaving,setEditSaving]=useState(false),[spvFilter,setSpvFilter]=useState("all");
 const [search,setSearch]=useState("");
 const [sourceRef,setSourceRef]=useState<{ticketId:string;fisaId:string;ticketNumber:string}|null>(null);
 const deepLinkHandled=useRef("");
 const [anafLoading,setAnafLoading]=useState(false),[anafMessage,setAnafMessage]=useState("");
 const [supplierCif,setSupplierCif]=useState("43594993"),[supplierDays,setSupplierDays]=useState("30"),[supplierLoading,setSupplierLoading]=useState(false),[supplierMessages,setSupplierMessages]=useState<any[]>([]),[supplierStatus,setSupplierStatus]=useState("");
 const [supplierPreview,setSupplierPreview]=useState<any>(null),[supplierPreviewLoading,setSupplierPreviewLoading]=useState(false),[courierReceipt,setCourierReceipt]=useState(""),[courierReceiptDate,setCourierReceiptDate]=useState(""),[supplierPaymentDocumentNumber,setSupplierPaymentDocumentNumber]=useState(""),[supplierPaymentDate,setSupplierPaymentDate]=useState(""),[supplierPaymentMethod,setSupplierPaymentMethod]=useState("");
 const [anafArchive,setAnafArchive]=useState<any[]>([]),[archiveLoading,setArchiveLoading]=useState(false),[archiveSearch,setArchiveSearch]=useState(""),[archiveBusyId,setArchiveBusyId]=useState(""),[archiveProgress,setArchiveProgress]=useState("");
 const [archiveInvoice,setArchiveInvoice]=useState<any>(null),[archiveInvoiceLoading,setArchiveInvoiceLoading]=useState(false),[archivePayments,setArchivePayments]=useState<any[]>([]);
 const [archiveDirection,setArchiveDirection]=useState<"received"|"issued">("received"),[archiveYear,setArchiveYear]=useState("all"),[archiveMonth,setArchiveMonth]=useState("all");
 const [cloudArchiveBusy,setCloudArchiveBusy]=useState(false),[cloudArchiveProgress,setCloudArchiveProgress]=useState("");
 const [inventorySource,setInventorySource]=useState<any>(null);
 const [archivePayDate,setArchivePayDate]=useState(""),[archivePayAmount,setArchivePayAmount]=useState(""),[archivePayMethod,setArchivePayMethod]=useState("banca"),[archivePayReference,setArchivePayReference]=useState(""),[archivePayNotes,setArchivePayNotes]=useState(""),[archivePaySaving,setArchivePaySaving]=useState(false);
 const [oblioEmail,setOblioEmail]=useState(""),[oblioSecret,setOblioSecret]=useState(""),[oblioCif,setOblioCif]=useState("43594993"),[oblioLoading,setOblioLoading]=useState(false),[oblioResult,setOblioResult]=useState<any>(null);
 const [oblioHistory,setOblioHistory]=useState<any>({documents:[],collectionsList:[],clients:0,collections:0});
 const [oblioViewer,setOblioViewer]=useState<any>(null);
 const [collectionDate,setCollectionDate]=useState(""),[collectionAmount,setCollectionAmount]=useState(""),[collectionMethod,setCollectionMethod]=useState("banca"),[collectionReference,setCollectionReference]=useState(""),[collectionNotes,setCollectionNotes]=useState(""),[collectionSaving,setCollectionSaving]=useState(false),[collectionKey,setCollectionKey]=useState("");
 const [fiscalPaymentMethod,setFiscalPaymentMethod]=useState("numerar"),[fiscalBusy,setFiscalBusy]=useState(false),[fiscalMessage,setFiscalMessage]=useState(""),[fiscalReceipt,setFiscalReceipt]=useState("");
 const [fiscalCatalog,setFiscalCatalog]=useState<any[]>([]),[fiscalCatalogLoading,setFiscalCatalogLoading]=useState(false),[fiscalCatalogSearch,setFiscalCatalogSearch]=useState(""),[fiscalCategory,setFiscalCategory]=useState("Toate");
 const [fiscalCart,setFiscalCart]=useState<any[]>([]),[fiscalDirectBusy,setFiscalDirectBusy]=useState(false),[fiscalDirectMessage,setFiscalDirectMessage]=useState(""),[fiscalHistory,setFiscalHistory]=useState<any[]>([]);
 const [catalogDraft,setCatalogDraft]=useState<any>({categorie:"Servicii",tip:"serviciu",denumire:"",unitate:"serviciu",pret_unitar:"",cota_tva:0,activ:true}),[catalogEditingId,setCatalogEditingId]=useState("");
 const [catalogManagerOpen,setCatalogManagerOpen]=useState(false);

 const [anafPreview,setAnafPreview]=useState<any>(null),[anafPreviewBusy,setAnafPreviewBusy]=useState(false);const [bulkAnafBusy,setBulkAnafBusy]=useState(false),[bulkAnafProgress,setBulkAnafProgress]=useState("");const [refreshAnafBusy,setRefreshAnafBusy]=useState(false),[refreshAnafProgress,setRefreshAnafProgress]=useState("");

 useEffect(()=>{setDate(today());setServiceDate(today());setCollectionDate(today());setArchivePayDate(today())},[]);
 useEffect(()=>{supabase.auth.getSession().then(({data})=>{setSession(data.session);setLoading(false)});const {data:{subscription}}=supabase.auth.onAuthStateChange((_e,s)=>setSession(s));return()=>subscription.unsubscribe()},[]);
 useEffect(()=>{let active=true;if(!session){setMfaState("checking");return()=>{active=false}}setMfaState("checking");setMfaError("");(async()=>{try{const {data:assurance,error:assuranceError}=await supabase.auth.mfa.getAuthenticatorAssuranceLevel();if(assuranceError)throw assuranceError;if(!active)return;if(assurance?.currentLevel==="aal2"){setMfaState("ready");return}const {data:factors,error:factorsError}=await supabase.auth.mfa.listFactors();if(factorsError)throw factorsError;if(!active)return;const verified=(factors?.totp||[]).find((factor:any)=>factor.status==="verified");if(verified){setMfaFactorId(verified.id);setMfaQr("");setMfaSecret("");setMfaState("challenge")}else{setMfaFactorId("");setMfaQr("");setMfaSecret("");setMfaState("setup")}}catch(e:any){if(active){setMfaError(e?.message||"Nu am putut verifica autentificarea în doi pași.");setMfaState("error")}}})();return()=>{active=false}},[session?.access_token,mfaRetry]);
 useEffect(()=>{if(session&&mfaState==="ready")loadData()},[session,mfaState]);
 useEffect(()=>{const id=current?.id;const paid=Math.round(Number(current?.total_incasat||0)*100);const rest=Math.round(Number(current?.rest_de_plata??current?.total??0)*100);const key=id?"service-electric-fiscal-invoice-"+id+"-"+paid+"-"+rest+"-"+fiscalPaymentMethod:"";setFiscalReceipt(key?localStorage.getItem(key)||"":"")},[current?.id,current?.total_incasat,current?.rest_de_plata,current?.total,fiscalPaymentMethod]);
 useEffect(()=>{
  if(!session||mfaState!=="ready")return;
  const params=new URLSearchParams(window.location.search);
  const ticketId=params.get("source_ticket_id"),fisaId=params.get("source_fisa_id"),invoiceId=params.get("invoice_id");
  const key=ticketId&&fisaId?"source:"+ticketId+":"+fisaId:invoiceId?"invoice:"+invoiceId:"";
  if(!key||deepLinkHandled.current===key)return;
  deepLinkHandled.current=key;
  if(ticketId&&fisaId){loadInterventionSource(ticketId,fisaId);return}
  if(invoiceId){openInvoice(invoiceId).then(()=>window.history.replaceState(null,"",window.location.pathname))}
 },[session,mfaState]);
 useEffect(()=>{if(session&&mfaState==="ready"&&tab==="invoices")loadOblioHistory()},[session,mfaState,tab]);
 useEffect(()=>{if(session&&mfaState==="ready"&&tab==="archive")loadAnafArchive()},[session,mfaState,tab]);
 useEffect(()=>{if(session&&mfaState==="ready"&&invoices.length)archiveFilteredToCloud(invoices,"issued")},[session,mfaState,invoices.length]);
 useEffect(()=>{if(session&&mfaState==="ready"&&tab==="settings")loadCompanySettings()},[session,mfaState,tab]);
 useEffect(()=>{if(session&&mfaState==="ready"&&(tab==="new"||tab==="fiscal"||tab==="catalog")){loadFiscalCatalog();if(tab==="fiscal")loadFiscalHistory()}},[session,mfaState,tab]);
 useEffect(()=>{
  if(!supplierPreview)return;
  const previousOverflow=document.body.style.overflow;
  document.body.style.overflow="hidden";
  const onKeyDown=(event:KeyboardEvent)=>{if(event.key==="Escape")setSupplierPreview(null)};
  window.addEventListener("keydown",onKeyDown);
  return()=>{document.body.style.overflow=previousOverflow;window.removeEventListener("keydown",onKeyDown)};
 },[supplierPreview]);
 useEffect(()=>{
  if(!archiveInvoice)return;
  const previousOverflow=document.body.style.overflow;
  document.body.style.overflow="hidden";
  const onKeyDown=(event:KeyboardEvent)=>{if(event.key==="Escape")setArchiveInvoice(null)};
  window.addEventListener("keydown",onKeyDown);
  return()=>{document.body.style.overflow=previousOverflow;window.removeEventListener("keydown",onKeyDown)};
 },[archiveInvoice]);
 async function connectMicrosoftOneDrive(){if(!session?.access_token){setMicrosoftConnectError("Sesiunea a expirat. Autentifică-te din nou.");return;}setMicrosoftConnectBusy(true);setMicrosoftConnectError("");try{const response=await fetch("/api/microsoft/connect?format=json",{headers:{Authorization:"Bearer "+session.access_token},cache:"no-store"});const data=await response.json();if(!response.ok||!data.url)throw new Error(data.error||"Nu am putut iniția conectarea Microsoft.");window.location.assign(data.url);}catch(e:any){setMicrosoftConnectError(e.message||"Conectarea OneDrive nu a putut fi pornită.");setMicrosoftConnectBusy(false);}} 
 async function testMicrosoftOneDrive(){if(!session?.access_token){setMicrosoftTestMessage("Sesiunea a expirat. Autentifică-te din nou.");return;}setMicrosoftTestBusy(true);setMicrosoftTestMessage("");try{const response=await fetch("/api/microsoft/test",{method:"POST",headers:{Authorization:"Bearer "+session.access_token},cache:"no-store"});const data=await response.json();if(!response.ok||!data.ok)throw new Error(data.error||"Testul OneDrive a eșuat.");setMicrosoftTestMessage(data.message+" Fișier: "+data.file);}catch(e:any){setMicrosoftTestMessage(e.message||"Testul OneDrive a eșuat.");}finally{setMicrosoftTestBusy(false);}}
 async function loadCompanySettings(){setSettingsLoading(true);const {data,error}=await supabase.rpc("app_get_company_settings");if(error){setError("Setările firmei nu au putut fi încărcate: "+error.message);setSettingsLoading(false);return}setCompanyProfile(data?.profile||{});setInvoicePrefs(data?.invoice||{model_factura:"modern",termen_plata_zile:0,text_subsol:"",transmitere_spv:"manual"});setSettingsLoading(false)}
 async function saveCompanySettings(){setSettingsSaving(true);setError("");setNotice("");const {data,error}=await supabase.rpc("app_save_company_settings",{p_profile:companyProfile,p_invoice:invoicePrefs});if(error){setError("Setările nu au putut fi salvate: "+error.message)}else{setCompanyProfile(data?.profile||companyProfile);setInvoicePrefs(data?.invoice||invoicePrefs);setNotice("Setările firmei au fost salvate.")}setSettingsSaving(false)}
 async function loadData(){setError("");const {data,error}=await supabase.rpc("app_bootstrap");if(error){setError(error.message);return}setClients(data?.clients||[]);setInvoices(data?.invoices||[])}
 function invoiceCatalogKind(item:any):"servicii"|"manopera"|"produse"{const category=String(item?.categorie||"").toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g,"");const tip=String(item?.tip||"").toLowerCase();if(tip==="produs"||category.includes("produs"))return "produse";if(tip.includes("manopera")||category.includes("manopera")||category.includes("manopera"))return "manopera";return "servicii"}
 function chooseInvoiceCatalogItem(index:number,itemId:string){const item=fiscalCatalog.find((x:any)=>String(x.id)===itemId);if(!item)return;setLines(old=>old.map((line,j)=>j===index?{...line,catalog_id:String(item.id),catalog_type:invoiceCatalogKind(item),denumire:item.denumire||"",unitate:item.unitate||"buc",pret_unitar:Number(item.pret_unitar||0),cota_tva:Number(item.cota_tva||0)}:line))}
 async function loadFiscalCatalog(){setFiscalCatalogLoading(true);const {data,error}=await supabase.rpc("app_list_fiscal_catalog");if(error)setFiscalDirectMessage("Catalogul nu s-a putut încărca: "+error.message);else setFiscalCatalog(Array.isArray(data)?data:[]);setFiscalCatalogLoading(false)}
 async function loadFiscalHistory(){const {data,error}=await supabase.rpc("app_list_fiscal_receipts");if(error){setFiscalDirectMessage("Istoricul bonurilor nu s-a putut încărca: "+error.message);return}setFiscalHistory(Array.isArray(data)?data:[])}
 async function saveFiscalCatalogItem(){const payload={...catalogDraft,pret_unitar:Number(catalogDraft.pret_unitar||0),cota_tva:Number(catalogDraft.cota_tva||0),id:catalogEditingId||undefined};const {error}=await supabase.rpc("app_save_fiscal_catalog_item",{p_item:payload});if(error){setFiscalDirectMessage("Nu am putut salva poziția: "+error.message);return}setCatalogDraft({categorie:"Servicii",tip:"serviciu",denumire:"",unitate:"serviciu",pret_unitar:"",cota_tva:0,activ:true});setCatalogEditingId("");await loadFiscalCatalog();setFiscalDirectMessage("Poziția a fost salvată în catalog.")}
 function addFiscalCartItem(item:any){setFiscalCart(old=>[...old,{catalog_id:item.id,denumire:item.denumire,cantitate:1,unitate:item.unitate||"buc",pret_unitar:Number(item.pret_unitar||0),cota_tva:Number(item.cota_tva||0)}]);setFiscalDirectMessage("")}
 async function issueDirectFiscalReceipt(){
  if(!fiscalCart.length){setFiscalDirectMessage("Adaugă cel puțin o poziție pe bon.");return}
  const totalCents=fiscalCart.reduce((sum,item)=>sum+Math.round(Number(item.cantitate||0)*Number(item.pret_unitar||0)*100),0);
  if(totalCents<=0){setFiscalDirectMessage("Totalul bonului trebuie să fie mai mare decât zero.");return}
  if(fiscalCart.some(x=>!String(x.denumire||"").trim()||Number(x.cantitate)<=0||Number(x.pret_unitar)<0)){setFiscalDirectMessage("Verifică denumirea, cantitatea și prețul pozițiilor.");return}
  setFiscalDirectBusy(true);setFiscalDirectMessage("Se verifică Fisco și casa DATECS…");
  const attemptKey="service-electric-direct-fiscal-"+crypto.randomUUID();
  try{
   const fiscalConfig=JSON.parse(localStorage.getItem("service-electric-rjip-fiscal-config-v1")||"{}");
   if(fiscalConfig.provider&&fiscalConfig.provider!=="fisco")throw new Error("În setările casei este selectat DUDE. Selectează Fisco.");
   const base=String(fiscalConfig.base||"http://127.0.0.1:4040/api/v1").replace(/\/+$/,"");
   const api=async(path:string,options:RequestInit={})=>{const response=await fetch(base+path,{...options,headers:{"Content-Type":"application/json",...(options.headers||{})},cache:"no-store"});const body=await response.json().catch(()=>({}));if(!response.ok||body.ok===false)throw new Error(body.error?.message||body.message||"Fisco HTTP "+response.status);return body};
   const health=await api("/health");if(!health.printer?.ready)throw new Error("Casa DATECS nu este pregătită: "+(health.printer?.error||health.printer?.status||"verifică aparatul")+".");
   const vatResponse=await api("/vat-rates"),vatRates=vatResponse.vat||{},commands:string[]=[];let calculated=0;
   for(let index=0;index<fiscalCart.length;index++){
    const line=fiscalCart[index],name=String(line.denumire).replace(/[\r\n^]/g," ").trim().slice(0,72),qty=Math.round(Number(line.cantitate)*1000),price=Math.round(Number(line.pret_unitar)*100);
    if(!name||qty<=0||price<0)throw new Error("Poziția "+(index+1)+" are date invalide.");
    const rate=Number(line.cota_tva||0);let vatIndex=5;
    if(rate>0){const key=Object.keys(vatRates).find(k=>Math.abs(Number(vatRates[k])-rate)<0.001);if(!key||!["A","B","C","D"].includes(key))throw new Error("Cota TVA "+rate+"% nu corespunde grupelor configurate în casa de marcat.");vatIndex=["A","B","C","D"].indexOf(key)+1}
    calculated+=Math.round(qty*price/1000);commands.push("S^"+name+"^"+price+"^"+qty+"^"+"buc"+"^"+vatIndex+"^1");
   }
   if(calculated!==totalCents)throw new Error("Totalul pozițiilor nu s-a calculat corect.");
   const method=fiscalPaymentMethod==="card"?"2":"1";commands.push("P^"+method+"^"+totalCents);
   const result=await api("/print?wait=30",{method:"POST",body:JSON.stringify({syntax:"simplu",idempotency_key:attemptKey,commands})});
   let status=result.status,jobId=String(result.job_id||""),printed:any=result.result||{};
   if(status==="queued"||status==="processing"){if(!jobId)throw new Error("Fisco nu a returnat job_id; verifică starea înainte de retrimitere.");const started=Date.now();while(Date.now()-started<60000){await new Promise(resolve=>setTimeout(resolve,1000));const state=await api("/status?job_id="+encodeURIComponent(jobId));status=state.status;if(status==="printed"){printed=state.result||{};break}if(status==="failed")throw new Error(state.error?.message||"Casa a refuzat bonul.")}if(status!=="printed")throw new Error("Bonul este încă în procesare. Verifică Fisco; nu retrimite. Job "+jobId)}
   if(status!=="printed"||!printed?.SlipNumber)throw new Error("Fisco nu a confirmat tipărirea. Verifică jurnalul casei înainte de retrimitere.");
   const {error}=await supabase.rpc("app_register_direct_fiscal_receipt",{p_data:{data_emiterii:today(),total:totalCents/100,metoda:fiscalPaymentMethod,numar_bon:String(printed.SlipNumber),numar_z:String(printed.nZrep||""),serie_aparat:String(printed.DeviceSerial||""),pozitii:fiscalCart,idempotency_key:attemptKey}});
   if(error)throw new Error("Bonul nr. "+printed.SlipNumber+" este tipărit, dar salvarea în istoric a eșuat: "+error.message+". Nu emite din nou bonul.");
   setFiscalDirectMessage("Bon fiscal emis și salvat: nr. "+printed.SlipNumber+" · Z "+(printed.nZrep||"—")+" · "+money(totalCents/100)+".");
   setFiscalCart([]);await loadFiscalHistory();
  }catch(e:any){setFiscalDirectMessage(e?.message||"Nu am putut emite bonul. Verifică starea în Fisco înainte de retrimitere.");}
  finally{setFiscalDirectBusy(false)}
 }


 async function loadInterventionSource(ticketId:string,fisaId:string){
  setError("");setNotice("Se preia fișa de intervenție…");
  try{
   const {data,error}=await supabase.rpc("app_get_intervention_invoice_source",{p_ticket_id:Number(ticketId),p_fisa_id:Number(fisaId)});
   if(error)throw error;
   const ticket=data?.ticket,fisa=data?.fisa,sourceClient=data?.client||{};
   if(!ticket||!fisa)throw new Error("Fișa de intervenție nu a fost găsită.");
   if(fisa.facturat||fisa.factura_numar)throw new Error("Fișa este deja marcată ca facturată. Verifică numărul facturii în aplicația de fișe.");
   const clientCui=String(fisa.client_cif||"").trim();
   const {data:bootstrap,error:bootstrapError}=await supabase.rpc("app_bootstrap");
   if(bootstrapError)throw bootstrapError;
   const normalize=(value:any)=>String(value||"").toUpperCase().replace(/^RO/,"").replace(/[^A-Z0-9]/g,"");
   const known=clientCui?(bootstrap?.clients||[]).find((item:any)=>normalize(item.cui)===normalize(clientCui)):undefined;
   const name=known?.denumire||fisa.client_nume||sourceClient.name||ticket.nume||"Client";
   const billAddress=known?.adresa||ticket.adresa||"";
   const clientEmail=known?.email||sourceClient.email||ticket.email||"";
   const clientPhone=known?.telefon||sourceClient.phone||ticket.telefon||"";
   const parseList=(value:any)=>{
    if(Array.isArray(value))return value;
    if(typeof value==="string"){try{const parsed=JSON.parse(value);return Array.isArray(parsed)?parsed:[]}catch{return []}}
    return [];
   };
   const materials=parseList(fisa.materiale).map((item:any)=>({name:item.name||item.nume||item.denumire||"",qty:Number(item.qty??item.cantitate??1),price:Number(item.price??item.pret??item.pret_unitar??0)})).filter((item:any)=>item.name);
   const labor=parseList(fisa.manopera_detalii).map((item:any)=>({name:item.name||item.nume||item.denumire||"Manoperă",qty:Number(item.qty??item.cantitate??1),price:Number(item.price??item.pret??item.pret_unitar??0)})).filter((item:any)=>item.name);
   const address=[ticket.adresa,ticket.scara&&"Scara "+ticket.scara,ticket.apartament&&"Ap. "+ticket.apartament,ticket.etaj&&"Etaj "+ticket.etaj].filter(Boolean).join(", ");
   const serviceDate=String(fisa.data_interventie||ticket.created_at||"").slice(0,10).split("-").reverse().join(".");
   const details=[
    materials.length?"Produse/materiale utilizate: "+materials.map((item:any)=>item.name+(item.qty!==1?" × "+item.qty:"")).join("; "):"",
    labor.length?"Servicii/manoperă efectuate: "+labor.map((item:any)=>item.name+(item.qty!==1?" × "+item.qty:"")).join("; "):"",
    !labor.length&&String(fisa.lucrari_efectuate||"").trim()?"Servicii/manoperă efectuate: "+String(fisa.lucrari_efectuate).trim():"",
    "Adresă intervenție: "+(address||"necompletată")
   ].filter(Boolean);
   const serviceTitle="Servicii conform fișei nr. "+ticket.numar+(serviceDate?" din "+serviceDate:"");
   const description=serviceTitle+"\n"+details.join("\n");
   const calculated=materials.reduce((sum:number,item:any)=>sum+item.qty*item.price,0)+labor.reduce((sum:number,item:any)=>sum+item.qty*item.price,0);
   const savedTotal=Number(fisa.total||0);const amount=savedTotal>0?savedTotal:calculated;
   const newLine={denumire:serviceTitle,descriere:details.join("\n"),cantitate:1,unitate:"serviciu",pret_unitar:amount,cota_tva:0};
   setClientId(known?.id||"");setClientName(name);setCui(clientCui);setReg(known?.nr_reg_com||"");setAddress(billAddress);setEmail(clientEmail);setPhone(clientPhone);
   setLines([newLine]);setDate(today());setServiceDate(today());setDue("");setNotes("Servicii conform fișei de intervenție "+ticket.numar);
   setSourceRef({ticketId:String(ticket.id),fisaId:String(fisa.id),ticketNumber:String(ticket.numar)});
   const draftItem={...newLine,id:"draft-intervention",valoare_totala:amount};
   setCurrent({isDraftPreview:true,serie:"SE",numar:"—",data_document:today(),data_prestarii:today(),client_denumire:name,client_cui:clientCui,client_nr_reg_com:known?.nr_reg_com||"",client_adresa:billAddress,client_email:clientEmail,items:[draftItem],total_fara_tva:amount,total_tva:0,total:amount,observatii:"Servicii conform fișei de intervenție "+ticket.numar});
   setTab("preview");setNotice("Fișa "+ticket.numar+" a fost preluată. Verifică clientul și factura; emiterea se face doar după apăsarea butonului „Emite factura”.");
   window.history.replaceState(null,"",window.location.pathname);
  }catch(e:any){setError(e.message||"Fișa nu a putut fi preluată.");setNotice("")}
 }

 const totals=useMemo(()=>lines.reduce((a,l)=>{const net=Math.round(Number(l.cantitate||0)*Number(l.pret_unitar||0)*100)/100;const vat=0;return {net:a.net+net,vat:a.vat,total:a.total+net}},{net:0,vat:0,total:0}),[lines]);
 const availableAdvances=useMemo(()=>{const norm=(v:any)=>String(v||"").trim().toLowerCase().replace(/\s+/g," ");if(!clientName.trim()||sourceRef)return [];return invoices.filter(f=>f.tip_document==="avans"&&Number(f.avans_disponibil||0)>0&&(clientId?f.client_id===clientId:(norm(f.client_denumire)===norm(clientName)&&norm(f.client_cui)===norm(cui)&&norm(f.client_adresa)===norm(address))));},[invoices,clientId,clientName,cui,address,sourceRef]);
 const selectedAdvances=availableAdvances.filter(f=>selectedAdvanceIds.includes(f.id));
 const selectedAdvanceTotal=invoiceType==="factura"?selectedAdvances.reduce((sum,f)=>sum+Number(f.avans_disponibil||0),0):0;
 const invoicePayableTotal=Math.max(0,totals.total-selectedAdvanceTotal);
 async function loadOblioHistory(){const {data,error}=await supabase.rpc("app_list_oblio_imports");if(!error&&data)setOblioHistory(data);else if(error)setError("Istoricul Oblio nu a putut fi încărcat: "+error.message)}
 function duplicateOblioInvoice(document:any){
  setError("");setNotice("");
  const p=document?.payload||{};
  const c=p.client||{};
  const products=Array.isArray(p.products)?p.products:[];
  const isStorno=String(p.storno)==="1"||String(p.type||"").toLowerCase().includes("storno");
  if(isStorno){setError("Un document storno din Oblio nu poate fi copiat ca factură obișnuită.");return}
  if(!products.length){setError("Factura importată nu conține poziții. Reimportă istoricul Oblio pentru a prelua detaliile complete.");return}
  const currency=String(p.currency||document.currency||"RON").toUpperCase();
  if(currency!=="RON"){setError("Factura este în "+currency+". Conversia nu se face automat; verifică documentul înainte de a crea o factură nouă.");return}
  const cif=String(c.cif||document.client_cui||"").replace(/^RO/i,"").replace(/[^0-9]/g,"");
  const savedClient=clients.find((x:any)=>String(x.cui||"").replace(/^RO/i,"").replace(/[^0-9]/g,"")===cif&&cif)||clients.find((x:any)=>String(x.denumire||"").trim().toLowerCase()===String(c.name||document.client_denumire||"").trim().toLowerCase());
  setClientId(savedClient?.id||"");
  setClientName(c.name||document.client_denumire||"");
  setCui(c.cif||document.client_cui||"");
  setReg(c.rc&&c.rc!=="-/-/-"?c.rc:"");
  setAddress([c.address,c.city,c.state,c.country].filter(Boolean).join(", "));
  setEmail(c.email||"");setPhone(c.phone||"");
  const issueDate=today(),days=Math.max(0,Number(invoicePrefs?.termen_plata_zile||0));
  const dueDate=days?(()=>{const d=new Date(issueDate+"T12:00:00");d.setDate(d.getDate()+days);return dateIso(d)})():"";
  setDate(issueDate);setServiceDate(issueDate);setDue(dueDate);setNotes("");
  setInvoiceType("factura");setSelectedAdvanceIds([]);setSourceRef(null);
  setLines(products.map((item:any)=>({denumire:String(item.name||"").trim(),descriere:String(item.description||""),cantitate:Number(item.quantity||1),unitate:String(item.measuringUnit||"buc"),pret_unitar:Number(item.price||0),cota_tva:Number(item.vatPercentage||0)})));
  setCurrent(null);setOblioViewer(null);setTab("new");
  setNotice("Datele facturii Oblio "+(document.serie||p.seriesName||"")+" "+(document.numar||p.number||"")+" au fost preluate într-o factură nouă. Verifică beneficiarul, pozițiile, prețurile și scadența. Documentul Oblio rămâne doar în arhivă și nu este modificat.");
 }
 function openOblioInvoice(document:any){if(!document?.payload){setError("Factura nu conține detaliile importate. Reimportă istoricul Oblio pentru acest document.");return}setOblioViewer(document)}
 async function importOblio(){setError("");setNotice("");setOblioResult(null);if(!oblioEmail.trim()||!oblioSecret.trim()||!oblioCif.trim()){setError("Completează datele de conectare Oblio și CUI-ul firmei.");return}setOblioLoading(true);try{const {data:{session:activeSession}}=await supabase.auth.getSession();const response=await fetch("/api/import/oblio",{method:"POST",headers:{"Content-Type":"application/json","Authorization":`Bearer ${activeSession?.access_token||""}`},body:JSON.stringify({clientId:oblioEmail,clientSecret:oblioSecret,cif:oblioCif})});const data=await response.json();if(!response.ok)throw new Error(data.error||"Importul Oblio a eșuat.");const {data:stored,error:storeError}=await supabase.rpc("app_import_oblio",{p_clients:data.clients,p_documents:data.documents});if(storeError)throw new Error("Datele au fost citite din Oblio, dar salvarea a eșuat: "+storeError.message);setOblioResult({...data,stored});setOblioSecret("");setNotice("Importul Oblio s-a încheiat. Datele au fost salvate fără a emite facturi noi.");await loadData();}catch(e:any){setError(e.message||"Importul nu a putut fi finalizat.");}finally{setOblioLoading(false)}}
 async function attachArchivePaymentStatus(documents:any[]){const {data:payments,error}=await supabase.from("anaf_supplier_payments").select("cif,anaf_message_id,amount");if(error)throw error;const totals=new Map<string,number>();for(const p of payments||[]){const key=String(p.cif||"").replace(/[^0-9]/g,"")+":"+String(p.anaf_message_id||"");totals.set(key,(totals.get(key)||0)+Number(p.amount||0));}return documents.map((doc:any)=>{const key=String(doc.cif||doc.sender_cif||"").replace(/[^0-9]/g,"")+":"+String(doc.anaf_message_id||"");const total=Number(doc.invoice_total||0),prepaid=Number(doc.prepaid_total||0),paid=prepaid+(totals.get(key)||0),remaining=Math.max(0,total-paid),status=total>0?(remaining<=0.01?"paid":paid>0.01?"partial":"unpaid"):"unknown";return {...doc,paid_total:paid,remaining_total:remaining,payment_status:status};});}
 async function loadAnafArchive(){setArchiveLoading(true);setError("");setArchiveProgress("Se verifică documentele din arhivă…");try{const {data:{session:activeSession}}=await supabase.auth.getSession();const headers={Authorization:`Bearer ${activeSession?.access_token||""}`};const response=await fetch("/api/anaf/archive",{headers,cache:"no-store"});const data=await response.json();if(!response.ok)throw new Error(data.error||"Nu am putut încărca arhiva SPV.");let documents=await attachArchivePaymentStatus(data.documents||[]);setAnafArchive(documents);const pending=documents.filter((doc:any)=>!doc.has_xml&&doc.anaf_message_id&&doc.cif);let saved=0,failed=0;for(let i=0;i<pending.length;i++){const doc=pending[i];setArchiveProgress("Arhivez automat documentul "+(i+1)+" din "+pending.length+"…");try{const download=await fetch("/api/anaf/download?cif="+encodeURIComponent(doc.cif)+"&id="+encodeURIComponent(doc.anaf_message_id),{headers,cache:"no-store"});if(download.ok)saved++;else failed++;}catch{failed++;}}if(pending.length){const refreshed=await fetch("/api/anaf/archive",{headers,cache:"no-store"});const refreshedData=await refreshed.json();if(refreshed.ok){documents=await attachArchivePaymentStatus(refreshedData.documents||[]);setAnafArchive(documents);}setArchiveProgress("Preluare SPV încheiată: "+saved+" XML-uri descărcate"+(failed?", "+failed+" nereușite":"")+".");}else{setArchiveProgress("Arhiva SPV este actualizată.");}if(documents.length)await archiveFilteredToCloud(documents,"received");}catch(e:any){setError(e.message||"Arhiva SPV nu poate fi încărcată.");setArchiveProgress("");}finally{setArchiveLoading(false)}}
 async function openArchiveInvoice(doc:any){
  if(!doc.has_xml){setError("Factura nu are încă XML arhivat.");return}
  setArchiveInvoiceLoading(true);setError("");
  try{
   const {data:{session:activeSession}}=await supabase.auth.getSession();
   const response=await fetch("/api/anaf/archive?id="+encodeURIComponent(doc.anaf_message_id)+"&cif="+encodeURIComponent(doc.cif)+"&view=1",{headers:{Authorization:"Bearer "+(activeSession?.access_token||"")},cache:"no-store"});
   const data=await response.json();if(!response.ok)throw new Error(data.error||"Factura nu poate fi afișată.");
   const {data:payments,error}=await supabase.from("anaf_supplier_payments").select("*").eq("cif",doc.cif).eq("anaf_message_id",doc.anaf_message_id).order("payment_date",{ascending:true});
   if(error)throw error;setArchiveInvoice({...data,doc});setArchivePayments(payments||[]);
   setArchivePayDate(today());setArchivePayAmount("");setArchivePayMethod("banca");setArchivePayReference("");setArchivePayNotes("");
  }catch(e:any){setError(e.message||"Nu am putut deschide factura SPV.");}finally{setArchiveInvoiceLoading(false)}
 }
 async function saveArchivePayment(){
  if(!archiveInvoice?.doc)return;
  if(String(archiveInvoice.invoice?.currency||"RON").toUpperCase()!=="RON"){setError("Înregistrarea în RJIP acceptă momentan doar facturi în RON. Nu convertim automat o sumă în valută.");return}
  const amount=Number(archivePayAmount),total=Number(archiveInvoice.invoice?.invoice_total||0);
  const paid=Number(archiveInvoice.invoice?.prepaid_total||0)+archivePayments.reduce((sum,p)=>sum+Number(p.amount||0),0),remaining=Math.max(0,total-paid);
  if(!archivePayDate||!Number.isFinite(amount)||amount<=0){setError("Completează data și o sumă validă.");return}
  if(amount>remaining+0.001){setError("Suma depășește soldul rămas de "+money(remaining)+".");return}
  setArchivePaySaving(true);setError("");
  try{const {data:{user}}=await supabase.auth.getUser();const {data,error}=await supabase.from("anaf_supplier_payments").insert({cif:archiveInvoice.doc.cif,anaf_message_id:archiveInvoice.id,invoice_number:archiveInvoice.invoice?.invoice_number||null,supplier_name:archiveInvoice.invoice?.supplier_name||archiveInvoice.doc?.supplier_name||"Furnizor SPV",payment_date:archivePayDate,amount,method:archivePayMethod,reference:archivePayReference||null,notes:archivePayNotes||null,created_by:user?.id}).select().single();if(error)throw error;
   setArchivePayments(old=>[...old,data]);await loadAnafArchive();setArchivePayAmount("");setArchivePayReference("");setArchivePayNotes("");setNotice("Plata a fost înregistrată și trimisă automat în RJIP, la data plății efective.");
  }catch(e:any){setError(e.message||"Plata nu a putut fi salvată.");}finally{setArchivePaySaving(false)}
 }
 async function downloadArchivedXml(doc:any){setArchiveBusyId(doc.anaf_message_id);setError("");try{const {data:{session:activeSession}}=await supabase.auth.getSession();const headers={Authorization:"Bearer "+(activeSession?.access_token||"")};let response:Response;if(doc.has_xml){response=await fetch("/api/anaf/archive?id="+encodeURIComponent(doc.anaf_message_id)+"&cif="+encodeURIComponent(doc.cif),{headers,cache:"no-store"});}else{response=await fetch("/api/anaf/download?cif="+encodeURIComponent(doc.cif)+"&id="+encodeURIComponent(doc.anaf_message_id),{headers,cache:"no-store"});}if(!response.ok){const d=await response.json();throw new Error(d.error||"Documentul nu poate fi descărcat.");}const blob=await response.blob();const url=URL.createObjectURL(blob);const a=document.createElement("a");a.href=url;a.download="SPV-"+doc.anaf_message_id+".xml";a.click();URL.revokeObjectURL(url);if(!doc.has_xml)await loadAnafArchive();}catch(e:any){setError(e.message||"Descărcarea XML a eșuat.");}finally{setArchiveBusyId("");}}
 function archiveSafeName(value:any){return String(value||"necunoscut").normalize("NFD").replace(/[\u0300-\u036f]/g,"").replace(/[^a-zA-Z0-9._-]+/g,"-").replace(/^-+|-+$/g,"").slice(0,90)||"necunoscut"}
 function archiveCloudPath(doc:any,direction:"received"|"issued"){const date=String(direction==="received"?(doc.invoice_date||doc.created_at_anaf||""):(doc.data_document||"")).slice(0,10);const year=/^\d{4}/.test(date)?date.slice(0,4):"fara-an";const month=/^\d{4}-\d{2}/.test(date)?date.slice(5,7):"fara-luna";const partner=direction==="received"?(doc.supplier_name||"Furnizor"):(doc.client_denumire||"Client");const cui=String(direction==="received"?(doc.sender_cif||doc.cif||""):(doc.client_cui||"")).replace(/[^0-9]/g,"");const folder=archiveSafeName(partner)+(cui?"_"+cui:"");const number=direction==="received"?(doc.invoice_number||doc.anaf_message_id||"factura"):[doc.serie,doc.numar].filter(Boolean).join("-")||doc.id;const id=direction==="received"?(doc.anaf_message_id||doc.id):doc.id;return (direction==="received"?"primite":"emise")+"/"+year+"/"+month+"/"+folder+"/"+archiveSafeName(number)+"_"+archiveSafeName(id)+".xml"}
 async function saveArchiveDocumentToCloud(doc:any,direction:"received"|"issued",activeToken:string){const path=archiveCloudPath(doc,direction);let xml="";if(direction==="received"){if(!doc.has_xml)throw new Error("XML-ul nu este încă arhivat în SPV.");const response=await fetch("/api/anaf/archive?id="+encodeURIComponent(doc.anaf_message_id)+"&cif="+encodeURIComponent(doc.cif||doc.sender_cif||""),{headers:{Authorization:"Bearer "+activeToken},cache:"no-store"});if(!response.ok)throw new Error("Nu am putut prelua XML-ul original.");xml=await response.text();}else{xml=String(doc.xml_e_factura||"");if(!xml.trim())throw new Error("Factura emisă nu are XML e-Factura disponibil.");}const oneDriveResponse=await fetch("/api/microsoft/archive",{method:"POST",headers:{"Content-Type":"application/json",Authorization:"Bearer "+activeToken},body:JSON.stringify({path,xml}),cache:"no-store"});const oneDriveData=await oneDriveResponse.json();if(!oneDriveResponse.ok||!oneDriveData.ok)throw new Error(oneDriveData.error||"Nu am putut salva documentul în OneDrive.");const parts=path.split("/");const fileName=parts.pop()||"";const folder=parts.join("/");const storage=supabase.storage.from("efactura-arhiva");const {data:existing,error:listError}=await storage.list(folder,{search:fileName,limit:100});if(listError)throw listError;let supabaseExists=(existing||[]).some((item:any)=>item.name===fileName);if(!supabaseExists){const {error}=await storage.upload(path,new Blob([xml],{type:"application/xml;charset=utf-8"}),{upsert:false,contentType:"application/xml"});if(error&&!String(error.message||"").toLowerCase().includes("already exists"))throw error;supabaseExists=!error;}return {path,alreadyExists:Boolean(oneDriveData.alreadyExists&&supabaseExists),oneDriveAlreadyExists:Boolean(oneDriveData.alreadyExists),supabaseAlreadyExists:supabaseExists}}
 async function archiveFilteredToCloud(documents:any[],direction:"received"|"issued"){if(cloudArchiveBusy)return;setCloudArchiveBusy(true);setCloudArchiveProgress("Se pregătește arhiva cloud…");setError("");try{const {data:{session:activeSession}}=await supabase.auth.getSession();const token=activeSession?.access_token||"";if(!token)throw new Error("Sesiunea a expirat. Autentifică-te din nou.");let saved=0,already=0,skipped=0,failed=0;for(let i=0;i<documents.length;i++){const doc=documents[i];setCloudArchiveProgress("Verific în cloud "+(i+1)+" din "+documents.length+"…");try{const result=await saveArchiveDocumentToCloud(doc,direction,token);if(result.alreadyExists)already++;else saved++;}catch(e:any){if(String(e?.message||"").includes("nu are XML")||String(e?.message||"").includes("nu este încă arhivat"))skipped++;else failed++;}}setCloudArchiveProgress("Verificare cloud finalizată: "+saved+" documente noi salvate, "+already+" deja arhivate"+(skipped?", "+skipped+" fără XML":"")+(failed?", "+failed+" erori":"")+". Nu s-au suprascris documentele existente.");}catch(e:any){setError(e.message||"Nu am putut salva documentele în cloud.");setCloudArchiveProgress("");}finally{setCloudArchiveBusy(false)}}
 async function saveOneArchiveToCloud(doc:any,direction:"received"|"issued"){if(cloudArchiveBusy)return;setCloudArchiveBusy(true);setCloudArchiveProgress("Se salvează documentul în arhiva cloud…");setError("");try{const {data:{session:activeSession}}=await supabase.auth.getSession();const result=await saveArchiveDocumentToCloud(doc,direction,activeSession?.access_token||"");setCloudArchiveProgress(result.alreadyExists?"Documentul există deja în arhiva cloud; nu a fost reîncărcat.":"Document salvat în cloud: "+result.path);}catch(e:any){setError(e.message||"Documentul nu a putut fi salvat în cloud.");setCloudArchiveProgress("");}finally{setCloudArchiveBusy(false)}}
 async function loadSupplierInvoices(){setSupplierLoading(true);setSupplierStatus("");setError("");try{const {data:{session:activeSession}}=await supabase.auth.getSession();const response=await fetch(`/api/anaf/invoices?cif=${encodeURIComponent(supplierCif)}&days=${supplierDays}`,{headers:{Authorization:`Bearer ${activeSession?.access_token||""}`},cache:"no-store"});const data=await response.json();if(!response.ok)throw new Error(data.error||"Preluarea facturilor din SPV a eșuat.");setSupplierMessages(data.messages||[]);setSupplierStatus(data.count?`ANAF a returnat ${data.count} mesaje de tip factură primită.`:"ANAF nu a găsit facturi primite în intervalul selectat.");}catch(e:any){setSupplierStatus(e.message||"Nu am putut prelua facturile.");}finally{setSupplierLoading(false)}}
 async function previewSupplierInvoice(message:any){
  setSupplierPreviewLoading(true);setSupplierStatus("");
  try{const {data:{session:activeSession}}=await supabase.auth.getSession();const response=await fetch(`/api/anaf/download?cif=${encodeURIComponent(supplierCif)}&id=${encodeURIComponent(message.id)}&view=1`,{headers:{Authorization:`Bearer ${activeSession?.access_token||""}`},cache:"no-store"});const data=await response.json();if(!response.ok)throw new Error(data.error||"Nu am putut citi factura.");setSupplierPreview({...data, message});setCourierReceipt("");setCourierReceiptDate("");setSupplierPaymentDate("");setSupplierPaymentMethod("");}
  catch(e:any){setSupplierStatus(e.message||"Nu am putut afișa factura.");}finally{setSupplierPreviewLoading(false)}
 }
 async function downloadSupplierXml(message:any){
  setSupplierStatus("");
  try{
   const {data:{session:activeSession}}=await supabase.auth.getSession();
   const response=await fetch(`/api/anaf/download?cif=${encodeURIComponent(supplierCif)}&id=${encodeURIComponent(message.id)}`,{headers:{Authorization:`Bearer ${activeSession?.access_token||""}`},cache:"no-store"});
   if(!response.ok){const data=await response.json();throw new Error(data.error||"Nu am putut descărca factura.");}
   const blob=await response.blob(),url=URL.createObjectURL(blob),link=document.createElement("a");
   link.href=url;link.download=`anaf-${message.id}.xml`;link.click();URL.revokeObjectURL(url);
  }catch(e:any){setSupplierStatus(e.message||"Nu am putut descărca factura.");}
 }
 async function importSupplierInvoice(){
  if(!supplierPreview?.invoice){return}
  const inv=supplierPreview.invoice;
  if(!inv.total||inv.total<=0){setSupplierStatus("Totalul facturii nu a putut fi extras din XML. Nu am importat o sumă incorectă.");return}
  if(String(inv.currency||"RON").toUpperCase()!=="RON"){setSupplierStatus("Importul în RJIP este disponibil momentan doar pentru facturi în RON.");return}
  if(!supplierPaymentMethod||!supplierPaymentDate||!supplierPaymentDocumentNumber.trim()){setSupplierStatus("Completează metoda, data și numărul documentului de plată (chitanță / OP).");return}
  setSupplierPreviewLoading(true);setSupplierStatus("");
  try{
   const {data:{session:activeSession}}=await supabase.auth.getSession();const response=await fetch("/api/anaf/import-rjip",{method:"POST",headers:{"Content-Type":"application/json","Authorization":`Bearer ${activeSession?.access_token||""}`},body:JSON.stringify({cif:supplierCif,id:supplierPreview.id,invoice:inv,courierReceipt,courierReceiptDate,supplierPaymentDocumentNumber,supplierPaymentDate,supplierPaymentMethod})});
   const data=await response.json();if(!response.ok)throw new Error(data.error||"Importul în RJIP a eșuat.");
   setSupplierStatus(data.duplicate?"Factura exista deja în RJIP; nu am creat o dublură.":"Factura a fost importată în RJIP cu metoda de plată selectată, în așteptarea verificării.");
   setSupplierPreview(null);
  }catch(e:any){setSupplierStatus(e.message||"Nu am putut importa factura în RJIP.");}finally{setSupplierPreviewLoading(false)}
 }
 async function beginMfaEnrollment(){setMfaBusy(true);setMfaError("");try{const {data:factors,error:factorError}=await supabase.auth.mfa.listFactors();if(factorError)throw factorError;for(const factor of factors?.totp||[]){if((factor.status as string)==="unverified"){const {error:removeError}=await supabase.auth.mfa.unenroll({factorId:factor.id});if(removeError)throw new Error("Nu am putut curăța configurarea TOTP neterminată. Reîncarcă pagina și încearcă din nou.")}}const {data,error}=await supabase.auth.mfa.enroll({factorType:"totp",friendlyName:"Factura SERVICE ELECTRIC"});if(error)throw error;setMfaFactorId(data.id);setMfaQr(data.totp.qr_code);setMfaSecret(data.totp.secret)}catch(e:any){setMfaError(e?.message||"Nu am putut începe configurarea aplicației de autentificare.")}finally{setMfaBusy(false)}}
 async function verifyMfaCode(e:any){e.preventDefault();if(!mfaFactorId){setMfaError("Pornește mai întâi configurarea aplicației de autentificare.");return}const code=mfaCode.trim();if(!/\d{6}$/.test(code)){setMfaError("Introdu codul de 6 cifre din aplicația de autentificare.");return}setMfaBusy(true);setMfaError("");try{const {data:challenge,error:challengeError}=await supabase.auth.mfa.challenge({factorId:mfaFactorId});if(challengeError)throw challengeError;const {error:verifyError}=await supabase.auth.mfa.verify({factorId:mfaFactorId,challengeId:challenge.id,code});if(verifyError)throw verifyError;const {data:assurance,error:assuranceError}=await supabase.auth.mfa.getAuthenticatorAssuranceLevel();if(assuranceError)throw assuranceError;if(assurance?.currentLevel!=="aal2")throw new Error("Codul a fost acceptat, dar sesiunea nu a trecut la nivelul securizat. Reîncearcă.");setMfaCode("");setMfaState("ready")}catch(e:any){setMfaError(e?.message||"Codul nu a putut fi verificat. Încearcă din nou.")}finally{setMfaBusy(false)}}
 async function signIn(e:any){e.preventDefault();setError("");const {error}=await supabase.auth.signInWithPassword({email:loginEmail,password:loginPass});if(error)setError(error.message)}
 async function signOut(){await supabase.auth.signOut();setSession(null)}
 async function lookupAnaf(){const clean=cui.replace(/^RO/i,"").replace(/\D/g,"");if(!clean)return;setAnafLoading(true);setAnafMessage("");try{const r=await fetch("/api/anaf/cui",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({cui:clean})});const d=await r.json();if(!r.ok)throw new Error(d.error||"Interogarea ANAF a eșuat.");setClientName(d.denumire||clientName);setReg(d.nrRegCom||reg);setAddress(d.adresa||address);setCui(d.cui||clean);setClientId("");setAnafMessage("Date preluate din ANAF. Verifică informațiile înainte de emitere.");}catch(e:any){setAnafMessage(e.message||"Nu am putut prelua datele.");}finally{setAnafLoading(false)}}
 function pickClient(id:string){setClientId(id);setSelectedAdvanceIds([]);const c=clients.find(x=>x.id===id);if(c){setClientName(c.denumire);setCui(c.cui||"");setReg(c.nr_reg_com||"");setAddress(c.adresa||"");setEmail(c.email||"");setPhone(c.telefon||"")}else{setClientName("");setCui("");setReg("");setAddress("");setEmail("");setPhone("")}}
 async function lookupSavedClientCui(){
  const clean=String(newClient.cui||"").replace(/^RO/i,"").replace(/\D/g,"");
  if(!clean)return;
  setClientAnafLoading(true);setClientAnafMessage("");
  try{
   const response=await fetch("/api/anaf/cui",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({cui:clean})});
   const data=await response.json();if(!response.ok)throw new Error(data.error||"Interogarea ANAF a eșuat.");
   setNewClient(old=>({...old,cui:data.cui||clean,denumire:data.denumire||old.denumire,nr_reg_com:data.nrRegCom||old.nr_reg_com,adresa:data.adresa||old.adresa}));
   setClientAnafMessage("Date preluate din ANAF. Verifică și salvează clientul.");
  }catch(e:any){setClientAnafMessage(e.message||"Nu am putut prelua datele din ANAF.");}
  finally{setClientAnafLoading(false)}
 }
 async function deleteClient(client:Client){
  if(!window.confirm("Ștergi clientul „"+client.denumire+"”? Clienții folosiți pe facturi nu pot fi șterși."))return;
  setClientDeleteBusyId(client.id);setError("");setNotice("");
  try{const {error}=await supabase.rpc("app_delete_client",{p_id:client.id});if(error)throw error;await loadData();if(clientEditingId===client.id)cancelClientEdit();setNotice("Clientul a fost șters.");}
  catch(e:any){setError(e.message||"Clientul nu a putut fi șters.");}
  finally{setClientDeleteBusyId("")}
 }
 async function saveClient(e:any){
  e.preventDefault();setError("");setNotice("");
  const editing=!!clientEditingId;
  const payload={...newClient,id:clientEditingId||null};
  const {data,error}=await supabase.rpc("app_save_client",{p_client:payload});
  if(error){setError(error.message);return}
  await loadData();
  if(editing){
   if(clientId===data.id){setClientName(data.denumire);setCui(data.cui||"");setReg(data.nr_reg_com||"");setAddress(data.adresa||"");setEmail(data.email||"");setPhone(data.telefon||"")}
   setClientEditingId("");setNewClient({denumire:"",cui:"",nr_reg_com:"",adresa:"",email:"",telefon:"",tip_client:"firma"});
   setNotice("Datele clientului au fost actualizate.");return;
  }
  setClientId(data.id);setClientName(data.denumire);setCui(data.cui||"");setReg(data.nr_reg_com||"");setAddress(data.adresa||"");setEmail(data.email||"");setPhone(data.telefon||"");
  setNewClient({denumire:"",cui:"",nr_reg_com:"",adresa:"",email:"",telefon:"",tip_client:"firma"});
  setNotice("Client salvat.");setTab("new");
 }
 function editClient(client:Client){
  setError("");setNotice("");setClientEditingId(client.id);
  setNewClient({denumire:client.denumire||"",cui:client.cui||"",nr_reg_com:client.nr_reg_com||"",adresa:client.adresa||"",email:client.email||"",telefon:client.telefon||"",tip_client:client.tip_client||"firma"});
 }
 function cancelClientEdit(){
  setClientEditingId("");setNewClient({denumire:"",cui:"",nr_reg_com:"",adresa:"",email:"",telefon:"",tip_client:"firma"});setError("");setNotice("");
 }
 function previewDraft(){setError("");const items=lines.map((l,i)=>{const value=Math.round(Number(l.cantitate||0)*Number(l.pret_unitar||0)*100)/100;return {...l,id:"draft-"+i,valoare_totala:value}});const gross=items.reduce((a,x)=>a+Number(x.valoare_totala),0);const regularizari_avans=invoiceType==="factura"?selectedAdvances.map(f=>({factura_avans_id:f.id,serie:f.serie,numar:f.numar,data_document:f.data_document,suma:Number(f.avans_disponibil||0)})):[];const deduction=regularizari_avans.reduce((sum,x)=>sum+x.suma,0);setCurrent({isDraftPreview:true,tip_document:invoiceType,serie:"SE",numar:"—",data_document:date,data_prestarii:serviceDate||date,data_scadenta:due,client_denumire:clientName||"Client",client_cui:cui,client_nr_reg_com:reg,client_adresa:address,client_email:email,items,regularizari_avans,total_brut:gross,total_avans_regularizat:deduction,total_fara_tva:gross-deduction,total_tva:0,total:gross-deduction,observatii:notes});setTab("preview")}
 async function issueInvoice(){setError("");setNotice("");if(!clientName.trim()){setError("Completează denumirea clientului.");return}if(!date||!serviceDate){setError("Completează data emiterii și data livrării/prestării sau a avansului.");return}if(lines.some(l=>!l.denumire.trim()||Number(l.cantitate)<=0)){setError("Verifică pozițiile facturii.");return}if(lines.some(l=>Number(l.pret_unitar)<0)||totals.total<=0){setError("Totalul facturii trebuie să fie mai mare decât zero.");return}if(invoiceType==="avans"&&sourceRef){setError("Factura de avans se emite din fluxul principal, nu din fișa de intervenție deja finalizată.");return}if(invoiceType==="factura"&&selectedAdvanceIds.length!==selectedAdvances.length){setError("Clientul a fost schimbat. Verifică din nou facturile de avans selectate.");return}if(invoiceType==="factura"&&selectedAdvanceTotal>totals.total){setError("Avansul regularizat nu poate depăși valoarea facturii finale.");return}
 const payload={id:clientId||null,tip_client:String(cui||"").trim()?"firma":"persoana_fizica",denumire:clientName,cui,nr_reg_com:reg,adresa:address,email,telefon:phone,tara:"România"};
 const linePayload=lines.map((l,i)=>({...l,cota_tva:0,pozitie:i+1}));
 const args={p_client:payload,p_linii:linePayload,p_data:date,p_scadenta:due||null,p_observatii:notes||null,p_data_prestarii:serviceDate};
 const result=invoiceType==="avans"
  ?await supabase.rpc("app_issue_invoice_advance_v1",args)
  :selectedAdvanceIds.length
   ?await supabase.rpc("app_issue_invoice_final_v1",{...args,p_avans_ids:selectedAdvanceIds})
   :sourceRef
    ?await supabase.rpc("app_issue_intervention_invoice_v2",{...args,p_ticket_id:Number(sourceRef.ticketId),p_fisa_id:Number(sourceRef.fisaId)})
    :await supabase.rpc("app_issue_invoice_v2",args);
 const {data,error}=result;
 if(error){setError("Factura nu a fost emisă: "+error.message);return}
 const {data:invoice,error:readError}=await supabase.rpc("app_get_invoice",{p_id:data.id});
 if(readError){setError("Factura a fost emisă, dar nu am putut încărca detaliile: "+readError.message);return}
 let automaticAnafMessage="";
 if((invoicePrefs.transmitere_spv||"manual")==="automat"){
  try{
   const {data:{session:activeSession}}=await supabase.auth.getSession();
   const response=await fetch("/api/anaf/outbound/upload",{method:"POST",headers:{"Content-Type":"application/json","Authorization":"Bearer "+(activeSession?.access_token||"")},body:JSON.stringify({invoiceId:data.id}),cache:"no-store"});
   const result=await response.json();
   if(response.ok||response.status===202)automaticAnafMessage=result.warning||(" Transmitere SPV inițiată. Index ANAF: "+(result.indexIncarcare||"în curs de confirmare")+".");
   else automaticAnafMessage=" Factura a fost emisă, dar transmiterea automată SPV nu a reușit: "+(result.error||"verifică statusul SPV.")+" Poți încerca manual din factura emisă.";
  }catch(err:any){automaticAnafMessage=" Factura a fost emisă, dar transmiterea automată SPV nu a putut fi confirmată. Verifică Status SPV înainte de retransmitere.";}
 }
 setCurrent(invoice);await loadData();setTab("preview");setNotice((invoiceType==="avans"?"Factura de avans "+data.serie+" "+data.numar+" a fost emisă.":selectedAdvanceIds.length?"Factura finală "+data.serie+" "+data.numar+" a fost emisă, cu regularizarea automată a avansului de "+money(Number(data.avans_regularizat||0))+".":sourceRef?"Factura "+data.serie+" "+data.numar+" a fost emisă și asociată fișei "+sourceRef.ticketNumber+".":"Factura "+data.serie+" "+data.numar+" a fost emisă și salvată în baza de date.")+automaticAnafMessage);setSourceRef(null);setInvoiceType("factura");setSelectedAdvanceIds([]);
 }
 async function previewInvoiceForAnaf(){
  if(!current?.id||current.isDraftPreview){setError("Emite mai întâi factura.");return}
  setAnafPreviewBusy(true);setError("");setNotice("");
  try{
   const {data:{session:activeSession}}=await supabase.auth.getSession();
   const response=await fetch("/api/anaf/outbound/preview",{method:"POST",headers:{"Content-Type":"application/json","Authorization":"Bearer "+(activeSession?.access_token||"")},body:JSON.stringify({invoiceId:current.id}),cache:"no-store"});
   const data=await response.json();if(!response.ok)throw new Error(data.error||"Nu am putut genera XML-ul.");
   setAnafPreview(data);
  }catch(e:any){setError(e.message||"Previzualizarea XML a eșuat.");}
  finally{setAnafPreviewBusy(false)}
 }
 async function submitInvoiceToAnaf(){
  if(!current?.id||!anafPreview?.validation?.valid){setError("Factura nu are o validare ANAF reușită.");return}
  if(!window.confirm("Confirmi transmiterea REALĂ a facturii "+anafPreview.invoiceId+" în SPV? După transmitere nu trebuie retrimisă automat."))return;
  setAnafPreviewBusy(true);setError("");setNotice("");
  try{
   const {data:{session:activeSession}}=await supabase.auth.getSession();
   const response=await fetch("/api/anaf/outbound/upload",{method:"POST",headers:{"Content-Type":"application/json","Authorization":"Bearer "+(activeSession?.access_token||"")},body:JSON.stringify({invoiceId:current.id}),cache:"no-store"});
   const data=await response.json();if(!response.ok&&response.status!==202)throw new Error(data.error||"Transmiterea în SPV a eșuat.");
   setNotice(data.warning||("Factura a fost transmisă. Index ANAF: "+data.indexIncarcare));
   const {data:updated}=await supabase.rpc("app_get_invoice",{p_id:current.id});if(updated)setCurrent(updated);
  }catch(e:any){setError(e.message||"Transmiterea în SPV a eșuat.");}
  finally{setAnafPreviewBusy(false)}
 }
 async function refreshAllAnafStatuses(){
  const pending=invoices.filter((invoice:any)=>invoice.id_incarcare_anaf&&String(invoice.status_anaf||"").toLowerCase()!=="ok"&&!invoice.id_descarcare_anaf);
  if(!pending.length){await loadData();setNotice("Nu există facturi cu index ANAF care să necesite verificarea statusului.");return}
  setRefreshAnafBusy(true);setError("");setNotice("");let ok=0,inProgress=0,rejected=0,failed=0;const details:string[]=[];
  try{
   const {data:{session:activeSession}}=await supabase.auth.getSession();
   if(!activeSession?.access_token)throw new Error("Sesiunea a expirat. Autentifică-te din nou.");
   for(let i=0;i<pending.length;i++){
    const invoice=pending[i];setRefreshAnafProgress("Se verifică SE "+invoice.numar+" ("+(i+1)+"/"+pending.length+")…");
    try{
     const response=await fetch("/api/anaf/outbound/status?invoiceId="+encodeURIComponent(invoice.id),{headers:{"Authorization":"Bearer "+activeSession.access_token},cache:"no-store"});
     const result=await response.json();
     if(!response.ok){failed++;details.push("SE "+invoice.numar+": "+(result.error||"verificare nereușită"));continue}
     const status=String(result.status||"").toLowerCase();
     if(status==="ok"){ok++;details.push("SE "+invoice.numar+": confirmată ANAF");}
     else if(status==="nok"){rejected++;details.push("SE "+invoice.numar+": respinsă de ANAF");}
     else{inProgress++;details.push("SE "+invoice.numar+": încă în prelucrare");}
    }catch(e:any){failed++;details.push("SE "+invoice.numar+": "+(e.message||"eroare de rețea"));}
   }
   await loadData();
   setNotice("Verificare ANAF finalizată. Confirmate: "+ok+". În procesare: "+inProgress+". Respinse: "+rejected+". Erori de verificare: "+failed+"."+ (details.length?"\n"+details.join("\n"):""));
  }catch(e:any){setError(e.message||"Nu am putut verifica statusurile ANAF.");}
  finally{setRefreshAnafBusy(false);setRefreshAnafProgress("")}
 }
 async function submitAllUnsentInvoicesToAnaf(){
  const pending=invoices.filter((invoice:any)=>invoice.status==="emisa"&&!invoice.status_anaf&&!invoice.xml_e_factura&&!invoice.id_descarcare_anaf&&!invoice.trimisa_anaf_la);
  if(!pending.length){setNotice("Nu există facturi emise, complet netrimise, care să poată fi expediate în siguranță.");return}
  if(!window.confirm("Vor fi verificate și transmise individual "+pending.length+" facturi care nu au date sau status SPV. Facturile deja transmise sau cu răspuns ANAF vor fi excluse. Continui?"))return;
  setBulkAnafBusy(true);setError("");setNotice("");let sent=0,failed=0,details:string[]=[];
  try{
   const {data:{session:activeSession}}=await supabase.auth.getSession();
   if(!activeSession?.access_token)throw new Error("Sesiunea a expirat. Autentifică-te din nou.");
   for(let i=0;i<pending.length;i++){
    const invoice=pending[i];setBulkAnafProgress("Se verifică factura "+invoice.serie+" "+invoice.numar+" ("+(i+1)+"/"+pending.length+")…");
    try{
     const response=await fetch("/api/anaf/outbound/upload",{method:"POST",headers:{"Content-Type":"application/json","Authorization":"Bearer "+activeSession.access_token},body:JSON.stringify({invoiceId:invoice.id}),cache:"no-store"});
     const result=await response.json();
     if(response.ok||response.status===202){sent++;details.push(invoice.serie+" "+invoice.numar+": transmisă, index "+(result.indexIncarcare||"salvare în verificare"));}
     else{failed++;details.push(invoice.serie+" "+invoice.numar+": "+(result.error||"transmitere nereușită"));}
    }catch(e:any){failed++;details.push(invoice.serie+" "+invoice.numar+": "+(e.message||"eroare de rețea"));}
   }
   await loadData();
   setNotice("Proces finalizat. Transmise: "+sent+". Cu probleme: "+failed+". Verifică Status SPV pentru fiecare răspuns ANAF."+ (details.length?"\n"+details.join("\n"):""));
  }catch(e:any){setError(e.message||"Nu am putut porni transmiterea în lot.");}
  finally{setBulkAnafBusy(false);setBulkAnafProgress("")}
 }
 async function checkAnafOutboundStatus(){
  if(!current?.id)return;
  setAnafPreviewBusy(true);setError("");setNotice("");
  try{
   const {data:{session:activeSession}}=await supabase.auth.getSession();
   const response=await fetch("/api/anaf/outbound/status?invoiceId="+encodeURIComponent(current.id),{headers:{"Authorization":"Bearer "+(activeSession?.access_token||"")},cache:"no-store"});
   const data=await response.json();if(!response.ok)throw new Error(data.error||"Nu am putut verifica statusul ANAF.");
   setNotice(data.message+(data.downloadId?" Index descărcare: "+data.downloadId:""));
   const {data:updated}=await supabase.rpc("app_get_invoice",{p_id:current.id});if(updated)setCurrent(updated);
  }catch(e:any){setError(e.message||"Verificarea statusului a eșuat.");}
  finally{setAnafPreviewBusy(false)}
 }
 function previewOfficialAnafInvoice(){
  const xml=String(current?.xml_anaf_procesat||"");
  if(!xml){setError("XML-ul oficial returnat de ANAF nu este încă arhivat. Descarcă mai întâi arhiva oficială ANAF.");return}
  try{
   const doc=new DOMParser().parseFromString(xml,"application/xml");
   if(doc.getElementsByTagName("parsererror").length)throw new Error("XML-ul oficial ANAF nu poate fi citit.");
   const val=(parent:Document|Element,local:string)=>{const el=parent.getElementsByTagNameNS("*",local)[0];return el?.textContent?.trim()||""};
   const all=(parent:Document|Element,local:string)=>Array.from(parent.getElementsByTagNameNS("*",local));
   const invoiceId=val(doc,"ID"),issue=val(doc,"IssueDate"),due=val(doc,"DueDate"),currency=val(doc,"DocumentCurrencyCode")||"RON";
   const supplier=all(doc,"AccountingSupplierParty")[0],customer=all(doc,"AccountingCustomerParty")[0];
   const party=(root:Element|undefined,which:string)=>{
    if(!root)return {name:"—",cui:"",reg:"",street:"",city:"",county:"",email:"",phone:""};
    const p=all(root,"Party")[0]||root;
    return {name:val(p,"RegistrationName")||val(p,"Name")||"—",cui:val(p,"CompanyID")||val(p,"ID"),reg:val(p,"CompanyID"),street:val(p,"StreetName"),city:val(p,"CityName"),county:val(p,"CountrySubentity"),email:val(p,"ElectronicMail"),phone:val(p,"Telephone")};
   };
   const s=party(supplier,"supplier"),b=party(customer,"customer");
   const lines=all(doc,"InvoiceLine").map((line:any)=>({name:val(line,"Name")||val(line,"Description"),qty:val(line,"InvoicedQuantity"),unit:line.getElementsByTagNameNS("*","InvoicedQuantity")[0]?.getAttribute("unitCode")||"",price:val(line,"PriceAmount"),amount:val(line,"LineExtensionAmount"),tax:val(line,"Percent")||"0"}));
   const subtotal=val(doc,"LineExtensionAmount"),tax=val(doc,"TaxAmount"),total=val(doc,"PayableAmount")||val(doc,"TaxInclusiveAmount");
   const esc=(v:string)=>v.replace(/[&<>"']/g,ch=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[ch]!));
   const fmt=(v:string)=>{const n=Number(v);return Number.isFinite(n)?n.toLocaleString("ro-RO",{minimumFractionDigits:2,maximumFractionDigits:2})+" "+currency:esc(v)};
   const rows=lines.map((l:any,i:number)=>"<tr><td>"+(i+1)+"</td><td>"+esc(l.name)+"</td><td>"+esc(l.unit)+"</td><td class='num'>"+esc(l.qty)+"</td><td class='num'>"+fmt(l.price)+"</td><td class='num'>"+fmt(l.amount)+"</td></tr>").join("");
   const html="<!doctype html><html lang='ro'><head><meta charset='utf-8'><title>Factura "+esc(invoiceId)+" – XML ANAF</title><style>*{box-sizing:border-box}body{font:14px/1.4 Arial,sans-serif;color:#111;margin:0;background:#eee}.sheet{width:210mm;min-height:297mm;margin:16px auto;padding:16mm;background:#fff}.top{display:flex;align-items:flex-start;justify-content:space-between;gap:18px;padding-bottom:22px;border:0}.top-left{flex:1;min-width:0}.top h1{font-size:29px;line-height:1.1;margin:0 0 10px;font-weight:800}.top-meta{font-size:13px;line-height:1.9;font-weight:600}.top-logo{width:72mm;max-width:42%;height:auto;max-height:24mm;object-fit:contain;object-position:right top}.muted{color:#555}.parties{display:grid;grid-template-columns:1fr 1fr;gap:7mm;margin:14px 0 28px}.party h3{border:1px solid #222;padding:9px;margin:0 0 10px;font-size:14px;font-weight:700}.party{font-size:13px;line-height:1.5}.party div{margin:2px 0}.tag{font-size:12px;color:#245b91;font-weight:bold}.items{width:100%;border-collapse:collapse;margin-top:22px;table-layout:fixed}.items th,.items td{padding:10px 7px;border-bottom:1px solid #ccc;text-align:left;vertical-align:middle;overflow-wrap:normal;word-break:normal}.items th{border-top:1px solid #555;border-bottom:1px solid #555;font-size:12px;white-space:normal}.items th:nth-child(3),.items td:nth-child(3),.items th:nth-child(4),.items td:nth-child(4),.items th:nth-child(5),.items td:nth-child(5),.items th:nth-child(6),.items td:nth-child(6){white-space:nowrap}.items td:nth-child(2){overflow-wrap:anywhere;line-height:1.35}.num{text-align:right!important;white-space:nowrap}.totals{margin:24px 0 0 auto;width:320px}.totals div{display:flex;justify-content:space-between;padding:8px;border-bottom:1px solid #ddd}.totals .grand{font-size:19px;font-weight:bold;border-top:2px solid #222}.foot{margin-top:36px;border-top:1px solid #ddd;padding-top:12px;font-size:12px;color:#555}.actions{position:sticky;top:0;background:#183c66;padding:10px;text-align:right}.actions button{padding:9px 16px;border:0;border-radius:6px;background:white;font-weight:bold;cursor:pointer}@page{size:A4 portrait;margin:0}@media print{html,body{width:210mm!important;min-height:297mm!important;margin:0!important;padding:0!important;background:#fff!important}.sheet{width:210mm!important;max-width:none!important;min-height:297mm!important;margin:0!important;padding:14mm!important;box-shadow:none!important;break-inside:auto!important;page-break-inside:auto!important}.items{page-break-inside:auto}.items tr{break-inside:avoid;page-break-inside:avoid}.actions{display:none!important;visibility:hidden!important}}</style></head><body><div class='actions'><button onclick='window.print()'>Tipărește / Salvează PDF</button></div><main class='sheet'><div class='top'><div class='top-left'><h1>FACTURA</h1><div class='top-meta'>Serie/Număr: <b>"+esc(invoiceId)+"</b><br>Data emiterii: <b>"+esc(issue)+"</b></div></div><img class='top-logo' src='/service-electric-logo.svg' alt='SERVICE ELECTRIC'></div><div class='parties'><section class='party'><h3>FURNIZOR</h3><b>"+esc(s.name)+"</b><div>CUI: "+esc(s.cui)+"</div><div>"+esc(s.street)+"</div><div>"+esc(s.city)+" "+esc(s.county)+"</div><div>"+esc(s.phone)+"</div><div>"+esc(s.email)+"</div></section><section class='party'><h3>CLIENT</h3><b>"+esc(b.name)+"</b><div>Cod fiscal: "+esc(b.cui)+"</div><div>"+esc(b.street)+"</div><div>"+esc(b.city)+" "+esc(b.county)+"</div><div>"+esc(b.phone)+"</div><div>"+esc(b.email)+"</div></section></div><table class='items'><colgroup><col style='width:7%'><col style='width:43%'><col style='width:8%'><col style='width:10%'><col style='width:16%'><col style='width:16%'></colgroup><thead><tr><th>Nr.</th><th>Denumire produs / serviciu</th><th>UM</th><th class='num'>Cantitate</th><th class='num'>Preț unitar</th><th class='num'>Valoare</th></tr></thead><tbody>"+rows+"</tbody></table><div class='totals'><div><span>Subtotal</span><b>"+fmt(subtotal)+"</b></div><div><span>TVA</span><b>"+fmt(tax)+"</b></div><div class='grand'><span>Total de plată</span><b>"+fmt(total)+"</b></div></div><div class='foot'>Reprezentare pentru citire și tipărire. Documentul electronic original este XML-ul returnat de ANAF, împreună cu semnătura electronică asociată.</div></main></body></html>";
   const win=window.open("","_blank");if(!win)throw new Error("Browserul a blocat fereastra de previzualizare. Permite ferestrele pop-up pentru acest site.");
   win.document.open();win.document.write(html);win.document.close();
  }catch(e:any){setError(e?.message||"Nu am putut genera previzualizarea facturii oficiale.")}
 }
 async function downloadAnafArchive(){
  if(!current?.id)return;
  setAnafPreviewBusy(true);setError("");setNotice("");
  try{
   const {data:{session:activeSession}}=await supabase.auth.getSession();
   const response=await fetch("/api/anaf/outbound/archive?invoiceId="+encodeURIComponent(current.id),{headers:{"Authorization":"Bearer "+(activeSession?.access_token||"")},cache:"no-store"});
   if(!response.ok){const data=await response.json().catch(()=>({}));throw new Error(data.error||"Nu am putut descărca arhiva ANAF.");}
   const blob=await response.blob();const url=URL.createObjectURL(blob);const a=document.createElement("a");a.href=url;a.download="e-Factura-ANAF-"+current.serie+"-"+current.numar+".zip";a.click();URL.revokeObjectURL(url);
   setNotice("Arhiva oficială ANAF a fost descărcată și salvată în dosarul facturii.");
   const {data:updated}=await supabase.rpc("app_get_invoice",{p_id:current.id});if(updated)setCurrent(updated);
  }catch(e:any){setError(e.message||"Descărcarea arhivei ANAF a eșuat.");}
  finally{setAnafPreviewBusy(false)}
 }
 async function openInvoice(id:string){const {data,error}=await supabase.rpc("app_get_invoice",{p_id:id});if(error){setError(error.message);return}setCurrent(data);setTab("preview")}
 async function startInvoiceEdit(invoice:any){const {data,error}=await supabase.rpc("app_get_invoice",{p_id:invoice.id});if(error){setError(error.message);return}if(Number(data.total_incasat||0)>0||data.status_anaf||data.xml_e_factura||data.id_descarcare_anaf||data.trimisa_anaf_la){setError("Factura cu încasări sau date SPV nu poate fi modificată.");return}setEditInvoice(data);setEditHeader({serie:data.serie,numar:String(data.numar),data_document:data.data_document,data_scadenta:data.data_scadenta||"",client_denumire:data.client_denumire,client_cui:data.client_cui||"",client_nr_reg_com:data.client_nr_reg_com||"",client_adresa:data.client_adresa||"",client_email:data.client_email||"",observatii:data.observatii||""});setEditLines((data.items||[]).map((x:any)=>({denumire:x.denumire||x.descriere,descriere:x.denumire?(x.descriere||""):"",cantitate:Number(x.cantitate),unitate:x.unitate,pret_unitar:Number(x.pret_unitar),cota_tva:Number(x.cota_tva||0)})));setTab("editInvoice");}
 async function saveInvoiceEdit(){if(!editInvoice)return;setEditSaving(true);setError("");try{const {error}=await supabase.rpc("app_update_invoice",{p_id:editInvoice.id,p_header:editHeader,p_linii:editLines});if(error)throw error;await loadData();const {data}=await supabase.rpc("app_get_invoice",{p_id:editInvoice.id});setCurrent(data);setEditInvoice(null);setTab("preview");setNotice("Factura a fost actualizată.");}catch(e:any){setError(e.message||"Factura nu a putut fi modificată.");}finally{setEditSaving(false)}}
 async function loadDeletedInvoices(){const {data,error}=await supabase.rpc("app_list_deleted_invoices");if(error){setError(error.message);return}setDeletedInvoices(data||[])}
 async function restoreInvoice(id:string){const {error}=await supabase.rpc("app_restore_invoice",{p_id:id});if(error){setError(error.message);return}await loadDeletedInvoices();await loadData();setNotice("Factura a fost restaurată.");}
 async function deleteTestInvoice(invoice:Invoice){
  const label=invoice.serie+" "+invoice.numar;
  const confirmed=window.confirm("Muți factura în arhiva „Facturi șterse” "+label+" din aplicație? Factura va putea fi restaurată ulterior, iar numărul rămâne rezervat.");
  if(!confirmed)return;
  setDeleteInvoiceBusyId(invoice.id);setError("");setNotice("");
  try{
   const {data,error}=await supabase.rpc("app_soft_delete_invoice",{p_id:invoice.id,p_note:"Arhivată din lista facturilor"});
   if(error)throw error;
   await loadData();
   setNotice("Factura "+label+" a fost mutată în arhiva facturilor șterse. Numărul rămâne rezervat.");
  }catch(e:any){setError(e.message||"Factura nu a putut fi ștearsă.");}
  finally{setDeleteInvoiceBusyId("")}
 }
 function startCollection(invoice:any){
  setCurrent(invoice);
  setCollectionDate(today());
  setCollectionAmount(String(Number(invoice.rest_de_plata??invoice.total??0).toFixed(2)));
  setCollectionMethod("banca");
  setCollectionReference("");
  setCollectionNotes("");
  setCollectionKey(crypto.randomUUID());
  setError("");
  setNotice("");
  setTab("preview");
 }
 async function saveCollection(){
  if(!current?.id||current.isDraftPreview){setError("Încasarea poate fi înregistrată doar pentru o factură emisă.");return}
  const amount=Number(collectionAmount);
  const remaining=Number(current.rest_de_plata??current.total??0);
  if(!collectionDate){setError("Alege data încasării.");return}
  if(!Number.isFinite(amount)||amount<=0){setError("Introdu o sumă validă, mai mare decât zero.");return}
  if(amount>remaining+0.001){setError("Suma depășește restul de plată de "+money(remaining)+".");return}
  setCollectionSaving(true);setError("");setNotice("");
  try{
   const {data,error}=await supabase.rpc("app_register_collection",{
    p_factura_id:current.id,p_data:collectionDate,p_suma:amount,p_metoda:collectionMethod,
    p_referinta:collectionReference||null,p_observatii:collectionNotes||null,p_idempotency_key:collectionKey||crypto.randomUUID()
   });
   if(error)throw error;
   const {data:updated,error:readError}=await supabase.rpc("app_get_invoice",{p_id:current.id});
   if(readError)throw readError;
   setCurrent(updated);await loadData();
   setCollectionKey(crypto.randomUUID());
   setCollectionAmount(String(Number(updated.rest_de_plata||0).toFixed(2)));
   setCollectionReference("");setCollectionNotes("");
   setNotice(data?.duplicate?"Această încasare fusese deja înregistrată; nu am adăugat-o din nou.":"Încasarea a fost salvată. Rest de plată: "+money(Number(updated.rest_de_plata||0))+".");
  }catch(e:any){setError(e.message||"Încasarea nu a putut fi salvată.");}
  finally{setCollectionSaving(false)}
 }


 async function issueInvoiceFiscalReceipt(){
  if(!current?.id||current.isDraftPreview){setFiscalMessage("Emite mai întâi factura; bonul se poate emite numai pentru o factură salvată.");return}
  const paidCents=Math.round(Number(current.total_incasat||0)*100);
  const restCents=Math.round(Number(current.rest_de_plata??current.total??0)*100);
  const totalCents=restCents;
  if(totalCents<=0){setFiscalMessage("Factura nu are un total valid.");return}
  const priorCollections=Array.isArray(current.incasari)?current.incasari:[];
  const priorCashWithoutFiscal=priorCollections.some((p:any)=>["numerar","card"].includes(String(p.metoda||"").toLowerCase())&&!String(p.referinta||"").startsWith("Bon fiscal DATECS nr."));
  if(priorCashWithoutFiscal){setFiscalMessage("Există o încasare numerar/card fără referință de bon fiscal DATECS. Verifică documentul și înregistrează referința bonului înainte de a continua.");return}
  if(!Array.isArray(current.items)||!current.items.length){setFiscalMessage("Factura nu conține poziții detaliate. Nu voi emite un bon cu date incomplete.");return}
  const receiptAttemptKey="service-electric-fiscal-invoice-"+current.id+"-"+paidCents+"-"+restCents+"-"+fiscalPaymentMethod;
  const savedReceipt=localStorage.getItem(receiptAttemptKey);
  if(savedReceipt){setFiscalMessage("Există deja o încercare de emitere pentru această factură ("+savedReceipt+"). Verifică bonurile în Fisco înainte de orice repetare.");return}
  setFiscalBusy(true);setFiscalMessage("Verific driverul Fisco și casa de marcat…");
  let jobId="",printedResult:any=null;
  try{
   const fiscalConfig=JSON.parse(localStorage.getItem("service-electric-rjip-fiscal-config-v1")||"{}");
   if(fiscalConfig.provider&&fiscalConfig.provider!=="fisco")throw new Error("În RJIP este selectat DUDE. Selectează Fisco pentru a folosi interfața verificată.");
   const base=String(fiscalConfig.base||"http://127.0.0.1:4040/api/v1").replace(/\/+$/,"");
   const api=async(path:string,options:RequestInit={})=>{
    const response=await fetch(base+path,{...options,headers:{"Content-Type":"application/json",...(options.headers||{})},cache:"no-store"});
    const body=await response.json().catch(()=>({}));
    if(!response.ok||body.ok===false)throw new Error(body.error?.message||body.message||"Fisco a răspuns HTTP "+response.status);
    return body;
   };
   const health=await api("/health");
   if(!health.printer?.ready)throw new Error("Fisco răspunde, dar casa nu este pregătită: "+(health.printer?.error||health.printer?.status||"verifică hârtia, conexiunea și raportul Z")+".");
   const vatResponse=await api("/vat-rates");
   const vatRates=vatResponse.vat||{};
   const commands:string[]=[];
   const cuiValue=String(current.client_cui||"").trim();
   if(cuiValue)commands.push("CF^"+cuiValue.replace(/\^/g,"").slice(0,20));
   let calculatedCents=0;
   if((Array.isArray(current.regularizari_avans)&&current.regularizari_avans.length)||paidCents>0){
    const name=("Diferenta de plata factura "+current.serie+" "+current.numar+" dupa regularizare avans").replace(/\^/g," ").slice(0,72);
    commands.push("S^"+name+"^"+totalCents+"^1000^serv^5^1");
    calculatedCents=totalCents;
   }else{
    for(let index=0;index<current.items.length;index++){
     const line=current.items[index];
     const name=String([line.denumire,line.descriere].filter(Boolean).join(" – ")||"").replace(/[\r\n]+/g," ").replace(/\^/g," ").trim().slice(0,72);
     const qtyMilli=Math.round(Number(line.cantitate||0)*1000);
     const priceCents=Math.round(Number(line.pret_unitar||0)*100);
     const unit=String(line.unitate||"buc").replace(/\^/g,"").trim().slice(0,6)||"buc";
     if(!name||qtyMilli<=0||priceCents<0)throw new Error("Poziția "+(index+1)+" are denumire, cantitate sau preț invalid.");
     const rate=Number(line.cota_tva||0);
     let vatIndex=5;
     if(rate>0){
      const key=Object.keys(vatRates).find(k=>Math.abs(Number(vatRates[k])-rate)<0.001);
      if(!key||!["A","B","C","D"].includes(key))throw new Error("Cota TVA "+rate+"% de pe poziția "+(index+1)+" nu corespunde unei grupe A–D configurate în casă. Nu emit bonul.");
      vatIndex=["A","B","C","D"].indexOf(key)+1;
     }
     calculatedCents+=Math.round(qtyMilli*priceCents/1000);
     commands.push("S^"+name+"^"+priceCents+"^"+qtyMilli+"^"+unit+"^"+vatIndex+"^1");
    }
   }
   if(calculatedCents!==totalCents)throw new Error("Totalul pozițiilor ("+(calculatedCents/100).toFixed(2)+" lei) nu coincide cu totalul facturii ("+(totalCents/100).toFixed(2)+" lei). Corectează factura înainte de emitere.");
   const method=fiscalPaymentMethod==="card"?"2":"1";
   commands.push("P^"+method+"^"+totalCents);
   const idempotencyKey="invoice-"+String(current.id).replace(/[^a-zA-Z0-9-]/g,"").slice(0,60)+"-"+paidCents+"-"+restCents+"-"+method;
   const pendingFiscalReceipt="în curs · "+new Date().toLocaleString("ro-RO");
   localStorage.setItem(receiptAttemptKey,pendingFiscalReceipt);setFiscalReceipt(pendingFiscalReceipt);
   const result=await api("/print?wait=30",{method:"POST",body:JSON.stringify({syntax:"simplu",idempotency_key:idempotencyKey,commands})});
   jobId=String(result.job_id||"");
   let status=result.status;
   if(status==="queued"||status==="processing"){
    if(!jobId)throw new Error("Fisco a pus bonul în coadă fără să returneze job_id. Nu retrimite comanda.");
    const started=Date.now();
    while(Date.now()-started<60000){
     await new Promise(resolve=>setTimeout(resolve,1000));
     const state=await api("/status?job_id="+encodeURIComponent(jobId));
     status=state.status;
     if(status==="printed"){printedResult=state.result||{};break}
     if(status==="failed")throw new Error(state.error?.message||"Casa a refuzat tipărirea bonului.");
    }
    if(status!=="printed")throw new Error("Bonul nu are încă rezultat final. Job "+jobId+". Verifică starea în Fisco; nu retrimite.");
   }else if(status==="printed"){printedResult=result.result||{}}
   else if(status==="failed"){throw new Error(result.error?.message||"Casa a refuzat tipărirea bonului.")}
   else{throw new Error("Fisco a răspuns cu starea "+(status||"necunoscută")+". Verifică jobul "+jobId+" înainte de orice repetare.")}
   if(!printedResult?.SlipNumber)throw new Error("Fisco a confirmat procesarea, dar nu a returnat numărul bonului. Verifică jurnalul casei; nu retrimite.");
   const confirmedFiscalReceipt="bon "+printedResult.SlipNumber+" · Z "+(printedResult.nZrep||"—");
   localStorage.setItem(receiptAttemptKey,confirmedFiscalReceipt);setFiscalReceipt(confirmedFiscalReceipt);
   setFiscalMessage("Bon tipărit nr. "+printedResult.SlipNumber+" · Z "+(printedResult.nZrep||"—")+". Se înregistrează încasarea facturii…");
   const {data:collection,error:collectionError}=await supabase.rpc("app_register_collection",{
    p_factura_id:current.id,p_data:today(),p_suma:totalCents/100,p_metoda:fiscalPaymentMethod,
    p_referinta:"Bon fiscal DATECS nr. "+printedResult.SlipNumber,
    p_observatii:"Bon emis din factura "+current.serie+" "+current.numar+" · aparat "+(printedResult.DeviceSerial||"—")+" · Z "+(printedResult.nZrep||"—"),
    p_idempotency_key:crypto.randomUUID()
   });
   if(collectionError)throw new Error("Bonul fiscal nr. "+printedResult.SlipNumber+" ESTE TIPĂRIT, dar înregistrarea încasării în factură a eșuat: "+collectionError.message+". Nu emite din nou bonul; înregistrează manual încasarea.");
   const {data:updated,error:readError}=await supabase.rpc("app_get_invoice",{p_id:current.id});
   if(readError)throw new Error("Bonul fiscal nr. "+printedResult.SlipNumber+" a fost tipărit și încasarea salvată, dar reîncărcarea facturii a eșuat. Redeschide factura; nu emite din nou bonul.");
   setCurrent(updated);await loadData();
   setFiscalMessage("Succes: bon fiscal nr. "+printedResult.SlipNumber+" · Z "+(printedResult.nZrep||"—")+" · "+money(totalCents/100)+". Încasarea a fost asociată facturii.");
   setNotice("Bonul fiscal nr. "+printedResult.SlipNumber+" a fost emis pentru factura "+current.serie+" "+current.numar+" și înregistrat ca încasare "+(fiscalPaymentMethod==="card"?"card":"numerar")+".");
  }catch(e:any){
   const msg=e?.message||"Nu am putut emite bonul.";
   if(localStorage.getItem("service-electric-fiscal-invoice-"+current.id))setFiscalMessage(msg+" Există o încercare inițiată. Verifică Fisco înainte de orice repetare; nu emite din nou automat.");
   else setFiscalMessage(msg);
  }finally{setFiscalBusy(false)}
 }

 if(loading)return <main className="shell">Se încarcă…</main>;
 if(!session)return <main className="shell" style={{maxWidth:460,paddingTop:80}}><div className="panel"><img src="/service-electric-logo.svg" alt="SERVICE ELECTRIC by Cezar Gălățanu" style={{width:"100%",maxWidth:340,height:"auto",display:"block",margin:"0 auto 18px"}}/><h1>Facturare</h1><p className="muted">Autentifică-te pentru a emite facturi. Accesul este restricționat la contul autorizat.</p>{error&&<div className="error">{error}</div>}<form onSubmit={signIn}><div className="field"><label>E-mail</label><input type="email" value={loginEmail} onChange={e=>setLoginEmail(e.target.value)} required/></div><div className="field"><label>Parolă</label><input type="password" value={loginPass} onChange={e=>setLoginPass(e.target.value)} required/></div><button className="btn" style={{width:"100%"}}>Intră în aplicație</button></form></div></main>;
 if(mfaState!=="ready")return <main className="shell" style={{maxWidth:520,paddingTop:60}}><div className="panel"><img src="/service-electric-logo.svg" alt="SERVICE ELECTRIC by Cezar Gălățanu" style={{width:"100%",maxWidth:320,height:"auto",display:"block",margin:"0 auto 18px"}}/><h1>Securizează accesul</h1><p className="muted">Pentru a folosi facturarea, confirmă autentificarea cu doi factori. Folosește o aplicație TOTP precum Google Authenticator, Microsoft Authenticator, Authy sau 1Password.</p>{mfaState==="checking"&&<p>Se verifică nivelul de autentificare…</p>}{mfaState==="error"&&<><div className="error">{mfaError}</div><button className="btn" type="button" onClick={()=>setMfaRetry(v=>v+1)}>Reîncearcă</button></>}{mfaState==="setup"&&<><p>Configurează aplicația de autentificare și scanează codul QR. Recomand să adaugi contul și pe un al doilea dispozitiv de rezervă înainte să continui.</p>{!mfaQr&&<button className="btn" type="button" disabled={mfaBusy} onClick={beginMfaEnrollment}>{mfaBusy?"Se pregătește…":"Configurează autentificarea în doi pași"}</button>}</>}{mfaQr&&<div style={{textAlign:"center",margin:"16px 0"}}><img src={mfaQr.startsWith("data:")?mfaQr:"data:image/svg+xml;utf-8,"+encodeURIComponent(mfaQr)} alt="Cod QR pentru configurarea autentificării" style={{width:220,height:220,background:"#fff",padding:10,border:"1px solid #d0d5dd",borderRadius:8}}/><p className="muted">Dacă nu poți scana codul QR, introdu manual această cheie în aplicația de autentificare:</p><code style={{display:"block",overflowWrap:"anywhere",padding:10,background:"#f2f4f7",borderRadius:8}}>{mfaSecret}</code></div>}{mfaState==="challenge"&&<p>Introdu codul curent de 6 cifre din aplicația de autentificare.</p>}{(mfaState==="challenge"||Boolean(mfaQr))&&<form onSubmit={verifyMfaCode}><div className="field"><label htmlFor="mfaCode">Cod de autentificare</label><input id="mfaCode" inputMode="numeric" autoComplete="one-time-code" pattern="[0-9]{6}" maxLength={6} value={mfaCode} onChange={e=>setMfaCode(e.target.value.replace(/\D/g,"").slice(0,6))} required/></div>{mfaError&&<div className="error">{mfaError}</div>}<button className="btn" disabled={mfaBusy} style={{width:"100%",marginTop:12}}>{mfaBusy?"Se verifică…":mfaQr?"Activează și continuă":"Verifică și continuă"}</button></form>}{mfaState==="setup"&&!mfaQr&&mfaError&&<div className="error">{mfaError}</div>}<button className="btn secondary" type="button" onClick={signOut} style={{width:"100%",marginTop:12}}>Ieșire din cont</button></div></main>;
 return <main className="shell"><header className="top"><div className="app-top-brand"><span className="app-top-kicker">SERVICE ELECTRIC</span><strong>Facturare și contabilitate</strong><small>Administrare documente · SPV · RJIP</small></div><div className="no-print"><button className="btn secondary" onClick={signOut} aria-label="Ieșire din cont">Ieșire din cont</button></div></header>
 {error&&<div className="error no-print">{error}</div>}{notice&&<div className="success no-print">{notice}</div>}
 <nav className="tabs no-print" aria-label="Meniul principal">
  <div className="nav-group"><div className="nav-group-title">PREZENTARE</div><button className={"tab "+(tab==="dashboard"?"active":"")} onClick={()=>{setTab("dashboard");setError("");setNotice("");}}>Panou principal</button></div>
  <div className="nav-group"><div className="nav-group-title">ACTIVITATE</div><button className={"tab "+(tab==="new"?"active":"")} onClick={()=>{setTab("new");setError("");setNotice("");}}>Emitere factură</button><button className={"tab "+(tab==="invoices"?"active":"")} onClick={()=>{setTab("invoices");setError("");setNotice("");}}>Facturi emise</button><button className={"tab "+(tab==="fiscal"?"active":"")} onClick={()=>{setTab("fiscal");setError("");setNotice("");}}>Emitere bon fiscal</button><button className={"tab "+(tab==="clients"?"active":"")} onClick={()=>{setTab("clients");setError("");setNotice("");}}>Clienți</button></div>
  <div className="nav-group"><div className="nav-group-title">CATALOG</div><button className={"tab "+(tab==="catalog"?"active":"")} onClick={()=>{setTab("catalog");setError("");setNotice("");setFiscalDirectMessage("");}}>Produse și servicii</button></div>
  <div className="nav-group"><div className="nav-group-title">DOCUMENTE ȘI SPV</div><button className={"tab "+(tab==="spvStatus"?"active":"")} onClick={()=>{setTab("spvStatus");setError("");setNotice("");}}>Status SPV</button><button className={"tab "+(tab==="spv"?"active":"")} onClick={()=>{setTab("spv");setError("");setNotice("");}}>Preluare SPV</button><button className={"tab "+(tab==="archive"?"active":"")} onClick={()=>{setTab("archive");setError("");setNotice("");}}>Arhivă SPV</button><button className={"tab "+(tab==="deletedInvoices"?"active":"")} onClick={()=>{setTab("deletedInvoices");setError("");setNotice("");loadDeletedInvoices()}}>Facturi șterse</button></div>
  <div className="nav-group"><div className="nav-group-title">GESTIUNE STOCURI</div><button className={"tab "+(tab==="inventory"?"active":"")} onClick={()=>{setTab("inventory");setError("");setNotice("");}}>Stocuri și inventar</button><button className={"tab "+(tab==="consumption"?"active":"")} onClick={()=>{setTab("consumption");setError("");setNotice("");}}>Bon de consum</button><button className={"tab "+(tab==="inventoryBook"?"active":"")} onClick={()=>{setTab("inventoryBook");setError("");setNotice("");}}>Registru-inventar</button></div>
  <div className="nav-group"><div className="nav-group-title">RAPOARTE ȘI CONTABILITATE</div><button className={"tab "+(tab==="rjip"?"active":"")} onClick={()=>{setTab("rjip");setError("");setNotice("");}}>Registru-jurnal</button></div>
  <div className="nav-group"><div className="nav-group-title">SETĂRI</div><button className={"tab "+(tab==="settings"?"active":"")} onClick={()=>{setTab("settings");setError("");setNotice("");}}>Firmă și facturare</button><button className={"tab "+(tab==="cashRegister"?"active":"")} onClick={()=>{setTab("cashRegister");setError("");setNotice("");}}>Casa de marcat</button></div>
 </nav>
 {tab==="dashboard"&&<section className="dashboard no-print">
  <div className="dashboard-heading"><div><div className="dashboard-eyebrow">SERVICE ELECTRIC · PANOU DE CONTROL</div><h1>Bun venit!</h1><p className="muted">Situația documentelor și activitatea firmei, centralizate într-un singur loc.</p></div><button className="btn secondary" onClick={loadData}>↻ Actualizează datele</button></div>
  <div className="dashboard-stats">
   <article className="dashboard-stat"><span className="dashboard-stat-label">Facturi în listă</span><strong>{invoices.length}</strong><small>Documente emise și încărcate</small></article>
   <article className="dashboard-stat"><span className="dashboard-stat-label">Valoare facturi</span><strong>{money(invoices.reduce((sum,f)=>sum+Number(f.total||0),0))}</strong><small>Totalul documentelor din listă</small></article>
   <article className="dashboard-stat"><span className="dashboard-stat-label">De încasat</span><strong>{money(invoices.reduce((sum,f)=>sum+Math.max(0,Number(f.rest_de_plata??f.total??0)),0))}</strong><small>Sold rămas pe facturile listate</small></article>
   <article className="dashboard-stat"><span className="dashboard-stat-label">Confirmate ANAF</span><strong>{invoices.filter(f=>String(f.status_anaf||"").toLowerCase()==="ok"||Boolean(f.id_descarcare_anaf)).length}</strong><small>Facturi cu confirmare / index ANAF</small></article>
  </div>
  <div className="dashboard-columns">
   <section className="dashboard-card"><div className="dashboard-card-heading"><div><h2>Acces rapid</h2><p className="muted">Cele mai folosite operațiuni</p></div></div><div className="dashboard-actions">
    <button onClick={()=>setTab("new")}><span className="dashboard-action-icon">＋</span><span><b>Emitere factură</b><small>Înregistrează o factură nouă</small></span><span className="dashboard-arrow">→</span></button>
    <button onClick={()=>setTab("fiscal")}><span className="dashboard-action-icon">▣</span><span><b>Emite bon fiscal</b><small>Deschide direct casa de marcat</small></span><span className="dashboard-arrow">→</span></button>
    <button onClick={()=>{setCatalogDraft({categorie:"Servicii",tip:"serviciu",denumire:"",unitate:"serviciu",pret_unitar:"",cota_tva:0,activ:true});setCatalogEditingId("");setFiscalDirectMessage("");setTab("catalog");}}><span className="dashboard-action-icon">＋</span><span><b>Adaugă produs / serviciu</b><small>Deschide direct formularul din catalog</small></span><span className="dashboard-arrow">→</span></button>
    <button onClick={()=>setTab("invoices")}><span className="dashboard-action-icon">▤</span><span><b>Facturi emise</b><small>Consultă și gestionează documentele</small></span><span className="dashboard-arrow">→</span></button>
    <button onClick={()=>setTab("spvStatus")}><span className="dashboard-action-icon">✓</span><span><b>Status SPV</b><small>Verifică răspunsurile ANAF</small></span><span className="dashboard-arrow">→</span></button>
    <button onClick={()=>setTab("rjip")}><span className="dashboard-action-icon">▦</span><span><b>Registru-jurnal</b><small>Încasări și plăți</small></span><span className="dashboard-arrow">→</span></button>
   </div></section>
   <section className="dashboard-card"><div className="dashboard-card-heading"><div><h2>Activitate recentă</h2><p className="muted">Ultimele facturi din listă</p></div><button className="dashboard-link" onClick={()=>setTab("invoices")}>Vezi toate →</button></div>
    <div className="dashboard-recent">{invoices.slice().sort((a,b)=>String(b.data_document||"").localeCompare(String(a.data_document||""))||Number(b.numar)-Number(a.numar)).slice(0,6).map(f=><div className="dashboard-recent-row" key={f.id}><div><b>{f.serie} {f.numar}</b><small>{f.client_denumire}</small></div><div className="dashboard-recent-meta"><b>{money(Number(f.total||0))}</b><span className={"dashboard-status "+(f.status_anaf==="ok"||f.id_descarcare_anaf?"is-good":f.trimisa_anaf_la?"is-pending":"")}>{f.status_anaf==="ok"||f.id_descarcare_anaf?"Confirmată ANAF":f.trimisa_anaf_la?"În procesare SPV":"Netrimisă"}</span></div></div>)}{!invoices.length&&<p className="muted">Nu există încă facturi în listă.</p>}</div>
   </section>
  </div>
  <div className="dashboard-footer"><span className="dashboard-footer-mark">⚡</span><span><b>SERVICE ELECTRIC</b><small>Administrare facturare și contabilitate · by Cezar Gălățanu</small></span></div>
 </section>}
 {tab==="archive"&&<section className="panel no-print">
  <div style={{display:"flex",justifyContent:"space-between",gap:12,alignItems:"center",flexWrap:"wrap"}}>
   <div><h1>Arhivă e-Factura</h1><p className="muted">Documentele primite din SPV și facturile emise sunt organizate după an, lună și partener. XML-ul original primit din ANAF rămâne nemodificat.</p></div>
   {archiveDirection==="received"&&<button className="btn" onClick={loadAnafArchive} disabled={archiveLoading}>{archiveLoading?"Se actualizează…":"↻ Reîncarcă arhiva SPV"}</button>}<button className="btn secondary" disabled={cloudArchiveBusy||archiveLoading} onClick={()=>archiveFilteredToCloud(archiveDirection==="received"?anafArchive.filter((d:any)=>{const date=String(d.invoice_date||d.created_at_anaf||"");const hay=(String(d.supplier_name||"")+" "+String(d.sender_cif||"")+" "+String(d.invoice_number||"")+" "+String(d.anaf_message_id||"")).toLowerCase();return(archiveYear==="all"||date.slice(0,4)===archiveYear)&&(archiveMonth==="all"||date.slice(5,7)===archiveMonth)&&hay.includes(archiveSearch.toLowerCase())}):invoices.filter((d:any)=>{const date=String(d.data_document||"");const hay=(String(d.client_denumire||"")+" "+String(d.client_cui||"")+" "+String(d.serie||"")+" "+String(d.numar||"")).toLowerCase();return(archiveYear==="all"||date.slice(0,4)===archiveYear)&&(archiveMonth==="all"||date.slice(5,7)===archiveMonth)&&hay.includes(archiveSearch.toLowerCase())}),archiveDirection)}>{cloudArchiveBusy?"Se arhivează…":"Salvează selecția în cloud"}</button>
  </div>
  <div style={{display:"flex",gap:8,flexWrap:"wrap",margin:"16px 0"}}>
   <button className={"btn "+(archiveDirection==="received"?"":"secondary")} onClick={()=>{setArchiveDirection("received");setArchiveSearch("");}}>Facturi primite</button>
   <button className={"btn "+(archiveDirection==="issued"?"":"secondary")} onClick={()=>{setArchiveDirection("issued");setArchiveSearch("");}}>Facturi emise</button>
  </div>
  <div style={{display:"grid",gridTemplateColumns:"repeat(auto-fit,minmax(150px,1fr))",gap:10,marginBottom:14}}>
   <div className="field"><label>An</label><select value={archiveYear} onChange={e=>setArchiveYear(e.target.value)}><option value="all">Toți anii</option>{Array.from(new Set((archiveDirection==="received"?anafArchive.map((d:any)=>String(d.invoice_date||d.created_at_anaf||"").slice(0,4)):invoices.map((d:any)=>String(d.data_document||"").slice(0,4))).filter((y:string)=>/^\d{4}$/.test(y)))).sort().reverse().map((y:string)=><option key={y} value={y}>{y}</option>)}</select></div>
   <div className="field"><label>Lună</label><select value={archiveMonth} onChange={e=>setArchiveMonth(e.target.value)}><option value="all">Toate lunile</option>{["01","02","03","04","05","06","07","08","09","10","11","12"].map((m,i)=><option key={m} value={m}>{["Ianuarie","Februarie","Martie","Aprilie","Mai","Iunie","Iulie","August","Septembrie","Octombrie","Noiembrie","Decembrie"][i]}</option>)}</select></div>
   <div className="field" style={{gridColumn:"span 2"}}><label>{archiveDirection==="received"?"Caută furnizor, CUI, număr sau ID SPV":"Caută client, CUI, serie sau număr factură"}</label><input value={archiveSearch} onChange={e=>setArchiveSearch(e.target.value)} placeholder={archiveDirection==="received"?"Ex.: Electra, 13838336, 123":"Ex.: client, 43594993, SE 123"}/></div>
  </div>
  {archiveDirection==="received"?(()=>{
   const filtered=anafArchive.filter((d:any)=>{const date=String(d.invoice_date||d.created_at_anaf||"");const hay=(String(d.supplier_name||"")+" "+String(d.sender_cif||"")+" "+String(d.invoice_number||"")+" "+String(d.anaf_message_id||"")+" "+String(d.details||"")).toLowerCase();return(archiveYear==="all"||date.slice(0,4)===archiveYear)&&(archiveMonth==="all"||date.slice(5,7)===archiveMonth)&&hay.includes(archiveSearch.toLowerCase())}).sort((a:any,b:any)=>String(a.supplier_name||"").localeCompare(String(b.supplier_name||""),"ro")||String(b.invoice_date||"").localeCompare(String(a.invoice_date||"")));
   return <><p className="muted">Facturi primite: {filtered.length} · XML-uri arhivate: {filtered.filter((x:any)=>x.has_xml).length} · XML-uri de preluat: {filtered.filter((x:any)=>!x.has_xml).length}</p>{archiveProgress&&<p className="muted" role="status">{archiveProgress}</p>}{cloudArchiveProgress&&<p className="muted" role="status">{cloudArchiveProgress}</p>}
    <div className="scroll"><table className="table"><thead><tr><th>Furnizor</th><th>Document</th><th>Primit în SPV</th><th>Valoare</th><th>Stare plată</th><th>Stare arhivă</th><th>Acțiuni</th></tr></thead><tbody>{filtered.map((d:any,i:number)=><Fragment key={d.id}>{(i===0||String(filtered[i-1]?.supplier_name||"")!==String(d.supplier_name||""))&&<tr><td colSpan={7} style={{background:"var(--surface-2,#f3f6fa)",fontWeight:800}}>{d.supplier_name||"Furnizor neidentificat"} <span className="muted" style={{fontWeight:400}}>· CUI {d.sender_cif||d.cif||"—"}</span></td></tr>}<tr>
     <td><strong>{d.supplier_name||"Furnizor neidentificat"}</strong><div className="muted">CUI {d.sender_cif||"—"}</div></td>
     <td><strong>{d.invoice_number||"Factură primită"}</strong><div className="muted">{d.invoice_date?new Date(d.invoice_date+"T00:00:00").toLocaleDateString("ro-RO"):"Data documentului indisponibilă"}</div></td>
     <td>{d.created_at_anaf?new Date(d.created_at_anaf).toLocaleString("ro-RO"):"—"}</td>
     <td>{d.invoice_total!=null?new Intl.NumberFormat("ro-RO",{style:"currency",currency:d.currency||"RON"}).format(Number(d.invoice_total)):"—"}</td>
     <td>{d.payment_status==="paid"?<span style={{color:"#16804a",fontWeight:800}}>ACHITATĂ</span>:d.payment_status==="partial"?<span style={{color:"#b7791f",fontWeight:800}}>PARȚIALĂ</span>:d.payment_status==="unpaid"?<span style={{color:"#c0392b",fontWeight:800}}>NEACHITATĂ</span>:<span className="muted">Nedeterminată</span>}{d.payment_status!=="unknown"&&<div className="muted" style={{fontSize:12}}>Achitat: {money(Number(d.paid_total||0))} · Rest: {money(Number(d.remaining_total||0))}</div>}</td>
     <td>{d.has_xml?<span style={{color:"#16804a",fontWeight:700}}>XML original arhivat</span>:<span className="muted">XML încă nedescărcat</span>}</td>
     <td><div style={{display:"flex",gap:6,flexWrap:"wrap"}}>{d.has_xml&&<button className="btn" disabled={archiveInvoiceLoading} onClick={()=>openArchiveInvoice(d)}>Vezi factura</button>}<button className="btn secondary" disabled={cloudArchiveBusy||!d.has_xml} onClick={()=>saveOneArchiveToCloud(d,"received")}>Salvează în cloud</button><button className="btn secondary" disabled={archiveBusyId===d.anaf_message_id} onClick={()=>downloadArchivedXml(d)}>{archiveBusyId===d.anaf_message_id?"Se preia…":d.has_xml?"Descarcă XML original":"Preia XML"}</button></div><div className="muted" style={{marginTop:5}}>ID {d.anaf_message_id}</div></td>
    </tr></Fragment>)}</tbody></table>{!filtered.length&&<p className="muted">Nu există facturi primite pentru filtrele selectate.</p>}</div>
   </>;
  })():(()=>{
   const filtered=invoices.filter((d:any)=>{const date=String(d.data_document||"");const hay=(String(d.client_denumire||"")+" "+String(d.client_cui||"")+" "+String(d.serie||"")+" "+String(d.numar||"")+" "+String(d.tip_document||"")).toLowerCase();return(archiveYear==="all"||date.slice(0,4)===archiveYear)&&(archiveMonth==="all"||date.slice(5,7)===archiveMonth)&&hay.includes(archiveSearch.toLowerCase())}).sort((a:any,b:any)=>String(a.client_denumire||"").localeCompare(String(b.client_denumire||""),"ro")||String(b.data_document||"").localeCompare(String(a.data_document||"")));
   return <><p className="muted">Facturi emise înregistrate: {filtered.length} · Cu XML e-Factura: {filtered.filter((x:any)=>Boolean(x.xml_e_factura)).length}</p><div className="scroll"><table className="table"><thead><tr><th>Client</th><th>Factură</th><th>Data</th><th>Total</th><th>Transmitere SPV</th><th>Acțiuni</th></tr></thead><tbody>{filtered.map((d:any,i:number)=><Fragment key={d.id}>{(i===0||String(filtered[i-1]?.client_denumire||"")!==String(d.client_denumire||""))&&<tr><td colSpan={6} style={{background:"var(--surface-2,#f3f6fa)",fontWeight:800}}>{d.client_denumire||"Client neidentificat"} <span className="muted" style={{fontWeight:400}}>· CUI {d.client_cui||"—"}</span></td></tr>}<tr><td>{d.client_denumire||"—"}<div className="muted">CUI {d.client_cui||"—"}</div></td><td><strong>{d.serie||""} {d.numar||""}</strong><div className="muted">{d.tip_document||"factură"}</div></td><td>{formatDate(d.data_document||"")}</td><td>{money(Number(d.total||0))}</td><td>{d.status_anaf||"—"}{d.trimisa_anaf_la&&<div className="muted">{new Date(d.trimisa_anaf_la).toLocaleString("ro-RO")}</div>}</td><td><div style={{display:"flex",gap:6,flexWrap:"wrap"}}><button className="btn" onClick={()=>openInvoice(d.id)}>Deschide factura</button><button className="btn secondary" disabled={cloudArchiveBusy||!d.xml_e_factura} onClick={()=>saveOneArchiveToCloud(d,"issued")}>Salvează XML în cloud</button></div></td></tr></Fragment>)}</tbody></table>{!filtered.length&&<p className="muted">Nu există facturi emise pentru filtrele selectate.</p>}</div></>;
  })()}
 </section>}
 {archiveInvoice&&<div className="archive-invoice-overlay" role="presentation" onMouseDown={e=>{if(e.target===e.currentTarget)setArchiveInvoice(null)}} style={{position:"fixed",inset:0,zIndex:1000,background:"rgba(7,26,56,.48)",padding:16,display:"grid",placeItems:"center",overflowY:"auto"}}>
  <style>{`@media print{@page{size:A4 portrait;margin:7mm 10mm 10mm}body *{visibility:hidden!important}#anaf-archive-print,#anaf-archive-print *{visibility:visible!important}.no-print{display:none!important}#anaf-archive-print{position:absolute!important;left:10mm!important;top:0!important;width:190mm!important;max-width:190mm!important;margin:0!important;padding:0!important;box-shadow:none!important}}`}</style>
  <section role="dialog" aria-modal="true" aria-labelledby="archiveInvoiceTitle" className="panel archive-invoice-dialog" style={{width:"min(1100px,100%)",maxHeight:"calc(100vh - 32px)",overflowY:"auto",margin:0,border:"1px solid #b8cbe3"}}>
  <div className="no-print" style={{display:"flex",justifyContent:"space-between",alignItems:"center",gap:12,flexWrap:"wrap"}}><div><h2 id="archiveInvoiceTitle" style={{margin:0}}>Factura primită – {archiveInvoice.invoice?.invoice_number||"SPV"}</h2><p className="muted">Previzualizare din arhiva SPV · format A4 pentru tipărire.</p></div><div style={{display:"flex",gap:8,flexWrap:"wrap"}}><button className="btn" onClick={()=>{setInventorySource(archiveInvoice);setTab("inventory");setArchiveInvoice(null)}}>Recepționează în stoc / inventar</button><button className="btn secondary" onClick={()=>window.print()}>Tipărește A4 / Salvează PDF</button><button className="btn secondary" onClick={()=>setArchiveInvoice(null)}>Închide</button></div></div>
  <div id="anaf-archive-print" className="invoice-print print-target" style={{width:"100%",maxWidth:850,minHeight:900,margin:"18px auto",padding:"26px 30px 30px",color:"#111",background:"#fff",fontFamily:"Arial,Helvetica,sans-serif",fontSize:13}}>
   <div className="invoice-top" style={{display:"flex",justifyContent:"space-between",alignItems:"flex-start",gap:24,marginBottom:22}}>
    <div style={{flex:"0 1 48%",display:"flex",alignItems:"flex-start",minWidth:0}}><img src="/service-electric-logo.svg" alt="SERVICE ELECTRIC by Cezar Gălățanu" style={{width:290,maxWidth:"100%",maxHeight:94,height:"auto",objectFit:"contain",display:"block"}}/></div>
    <div style={{flex:"1 1 52%",minWidth:0,textAlign:"right"}}><div style={{fontSize:29,fontWeight:800,letterSpacing:.4,lineHeight:1.1}}>FACTURA</div><div style={{fontWeight:700,marginTop:8}}>{archiveInvoice.invoice?.invoice_number||"—"}</div><div style={{fontWeight:700,marginTop:5}}>Data emiterii: {archiveInvoice.invoice?.invoice_date||"—"}</div><div style={{marginTop:5}}>Data scadență: {archiveInvoice.invoice?.due_date||"—"}</div><div style={{marginTop:5}}>Monedă: {archiveInvoice.invoice?.currency||"RON"}</div><div style={{marginTop:5,fontSize:11,color:"#555"}}>Document preluat din RO e-Factura · ANAF</div></div>
   </div>
   <div style={{display:"grid",gridTemplateColumns:"1fr 1fr",gap:18,marginBottom:24}}>
    <div><div style={{fontWeight:800,borderBottom:"2px solid #36a6dc",paddingBottom:7,marginBottom:9,color:"#555"}}>FURNIZOR</div><div style={{fontWeight:700,fontSize:15}}>{archiveInvoice.invoice?.supplier_name||archiveInvoice.doc?.supplier_name||"Furnizor neidentificat"}</div><div>CUI: {archiveInvoice.invoice?.supplier_cif||archiveInvoice.doc?.sender_cif||"—"}</div>{archiveInvoice.invoice?.supplier_reg_com&&<div>Reg. com.: {archiveInvoice.invoice.supplier_reg_com}</div>}{archiveInvoice.invoice?.supplier_address&&<div>Adresa: {archiveInvoice.invoice.supplier_address}</div>}{archiveInvoice.invoice?.supplier_phone&&<div>Tel.: {archiveInvoice.invoice.supplier_phone}</div>}{archiveInvoice.invoice?.supplier_email&&<div>Email: {archiveInvoice.invoice.supplier_email}</div>}</div>
    <div><div style={{fontWeight:800,borderBottom:"2px solid #36a6dc",paddingBottom:7,marginBottom:9,color:"#555"}}>CLIENT</div><div style={{fontWeight:700,fontSize:15}}>{archiveInvoice.invoice?.customer_name||"GĂLĂȚANU CEZAR ÎNTREPRINDERE INDIVIDUALĂ"}</div><div>CUI: {archiveInvoice.invoice?.customer_cif||"43594993"}</div>{archiveInvoice.invoice?.customer_reg_com&&<div>Reg. com.: {archiveInvoice.invoice.customer_reg_com}</div>}{archiveInvoice.invoice?.customer_address&&<div>Adresa: {archiveInvoice.invoice.customer_address}</div>}{archiveInvoice.invoice?.customer_phone&&<div>Tel.: {archiveInvoice.invoice.customer_phone}</div>}{archiveInvoice.invoice?.customer_email&&<div>Email: {archiveInvoice.invoice.customer_email}</div>}</div>
   </div>
   <table className="invoice-items-table" style={{marginTop:8,border:"1px solid #222",tableLayout:"fixed",width:"100%",borderCollapse:"collapse"}}>
    <colgroup><col style={{width:"5%"}}/><col style={{width:"39%"}}/><col style={{width:"7%"}}/><col style={{width:"9%"}}/><col style={{width:"15%"}}/><col style={{width:"15%"}}/><col style={{width:"10%"}}/></colgroup>
    <thead><tr>{["Nr. crt.","Denumirea produselor sau a serviciilor","UM","Cantitate","Preț unitar","Valoare","TVA"].map((x,i)=><th key={x} style={{border:"1px solid #222",borderRight:i===6?"1px solid #222":undefined,color:"#111",padding:"7px 4px",textAlign:i===0?"center":i<2?"left":"right",fontSize:9,whiteSpace:"nowrap"}}>{x}</th>)}</tr></thead>
    <tbody>{(archiveInvoice.invoice?.lines||[]).map((line:any,i:number)=><tr key={i}><td style={{border:"1px solid #ccc",padding:"7px 3px",textAlign:"left"}}>{i+1}</td><td style={{border:"1px solid #ccc",padding:"7px"}}>{line.description||"—"}</td><td style={{border:"1px solid #ccc",padding:"7px"}}>{line.unit||"—"}</td><td style={{border:"1px solid #ccc",padding:"7px",textAlign:"right"}}>{line.quantity||"—"}</td><td style={{border:"1px solid #ccc",padding:"7px",textAlign:"right"}}>{line.unit_price?(line.unit_price+" "+(archiveInvoice.invoice?.currency||"RON")):"—"}</td><td style={{border:"1px solid #ccc",padding:"7px",textAlign:"right"}}>{line.line_total?(line.line_total+" "+(archiveInvoice.invoice?.currency||"RON")):"—"}</td><td style={{border:"1px solid #ccc",borderRight:"1px solid #222",padding:"7px",textAlign:"right"}}>{line.tax_amount?(line.tax_amount+" "+(archiveInvoice.invoice?.currency||"RON")):line.tax_percent?(line.tax_percent+"%"):"—"}</td></tr>)}</tbody>
   </table>
   {(!archiveInvoice.invoice?.lines||archiveInvoice.invoice.lines.length===0)&&<p style={{padding:12,border:"1px solid #ddd",color:"#555"}}>XML-ul nu conține poziții de factură care să poată fi afișate.</p>}
   <div style={{display:"flex",justifyContent:"flex-end",marginTop:18}}><div style={{width:310,maxWidth:"100%"}}>
    <div style={{display:"flex",justifyContent:"space-between",padding:"5px 0"}}><span>Subtotal</span><b>{moneyInCurrency(Number(archiveInvoice.invoice?.subtotal||0),archiveInvoice.invoice?.currency||"RON")}</b></div>
    <div style={{display:"flex",justifyContent:"space-between",padding:"5px 0"}}><span>TVA</span><b>{moneyInCurrency(Number(archiveInvoice.invoice?.tax_total||0),archiveInvoice.invoice?.currency||"RON")}</b></div>
    <div style={{display:"flex",justifyContent:"space-between",padding:"9px 0",borderTop:"1px solid #333",fontSize:18}}><b>TOTAL FACTURĂ</b><b>{moneyInCurrency(Number(archiveInvoice.invoice?.invoice_total||0),archiveInvoice.invoice?.currency||"RON")}</b></div>
    {Number(archiveInvoice.invoice?.prepaid_total||0)>0&&<div style={{display:"flex",justifyContent:"space-between",padding:"5px 0"}}><span>Achitat anterior</span><b>{moneyInCurrency(Number(archiveInvoice.invoice.prepaid_total),archiveInvoice.invoice?.currency||"RON")}</b></div>}
    <div style={{display:"flex",justifyContent:"space-between",padding:"5px 0"}}><span>Rest de plată</span><b>{moneyInCurrency(Number(archiveInvoice.invoice?.payable_amount||0),archiveInvoice.invoice?.currency||"RON")}</b></div>
   </div></div>
   <div style={{borderTop:"1px solid #bbb",marginTop:24,paddingTop:10,fontSize:11,color:"#555"}}><div>Document electronic RO e-Factura · Index / ID mesaj SPV: {archiveInvoice.id||archiveInvoice.doc?.anaf_message_id||"—"}</div><div>Data primirii în SPV: {archiveInvoice.doc?.created_at_anaf?new Date(archiveInvoice.doc.created_at_anaf).toLocaleString("ro-RO"):"—"}</div><div>XML-ul original este păstrat nemodificat în arhiva aplicației.</div></div>
  </div>
  <div className="no-print" style={{borderTop:"1px solid #dbe3ee",paddingTop:18,marginTop:14}}>
   <div style={{background:"#f4f8ff",border:"1px solid #cbdaf0",borderRadius:10,padding:14}}><b>Înregistrare în aplicație</b><p className="muted" style={{margin:"6px 0 0"}}>Alege „Recepționează în stoc / inventar” pentru pozițiile pe care vrei să le evidențiezi. Recepția se salvează direct aici, pe baza facturii SPV.</p></div>
  </div>
  <div className="no-print" style={{borderTop:"1px solid #dbe3ee",paddingTop:18,marginTop:18}}>
   <h3>Plăți înregistrate</h3>{String(archiveInvoice.invoice?.currency||"RON").toUpperCase()!=="RON"&&<p className="muted">Plățile pentru facturile în valută nu se pot înregistra acum în RJIP. Înregistrarea este limitată la RON pentru a evita conversia greșită.</p>}{(()=>{const total=Number(archiveInvoice.invoice?.invoice_total||0),paid=Number(archiveInvoice.invoice?.prepaid_total||0)+archivePayments.reduce((s,p)=>s+Number(p.amount||0),0),rest=Math.max(0,total-paid);return <><p><b>Total:</b> {moneyInCurrency(total,archiveInvoice.invoice?.currency||"RON")} · <b>Achitat:</b> {moneyInCurrency(paid,archiveInvoice.invoice?.currency||"RON")} · <b>Rest:</b> {moneyInCurrency(rest,archiveInvoice.invoice?.currency||"RON")} · <b>{rest<=0?"ACHITATĂ":paid>0?"PLATĂ PARȚIALĂ":"NEACHITATĂ"}</b></p>{rest>0&&<div className="grid">
    <div className="field"><label>Data plății</label><input type="date" value={archivePayDate} onChange={e=>setArchivePayDate(e.target.value)}/></div><div className="field"><label>Sumă plătită ({archiveInvoice.invoice?.currency||"RON"})</label><input type="number" min="0.01" max={rest} step="0.01" value={archivePayAmount} onChange={e=>setArchivePayAmount(e.target.value)} placeholder={rest.toFixed(2)} disabled={String(archiveInvoice.invoice?.currency||"RON").toUpperCase()!=="RON"}/></div>
    <div className="field"><label>Modalitate</label><select value={archivePayMethod} onChange={e=>setArchivePayMethod(e.target.value)}><option value="numerar">Numerar</option><option value="card">Card / POS</option><option value="banca">OP / Transfer bancar</option></select></div><div className="field"><label>Referință / document</label><input value={archivePayReference} onChange={e=>setArchivePayReference(e.target.value)} placeholder="Număr OP, bon etc."/></div><div className="field"><label>Observații</label><input value={archivePayNotes} onChange={e=>setArchivePayNotes(e.target.value)}/></div>
   </div>}<button className="btn" disabled={archivePaySaving||rest<=0||String(archiveInvoice.invoice?.currency||"RON").toUpperCase()!=="RON"} onClick={saveArchivePayment}>{archivePaySaving?"Se salvează…":"Adaugă plata"}</button></>})()}
   {archivePayments.length>0&&<div className="scroll"><table className="table"><thead><tr><th>Data</th><th>Modalitate</th><th>Referință</th><th>Sumă</th></tr></thead><tbody>{archivePayments.map((p:any)=><tr key={p.id}><td>{p.payment_date}</td><td>{p.method==="numerar"?"Numerar":p.method==="card"?"Card / POS":"OP / Transfer bancar"}</td><td>{p.reference||"—"}</td><td>{moneyInCurrency(Number(p.amount),archiveInvoice.invoice?.currency||"RON")}</td></tr>)}</tbody></table></div>}
   <p className="muted">Plățile sunt evidențiate separat. Înregistrarea în Registrul-jurnal se face automat la data plății efective.</p>
  </div>
  </section>
 </div>}
 {tab==="spv"&&<section className="panel no-print">
  <h1>Facturi furnizori – ANAF SPV</h1>
  <p className="muted">Certificatul ANAF este conectat. Preia facturile primite în SPV și verifică documentele înainte de asocierea lor cu plățile din registrul-jurnal.</p>
  <div className="panel" style={{background:"#f7f9fc",border:"1px solid #e3e8ef",marginTop:18}}>
   <h2><span style={{color:"#15803d"}}>● Conectat la ANAF</span></h2>
   <div className="grid">
    <div className="field"><label>CUI întreprinderii</label><input value={supplierCif} onChange={e=>setSupplierCif(e.target.value)} placeholder="CUI fără RO"/></div>
    <div className="field"><label>Perioadă de căutare</label><select value={supplierDays} onChange={e=>setSupplierDays(e.target.value)}><option value="7">Ultimele 7 zile</option><option value="30">Ultimele 30 zile</option><option value="60">Ultimele 60 zile</option></select></div>
   </div>
   <button className="btn" disabled={supplierLoading} onClick={loadSupplierInvoices}>{supplierLoading?"Se caută în SPV…":"Preia facturile primite"}</button>
   {supplierStatus&&<p className="muted" style={{marginTop:12}}>{supplierStatus}</p>}
  </div>
  {supplierMessages.length>0&&<div style={{marginTop:20}}>
   <h2>Mesaje e-Factura primite</h2>
   <div className="scroll"><table className="table"><thead><tr><th>Data</th><th>Furnizor (CUI)</th><th>Tip</th><th>Detalii</th><th>ID ANAF</th><th>XML</th></tr></thead>
   <tbody>{supplierMessages.map((m,i)=><tr key={m.id||i}><td>{m.date?new Date(m.date).toLocaleString("ro-RO"):"—"}</td><td>{m.supplierCif||"—"}</td><td>{m.type||"—"}</td><td>{m.details||"—"}</td><td>{m.id||"—"}</td><td><button className="btn secondary" disabled={!m.id||supplierPreviewLoading} onClick={()=>previewSupplierInvoice(m)}>Vezi factura</button><button className="btn secondary" style={{marginTop:6}} disabled={!m.id} onClick={()=>downloadSupplierXml(m)}>XML</button></td></tr>)}</tbody></table></div>
  </div>}
  {supplierPreview&&<div role="presentation" onMouseDown={e=>{if(e.target===e.currentTarget)setSupplierPreview(null)}} style={{position:"fixed",inset:0,zIndex:1000,background:"rgba(7,26,56,.48)",padding:16,display:"grid",placeItems:"center",overflowY:"auto"}}>
  <style>{`@media print{@page{size:A4 portrait;margin:7mm 10mm 10mm}body *{visibility:hidden!important}#supplier-invoice-print,#supplier-invoice-print *{visibility:visible!important}.no-print{display:none!important}#supplier-invoice-print{position:absolute!important;left:10mm!important;top:0!important;width:190mm!important;max-width:190mm!important;margin:0!important;padding:0!important;box-shadow:none!important}}`}</style>
  <div role="dialog" aria-modal="true" aria-labelledby="supplierPreviewTitle" className="panel" style={{width:"min(1100px,100%)",maxHeight:"calc(100vh - 32px)",overflowY:"auto",margin:0,border:"1px solid #b8cbe3"}}>
   <div className="no-print" style={{display:"flex",justifyContent:"space-between",alignItems:"flex-start",gap:12,flexWrap:"wrap"}}><div><h2 id="supplierPreviewTitle">Factura furnizor – previzualizare</h2><p className="muted">Verifică datele și pozițiile înainte să o înregistrezi în RJIP.</p></div><div style={{display:"flex",gap:8,flexWrap:"wrap"}}><button className="btn" onClick={()=>{const inv=supplierPreview.invoice||{};setInventorySource({id:String(supplierPreview.id||supplierPreview.message?.id||""),doc:{cif:supplierCif,supplier_name:inv.supplierName||"",sender_cif:inv.supplierCif||""},invoice:{invoice_number:inv.invoiceNumber||"",invoice_series:"",invoice_date:inv.invoiceDate||null,supplier_name:inv.supplierName||"",supplier_cif:inv.supplierCif||"",invoice_total:inv.total||0,total:inv.total||0,subtotal:inv.subtotal||0,tax_total:inv.vatTotal||0,lines:(inv.lines||[]).map((line:any)=>({description:line.description||"Articol",product_code:line.itemCode||"",itemCode:line.itemCode||"",quantity:line.quantity||"",unit:line.unit||"",unit_price:line.unitPrice||"",line_total:line.lineTotal||"",tax_amount:line.taxAmount||"",tax_percent:line.taxPercent||""}))}});setSupplierPreview(null);setTab("inventory")}}>Recepționează produse în stoc / inventar</button><button className="btn secondary" onClick={()=>window.print()}>Tipărește / Salvează PDF</button><button className="btn secondary" onClick={()=>setSupplierPreview(null)}>Închide</button></div></div>
   <div id="supplier-invoice-print" className="invoice-print print-target" style={{width:"100%",maxWidth:850,minHeight:900,margin:"18px auto",padding:"26px 30px 30px",color:"#111",background:"#fff",fontFamily:"Arial,Helvetica,sans-serif",fontSize:13}}>
    <div className="invoice-top" style={{display:"flex",justifyContent:"space-between",alignItems:"flex-start",gap:24,marginBottom:22}}><div style={{flex:"0 1 48%",display:"flex",alignItems:"flex-start",minWidth:0}}><img src="/service-electric-logo.svg" alt="SERVICE ELECTRIC by Cezar Gălățanu" style={{width:290,maxWidth:"100%",maxHeight:94,height:"auto",objectFit:"contain",display:"block"}}/></div><div style={{flex:"1 1 52%",minWidth:0,textAlign:"right"}}><div style={{fontSize:29,fontWeight:800,letterSpacing:.4,lineHeight:1.1}}>FACTURĂ</div><div style={{fontWeight:700,marginTop:8}}>{supplierPreview.invoice.invoiceNumber||"—"}</div><div style={{fontWeight:700,marginTop:5}}>Data emiterii: {supplierPreview.invoice.invoiceDate||"—"}</div>{supplierPreview.invoice.dueDate&&<div style={{marginTop:5}}>Data scadență: {supplierPreview.invoice.dueDate}</div>}<div style={{marginTop:5}}>Monedă: {supplierPreview.invoice.currency||"RON"}</div><div style={{marginTop:5,fontSize:11,color:"#555"}}>Document preluat din RO e-Factura · ANAF</div></div></div>
    <div style={{display:"grid",gridTemplateColumns:"1fr 1fr",gap:18,marginBottom:24}}>
     <section><div style={{borderBottom:"2px solid #36a6dc",padding:"0 0 7px",fontWeight:800,marginBottom:9,color:"#555"}}>FURNIZOR</div><b>{supplierPreview.invoice.supplierName||supplierPreview.message?.supplierCif||"—"}</b><div>CUI: {supplierPreview.invoice.supplierCif||supplierPreview.message?.supplierCif||"—"}</div><div>Adresă: {supplierPreview.invoice.supplierAddress||"—"}</div></section>
     <section><div style={{borderBottom:"2px solid #36a6dc",padding:"0 0 7px",fontWeight:800,marginBottom:9,color:"#555"}}>CLIENT</div><b>{supplierPreview.invoice.customerName||"—"}</b><div>CUI: {supplierPreview.invoice.customerCif||"—"}</div><div>Adresă: {supplierPreview.invoice.customerAddress||"—"}</div></section>
    </div>
    <table className="invoice-items-table" style={{marginTop:8,border:"1px solid #222",borderRight:"1px solid #222",tableLayout:"fixed",width:"100%",borderCollapse:"collapse"}}>
     <colgroup><col style={{width:"5%"}}/><col style={{width:"34%"}}/><col style={{width:"9%"}}/><col style={{width:"8%"}}/><col style={{width:"13%"}}/><col style={{width:"12%"}}/><col style={{width:"9%"}}/><col style={{width:"10%"}}/></colgroup>
     <thead><tr>{["Nr. crt.","Denumirea produselor sau a serviciilor","Cod","Cantitate","UM","Preț unitar","Valoare","TVA"].map((x,i)=><th key={x} style={{border:"1px solid #222",color:"#111",padding:"7px 4px",textAlign:i<2?"left":"right",fontSize:9}}>{x}</th>)}</tr></thead>
     <tbody>{(supplierPreview.invoice.lines||[]).map((line:any,i:number)=><tr key={i}><td style={{border:"1px solid #ccc",padding:"7px 3px"}}>{i+1}</td><td style={{border:"1px solid #ccc",padding:7}}>{line.description||"—"}</td><td style={{border:"1px solid #ccc",padding:7}}>{line.itemCode||"—"}</td><td style={{border:"1px solid #ccc",padding:7,textAlign:"right"}}>{line.quantity||"—"}</td><td style={{border:"1px solid #ccc",padding:7}}>{line.unit||"—"}</td><td style={{border:"1px solid #ccc",padding:7,textAlign:"right"}}>{line.unitPrice?line.unitPrice+" "+(supplierPreview.invoice.currency||"RON"):"—"}</td><td style={{border:"1px solid #ccc",padding:7,textAlign:"right"}}>{line.lineTotal?line.lineTotal+" "+(supplierPreview.invoice.currency||"RON"):"—"}</td><td style={{border:"1px solid #ccc",padding:7,textAlign:"right"}}>{line.taxAmount?line.taxAmount+" "+(supplierPreview.invoice.currency||"RON"):line.taxPercent?line.taxPercent+"%":"—"}</td></tr>)}</tbody>
    </table>
    <div style={{display:"flex",justifyContent:"flex-end",marginTop:18}}><div style={{minWidth:270,lineHeight:1.8}}><div style={{display:"flex",justifyContent:"space-between",gap:20}}><span>Total valoare</span><b>{moneyInCurrency(Number(supplierPreview.invoice.subtotal||0),supplierPreview.invoice.currency||"RON")}</b></div><div style={{display:"flex",justifyContent:"space-between",gap:20}}><span>TVA</span><b>{moneyInCurrency(Number(supplierPreview.invoice.vatTotal||0),supplierPreview.invoice.currency||"RON")}</b></div><div style={{borderTop:"1px solid #222",marginTop:6,paddingTop:7,display:"flex",justifyContent:"space-between",gap:20,fontSize:17,fontWeight:800}}><span>TOTAL FACTURĂ</span><span>{moneyInCurrency(Number(supplierPreview.invoice.total||0),supplierPreview.invoice.currency||"RON")}</span></div></div></div>
   </div>
   <div className="no-print" style={{borderTop:"1px solid #dbe3ee",paddingTop:14,marginTop:14}}><h3>Detalii pentru RJIP</h3>
    <div className="grid">
     <div className="field"><label>Metoda de plată efectivă</label><select value={supplierPaymentMethod} onChange={e=>setSupplierPaymentMethod(e.target.value)} required><option value="">Alege metoda</option><option value="numerar">Numerar</option><option value="card">Card / POS</option><option value="banca">Transfer bancar</option><option value="ordin de plata">Ordin de plată</option><option value="alta">Altă metodă</option></select></div>
     <div className="field"><label>Data plății efective</label><input type="date" value={supplierPaymentDate} onChange={e=>setSupplierPaymentDate(e.target.value)} required/></div>
     <div className="field"><label>Referință curier / AWB (opțional)</label><input value={courierReceipt} onChange={e=>setCourierReceipt(e.target.value)} placeholder="Număr AWB / document curier"/></div>
     <div className="field"><label>Data bonului curier (opțional)</label><input type="date" value={courierReceiptDate} onChange={e=>setCourierReceiptDate(e.target.value)}/></div>
     <div className="field"><label>{supplierPaymentMethod==="numerar"?"Număr chitanță":supplierPaymentMethod==="banca"||supplierPaymentMethod==="ordin de plata"?"Număr ordin de plată (OP)":supplierPaymentMethod==="card"?"Număr bon POS":"Număr document de plată"}</label><input value={supplierPaymentDocumentNumber} onChange={e=>setSupplierPaymentDocumentNumber(e.target.value)} placeholder="Numărul documentului care justifică plata" required/></div>
    </div>
    <p className="muted">Alege metoda folosită efectiv și data plății. Factura intră în RJIP în așteptarea verificării; nu o importa înainte să fie achitată.</p>
    <button className="btn" disabled={supplierPreviewLoading||!supplierPreview.invoice.total||!supplierPaymentMethod||!supplierPaymentDate||!supplierPaymentDocumentNumber.trim()||String(supplierPreview.invoice.currency||"RON").toUpperCase()!=="RON"} onClick={importSupplierInvoice}>{supplierPreviewLoading?"Se procesează…":"Importă factura în RJIP"}</button>
   </div>
  </div></div>}
  <p className="muted" style={{marginTop:18,fontSize:13}}>Documentele preluate nu generează automat cheltuieli în registrul-jurnal. Înregistrarea se va face numai după verificarea documentului și a plății.</p>
 </section>}
 {tab==="documents"&&<section className="panel no-print" style={{padding:0,overflow:"hidden"}}><iframe title="Documente II" src="/documente-ii.html" style={{display:"block",width:"100%",height:"1450px",border:0,background:"#f3f6fa"}}/></section>}
 {tab==="settings"&&<section className="panel no-print">
  <div style={{display:"flex",justifyContent:"space-between",gap:16,alignItems:"center",flexWrap:"wrap"}}><div><h1>Setări firmă și facturare</h1><p className="muted">Datele care apar pe documentele emise și preferințele de facturare.</p></div><button className="btn" onClick={saveCompanySettings} disabled={settingsLoading||settingsSaving}>{settingsSaving?"Se salvează…":"Salvează setările"}</button></div>
  {settingsLoading?<p className="muted">Se încarcă setările…</p>:<>
   <h2 style={{marginTop:24}}>Profilul firmei</h2>
   <div className="grid">
    {([["titular","Titular"],["denumire","Denumire juridică"],["forma_juridica","Formă juridică"],["cui","CUI"],["nr_reg_com","Nr. Registrul Comerțului"],["sediu","Sediu"],["localitate","Localitate"],["judet","Județ"],["telefon","Telefon"],["email","E-mail"],["banca","Banca"],["iban","IBAN"]] as [string,string][]).map(([key,label])=><div className="field" key={key}><label>{label}</label><input value={companyProfile[key]||""} onChange={e=>setCompanyProfile((v:any)=>({...v,[key]:e.target.value}))}/></div>)}
   </div>
   <div style={{marginTop:28,padding:18,border:"1px solid #d6e2f0",borderRadius:12,background:"#f8fbff"}}><h2 style={{margin:"0 0 6px"}}>OneDrive Business – arhivă e-Factura</h2><p className="muted">Conectează contul Microsoft al firmei pentru a pregăti arhivarea documentelor în OneDrive. Conectarea folosește autentificarea Microsoft și nu modifică arhiva existentă din Supabase.</p><button className="btn" type="button" onClick={connectMicrosoftOneDrive} disabled={microsoftConnectBusy||mfaState!=="ready"}>{microsoftConnectBusy?"Se deschide Microsoft…":"Conectează OneDrive Business"}</button>{microsoftConnectError&&<p className="error" role="alert" style={{marginTop:10}}>{microsoftConnectError}</p>}<div style={{display:"flex",gap:10,flexWrap:"wrap",marginTop:12}}><button className="btn" type="button" onClick={testMicrosoftOneDrive} disabled={microsoftTestBusy||mfaState!=="ready"}>{microsoftTestBusy?"Se testează OneDrive…":"Testează OneDrive și arhivarea"}</button></div>{microsoftTestMessage&&<p className={microsoftTestMessage.includes("funcționează")?"success":"error"} role="status" style={{marginTop:10}}>{microsoftTestMessage}</p>}<p className="muted" style={{fontSize:12,marginTop:10}}>Testul creează/verifică folderele și încarcă un XML de probă; nu modifică arhiva existentă.</p></div>
  <h2 style={{marginTop:28}}>Setări factură</h2>
   <div className="grid">
    <div className="field"><label>Transmitere facturi în SPV</label><select value={invoicePrefs.transmitere_spv||"manual"} onChange={e=>setInvoicePrefs((v:any)=>({...v,transmitere_spv:e.target.value}))}><option value="manual">Manual – transmit eu din factură</option><option value="automat">Automat – imediat după emitere</option></select><p className="muted">În modul automat, factura se transmite după emitere. Dacă ANAF nu răspunde, factura rămâne emisă și verifici Status SPV înainte de orice retransmitere.</p></div>
    <div className="field"><label>Model implicit factură</label><select value={invoicePrefs.model_factura||"modern"} onChange={e=>setInvoicePrefs((v:any)=>({...v,model_factura:e.target.value}))}><option value="clasic">Clasic</option><option value="modern">Modern</option><option value="premium">Premium</option></select><p className="muted">Modelul ales se salvează ca preferință. Aplicarea machetelor la tipărire urmează în etapa următoare.</p></div>
    <div className="field"><label>Termen implicit de plată (zile)</label><input type="number" min="0" max="365" value={invoicePrefs.termen_plata_zile??0} onChange={e=>setInvoicePrefs((v:any)=>({...v,termen_plata_zile:Number(e.target.value)}))}/></div>
   </div>
   <div className="field" style={{marginTop:12}}><label>Text implicit în subsolul facturii</label><textarea rows={3} value={invoicePrefs.text_subsol||""} onChange={e=>setInvoicePrefs((v:any)=>({...v,text_subsol:e.target.value}))} placeholder="Text opțional afișat pe factură"/></div>
   <p className="muted">Seria de facturare rămâne SE. CUI-ul și datele fiscale nu sunt modificate automat de alegerea modelului.</p>
   <button className="btn" onClick={saveCompanySettings} disabled={settingsLoading||settingsSaving}>{settingsSaving?"Se salvează…":"Salvează setările"}</button>
  </>}
 </section>}
 {tab==="cashRegister"&&<section className="panel no-print" style={{padding:0,overflow:"hidden"}}><iframe title="Casa de marcat" src="/registru-jurnal.html#fiscal" onLoad={e=>{const frame=e.currentTarget;const doc=frame.contentDocument;if(!doc)return;doc.querySelector(".head")?.remove();doc.querySelector(".rjip-nav")?.remove();(doc.querySelector(".wrap") as HTMLElement | null)?.style.setProperty("padding","0");const resize=()=>{frame.style.height=Math.max(doc.documentElement.scrollHeight,doc.body.scrollHeight)+"px"};resize();new ResizeObserver(resize).observe(doc.body);}} style={{display:"block",width:"100%",height:"700px",border:0,background:"#f3f6fa"}}/></section>}
 {tab==="rjip"&&<section className="panel no-print" style={{padding:0,overflow:"hidden"}}><iframe title="Registru-jurnal" src="/registru-jurnal.html" onLoad={e=>{const frame=e.currentTarget;const doc=frame.contentDocument;if(!doc)return;const resize=()=>{frame.style.height=Math.max(doc.documentElement.scrollHeight,doc.body.scrollHeight)+"px"};resize();new ResizeObserver(resize).observe(doc.body);}} style={{display:"block",width:"100%",height:"1200px",border:0,background:"#f3f6fa"}}/></section>}
 {tab==="import"&&<>
  <div className="panel no-print">
   <h1>Import istoric din Oblio</h1>
   <p className="muted">Importă clienții, facturile emise și încasările asociate. Documentele sunt păstrate în registrul separat de importuri; nu se reemit și nu modifică seria SE.</p>
   <div className="grid">
    <div className="field"><label>E-mail cont Oblio</label><input type="email" value={oblioEmail} onChange={e=>setOblioEmail(e.target.value)} placeholder="E-mailul de autentificare Oblio"/></div>
    <div className="field"><label>CUI firmă în Oblio</label><input value={oblioCif} onChange={e=>setOblioCif(e.target.value)}/></div>
   </div>
   <div className="field"><label>Token API Oblio (Setări → Date cont)</label><input type="password" autoComplete="off" value={oblioSecret} onChange={e=>setOblioSecret(e.target.value)} placeholder="Introdu tokenul API"/></div>
   <p className="muted">Tokenul API este folosit doar pentru această operațiune și nu este salvat în aplicație. Recomand să îl copiezi direct din contul Oblio.</p>
   <button className="btn" disabled={oblioLoading} onClick={importOblio}>{oblioLoading?"Se preiau datele din Oblio…":"Conectează și importă istoricul"}</button>
   {oblioResult&&<div className="success" style={{marginTop:16}}><b>Import finalizat</b><p>Clienți procesați: {oblioResult.stored?.clients??oblioResult.counts?.clients??0}</p><p>Facturi procesate: {oblioResult.stored?.documents??oblioResult.counts?.documents??0}</p><p>Încasări procesate: {oblioResult.stored?.collections??oblioResult.counts?.collections??0}</p><p className="muted">Facturile importate rămân marcate ca istoric extern și nu intră în numerotarea seriei SE.</p></div>}
  </div>
  <div className="panel" style={{marginTop:18}}>
   <h2>Istoric importat din Oblio</h2>
   <p className="muted">Clienți importați: {oblioHistory.clients||0} · Încasări importate: {oblioHistory.collections||0} · Facturi: {(oblioHistory.documents||[]).length} afișate</p>
   <div className="scroll"><table className="table">
    <thead><tr><th>Document</th><th>Data</th><th>Client</th><th>Total</th><th>Stare</th></tr></thead>
    <tbody>
     {(oblioHistory.documents||[]).map((d:any)=>(
      <tr key={d.id_extern}>
       <td>{d.serie} {d.numar}</td><td>{d.data_document||"—"}</td><td>{d.client_denumire||"—"}</td><td>{moneyInCurrency(Number(d.total||0),d.payload?.currency||d.currency||"RON")}</td><td>{d.status}</td>
      </tr>
     ))}
    </tbody>
   </table></div>
  </div>
  <div className="panel" style={{marginTop:18}}>
   <h2>Încasări importate din Oblio</h2>
   <p className="muted">Afișate separat de registrul de încasări al aplicației. Pentru a evita dublarea, importul nu modifică automat soldul facturilor locale.</p>
   <div className="scroll"><table className="table">
    <thead><tr><th>Factura Oblio</th><th>Client</th><th>Data încasării</th><th>Sumă</th><th>Metodă</th><th>Referință</th></tr></thead>
    <tbody>{(oblioHistory.collectionsList||[]).map((p:any)=><tr key={p.id_extern}><td>{p.serie||"—"} {p.numar||"—"}</td><td>{p.client_denumire||"—"}{p.client_cui?<> <span className="muted">({p.client_cui})</span></>:""}</td><td>{p.data_incasarii||"—"}</td><td>{money(Number(p.suma||0))}</td><td>{p.metoda||"—"}</td><td>{p.referinta||"—"}</td></tr>)}</tbody>
   </table>{!(oblioHistory.collectionsList||[]).length&&<p className="muted">Nu există încasări importate.</p>}</div>
  </div>
 </>}
 {tab==="new"&&<div className="panel no-print"><h1>Emitere factură</h1><details style={{margin:"0 0 18px",border:"1px solid #d5deea",borderRadius:10,background:"#f8fafc",padding:12}}><summary style={{cursor:"pointer",fontWeight:700,color:"#173f6e"}}>Alte documente: Proformă / Storno</summary><p className="muted" style={{margin:"10px 0"}}>Emite proforme și documente storno în același flux de facturare. Pentru factura fiscală finală, revino la formularul de mai jos.</p><iframe title="Emitere proformă și storno" src="/documente-ii.html?mode=issue" style={{width:"100%",height:780,border:0,borderRadius:8,background:"#fff"}} /></details><div className="grid"><div><h3>Client</h3><div className="field"><label>Alege client salvat</label><select value={clientId} onChange={e=>pickClient(e.target.value)}><option value="">Client nou / completează manual</option>{clients.map(c=><option key={c.id} value={c.id}>{c.denumire}</option>)}</select></div><div className="field"><label>Denumire client</label><input value={clientName} onChange={e=>setClientName(e.target.value)} required/></div><div className="field"><label>CUI</label><input value={cui} onChange={e=>{setCui(e.target.value);setAnafMessage("");}} onBlur={()=>{if(cui.trim().length>=2&&!anafLoading)lookupAnaf()}} onKeyDown={e=>{if(e.key==="Enter"){e.preventDefault();lookupAnaf()}}} placeholder="Introdu CUI-ul firmei"/><button type="button" className="btn secondary" disabled={anafLoading||!cui.trim()} onClick={lookupAnaf}>{anafLoading?"Se verifică la ANAF…":"Preia datele din ANAF"}</button>{anafMessage&&<p className="muted">{anafMessage}</p>}</div><div className="field"><label>Nr. Registrul Comerțului</label><input value={reg} onChange={e=>setReg(e.target.value)}/></div><div className="field"><label>Adresă</label><input value={address} onChange={e=>setAddress(e.target.value)}/></div><div className="grid"><div className="field"><label>E-mail</label><input value={email} onChange={e=>setEmail(e.target.value)}/></div><div className="field"><label>Telefon</label><input value={phone} onChange={e=>setPhone(e.target.value)}/></div></div></div><div><h3>Detalii factură</h3><div className="field"><label>Tip factură</label><select value={invoiceType} onChange={e=>{setInvoiceType(e.target.value as "factura"|"avans");setSelectedAdvanceIds([])}}><option value="factura">Factură fiscală / finală</option><option value="avans" disabled={!!sourceRef}>Factură fiscală de avans</option></select></div>{invoiceType==="avans"&&<p className="muted" style={{margin:"-6px 0 10px"}}>Se emite cu seria SE și se va regulariza pe factura finală.</p>}{invoiceType==="factura"&&!sourceRef&&clientName.trim()&&<div className="field"><label>Regularizare facturi de avans</label>{availableAdvances.length?availableAdvances.map(f=><label key={f.id} style={{display:"flex",gap:9,alignItems:"flex-start",padding:"8px 10px",border:"1px solid #d5deea",borderRadius:8,marginTop:7,fontWeight:500}}><input type="checkbox" checked={selectedAdvanceIds.includes(f.id)} onChange={e=>setSelectedAdvanceIds(old=>e.target.checked?[...old,f.id]:old.filter(id=>id!==f.id))}/><span><b>{f.serie} {f.numar}</b> · {f.data_document}<br/><span className="muted">Avans disponibil: {money(Number(f.avans_disponibil||0))}</span></span></label>):<span className="muted">Nu există facturi de avans cu sold disponibil pentru acest client.</span>}{selectedAdvanceTotal>0&&<div style={{marginTop:8,fontWeight:700}}>Avans selectat: {money(selectedAdvanceTotal)}</div>}</div>}<div className="field"><label>Data emiterii</label><input type="date" value={date} onChange={e=>setDate(e.target.value)}/></div><div className="field"><label>Data livrării / prestării sau a avansului</label><input type="date" value={serviceDate} onChange={e=>setServiceDate(e.target.value)}/></div>{date&&<p className="muted" style={{gridColumn:"1 / -1",margin:"-8px 0 0"}}>Termen-limită RO e-Factura: <b>{formatDate(eFacturaDeadline(date,serviceDate||date))}</b> (5 zile lucrătoare de la emitere, fără a depăși 5 zile lucrătoare de la termenul legal de emitere).</p>}<div className="field"><label>Data scadenței</label><input type="date" value={due} onChange={e=>setDue(e.target.value)}/></div><div className="field"><label>Observații</label><textarea value={notes} onChange={e=>setNotes(e.target.value)} rows={3}/></div><p className="muted">Seria SE și numărul se alocă automat la emitere.</p></div></div>
 <h3>Produse și servicii</h3><div style={{display:"grid",gap:10}}>{lines.map((l,i)=><div className="line" key={i}><div className="field"><label>Tip poziție</label><select value={l.catalog_type||"servicii"} onChange={e=>setLines(old=>old.map((x,j)=>j===i?{...x,catalog_type:e.target.value as "servicii"|"manopera"|"produse",catalog_id:undefined}:x))}><option value="servicii">Servicii</option><option value="manopera">Manoperă</option><option value="produse">Produse</option></select></div><div className="field wide"><label>Alege din catalog</label><select value={l.catalog_id||""} onChange={e=>chooseInvoiceCatalogItem(i,e.target.value)}><option value="">Selectează o poziție din catalog…</option>{fiscalCatalog.filter((item:any)=>item.activ&&invoiceCatalogKind(item)===(l.catalog_type||"servicii")).map((item:any)=><option key={item.id} value={String(item.id)}>{item.denumire} · {money(Number(item.pret_unitar||0))}</option>)}</select></div><div className="field wide"><label>Denumire produs / serviciu</label><input placeholder="Ex.: Post exterior Electra P4S.VPS" value={l.denumire} onChange={e=>setLines(old=>old.map((x,j)=>j===i?{...x,catalog_id:undefined,denumire:e.target.value}:x))}/></div><div className="field wide"><label>Descriere suplimentară</label><textarea rows={2} placeholder="Detalii, lucrări efectuate, caracteristici..." value={l.descriere} onChange={e=>setLines(old=>old.map((x,j)=>j===i?{...x,descriere:e.target.value}:x))}/></div><div className="field"><label>Cant.</label><input type="number" min="0.001" step="0.001" value={l.cantitate} onChange={e=>setLines(old=>old.map((x,j)=>j===i?{...x,cantitate:Number(e.target.value)}:x))}/></div><div className="field"><label>Preț unitar</label><input type="number" min="0" step="0.01" value={l.pret_unitar} onChange={e=>setLines(old=>old.map((x,j)=>j===i?{...x,pret_unitar:Number(e.target.value)}:x))}/></div><div className="field"><label>U.M.</label><input value={l.unitate} onChange={e=>setLines(old=>old.map((x,j)=>j===i?{...x,unitate:e.target.value}:x))}/></div><button className="btn danger" style={{marginBottom:12}} onClick={()=>setLines(old=>old.filter((_,j)=>j!==i))}>×</button></div>)}</div><button className="btn secondary" onClick={()=>setLines(old=>[...old,{denumire:"",descriere:"",cantitate:1,unitate:"buc",pret_unitar:0,cota_tva:0}])}>+ Adaugă poziție</button>
 <div style={{display:"flex",justifyContent:"flex-end",marginTop:22}}><div style={{minWidth:260}}><p>Valoare servicii și produse: <b>{money(totals.net)}</b></p>{selectedAdvanceTotal>0&&<p>Avans regularizat: <b>-{money(selectedAdvanceTotal)}</b></p>}<div className="total">Total de plată: {money(invoiceType==="factura"?invoicePayableTotal:totals.total)}</div><button className="btn secondary" style={{width:"100%",marginTop:14}} onClick={previewDraft}>Previzualizează factura</button><button className="btn" style={{width:"100%",marginTop:8}} onClick={issueInvoice}>Emite și salvează factura</button></div></div></div>}
 {tab==="catalog"&&<section className="panel no-print">
  <div style={{display:"flex",justifyContent:"space-between",alignItems:"center",gap:12,flexWrap:"wrap"}}>
   <div><h1 style={{margin:"0 0 6px"}}>Administrare catalog</h1><p className="muted">Produse, servicii și manoperă folosite la facturi și bonuri fiscale. Modificările se salvează în catalogul comun.</p></div>
   <button className="btn secondary" onClick={loadFiscalCatalog} disabled={fiscalCatalogLoading}>{fiscalCatalogLoading?"Se încarcă…":"Reîncarcă catalogul"}</button>
  </div>
  {fiscalDirectMessage&&<p className={fiscalDirectMessage.includes("salvată")?"success":"error"} role="status">{fiscalDirectMessage}</p>}
  <section style={{marginTop:18,padding:16,border:"1px solid #d8e0ea",borderRadius:12,background:"#fbfcfe"}}>
   <h2 style={{marginTop:0}}>{catalogEditingId?"Modifică poziția":"Adaugă produs sau serviciu"}</h2>
   <div className="grid">
    <div className="field"><label>Denumire</label><input value={catalogDraft.denumire||""} onChange={e=>setCatalogDraft({...catalogDraft,denumire:e.target.value})} placeholder="Ex.: Programare tag de acces"/></div>
    <div className="field"><label>Categorie</label><input value={catalogDraft.categorie||""} onChange={e=>setCatalogDraft({...catalogDraft,categorie:e.target.value})} placeholder="Ex.: Servicii"/></div>
    <div className="field"><label>Tip poziție</label><select value={String(catalogDraft.categorie||"").toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g,"").includes("manopera")?"manopera":catalogDraft.tip||"serviciu"} onChange={e=>setCatalogDraft({...catalogDraft,tip:e.target.value==="produse"?"produs":"serviciu",categorie:e.target.value==="manopera"?"Manoperă":e.target.value==="produse"?"Produse":"Servicii"})}><option value="serviciu">Serviciu</option><option value="manopera">Manoperă</option><option value="produse">Produs</option></select></div>
    <div className="field"><label>Unitate de măsură</label><input value={catalogDraft.unitate||"buc"} onChange={e=>setCatalogDraft({...catalogDraft,unitate:e.target.value})} placeholder="buc, set, oră, serviciu"/></div>
    <div className="field"><label>Preț unitar (lei)</label><input type="number" min="0" step="0.01" value={catalogDraft.pret_unitar??""} onChange={e=>setCatalogDraft({...catalogDraft,pret_unitar:e.target.value})}/></div>
    <div className="field"><label>Cotă TVA (%)</label><input type="number" min="0" max="100" step="0.01" value={catalogDraft.cota_tva??0} onChange={e=>setCatalogDraft({...catalogDraft,cota_tva:e.target.value})}/></div>
   </div>
   <label style={{display:"flex",alignItems:"center",gap:8,margin:"2px 0 14px",fontSize:13}}><input type="checkbox" checked={catalogDraft.activ!==false} onChange={e=>setCatalogDraft({...catalogDraft,activ:e.target.checked})}/> Poziție activă</label>
   <div style={{display:"flex",gap:8,flexWrap:"wrap"}}>
    <button className="btn" onClick={saveFiscalCatalogItem}>{catalogEditingId?"Salvează modificările":"Adaugă în catalog"}</button>
    <button className="btn secondary" onClick={()=>{setCatalogDraft({categorie:"Servicii",tip:"serviciu",denumire:"",unitate:"serviciu",pret_unitar:"",cota_tva:0,activ:true});setCatalogEditingId("");setFiscalDirectMessage("")}}>Formular nou</button>
   </div>
  </section>
  <div style={{display:"flex",justifyContent:"space-between",alignItems:"center",gap:12,flexWrap:"wrap",marginTop:24}}>
   <div><h2 style={{margin:"0 0 4px"}}>Poziții în catalog ({fiscalCatalog.length})</h2><p className="muted">Selectează „Editează” pentru a modifica denumirea, categoria sau prețul. Pozițiile folosite anterior pe documente rămân păstrate.</p></div>
   <div className="field" style={{minWidth:260,margin:0}}><label>Caută în catalog</label><input value={fiscalCatalogSearch} onChange={e=>setFiscalCatalogSearch(e.target.value)} placeholder="Denumire sau categorie…"/></div>
  </div>
  <div className="scroll" style={{marginTop:12}}>
   <table className="table"><thead><tr><th>Denumire</th><th>Categorie</th><th>Unitate</th><th>Preț</th><th>Stare</th><th>Acțiuni</th></tr></thead>
    <tbody>{fiscalCatalog.filter((x:any)=>(String(x.denumire||"")+" "+String(x.categorie||"")).toLowerCase().includes(fiscalCatalogSearch.toLowerCase())).map((x:any)=><tr key={x.id}>
     <td><b>{x.denumire}</b><div className="muted">{x.tip==="produs"?"Produs":String(x.categorie||"").toLowerCase().includes("manoper")?"Manoperă":"Serviciu"}</div></td><td>{x.categorie||"—"}</td><td>{x.unitate||"buc"}</td><td>{money(Number(x.pret_unitar||0))}</td><td>{x.activ?"Activ":"Inactiv"}</td>
     <td style={{whiteSpace:"nowrap"}}><button className="btn secondary" onClick={()=>{setCatalogDraft({...x,pret_unitar:String(x.pret_unitar??0)});setCatalogEditingId(String(x.id));setFiscalDirectMessage("");window.scrollTo({top:0,behavior:"smooth"})}}>Editează</button> <button className="btn secondary" onClick={async()=>{const {error}=await supabase.rpc("app_save_fiscal_catalog_item",{p_item:{...x,activ:!x.activ}});if(error)setFiscalDirectMessage("Nu am putut modifica starea: "+error.message);else{await loadFiscalCatalog();setFiscalDirectMessage(x.activ?"Poziția a fost dezactivată.":"Poziția a fost activată.")}}}>{x.activ?"Dezactivează":"Activează"}</button></td>
    </tr>)}</tbody>
   </table>
   {!fiscalCatalog.length&&<p className="muted">Catalogul nu conține poziții sau nu a putut fi încărcat.</p>}
  </div>
 </section>}
 {tab==="fiscal"&&<section className="panel no-print">
  <div style={{display:"flex",justifyContent:"space-between",alignItems:"center",gap:12,flexWrap:"wrap"}}><div><h1>Emitere bon fiscal</h1><p className="muted">Bon direct pentru persoană fizică, fără factură și fără completarea datelor clientului. Selectează servicii sau produse din catalog.</p></div><button className="btn secondary" onClick={()=>setCatalogManagerOpen(v=>!v)}>{catalogManagerOpen?"Închide administrarea catalogului":"Administrează catalogul"}</button></div>
  <div className="grid" style={{gridTemplateColumns:"minmax(0,1.2fr) minmax(320px,.8fr)",gap:18,alignItems:"start"}}>
   <div>
    <div className="field"><label>Caută în catalog</label><input value={fiscalCatalogSearch} onChange={e=>setFiscalCatalogSearch(e.target.value)} placeholder="Ex.: reparație interfon, deplasare, montaj…"/></div>
    <div style={{display:"flex",gap:8,flexWrap:"wrap",marginBottom:12}}>{["Toate",...Array.from(new Set(fiscalCatalog.map(x=>x.categorie)))].map(cat=><button key={cat} className={"btn "+(fiscalCategory===cat?"":"secondary")} onClick={()=>setFiscalCategory(cat)}>{cat}</button>)}</div>
    {fiscalCatalogLoading?<p>Se încarcă catalogul…</p>:<div className="scroll" style={{height:430,maxHeight:430,overflowY:"auto",overflowX:"auto",position:"relative"}}><table className="table"><thead><tr><th>Serviciu / produs</th><th>Preț</th><th></th></tr></thead><tbody>{fiscalCatalog.filter(x=>x.activ&&(fiscalCategory==="Toate"||x.categorie===fiscalCategory)&&(x.denumire+" "+x.categorie).toLowerCase().includes(fiscalCatalogSearch.toLowerCase())).map(x=><tr key={x.id}><td><b>{x.denumire}</b><div className="muted">{x.categorie} · {x.unitate}</div></td><td>{money(Number(x.pret_unitar))}</td><td><button className="btn" onClick={()=>addFiscalCartItem(x)}>Adaugă</button></td></tr>)}</tbody></table>{!fiscalCatalog.some(x=>x.activ&&(fiscalCategory==="Toate"||x.categorie===fiscalCategory)&&(x.denumire+" "+x.categorie).toLowerCase().includes(fiscalCatalogSearch.toLowerCase()))&&<p className="muted">Nu există poziții. Adaugă servicii în catalog.</p>}</div>}
   </div>
   <div style={{border:"1px solid #d8e0ea",borderRadius:12,padding:14}}>
    <h2>Bon în pregătire</h2>
    {fiscalCart.map((x,i)=><div key={i} style={{padding:"10px 0",borderBottom:"1px solid #e5eaf0"}}><b>{x.denumire}</b><div className="grid" style={{gridTemplateColumns:"1fr 1fr",gap:8,marginTop:8}}><div className="field"><label>Cantitate</label><input type="number" min="0.001" step="0.001" value={x.cantitate} onChange={e=>setFiscalCart(old=>old.map((z,j)=>j===i?{...z,cantitate:Number(e.target.value)}:z))}/></div><div className="field"><label>Preț unitar</label><input type="number" min="0" step="0.01" value={x.pret_unitar} onChange={e=>setFiscalCart(old=>old.map((z,j)=>j===i?{...z,pret_unitar:Number(e.target.value)}:z))}/></div></div><button className="btn danger" onClick={()=>setFiscalCart(old=>old.filter((_,j)=>j!==i))}>Elimină</button></div>)}
    <div style={{display:"flex",justifyContent:"space-between",fontSize:20,fontWeight:800,margin:"16px 0"}}><span>TOTAL</span><span>{money(fiscalCart.reduce((s,x)=>s+Number(x.cantitate||0)*Number(x.pret_unitar||0),0))}</span></div>
    <div className="field"><label>Modalitate de plată</label><select value={fiscalPaymentMethod} onChange={e=>setFiscalPaymentMethod(e.target.value)}><option value="numerar">Numerar</option><option value="card">Card / POS</option></select></div>
    <button className="btn" style={{width:"100%"}} disabled={fiscalDirectBusy||!fiscalCart.length} onClick={issueDirectFiscalReceipt}>{fiscalDirectBusy?"Se transmite către DATECS…":"Emite bon fiscal"}</button>
    {fiscalDirectMessage&&<p className="muted" role="status">{fiscalDirectMessage}</p>}
   </div>
  </div>
  {catalogManagerOpen&&<section style={{marginTop:22,padding:16,border:"1px solid #d8e0ea",borderRadius:12}}><h2>Administrare catalog</h2><div className="grid"><div className="field"><label>Denumire</label><input value={catalogDraft.denumire} onChange={e=>setCatalogDraft({...catalogDraft,denumire:e.target.value})}/></div><div className="field"><label>Categorie</label><input value={catalogDraft.categorie} onChange={e=>setCatalogDraft({...catalogDraft,categorie:e.target.value})}/></div><div className="field"><label>Tip</label><select value={String(catalogDraft.categorie||"").toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g,"").includes("manopera")?"manopera":catalogDraft.tip} onChange={e=>setCatalogDraft({...catalogDraft,tip:e.target.value==="produse"?"produs":"serviciu",categorie:e.target.value==="manopera"?"Manoperă":e.target.value==="produse"?"Produse":"Servicii"})}><option value="serviciu">Serviciu</option><option value="manopera">Manoperă</option><option value="produse">Produs</option></select></div><div className="field"><label>Unitate</label><input value={catalogDraft.unitate} onChange={e=>setCatalogDraft({...catalogDraft,unitate:e.target.value})}/></div><div className="field"><label>Preț unitar (lei)</label><input type="number" min="0" step="0.01" value={catalogDraft.pret_unitar} onChange={e=>setCatalogDraft({...catalogDraft,pret_unitar:e.target.value})}/></div><div className="field"><label>Cotă TVA (%)</label><input type="number" min="0" max="100" step="0.01" value={catalogDraft.cota_tva} onChange={e=>setCatalogDraft({...catalogDraft,cota_tva:e.target.value})}/></div></div><div style={{display:"flex",gap:8,flexWrap:"wrap"}}><button className="btn" onClick={saveFiscalCatalogItem}>Salvează poziția</button><button className="btn secondary" onClick={()=>{setCatalogDraft({categorie:"Servicii",tip:"serviciu",denumire:"",unitate:"serviciu",pret_unitar:"",cota_tva:0,activ:true});setCatalogEditingId("")}}>Curăță formularul</button></div><div className="scroll" style={{marginTop:14}}><table className="table"><thead><tr><th>Denumire</th><th>Categorie</th><th>Preț</th><th>Stare</th><th></th></tr></thead><tbody>{fiscalCatalog.map(x=><tr key={x.id}><td>{x.denumire}</td><td>{x.categorie}</td><td>{money(Number(x.pret_unitar))}</td><td>{x.activ?"Activ":"Inactiv"}</td><td><button className="btn secondary" onClick={()=>{setCatalogDraft({...x,pret_unitar:String(x.pret_unitar)});setCatalogEditingId(x.id)}}>Editează</button><button className="btn secondary" onClick={async()=>{const {error}=await supabase.rpc("app_save_fiscal_catalog_item",{p_item:{...x,activ:!x.activ}});if(error)setFiscalDirectMessage(error.message);else loadFiscalCatalog()}}>{x.activ?"Dezactivează":"Activează"}</button></td></tr>)}</tbody></table></div></section>}
  <section style={{marginTop:32,paddingTop:20,borderTop:"1px solid #d8e0ea",clear:"both",position:"relative"}}><div style={{display:"flex",justifyContent:"space-between",alignItems:"center",gap:12,flexWrap:"wrap"}}><h2>Bonuri fiscale emise direct</h2><button className="btn secondary" onClick={loadFiscalHistory}>Reîncarcă</button></div><div className="scroll"><table className="table"><thead><tr><th>Data</th><th>Bon nr.</th><th>Total</th><th>Plată</th><th>Z</th><th>Poziții</th></tr></thead><tbody>{fiscalHistory.map(x=><tr key={x.id}><td>{x.data_emiterii}</td><td>{x.numar_bon}</td><td>{money(Number(x.total))}</td><td>{x.metoda==="card"?"Card":"Numerar"}</td><td>{x.numar_z||"—"}</td><td>{(x.pozitii||[]).map((p:any)=>p.denumire+" × "+p.cantitate).join(", ")}</td></tr>)}</tbody></table>{!fiscalHistory.length&&<p className="muted">Nu există încă bonuri fiscale directe înregistrate.</p>}</div></section>
 </section>}
 {tab==="invoices"&&<div className="panel no-print"><div style={{display:"flex",justifyContent:"space-between",alignItems:"center"}}><h1>Facturi emise</h1><button className="btn" onClick={()=>{setInvoiceType("factura");setSelectedAdvanceIds([]);setTab("new")}}>+ Factură nouă</button></div><div className="field"><label>Caută client / serie / număr</label><input value={search} onChange={e=>setSearch(e.target.value)}/></div><div className="scroll"><table className="table"><thead><tr><th>Factura</th><th>Data</th><th>Client</th><th>Total</th><th>SPV</th><th>Încasat</th><th>Rest</th><th>Status încasare</th><th>Acțiuni</th></tr></thead><tbody>{invoices.filter(f=>(f.client_denumire+" "+f.serie+" "+f.numar).toLowerCase().includes(search.toLowerCase())).map(f=><tr key={f.id}><td>{f.serie} {f.numar}{f.tip_document==="avans"&&<div style={{fontSize:11,fontWeight:800,color:"#8a5600"}}>FACTURĂ DE AVANS</div>}</td><td>{f.data_document}</td><td>{f.client_denumire}</td><td>{money(Number(f.total))}</td><td>{f.id_descarcare_anaf||f.trimisa_anaf_la||f.xml_e_factura?"Date SPV existente":f.status_anaf||"Netrimisă"}</td><td>{money(Number(f.total_incasat||0))}</td><td>{money(Number(f.rest_de_plata??f.total??0))}</td><td>{f.status_incasare==="achitata"?"Achitată":f.status_incasare==="partial"?"Parțial":"Neîncasată"}</td><td style={{display:"flex",gap:6,flexWrap:"wrap"}}><button className="btn secondary" onClick={()=>openInvoice(f.id)}>Deschide</button>{!Number(f.total_incasat||0)&&!f.status_anaf&&!f.xml_e_factura&&!f.id_descarcare_anaf&&!f.trimisa_anaf_la&&(f.status==="emisa"||f.status==="ciorna")&&Number(f.avans_total_regularizat||0)<=0&&Number(f.total_avans_regularizat_pe_factura||0)<=0&&<><button className="btn secondary" onClick={()=>startInvoiceEdit(f)}>Modifică</button><button className="btn danger" disabled={deleteInvoiceBusyId===f.id} onClick={()=>deleteTestInvoice(f)}>{deleteInvoiceBusyId===f.id?"Se arhivează…":"Șterge / Arhivează"}</button></>}{Number(f.rest_de_plata??f.total)>0&&<button className="btn" onClick={()=>startCollection(f)}>Încasează</button>}</td></tr>)}</tbody></table>{!invoices.length&&<p className="muted">Nu există facturi emise direct în aplicație.</p>}</div><div style={{marginTop:26,borderTop:"1px solid #e5eaf0",paddingTop:18}}><div style={{display:"flex",justifyContent:"space-between",alignItems:"center",gap:12,flexWrap:"wrap"}}><div><h2 style={{margin:"0 0 5px"}}>Facturi istorice importate din Oblio</h2><p className="muted">Documente arhivate din Oblio, păstrate separat de facturile emise direct aici. Nu se renumerotează și nu se reemit.</p></div><button className="btn secondary" onClick={loadOblioHistory}>Actualizează istoricul</button></div><div className="scroll"><table className="table"><thead><tr><th>Sursă</th><th>Document</th><th>Data</th><th>Client</th><th>Total</th><th>Stare</th><th>Acțiuni</th></tr></thead><tbody>{(oblioHistory.documents||[]).filter((d:any)=>(String(d.client_denumire||"")+" "+String(d.serie||"")+" "+String(d.numar||"")).toLowerCase().includes(search.toLowerCase())).map((d:any)=><tr key={d.id_extern}><td><span style={{display:"inline-block",padding:"3px 8px",borderRadius:6,background:"#fff3df",color:"#8a5200",fontSize:12,fontWeight:700}}>Oblio</span></td><td>{d.serie||"—"} {d.numar||"—"}</td><td>{d.data_document||"—"}</td><td>{d.client_denumire||"—"}</td><td>{money(Number(d.total||0))}</td><td>{d.status||"Importată"}</td><td><button className="btn secondary" onClick={()=>openOblioInvoice(d)}>Deschide</button><button className="btn" onClick={()=>duplicateOblioInvoice(d)}>Creează factură nouă</button></td></tr>)}</tbody></table>{!(oblioHistory.documents||[]).length&&<p className="muted">Nu există facturi Oblio importate încă. Folosește „Import Oblio” pentru preluarea istoricului.</p>}</div></div></div>}
  {oblioViewer&&<div className="oblio-viewer-overlay oblio-invoice-overlay" role="dialog" aria-modal="true" aria-label="Vizualizare factură istorică" style={{position:"fixed",inset:0,zIndex:1000,background:"rgba(15,23,42,.62)",overflowY:"auto",padding:24}}>
  <style>{`@media print{@page{size:A4 portrait;margin:7mm 10mm 10mm}body *{visibility:hidden!important}#oblio-original-print,#oblio-original-print *{visibility:visible!important}#oblio-original-print{position:absolute!important;left:0!important;top:0!important;width:190mm!important;max-width:190mm!important;margin:0!important;padding:0!important;box-shadow:none!important}}`}</style>
  <div className="no-print" style={{maxWidth:1000,margin:"0 auto 12px",display:"flex",justifyContent:"space-between",gap:10,flexWrap:"wrap"}}>
   <button className="btn secondary" onClick={()=>setOblioViewer(null)}>← Înapoi la facturi</button>
   <button className="btn" onClick={()=>window.print()}>Tipărește / Salvează PDF</button>
  </div>
  <div id="oblio-original-print" className="invoice-print print-target" style={{width:"100%",maxWidth:850,minHeight:900,margin:"0 auto",padding:"26px 30px 30px",background:"#fff",color:"#111",fontFamily:"Arial,Helvetica,sans-serif",fontSize:13,boxShadow:"0 4px 24px rgba(0,0,0,.2)"}}>
   {(()=>{const p=oblioViewer.payload||{},c=p.client||{},products=Array.isArray(p.products)?p.products:[],isStorno=String(p.storno)==="1"||String(p.type||"").toLowerCase().includes("storno");return <><div className="invoice-top" style={{display:"flex",justifyContent:"space-between",alignItems:"flex-start",gap:24,marginBottom:22}}>
    <div style={{flex:"0 1 48%",display:"flex",alignItems:"flex-start",minWidth:0}}><img src="/service-electric-logo.svg" alt="SERVICE ELECTRIC by Cezar Gălățanu" style={{width:290,maxWidth:"100%",maxHeight:94,height:"auto",objectFit:"contain",display:"block"}}/></div>
    <div style={{flex:"1 1 52%",minWidth:0,textAlign:"right"}}><div style={{fontSize:29,fontWeight:800,letterSpacing:.4,lineHeight:1.1}}>{isStorno?"FACTURĂ DE STORNO":String(p.type||"Factura").toUpperCase()}</div><div style={{fontWeight:700,marginTop:8}}>Serie/Număr: {p.seriesName||oblioViewer.serie||"—"} / {p.number||oblioViewer.numar||"—"}</div><div style={{fontWeight:700,marginTop:5}}>Data emiterii: {p.issueDate||oblioViewer.data_document||"—"}</div>{p.dueDate&&<div style={{marginTop:5}}>Data scadență: {p.dueDate}</div>}</div>
   </div>
   <div style={{display:"grid",gridTemplateColumns:"1fr 1fr",gap:28,marginBottom:22,borderTop:"1px solid #269bd0",paddingTop:14}}>
    
    <section><div style={{borderBottom:"2px solid #36a6dc",padding:"0 0 7px",fontWeight:800,marginBottom:9,color:"#555"}}>FURNIZOR</div><b>GĂLĂȚANU CEZAR ÎNTREPRINDERE INDIVIDUALĂ</b><div>Adresă: Mândrești (Vlădeni), jud. Botoșani</div><div>CUI: 43594993</div><div>Reg. comerțului: F2021000025079</div><div>Banca: Banca Transilvania</div><div>IBAN: RO56BTRLRONCRT0587888101</div><div>Telefon: 0733928730</div><div>E-mail: office@service-electric.ro</div></section>
    <section><div style={{borderBottom:"2px solid #36a6dc",padding:"0 0 7px",fontWeight:800,marginBottom:9,color:"#555"}}>CLIENT</div><b>{c.name||oblioViewer.client_denumire||"—"}</b><div>Adresă: {[c.address,c.city,c.state,c.country].filter(Boolean).join(", ")||"—"}</div><div>CUI: {c.cif||oblioViewer.client_cui||"—"}</div>{c.rc&&c.rc!=="-/-/-"&&<div>Reg. comerțului: {c.rc}</div>}{c.email&&<div>E-mail: {c.email}</div>}{c.phone&&<div>Telefon: {c.phone}</div>}</section>
   </div>
   <table className="oblio-items-table" style={{width:"100%",borderCollapse:"collapse",marginTop:8,tableLayout:"fixed"}}><colgroup><col style={{width:"5%"}}/><col style={{width:"47%"}}/><col style={{width:"8%"}}/><col style={{width:"8%"}}/><col style={{width:"16%"}}/><col style={{width:"16%"}}/></colgroup><thead><tr>{["Nr.","Denumire produs / serviciu","UM","Cant.","Preț unitar","Valoare"].map(x=><th key={x} style={{border:"1px solid #222",padding:7,textAlign:"left",fontSize:11,whiteSpace:"nowrap"}}>{x}</th>)}</tr></thead><tbody>{products.map((item:any,i:number)=><tr key={item.item||i}><td style={{border:"1px solid #ccc",padding:7}}>{i+1}</td><td style={{border:"1px solid #ccc",padding:7,overflowWrap:"anywhere"}}><b>{item.name||"—"}</b>{item.description&&<div style={{marginTop:4,whiteSpace:"pre-line"}}>{item.description}</div>}</td><td style={{border:"1px solid #ccc",padding:7,whiteSpace:"nowrap"}}>{item.measuringUnit||"buc"}</td><td style={{border:"1px solid #ccc",padding:7,textAlign:"right",whiteSpace:"nowrap"}}>{Number(item.quantity||0).toLocaleString("ro-RO")}</td><td style={{border:"1px solid #ccc",padding:7,textAlign:"right",whiteSpace:"nowrap"}}>{moneyInCurrency(Number(item.price||0),p.currency||oblioViewer.currency||"RON")}</td><td style={{border:"1px solid #ccc",padding:7,textAlign:"right",whiteSpace:"nowrap"}}>{moneyInCurrency(Number(item.price||0)*Number(item.quantity||0),p.currency||oblioViewer.currency||"RON")}</td></tr>)}</tbody></table>
   <div style={{display:"flex",justifyContent:"flex-end",marginTop:18}}><div style={{minWidth:270,lineHeight:1.8}}><div style={{borderTop:"1px solid #222",marginTop:6,paddingTop:7,display:"flex",justifyContent:"space-between",gap:20,fontSize:17,fontWeight:800}}><span>TOTAL DE PLATĂ</span><span>{moneyInCurrency(Number(p.total??oblioViewer.total??0),p.currency||oblioViewer.currency||"RON")}</span></div></div></div>
   {p.mentions&&<div style={{marginTop:28,borderTop:"1px solid #999",paddingTop:10,whiteSpace:"pre-line",fontSize:11}}>Mențiuni: {p.mentions}</div>}
   {Array.isArray(p.collects)&&p.collects.length>0&&<div style={{marginTop:22}}><b>Încasări înregistrate în Oblio</b><table style={{width:"100%",borderCollapse:"collapse",marginTop:8}}><thead><tr>{["Data","Modalitate","Referință","Sumă"].map(x=><th key={x} style={{textAlign:"left",border:"1px solid #ccc",padding:6}}>{x}</th>)}</tr></thead><tbody>{p.collects.map((payment:any,i:number)=><tr key={payment.id||i}><td style={{border:"1px solid #ccc",padding:6}}>{payment.issueDate||"—"}</td><td style={{border:"1px solid #ccc",padding:6}}>{payment.type||"—"}</td><td style={{border:"1px solid #ccc",padding:6}}>{payment.mentions||payment.documentNumber||"—"}</td><td style={{border:"1px solid #ccc",padding:6}}>{moneyInCurrency(Number(payment.value||0),p.currency||oblioViewer.currency||"RON")}</td></tr>)}</tbody></table></div>}
   <div style={{marginTop:28,fontSize:10,color:"#555"}}>Document istoric importat din Oblio. Vizualizare locală în aplicația SERVICE ELECTRIC; datele originale importate nu sunt modificate.</div>
   </>})()}
  </div>
 </div>}
 {tab==="spvStatus"&&<section className="panel no-print"><div style={{display:"flex",justifyContent:"space-between",alignItems:"center",gap:10,flexWrap:"wrap"}}><div><h1>Status SPV – facturi emise</h1><p className="muted">Starea afișată provine din datele ANAF salvate în aplicație. Nu considerăm o factură confirmată doar pentru că a fost inițiată transmiterea.</p></div><button className="btn" onClick={refreshAllAnafStatuses} disabled={refreshAnafBusy}>{refreshAnafBusy?(refreshAnafProgress||"Se verifică ANAF…"):"Reîmprospătează"}</button></div><div style={{display:"flex",gap:8,flexWrap:"wrap",margin:"12px 0"}}>{[["all","Toate"],["pending","Netrimise"],["sent","Cu date SPV"],["error","Erori / în procesare"]].map(([v,l])=><button key={v} className={"btn "+(spvFilter===v?"":"secondary")} onClick={()=>setSpvFilter(v)}>{l}</button>)}</div>
  <div style={{display:"flex",gap:10,alignItems:"center",flexWrap:"wrap",margin:"12px 0"}}>
   <button className="btn" disabled={bulkAnafBusy||!invoices.some((f:any)=>f.status==="emisa"&&!f.status_anaf&&!f.xml_e_factura&&!f.id_descarcare_anaf&&!f.trimisa_anaf_la)} onClick={submitAllUnsentInvoicesToAnaf}>{bulkAnafBusy?"Se transmit facturile…":"Transmite toate facturile netrimise"}</button>
   {bulkAnafProgress&&<span className="muted">{bulkAnafProgress}</span>}
  </div>
  <p className="muted">Se includ numai facturile emise fără niciun status sau index SPV. Facturile deja transmise ori cu răspuns ANAF sunt excluse automat. Transmiterea se face una câte una, cu validare ANAF.</p><div className="scroll"><table className="table"><thead><tr><th>Factură</th><th>Client</th><th>Data</th><th>Status SPV</th><th>Index încărcare</th><th>Data</th><th>Răspuns ANAF</th></tr></thead><tbody>{invoices.filter(f=>{const st=String(f.status_anaf||"").toLowerCase(),sent=Boolean(f.id_descarcare_anaf||f.trimisa_anaf_la||f.xml_e_factura),problem=/ero|respins|reject|proces|astept|pending/.test(st);return spvFilter==="all"||(spvFilter==="sent"&&sent)||(spvFilter==="pending"&&!sent)||(spvFilter==="error"&&problem)}).map(f=>{const st=String(f.status_anaf||"").toLowerCase(),sent=Boolean(f.id_descarcare_anaf||f.trimisa_anaf_la||f.xml_e_factura),err=/ero|respins|reject/.test(st),proc=/proces|astept|pending/.test(st);return <tr key={f.id}><td>{f.serie} {f.numar}</td><td>{f.client_denumire}</td><td>{f.data_document}</td><td>{err?"Respinsă / eroare":proc?"În procesare":st==="ok"||st.includes("validat")||st.includes("acceptat")?"Confirmată ANAF":sent?"Transmisă – confirmare în așteptare":"Netrimisă"}</td><td>{f.id_descarcare_anaf||"—"}</td><td>{f.trimisa_anaf_la?new Date(f.trimisa_anaf_la).toLocaleString("ro-RO"):"—"}</td><td>{f.status_anaf||"Nu există răspuns ANAF salvat"}</td></tr>})}</tbody></table></div></section>}
  {tab==="deletedInvoices"&&<section className="panel no-print"><div style={{display:"flex",justifyContent:"space-between",alignItems:"center",gap:10,flexWrap:"wrap"}}><div><h1>Facturi șterse / arhivate</h1><p className="muted">Documentele sunt păstrate și pot fi restaurate. Numerele rămân rezervate.</p></div><button className="btn secondary" onClick={loadDeletedInvoices}>Reîncarcă</button></div><div className="scroll"><table className="table"><thead><tr><th>Factura</th><th>Data</th><th>Client</th><th>Total</th><th>Arhivată la</th><th></th></tr></thead><tbody>{deletedInvoices.map(f=><tr key={f.id}><td>{f.serie} {f.numar}</td><td>{f.data_document}</td><td>{f.client_denumire}</td><td>{money(Number(f.total))}</td><td>{f.deleted_at?new Date(f.deleted_at).toLocaleString("ro-RO"):"—"}</td><td><button className="btn" onClick={()=>restoreInvoice(f.id)}>Restaurează</button></td></tr>)}</tbody></table>{!deletedInvoices.length&&<p className="muted">Nu există facturi arhivate.</p>}</div></section>}
  {tab==="editInvoice"&&editInvoice&&<section className="panel no-print"><h1>Modifică factura {editInvoice.serie} {editInvoice.numar}</h1><p className="muted">Doar facturi fără încasări și fără transmitere SPV.</p><div className="grid">{[["serie","Serie"],["numar","Număr"],["data_document","Data facturii"],["data_scadenta","Scadență"],["client_denumire","Client"],["client_cui","CUI"],["client_nr_reg_com","Nr. Reg. Comerțului"],["client_adresa","Adresă"],["client_email","E-mail"],["observatii","Observații"]].map(([k,l])=><div className="field" key={k}><label>{l}</label><input type={k.startsWith("data_")?"date":"text"} value={editHeader[k]||""} onChange={e=>setEditHeader((v:any)=>({...v,[k]:e.target.value}))}/></div>)}</div><h2>Poziții factură</h2>{editLines.map((line,i)=><div key={i} className="grid"><div className="field"><label>Denumire produs / serviciu</label><input value={line.denumire} onChange={e=>setEditLines(v=>v.map((x,j)=>j===i?{...x,denumire:e.target.value}:x))}/></div><div className="field"><label>Descriere suplimentară</label><textarea rows={2} value={line.descriere} onChange={e=>setEditLines(v=>v.map((x,j)=>j===i?{...x,descriere:e.target.value}:x))}/></div><div className="field"><label>Cantitate</label><input type="number" step="0.001" value={line.cantitate} onChange={e=>setEditLines(v=>v.map((x,j)=>j===i?{...x,cantitate:Number(e.target.value)}:x))}/></div><div className="field"><label>U.M.</label><input value={line.unitate} onChange={e=>setEditLines(v=>v.map((x,j)=>j===i?{...x,unitate:e.target.value}:x))}/></div><div className="field"><label>Preț unitar</label><input type="number" step="0.01" value={line.pret_unitar} onChange={e=>setEditLines(v=>v.map((x,j)=>j===i?{...x,pret_unitar:Number(e.target.value)}:x))}/></div><button type="button" className="btn danger" onClick={()=>setEditLines(v=>v.filter((_,j)=>j!==i))}>Elimină poziția</button></div>)}<button type="button" className="btn secondary" onClick={()=>setEditLines(v=>[...v,{descriere:"",cantitate:1,unitate:"buc",pret_unitar:0,cota_tva:0}])}>+ Adaugă poziție</button><div style={{display:"flex",gap:8,marginTop:18}}><button className="btn" disabled={editSaving} onClick={saveInvoiceEdit}>{editSaving?"Se salvează…":"Salvează modificările"}</button><button className="btn secondary" onClick={()=>{setEditInvoice(null);setTab("invoices")}}>Renunță</button></div></section>}{tab==="clients"&&<div className="grid no-print"><div className="panel"><h2>{clientEditingId?"Modifică client":"Adaugă client"}</h2><form onSubmit={saveClient}>{([["denumire","Denumire"],["cui","CUI / CNP"],["nr_reg_com","Nr. Reg. Comerțului"],["adresa","Adresă"],["email","E-mail"],["telefon","Telefon"]] as const).map(([k,l])=><div className="field" key={k}><label>{l}</label><input value={(newClient as any)[k]} onChange={e=>{setNewClient(o=>({...o,[k]:e.target.value}));if(k==="cui")setClientAnafMessage("")}} onBlur={()=>{if(k==="cui"&&newClient.cui.trim().length>=2&&!clientAnafLoading)lookupSavedClientCui()}} required={k==="denumire"}/>{k==="cui"&&<><button type="button" className="btn secondary" disabled={clientAnafLoading||!newClient.cui.trim()} onClick={lookupSavedClientCui}>{clientAnafLoading?"Se verifică la ANAF…":"Preia automat datele după CUI"}</button>{clientAnafMessage&&<p className="muted">{clientAnafMessage}</p>}</>}</div>)}<button className="btn">{clientEditingId?"Salvează modificările":"Salvează client"}</button>{clientEditingId&&<button type="button" className="btn secondary" style={{marginLeft:8}} onClick={cancelClientEdit}>Renunță</button>}</form></div><div className="panel"><h2>Clienți salvați</h2>{clients.map(c=><div key={c.id} style={{padding:"10px 0",borderBottom:"1px solid #eee",display:"flex",justifyContent:"space-between",alignItems:"center",gap:12}}><div><b>{c.denumire}</b><div className="muted">{c.cui||"Fără CUI"}{c.nr_reg_com?" · "+c.nr_reg_com:""} · {c.adresa||""}</div></div><div style={{display:"flex",gap:6,flexShrink:0}}><button type="button" className="btn secondary" onClick={()=>editClient(c)}>Modifică</button><button type="button" className="btn danger" disabled={clientDeleteBusyId===c.id} onClick={()=>deleteClient(c)}>{clientDeleteBusyId===c.id?"Se șterge…":"Șterge"}</button></div></div>)}{!clients.length&&<p className="muted">Nu există clienți salvați.</p>}</div></div>}
 {tab==="inventory"&&<InventoryRegister sourceInvoice={inventorySource} onSourceConsumed={()=>setInventorySource(null)}/>}
 {tab==="inventoryBook"&&<InventoryBook/>}
 {tab==="consumption"&&<ConsumptionVoucher/>}
 {tab==="preview"&&current&&<div className="panel"><style>{`@media(max-width:1050px){.invoice-workspace{grid-template-columns:1fr!important}.invoice-preview-column{overflow:visible!important}.invoice-print{min-height:0!important}}@media print{
@page{size:A4 portrait;margin:7mm 10mm 10mm}
html,body{width:190mm!important;min-width:0!important;margin:0!important;padding:0!important;background:#fff!important}
body *{visibility:hidden!important}
#invoice-preview-print,#invoice-preview-print *{visibility:visible!important}
.no-print,.invoice-sidebar{display:none!important}
.invoice-workspace{display:block!important;width:190mm!important;max-width:190mm!important;margin:0!important;padding:0!important}
.invoice-preview-column{display:block!important;position:static!important;width:190mm!important;max-width:190mm!important;padding:0!important;margin:0!important;overflow:visible!important;background:#fff!important;border:0!important}
#invoice-preview-print{display:block!important;position:absolute!important;top:0!important;left:10mm!important;width:190mm!important;max-width:190mm!important;min-height:0!important;height:auto!important;margin:0!important;padding:0!important;box-shadow:none!important;background:#fff!important;box-sizing:border-box!important;font-size:10pt!important;line-height:1.35!important}
#invoice-preview-print .invoice-top{display:flex!important;align-items:flex-start!important;min-height:0!important;margin:0 0 9mm!important;padding:0!important;gap:8mm!important}
#invoice-preview-print .invoice-top>div:first-child{flex:0 1 48%!important}
#invoice-preview-print .invoice-top>div:last-child{flex:1 1 52%!important;text-align:right!important}
#invoice-preview-print .invoice-top img{width:66mm!important;max-width:66mm!important;max-height:30mm!important}
#invoice-preview-print>div:nth-child(2){display:grid!important;grid-template-columns:1fr 1fr!important;gap:8mm!important;margin:0 0 9mm!important}
#invoice-preview-print>div:nth-child(2)>section{min-width:0!important}
#invoice-preview-print>div:nth-child(2)>section>div:first-child{font-size:10pt!important;padding:2mm!important;margin-bottom:2mm!important}
#invoice-preview-print>div:nth-child(2)>section>div:nth-child(2){font-size:9.5pt!important;line-height:1.4!important}
#invoice-preview-print .invoice-items-table{width:100%!important;table-layout:fixed!important;border-collapse:collapse!important;margin:0!important}
#invoice-preview-print .invoice-items-table th,#invoice-preview-print .invoice-items-table td{font-size:9.5pt!important;line-height:1.35!important;padding:2.6mm 1.8mm!important;vertical-align:middle!important;overflow-wrap:break-word!important;word-break:normal!important}
#invoice-preview-print .invoice-items-table tbody td{border:1px solid #222!important;-webkit-print-color-adjust:exact!important;print-color-adjust:exact!important}
#invoice-preview-print .invoice-items-table th:nth-child(1),#invoice-preview-print .invoice-items-table td:nth-child(1){white-space:nowrap!important;text-align:center!important}
#invoice-preview-print .invoice-items-table th:nth-child(2),#invoice-preview-print .invoice-items-table td:nth-child(2){padding-left:3mm!important;padding-right:3mm!important;text-align:left!important}
#invoice-preview-print .invoice-items-table th:nth-child(3),#invoice-preview-print .invoice-items-table td:nth-child(3){text-align:center!important;white-space:nowrap!important}
#invoice-preview-print .invoice-items-table th:nth-child(4),#invoice-preview-print .invoice-items-table td:nth-child(4),#invoice-preview-print .invoice-items-table th:nth-child(5),#invoice-preview-print .invoice-items-table td:nth-child(5),#invoice-preview-print .invoice-items-table th:nth-child(6),#invoice-preview-print .invoice-items-table td:nth-child(6){text-align:right!important;white-space:nowrap!important}
#invoice-preview-print .invoice-items-table thead{display:table-header-group!important}
#invoice-preview-print .invoice-items-table tr{break-inside:avoid!important;page-break-inside:avoid!important}
#invoice-preview-print>div:nth-last-child(2){margin-top:8mm!important}
#invoice-preview-print>div:last-child{margin-top:10mm!important;padding-top:3mm!important;font-size:9pt!important}

#invoice-preview-print.invoice-template-corporate{font-family:Arial,Helvetica,sans-serif!important;color:#17243a!important;border-top:7px solid #173b63!important;padding-top:22px!important}
#invoice-preview-print.invoice-template-corporate .invoice-top{padding:0 0 16px!important;border-bottom:2px solid #173b63!important;margin-bottom:20px!important}
#invoice-preview-print.invoice-template-corporate .invoice-top>div:last-child>div:first-child{color:#173b63!important;font-size:30px!important;letter-spacing:1px!important}
#invoice-preview-print.invoice-template-corporate>div:nth-child(2){gap:22px!important;margin-bottom:20px!important}
#invoice-preview-print.invoice-template-corporate>div:nth-child(2)>section{border:1px solid #d5deea!important;border-radius:5px!important;padding:12px!important;background:#fbfcfe!important}
#invoice-preview-print.invoice-template-corporate>div:nth-child(2)>section>div:first-child{color:#173b63!important;border-bottom:2px solid #173b63!important;text-transform:uppercase!important;letter-spacing:.5px!important;padding-bottom:7px!important}
#invoice-preview-print.invoice-template-corporate .invoice-table-frame{border:1px solid #173b63!important;box-sizing:border-box!important;overflow:visible!important}
#invoice-preview-print.invoice-template-corporate .invoice-items-table{border:1px solid #173b63!important;border-collapse:collapse!important;border-spacing:0!important;width:100%!important;outline:1px solid #173b63!important;outline-offset:-1px!important}
#invoice-preview-print.invoice-template-corporate .invoice-items-table th{background:#173b63!important;color:#fff!important;border:1px solid #173b63!important;padding:9px 6px!important}
#invoice-preview-print.invoice-template-corporate .invoice-items-table td{border:1px solid #d5deea!important;padding:8px 6px!important}
#invoice-preview-print.invoice-template-corporate .invoice-items-table th:last-child,#invoice-preview-print.invoice-template-corporate .invoice-items-table td:last-child{border-right:1px solid #173b63!important}
#invoice-preview-print.invoice-template-corporate .invoice-items-table tbody tr:last-child td{border-bottom:1px solid #173b63!important}
#invoice-preview-print.invoice-template-corporate .invoice-items-table tbody tr:nth-child(even){background:#f5f8fc!important}
#invoice-preview-print .invoice-app-credit{border:0!important;color:#999!important;background:transparent!important;padding:0!important;margin-top:14px!important;font-size:8px!important;text-align:right!important}
#invoice-preview-print.invoice-template-corporate>div:nth-last-child(2)>div{border:1px solid #d5deea!important;border-radius:5px!important;padding:12px 14px!important;background:#fbfcfe!important;min-width:290px!important}
#invoice-preview-print.invoice-template-corporate>div:nth-last-child(2)>div>div:last-child{border-top:2px solid #173b63!important;color:#173b63!important;font-size:18px!important;padding-top:9px!important}
#invoice-preview-print.invoice-template-corporate>div:last-child{border-top:2px solid #173b63!important;color:#4b5c72!important;margin-top:22px!important;padding-top:12px!important}
@media print{#invoice-preview-print.invoice-template-corporate{border-top:2mm solid #173b63!important;padding-top:6mm!important}#invoice-preview-print.invoice-template-corporate .invoice-items-table th{background:#173b63!important;color:#fff!important;-webkit-print-color-adjust:exact;print-color-adjust:exact}#invoice-preview-print.invoice-template-corporate>div:nth-child(2)>section,#invoice-preview-print.invoice-template-corporate>div:nth-last-child(2)>div,#invoice-preview-print.invoice-template-corporate .invoice-items-table tbody tr:nth-child(even){-webkit-print-color-adjust:exact;print-color-adjust:exact}}
}`}</style>
  <div className="no-print" style={{display:"flex",justifyContent:"space-between",marginBottom:20}}>
   <button className="btn secondary" onClick={()=>setTab(current.isDraftPreview?"new":"invoices")}>{current.isDraftPreview?"← Înapoi la editare":"← Înapoi la facturi"}</button>
   <div style={{display:"flex",gap:8,flexWrap:"wrap",alignItems:"center"}}><label className="muted" style={{fontWeight:700}}>Model factură</label><select aria-label="Model factură" value={invoiceTemplate} onChange={e=>setInvoiceTemplate(e.target.value as "classic"|"corporate")} style={{padding:"9px 10px",border:"1px solid #cbd5e1",borderRadius:7,background:"#fff",color:"#172033"}}><option value="classic">Model 1 · Clasic</option><option value="corporate">Model 2 · Corporate</option></select>{current.isDraftPreview&&<button className="btn" onClick={issueInvoice}>Emite factura</button>}<button className="btn secondary" onClick={()=>window.print()}>Tipărește factura A4 / Salvează PDF</button></div>
  </div>
  {!current.isDraftPreview&&<section className="no-print panel" style={{marginBottom:18,border:"1px solid #d5c7a2"}}>
   <div style={{display:"flex",justifyContent:"space-between",gap:12,alignItems:"center",flexWrap:"wrap"}}>
    <div><h2 style={{margin:"0 0 5px"}}>RO e-Factura – pregătire XML</h2><p className="muted" style={{margin:0}}>Generează o previzualizare pentru verificare. Nu transmite nimic către ANAF.</p><p className="muted" style={{margin:"6px 0 0"}}>Termen de transmitere estimat: <b>{formatDate(addRomanianWorkingDays(current.data_document,5))}</b>. Verifică atent termenul în SPV dacă factura a fost emisă cu întârziere.</p></div>
    <div style={{display:"flex",gap:8,flexWrap:"wrap"}}>
     {!!current.id_incarcare_anaf&&!(current.id_descarcare_anaf&&String(current.status_anaf||"").toLowerCase()==="ok")&&<button className="btn secondary" disabled={anafPreviewBusy} onClick={checkAnafOutboundStatus}>{anafPreviewBusy?"Se verifică…":"Verifică statusul în SPV"}</button>}
     {!current.id_incarcare_anaf&&!current.xml_e_factura&&<button className="btn" disabled={anafPreviewBusy} onClick={previewInvoiceForAnaf}>{anafPreviewBusy?"Se generează…":"Generează XML pentru verificare"}</button>}
    </div>
   </div>
   {anafPreview&&<div style={{marginTop:14}}>
    <p><b>{anafPreview.invoiceId}</b> · {anafPreview.isB2C?"Persoană fizică – ruta B2C":"Firmă – ruta B2B"} · {anafPreview.lineCount} poziții · Total {money(Number(anafPreview.total))}</p>
    <div style={{padding:"12px 14px",borderRadius:8,border:"1px solid "+(anafPreview.validation?.valid?"#9ac9aa":"#e0b0a8"),background:anafPreview.validation?.valid?"#edf8f0":"#fff4f1",color:anafPreview.validation?.valid?"#175b31":"#8a2f20",margin:"10px 0"}}>
     <b>{anafPreview.validation?.valid?"Validare ANAF: REUȘITĂ":anafPreview.validation?.status==="rejected"?"Validare ANAF: RESPINSĂ":"Validare ANAF: NEFINALIZATĂ"}</b>
     {(anafPreview.validation?.messages||["Nu există un rezultat de validare."]).map((m:string,i:number)=><div key={i} style={{marginTop:5,fontSize:13}}>{m}</div>)}
     {anafPreview.validation?.traceId&&<div style={{marginTop:5,fontSize:12}}>Referință validare: {anafPreview.validation.traceId}</div>}
    </div>
    {(anafPreview.warnings||[]).map((w:string,i:number)=><p key={i} className="muted">{w}</p>)}
    <div style={{display:"flex",gap:8,flexWrap:"wrap"}}>
     <button className="btn secondary" onClick={()=>{const blob=new Blob([anafPreview.xml],{type:"application/xml;charset=utf-8"});const url=URL.createObjectURL(blob);const a=document.createElement("a");a.href=url;a.download="e-Factura-"+String(anafPreview.invoiceId).replace(/[^a-zA-Z0-9_-]/g,"-")+".xml";a.click();URL.revokeObjectURL(url)}}>Descarcă XML de verificare</button>
     {!current.id_incarcare_anaf&&anafPreview.validation?.valid&&<button className="btn" disabled={anafPreviewBusy} onClick={submitInvoiceToAnaf}>{anafPreviewBusy?"Se transmite…":"Trimite factura în SPV"}</button>}
     {!!current.id_incarcare_anaf&&!(current.id_descarcare_anaf&&String(current.status_anaf||"").toLowerCase()==="ok")&&<button className="btn" disabled={anafPreviewBusy} onClick={checkAnafOutboundStatus}>{anafPreviewBusy?"Se verifică…":"Verifică statusul în SPV"}</button>}
    </div>
    <details style={{marginTop:12}}><summary style={{cursor:"pointer",fontWeight:700}}>Vezi conținutul XML</summary><textarea readOnly value={anafPreview.xml} rows={16} style={{width:"100%",marginTop:8,fontFamily:"monospace",fontSize:11}}/></details>
   </div>}
  </section>}
  <div className="invoice-workspace" style={{display:"grid",gridTemplateColumns:"minmax(300px,0.82fr) minmax(600px,1.55fr)",gap:22,alignItems:"start"}}>
   <aside className="invoice-sidebar" style={{minWidth:0}}>
    <section className="no-print panel" style={{marginBottom:18}}><h2 style={{margin:"0 0 12px"}}>Detalii factură</h2>{!!current.id_descarcare_anaf&&String(current.status_anaf||"").toLowerCase()==="ok"&&<div style={{margin:"10px 0",padding:12,border:"1px solid #b7d9c2",borderRadius:8,background:"#eff9f1"}}><b style={{color:"#17663a"}}>Confirmată de ANAF</b><div className="muted" style={{fontSize:12,margin:"4px 0 8px"}}>Index descărcare: {current.id_descarcare_anaf}</div><div style={{display:"flex",gap:8,flexWrap:"wrap"}}><button className="btn" disabled={anafPreviewBusy} onClick={downloadAnafArchive}>{anafPreviewBusy?"Se descarcă…":"Descarcă arhiva oficială ANAF (XML + semnătură)"}</button>{!!current.xml_anaf_procesat&&<button className="btn secondary" onClick={previewOfficialAnafInvoice}>Vezi factura oficială</button>}</div>{!!current.xml_anaf_procesat&&<div style={{fontSize:12,color:"#17663a",marginTop:6}}>Arhiva este salvată în dosarul facturii.</div>}</div>}<div style={{fontWeight:800,fontSize:18}}>{current.serie} / {current.numar}</div><div className="muted" style={{marginTop:5}}>Data emiterii: {current.data_document}</div><div style={{marginTop:14,padding:"10px 12px",borderRadius:8,background:current.status_incasare==="achitata"?"#e9f7ef":"#fff5e5",color:current.status_incasare==="achitata"?"#17663a":"#8a5600",fontWeight:800}}>{current.isDraftPreview?"NEFINALIZATĂ":current.status_incasare==="achitata"?"ÎNCASATĂ":current.status_incasare==="partial"?"PLATĂ PARȚIALĂ":"NEÎNCASATĂ"}</div><div style={{marginTop:14,fontSize:13,lineHeight:1.6}}><b>Client</b><div>{current.client_denumire}</div><div className="muted">{current.client_adresa||"Adresă necompletată"}</div><div className="muted">CUI: {current.client_cui||"—"}</div></div><div style={{marginTop:14,borderTop:"1px solid #e5eaf0",paddingTop:12}}><div className="muted">Valoare factură</div><div style={{fontSize:20,fontWeight:800}}>{money(Number(current.total||0))}</div>{!current.isDraftPreview&&<><div className="muted" style={{marginTop:8}}>Încasat: {money(Number(current.total_incasat||0))}</div><div className="muted">Rest de plată: {money(Number(current.rest_de_plata??current.total??0))}</div></>}</div></section>
  {!current.isDraftPreview&&<div className="no-print panel" style={{marginBottom:18,border:"1px solid #b7d4c2"}}>
   <div style={{display:"flex",justifyContent:"space-between",gap:12,alignItems:"center",flexWrap:"wrap"}}>
    <div><h2 style={{margin:"0 0 6px"}}>Casă de marcat DATECS WP-50 MX</h2><div className="muted">Emite bonul cu pozițiile și totalul acestei facturi. Se acceptă numai numerar sau card.</div></div>
    <span style={{fontWeight:800,color:"#17663a"}}>Fisco local</span>
   </div>
   <div className="grid" style={{marginTop:12}}>
    <div className="field"><label>Modalitate de încasare pe bon</label><select value={fiscalPaymentMethod} onChange={e=>setFiscalPaymentMethod(e.target.value)}><option value="numerar">Numerar</option><option value="card">Card / POS</option></select></div>
    <div className="field"><label>Total factură</label><input value={money(Number(current.total||0))} readOnly/></div>
   </div>
   {!fiscalReceipt&&Number(current.rest_de_plata??current.total??0)>0.005&&<button className="btn" disabled={fiscalBusy} onClick={issueInvoiceFiscalReceipt}>{fiscalBusy?"Se transmite către DATECS…":Number(current.total_incasat||0)>0?"Emite bon fiscal pentru diferența rămasă":"Emite bon fiscal pentru această factură"}</button>}
   {fiscalReceipt&&<p className="success" role="status" style={{marginTop:10}}>{fiscalReceipt.startsWith("bon ")?"Bon fiscal emis: "+fiscalReceipt:"Există o încercare de emitere a bonului fiscal: "+fiscalReceipt+". Verifică Fisco înainte de a retrimite."}</p>}
   {fiscalMessage&&<p className={fiscalMessage.startsWith("Succes:")?"success":"muted"} role="status" style={{marginTop:10}}>{fiscalMessage}</p>}
   {!fiscalReceipt&&Number(current.rest_de_plata??current.total??0)<=0.005&&<p className="muted">Factura este achitată; nu mai există diferență de încasat pentru bon fiscal.</p>}
   <p className="muted" style={{marginTop:8}}>Fisco trebuie să ruleze pe același calculator, cu casa conectată. La prima conectare, aprobă accesul pentru domeniul factura.service-electric.ro în fereastra Fisco. Pentru neplătitor TVA se folosește grupa 5 (scutit / neplătitor TVA), conform configurării aparatului.</p>
  </div>}
  {!current.isDraftPreview&&<div className="no-print panel" style={{marginBottom:18,border:"1px solid #cdd9e8"}}>
   <div style={{display:"flex",justifyContent:"space-between",gap:16,flexWrap:"wrap",alignItems:"center"}}>
    <div><h2 style={{margin:"0 0 6px"}}>Încasare factură</h2><div className="muted">Total: {money(Number(current.total||0))} · Încasat: {money(Number(current.total_incasat||0))} · Rest: <b>{money(Number(current.rest_de_plata??current.total??0))}</b></div></div>
    <strong style={{color:Number(current.rest_de_plata??current.total??0)<=0?"#18723b":"#a15a00"}}>{current.status_incasare==="achitata"?"ACHITATĂ":current.status_incasare==="partial"?"PLATĂ PARȚIALĂ":"NEÎNCASATĂ"}</strong>
   </div>
   {Number(current.rest_de_plata??current.total??0)>0&&<div style={{marginTop:16}}>
    <div className="grid">
     <div className="field"><label>Data încasării</label><input type="date" value={collectionDate} onChange={e=>setCollectionDate(e.target.value)}/></div>
     <div className="field"><label>Sumă încasată (RON)</label><input type="number" min="0.01" max={Number(current.rest_de_plata??current.total??0)} step="0.01" value={collectionAmount} onChange={e=>setCollectionAmount(e.target.value)}/></div>
     <div className="field"><label>Modalitate</label><select value={collectionMethod} onChange={e=>setCollectionMethod(e.target.value)}><option value="numerar">Cash / Numerar</option><option value="card">Card / POS</option><option value="banca">OP – Ordin de plată (transfer bancar)</option></select></div>
     <div className="field"><label>Referință / număr document (opțional)</label><input value={collectionReference} onChange={e=>setCollectionReference(e.target.value)} placeholder="Nr. bon cash, bon POS sau OP"/></div>
    </div>
    <div className="field"><label>Observații (opțional)</label><input value={collectionNotes} onChange={e=>setCollectionNotes(e.target.value)}/></div>
    <button className="btn" disabled={collectionSaving} onClick={saveCollection}>{collectionSaving?"Se salvează…":"Înregistrează încasarea"}</button>
    <p className="muted" style={{marginTop:8}}>Alege metoda reală de plată: cash, card/POS sau OP. Încasările parțiale se păstrează separat, iar istoricul rămâne atașat facturii.</p>
   </div>}
   {(current.incasari||[]).length>0&&<div style={{marginTop:18}}><h3>Istoric încasări</h3><div className="scroll"><table className="table"><thead><tr><th>Data</th><th>Modalitate</th><th>Referință</th><th>Sumă</th></tr></thead><tbody>{current.incasari.map((p:any)=><tr key={p.id}><td>{p.data_incasarii}</td><td>{p.metoda==="numerar"?"Numerar":p.metoda==="card"?"Card / POS":"Transfer bancar"}</td><td>{p.referinta||"—"}</td><td>{money(Number(p.suma))}</td></tr>)}</tbody></table></div></div>}
  </div>}
   </aside>
   <section className="invoice-preview-column" style={{minWidth:0,background:"#e9edf2",padding:14,borderRadius:12,overflow:"auto"}}>
  <div id="invoice-preview-print" className={"invoice-print print-target"+(invoiceTemplate==="corporate"?" invoice-template-corporate":"")} style={{width:"100%",maxWidth:850,margin:"0 auto",padding:"26px 30px 30px",minHeight:900,background:"#fff",boxShadow:"0 2px 12px rgba(15,23,42,.14)",color:"#111",fontFamily:"Arial,Helvetica,sans-serif",fontSize:13}}>
   <div className="invoice-top" style={{display:"flex",justifyContent:"space-between",alignItems:"flex-start",gap:24,marginBottom:22,minHeight:0}}>
    <div style={{flex:"0 1 48%",display:"flex",justifyContent:"flex-start",alignItems:"flex-start",minWidth:0}}><img src="/service-electric-logo.svg" alt="SERVICE ELECTRIC by Cezar Gălățanu" style={{width:290,maxWidth:"100%",maxHeight:94,height:"auto",objectFit:"contain",display:"block"}}/></div>
    <div style={{flex:"1 1 52%",minWidth:0,textAlign:"right"}}>
     <div style={{fontSize:29,fontWeight:800,letterSpacing:.4,lineHeight:1.1}}>{current.tip_document==="avans"?"FACTURA DE AVANS":"FACTURA"}</div>
     <div style={{fontWeight:700,marginTop:8}}>Serie/Număr: {current.serie} / {current.numar}</div>
     <div style={{fontWeight:700,marginTop:5}}>Data emiterii: {current.data_document}</div>
     {current.data_scadenta&&<div style={{marginTop:5}}>Data scadență: {current.data_scadenta}</div>}
    </div>
   </div>
   {current.isDraftPreview&&<div className="invoice-draft-notice" style={{margin:"0 0 16px",padding:"10px 12px",border:"1px solid #b7791f",background:"#fff8e6",color:"#7a4b00",fontWeight:800,textAlign:"center",letterSpacing:.4}}>CIORNĂ · NEEMISĂ · NU ESTE FACTURĂ FISCALĂ</div>}
   <div style={{display:"grid",gridTemplateColumns:"1fr 1fr",gap:18,marginBottom:24}}>
    <section style={{minWidth:0}}>
     <div style={{borderBottom:"2px solid #36a6dc",padding:"0 0 7px",fontWeight:800,marginBottom:9,color:"#555"}}>Furnizor</div>
     <div style={{padding:"0 2px",lineHeight:1.55}}>
      <b>GĂLĂȚANU CEZAR ÎNTREPRINDERE INDIVIDUALĂ</b>
      <div>Adresă: Mandrești (Vlădeni), jud. Botoșani</div>
      <div>CUI: 43594993</div>
      <div>Reg. comerțului: F2021000025079</div>
      <div>Banca: Banca Transilvania</div>
      <div>Cont bancar: RO56BTRLRONCRT0587888101</div>
      <div>Telefon: 0733928730</div>
      <div>E-mail: office@service-electric.ro</div>
     </div>
    </section>
    <section style={{minWidth:0}}>
     <div style={{borderBottom:"2px solid #36a6dc",padding:"0 0 7px",fontWeight:800,marginBottom:9,color:"#555"}}>Client</div>
     <div style={{padding:"0 2px",lineHeight:1.55}}>
      <b>{current.client_denumire}</b>
      <div>Adresă: {current.client_adresa||"—"}</div>
      <div>Cod fiscal: {current.client_cui||"—"}</div>
      <div>Reg. comerțului: {current.client_nr_reg_com||"—"}</div>
      {current.client_email&&<div>E-mail: {current.client_email}</div>}
     </div>
    </section>
   </div>
   <div className="invoice-table-frame" style={{width:"100%",maxWidth:"100%",boxSizing:"border-box",borderRight:"1px solid #222",overflow:"hidden"}}><table className="invoice-items-table" style={{marginTop:8,width:"100%",maxWidth:"100%",tableLayout:"fixed",boxSizing:"border-box",border:"1px solid #222",borderRight:0,borderCollapse:"collapse"}}>
    <colgroup><col style={{width:"7%"}}/><col style={{width:"49%"}}/><col style={{width:"7%"}}/><col style={{width:"9%"}}/><col style={{width:"14%"}}/><col style={{width:"14%"}}/></colgroup>
    <thead><tr>
     <th style={{border:"1px solid #222",color:"#111",padding:"7px 4px",textAlign:"center",whiteSpace:"nowrap",fontSize:9,lineHeight:1.1}}>Nr. crt.</th>
     <th style={{border:"1px solid #222",color:"#111",padding:"8px 7px",textAlign:"left",fontSize:9}}>Denumirea produselor sau a serviciilor</th>
     <th style={{border:"1px solid #222",color:"#111",whiteSpace:"nowrap"}}>UM</th>
     <th style={{border:"1px solid #222",color:"#111",whiteSpace:"nowrap"}}>Cantitate</th>
     <th style={{border:"1px solid #222",color:"#111",whiteSpace:"nowrap"}}>Preț unitar</th>
     <th style={{border:"1px solid #222",color:"#111",whiteSpace:"nowrap"}}>Valoare</th>

    </tr></thead>
    <tbody>{(current.items||[]).map((x:any,i:number)=>{
      const net=Number(x.valoare_totala??(Number(x.cantitate||0)*Number(x.pret_unitar||0)));
      return <tr key={x.id||i}>
       <td style={{border:"1px solid #222",padding:"7px 3px",textAlign:"left",whiteSpace:"nowrap"}}>{i+1}</td>
       <td style={{border:"1px solid #222"}}><b>{x.denumire||x.descriere}</b>{x.descriere&&x.denumire&&<div style={{whiteSpace:"pre-line",marginTop:4,fontSize:11}}>{x.descriere}</div>}</td>
       <td style={{border:"1px solid #222",whiteSpace:"nowrap"}}>{x.unitate}</td>
       <td style={{border:"1px solid #222",whiteSpace:"nowrap"}}>{Number(x.cantitate||0).toLocaleString("ro-RO")}</td>
       <td style={{border:"1px solid #222",whiteSpace:"nowrap"}}>{money(Number(x.pret_unitar||0))}</td>
       <td style={{border:"1px solid #222",whiteSpace:"nowrap"}}>{money(net)}</td>
      </tr>
    })}{(current.regularizari_avans||[]).map((a:any,i:number)=><tr key={"avans-"+(a.id||a.factura_avans_id||i)}><td style={{border:"1px solid #222",padding:"7px 3px",textAlign:"left"}}>{(current.items||[]).length+i+1}</td><td style={{border:"1px solid #222",padding:7}}><b>Regularizare avans conform facturii {a.serie} {a.numar}</b></td><td style={{border:"1px solid #222"}}>—</td><td style={{border:"1px solid #222"}}>1</td><td style={{border:"1px solid #222",whiteSpace:"nowrap"}}>-{money(Number(a.suma||0))}</td><td style={{border:"1px solid #222",borderRight:"1px solid #222",whiteSpace:"nowrap"}}>-{money(Number(a.suma||0))}</td></tr>)}</tbody>
   </table></div>
   <div style={{display:"flex",justifyContent:"flex-end",marginTop:18}}>
    <div style={{minWidth:270,lineHeight:1.8}}>
     <div style={{display:"flex",justifyContent:"space-between",gap:20}}><span>Valoare produse și servicii</span><b>{money(Number(current.total_brut??current.total_fara_tva??current.total??0))}</b></div>{Number(current.total_avans_regularizat||0)>0&&<div style={{display:"flex",justifyContent:"space-between",gap:20}}><span>Avans regularizat</span><b>-{money(Number(current.total_avans_regularizat))}</b></div>}
     <div style={{borderTop:"1px solid #222",marginTop:6,paddingTop:7,display:"flex",justifyContent:"space-between",gap:20,fontSize:17,fontWeight:800}}><span>TOTAL DE PLATĂ</span><span>{money(Number(current.total))}</span></div>
    </div>
   </div>
   <div style={{borderTop:"1px solid #36a6dc",marginTop:24,paddingTop:10,fontSize:11,lineHeight:1.5,color:"#444"}}>
    <div>Factura circulă fără semnătură și ștampilă, conform prevederilor Codului fiscal.</div>
    {current.observatii&&<div style={{marginTop:12,border:"1px solid #999",padding:8}}>Observații: {current.observatii}</div>}
   </div>
   {!current.isDraftPreview&&<div className="invoice-app-credit" style={{marginTop:14,paddingTop:0,borderTop:0,textAlign:"right",fontSize:8,color:"#999",letterSpacing:.2}}>Factură emisă cu <b style={{fontWeight:600,color:"#666"}}>SE Facturare</b> | service-electric.ro</div>}
  </div>   </section>
  </div>
 </div>}
 <footer className="muted no-print" style={{marginTop:24}}>Datele sunt salvate în baza de date. Emiterea PDF se face prin funcția Tipărește / Salvează PDF.</footer></main>
}
