//Логика работы с контактами
import { escapeHtml } from './utils.js';
import { loadGroupChats } from "./chats.js";

// Загрузка списка контактов
export async function loadContacts() {
  try {
    console.log('Fetching contacts from /api/contacts');
    const response = await fetch("/api/contacts", { credentials: 'include' });
  if (!response.ok) {
    if (response.status === 401) {
      console.error('Unauthorized: Redirecting to login');
      window.location.href = '/';
      return
    }
        throw new Error(`HTTP error! Status: ${response.status}`)
      }
    const data = await response.json();
    if (data.error) {
      console.error('Server error:', data.error);
      alert(data.error);
      return
    }
    
    const contactsList = document.getElementById("contactsList");
    contactsList.innerHTML = "";
    if (data.contacts && data.contacts.length > 0) {
      
      for (const contact of data.contacts) {
        
        console.log('Contact:', contact);
        const chatId = contact.chat_id;
        
        

        let notificationData = { enabled: true };
        if (chatId) {
          const notificationResponse = await fetch(`/api/notifications/${chatId}`, { credentials: 'include' });
          if (!notificationResponse.ok) {
         console.error(`Failed to fetch notifications for contact ${contact.id}: ${notificationResponse.status}`);
          } else {
          console.log(`No chat found for contact ${contact.id}, skipping notifications`);
          notificationData = await notificationResponse.json();
        }} else {
          console.warn('No chat_id for contact:', contact.id);
        }
        
        
        const contactItem = document.createElement("div");
        contactItem.className = "contact-item list-group-item d-flex align-items-center";
        contactItem.dataset.chatId = chatId || "";
        contactItem.dataset.contactId = contact.id;
        contactItem.innerHTML = `<img src="${escapeHtml(contact.avatar)}" alt="Avatar" class="rounded-circle me-2" style="width: 40px; height: 40px;">
                            <span class="flex-grow-1">${escapeHtml(contact.display_name)}</span>
                            <span class="notification-icon me-2">${notificationData.enabled ? '🔔' : '🔕'}</span>
                            <button class="btn btn-sm btn-danger" onclick="removeContact(${contact.id})">Удалить</button>`;
        contactItem.addEventListener("click", (e) => {
            if (e.target.tagName === "BUTTON" || e.target.classList.contains("notification-icon")) return;
            console.log(`Opening chat for contact ${contact.id}, chatId ${chatId}`)
            window.openChat(contact.id, contact.display_name)
            })
        contactsList.appendChild(contactItem);
      };
    } else {
      contactsList.innerHTML = '<li class="list-group-item">У вас пока нет контактов</li>';
    }

    const contextMenu = document.createElement("div");
    contextMenu.id = "contact-context-menu";
    contextMenu.className = "context-menu";
    contextMenu.style.display = "none";
    contextMenu.innerHTML = `<ul>
    <li id="context-notify-enable">Включить уведомления</li>
    <li id="context-notify-disable">Отключить уведомления</li>
    </ul>`
    if (!document.getElementById("contact-context-menu")) {
      document.body.appendChild(contextMenu);
    }

    contactsList.addEventListener("contextmenu", (e) => {
        e.preventDefault();
        const contactItem = e.target.closest(".contact-item");
        if (!contactItem) return;
        contextMenu.dataset.chatId = contactItem.dataset.chatId;
        contextMenu.dataset.contactId = contactItem.dataset.contactId;
        contextMenu.style.display = "block";
        contextMenu.style.left = `${e.pageX}px`;
        contextMenu.style.top = `${e.pageY}px`;
    })

    document.addEventListener("click", () => {
        contextMenu.style.display = "none"
    })

    contextMenu.addEventListener("click", async (e) => {
      const chatId = parseInt(contextMenu.dataset.chatId);
      const enabled = e.target.id === "context-notify-enable";
      try {
        if (!chatId) {
          console.error('No chatId for contact:', contextMenu.dataset.contactId);
          return;
        };
          const response = await fetch(`/api/notifications/${chatId}`, {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ enabled }),
            credentials: 'include'
          });
          if (!response.ok) {
            const errorText = await response.text();
            console.error(`Failed to update notifications for chat ${chatId}: ${response.status} ${errorText}`);
            throw new Error(`HTTP error! Status: ${response.status}`);
          }
  
        const result = await response.json();
        if (result.message) {
          console.log('Notification settings updated:', { chatId, enabled });
          loadContacts();
          loadGroupChats();
        } else {
          console.error('Failed to update notification settings:', result.error);
          alert(result.error || "Failed to update notification settings");
        }
      } catch (error) {
        console.error("Error updating notification settings:", error.message);
        alert("Error updating notification settings: " + error.message);
      }
      contextMenu.style.display = "none";
    });
  } catch (error) {
    console.error("Error loading contacts:", error);
    alert("Error loading contacts: " + error.message);
  }
}

