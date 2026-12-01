const fs = require('fs');
let code = fs.readFileSync('src/components/layout/sidebar.tsx', 'utf8');

code = code.replace(/import Image from ["']next\/image["'];\s*["']use client["'];/, '"use client";\n\nimport Image from "next/image";');

fs.writeFileSync('src/components/layout/sidebar.tsx', code, 'utf8');
console.log('Fixed client directive order in sidebar.tsx');
