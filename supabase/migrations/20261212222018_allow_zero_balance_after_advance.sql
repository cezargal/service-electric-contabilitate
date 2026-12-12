create or replace function public.app_issue_invoice_final_v1(
  p_client jsonb, p_linii jsonb, p_data date, p_scadenta date, p_observatii text,
  p_data_prestarii date, p_avans_ids uuid[]
) returns jsonb
language plpgsql security definer set search_path = public, contabilitate
as $$
declare
  v_invoice jsonb; v_invoice_id uuid; v_final_client_id uuid; v_final_name text;
  v_final_cui text; v_final_address text; v_final_total numeric(14,2);
  v_advance contabilitate.facturi%rowtype; v_advance_id uuid;
  v_used numeric(14,2); v_available numeric(14,2); v_deduction numeric(14,2) := 0;
begin
  if auth.uid() is distinct from '18bd609e-4ad7-4896-bb6a-b5a1358f7495'::uuid
     or coalesce(auth.jwt()->>'aal','aal1') <> 'aal2' then raise exception 'Acces neautorizat'; end if;
  if coalesce(cardinality(p_avans_ids),0)=0 then raise exception 'Selectează cel puțin o factură de avans pentru regularizare.'; end if;
  if cardinality(p_avans_ids) <> (select count(distinct x) from unnest(p_avans_ids) as u(x)) then raise exception 'O factură de avans a fost selectată de mai multe ori.'; end if;
  v_invoice := public.app_issue_invoice_v2(p_client,p_linii,p_data,p_scadenta,p_observatii,p_data_prestarii);
  v_invoice_id := (v_invoice->>'id')::uuid;
  select client_id,client_denumire,client_cui,client_adresa,total into v_final_client_id,v_final_name,v_final_cui,v_final_address,v_final_total
  from contabilitate.facturi where id=v_invoice_id for update;
  foreach v_advance_id in array p_avans_ids loop
    select * into v_advance from contabilitate.facturi where id=v_advance_id for update;
    if not found then raise exception 'Una dintre facturile de avans selectate nu mai există.'; end if;
    if v_advance.tip_document <> 'avans' or v_advance.deleted_at is not null or v_advance.status not in ('emisa','trimisa','acceptata') then
      raise exception 'Documentul % % nu este o factură de avans emisă și activă.',v_advance.serie,v_advance.numar;
    end if;
    if not (
      v_advance.client_id is not distinct from v_final_client_id
      or (
        lower(trim(coalesce(v_advance.client_denumire,'')))=lower(trim(coalesce(v_final_name,'')))
        and regexp_replace(coalesce(v_advance.client_cui,''),'\\D','','g')=regexp_replace(coalesce(v_final_cui,''),'\\D','','g')
        and lower(trim(coalesce(v_advance.client_adresa,'')))=lower(trim(coalesce(v_final_address,'')))
      )
    ) then raise exception 'Factura de avans % % aparține altui client.',v_advance.serie,v_advance.numar; end if;
    select coalesce(sum(suma),0)::numeric(14,2) into v_used from contabilitate.facturi_avans_regularizari where factura_avans_id=v_advance_id;
    v_available := greatest(round(v_advance.total-v_used,2),0);
    if v_available <= 0 then raise exception 'Factura de avans % % a fost deja regularizată integral.',v_advance.serie,v_advance.numar; end if;
    insert into contabilitate.facturi_avans_regularizari(factura_avans_id,factura_finala_id,suma,created_by)
    values(v_advance_id,v_invoice_id,v_available,auth.uid());
    v_deduction := v_deduction + v_available;
  end loop;
  if v_deduction > v_final_total then raise exception 'Avansul selectat (% lei) depășește valoarea facturii finale (% lei).',v_deduction,v_final_total; end if;
  update contabilitate.facturi set total_fara_tva=round(total_fara_tva-v_deduction,2),total=round(total-v_deduction,2),updated_at=now() where id=v_invoice_id;
  return v_invoice || jsonb_build_object('total_brut',v_final_total,'avans_regularizat',v_deduction,'total',round(v_final_total-v_deduction,2));
end;
$$;