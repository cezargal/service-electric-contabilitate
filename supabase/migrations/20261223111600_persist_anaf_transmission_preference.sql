-- Persist the SPV transmission preference selected in the invoice settings.
alter table contabilitate.setari_facturare
  add column if not exists transmitere_spv text not null default 'manual';

alter table contabilitate.setari_facturare
  drop constraint if exists setari_facturare_transmitere_spv_check;

alter table contabilitate.setari_facturare
  add constraint setari_facturare_transmitere_spv_check
  check (transmitere_spv in ('manual','automat'));

create or replace function public.app_save_company_settings(p_profile jsonb, p_invoice jsonb)
returns jsonb
language plpgsql
security definer
set search_path to ''
as $function$
declare
  v_model text;
  v_days integer;
  v_footer text;
  v_transmission text;
begin
  if auth.uid() is distinct from '18bd609e-4ad7-4896-bb6a-b5a1358f7495'::uuid
     or coalesce(auth.jwt()->>'aal','aal1') <> 'aal2' then
    raise exception 'Acces neautorizat';
  end if;
  if jsonb_typeof(p_profile) <> 'object' or jsonb_typeof(p_invoice) <> 'object' then
    raise exception 'Date invalide';
  end if;

  update contabilitate.profil_ii set
    titular = coalesce(nullif(btrim(p_profile->>'titular'),''),titular),
    denumire = coalesce(nullif(btrim(p_profile->>'denumire'),''),denumire),
    forma_juridica = coalesce(nullif(btrim(p_profile->>'forma_juridica'),''),forma_juridica),
    cui = coalesce(nullif(btrim(p_profile->>'cui'),''),cui),
    nr_reg_com = coalesce(nullif(btrim(p_profile->>'nr_reg_com'),''),nr_reg_com),
    sediu = coalesce(nullif(btrim(p_profile->>'sediu'),''),sediu),
    localitate = coalesce(nullif(btrim(p_profile->>'localitate'),''),localitate),
    judet = coalesce(nullif(btrim(p_profile->>'judet'),''),judet),
    email = coalesce(nullif(btrim(p_profile->>'email'),''),email),
    telefon = coalesce(nullif(btrim(p_profile->>'telefon'),''),telefon),
    banca = coalesce(nullif(btrim(p_profile->>'banca'),''),banca),
    iban = coalesce(nullif(btrim(p_profile->>'iban'),''),iban),
    updated_at = now()
  where id=1;

  v_model := coalesce(p_invoice->>'model_factura','modern');
  if v_model not in ('clasic','modern','premium') then
    raise exception 'Model factură invalid';
  end if;
  v_days := greatest(0,least(365,coalesce((p_invoice->>'termen_plata_zile')::integer,0)));
  v_footer := left(coalesce(p_invoice->>'text_subsol',''),1000);
  v_transmission := coalesce(p_invoice->>'transmitere_spv','manual');
  if v_transmission not in ('manual','automat') then
    raise exception 'Mod transmitere SPV invalid';
  end if;

  insert into contabilitate.setari_facturare
    (id,model_factura,termen_plata_zile,text_subsol,transmitere_spv,updated_at)
  values
    (1,v_model,v_days,v_footer,v_transmission,now())
  on conflict(id) do update set
    model_factura=excluded.model_factura,
    termen_plata_zile=excluded.termen_plata_zile,
    text_subsol=excluded.text_subsol,
    transmitere_spv=excluded.transmitere_spv,
    updated_at=now();

  return public.app_get_company_settings();
end;
$function$;
