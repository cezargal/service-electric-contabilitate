import { NextRequest, NextResponse } from "next/server";
import { createClient } from "@supabase/supabase-js";
import { authorizeOwner } from "@/lib/owner-auth";

const esc = (value: unknown) => String(value ?? "").normalize("NFC").replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;").replace(/'/g, "&apos;");
// Legacy Romanian code pages used by older accounting/reporting software (including some SAGA print layouts)
// expect comma-below letters as cedilla variants. Keep the original modern Unicode text in Description.
const legacyRo = (value: unknown) => String(value ?? "").normalize("NFC").replace(/Ș/g, "Ş").replace(/ș/g, "ş").replace(/Ț/g, "Ţ").replace(/ț/g, "ţ");
const amount = (value: unknown) => Number(value || 0).toFixed(2);
const dateOnly = (value: unknown) => String(value || "").slice(0, 10);
const unitCode = (value: unknown) => {
  const key = String(value || "buc").trim().toLowerCase().normalize("NFD").split("").filter(ch => { const cp=ch.charCodeAt(0); return cp<768 || cp>879; }).join("").replaceAll("²","2").replaceAll("³","3").replaceAll(" ","").replace(/^[.,;:]+|[.,;:]+$/g,"");
  const codes: Record<string,string> = {
    buc:"C62", bucata:"C62", bucati:"C62", unitate:"C62", unitati:"C62",
    serviciu:"E48", servicii:"E48", serv:"E48",
    ora:"HUR", ore:"HUR", h:"HUR",
    zi:"DAY", zile:"DAY",
    m:"MTR", metru:"MTR", metri:"MTR", ml:"MTR",
    m2:"MTK", mp:"MTK", m3:"MTQ",
    kg:"KGM", kilogram:"KGM", g:"GRM", gram:"GRM",
    l:"LTR", litru:"LTR", litri:"LTR", set:"SET", km:"KMT", minut:"MIN", minute:"MIN"
  };
  const code = codes[key];
  if (!code) throw new Error("Unitatea de măsură „" + String(value) + "” nu are o mapare RO e-Factura. Folosește buc, serviciu, ore, zi, m, m², m³, kg, g, l, set sau km.");
  return code;
};

