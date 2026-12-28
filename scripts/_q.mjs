import './lib/load-env.mjs';
const ref = process.env['SUPABASE_PROJECT_REF_' + (process.argv[2] || 'dev').toUpperCase()];
const r = await fetch(`https://api.supabase.com/v1/projects/${ref}/database/query`, { method: 'POST', headers: { Authorization: `Bearer ${process.env.SUPABASE_CSD_CONSTRUCTORA_TOKEN}`, 'Content-Type': 'application/json' }, body: JSON.stringify({ query: process.argv[3] }) });
console.log(await r.text());
