const fs = require('fs');
const file = 'messages/en.json';
const data = JSON.parse(fs.readFileSync(file, 'utf8'));

data.Pwa = {
  installTitle: "Install WASenda",
  installDescription: "Install on your home screen or desktop for real-time WhatsApp notifications and distraction-free access.",
  installButton: "Install WASenda",
  laterButton: "Maybe Later",
  iosInstructions: "To install on iPhone/iPad: Tap the Share button ⎋ in Safari, then tap 'Add to Home Screen' ⊞.",
  featureInstant: "Quick 1-tap access",
  featureNotifications: "Real-time message alerts",
  featureFullscreen: "Full-screen app view"
};

fs.writeFileSync(file, JSON.stringify(data, null, 2) + '\n', 'utf8');
console.log('messages/en.json updated with Pwa keys!');
