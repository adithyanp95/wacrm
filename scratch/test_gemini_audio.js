require('dotenv').config({ path: '.env.local' });

async function transcribeWithGemini(buffer, apiKey) {
  const base64Data = Buffer.from(buffer).toString('base64');
  const endpoint = `https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash:generateContent?key=${apiKey}`;

  const prompt = 'Listen carefully to this WhatsApp voice message and transcribe it verbatim.\n' +
    '- The speaker is speaking in Malayalam, Manglish (Malayalam mixed with English), or English.\n' +
    '- Transcribe Malayalam words in clear, grammatically correct Malayalam script (മലയാളം ലിപി).\n' +
    '- Retain common English business, marketing, or technical terms in English (e.g. Local SEO, Google Maps, package, pricing, audit, details, ranking).\n' +
    '- Do NOT summarize, explain, or reply to the audio. Output ONLY the exact transcribed text.';

  const res = await fetch(endpoint, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      contents: [
        {
          parts: [
            {
              inlineData: {
                mimeType: 'audio/ogg',
                data: base64Data
              }
            },
            {
              text: prompt
            }
          ]
        }
      ]
    })
  });

  console.log('Gemini HTTP Status:', res.status);
  const data = await res.json();
  if (data.error) {
    console.error('Gemini error:', data.error);
    return null;
  }
  return data.candidates?.[0]?.content?.parts?.[0]?.text?.trim() || null;
}

async function run() {
  const url1 = 'https://rffogmwuoaxtvtazbnla.supabase.co/storage/v1/object/public/chat-media/account-573c246b-fcff-4b33-9ad7-06b346531376/inbound/1636325744518784-audio-1793866331.ogg';
  const res1 = await fetch(url1);
  const buf1 = Buffer.from(await res1.arrayBuffer());
  console.log('Audio 1 bytes:', buf1.length);
  const t1 = await transcribeWithGemini(buf1, process.env.GEMINI_API_KEY);
  console.log('Audio 1 Transcript:', t1);

  const url2 = 'https://rffogmwuoaxtvtazbnla.supabase.co/storage/v1/object/public/chat-media/account-573c246b-fcff-4b33-9ad7-06b346531376/inbound/1161180162996859-audio-1793866433.ogg';
  const res2 = await fetch(url2);
  const buf2 = Buffer.from(await res2.arrayBuffer());
  console.log('\nAudio 2 bytes:', buf2.length);
  const t2 = await transcribeWithGemini(buf2, process.env.GEMINI_API_KEY);
  console.log('Audio 2 Transcript:', t2);
}

run();
