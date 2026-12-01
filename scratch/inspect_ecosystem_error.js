const { createClient } = require('@supabase/supabase-js');
const crypto = require('crypto');
require('dotenv').config({ path: '.env.local' });

const ENCRYPTION_KEY = process.env.ENCRYPTION_KEY;
function decrypt(encryptedText) {
  const parts = encryptedText.split(':');
  if (parts.length === 3) {
    const [ivHex, ctHex, tagHex] = parts;
    const iv = Buffer.from(ivHex, 'hex');
    const authTag = Buffer.from(tagHex, 'hex');
    const decipher = crypto.createDecipheriv('aes-256-gcm', Buffer.from(ENCRYPTION_KEY, 'hex'), iv);
    decipher.setAuthTag(authTag);
    let decrypted = decipher.update(ctHex, 'hex', 'utf8');
    decrypted += decipher.final('utf8');
    return decrypted;
  }
  throw new Error('Unknown format');
}

async function inspect() {
  const supabase = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL, process.env.SUPABASE_SERVICE_ROLE_KEY);
  
  // 1. Check recent messages with errors
  const { data: errorMsgs } = await supabase.from('messages')
    .select('id, conversation_id, content_type, template_name, status, error_code, error_title, error_details, created_at')
    .not('error_title', 'is', null)
    .order('created_at', { ascending: false })
    .limit(5);
  console.log('Error Messages in DB:', JSON.stringify(errorMsgs, null, 2));

  // 2. Check contacts/conversations for these error messages
  if (errorMsgs && errorMsgs.length > 0) {
    const convIds = errorMsgs.map(m => m.conversation_id);
    const { data: convs } = await supabase.from('conversations').select('id, contact_id').in('id', convIds);
    console.log('Conversations:', convs);
    if (convs && convs.length > 0) {
      const contactIds = convs.map(c => c.contact_id);
      const { data: contacts } = await supabase.from('contacts').select('id, name, phone').in('id', contactIds);
      console.log('Contacts who received error:', contacts);
    }
  }

  // 3. Check WhatsApp phone number health & tier on Meta
  const { data: config } = await supabase.from('whatsapp_config').select('phone_number_id, access_token').single();
  const token = decrypt(config.access_token);
  const res = await fetch(`https://graph.facebook.com/v21.0/${config.phone_number_id}?fields=display_phone_number,verified_name,quality_rating,messaging_limit_tier,status`, {
    headers: { Authorization: `Bearer ${token}` }
  });
  const phoneInfo = await res.json();
  console.log('WABA Phone Info:', JSON.stringify(phoneInfo, null, 2));
}

inspect();
