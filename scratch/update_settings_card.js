const fs = require('fs');
let code = fs.readFileSync('src/components/settings/browser-notifications-card.tsx', 'utf8');

const regex = /const sendTest = \(\) =>\s*\{[\s\S]*?toast\.error\(t\('unsupported'\)\);\s*\}\s*\};/m;

const replacement = `const sendTest = async () => {
    try {
      const options: NotificationOptions = {
        body: t('testBody'),
        icon: '/icons/icon-192.png',
        badge: '/icons/icon-192.png',
        tag: 'wasenda-test-notification',
      };

      if (typeof window !== 'undefined' && 'serviceWorker' in navigator) {
        const reg = await navigator.serviceWorker.ready;
        if (reg && typeof reg.showNotification === 'function') {
          await reg.showNotification(t('testTitle'), options);
          return;
        }
      }

      new Notification(t('testTitle'), options);
    } catch {
      toast.error(t('unsupported'));
    }
  };`;

code = code.replace(regex, replacement);
fs.writeFileSync('src/components/settings/browser-notifications-card.tsx', code, 'utf8');
console.log('browser-notifications-card.tsx updated!');