function buildInvoiceXml(invoice: any, buyerIsVatPayer: boolean) {
  const lines = Array.isArray(invoice.items) ? invoice.items : [];
  if (!lines.length) throw new Error("Factura nu conține poziții.");
  const issueDate = dateOnly(invoice.data_document);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(issueDate)) throw new Error("Data facturii nu este validă.");
  const deliveryDate = dateOnly(invoice.data_prestarii);
  const advanceTaxPoint = invoice.tip_document === "avans" && deliveryDate ? `<cbc:TaxPointDate>${deliveryDate}</cbc:TaxPointDate>` : "";
  const delivery = invoice.tip_document !== "avans" && deliveryDate ? `<cac:Delivery><cbc:ActualDeliveryDate>${deliveryDate}</cbc:ActualDeliveryDate></cac:Delivery>` : "";
  const invoiceId = String(invoice.serie || "") + " " + String(invoice.numar || "");
  const buyerCui = String(invoice.client_cui || "").replace(/^RO/i, "").replace(/[^0-9]/g, "");
  const isB2C = !buyerCui;
  const grossNet = lines.reduce((s: number, l: any) => s + Number(l.valoare_fara_tva ?? Number(l.cantitate || 0) * Number(l.pret_unitar || 0)), 0);
  const vat = lines.reduce((s: number, l: any) => s + Number(l.valoare_tva || 0), 0);
  const advances = Array.isArray(invoice.regularizari_avans) ? invoice.regularizari_avans : [];
  const advanceTotal = advances.reduce((sum: number, a: any) => sum + Number(a.suma || 0), 0);
  const net = grossNet - advanceTotal;
  const total = Number(invoice.total ?? net + vat);
  if (total < 0 || Math.abs(total - (net + vat)) > 0.02) throw new Error("Totalurile facturii nu se reconciliază cu regularizarea avansurilor.");
  const regularInvoiceLines = lines.map((l: any, i: number) => {
    const qty = Number(l.cantitate || 0), price = Number(l.pret_unitar || 0);
    const lineNet = Number(l.valoare_fara_tva ?? qty * price);
    const unit = unitCode(l.unitate);
    if (!String(l.denumire || l.descriere || "").trim() || qty <= 0 || price < 0) throw new Error("Poziția " + (i + 1) + " are date incomplete.");
    if (Number(l.cota_tva || 0) !== 0 || Number(l.valoare_tva || 0) !== 0) throw new Error("Generatorul este configurat momentan doar pentru facturi fără TVA.");
    return `<cac:InvoiceLine>
      <cbc:ID>${i + 1}</cbc:ID><cbc:InvoicedQuantity unitCode="${unit}">${qty}</cbc:InvoicedQuantity>
      <cbc:LineExtensionAmount currencyID="RON">${amount(lineNet)}</cbc:LineExtensionAmount>
      <cac:Item><cbc:Description>${esc(l.denumire || l.descriere)}</cbc:Description><cbc:Name>${esc(legacyRo(l.denumire || l.descriere))}</cbc:Name><cac:ClassifiedTaxCategory><cbc:ID>O</cbc:ID><cac:TaxScheme><cbc:ID>VAT</cbc:ID></cac:TaxScheme></cac:ClassifiedTaxCategory></cac:Item>
      <cac:Price><cbc:PriceAmount currencyID="RON">${amount(price)}</cbc:PriceAmount><cbc:BaseQuantity unitCode="${unit}">1</cbc:BaseQuantity></cac:Price>
    </cac:InvoiceLine>`;
  });
  const advanceInvoiceLines = advances.map((a: any, i: number) => {
    const value = Number(a.suma || 0);
    if (!(value > 0)) throw new Error("Valoarea regularizării avansului nu este validă.");
    const reference = String(a.serie || "") + " " + String(a.numar || "");
    const description = "Stornare avans conform facturii " + reference + " din " + dateOnly(a.data_document);
    const unit = unitCode("buc");
    return `<cac:InvoiceLine>
      <cbc:ID>${lines.length + i + 1}</cbc:ID><cbc:InvoicedQuantity unitCode="${unit}">-1</cbc:InvoicedQuantity>
      <cbc:LineExtensionAmount currencyID="RON">${amount(-value)}</cbc:LineExtensionAmount>
      <cac:Item><cbc:Description>${esc(description)}</cbc:Description><cbc:Name>${esc(legacyRo(description))}</cbc:Name><cac:ClassifiedTaxCategory><cbc:ID>O</cbc:ID><cac:TaxScheme><cbc:ID>VAT</cbc:ID></cac:TaxScheme></cac:ClassifiedTaxCategory></cac:Item>
      <cac:Price><cbc:PriceAmount currencyID="RON">${amount(value)}</cbc:PriceAmount><cbc:BaseQuantity unitCode="${unit}">1</cbc:BaseQuantity></cac:Price>
    </cac:InvoiceLine>`;
  });
  const xmlLines = [...regularInvoiceLines, ...advanceInvoiceLines].join("");
  const billingReferences = advances.map((a: any) => `<cac:BillingReference><cac:InvoiceDocumentReference><cbc:ID>${esc(String(a.serie || "") + " " + String(a.numar || ""))}</cbc:ID><cbc:IssueDate>${dateOnly(a.data_document)}</cbc:IssueDate></cac:InvoiceDocumentReference></cac:BillingReference>`).join("");
  const address = String(invoice.client_adresa || "").trim();
  const buyerName = String(invoice.client_denumire || "").trim();
  if (!buyerName) throw new Error("Lipsește denumirea beneficiarului.");
  // ANAF guidance for B2C invoices where the individual does not provide a tax identifier: use the generic buyer name "Nume".
  const buyerDisplayName = isB2C && /^(persoana fizica|persoană fizică)$/i.test(buyerName) ? "Nume" : buyerName;
  if (!address) throw new Error("Lipsește adresa beneficiarului; completeaz-o înainte de generarea XML.");
  const cityMatch = address.match(/(?:MUN(?:ICIPIUL)?|ORAȘ|ORAS|COM(?:UNA)?)\.?\s*([^,]+)/i);
  const addressParts = address.split(",").map((part: string) => part.trim()).filter(Boolean);
  const normalizeLocation = (value: string) => value.normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/^(JUD(?:ETUL)?|MUN(?:ICIPIUL)?|ORAS|COMUNA)\.?\s*/i, "").trim().toUpperCase();
  const lastPart = addressParts[addressParts.length - 1] || "";
  const previousPart = addressParts[addressParts.length - 2] || "";
  const repeatedCityCounty = addressParts.length >= 2 && normalizeLocation(lastPart) === normalizeLocation(previousPart) ? lastPart : "";
  const countyNames = new Set(["BOTOSANI","SUCEAVA","IASI","NEAMT","BACAU","VASLUI","GALATI","VRANCEA","CLUJ","TIMIS","ARAD","BIHOR","BRASOV","SIBIU","MARAMURES","ARGES","PRAHOVA","ILFOV","CONSTANTA","DOLJ","GORJ","OLT","VALCEA","ALBA","MURES","HARGHITA","COVASNA","BISTRITA-NASAUD","SALAJ","SATU MARE","BOTOSANI"]);
  const inferredFromCountyTail = countyNames.has(normalizeLocation(lastPart)) ? previousPart : "";
  const buyerCity = cityMatch?.[1]?.trim() || repeatedCityCounty || inferredFromCountyTail || (address.length < 45 ? address : "");
  if (!buyerCity) throw new Error("Nu am putut identifica localitatea beneficiarului din adresă. Completează adresa cu municipiul / orașul / comuna.");
  // OUG 120/2021, art. 10^1 alin. (3): for a B2C buyer who does not provide a tax identifier, use 13 zeroes instead of the buyer identifier in RO e-Factura.
  const buyerIdentifier = isB2C ? "0000000000000" : buyerCui;
  const buyerEndpoint = isB2C ? "" : `<cac:PartyIdentification><cbc:ID>${esc(buyerIdentifier)}</cbc:ID></cac:PartyIdentification>`;
  // RO-CIUS BR-CO-25: a positive payable amount requires a due date or payment terms.
  // If the invoice has no explicit due date, use the issue date as immediate payment date.
  const dueDate = dateOnly(invoice.data_scadenta) || issueDate;
  const due = `<cbc:DueDate>${dueDate}</cbc:DueDate>`;
  const xml = `<?xml version="1.0" encoding="UTF-8"?>
<Invoice xmlns="urn:oasis:names:specification:ubl:schema:xsd:Invoice-2" xmlns:cac="urn:oasis:names:specification:ubl:schema:xsd:CommonAggregateComponents-2" xmlns:cbc="urn:oasis:names:specification:ubl:schema:xsd:CommonBasicComponents-2">
  <cbc:CustomizationID>urn:cen.eu:en16931:2017#compliant#urn:efactura.mfinante.ro:CIUS-RO:1.0.1</cbc:CustomizationID>
  <cbc:ID>${esc(invoiceId)}</cbc:ID><cbc:IssueDate>${issueDate}</cbc:IssueDate>${due}
  <cbc:InvoiceTypeCode>380</cbc:InvoiceTypeCode>${invoice.tip_document === "avans" ? "<cbc:Note>Factură de avans</cbc:Note>" : ""}${advanceTaxPoint}<cbc:DocumentCurrencyCode>RON</cbc:DocumentCurrencyCode>${billingReferences}
  <cac:AccountingSupplierParty><cac:Party>
    <cac:PartyIdentification><cbc:ID>43594993</cbc:ID></cac:PartyIdentification>
    <cac:PostalAddress><cbc:StreetName>G MINDRESTI</cbc:StreetName><cbc:CityName>SAT MANDRESTI COM. VLADENI</cbc:CityName><cbc:CountrySubentity>RO-BT</cbc:CountrySubentity><cac:Country><cbc:IdentificationCode>RO</cbc:IdentificationCode></cac:Country></cac:PostalAddress>
    <cac:PartyTaxScheme><cbc:CompanyID>43594993</cbc:CompanyID><cac:TaxScheme/></cac:PartyTaxScheme>
    <cac:PartyLegalEntity><cbc:RegistrationName>GĂLĂȚANU CEZAR ÎNTREPRINDERE INDIVIDUALĂ</cbc:RegistrationName><cbc:CompanyID>F2021000025079</cbc:CompanyID></cac:PartyLegalEntity>
    <cac:Contact><cbc:Telephone>0733928730</cbc:Telephone><cbc:ElectronicMail>office@service-electric.ro</cbc:ElectronicMail></cac:Contact>
  </cac:Party></cac:AccountingSupplierParty>
  <cac:AccountingCustomerParty><cac:Party>${buyerEndpoint}
    <cac:PartyName><cbc:Name>${esc(buyerDisplayName)}</cbc:Name></cac:PartyName>
    <cac:PostalAddress><cbc:StreetName>${esc(address)}</cbc:StreetName><cbc:CityName>${esc(buyerCity.toUpperCase())}</cbc:CityName><cbc:CountrySubentity>RO-BT</cbc:CountrySubentity><cac:Country><cbc:IdentificationCode>RO</cbc:IdentificationCode></cac:Country></cac:PostalAddress>
    ${""}
    <cac:PartyLegalEntity><cbc:RegistrationName>${esc(buyerDisplayName)}</cbc:RegistrationName><cbc:CompanyID>${isB2C ? "0000000000000" : esc(buyerCui)}</cbc:CompanyID></cac:PartyLegalEntity>
    ${invoice.client_email ? `<cac:Contact><cbc:ElectronicMail>${esc(invoice.client_email)}</cbc:ElectronicMail></cac:Contact>` : ""}
  </cac:Party></cac:AccountingCustomerParty>
  ${delivery}
  <cac:TaxTotal><cbc:TaxAmount currencyID="RON">0.00</cbc:TaxAmount><cac:TaxSubtotal><cbc:TaxableAmount currencyID="RON">${amount(net)}</cbc:TaxableAmount><cbc:TaxAmount currencyID="RON">0.00</cbc:TaxAmount><cac:TaxCategory><cbc:ID>O</cbc:ID><cbc:TaxExemptionReasonCode>VATEX-EU-O</cbc:TaxExemptionReasonCode><cbc:TaxExemptionReason>Entitatea nu este inregistrata in scopuri de TVA</cbc:TaxExemptionReason><cac:TaxScheme><cbc:ID>VAT</cbc:ID></cac:TaxScheme></cac:TaxCategory></cac:TaxSubtotal></cac:TaxTotal>
  <cac:LegalMonetaryTotal><cbc:LineExtensionAmount currencyID="RON">${amount(net)}</cbc:LineExtensionAmount><cbc:TaxExclusiveAmount currencyID="RON">${amount(net)}</cbc:TaxExclusiveAmount><cbc:TaxInclusiveAmount currencyID="RON">${amount(net + vat)}</cbc:TaxInclusiveAmount><cbc:PayableAmount currencyID="RON">${amount(total)}</cbc:PayableAmount></cac:LegalMonetaryTotal>
  ${xmlLines}
</Invoice>`;
  return { xml, isB2C, invoiceId, net: amount(net), total: amount(total), lineCount: lines.length + advances.length };
}

