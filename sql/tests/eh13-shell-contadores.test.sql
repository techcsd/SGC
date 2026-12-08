do $$ begin
  assert has_function_privilege('authenticated','sgc.shell_contadores()','execute'), 'authenticated';
  assert not has_function_privilege('anon','sgc.shell_contadores()','execute'), 'anon no';
  assert jsonb_typeof(sgc.shell_contadores()) = 'object', 'objeto';
end $$;
