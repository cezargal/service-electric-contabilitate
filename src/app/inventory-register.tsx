"use client";

import { useEffect, useMemo, useState } from "react";
import { supabase } from "@/lib/supabase";

type ObjectItem = {
 id:number; product_name:string; product_code?:string|null; measuring_unit?:string|null; quantity:number; unit_cost:number;
 purchase_date:string; inventory_number?:string|null; serial_number?:string|null; status:"in_stoc"|"in_folosinta"|"scos_din_uz"|"casat";
 date_put_into_use?:string|null; assigned_to?:string|null; location?:string|null; date_retired?:string|null; notes?:string|null;
 supplier_name?:string|null; supplier_cif?:string|null; invoice_number?:string|null; invoice_series?:string|null; invoice_date?:string|null;
};
type StockReceipt = {
 id:number; product_name:string; product_code?:string|null; measuring_unit?:string|null; quantity:number; unit_cost:number;
 purchase_date:string; location?:string|null; categorie:"material"|"consumabil"; invoice_number?:string|null; invoice_series?:string|null; supplier_name?:string|null;
};
type StockProduct = {id:number;denumire:string;cod?:string|null;stoc:number;stoc_minim:number;activ:boolean};
type Props = { sourceInvoice:any; onSourceConsumed:()=>void };
const today=()=>{const parts=new Intl.DateTimeFormat("en-GB",{timeZone:"Europe/Bucharest",year:"numeric",month:"2-digit",day:"2-digit"}).formatToParts(new Date());const part=(type:string)=>parts.find(x=>x.type===type)?.value||"";return part("year")+"-"+part("month")+"-"+part("day")};
const money=(n:number)=>new Intl.NumberFormat("ro-RO",{style:"currency",currency:"RON"}).format(n||0);
const amount=(value:any)=>{const n=Number(String(value??"0").trim().replace(",", "."));return Number.isFinite(n)?n:0};
function grossUnitCost(line:any,invoice:any){const qty=amount(line?.quantity);const netLine=amount(line?.line_total??line?.lineTotal);const tax=amount(line?.tax_amount??line?.taxAmount);const rawRate=line?.tax_percent??line?.taxPercent;const percent=amount(rawRate);const subtotal=amount(invoice?.subtotal);const invoiceTax=amount(invoice?.tax_total??invoice?.vatTotal)||Math.max(0,amount(invoice?.invoice_total??invoice?.total)-subtotal);const hasLineRate=rawRate!==null&&rawRate!==undefined&&String(rawRate).trim()!=="";const effectiveRate=hasLineRate?percent:(subtotal>0&&invoiceTax>0?invoiceTax/subtotal*100:0);if(qty>0&&netLine>0){if(tax>0)return Math.round(((netLine+tax)/qty)*100)/100;if(effectiveRate>0)return Math.round((netLine*(1+effectiveRate/100)/qty)*100)/100;return Math.round((netLine/qty)*100)/100;}const unit=amount(line?.unit_price??line?.unitPrice);return Math.round((unit*(1+effectiveRate/100))*100)/100;}
const cleanCsv=(v:any)=>{const s=String(v??"");return /^[=+@\-]/.test(s)?"'"+s:s};
const csvCell=(v:any)=>'"'+cleanCsv(v).replace(/"/g,'""')+'"';

export default function InventoryRegister({sourceInvoice,onSourceConsumed}:Props){
 const [objects,setObjects]=useState<ObjectItem[]>([]);
 const [stockReceipts,setStockReceipts]=useState<StockReceipt[]>([]);
 const [stockProducts,setStockProducts]=useState<StockProduct[]>([]),[stockSearch,setStockSearch]=useState("");
 const [loading,setLoading]=useState(false),[saving,setSaving]=useState(false),[error,setError]=useState(""),[notice,setNotice]=useState("");
 const [year,setYear]=useState(String(new Date().getFullYear()));
 const [receiptLines,setReceiptLines]=useState<any[]>([]),[purchaseDate,setPurchaseDate]=useState("");
 const [inventoryNumber,setInventoryNumber]=useState(""),[serialNumber,setSerialNumber]=useState(""),[status,setStatus]=useState<ObjectItem["status"]>("in_stoc");
 const [useDate,setUseDate]=useState(""),[assignedTo,setAssignedTo]=useState(""),[location,setLocation]=useState(""),[notes,setNotes]=useState("");
 const [editingId,setEditingId]=useState<number|null>(null),[editStatus,setEditStatus]=useState<ObjectItem["status"]>("in_stoc"),[editUseDate,setEditUseDate]=useState(""),[editAssignedTo,setEditAssignedTo]=useState(""),[editLocation,setEditLocation]=useState(""),[editRetiredDate,setEditRetiredDate]=useState("");
 const invoice=sourceInvoice?.invoice||{},doc=sourceInvoice?.doc||{},lines=Array.isArray(invoice.lines)?invoice.lines:[];
 const sourceKey=String(sourceInvoice?.id||"");
 useEffect(()=>{load();},[]);
 useEffect(()=>{
  if(!sourceKey)return;
  setReceiptLines(lines.map((line:any,index:number)=>({index,selected:true,recordType:"stoc",category:"material",quantity:String(line.quantity||1),unitCost:String(grossUnitCost(line,invoice)),productName:String(line.description||"Produs fără denumire"),productCode:line.product_code||line.itemCode||line.item_code||line.code||"",unit:line.unit||"—"})));
  setPurchaseDate(String(invoice.invoice_date||today()).slice(0,10));
  setInventoryNumber("");setSerialNumber("");setStatus("in_stoc");setUseDate("");setAssignedTo("");setLocation("");setNotes("");
 },[sourceKey]);
 async function load(){
  setLoading(true);setError("");
  const [{data:objectRows,error:objectError},{data:stockRows,error:stockError},{data:productRows,error:productError}]=await Promise.all([
   supabase.from("obiecte_inventar").select("*").order("purchase_date",{ascending:false}).order("id",{ascending:false}),
   supabase.from("receptii_stoc").select("*").order("purchase_date",{ascending:false}).order("id",{ascending:false}),
   supabase.from("produse_catalog").select("id,denumire,cod,stoc,stoc_minim,activ").eq("activ",true).order("denumire")
  ]);
  if(objectError||stockError||productError)setError((objectError||stockError||productError)?.message||"Nu s-au putut încărca evidențele.");
  else{setObjects(objectRows||[]);setStockReceipts(stockRows||[]);setStockProducts(productRows||[])}
  setLoading(false);
 }
 const yearObjects=useMemo(()=>{const end=String(year)+"-12-31";return objects.filter(x=>x.purchase_date<=end&&(!x.date_retired||x.date_retired>end));},[objects,year]);
 const yearStockReceipts=useMemo(()=>stockReceipts.filter(x=>x.purchase_date<=String(year)+"-12-31"),[stockReceipts,year]);
 const stockTotals=stockProducts;
 const filteredStockProducts=useMemo<StockProduct[]>(()=>{const query=stockSearch.trim().toLocaleLowerCase("ro");if(!query)return stockTotals;return stockTotals.filter((x:StockProduct)=>`${x.denumire} ${x.cod||""}`.toLocaleLowerCase("ro").includes(query))},[stockTotals,stockSearch]);
 async function addFromInvoice(event:any){
  event.preventDefault();setError("");setNotice("");
  const selected=receiptLines.filter((line:any)=>line.selected);
  if(!sourceInvoice||!selected.length){setError("Selectează cel puțin un produs de recepționat.");return}
  for(const line of selected){
   const qty=Number(line.quantity),cost=Number(line.unitCost);
   if(!Number.isFinite(qty)||qty<=0||!Number.isFinite(cost)||cost<0){setError("Verifică toate cantitățile și costurile. Valorile trebuie să fie pozitive.");return}
  }
  setSaving(true);
  let success=0;const successIndices:number[]=[];const failures:string[]=[];
  try{
   for(const line of selected){
    const common={invoice_series:invoice.invoice_series||null,invoice_number:invoice.invoice_number||null,invoice_date:invoice.invoice_date||null,supplier_name:invoice.supplier_name||doc.supplier_name||"Furnizor SPV",supplier_cif:invoice.supplier_cif||doc.sender_cif||null,product_name:line.productName,product_code:line.productCode||null,measuring_unit:line.unit||null,quantity:Number(line.quantity),unit_cost:Number(line.unitCost),purchase_date:purchaseDate||invoice.invoice_date||today()};
    try{
     if(line.recordType==="obiect"){
      const {data:{user}}=await supabase.auth.getUser();
      const {error}=await supabase.from("obiecte_inventar").insert({cui_entitate:"43594993",anaf_message_id:sourceKey,anaf_cif:String(doc.cif||"43594993"),...common,created_by:user?.id||null,inventory_number:null,serial_number:null,status:"in_stoc",date_put_into_use:null,assigned_to:null,location:location.trim()||null,notes:notes.trim()||null});
      if(error)throw error;
     }else{
      const {error}=await supabase.rpc("app_register_supplier_stock_receipt",{p_anaf_cif:String(doc.cif||"43594993"),p_anaf_message_id:sourceKey,p_line_index:line.index,p_invoice_series:common.invoice_series,p_invoice_number:common.invoice_number,p_invoice_date:common.invoice_date,p_supplier_name:common.supplier_name,p_supplier_cif:common.supplier_cif,p_product_name:common.product_name,p_product_code:common.product_code,p_measuring_unit:common.measuring_unit,p_category:line.category,p_quantity:common.quantity,p_unit_cost:common.unit_cost,p_purchase_date:common.purchase_date,p_location:location.trim()||null,p_notes:notes.trim()||null});
      if(error)throw error;
     }
     success++;successIndices.push(line.index);
    }catch(e:any){failures.push(line.productName+": "+(e.message||"eroare la salvare"));}
   }
   if(successIndices.length)setReceiptLines((rows:any[])=>rows.map((x:any)=>successIndices.includes(x.index)?{...x,selected:false}:x));
   await load();
   if(failures.length){setNotice("Recepționate: "+success+" din "+selected.length+".");setError("Poziții care nu au fost recepționate: "+failures.join(" | "));}
   else{setNotice("Recepție finalizată: "+success+" poziții din factura "+(invoice.invoice_number||"SPV")+".");onSourceConsumed();}
  }catch(e:any){setError(e.message||"Recepția nu a putut fi finalizată.");}
  finally{setSaving(false)}
 }
 function downloadCsv(name:string,header:string[],rows:any[][]){
  const csv="\uFEFF"+[header,...rows].map(row=>row.map(csvCell).join(";")).join("\r\n");
  const url=URL.createObjectURL(new Blob([csv],{type:"text/csv;charset=utf-8"}));const a=document.createElement("a");a.href=url;a.download=name;a.click();URL.revokeObjectURL(url);
 }
 function exportObjects(){downloadCsv("obiecte-inventar-"+year+".csv",["Denumire","Cod produs","Cantitate","UM","Valoare unitara","Data achizitiei","Furnizor","CUI furnizor","Factura","Nr inventar","Serie produs","Stare","Data folosinta","Responsabil","Locatie","Data scoatere","Observatii"],yearObjects.map(x=>[x.product_name,x.product_code,x.quantity,x.measuring_unit,x.unit_cost,x.purchase_date,x.supplier_name,x.supplier_cif,[x.invoice_series,x.invoice_number].filter(Boolean).join(" "),x.inventory_number,x.serial_number,statusLabel(x.status),x.date_put_into_use,x.assigned_to,x.location,x.date_retired,x.notes]))}
 function exportStock(){downloadCsv("receptii-stoc-"+year+".csv",["Denumire","Cod","Categorie","Cantitate","UM","Cost unitar","Data","Furnizor","Factura","Gestiune"],stockReceipts.filter(x=>x.purchase_date<=year+"-12-31").map(x=>[x.product_name,x.product_code,x.categorie==="consumabil"?"Consumabil":"Material / piesă",x.quantity,x.measuring_unit,x.unit_cost,x.purchase_date,x.supplier_name,[x.invoice_series,x.invoice_number].filter(Boolean).join(" "),x.location]))}
 async function saveEdit(item:ObjectItem){
  setError("");if(editStatus==="in_folosinta"&&!editUseDate){setError("Completează data dării în folosință.");return}
  const patch={status:editStatus,date_put_into_use:editStatus==="in_folosinta"?editUseDate||null:item.date_put_into_use||null,assigned_to:editAssignedTo.trim()||null,location:editLocation.trim()||null,date_retired:["scos_din_uz","casat"].includes(editStatus)?editRetiredDate||today():null,updated_at:new Date().toISOString()};
  const {error}=await supabase.from("obiecte_inventar").update(patch).eq("id",item.id);if(error){setError(error.message);return}
  setEditingId(null);await load();setNotice("Evidența obiectului a fost actualizată.");
 }
 function beginEdit(x:ObjectItem){setEditingId(x.id);setEditStatus(x.status);setEditUseDate(x.date_put_into_use||today());setEditAssignedTo(x.assigned_to||"");setEditLocation(x.location||"");setEditRetiredDate(x.date_retired||today())}
 function statusLabel(value:string){return value==="in_stoc"?"În stoc":value==="in_folosinta"?"În folosință":value==="scos_din_uz"?"Scos din uz":"Casat"}
 return <section className="panel">
  <div className="no-print" style={{display:"flex",justifyContent:"space-between",alignItems:"center",gap:12,flexWrap:"wrap"}}><div><h1>Stocuri și obiecte de inventar</h1><p className="muted">Recepționează produsele facturate direct în aplicație, fără un program extern.</p></div><div style={{display:"flex",gap:8}}><label className="field" style={{margin:0}}>Anul evidenței<input type="number" min="2000" max="2100" value={year} onChange={e=>setYear(e.target.value)}/></label><button className="btn secondary" onClick={()=>window.print()}>Tipărește registrul</button><button className="btn secondary" onClick={exportStock} disabled={!stockReceipts.length}>Export stoc CSV</button><button className="btn secondary" onClick={exportObjects} disabled={!yearObjects.length}>Export obiecte CSV</button><button className="btn secondary" onClick={load} disabled={loading}>{loading?"Se încarcă…":"Reîncarcă"}</button></div></div>
  {sourceInvoice&&<div className="panel no-print" style={{marginTop:16,background:"#f4f8ff",border:"1px solid #cbdaf0"}}>
   <h2>Recepție integrală din factura SPV</h2><p className="muted">Factura: {invoice.invoice_number||"—"} · {invoice.supplier_name||doc.supplier_name||"Furnizor SPV"} · {invoice.invoice_date||"—"}</p>
   <p className="muted">Toate pozițiile sunt selectate inițial. Debifează ce nu intră în stoc sau schimbă categoria și cantitatea înainte de confirmare.</p>
   <form onSubmit={addFromInvoice}>
    <div className="scroll"><table className="table"><thead><tr><th>Recepție</th><th>Produs / cod</th><th>Cantitate</th><th>UM</th><th>Cost unitar cu TVA (lei)</th><th>Tip</th></tr></thead><tbody>
     {receiptLines.map((line:any,index:number)=><tr key={line.index}>
      <td><input type="checkbox" checked={line.selected} onChange={e=>setReceiptLines((rows:any[])=>rows.map((x:any)=>x.index===line.index?{...x,selected:e.target.checked}:x))}/></td>
      <td><b>{line.productName}</b>{line.productCode&&<div className="muted">{line.productCode}</div>}</td>
      <td><input aria-label={"Cantitate "+line.productName} type="number" min="0.001" step="0.001" value={line.quantity} onChange={e=>setReceiptLines((rows:any[])=>rows.map((x:any)=>x.index===line.index?{...x,quantity:e.target.value}:x))} style={{width:95}}/></td>
      <td>{line.unit}</td>
      <td><input aria-label={"Cost unitar "+line.productName} type="number" min="0" step="0.01" value={line.unitCost} onChange={e=>setReceiptLines((rows:any[])=>rows.map((x:any)=>x.index===line.index?{...x,unitCost:e.target.value}:x))} style={{width:120}}/></td>
      <td><select value={line.recordType==="obiect"?"obiect":line.category} onChange={e=>setReceiptLines((rows:any[])=>rows.map((x:any)=>x.index===line.index?{...x,recordType:e.target.value==="obiect"?"obiect":"stoc",category:e.target.value==="obiect"?"material":e.target.value}:x))}><option value="material">Material / piesă</option><option value="consumabil">Consumabil</option><option value="obiect">Obiect inventar</option></select></td>
     </tr>)}
     {!receiptLines.length&&<tr><td colSpan={6}>Factura nu conține poziții lizibile.</td></tr>}
    </tbody></table></div>
    <div className="grid" style={{marginTop:12}}><div className="field"><label>Data recepției</label><input type="date" value={purchaseDate} onChange={e=>setPurchaseDate(e.target.value)}/></div><div className="field"><label>Gestiune / locație</label><input value={location} onChange={e=>setLocation(e.target.value)} placeholder="Magazia SERVICE ELECTRIC"/></div><div className="field"><label>Observații</label><input value={notes} onChange={e=>setNotes(e.target.value)}/></div></div>
    <div style={{display:"flex",gap:8,flexWrap:"wrap",alignItems:"center",marginTop:12}}><b>{receiptLines.filter((x:any)=>x.selected).length} poziții selectate</b><button className="btn" disabled={saving||!receiptLines.some((x:any)=>x.selected)}>{saving?"Se înregistrează recepția…":"Confirmă recepția tuturor produselor"}</button><button type="button" className="btn secondary" onClick={onSourceConsumed}>Închide</button></div>
   </form>
  </div>}
  {error&&<p className="error no-print">{error}</p>}{notice&&<p className="muted">{notice}</p>}
  <div className="print-target inventory-register-print">
   <div className="inventory-print-heading"><p><b>GĂLĂȚANU CEZAR ÎNTREPRINDERE INDIVIDUALĂ</b> · CUI 43594993 · Mândrești (Vlădeni), jud. Botoșani</p><h1>Stocuri și obiecte de inventar</h1><p>Situația la data tipăririi · obiecte pentru anul {year}</p></div>
  <div style={{marginTop:18}}><h2>Catalog și stoc curent · aplicația de deranjamente</h2><p className="muted no-print">Recepțiile actualizează direct cantitatea disponibilă în catalogul comun folosit la fișele de intervenție. Ieșirile din fișele nu sunt încă legate automat de acest registru.</p><div className="field no-print" style={{maxWidth:520,marginBottom:10}}><label htmlFor="stock-catalog-search">Caută produs</label><input id="stock-catalog-search" type="search" value={stockSearch} onChange={e=>setStockSearch(e.target.value)} placeholder="Denumire sau cod produs" aria-label="Caută în catalog după denumire sau cod"/><span className="muted">{filteredStockProducts.length} din {stockTotals.length} produse</span></div><div className="scroll"><table className="table"><thead><tr><th>Produs</th><th>Cod</th><th>Stoc</th><th>Stoc minim</th></tr></thead><tbody>{filteredStockProducts.map(x=><tr key={x.id}><td><b>{x.denumire}</b></td><td>{x.cod||"—"}</td><td>{x.stoc}</td><td>{x.stoc_minim}</td></tr>)}{!filteredStockProducts.length&&<tr><td colSpan={4} className="muted">{stockTotals.length?"Nu am găsit produse pentru căutarea aceasta.":"Nu sunt produse în catalogul activ."}</td></tr>}</tbody></table></div></div><div style={{marginTop:18}}><h2>Recepții din facturi SPV</h2><div className="scroll"><table className="table"><thead><tr><th>Produs</th><th>Factură / furnizor</th><th>Data</th><th>Categorie</th><th>Cantitate</th><th>Preț unitar</th></tr></thead><tbody>{yearStockReceipts.map(x=><tr key={x.id}><td>{x.product_name}</td><td>{[x.invoice_series,x.invoice_number].filter(Boolean).join(" ")||"—"}<div className="muted">{x.supplier_name||"Furnizor"}</div></td><td>{x.purchase_date}</td><td>{x.categorie==="consumabil"?"Consumabil":"Material / piesă"}</td><td>{x.quantity} {x.measuring_unit||""}</td><td>{money(Number(x.unit_cost))}</td></tr>)}{!yearStockReceipts.length&&<tr><td colSpan={6} className="muted">Nu există recepții până la 31 decembrie {year}.</td></tr>}</tbody></table></div></div>
  <div style={{marginTop:18}}><h2>Obiecte de inventar · {year}</h2><p className="muted">Afișează intrările cumpărate până la 31 decembrie și neieșite din evidență până la acea dată. Verifică fizic cantitățile la inventariere.</p><div className="scroll"><table className="table"><thead><tr><th>Obiect</th><th>Factură / furnizor</th><th>Achiziție</th><th>Cant.</th><th>Cost unitar</th><th>Nr. inventar / serie</th><th>Stare</th><th>Responsabil / locație</th><th className="no-print"></th></tr></thead><tbody>
   {yearObjects.map(x=><tr key={x.id}><td><b>{x.product_name}</b><div className="muted">{x.product_code||"—"}</div></td><td>{[x.invoice_series,x.invoice_number].filter(Boolean).join(" ")||"—"}<div className="muted">{x.supplier_name||"Furnizor"}</div></td><td>{x.purchase_date}</td><td>{x.quantity} {x.measuring_unit||""}</td><td>{money(Number(x.unit_cost))}</td><td>{x.inventory_number||"—"}<div className="muted">{x.serial_number||""}</div></td><td>{statusLabel(x.status)}{x.date_put_into_use&&<div className="muted">din {x.date_put_into_use}</div>}</td><td>{x.assigned_to||"—"}<div className="muted">{x.location||""}</div></td><td className="no-print"><button className="btn secondary" onClick={()=>beginEdit(x)}>Modifică stare</button></td></tr>)}
   {!yearObjects.length&&<tr><td colSpan={9} className="muted">Nu există obiecte în evidență pentru acest an.</td></tr>}
  </tbody></table></div></div>
  </div>
  {editingId&&<div style={{position:"fixed",inset:0,zIndex:1200,background:"rgba(7,26,56,.48)",padding:16,display:"grid",placeItems:"center"}}><div role="dialog" aria-modal="true" className="panel" style={{width:"min(600px,100%)",margin:0}}><h2>Actualizează obiectul</h2><div className="grid"><div className="field"><label>Stare</label><select value={editStatus} onChange={e=>setEditStatus(e.target.value as ObjectItem["status"])}><option value="in_stoc">În stoc</option><option value="in_folosinta">În folosință</option><option value="scos_din_uz">Scos din uz</option><option value="casat">Casat</option></select></div>{editStatus==="in_folosinta"&&<div className="field"><label>Data dării în folosință</label><input type="date" value={editUseDate} onChange={e=>setEditUseDate(e.target.value)}/></div>}<div className="field"><label>Responsabil</label><input value={editAssignedTo} onChange={e=>setEditAssignedTo(e.target.value)}/></div><div className="field"><label>Locație</label><input value={editLocation} onChange={e=>setEditLocation(e.target.value)}/></div>{["scos_din_uz","casat"].includes(editStatus)&&<div className="field"><label>Data scoaterii</label><input type="date" value={editRetiredDate} onChange={e=>setEditRetiredDate(e.target.value)}/></div>}</div><button className="btn" onClick={()=>{const item=objects.find(i=>i.id===editingId);if(item)saveEdit(item)}}>Salvează</button><button className="btn secondary" style={{marginLeft:8}} onClick={()=>setEditingId(null)}>Anulează</button></div></div>}
 </section>;
}