export async function POST(request: NextRequest) {
  const authorization = await authorizeOwner(request);
  if (!authorization.ok) return NextResponse.json({ error: authorization.error }, { status: authorization.status });
  try {
    const body = await request.json();
    const id = String(body?.invoiceId || "");
    if (!/^[0-9a-f-]{36}$/i.test(id)) return NextResponse.json({ error: "ID factură invalid." }, { status: 400 });
    const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
    const key = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
    const token = (request.headers.get("authorization") || "").replace(/^Bearer\s+/i, "");
    if (!url || !key || !token) return NextResponse.json({ error: "Sesiune invalidă." }, { status: 401 });
    const client = createClient(url, key, { global: { headers: { Authorization: `Bearer ${token}` } }, auth: { persistSession: false, autoRefreshToken: false } });
    const { data, error } = await client.rpc("app_get_invoice", { p_id: id });
    if (error || !data) return NextResponse.json({ error: "Factura nu a putut fi citită." }, { status: 404 });
    if (data.xml_e_factura || data.id_descarcare_anaf || data.trimisa_anaf_la) return NextResponse.json({ error: "Factura are deja date SPV. Nu generăm o nouă versiune automat." }, { status: 409 });
    let buyerIsVatPayer = false;
    let vatLookup: any = { status: "not_applicable" };
    const buyerCui = String(data.client_cui || "").replace(/^RO/i, "").replace(/[^0-9]/g, "");
    if (buyerCui) {
      const cuiNumber = Number(buyerCui);
      if (!Number.isSafeInteger(cuiNumber) || cuiNumber <= 0) throw new Error("CUI-ul beneficiarului nu este valid pentru verificarea ANAF.");
      const lookupResponse = await fetch("https://webservicesp.anaf.ro/api/PlatitorTvaRest/v9/tva", {
        method: "POST",
        headers: { "Content-Type": "application/json", "Accept": "application/json" },
        body: JSON.stringify([{ cui: cuiNumber, data: dateOnly(data.data_document) }]),
        cache: "no-store",
      });
      if (!lookupResponse.ok) throw new Error("ANAF nu a răspuns la verificarea statutului TVA. Încearcă din nou; nu am presupus statutul clientului.");
      const lookup = await lookupResponse.json();
      const found = Array.isArray(lookup?.found) ? lookup.found : [];
      const match = found.find((x: any) => Number(x?.date_generale?.cui) === cuiNumber);
      if (!match) throw new Error("CUI-ul beneficiarului nu a fost găsit în registrul ANAF pentru data facturii. Verifică CUI-ul înainte de generarea XML.");
      buyerIsVatPayer = match?.inregistrare_scop_Tva?.scpTVA === true;
      vatLookup = { status: "verified", isVatPayer: buyerIsVatPayer, checkedAt: dateOnly(data.data_document), name: match?.date_generale?.denumire || null };
    }
    const result = buildInvoiceXml(data, buyerIsVatPayer);
    let validation: any = { status: "unavailable", valid: false, messages: ["Validatorul ANAF nu a putut fi contactat. Nu considera XML-ul valid și nu îl transmite."] };
    try {
      const validationResponse = await fetch("https://webservicesp.anaf.ro/prod/FCTEL/rest/validare/FACT1", {
        method: "POST",
        headers: { "Content-Type": "text/plain; charset=utf-8", "Accept": "application/json" },
        body: result.xml,
        cache: "no-store",
        signal: AbortSignal.timeout(20000),
      });
      const validationBody = await validationResponse.json().catch(() => null);
      if (validationResponse.ok && validationBody && typeof validationBody.stare === "string") {
        const valid = validationBody.stare.toLowerCase() === "ok";
        const messages = Array.isArray(validationBody.Messages)
          ? validationBody.Messages.map((m: any) => String(m?.message || m?.Message || m)).filter(Boolean)
          : [];
        validation = {
          status: valid ? "validated" : "rejected",
          valid,
          messages: messages.length ? messages : [valid ? "ANAF a validat XML-ul fără mesaje de eroare." : "ANAF a respins XML-ul la validare; verifică mesajele validatorului."],
          traceId: validationBody.trace_id || null,
        };
      } else {
        validation = { status: "unavailable", valid: false, messages: ["Validatorul ANAF a răspuns într-un format neașteptat (HTTP " + validationResponse.status + "). XML-ul nu este considerat valid."] };
      }
    } catch (validationError: any) {
      validation = { status: "unavailable", valid: false, messages: [validationError?.name === "TimeoutError" ? "Validatorul ANAF a depășit timpul de răspuns. Încearcă din nou." : "Nu am putut contacta validatorul ANAF. Încearcă din nou."] };
    }
    const warnings = [
      result.isB2C ? "Beneficiar fără CUI: pentru transmitere se va folosi ruta B2C." : `Statut TVA beneficiar verificat în registrul ANAF la data facturii: ${buyerIsVatPayer ? "plătitor TVA" : "neplătitor TVA"}.`,
      validation.valid ? "Validarea tehnică ANAF a trecut. Aceasta nu înseamnă că factura a fost transmisă sau acceptată în SPV." : "Trimiterea trebuie blocată până când validarea ANAF este reușită.",
    ];
    return NextResponse.json({ success: true, mode: "preview_only", ...result, vatLookup, validation, warnings }, { headers: { "Cache-Control": "no-store" } });
  } catch (error: any) {
    return NextResponse.json({ error: error?.message || "Nu am putut genera XML-ul." }, { status: 400 });
  }
}
