create table if not exists contabilitate.facturi_avans_regularizari (
  id uuid primary key default gen_random_uuid(),
  factura_avans_id uuid not null references contabilitate.facturi(id) on delete restrict,
  factura_finala_id uuid not null references contabilitate.facturi(id) on delete restrict,
  suma numeric(14,2) not null check (suma > 0),
  created_by uuid references auth.users(id),
  created_at timestamptz not null default now(),
  constraint facturi_avans_regularizari_distincte check (factura_avans_id <> factura_finala_id),
  constraint facturi_avans_regularizari_unice unique (factura_avans_id, factura_finala_id)
);
create index if not exists facturi_avans_regularizari_finala_idx on contabilitate.facturi_avans_regularizari(factura_finala_id);
create index if not exists facturi_avans_regularizari_avans_idx on contabilitate.facturi_avans_regularizari(factura_avans_id);
alter table contabilitate.facturi_avans_regularizari enable row level security;
revoke all on table contabilitate.facturi_avans_regularizari from public, anon, authenticated;

create or replace function public.app_issue_invoice_advance_v1(
  p_client jsonb, p_linii jsonb, p_data date, p_scadenta date, p_observatii text, p_data_prestarii date
) returns jsonb
language plpgsql security definer set search_path = public, contabilitate
as $$
declare v_invoice jsonb; v_id uuid;
begin
  if auth.uid() is distinct from '18bd609e-4ad7-4896-bb6a-b5a1358f7495'::uuid
     or coalesce(auth.jwt()->>'aal','aal1') <> 'aal2' then
    raise exception 'Acces neautorizat';
  end if;
  if p_data_prestarii is null then raise exception 'Completează data încasării avansului.'; end if;
  v_invoice := public.app_issue_invoice_v2(p_client,p_linii,p_data,p_scadenta,p_observatii,p_data_prestarii);
  v_id := (v_invoice->>'id')::uuid;
  update contabilitate.facturi set tip_document='avans' where id=v_id;
  return v_invoice || jsonb_build_object('tip_document','avans');
