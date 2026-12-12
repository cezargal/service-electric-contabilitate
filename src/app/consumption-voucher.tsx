"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { supabase } from "@/lib/supabase";

type Product = { id: number; denumire: string; cod: string | null; pret_unitar: number | null; stoc: number; activ: boolean };
type Line = { produs_id: string; cantitate: string };
type Voucher = { id: number; numar: string; data_bon: string; destinatie: string; primit_de: string | null; total: number };

const today = () => new Date().toLocaleDateString("en-CA");
const money = (value: number) => new Intl.NumberFormat("ro-RO", { style: "currency", currency: "RON" }).format(value);
const esc = (value: unknown) => String(value ?? "").replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]!));

export default function ConsumptionVoucher() {
  const [products, setProducts] = useState<Product[]>([]);
  const [vouchers, setVouchers] = useState<Voucher[]>([]);
  const [lines, setLines] = useState<Line[]>([{ produs_id: "", cantitate: "1" }]);
  const [dataBon, setDataBon] = useState(today);
  const [destinatie, setDestinatie] = useState("");
  const [predatDe, setPredatDe] = useState("");
  const [primitDe, setPrimitDe] = useState("");
  const [observatii, setObservatii] = useState("");
  const [busy, setBusy] = useState(false);
  const [loading, setLoading] = useState(true);
  const [message, setMessage] = useState("");

  const loadData = useCallback(async () => {
    setLoading(true);
    const [p, v] = await Promise.all([
      supabase.from("produse_catalog").select("id,denumire,cod,pret_unitar,stoc,activ").eq("activ", true).order("denumire"),
      supabase.from("bonuri_consum").select("id,numar,data_bon,destinatie,primit_de,total").order("created_at", { ascending: false }).limit(50),
    ]);
    if (p.error) setMessage("Nu am putut încărca produsele și stocurile: " + p.error.message);
    else setProducts((p.data || []) as Product[]);
    if (v.error) setMessage("Nu am putut încărca bonurile emise: " + v.error.message);
    else setVouchers((v.data || []) as Voucher[]);
    setLoading(false);
  }, []);

  useEffect(() => { void loadData(); }, [loadData]);

  const selectedLines = lines.map(line => {
    const product = products.find(p => String(p.id) === line.produs_id);
    const qty = Number(line.cantitate);
    return { ...line, product, qty, value: product ? qty * Number(product.pret_unitar || 0) : 0 };
  });
  const total = selectedLines.reduce((sum, line) => sum + (Number.isFinite(line.value) ? line.value : 0), 0);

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
      <style>@page{size:A4;margin:16mm}body{font:13px Arial,sans-serif;color:#111}header{display:flex;justify-content:space-between;border-bottom:2px solid #163b68;padding-bottom:14px}h1{font-size:23px;margin:0 0 8px}h2{font-size:15px;margin:22px 0 8px}.meta{line-height:1.7}.box{border:1px solid #777;padding:10px;margin-top:18px}table{width:100%;border-collapse:collapse;margin-top:15px}th,td{border:1px solid #888;padding:7px;text-align:left}th{background:#edf2f7}.num{text-align:right}.sign{display:flex;justify-content:space-between;margin-top:55px}.sign div{width:42%;border-top:1px solid #555;padding-top:8px}.note{margin-top:20px;white-space:pre-wrap}@media print{button{display:none}}</style>
      <header><div><h1>BON DE CONSUM</h1><div>Nr. ${esc(h.numar)}</div></div><div class="meta"><b>SERVICE ELECTRIC</b><br>Data: ${esc(h.data_bon)}</div></header>
      <div class="box"><b>Destinație / loc de consum:</b> ${esc(h.destinatie)}</div>
      <table><thead><tr><th>Nr.</th><th>Produs</th><th>Cod</th><th>Cantitate</th><th>Preț unitar</th><th>Valoare</th></tr></thead><tbody>${items.map((item, i) => `<tr><td>${i + 1}</td><td>${esc(item.denumire)}</td><td>${esc(item.cod)}</td><td class="num">${esc(item.cantitate)} ${esc(item.unitate || "buc")}</td><td class="num">${money(Number(item.pret_unitar || 0))}</td><td class="num">${money(Number(item.valoare || Number(item.cantitate || 0) * Number(item.pret_unitar || 0)))}</td></tr>`).join("")}</tbody></table>
      <h2 class="num">Total: ${money(Number(h.total || 0))}</h2><div class="note">${h.observatii ? "Observații: " + esc(h.observatii) : ""}</div>
      <div class="sign"><div predat>Predat de: ${esc(h.predat_de || "________________")}</div><div>Primit de: ${esc(h.primit_de || "________________")}</div></div>
      <script>window.onload=()=>window.print()<\/script></html>`);
    win.document.close();
  };

  const issue = async () => {
    setMessage("");
    if (!destinatie.trim()) { setMessage("Completează destinația / locul de consum."); return; }
    if (!lines.length || lines.some(line => !line.produs_id || !Number.isFinite(Number(line.cantitate)) || Number(line.cantitate) <= 0)) { setMessage("Alege produsele și cantități mai mari decât zero."); return; }
    const payload = lines.map(line => ({ produs_id: Number(line.produs_id), cantitate: Number(line.cantitate) })).sort((a, b) => a.produs_id - b.produs_id);
    setBusy(true);
    const { data, error } = await supabase.rpc("emitere_bon_consum", {
      p_data: dataBon || today(), p_destinatie: destinatie.trim(), p_predat_de: predatDe.trim(),
      p_primit_de: primitDe.trim(), p_observatii: observatii.trim(), p_pozitii: payload,
    });
    if (error) {
      setMessage("Bonul nu a fost emis: " + error.message);
    } else {
      const result = Array.isArray(data) ? data[0] : data;
      setMessage(`Bonul ${result?.bon_numar || ""} a fost emis, iar stocul a fost actualizat.`);
      setLines([{ produs_id: "", cantitate: "1" }]); setDestinatie(""); setPredatDe(""); setPrimitDe(""); setObservatii("");
      await loadData();
    }
    setBusy(false);
  };

  return <section className="panel no-print">
    <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 12, flexWrap: "wrap" }}>
      <div><h1>Bon de consum</h1><p className="muted">Document intern de gestiune. La emitere, produsele se scad din stocul aplicației și mișcarea se înregistrează în istoric.</p></div>
      <button className="btn secondary" onClick={() => void loadData()} disabled={loading}>Reîncarcă stocul</button>
    </div>
    {message && <div className={message.startsWith("Bonul ") ? "success" : "error"} role="status" style={{ margin: "12px 0" }}>{message}</div>}
    <div className="grid">
      <div className="field"><label htmlFor="consumption-date">Data</label><input id="consumption-date" type="date" value={dataBon} onChange={e => setDataBon(e.target.value)} /></div>
      <div className="field"><label htmlFor="consumption-destination">Destinație / loc de consum *</label><input id="consumption-destination" value={destinatie} onChange={e => setDestinatie(e.target.value)} placeholder="Ex.: lucrare, sediu, autovehicul" /></div>
      <div className="field"><label htmlFor="consumption-giver">Predat de</label><input id="consumption-giver" value={predatDe} onChange={e => setPredatDe(e.target.value)} /></div>
      <div className="field"><label htmlFor="consumption-receiver">Primit de</label><input id="consumption-receiver" value={primitDe} onChange={e => setPrimitDe(e.target.value)} /></div>
      <div className="field" style={{ gridColumn: "1 / -1" }}><label htmlFor="consumption-notes">Observații</label><textarea id="consumption-notes" rows={2} value={observatii} onChange={e => setObservatii(e.target.value)} /></div>
    </div>
    <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 10, margin: "20px 0 8px", flexWrap: "wrap" }}><h2 style={{ margin: 0 }}>Produse consumate</h2><button className="btn secondary" onClick={() => setLines(v => [...v, { produs_id: "", cantitate: "1" }])}>+ Adaugă produs</button></div>
    <div className="scroll"><table className="table"><thead><tr><th>Produs</th><th>Stoc disponibil</th><th>Cantitate</th><th>Valoare estimată</th><th></th></tr></thead><tbody>
      {selectedLines.map((line, i) => <tr key={i}><td><select value={line.produs_id} onChange={e => setLines(v => v.map((x, j) => j === i ? { ...x, produs_id: e.target.value } : x))}><option value="">Alege produs…</option>{products.map(p => <option key={p.id} value={p.id}>{p.denumire}{p.cod ? ` · ${p.cod}` : ""}</option>)}</select></td><td>{line.product ? `${line.product.stoc} buc.` : "—"}</td><td><input aria-label={`Cantitatea poziției ${i + 1}`} type="number" min="0.001" step="0.001" value={line.cantitate} onChange={e => setLines(v => v.map((x, j) => j === i ? { ...x, cantitate: e.target.value } : x))} style={{ maxWidth: 130 }} /></td><td>{line.product ? money(line.value) : "—"}</td><td><button className="btn danger" disabled={lines.length === 1} onClick={() => setLines(v => v.filter((_, j) => j !== i))}>Elimină</button></td></tr>)}
      {!products.length && !loading && <tr><td colSpan={5}>Nu există produse active în catalog.</td></tr>}
    </tbody><tfoot><tr><th colSpan={3} className="num">Total estimat</th><th>{money(total)}</th><th></th></tr></tfoot></table></div>
    <p className="muted">Stocul se validează și se actualizează atomic la emitere. Verifică atent cantitățile; emiterea înregistrează mișcarea reală de stoc.</p>
    <button className="btn" onClick={() => void issue()} disabled={busy || loading}>{busy ? "Se emite…" : "Emite bonul de consum"}</button>
    <div style={{ marginTop: 32, display: "flex", justifyContent: "space-between", alignItems: "center", gap: 10, flexWrap: "wrap" }}><div><h2 style={{ margin: 0 }}>Bonuri emise recent</h2><p className="muted">Ultimele 50 de bonuri salvate în aplicație.</p></div></div>
    <div className="scroll"><table className="table"><thead><tr><th>Număr</th><th>Data</th><th>Destinație</th><th>Primit de</th><th>Total</th><th></th></tr></thead><tbody>{vouchers.map(v => <tr key={v.id}><td>{v.numar}</td><td>{v.data_bon}</td><td>{v.destinatie}</td><td>{v.primit_de || "—"}</td><td>{money(Number(v.total || 0))}</td><td><button className="btn secondary" onClick={() => void printVoucher(v)}>Imprimă</button></td></tr>)}{!vouchers.length && !loading && <tr><td colSpan={6}>Nu există bonuri emise încă.</td></tr>}</tbody></table></div>
  </section>;
}
