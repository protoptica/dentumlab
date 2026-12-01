-- Prefer a unique established supplier mapping among compatible candidates.
-- Keep ambiguous mappings and different pack sizes separate.
create or replace function public.reuse_material(p_lab uuid,p_supplier uuid,p_name text,p_unit text,p_factor numeric) returns uuid
language plpgsql security invoker set search_path=public as $$
declare matches uuid[]; known uuid[];
begin
perform pg_advisory_xact_lock(hashtextextended(p_lab::text,0));
select array_agg(m.id) into matches from material m
where m.lab_id=p_lab and (material_key(m.name)=material_key(p_name) or exists(select 1 from supplier_material_alias a where a.material_id=m.id and a.lab_id=p_lab and a.supplier_id=p_supplier and material_key(a.original_name)=material_key(p_name))) and material_key(m.unit)=material_key(p_unit)
and (case when p_factor is null then trim(m.pack)=''
else case when m.pack ~ '^\s*[0-9]+([.,][0-9]+)?\s+'
then replace(substring(m.pack from '^\s*([0-9]+(?:[.,][0-9]+)?)'),',','.')::numeric=p_factor
and material_key(regexp_replace(m.pack,'^\s*[0-9]+([.,][0-9]+)?\s+',''))=material_key(p_unit)
else false end end);
if cardinality(matches)>1 then
  select array_agg(distinct a.material_id) into known
  from supplier_material_alias a
  where a.lab_id=p_lab and a.supplier_id=p_supplier
    and a.material_id=any(matches)
    and material_key(a.original_name)=material_key(p_name);
  if cardinality(known)=1 then return known[1]; end if;
  raise exception 'Для строки «%» найдено несколько карточек с одинаковой фасовкой. Выберите материал в этой строке счёта.',p_name;
end if;
return matches[1];
end$$;
revoke all on function reuse_material(uuid,uuid,text,text,numeric) from public,anon,authenticated;
grant execute on function reuse_material(uuid,uuid,text,text,numeric) to service_role;
