"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { supabase } from "@/lib/supabase";

type Product = { id: number; denumire: string; cod: string | null; pret_unitar: number | null; stoc: number; activ: boolean };
type Line = { produs_id: string; cantitate: string };
type Voucher = { id: number; numar: string; data_bon: string; destinatie: string; primit_de: string | null; total: number; status: "emis" | "anulat"; source_anaf_message_id: string | null; source_anaf_cif: string | null; };
type Receipt = { anaf_message_id:string; anaf_cif:string; invoice_number:string|null; invoice_series:string|null; invoice_date:string|null; supplier_name:string|null; product_id:number; product_name:string; product_code:string|null; measuring_unit:string|null; quantity:number; unit_cost:number };

const today = () => new Date().toLocaleDateString("en-CA");
const responsabilImplicit = "Gălățanu Cezar";
const money = (value: number) => new Intl.NumberFormat("ro-RO", { style: "currency", currency: "RON" }).format(value);
const esc = (value: unknown) => String(value ?? "").replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]!));

export default function ConsumptionVoucher() {
  const [products, setProducts] = useState<Product[]>([]);
  const [vouchers, setVouchers] = useState<Voucher[]>([]);
  const [receipts,setReceipts]=useState<Receipt[]>([]);
  const [sourceKey,setSourceKey]=useState("");
  const [sourceLoading,setSourceLoading]=useState(false);
  const [lines, setLines] = useState<Line[]>([{ produs_id: "", cantitate: "1" }]);
  const [dataBon, setDataBon] = useState(today);
  const [destinatie, setDestinatie] = useState("");
  const [responsabil, setResponsabil] = useState(responsabilImplicit);
  const [observatii, setObservatii] = useState("");
  const [busy, setBusy] = useState(false);
  const [loading, setLoading] = useState(true);
  const [message, setMessage] = useState("");
  const [editingVoucherId, setEditingVoucherId] = useState<number | null>(null);
  const [editingVoucherNumber, setEditingVoucherNumber] = useState("");

  const loadData = useCallback(async () => {
    setLoading(true);
    const [p, v, r] = await Promise.all([
      supabase.from("produse_catalog").select("id,denumire,cod,pret_unitar,stoc,activ").eq("activ", true).order("denumire"),
      supabase.from("bonuri_consum").select("id,numar,data_bon,destinatie,primit_de,total,status,source_anaf_message_id,source_anaf_cif").order("created_at", { ascending: false }).limit(50),
      supabase.from("receptii_stoc").select("anaf_message_id,anaf_cif,invoice_number,invoice_series,invoice_date,supplier_name,product_id,product_name,product_code,measuring_unit,quantity,unit_cost").order("purchase_date",{ascending:false}),
    ]);
    if (p.error) setMessage("Nu am putut încărca produsele și stocurile: " + p.error.message);
    else setProducts((p.data || []) as Product[]);
    if (v.error) setMessage("Nu am putut încărca bonurile emise: " + v.error.message);
    else setVouchers((v.data || []) as Voucher[]);
    if(r.error)setMessage("Nu am putut încărca facturile recepționate: "+r.error.message);else setReceipts((r.data||[]) as Receipt[]);
    setLoading(false);
  }, []);

  useEffect(() => { void loadData(); }, [loadData]);

  const selectedLines = lines.map(line => {
    const product = products.find(p => String(p.id) === line.produs_id);
    const qty = Number(line.cantitate);
    return { ...line, product, qty, value: product ? qty * Number(product.pret_unitar || 0) : 0 };
  });
  const total = selectedLines.reduce((sum, line) => sum + (Number.isFinite(line.value) ? line.value : 0), 0);
  const sourceInvoices=useMemo(()=>{const map=new Map<string,Receipt>();for(const r of receipts){const key=r.anaf_cif+"|"+r.anaf_message_id;if(!map.has(key))map.set(key,r)}return Array.from(map.entries()).map(([key,r])=>({key,label:[r.invoice_series,r.invoice_number].filter(Boolean).join(" ")||"Factura SPV" ,supplier:r.supplier_name||"Furnizor",date:r.invoice_date||""}))},[receipts]);
  const eligibleProducts = sourceKey ? products.filter(p => receipts.some(r => r.product_id === p.id && `${r.anaf_cif}|${r.anaf_message_id}` === sourceKey)) : products;
  const selectSourceInvoice=async(key:string)=>{setSourceKey(key);if(!key){setLines([{produs_id:"",cantitate:"1"}]);return}setSourceLoading(true);setMessage("");const [cif,messageId]=key.split("|");const matching=receipts.filter(r=>r.anaf_cif===cif&&r.anaf_message_id===messageId);const {data:headers,error:headerError}=await supabase.from("bonuri_consum").select("id").eq("source_anaf_cif",cif).eq("source_anaf_message_id",messageId).neq("status","anulat");if(headerError){setMessage("Nu am putut verifica consumurile anterioare: "+headerError.message);setSourceLoading(false);return}const ids=(headers||[]).map((x:any)=>x.id);let used=new Map<number,number>();if(ids.length){const {data:positions,error:posError}=await supabase.from("bonuri_consum_pozitii").select("produs_id,cantitate").in("bon_consum_id",ids);if(posError){setMessage("Nu am putut verifica produsele deja consumate: "+posError.message);setSourceLoading(false);return}for(const p of positions||[])used.set(Number(p.produs_id),(used.get(Number(p.produs_id))||0)+Number(p.cantitate))}const grouped=new Map<number,{qty:number;cost:number}>();for(const r of matching){const g=grouped.get(r.product_id)||{qty:0,cost:Number(r.unit_cost||0)};g.qty+=Number(r.quantity||0);g.cost=Number(r.unit_cost||g.cost);grouped.set(r.product_id,g)}const next=Array.from(grouped.entries()).map(([id,g])=>({produs_id:String(id),cantitate:String(Math.max(0,g.qty-(used.get(id)||0))),product:products.find(p=>p.id===id)})).filter(x=>Number(x.cantitate)>0);setLines(next.length?next.map(x=>({produs_id:x.produs_id,cantitate:x.cantitate})):[]);if(!next.length)setMessage("Toate cantitățile recepționate din această factură au fost deja consumate.");setSourceLoading(false)};

  const printVoucher = async (voucher: Voucher) => {
    const win = window.open("", "_blank");
    if (!win) { setMessage("Permite ferestrele pop-up pentru a imprima bonul."); return; }
    const [header, rows] = await Promise.all([
      supabase.from("bonuri_consum").select("*").eq("id", voucher.id).single(),
      supabase.from("bonuri_consum_pozitii").select("*").eq("bon_consum_id", voucher.id).order("id"),
    ]);
    if (header.error || rows.error) { win.close(); setMessage("Nu am putut încărca bonul pentru imprimare."); return; }
    const h = header.data as Record<string, unknown>;
    const items = (rows.data || []) as Record<string, unknown>[];
    win.document.write(`<!doctype html><html lang="ro"><meta charset="utf-8"><title>Bon de consum ${esc(h.numar)}</title>
      <style>
      @page{size:A4 portrait;margin:12mm}
      *{box-sizing:border-box}
      body{font:11px Arial,Helvetica,sans-serif;color:#111;margin:0}
      header{display:flex;justify-content:space-between;align-items:flex-start;border-bottom:2px solid #173b63;padding:0 0 9px;margin-bottom:10px}
      .company{font-size:11px;line-height:1.45}.company strong{font-size:14px;letter-spacing:.3px}
      .doc{text-align:right}.doc h1{font-size:22px;margin:0 0 4px;letter-spacing:.5px}.doc div{line-height:1.5}
      .identity{display:grid;grid-template-columns:1fr 1fr;gap:14px;margin:10px 0}
      .field{border:1px solid #777;padding:7px 9px;min-height:44px;line-height:1.55}
      .field b{display:block;font-size:10px;text-transform:uppercase;margin-bottom:2px;color:#333}
      .field span{font-size:11px}
      table{width:100%;border-collapse:collapse;margin-top:10px;table-layout:fixed}
      th,td{border:1px solid #555;padding:6px 5px;text-align:left;vertical-align:middle}
      th{background:#edf1f5;font-size:10px;text-align:center}
      td{font-size:10.5px}
      th:nth-child(1),td:nth-child(1){width:6%;text-align:center}
      th:nth-child(2),td:nth-child(2){width:34%}
      th:nth-child(3),td:nth-child(3){width:12%;text-align:center}
      th:nth-child(4),td:nth-child(4){width:12%;text-align:center}
      th:nth-child(5),td:nth-child(5){width:17%;text-align:right}
      th:nth-child(6),td:nth-child(6){width:19%;text-align:right}
      .total{display:flex;justify-content:flex-end;margin-top:9px;font-size:13px;font-weight:bold}
      .note{border-top:1px solid #aaa;margin-top:12px;padding-top:7px;white-space:pre-wrap;line-height:1.45}
      .sign{display:flex;justify-content:space-between;gap:18px;margin-top:42px}
      .sign div{flex:1;border-top:1px solid #333;padding-top:6px;text-align:center;line-height:1.5}
      .small{font-size:9px;color:#444}
      @media print{button{display:none}body{-webkit-print-color-adjust:exact;print-color-adjust:exact}}
      </style>
      <header>
       <div class="company"><strong>GĂLĂȚANU CEZAR Î.I.</strong><br>SERVICE ELECTRIC by Cezar Gălățanu<br>CUI: 43594993 · Reg. com.: F2021000025079<br>Mândrești (Vlădeni), jud. Botoșani<br>Tel. 0733 928 730 · office@service-electric.ro</div>
       <div class="doc"><h1>BON DE CONSUM</h1><div><b>Nr. ${esc(h.numar)}</b></div><div>Data: ${esc(h.data_bon)}</div><div class="small">Document intern de gestiune</div></div>
      </header>
      <div class="identity">
       <div class="field"><b>Gestiunea</b><span>Magazia SERVICE ELECTRIC</span></div>
       <div class="field"><b>Destinație / lucrare</b><span>${esc(h.destinatie)}</span></div>
      </div>
      <div class="small">Materialele de mai jos se eliberează din gestiunea indicată pentru destinația menționată.</div>
      <table><thead><tr><th>Nr. crt.</th><th>Denumirea produselor</th><th>Cod</th><th>U/M și cantitate</th><th>Preț unitar (lei)</th><th>Valoare (lei)</th></tr></thead><tbody>${items.map((item, i) => `<tr><td>${i + 1}</td><td>${esc(item.denumire)}</td><td>${esc(item.cod || "—")}</td><td>${esc(item.unitate || "buc")} · ${esc(item.cantitate)}</td><td>${money(Number(item.pret_unitar || 0))}</td><td>${money(Number(item.valoare || Number(item.cantitate || 0) * Number(item.pret_unitar || 0)))}</td></tr>`).join("")}</tbody></table>
      <div class="total">TOTAL: ${money(Number(h.total || 0))}</div>
      <div class="note">${h.observatii ? "<b>Observații:</b> " + esc(h.observatii) : ""}</div>
      <div class="sign"><div><b>Solicitant</b><br>${esc(h.predat_de || h.primit_de || responsabilImplicit)}<br>Semnătura</div><div><b>Gestionar predător</b><br>${esc(h.predat_de || h.primit_de || responsabilImplicit)}<br>Semnătura</div><div><b>Primitor</b><br>${esc(h.primit_de || h.predat_de || responsabilImplicit)}<br>Semnătura</div></div>
      <div class="small" style="margin-top:18px">Întocmit pentru evidența mișcării materialelor în gestiunea internă SERVICE ELECTRIC.</div>
      <script>window.onload=()=>window.print()<\/script></html>`);
    win.document.close();
  };

  const editVoucher = async (voucher: Voucher) => {
    setMessage("");
    const [header, positions] = await Promise.all([
      supabase.from("bonuri_consum").select("*").eq("id", voucher.id).single(),
      supabase.from("bonuri_consum_pozitii").select("produs_id,cantitate").eq("bon_consum_id", voucher.id).order("id"),
    ]);
    if (header.error || positions.error) { setMessage("Nu am putut deschide bonul pentru editare: " + (header.error?.message || positions.error?.message)); return; }
    if (header.data.status === "anulat") { setMessage("Un bon anulat nu mai poate fi modificat."); return; }
    const h = header.data as Record<string, any>;
    setEditingVoucherId(voucher.id); setEditingVoucherNumber(voucher.numar);
    setDataBon(String(h.data_bon || today()).slice(0,10)); setDestinatie(String(h.destinatie || ""));
    setResponsabil(String(h.primit_de || h.predat_de || responsabilImplicit)); setObservatii(String(h.observatii || ""));
    setSourceKey(h.source_anaf_message_id && h.source_anaf_cif ? `${h.source_anaf_cif}|${h.source_anaf_message_id}` : "");
    setLines((positions.data || []).map((p: any) => ({ produs_id: String(p.produs_id), cantitate: String(p.cantitate) })));
    window.scrollTo({ top: 0, behavior: "smooth" });
    setMessage(`Editezi bonul ${voucher.numar}. Stocul se va recalcula la salvare.`);
  };

  const cancelVoucher = async (voucher: Voucher) => {
    if (voucher.status === "anulat") return;
    if (!window.confirm(`Anulezi bonul ${voucher.numar}? Produsele vor fi reintroduse automat în stoc.`)) return;
    setBusy(true); setMessage("");
    const { error } = await supabase.rpc("anuleaza_bon_consum", { p_bon_id: voucher.id });
    if (error) setMessage("Bonul nu a putut fi anulat: " + error.message);
    else { setMessage(`Bonul ${voucher.numar} a fost anulat, iar produsele au fost reintroduse în stoc.`); if (editingVoucherId === voucher.id) { setEditingVoucherId(null); setEditingVoucherNumber(""); } await loadData(); }
    setBusy(false);
  };

  const stopEditing = () => { setEditingVoucherId(null); setEditingVoucherNumber(""); setLines([{ produs_id: "", cantitate: "1" }]); setDataBon(today()); setDestinatie(""); setResponsabil(responsabilImplicit); setObservatii(""); setSourceKey(""); setMessage("Editarea a fost închisă."); };

  const issue = async () => {
    setMessage("");
    if (!destinatie.trim()) { setMessage("Completează destinația / locul de consum."); return; }
    if (!lines.length || lines.some(line => !line.produs_id || !Number.isFinite(Number(line.cantitate)) || Number(line.cantitate) <= 0)) { setMessage("Alege produsele și cantități mai mari decât zero."); return; }
    const payload = lines.map(line => ({ produs_id: Number(line.produs_id), cantitate: Number(line.cantitate) })).sort((a, b) => a.produs_id - b.produs_id);
    setBusy(true);
    const { data, error } = editingVoucherId
      ? await supabase.rpc("modifica_bon_consum", { p_bon_id: editingVoucherId, p_data: dataBon || today(), p_destinatie: destinatie.trim(), p_predat_de: responsabil.trim(), p_primit_de: responsabil.trim(), p_observatii: observatii.trim(), p_pozitii: payload })
      : await supabase.rpc("emitere_bon_consum", {
          p_data: dataBon || today(), p_destinatie: destinatie.trim(), p_predat_de: responsabil.trim(),
          p_primit_de: responsabil.trim(), p_observatii: observatii.trim(), p_pozitii: payload,
          p_source_anaf_message_id: sourceKey?sourceKey.split("|")[1]:null, p_source_anaf_cif:sourceKey?sourceKey.split("|")[0]:null, p_source_invoice_number:sourceKey?(sourceInvoices.find(x=>x.key===sourceKey)?.label||null):null,
        });
    if (error) {
      setMessage("Bonul nu a fost emis: " + error.message);
    } else {
      const result = Array.isArray(data) ? data[0] : data;
      setMessage(editingVoucherId ? `Bonul ${editingVoucherNumber} a fost modificat, iar stocul a fost recalculat.` : `Bonul ${result?.bon_numar || ""} a fost emis, iar stocul a fost actualizat.`);
      setEditingVoucherId(null); setEditingVoucherNumber("");
      setLines([{ produs_id: "", cantitate: "1" }]); setSourceKey(""); setDestinatie(""); setResponsabil(responsabilImplicit); setObservatii("");
      await loadData();
    }
    setBusy(false);
  };

  return <section className="panel no-print">
    {editingVoucherId && <div className="success" style={{margin:"12px 0"}}>Modifici bonul {editingVoucherNumber}. La salvare, diferențele se aplică automat în stoc.</div>}
    <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 12, flexWrap: "wrap" }}>
      <div><h1>Bon de consum</h1><p className="muted">Document intern de gestiune. La emitere, produsele se scad din stocul aplicației și mișcarea se înregistrează în istoric.</p></div>
      <button className="btn secondary" onClick={() => void loadData()} disabled={loading}>Reîncarcă stocul</button>
    </div>
    {message && <div className={message.startsWith("Bonul ") ? "success" : "error"} role="status" style={{ margin: "12px 0" }}>{message}</div>}
    <div className="grid">
      <div className="field" style={{gridColumn:"1 / -1"}}><label htmlFor="consumption-source">Factura furnizor recepționată (opțional)</label><select id="consumption-source" value={sourceKey} disabled={!!editingVoucherId} onChange={e=>void selectSourceInvoice(e.target.value)}><option value="">Consum general din stoc</option>{sourceInvoices.map(x=><option key={x.key} value={x.key}>{x.label} · {x.supplier} {x.date?"· "+x.date:""}</option>)}</select><small className="muted">Apar numai facturile recepționate. Cantitatea consumată nu poate depăși cantitatea rămasă din factura selectată.</small></div>
      <div className="field"><label htmlFor="consumption-date">Data</label><input id="consumption-date" type="date" value={dataBon} onChange={e => setDataBon(e.target.value)} /></div>
      <div className="field"><label htmlFor="consumption-destination">Destinație / loc de consum *</label><input id="consumption-destination" value={destinatie} onChange={e => setDestinatie(e.target.value)} placeholder="Ex.: lucrare, sediu, autovehicul" /></div>
      <div className="field" style={{ gridColumn: "1 / -1" }}><label htmlFor="consumption-responsible">Responsabil (solicitant, gestionar și primitor)</label><input id="consumption-responsible" value={responsabil} onChange={e => setResponsabil(e.target.value)} placeholder="Numele persoanei care îndeplinește toate rolurile" /><small className="muted">Același nume va apărea la toate cele trei rubrici de semnătură.</small></div>
      <div className="field" style={{ gridColumn: "1 / -1" }}><label htmlFor="consumption-notes">Observații</label><textarea id="consumption-notes" rows={2} value={observatii} onChange={e => setObservatii(e.target.value)} /></div>
    </div>
    <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 10, margin: "20px 0 8px", flexWrap: "wrap" }}><h2 style={{ margin: 0 }}>Produse consumate</h2>{(!sourceKey || editingVoucherId) && <button className="btn secondary" onClick={() => setLines(v => [...v, { produs_id: "", cantitate: "1" }])}>+ Adaugă produs</button>}</div>{sourceKey && <p className="muted">Produsele provin din factura recepționată. La editare poți modifica pozițiile, dar numai cu produse și cantități disponibile din aceeași factură.</p>}
    <div className="scroll"><table className="table"><thead><tr><th>Produs</th><th>Stoc disponibil</th><th>Cantitate</th><th>Valoare estimată</th><th></th></tr></thead><tbody>
      {selectedLines.map((line, i) => <tr key={i}><td><select disabled={!!sourceKey && !editingVoucherId} value={line.produs_id} onChange={e => setLines(v => v.map((x, j) => j === i ? { ...x, produs_id: e.target.value } : x))}><option value="">Alege produs…</option>{(sourceKey ? eligibleProducts : products).map(p => <option key={p.id} value={p.id}>{p.denumire}{p.cod ? ` · ${p.cod}` : ""}</option>)}</select></td><td>{line.product ? `${line.product.stoc} buc.` : "—"}</td><td><input aria-label={`Cantitatea poziției ${i + 1}`} type="number" min="0.001" step="0.001" value={line.cantitate} onChange={e => setLines(v => v.map((x, j) => j === i ? { ...x, cantitate: e.target.value } : x))} style={{ maxWidth: 130 }} /></td><td>{line.product ? money(line.value) : "—"}</td><td>{(!sourceKey || editingVoucherId) && <button className="btn danger" disabled={lines.length === 1} onClick={() => setLines(v => v.filter((_, j) => j !== i))}>Elimină</button>}</td></tr>)}
      {!products.length && !loading && <tr><td colSpan={5}>Nu există produse active în catalog.</td></tr>}
    </tbody><tfoot><tr><th colSpan={3} className="num">Total estimat</th><th>{money(total)}</th><th></th></tr></tfoot></table></div>
    <p className="muted">Stocul se validează și se actualizează atomic la emitere. Verifică atent cantitățile; emiterea înregistrează mișcarea reală de stoc.</p>
    <div style={{display:"flex",gap:10,flexWrap:"wrap"}}><button className="btn" onClick={() => void issue()} disabled={busy || loading || sourceLoading || !lines.length}>{busy ? "Se salvează…" : editingVoucherId ? "Salvează modificările" : "Emite bonul de consum"}</button>{editingVoucherId && <button className="btn secondary" onClick={stopEditing} disabled={busy}>Renunță la editare</button>}</div>
    <div style={{ marginTop: 32, display: "flex", justifyContent: "space-between", alignItems: "center", gap: 10, flexWrap: "wrap" }}><div><h2 style={{ margin: 0 }}>Bonuri emise recent</h2><p className="muted">Ultimele 50 de bonuri salvate în aplicație.</p></div></div>
    <div className="scroll"><table className="table"><thead><tr><th>Număr</th><th>Data</th><th>Destinație</th><th>Primit de</th><th>Total</th><th>Status</th><th>Acțiuni</th></tr></thead><tbody>{vouchers.map(v => <tr key={v.id}><td>{v.numar}</td><td>{v.data_bon}</td><td>{v.destinatie}</td><td>{v.primit_de || "—"}</td><td>{money(Number(v.total || 0))}</td><td><span className={v.status === "anulat" ? "muted" : "success"}>{v.status === "anulat" ? "Anulat" : "Emis"}</span></td><td><div style={{display:"flex",gap:6,flexWrap:"wrap"}}><button className="btn secondary" onClick={() => void printVoucher(v)}>Imprimă</button>{v.status !== "anulat" && <><button className="btn secondary" onClick={() => void editVoucher(v)} disabled={busy}>Editează</button><button className="btn danger" onClick={() => void cancelVoucher(v)} disabled={busy}>Anulează</button></>}</div></td></tr>)}{!vouchers.length && !loading && <tr><td colSpan={7}>Nu există bonuri emise încă.</td></tr>}</tbody></table></div>
  </section>;
}
