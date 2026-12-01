require('dotenv').config({ path: '.env.local' });
const { createClient } = require('@supabase/supabase-js');

const sb = createClient(
  process.env.NEXT_PUBLIC_SUPABASE_URL,
  process.env.SUPABASE_SERVICE_ROLE_KEY
);

async function run() {
  const { data: usageLogs, error: logErr } = await sb
    .from('ai_usage_log')
    .select('*')
    .order('created_at', { ascending: false })
    .limit(5);

  console.log('AI Usage Logs:', JSON.stringify(usageLogs, null, 2));

  // Let's also look for recent bot messages
  const { data: botMessages, error: msgErr } = await sb
    .from('messages')
    .select('id, conversation_id, content_text, sender_type, created_at, content_type')
    .eq('sender_type', 'bot')
    .order('created_at', { ascending: false })
    .limit(5);

  console.log('Recent Bot Messages:', JSON.stringify(botMessages, null, 2));
}

run().catch(console.error);
