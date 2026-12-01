require('dotenv').config({ path: '.env.local' });

async function listModels() {
  const url = `https://generativelanguage.googleapis.com/v1beta/models?key=${process.env.GEMINI_API_KEY}`;
  const res = await fetch(url);
  const data = await res.json();
  if (data.models) {
    console.log('Available models for this key:');
    for (const m of data.models) {
      if (m.supportedGenerationMethods?.includes('generateContent')) {
        console.log(m.name, m.displayName);
      }
    }
  } else {
    console.log('Error listing models:', data);
  }
}

listModels();
