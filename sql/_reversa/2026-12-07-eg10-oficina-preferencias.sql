alter table sgc.usuario_preferencias drop column if exists oficina_prefs; drop function if exists sgc.mi_oficina_prefs(); drop function if exists sgc.set_mi_oficina_pref(text, text);
