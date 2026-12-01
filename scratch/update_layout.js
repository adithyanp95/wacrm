const fs = require('fs');
let content = fs.readFileSync('src/app/layout.tsx', 'utf8');

content = content.replace(
  /title:\s*\{\s*default:\s*"wacrm",\s*template:\s*"%s — wacrm",\s*\},/m,
  `applicationName: "WASenda",
  title: {
    default: "WASenda",
    template: "%s — WASenda",
  },
  appleWebApp: {
    capable: true,
    statusBarStyle: "black-translucent",
    title: "WASenda",
  },`
);

content = content.replace(
  /icons:\s*\{\s*icon:\s*\[\{\s*url:\s*"\/icon"\s*\}\],?\s*\},/m,
  `icons: {
    icon: [{ url: "/icon" }],
    apple: [{ url: "/icons/apple-touch-icon.png", sizes: "180x180" }],
  },`
);

content = content.replace(
  /<ThemedToaster\s*\/>/,
  `<ThemedToaster />\n            <ServiceWorkerRegister />`
);

fs.writeFileSync('src/app/layout.tsx', content, 'utf8');
console.log('src/app/layout.tsx successfully updated!');
