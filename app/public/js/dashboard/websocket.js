import { escapeHtml } from './utils.js';

//Инициализация Websocket и обработка событий
export function initWebSocket(userId, loadMessages, loadGroupChats) {
  //Websocket поодключение
  const socket = io();

  //Для звуковых уведомлений
  const audioContext = new (window.AudioContext || window.webkitAudioContext)();

  function playNotificationSound () {
    const oscillator = audioContext.createOscillator();
    const gainNode = audioContext.createGain();
    oscillator.type = 'sine';
    oscillator.frequency.setValueAtTime(800, audioContext.currentTime);
    gainNode.gain.setValueAtTime(0.1, audioContext.currentTime);
    gainNode.gain.exponentialRampToValueAtTime(0.001, audioContext.currentTime + 0.5);
    oscillator.connect(gainNode);
    gainNode.connect(audioContext.destination);
    oscillator.start(audioContext.currentTime);
    oscillator.stop(audioContext.currentTime + 0.5)
  }

  socket.on("connect", () => {
    if (!userId || isNaN(userId)) {
      console.error("Invalid userId for auth:", userId);
      return;
    }
    socket.emit("auth", parseInt(userId));
    console.log("Websocket connected, auth with userId:", userId);
  });

  // Получение нового сообщения
  socket.on("message", (message) => {
    if (message.chat_id === window.currentChatId) {
      const messageElement = window.createMessageElement(message);
      const messagesContainer = document.getElementById("chat-messages");
      messagesContainer.appendChild(messageElement);
      messagesContainer.scrollTop = messagesContainer.scrollHeight;
    }
    
    fetch(`/api/notifications/${message.chat_id}`).then(response => response.json()).then(data => {
      if (data.enabled) {
        playNotificationSound()
      }
    })
  });

  // Обработка редактирования сообщения через WebSocket
  socket.on("message_edited", (message) => {
    if (parseInt(message.chat_id) === parseInt(window.currentChatId)) {
      const messageElement = document.querySelector(`.message[data-message-id="${message.id}"]`);
      if (messageElement) {
        messageElement.querySelector("p").textContent = message.content;
        const timeElement = messageElement.querySelector(".message-time");
        if (message.edited_at) {
          timeElement.textContent += ' (ред.)';
        }
      }
    }
  });

  // Обработка удаления сообщения через WebSocket
  socket.on("message_deleted", (data) => {
    if (data.message_id && window.currentChatId) {
      const messageElement = document.querySelector(`.message[data-message-id="${data.message_id}"]`);
      if (messageElement) {
        messageElement.remove();
      }
    }
  });

  // Обработка создания чата через WebSocket
  socket.on("chat_created", (chat) => {
    console.log("Received chat_created:", chat);
    loadGroupChats();
  });

  //Обработка выхода из чата
  socket.on("chat_left", (data) => {
    if (data.chat_id && data.chat_id === window.currentChatId) {
      window.currentChatId = null;
      document.getElementById("chat-title").textContent = "Выберите контакт или групповой чат";
      document.getElementById("chat-messages").innerHTML = "";
      document.getElementById("chat-input").disabled = true
      document.getElementById("send-message-btn").disabled = true;
    }
    loadGroupChats()
  })

  // Обработка удаления чата через WebSocket
  socket.on("chat_deleted", (data) => {
    console.log("Received chat_deleted:", data);
    if (data.chat_id && data.chat_id === window.currentChatId) {
      window.currentChatId = null;
      document.getElementById("chat-title").textContent = "Выберите контакт или групповой чат";
      document.getElementById("chat-messages").innerHTML = "";
      document.getElementById("chat-input").disabled = true;
      document.getElementById("send-message-btn").disabled = true;
    }
    loadGroupChats();
  });

  return socket;
}

// Выносим функцию создания элемента сообщения в глобальную область
window.createMessageElement = function(message) {
  const messageElement = document.createElement("div");
  messageElement.className = `message ${parseInt(message.user_id) === parseInt(window.userId)
      ? "sent"
      : "received"
  }`;
  messageElement.dataset.messageId = message.id;
  messageElement.dataset.userId = message.user_id;

  // ⭐ Проверяем, является ли сообщение пересланным
  const isForwarded = message.content && message.content.includes('Пересланное сообщение');

  if (isForwarded) {
    messageElement.innerHTML = `
            <img src="${escapeHtml(message.avatar)}" alt="Avatar" class="message-avatar">
            <div class="message-content">
                <span class="message-author">${escapeHtml(message.display_name)}</span>
                <div class="forwarded-content">
                <p style="white-space: pre-line;">${escapeHtml(message.content)}</p>
                </div>
                <span class="message-time">
        ${new Date(message.created_at).toLocaleDateString("ru-RU", {
          day: "2-digit",
          month: "2-digit",
          year: "numeric",
        })} • ${new Date(message.created_at).toLocaleTimeString("ru-RU", {
          hour: "2-digit",
          minute: "2-digit",
          hour12: false,
        })}${message.edited_at ? ' (ред.)' : ''}
      </span>
            </div>
        `;
  } else {
messageElement.innerHTML = `
    <img src="${escapeHtml(message.avatar)}" alt="Avatar" class="message-avatar">
    <div class="message-content">
      <span class="message-author">${escapeHtml(message.display_name)}</span>
      <p>${escapeHtml(message.content)}</p>
      <span class="message-time">
        ${new Date(message.created_at).toLocaleDateString("ru-RU", {
          day: "2-digit",
          month: "2-digit",
          year: "numeric",
        })} • ${new Date(message.created_at).toLocaleTimeString("ru-RU", {
          hour: "2-digit",
          minute: "2-digit",
          hour12: false,
        })}${message.edited_at ? ' (ред.)' : ''}
      </span>
    </div>
  `;
  }
  
  return messageElement;
};