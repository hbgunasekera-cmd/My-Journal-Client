-- Consolidate previous Plan Function visit labels under Route Planner.
update public.page_visits
set page_path = 'Route Planner'
where lower(btrim(page_path)) in (
  'plan function',
  '/plan function',
  '/plan',
  '/route-planner',
  'route planner',
  '/route planner'
);