end;
$$;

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
    if v_advance.tip_document <> 'avans' or v_advance.deleted_at is not null or v_advance.status='anulata' then
      raise exception 'Documentul % % nu este o factură de avans activă.',v_advance.serie,v_advance.numar;
    end if;
    if not (
      v_advance.client_id = v_final_client_id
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
  if v_deduction >= v_final_total then raise exception 'Avansul selectat (% lei) trebuie să fie mai mic decât valoarea facturii finale (% lei).',v_deduction,v_final_total; end if;
  update contabilitate.facturi set total_fara_tva=round(total_fara_tva-v_deduction,2),total=round(total-v_deduction,2),updated_at=now() where id=v_invoice_id;
  return v_invoice || jsonb_build_object('total_brut',v_final_total,'avans_regularizat',v_deduction,'total',round(v_final_total-v_deduction,2));
end;
$$;

create or replace function public.app_bootstrap()
returns jsonb language plpgsql security definer set search_path = public, contabilitate
as $function$
begin
 if auth.uid() is distinct from '18bd609e-4ad7-4896-bb6a-b5a1358f7495'::uuid
    or coalesce(auth.jwt()->>'aal','aal1') <> 'aal2' then raise exception 'Acces neautorizat'; end if;
 return jsonb_build_object(
  'clients',coalesce((select jsonb_agg(to_jsonb(c) order by c.denumire) from contabilitate.clienti c where c.activ),'[]'::jsonb),
  'invoices',coalesce((
   select jsonb_agg(to_jsonb(f)||jsonb_build_object(
    'total_incasat',coalesce(p.total_incasat,0),
    'rest_de_plata',greatest(round(f.total-coalesce(p.total_incasat,0),2),0),
    'status_incasare',case when coalesce(p.total_incasat,0)>=f.total then 'achitata' when coalesce(p.total_incasat,0)>0 then 'partial' else 'neachitata' end,
    'avans_total_regularizat',coalesce(a.total_regularizat,0),
    'avans_disponibil',case when f.tip_document='avans' then greatest(round(f.total-coalesce(a.total_regularizat,0),2),0) else 0 end,
    'total_avans_regularizat_pe_factura',coalesce(r.total_regularizat,0)
   ) order by f.created_at desc)
   from contabilitate.facturi f
   left join (select factura_id,sum(suma)::numeric(14,2) total_incasat from contabilitate.incasari group by factura_id) p on p.factura_id=f.id
   left join (select factura_avans_id,sum(suma)::numeric(14,2) total_regularizat from contabilitate.facturi_avans_regularizari group by factura_avans_id) a on a.factura_avans_id=f.id
   left join (select factura_finala_id,sum(suma)::numeric(14,2) total_regularizat from contabilitate.facturi_avans_regularizari group by factura_finala_id) r on r.factura_finala_id=f.id
   where f.deleted_at is null
  ),'[]'::jsonb)
 );
end;
$function$;

create or replace function public.app_get_invoice(p_id uuid)
returns jsonb language plpgsql security definer set search_path = public, contabilitate
as $function$
declare f jsonb; l jsonb; p jsonb; a jsonb; v_paid numeric(14,2); v_total numeric(14,2); v_advance_total numeric(14,2);
begin
  if auth.uid() is distinct from '18bd609e-4ad7-4896-bb6a-b5a1358f7495'::uuid or coalesce(auth.jwt()->>'aal','aal1') <> 'aal2' then raise exception 'Acces neautorizat'; end if;
  select to_jsonb(x),x.total into f,v_total from contabilitate.facturi x where x.id=p_id;
  if f is null then raise exception 'Factura nu a fost găsită.'; end if;
  select coalesce(jsonb_agg(to_jsonb(x) order by x.pozitie),'[]'::jsonb) into l from contabilitate.linii_factura x where x.factura_id=p_id;
  select coalesce(sum(x.suma),0)::numeric(14,2),
         coalesce(jsonb_agg(jsonb_build_object('id',x.id,'data_incasarii',x.data_incasarii,'suma',x.suma,'metoda',x.metoda,'referinta',x.referinta,'observatii',x.observatii) order by x.data_incasarii,x.created_at),'[]'::jsonb)
    into v_paid,p from contabilitate.incasari x where x.factura_id=p_id;
  select coalesce(sum(r.suma),0)::numeric(14,2),
         coalesce(jsonb_agg(jsonb_build_object('id',r.id,'factura_avans_id',r.factura_avans_id,'suma',r.suma,'serie',av.serie,'numar',av.numar,'data_document',av.data_document) order by av.data_document,av.serie,av.numar),'[]'::jsonb)
    into v_advance_total,a
  from contabilitate.facturi_avans_regularizari r join contabilitate.facturi av on av.id=r.factura_avans_id where r.factura_finala_id=p_id;
  return f || jsonb_build_object('items',l,'incasari',p,'regularizari_avans',a,'total_avans_regularizat',v_advance_total,'total_brut',round(v_total+v_advance_total,2),
    'total_incasat',v_paid,'rest_de_plata',greatest(round(v_total-v_paid,2),0),
    'status_incasare',case when v_paid>=v_total then 'achitata' when v_paid>0 then 'partial' else 'neachitata' end);
end;
$function$;

revoke all on function public.app_issue_invoice_advance_v1(jsonb,jsonb,date,date,text,date) from public, anon;
grant execute on function public.app_issue_invoice_advance_v1(jsonb,jsonb,date,date,text,date) to authenticated;
revoke all on function public.app_issue_invoice_final_v1(jsonb,jsonb,date,date,text,date,uuid[]) from public, anon;
grant execute on function public.app_issue_invoice_final_v1(jsonb,jsonb,date,date,text,date,uuid[]) to authenticated;
