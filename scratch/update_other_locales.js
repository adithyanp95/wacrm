const fs = require('fs');

const pwaTranslations = {
  ko: {
    installTitle: "WASenda 설치",
    installDescription: "홈 화면 또는 데스크톱에 설치하여 실시간 WhatsApp 알림과 전체 화면을 이용하세요.",
    installButton: "WASenda 설치",
    laterButton: "나중에",
    iosInstructions: "iPhone/iPad에 설치하려면 Safari에서 공유 버튼 ⎋을 탭한 다음 '홈 화면에 추가' ⊞를 선택하세요.",
    featureInstant: "원터치 빠른 실행",
    featureNotifications: "실시간 메시지 알림",
    featureFullscreen: "전체 화면 앱 뷰"
  },
  pt: {
    installTitle: "Instalar o WASenda",
    installDescription: "Instale na tela inicial ou computador para notificações do WhatsApp em tempo real e acesso em tela cheia.",
    installButton: "Instalar o WASenda",
    laterButton: "Mais tarde",
    iosInstructions: "Para instalar no iPhone/iPad: Toque no botão Compartilhar ⎋ no Safari e selecione 'Adicionar à Tela de Início' ⊞.",
    featureInstant: "Acesso rápido com 1 toque",
    featureNotifications: "Alertas de mensagens em tempo real",
    featureFullscreen: "Visualização em tela cheia"
  },
  es: {
    installTitle: "Instalar WASenda",
    installDescription: "Instala en tu pantalla de inicio o escritorio para recibir notificaciones de WhatsApp en tiempo real y acceso a pantalla completa.",
    installButton: "Instalar WASenda",
    laterButton: "Más tarde",
    iosInstructions: "Para instalar en iPhone/iPad: Toca el botón Compartir ⎋ en Safari y selecciona 'Agregar a inicio' ⊞.",
    featureInstant: "Acceso rápido en 1 toque",
    featureNotifications: "Alertas de mensajes en tiempo real",
    featureFullscreen: "Vista de pantalla completa"
  }
};

for (const [lang, pwa] of Object.entries(pwaTranslations)) {
  const filePath = `messages/${lang}.json`;
  const data = JSON.parse(fs.readFileSync(filePath, 'utf8'));
  data.Pwa = pwa;
  fs.writeFileSync(filePath, JSON.stringify(data, null, 2) + '\n', 'utf8');
  console.log(`Updated ${filePath}`);
}
