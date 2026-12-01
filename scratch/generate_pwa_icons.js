const sharp = require('sharp');
const fs = require('fs');
const path = require('path');

const sourcePath = 'D:/busiess dash board/cslogo/cybersenda Transparents.png';
const outputDir = path.join(__dirname, '../public/icons');

if (!fs.existsSync(outputDir)) {
  fs.mkdirSync(outputDir, { recursive: true });
}

async function generate() {
  console.log('Reading source image from:', sourcePath);
  
  // 1. Copy original as logo.png
  fs.copyFileSync(sourcePath, path.join(outputDir, 'logo.png'));
  console.log('Copied logo.png');

  // 2. Standard 192x192
  await sharp(sourcePath)
    .resize(192, 192, { fit: 'contain', background: { r: 0, g: 0, b: 0, alpha: 0 } })
    .png()
    .toFile(path.join(outputDir, 'icon-192.png'));
  console.log('Generated icon-192.png');

  // 3. Standard 512x512
  await sharp(sourcePath)
    .resize(512, 512, { fit: 'contain', background: { r: 0, g: 0, b: 0, alpha: 0 } })
    .png()
    .toFile(path.join(outputDir, 'icon-512.png'));
  console.log('Generated icon-512.png');

  // 4. Apple Touch Icon 180x180 (with violet brand background for iOS home screen)
  await sharp(sourcePath)
    .resize(140, 140, { fit: 'contain', background: { r: 0, g: 0, b: 0, alpha: 0 } })
    .extend({
      top: 20,
      bottom: 20,
      left: 20,
      right: 20,
      background: '#090d16'
    })
    .png()
    .toFile(path.join(outputDir, 'apple-touch-icon.png'));
  console.log('Generated apple-touch-icon.png');

  // 5. Maskable 192x192 (safe area with background)
  await sharp(sourcePath)
    .resize(150, 150, { fit: 'contain', background: { r: 0, g: 0, b: 0, alpha: 0 } })
    .extend({
      top: 21,
      bottom: 21,
      left: 21,
      right: 21,
      background: '#090d16'
    })
    .png()
    .toFile(path.join(outputDir, 'icon-maskable-192.png'));
  console.log('Generated icon-maskable-192.png');

  // 6. Maskable 512x512 (safe area with background)
  await sharp(sourcePath)
    .resize(400, 400, { fit: 'contain', background: { r: 0, g: 0, b: 0, alpha: 0 } })
    .extend({
      top: 56,
      bottom: 56,
      left: 56,
      right: 56,
      background: '#090d16'
    })
    .png()
    .toFile(path.join(outputDir, 'icon-maskable-512.png'));
  console.log('Generated icon-maskable-512.png');

  console.log('All icons generated successfully!');
}

generate().catch(err => {
  console.error('Failed to generate icons:', err);
  process.exit(1);
});
