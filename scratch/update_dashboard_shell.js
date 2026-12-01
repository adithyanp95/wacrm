const fs = require('fs');
let code = fs.readFileSync('src/app/(dashboard)/dashboard-shell.tsx', 'utf8');

code = code.replace(
  'import { BrowserNotificationsListener } from "@/components/notifications/browser-notifications-listener";',
  'import { BrowserNotificationsListener } from "@/components/notifications/browser-notifications-listener";\nimport { PwaInstallPrompt } from "@/components/pwa/pwa-install-prompt";'
);

code = code.replace(
  '<BrowserNotificationsListener />',
  '<BrowserNotificationsListener />\n      <PwaInstallPrompt />'
);

fs.writeFileSync('src/app/(dashboard)/dashboard-shell.tsx', code, 'utf8');
console.log('dashboard-shell.tsx updated with PwaInstallPrompt!');
