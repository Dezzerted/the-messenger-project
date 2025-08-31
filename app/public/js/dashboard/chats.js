import { escapeHtml } from './utils.js';

//Логика работы с чатами
export async function loadGroupChats() {
  try {
    console.log('Fetching group chats from /api/group-chats');
    const response = await fetch("/api/group-chats", { credentials: 'include' });
    if (!response.ok) {
      console.error('Ошибка в получении групповых чатов')
    }

    const result = await response.json();
    if (result.error) {
      console.error('Server error:', result.error);
      return;
    }
    const groupChatsList = document.getElementById("group-chats-list");
    groupChatsList.innerHTML = "";
    if (result.chats && result.chats.length > 0) {
        for (const chat of result.chats) {
            console.log('Group chat:', chat);
            const chatId = chat.id;

            let notificationData = { enabled: true };
            if (chatId) {
              const notificationResponse = await fetch(`/api/notifications/${chatId}`, { credentials: 'include' });
                if (!notificationResponse.ok) {
                  console.error(`Failed to fetch notifications for chat ${chatId}: ${notificationResponse.status}`);
                } else {
                  notificationData = await notificationResponse.json();
                }
            }

            const chatItem = document.createElement("div");
            chatItem.className = "contact-item list-group-item d-flex align-items-center";
            chatItem.dataset.chatId = chatId;
            const isCreator = chat.creator_id === parseInt(window.userId);
            chatItem.innerHTML = `<img src="/avatars/default-group-avatar.jpg" alt="Avatar" class="rounded-circle me-2" style="width: 40px; height: 40px;">
            <span class="flex-grow-1">${escapeHtml(chat.name)}</span>
            <span class="notifications-icon me-2">${notificationData.enabled ? '🔔' : '🔕'}</span>
            <button class="btn btn-sm btn-danger ${isCreator ? 'remove-chat-btn' : 'leave-chat-btn'}" data-id="${chat.id}">${isCreator ? 'Удалить чат' : 'Покинуть чат'}</button>`;
            chatItem.addEventListener("click", (e) => {
                if (e.target.classList.contains("remove-chat-btn") || e.target.classList.contains("leave-chat-btn") || e.target.classList.contains("notification-icon")) return;
                window.openChat(chat.id, chat.name, chat.type || 'group');
        });
        groupChatsList.appendChild(chatItem);
      }
    } else {
      groupChatsList.innerHTML = '<li class="list-group-item">Вы пока не состоите групповых чатах</li>';
    }
// Добавляем контекстное меню для групповых чатов
    groupChatsList.addEventListener("contextmenu", (e) => {
      e.preventDefault();
      const chatItem = e.target.closest(".list-group-item");
      if (!chatItem) {
        console.log('No group chat item selected for context menu');
        return;
      }
      const contextMenu = document.getElementById("contact-context-menu");
      contextMenu.dataset.chatId = chatItem.dataset.chatId;
      contextMenu.style.display = "block";
      contextMenu.style.left = `${e.pageX}px`;
      contextMenu.style.top = `${e.pageY}px`;
    });

  } catch (error) {
    console.error("Error loading group chats:", error);
  }
}

export async function openChat(chatId, chatName, chatType = "private") {
  try {
    if (chatType === "private") {
      console.log('Creating private chat with user_id:', chatId)
      const response = await fetch("/api/chats", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ type: "private", user_id: chatId }),
        credentials: 'include'
      });
      if (!response.ok) {
        throw new Error(`HTTP error! Status: ${response.status}`)
      }
      const result = await response.json();
      if (result.error) {
        console.error("Error creating chat:", result.error);
        return;
      }
      window.currentChatId = result.chat_id;
    } else {
      window.currentChatId = chatId;
    }
    document.getElementById("chat-title").textContent =
      chatType === "group"
        ? `Вы в групповом чате "${chatName}"`
        : `Чат с пользователем ${chatName}`;
    document.getElementById("chat-input").disabled = false;
    document.getElementById("send-message-btn").disabled = false;
    window.editingMessageId = null;
    document.getElementById("chat-input").placeholder = "Введите сообщение...";
    socket.emit("join", window.currentChatId);
    console.log("Joined chat:", window.currentChatId); // Отладка
    loadMessages(window.currentChatId);
  } catch (error) {
    console.error("Fetch error:", error);
  }
}

// Загрузка сообщений
export async function loadMessages(chatId) {
  try {
    const response = await fetch(`/api/messages/${chatId}`);
    if (!response.ok) {
      throw new Error(`HTTP error! Status: ${response.status}`)
    }
    const result = await response.json();
    if (result.error) {
      console.error("Error loading messages:", result.error);
      return;
    }
    const messagesContainer = document.getElementById("chat-messages");
    messagesContainer.innerHTML = "";
    
    result.messages.forEach((message) => {
      const messageElement = window.createMessageElement(message);
      messagesContainer.appendChild(messageElement);
    });
    
    messagesContainer.scrollTop = messagesContainer.scrollHeight;
    
  } catch (error) {
    console.error("Fetch error:", error);
  }
}

