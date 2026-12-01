require('dotenv').config({ path: '.env.local' });

async function testAudio(model) {
  const url1 = 'https://rffogmwuoaxtvtazbnla.supabase.co/storage/v1/object/public/chat-media/account-573c246b-fcff-4b33-9ad7-06b346531376/inbound/1636325744518784-audio-1793866331.ogg';
  const res1 = await fetch(url1);
  const buf1 = Buffer.from(await res1.arrayBuffer());
  const base64Data = buf1.toString('base64');

  const endpoint = `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent?key=${process.env.GEMINI_API_KEY}`;
  const res = await fetch(endpoint, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      contents: [{
        parts: [
          { inlineData: { mimeType: 'audio/ogg', data: base64Data } },
          { text: 'Transcribe this voice note verbatim in Malayalam script. Only return transcription.' }
        ]
      }]
    })
  });
  const data = await res.json();
  console.log(`[${model}] status:`, res.status, data.candidates?.[0]?.content?.parts?.[0]?.text?.trim() || data.error?.message);
}

async function run() {
  await testAudio('gemini-2.5-flash');
  await testAudio('gemini-flash-latest');
  await testAudio('gemini-3.5-flash');
}

run();