// Добавление контакта
export async function addContact(contactId) {
  try {
    const response = await fetch("/api/contacts", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ contact_id: contactId }),
    });
    const data = await response.json();
    if (data.message) {
      document.getElementById("searchInput").value = "";
      document.getElementById("searchResults").innerHTML = "";
      loadContacts();
    } else {
      alert(data.error || "Failed to add contact");
    }
  } catch (error) {
    alert("Error adding contact");
  }
}

// Удаление контакта
export async function removeContact(contactId) {
  try {
    const response = await fetch(`/api/contacts/${contactId}`, {
      method: "DELETE",
    });
    const data = await response.json();
    if (data.message) {
      // alert(data.message);
      loadContacts();
      const chatResponse = await fetch(`/api/chats?type=private&user_id=${contactId}`);
      const chatData = await chatResponse.json();
      if (chatData.chat_id && chatData.chat_id === window.currentChatId) {
        window.currentChatId = null;
        document.getElementById('chat-title').textContent = 'Выберите контакт или групповой чат';
        document.getElementById('chat-messages').innerHTML = '';
        document.getElementById('chat-input').disabled = true;
        document.getElementById('send-message-btn').disabled = true;
      }
    } else {
      alert(data.error || "Failed to remove contact");
    }
  } catch (error) {
    alert("Error removing contact");
  }
}

//Поиск пользователей для добавления в контакты
export function initContactSearch() {
  document.getElementById("searchInput").addEventListener("input", async () => {
    const query = document.getElementById("searchInput").value;
    if (query.length < 2) {
      document.getElementById("searchResults").innerHTML = "";
      return;
    }
    try {
      const response = await fetch(`/api/search?query=${encodeURIComponent(query)}`);
      const data = await response.json();
      const results = document.getElementById("searchResults");
      results.innerHTML = "";
      if (data.users && data.users.length > 0) {
        data.users.forEach((user) => {
          const div = document.createElement("div");
          div.className = "d-flex align-items-center mb-2";
          div.innerHTML = `<img src="${escapeHtml(user.avatar)}" alt="Avatar" class="rounded-circle me-2" style="width: 40px; height: 40px;">
                            <span>${escapeHtml(user.display_name)}</span>
                            <button class="btn btn-sm btn-primary ms-auto" onclick="addContact(${user.id})">Add</button>`;
          results.appendChild(div);
        });
      } else {
        results.innerHTML = "<p>Пользователь не найден</p>";
      }
    } catch (error) {
      console.error("Search error:", error);
    }
  });
}

// Поиск пользователей для группового чата
export function initGroupChatSearch(selectedUsers) {
  document.getElementById("chat-users").addEventListener("input", async (e) => {
    const query = e.target.value.trim();
    const resultsContainer = document.getElementById("chat-user-results");
    if (query.length < 2) {
      resultsContainer.innerHTML = "";
      return;
    }
    try {
      const response = await fetch(`/api/search-contacts?query=${encodeURIComponent(query)}`);
      const result = await response.json();
      if (result.error) {
        console.error("Search error:", result.error);
        return;
      }
      resultsContainer.innerHTML = "";
      result.users.forEach((user) => {
        // const userIdNum = parseInt(user.id);
        if (parseInt(user.id) !== window.userId && !selectedUsers.includes(parseInt(user.id))) {
          const userItem = document.createElement("div");
          userItem.className = "search-result-item";
          userItem.innerHTML = `<img src="${escapeHtml(user.avatar)}" alt="Avatar" class="rounded-circle me-2" style="width: 30px; height: 30px;">
                <span class="flex-grow-1">${escapeHtml(user.display_name)}</span>`;
          userItem.addEventListener("click", () => {
            selectedUsers.push(parseInt(user.id));
            console.log("Selected users:", selectedUsers);
            const selectedUsersList = document.getElementById("selected-users");
            const userItem = document.createElement("li");
            userItem.className = "list-group-item d-flex justify-content-between align-items-center";
            userItem.innerHTML = `${escapeHtml(user.display_name)}<button class="btn btn-sm btn-danger remove-user-btn" data-id="${user.id}">Удалить</button>`;
            userItem.querySelector(".remove-user-btn").addEventListener("click", () => {
                selectedUsers = selectedUsers.filter((id) => id !== parseInt(user.id));
                console.log("Selected users after removal:", selectedUsers);
                userItem.remove();
              });
            selectedUsersList.appendChild(userItem);
            resultsContainer.innerHTML = "";
            document.getElementById("chat-users").value = "";
          });
          resultsContainer.appendChild(userItem);
        }
      });
    } catch (error) {
      console.error("Fetch error:", error);
    }
  });
}
