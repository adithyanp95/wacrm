const fs = require('fs');
let code = fs.readFileSync('src/hooks/use-browser-notifications.ts', 'utf8');

const regex = /try\s*\{\s*const notification = new Notification\(title,[\s\S]*?console\.error\("\[useBrowserNotifications\] failed to show:", err\);\s*\}/m;

const replacement = `try {
        playNotificationChime();
        const href = conversationHref(msg.conversation_id);
        const options: NotificationOptions = {
          body,
          tag: msg.conversation_id,
          icon: "/icons/icon-192.png",
          badge: "/icons/icon-192.png",
          data: { url: href },
        };

        if (typeof window !== "undefined" && "serviceWorker" in navigator) {
          const reg = await navigator.serviceWorker.ready;
          if (reg && typeof reg.showNotification === "function") {
            await reg.showNotification(title, options);
            return;
          }
        }

        const notification = new Notification(title, options);
        notification.onclick = () => {
          window.focus();
          router.push(href);
          notification.close();
        };
      } catch (err) {
        console.error("[useBrowserNotifications] failed to show:", err);
      }`;

code = code.replace(regex, replacement);
fs.writeFileSync('src/hooks/use-browser-notifications.ts', code, 'utf8');
console.log('use-browser-notifications.ts updated with service worker notification!');
