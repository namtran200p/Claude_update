alter table pixel_ai_keys
  add column if not exists sort_order integer;

with ordered_keys as (
  select id, row_number() over (order by created_at, id) - 1 as next_order
  from pixel_ai_keys
)
update pixel_ai_keys
set sort_order = ordered_keys.next_order
from ordered_keys
where pixel_ai_keys.id = ordered_keys.id
  and pixel_ai_keys.sort_order is null;

alter table pixel_ai_keys
  alter column sort_order set default 0,
  alter column sort_order set not null;

create index if not exists pixel_ai_keys_user_order_idx
  on pixel_ai_keys (user_id, sort_order, created_at);
