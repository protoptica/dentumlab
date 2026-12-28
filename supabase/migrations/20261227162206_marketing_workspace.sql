alter table public.lab_member add column is_developer boolean not null default false;
create function public.is_developer(p_lab uuid) returns boolean language sql stable security invoker set search_path=public as $$
select exists(select 1 from public.lab_member where lab_id=p_lab and user_id=auth.uid() and is_developer)
$$;
revoke all on function public.is_developer(uuid) from public,anon;
grant execute on function public.is_developer(uuid) to authenticated,service_role;
create table public.marketing_direction(lab_id uuid references public.lab on delete cascade,id text,title text not null,position integer not null default 0,primary key(lab_id,id));
create table public.marketing_project(lab_id uuid,id text,parent_id text not null,title text not null,position integer not null default 0,primary key(lab_id,id),foreign key(lab_id,parent_id) references public.marketing_direction(lab_id,id));
create table public.marketing_person(lab_id uuid references public.lab on delete cascade,id text,name text not null,position integer not null default 0,primary key(lab_id,id));
create table public.marketing_task(
 lab_id uuid,id text,title text not null check(length(trim(title)) between 1 and 500),parent_id text not null,
 status text not null default 'todo' check(status in ('todo','active','waiting','review','planned','done','cancelled')),
 last_open_status text not null default 'todo' check(last_open_status in ('todo','active','waiting','review','planned','cancelled')),
 description text not null default '' check(length(description)<=15000),due text,
 assignees text[] not null default '{}' check(cardinality(assignees)<=2 and array_position(assignees,null) is null and (cardinality(assignees)<2 or assignees[1]<>assignees[2])),
 events jsonb not null default '[]' check(jsonb_typeof(events)='array'),
 version integer not null default 1,created_at timestamptz not null default now(),updated_at timestamptz not null default now(),
 primary key(lab_id,id),foreign key(lab_id,parent_id) references public.marketing_project(lab_id,id)
);
create table public.marketing_sync(lab_id uuid primary key references public.lab on delete cascade,synced_at timestamptz not null);
create table public.marketing_source(lab_id uuid,task_id text,payload jsonb not null,primary key(lab_id,task_id),foreign key(lab_id,task_id) references public.marketing_task(lab_id,id) on delete cascade);
create table public.workspace_comment(
 id uuid primary key default gen_random_uuid(),lab_id uuid not null references public.lab on delete cascade,
 scope text not null check(length(scope) between 1 and 250),body text not null check(length(trim(body)) between 1 and 10000),
 is_hidden boolean not null default false,author_id uuid not null default auth.uid() references auth.users,
 author_name text not null default '' check(length(author_name)<=200),created_at timestamptz not null default now()
);
create index workspace_comment_scope on public.workspace_comment(lab_id,scope,created_at);
create table public.marketing_attachment(
 id uuid primary key default gen_random_uuid(),lab_id uuid not null,task_id text not null,name text not null check(length(name) between 1 and 500),
 storage_path text,url text,created_at timestamptz not null default now(),author_id uuid default auth.uid(),
 foreign key(lab_id,task_id) references public.marketing_task(lab_id,id) on delete cascade,
 check((storage_path is not null and url is null and split_part(storage_path,'/',1)=lab_id::text and split_part(storage_path,'/',2)=task_id)
 or (storage_path is null and url ~ '^https://[^[:space:]]+$'))
);
do $$declare t text;begin
foreach t in array array['marketing_direction','marketing_project','marketing_person','marketing_task','marketing_sync','marketing_source','workspace_comment','marketing_attachment'] loop
 execute format('alter table public.%I enable row level security',t);
 execute format('revoke all on public.%I from public,anon,authenticated',t);
 execute format('grant all on public.%I to service_role',t);
 execute format('grant select on public.%I to authenticated',t);
 if t not in ('marketing_source','workspace_comment') then
  execute format('create policy marketing_read on public.%I for select to authenticated using(public.is_member(lab_id))',t);
 end if;
