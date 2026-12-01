require('dotenv').config({ path: '.env.local' });
const { createClient } = require('@supabase/supabase-js');
const { buildSystemPrompt } = require('../src/lib/ai/defaults');
const { buildConversationContext } = require('../src/lib/ai/context');
const { loadAiConfig } = require('../src/lib/ai/config');

const sb = createClient(
  process.env.NEXT_PUBLIC_SUPABASE_URL,
  process.env.SUPABASE_SERVICE_ROLE_KEY
);

async function inspectConversation(conversationId, botMessageId) {
  const { data: conv } = await sb
    .from('conversations')
    .select('*, contacts(*)')
    .eq('id', conversationId)
    .single();

  const accountId = conv.account_id;
  const config = await loadAiConfig(sb, accountId, { requireActive: false });

  // Get all messages up to that bot message
  const { data: allMessages } = await sb
    .from('messages')
    .select('id, sender_type, content_type, content_text, created_at')
    .eq('conversation_id', conversationId)
    .order('created_at', { ascending: true });

  console.log('=== CONVERSATION INFO ===');
  console.log('Conversation ID:', conversationId);
  console.log('Contact Phone:', conv.contacts?.phone_number);
  console.log('Contact Name:', conv.contacts?.name);

  // Find messages that were sent BEFORE this bot reply
  const botIdx = allMessages.findIndex(m => m.id === botMessageId);
  const priorMessages = botIdx !== -1 ? allMessages.slice(0, botIdx) : allMessages;

  console.log('\n=== CHAT MESSAGES IN DB PRIOR TO THIS BOT REPLY ===');
  console.log(JSON.stringify(priorMessages, null, 2));

  // Build the system prompt
  const systemPrompt = buildSystemPrompt({
    userPrompt: config.systemPrompt,
    mode: 'auto_reply',
    knowledge: [] // Let's check if there are knowledge docs in KB
  });

  // Reconstruct the ChatMessage[] array fed to model
  const chatMessages = priorMessages
    .filter(m => ['text', 'audio', 'interactive', 'button'].includes(m.content_type) && m.content_text && m.content_text.trim())
    .map(m => ({
      role: m.sender_type === 'customer' ? 'user' : 'assistant',
      content: m.content_text.trim()
    }));

  const fullPackage = {
    provider: config.provider,
    model: config.model,
    systemPrompt: systemPrompt,
    messages: chatMessages
  };

  console.log('\n======================================================');
  console.log('THE EXACT INPUT PACKAGE PASSED TO THE AI MODEL:');
  console.log('======================================================');
  console.log(JSON.stringify(fullPackage, null, 2));
}

async function run() {
  // Let's inspect conversation b4586d22-34a7-4ab3-b162-2e786a70c450 (the latest bot message)
  await inspectConversation(
    'b4586d22-34a7-4ab3-b162-2e786a70c450',
    '6789eb57-4036-4675-add2-ba90a9b6baf6'
  );

  console.log('\n\n------------------------------------------------------\n\n');

  // Let's also inspect conversation 400fcd73-479b-418b-ab9e-86620502f747 (the second turn where user asked about Diwali offer)
  await inspectConversation(
    '400fcd73-479b-418b-ab9e-86620502f747',
    '134525e6-d645-4d29-bb8d-e8d1a1578775'
  );
}

run().catch(console.error);
