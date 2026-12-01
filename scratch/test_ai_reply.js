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

async function testAiReply(inputTrigger) {
  const supabase = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL, process.env.SUPABASE_SERVICE_ROLE_KEY);
  const { data: config } = await supabase.from('ai_configs').select('api_key, model, system_prompt').single();
  const apiKey = decrypt(config.api_key);

  const systemContent = `You are a customer-messaging assistant for a business that uses a WhatsApp CRM. You are shown the recent WhatsApp conversation between the business (assistant) and a customer (user). Write the next reply the business should send to the customer.

Guidelines: reply in the same language the customer is writing in; keep it concise and friendly, suitable for WhatsApp; never invent facts, prices, order numbers, availability, or promises that are not supported by the conversation or the business context below; output only the message text — no quotes, no "Reply:" label, no preamble.

You are replying automatically with no human in the loop. If you cannot confidently and safely help — the customer explicitly asks for a human, is upset or complaining, or the request needs information you do not have — reply with exactly [[HANDOFF]] and nothing else. A human agent will then take over. Prefer handing off over guessing.

Business context and instructions:
${config.system_prompt}`;

  const res = await fetch('https://api.openai.com/v1/chat/completions', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${apiKey}`
    },
    body: JSON.stringify({
      model: config.model,
      messages: [
        { role: 'system', content: systemContent },
        { role: 'assistant', content: '🎁 Get 50% OFF Meta Ads Management for the first 2 months!\n\nA Diwali special offer from Cybersenda, your digital marketing partner. 🪔\n\nReply META to know more!' },
        { role: 'user', content: inputTrigger }
      ],
      max_tokens: 300,
      temperature: 0.7
    })
  });

  const data = await res.json();
  console.log(`\n--- Test for trigger: "${inputTrigger}" ---`);
  console.log('AI Reply:', data.choices?.[0]?.message?.content);
}

async function run() {
  await testAiReply('Reply META');
  await testAiReply('replay meta');
}

run();
