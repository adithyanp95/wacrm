const { createClient } = require('@supabase/supabase-js');
require('dotenv').config({ path: '.env.local' });

const supabase = createClient(
  process.env.NEXT_PUBLIC_SUPABASE_URL,
  process.env.SUPABASE_SERVICE_ROLE_KEY
);

const imageUrl = 'https://i.postimg.cc/13VKCMFc/Diwali-Offer-Banner-Without-Logo.png';
const bodyText = 'നിങ്ങളുടെ ബിസിനസിനായി *Meta Ads* ചെയ്യുന്നുണ്ടോ?\n\n🎁 ആദ്യത്തെ 2 മാസത്തെ Ads Management Fee-ൽ *50% OFF!*\n\nCybersenda-യുടെ ദീപാവലി സ്പെഷ്യൽ ഓഫർ. 🪔\n\nകൂടുതൽ അറിയാൻ *META*എന്ന് Reply ചെയ്യൂ!';

async function updateTemplate() {
  const { data, error } = await supabase
    .from('message_templates')
    .update({
      header_type: 'image',
      header_media_url: imageUrl,
      header_handle: imageUrl,
      body_text: bodyText,
      buttons: [
        {
          type: 'QUICK_REPLY',
          text: 'Reply META'
        }
      ],
      status: 'APPROVED',
      language: 'ml',
      category: 'Marketing'
    })
    .eq('name', 'diwali_malayalam')
    .select();

  if (error) {
    console.error('Update failed:', error);
  } else {
    console.log('Update SUCCESS for diwali_malayalam:');
    console.log(JSON.stringify(data, null, 2));
  }
}

updateTemplate();
