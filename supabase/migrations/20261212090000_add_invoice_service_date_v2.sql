alter table contabilitate.facturi
  add column if not exists data_prestarii date;

comment on column contabilitate.facturi.data_prestarii is
  'Data livrarii/prestarii serviciilor sau data incasarii avansului, pentru documentul fiscal.';

create function public.app_issue_invoice_v2(
  p_client jsonb,
  p_linii jsonb,
  p_data date,
  p_scadenta date,
  p_observatii text,
  p_data_prestarii date
)
returns jsonb
language plpgsql
security definer
set search_path to 'public','contabilitate'
as $function$
declare
  v_invoice jsonb;
  v_uid uuid := auth.uid();
begin
  if v_uid is distinct from '18bd609e-4ad7-4896-bb6a-b5a1358f7495'::uuid
     or coalesce(auth.jwt()->>'aal','aal1') <> 'aal2' then
    raise exception 'Acces neautorizat';
  end if;
  if p_data_prestarii is null then
    raise exception 'Completează data livrării/prestării sau a încasării avansului.';
  end if;
  v_invoice := contabilitate.emite_factura(p_client,p_linii,p_data,p_scadenta,p_observatii);
  update contabilitate.facturi set data_prestarii=p_data_prestarii where id=(v_invoice->>'id')::uuid;
  return v_invoice || jsonb_build_object('data_prestarii',p_data_prestarii);
end;
$function$;

revoke execute on function public.app_issue_invoice_v2(jsonb,jsonb,date,date,text,date) from public, anon;
grant execute on function public.app_issue_invoice_v2(jsonb,jsonb,date,date,text,date) to authenticated;

create function public.app_issue_intervention_invoice_v2(
  p_client jsonb,
  p_linii jsonb,
  p_data date,
  p_scadenta date,
  p_observatii text,
  p_ticket_id bigint,
  p_fisa_id bigint,
  p_data_prestarii date
)
returns jsonb
language plpgsql
security definer
set search_path to 'public','contabilitate'
as $function$
declare
  v_ticket_id bigint;
  v_facturat boolean;
  v_existing_numar text;
  v_invoice jsonb;
  v_invoice_id uuid;
begin
  if auth.uid() is distinct from '18bd609e-4ad7-4896-bb6a-b5a1358f7495'::uuid
     or coalesce(auth.jwt()->>'aal','aal1') <> 'aal2' then
    raise exception 'Acces neautorizat';
  end if;
  if p_data_prestarii is null then
    raise exception 'Completează data livrării/prestării sau a încasării avansului.';
  end if;

  select f.deranjament_id, f.facturat, f.factura_numar
    into v_ticket_id, v_facturat, v_existing_numar
  from public.fise_interventie f
  where f.id=p_fisa_id
  for update;

  if v_ticket_id is null or v_ticket_id<>p_ticket_id then
    raise exception 'Fișa de intervenție nu aparține tichetului selectat.';
  end if;
  if coalesce(v_facturat,false) or nullif(trim(v_existing_numar),'') is not null then
    raise exception 'Fișa este deja marcată ca facturată. Verifică numărul facturii înainte de o nouă emitere.';
  end if;
  if exists(select 1 from contabilitate.facturi_surse s where s.fisa_interventie_id=p_fisa_id) then
    raise exception 'Există deja o factură asociată acestei fișe.';
  end if;

  v_invoice := public.app_issue_invoice_v2(p_client,p_linii,p_data,p_scadenta,p_observatii,p_data_prestarii);
  v_invoice_id := (v_invoice->>'id')::uuid;

  insert into contabilitate.facturi_surse(factura_id,tichet_id,fisa_interventie_id)
  values(v_invoice_id,p_ticket_id,p_fisa_id);

  update public.fise_interventie
  set facturat=true,
      factura_serie=v_invoice->>'serie',
      factura_numar=v_invoice->>'numar',
      factura_data=now(),
      factura_link='https://factura.service-electric.ro/?invoice_id='||v_invoice_id::text,
      updated_at=now()
  where id=p_fisa_id;

  return v_invoice || jsonb_build_object(
    'ticket_id',p_ticket_id,
    'fisa_id',p_fisa_id,
    'factura_link','https://factura.service-electric.ro/?invoice_id=' || v_invoice_id::text
  );
end;
$function$;

revoke execute on function public.app_issue_intervention_invoice_v2(jsonb,jsonb,date,date,text,bigint,bigint,date) from public, anon;
grant execute on function public.app_issue_intervention_invoice_v2(jsonb,jsonb,date,date,text,bigint,bigint,date) to authenticated;
