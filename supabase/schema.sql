-- Pehno (digital wardrobe): run once in the Supabase project "Pehno" -> SQL Editor -> Run.
-- Separate tables (wd_*) and a separate photo bucket. Each person only sees their own wardrobe.

create table if not exists wd_profile(
  owner uuid primary key default auth.uid() references auth.users(id) on delete cascade,
  person_photo text,                 -- your full-length photo, for try-on
  city text default 'Surat', lat numeric default 21.1702, lon numeric default 72.8311,
  created_at timestamptz not null default now()
);

create table if not exists wd_items(
  id uuid primary key default gen_random_uuid(),
  owner uuid not null default auth.uid() references auth.users(id) on delete cascade,
  photo_url text not null, thumb_url text,
  kind text not null default 'top' check (kind in ('top','bottom','layer')),   -- top = shirt/t-shirt, bottom = jeans/trousers, layer = jacket/blazer
  type text, name text, color text, color_hex text, pattern text, fit text,
  style text not null default 'casual' check (style in ('casual','formal','both')),
  max_wears int not null default 2,          -- wears before wash (shirt 2, jeans 7)
  wears int not null default 0,              -- wears since last wash
  total_wears int not null default 0,
  last_worn date,
  status text not null default 'clean' check (status in ('clean','worn','laundry')),
  next_on date,                              -- for a worn top: when to suggest it again
  note text,
  created_at timestamptz not null default now()
);

create table if not exists wd_plans(
  id uuid primary key default gen_random_uuid(),
  owner uuid not null default auth.uid() references auth.users(id) on delete cascade,
  day date not null, title text not null,
  top_id uuid references wd_items(id) on delete set null,
  bottom_id uuid references wd_items(id) on delete set null,
  layer_id uuid references wd_items(id) on delete set null,
  reason text, done boolean not null default false,
  created_at timestamptz not null default now()
);

create table if not exists wd_wears(
  id uuid primary key default gen_random_uuid(),
  owner uuid not null default auth.uid() references auth.users(id) on delete cascade,
  day date not null default current_date,
  top_id uuid references wd_items(id) on delete set null,
  bottom_id uuid references wd_items(id) on delete set null,
  layer_id uuid references wd_items(id) on delete set null,
  plan_id uuid references wd_plans(id) on delete set null,
  created_at timestamptz not null default now(),
  unique(owner, day)
);

create index if not exists wd_items_owner on wd_items(owner);
create index if not exists wd_plans_owner on wd_plans(owner, day);
create index if not exists wd_wears_owner on wd_wears(owner, day);

alter table wd_profile enable row level security;
alter table wd_items enable row level security;
alter table wd_plans enable row level security;
alter table wd_wears enable row level security;
do $$ declare t text; begin
  foreach t in array array['wd_profile','wd_items','wd_plans','wd_wears'] loop
    execute format('drop policy if exists own on %I', t);
    execute format('create policy own on %I for all to authenticated using (owner = auth.uid()) with check (owner = auth.uid())', t);
  end loop;
end $$;
grant select, insert, update, delete on wd_profile, wd_items, wd_plans, wd_wears to authenticated;

-- record today's outfit in one go: counts the wear, sends things to laundry when they hit their limit
create or replace function wd_wear(p_top uuid, p_bottom uuid, p_layer uuid, p_plan uuid, p_day date)
returns void language plpgsql security invoker set search_path = public as $$
declare i uuid;
begin
  insert into wd_wears(day, top_id, bottom_id, layer_id, plan_id) values (p_day, p_top, p_bottom, p_layer, p_plan)
    on conflict (owner, day) do update set top_id = excluded.top_id, bottom_id = excluded.bottom_id, layer_id = excluded.layer_id, plan_id = excluded.plan_id;
  foreach i in array array[p_top, p_bottom, p_layer] loop
    if i is null then continue; end if;
    update wd_items set wears = wears + 1, total_wears = total_wears + 1, last_worn = p_day, next_on = null,
      status = case when wears + 1 >= max_wears then 'laundry' else 'worn' end
      where id = i and owner = auth.uid();
  end loop;
  if p_plan is not null then update wd_plans set done = true where id = p_plan and owner = auth.uid(); end if;
end $$;
grant execute on function wd_wear(uuid, uuid, uuid, uuid, date) to authenticated;

-- photos: public bucket, each person writes only inside their own folder (wardrobe/<user id>/...)
insert into storage.buckets(id, name, public) values ('wardrobe', 'wardrobe', true) on conflict (id) do nothing;
drop policy if exists wd_add on storage.objects;
create policy wd_add on storage.objects for insert to authenticated with check (bucket_id = 'wardrobe' and (storage.foldername(name))[1] = auth.uid()::text);
drop policy if exists wd_sel on storage.objects;
create policy wd_sel on storage.objects for select to authenticated using (bucket_id = 'wardrobe' and (storage.foldername(name))[1] = auth.uid()::text);
drop policy if exists wd_del on storage.objects;
create policy wd_del on storage.objects for delete to authenticated using (bucket_id = 'wardrobe' and (storage.foldername(name))[1] = auth.uid()::text);
