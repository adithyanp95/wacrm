require('dotenv').config({ path: '.env.local' });
const { createClient } = require('@supabase/supabase-js');
const crypto = require('crypto');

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
  return encryptedText;
}

async function run() {
  const supabase = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL, process.env.SUPABASE_SERVICE_ROLE_KEY);
  const { data: config } = await supabase.from('ai_configs').select('api_key').single();
  const openaiKey = decrypt(config.api_key);
  const geminiKey = process.env.GEMINI_API_KEY;

  // The audio from today that had broken output:
  const url = 'https://rffogmwuoaxtvtazbnla.supabase.co/storage/v1/object/public/chat-media/account-573c246b-fcff-4b33-9ad7-06b346531376/inbound/1636325744518784-audio-1793866331.ogg';
  const audioRes = await fetch(url);
  const buffer = Buffer.from(await audioRes.arrayBuffer());

  // 1. Whisper test
  const blob = new Blob([new Uint8Array(buffer)], { type: 'audio/ogg' });
  const formData = new FormData();
  formData.append('file', blob, 'audio.ogg');
  formData.append('model', 'whisper-1');
  formData.append('prompt', 'Malayalam and Manglish customer voice note (മലയാളം, Manglish). Topics: Local SEO, Google Maps 3-Pack, SEO packages, pricing, details, ethra maasam, business growth, client inquiry, സംഭാഷണം, പാക്കേജുകൾ, ഡിജിറ്റൽ മാർക്കറ്റിംഗ്, ഡീറ്റെയിൽസ്.');

  const whisperRes = await fetch('https://api.openai.com/v1/audio/transcriptions', {
    method: 'POST',
    headers: { Authorization: `Bearer ${openaiKey}` },
    body: formData
  });
  const whisperData = await whisperRes.json();
  console.log('WHISPER RESULT:', whisperData.text);

  // 2. Gemini test
  const base64Data = buffer.toString('base64');
  const endpoint = `https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash:generateContent?key=${geminiKey}`;
  const geminiRes = await fetch(endpoint, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      contents: [{
        parts: [
          { inlineData: { mimeType: 'audio/ogg', data: base64Data } },
          { text: 'Listen carefully to this WhatsApp voice message and transcribe it verbatim.\n- The speaker is speaking in Malayalam, Manglish (Malayalam mixed with English), or English.\n- Transcribe Malayalam words in clear, grammatically correct Malayalam script (മലയാളം ലിപി).\n- Retain common English business, marketing, or technical terms in English (e.g. Meta Ads, Facebook, Instagram, package, pricing, details).\n- Do NOT summarize, explain, or reply to the audio. Output ONLY the exact transcribed text.' }
        ]
      }]
    })
  });
  const geminiData = await geminiRes.json();
  console.log('GEMINI RESULT:', geminiData.candidates?.[0]?.content?.parts?.[0]?.text?.trim());
}

run();