export function initChatHandlers() {
  const sendButton = document.getElementById("send-message-btn");
  const input = document.getElementById("chat-input");
  const groupChatsList = document.getElementById("group-chats-list");
  const messagesContainer = document.getElementById("chat-messages");

  //Обработка отправки и редактирования сообщений
  sendButton.addEventListener("click", async () => {
    const content = input.value.trim();
    if (!content || !window.currentChatId) {
      console.warn("Нельзя отправить пустой текст");
      return;
    }
    try {
      if (window.editingMessageId) {
        // Редактирование сообщения
        console.log("Sending PATCH for messageId", window.editingMessageId, "content", content);
        const response = await fetch(`/api/messages/${window.editingMessageId}`,
          {
            method: "PATCH",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ content }),
            credentials: 'include'
          });
          if (!response.ok) {
        throw new Error(`HTTP error! Status: ${response.status}`)
      }
        const result = await response.json();
        if (result.error) {
          console.error("Error editing message:", result.error);
        } else {
          console.log("Message edited successfully, resetting editing state");
          window.editingMessageId = null;
          input.placeholder = "Введите сообщение...";
        }
      } else {
        console.log("Sending message with chat_id:", window.currentChatId);
        // Новое сообщение
        window.socket.emit("message", {
          chat_id: window.currentChatId,
          content,
        });
      }
      input.value = "";
    } catch (error) {
      console.error("Error sending/editing message:", error);
    }
  });

  //Обработка удаления/выхода из группового чата 
  groupChatsList.addEventListener("click", async (e) => {
      if (e.target.classList.contains("remove-chat-btn")) {
        const chatId = parseInt(e.target.dataset.id);
        console.log("Removing chat:", chatId);
        try {
          const response = await fetch(`/api/chats/${chatId}`, {
            method: "DELETE",
            headers: { "Content-Type": "application/json" },
            credentials: 'include'
          });
          const result = await response.json();
          if (result.error) {
            console.error("Error deleting chat:", result.error);
          } else {
            loadGroupChats();
            if (window.currentChatId === chatId) {
                window.currentChatId = null;
                document.getElementById("chat-title").textContent = "Выберите контакт или групповой чат";
                document.getElementById("chat-messages").innerHTML = "";
                document.getElementById("chat-input").disabled = true;
                document.getElementById("send-message-btn").disabled = true;
            }
          }
        } catch (error) {
          console.error("Ошибка удаления чата:", error);
        }
      } else if (e.target.classList.contains("leave-chat-btn")) {
        const chatId = parseInt(e.target.dataset.id);
        try {
            const response = await fetch(`/api/chats/${chatId}/leave`, {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                credentials: 'include'
            });
            const result = await response.json();
            if (result.error) {
                console.error("Ошибка выхода из чата:", result.error);
            } else {
                loadGroupChats();
                if (window.currentChatId === chatId) {
                window.currentChatId = null;
                document.getElementById("chat-title").textContent = "Выберите контакт или групповой чат";
                document.getElementById("chat-messages").innerHTML = "";
                document.getElementById("chat-input").disabled = true;
                document.getElementById("send-message-btn").disabled = true;
            }
         }
        } catch (error) {
            console.error("ошибка выхода из чата:", error)
        }
      }
    })
}

export async function createGroupChat(selectedUsers, socket) {
  const form = document.getElementById("create-chat-form");
  form.addEventListener("submit", async (e) => {
    e.preventDefault();
    const name = document.getElementById("chat-name").value.trim();
    const errorDiv = document.getElementById("create-chat-error");
    if (selectedUsers.length === 0) {
      errorDiv.textContent = "Выберите как минимум одного пользователя";
      errorDiv.style.display = "block";
      return;
    }
    // Проверяем, что все ID в selectedUsers являются числами
    const validUserIds = selectedUsers.map((id) => parseInt(id)).filter((id) => Number.isInteger(id) && id > 0);
    if (validUserIds.length !== selectedUsers.length) {
      console.error("Invalid user IDs in selectedUsers:", selectedUsers);
      errorDiv.textContent = "Invalid user IDs selected";
      errorDiv.style.display = "block";
      return;
    }
    try {
      const response = await fetch("/api/chats", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          type: "group",
          name,
          user_ids: validUserIds,
        }),
        credentials: 'include'
      });
      if (!response.ok) {
        throw new Error(`HTTP error! Status: ${response.status}`)
      }
      const result = await response.json();
      if (result.error) {
        console.error("Error creating group chat:", result.error);
        errorDiv.textContent = result.error;
        errorDiv.style.display = "block";
      } else {
        errorDiv.style.display = "none";
        bootstrap.Modal.getInstance(document.getElementById("createChatModal")).hide();
        selectedUsers.length = 0; //Очищаем массив
        document.getElementById("selected-users").innerHTML = "";
        document.getElementById("chat-name").value = "";
        loadGroupChats();
      }
    } catch (error) {
      console.error("Fetch error:", error);
      errorDiv.textContent = "Network error";
      errorDiv.style.display = "block";
    }
  });
}
