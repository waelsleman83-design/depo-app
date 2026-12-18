-- انسخ هالملف كله والصقه في Supabase → SQL Editor → Run
-- Copy all of this into Supabase → SQL Editor → Run

create table if not exists public.docs (
  col text not null,
  id text not null,
  data jsonb not null,
  updated_at timestamptz not null default now(),
  primary key (col, id)
);

alter table public.docs enable row level security;

-- السماح للموظفين المسجلين باستعمال الجدول (ضروري إذا ما انعلّم Grant API access)
grant usage on schema public to authenticated;
grant select, insert, update, delete on public.docs to authenticated;
revoke all on public.docs from anon;

-- فقط الموظفين المسجلين (اللي إنت بتضيفهم) بيقدروا يقرأوا ويكتبوا
drop policy if exists "staff read" on public.docs;
drop policy if exists "staff write" on public.docs;
create policy "staff read"  on public.docs for select to authenticated using (true);
create policy "staff write" on public.docs for all    to authenticated using (true) with check (true);

-- زيادة / إنقاص المخزون بشكل آمن حتى لو اتنين عم يمسحوا بنفس اللحظة
create or replace function public.add_stock(p_id text, p_shelf text, p_barcode text, p_delta int)
returns void language plpgsql security invoker as $$
begin
  insert into public.docs (col, id, data)
  values ('stock', p_id, jsonb_build_object('shelf', p_shelf, 'barcode', p_barcode,
          'qty', greatest(p_delta, 0), 'at', (extract(epoch from now()) * 1000)::bigint))
  on conflict (col, id) do update
    set data = jsonb_set(jsonb_set(public.docs.data, '{qty}',
                 to_jsonb(greatest(0, coalesce((public.docs.data->>'qty')::int, 0) + p_delta))),
               '{at}', to_jsonb((extract(epoch from now()) * 1000)::bigint)),
        updated_at = now();
end $$;
grant execute on function public.add_stock(text, text, text, int) to authenticated;

-- تحديث مباشر بين الأجهزة
alter table public.docs replica identity full;
do $$ begin
  alter publication supabase_realtime add table public.docs;
exception when duplicate_object then null; end $$;
