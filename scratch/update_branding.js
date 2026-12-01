const fs = require('fs');

// 1. Update messages/en.json
const enPath = 'messages/en.json';
const en = JSON.parse(fs.readFileSync(enPath, 'utf8'));
en.Sidebar.title = "WASenda";
if (en.Metadata) {
  en.Metadata.description = "WASenda — WhatsApp CRM, live chat inbox, and customer management.";
}
fs.writeFileSync(enPath, JSON.stringify(en, null, 2) + '\n', 'utf8');
console.log('messages/en.json updated with WASenda titles');

// 2. Update sidebar.tsx
const sidebarPath = 'src/components/layout/sidebar.tsx';
let sidebar = fs.readFileSync(sidebarPath, 'utf8');

if (!sidebar.includes('import Image from "next/image";')) {
  sidebar = 'import Image from "next/image";\n' + sidebar;
}

const oldLogo = `<div className="flex h-8 w-8 items-center justify-center rounded-lg bg-primary text-primary-foreground">
              <MessageSquare className="h-4 w-4" />
            </div>`;

const newLogo = `<div className="flex h-8 w-8 items-center justify-center rounded-lg border border-primary/30 bg-primary/10 p-1 shadow-sm">
              <Image
                src="/icons/icon-192.png"
                alt="WASenda"
                width={24}
                height={24}
                className="object-contain"
              />
            </div>`;

sidebar = sidebar.replace(oldLogo, newLogo);
fs.writeFileSync(sidebarPath, sidebar, 'utf8');
console.log('sidebar.tsx updated with WASenda logo');
