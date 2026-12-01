require('dotenv').config({ path: '.env.local' });
const { transcribeAudio } = require('../src/lib/ai/transcribe');

async function testReal() {
  const url1 = 'https://rffogmwuoaxtvtazbnla.supabase.co/storage/v1/object/public/chat-media/account-573c246b-fcff-4b33-9ad7-06b346531376/inbound/1636325744518784-audio-1793866331.ogg';
  const res1 = await fetch(url1);
  const buf1 = Buffer.from(await res1.arrayBuffer());

  console.log('Testing audio 1 transcription via transcribeAudio...');
  const t1 = await transcribeAudio({
    buffer: buf1,
    mimeType: 'audio/ogg',
    geminiApiKey: process.env.GEMINI_API_KEY,
  });
  console.log('Result 1:', t1);

  const url2 = 'https://rffogmwuoaxtvtazbnla.supabase.co/storage/v1/object/public/chat-media/account-573c246b-fcff-4b33-9ad7-06b346531376/inbound/1161180162996859-audio-1793866433.ogg';
  const res2 = await fetch(url2);
  const buf2 = Buffer.from(await res2.arrayBuffer());

  console.log('Testing audio 2 transcription via transcribeAudio...');
  const t2 = await transcribeAudio({
    buffer: buf2,
    mimeType: 'audio/ogg',
    geminiApiKey: process.env.GEMINI_API_KEY,
  });
  console.log('Result 2:', t2);
}

testReal().catch(console.error);