end loop;end$$;
create policy developer_source_read on public.marketing_source for select to authenticated using(public.is_developer(lab_id));
create policy comment_read on public.workspace_comment for select to authenticated using(public.is_member(lab_id) and (not is_hidden or public.is_developer(lab_id)));
grant insert on public.workspace_comment to authenticated;
create policy comment_insert on public.workspace_comment for insert to authenticated with check(public.is_member(lab_id) and author_id=auth.uid() and (not is_hidden or public.is_developer(lab_id)));
grant insert on public.marketing_attachment to authenticated;
create policy attachment_insert on public.marketing_attachment for insert to authenticated with check(public.is_member(lab_id) and author_id=auth.uid());
create function public.marketing_snapshot(p_lab uuid) returns jsonb language plpgsql security invoker set search_path=public as $$
begin
if not is_member(p_lab) then raise exception 'Нет доступа';end if;
return jsonb_build_object(
 'directions',coalesce((select jsonb_agg(d order by d.position) from marketing_direction d where lab_id=p_lab),'[]'),
 'projects',coalesce((select jsonb_agg(p order by p.position) from marketing_project p where lab_id=p_lab),'[]'),
 'people',coalesce((select jsonb_agg(p order by p.position) from marketing_person p where lab_id=p_lab),'[]'),
 'tasks',coalesce((select jsonb_agg(t order by t.id) from marketing_task t where lab_id=p_lab),'[]'),
 'synced_at',(select synced_at from marketing_sync where lab_id=p_lab));
end$$;
create function public.marketing_save_task(p_lab uuid,p_id text,p_version integer,p_patch jsonb) returns jsonb language plpgsql security definer set search_path=public as $$
declare old marketing_task; next_status text; next_assignees text[]; result marketing_task; change_event jsonb;
begin
if not is_member(p_lab) then raise exception 'Нет доступа';end if;
if jsonb_typeof(p_patch)<>'object' then raise exception 'Некорректные данные';end if;
select * into old from marketing_task where lab_id=p_lab and id=p_id for update;
if found then
 if old.version<>p_version then raise exception 'Задача уже изменена. Обновите доску';end if;
else
 if p_version<>0 then raise exception 'Задача недоступна';end if;
 insert into marketing_task(lab_id,id,title,parent_id) values(p_lab,p_id,trim(p_patch->>'title'),p_patch->>'parent_id') returning * into old;
end if;
next_status:=coalesce(p_patch->>'status',old.status);
if p_patch ? 'completed' then
 next_status:=case when (p_patch->>'completed')::boolean then 'done' when old.status='done' then old.last_open_status else old.status end;
end if;
if p_patch ? 'assignees' then
 if jsonb_typeof(p_patch->'assignees')<>'array' then raise exception 'Выберите исполнителей';end if;
 select coalesce(array_agg(value),array[]::text[]) into next_assignees from jsonb_array_elements_text(p_patch->'assignees');
else next_assignees:=old.assignees;end if;
if cardinality(next_assignees)>2 or (select count(distinct x) from unnest(next_assignees) x)<>cardinality(next_assignees)
 or exists(select 1 from unnest(next_assignees) x where not exists(select 1 from marketing_person p where p.lab_id=p_lab and p.id=x)) then
 raise exception 'Выберите до двух разных исполнителей';end if;
change_event:=case when next_status<>old.status then jsonb_build_array(jsonb_build_object('date',now(),'from',old.status,'to',next_status,'user_id',auth.uid(),'text',case when next_status='done' then 'Выполнено' else 'Статус изменён' end)) else '[]'::jsonb end;
update marketing_task set
 title=case when p_patch ? 'title' then trim(p_patch->>'title') else old.title end,
 description=coalesce(p_patch->>'description',old.description),
 parent_id=coalesce(p_patch->>'parent_id',old.parent_id),
 due=case when p_patch ? 'due' then nullif(p_patch->>'due','') else old.due end,
 status=next_status,last_open_status=case when next_status='done' and old.status<>'done' then old.status else old.last_open_status end,
 assignees=next_assignees,events=old.events||change_event,version=old.version+1,updated_at=now()
 where lab_id=p_lab and id=p_id returning * into result;
return to_jsonb(result);
end$$;
revoke all on function public.marketing_snapshot(uuid),public.marketing_save_task(uuid,text,integer,jsonb) from public,anon;
grant execute on function public.marketing_snapshot(uuid),public.marketing_save_task(uuid,text,integer,jsonb) to authenticated,service_role;
insert into storage.buckets(id,name,public,file_size_limit) values('marketing-files','marketing-files',false,20971520);
create policy marketing_files_read on storage.objects for select to authenticated using(bucket_id='marketing-files' and exists(select 1 from public.marketing_task t where t.lab_id::text=split_part(name,'/',1) and t.id=split_part(name,'/',2) and public.is_member(t.lab_id)));
create policy marketing_files_insert on storage.objects for insert to authenticated with check(bucket_id='marketing-files' and exists(select 1 from public.marketing_task t where t.lab_id::text=split_part(name,'/',1) and t.id=split_part(name,'/',2) and public.is_member(t.lab_id)));
