-- Treat the Add Function route and Suggest Spot route as one visit category.
update public.page_visits
set page_path = 'Suggest Spot'
where lower(btrim(page_path)) in (
  'add function',
  '/add function',
  '/add',
  'suggest spot',
  '/suggest spot',
  '/suggest-spot'
);
