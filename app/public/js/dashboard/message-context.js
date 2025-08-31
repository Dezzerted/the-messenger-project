import { escapeHtml } from './utils.js';

// Функция для добавления обработчиков к сообщениям
export function attachMessageHandlers() {
    const messagesContainer = document.getElementById("chat-messages");
    
    // Удаляем старые обработчики чтобы избежать дублирования
    messagesContainer.removeEventListener("contextmenu", handleMessageContextMenu);
    
    // Добавляем делегированный обработчик на контейнер
    messagesContainer.addEventListener("contextmenu", handleMessageContextMenu);
}

// Обработчик контекстного меню
function handleMessageContextMenu(e) {
    e.preventDefault();
    const messageElement = e.target.closest(".message");
    if (!messageElement || parseInt(messageElement.dataset.userId) !== parseInt(window.userId)) {
        return; // только автор сообщения может редактировать и удалять
    }
    
    const contextMenu = document.getElementById("message-context-menu");
    if (contextMenu) {
        contextMenu.dataset.messageId = parseInt(messageElement.dataset.messageId);
        contextMenu.style.display = "block";
        contextMenu.style.left = `${e.pageX}px`;
        contextMenu.style.top = `${e.pageY}px`;
    }
}

// Создаем контекстное меню
export function createMessageContextMenu() {
    let contextMenu = document.getElementById("message-context-menu");
    if (contextMenu) return contextMenu;

    contextMenu = document.createElement("div");
    contextMenu.id = "message-context-menu";
    contextMenu.className = "context-menu";
    contextMenu.style.display = "none";
    contextMenu.innerHTML = `
        <ul>
        <li id="context-edit">Редактировать</li>
        <li id="context-delete">Удалить</li>
        <li id="context-forward">Переслать</li>
        </ul>
    `;
    
    // Добавляем обработчики для пунктов меню
    contextMenu.addEventListener("click", (e) => {
        const messageId = parseInt(contextMenu.dataset.messageId);
        
        if (e.target.id === "context-edit") {
            editMessage(messageId);
        } else if (e.target.id === "context-delete") {
            deleteMessage(messageId);
        } else if (e.target.id === "context-forward") {
            forwardMessage(messageId);
        }
        
        contextMenu.style.display = "none";
    });
    
    // Закрытие меню при клике вне его
    document.addEventListener("click", () => {
        contextMenu.style.display = "none";
    });
    
    document.body.appendChild(contextMenu);
    return contextMenu;
}

// Функции для редактирования
async function editMessage(messageId) {
    const messageElement = document.querySelector(`.message[data-message-id="${messageId}"]`);
    if (!messageElement) return;
    
    const content = messageElement.querySelector("p").textContent;
    const input = document.getElementById("chat-input");
    input.value = content;
    input.placeholder = "Редактирование сообщения...";
    window.editingMessageId = messageId;
}

// Функции для удаления
async function deleteMessage(messageId) {
    try {
        const response = await fetch(`/api/message/${messageId}`, {
            method: "DELETE",
            headers: { "Content-Type": "application/json" },
            credentials: 'include'
        });
        if (!response.ok) {
            throw new Error(`HTTP error! Status: ${response.status}`);
        }
        const result = await response.json();
        if (result.error) {
            console.error("Error deleting message:", result.error);
        }
    } catch (error) {
        console.error("Fetch error:", error);
    }
}

// Функция пересылки сообщения
async function forwardMessage(messageId) {
    try {
        // Получаем содержимое сообщения
        const messageElement = document.querySelector(`.message[data-message-id="${messageId}"]`);
        if (!messageElement) return;
        
        const messageContent = messageElement.querySelector("p").textContent;
        const messageAuthor = messageElement.querySelector(".message-author").textContent;
        
        // Показываем модальное окно с контактами для пересылки
        showForwardModal(messageId, messageContent, messageAuthor);
        
    } catch (error) {
        console.error("Error preparing forward:", error);
        alert("Ошибка при подготовке пересылки");
    }
}

// Показываем модальное окно для выбора контакта
async function showForwardModal(messageId, messageContent, messageAuthor) {
    // Создаем модальное окно если его нет
    let modal = document.getElementById("forwardModal");
    if (!modal) {
        modal = document.createElement("div");
        modal.id = "forwardModal";
        modal.className = "modal fade";
        modal.innerHTML = `
        <div class="modal-dialog">
            <div class="modal-content">
            <div class="modal-header">
                <h5 class="modal-title">Переслать сообщение</h5>
                <button type="button" class="btn-close" data-bs-dismiss="modal"></button>
            </div>
            <div class="modal-body">
                <div class="mb-3">
                <p><strong>Сообщение от ${escapeHtml(messageAuthor)}:</strong></p>
                <p class="border p-2 rounded">${escapeHtml(messageContent)}</p>
                </div>
                <div class="mb-3">
                <label class="form-label">Выберите контакт для пересылки:</label>
                <input type="text" class="form-control" id="forwardSearch" placeholder="Поиск контактов...">
                <div id="forwardResults" class="mt-2"></div>
                </div>
                <div id="forwardError" class="text-danger" style="display: none;"></div>
            </div>
            <div class="modal-footer">
                <button type="button" class="btn btn-secondary" data-bs-dismiss="modal">Отмена</button>
                <button type="button" class="btn btn-primary" id="confirmForward">Переслать</button>
            </div>
            </div>
        </div>
        `;
        document.body.appendChild(modal);
        
        // Инициализируем обработчики для модального окна
        initForwardModalHandlers();
    }
    
    // Сохраняем данные сообщения для пересылки
    modal.dataset.messageId = escapeHtml(messageId);
    modal.dataset.messageContent = escapeHtml(messageContent);
    modal.dataset.messageAuthor = escapeHtml(messageAuthor);
    
    // Показываем модальное окно
    const bsModal = new bootstrap.Modal(modal);
    bsModal.show();
    
    // Загружаем контакты
    await loadContactsForForward();
}

// Инициализация обработчиков модального окна
function initForwardModalHandlers() {
    const modal = document.getElementById("forwardModal");
    
    // Поиск контактов
    const searchInput = modal.querySelector("#forwardSearch");
    searchInput.addEventListener("input", debounce(async (e) => {
        await searchContactsForForward(e.target.value);
    }, 300));
    
    // Подтверждение пересылки
    modal.querySelector("#confirmForward").addEventListener("click", async () => {
        await confirmForward();
    });
}

// Загрузка контактов для пересылки
async function loadContactsForForward() {
    try {
        const response = await fetch("/api/contacts", { credentials: 'include' });
        if (!response.ok) throw new Error('Failed to load contacts');
        
        const data = await response.json();
        displayForwardContacts(data.contacts || []);
        
    } catch (error) {
        console.error("Error loading contacts:", error);
        document.getElementById("forwardError").textContent = "Ошибка загрузки контактов";
        document.getElementById("forwardError").style.display = "block";
    }
}

// Поиск контактов для пересылки
async function searchContactsForForward(query) {
    if (query.length < 2) {
        await loadContactsForForward();
        return;
    }
    
    try {
        const response = await fetch(`/api/search-contacts?query=${encodeURIComponent(query)}`, {
            credentials: 'include'
        });
        
        if (!response.ok) throw new Error('Search failed');
        
        const data = await response.json();
        displayForwardContacts(data.users || []);
        
    } catch (error) {
        console.error("Error searching contacts:", error);
    }
}

// Отображение контактов в модальном окном
function displayForwardContacts(contacts) {
    const resultsContainer = document.getElementById("forwardResults");
    resultsContainer.innerHTML = "";
    
    if (contacts.length === 0) {
        resultsContainer.innerHTML = '<div class="text-muted">Контакты не найдены</div>';
        return;
    }
    
    contacts.forEach(contact => {
        const contactItem = document.createElement("div");
        contactItem.className = "contact-item list-group-item d-flex align-items-center";
        contactItem.dataset.contactId = contact.id;
        contactItem.innerHTML = `
            <img src="${escapeHtml(contact.avatar)}" alt="Avatar" class="rounded-circle me-2" style="width: 40px; height: 40px;">
            <span class="flex-grow-1">${escapeHtml(contact.display_name)}</span>
            <input type="radio" name="forwardContact" value="${escapeHtml(contact.id)}" class="form-check-input">
        `;
        
        contactItem.addEventListener("click", (e) => {
            if (e.target.type !== 'radio') {
                const radio = contactItem.querySelector('input[type="radio"]');
                radio.checked = !radio.checked;
            }
        });
        
        resultsContainer.appendChild(contactItem);
    });
}

// Подтверждение пересылки
async function confirmForward() {
    const modal = document.getElementById("forwardModal");
    const selectedContact = modal.querySelector('input[name="forwardContact"]:checked');
    
    if (!selectedContact) {
        document.getElementById("forwardError").textContent = "Выберите контакт для пересылки";
        document.getElementById("forwardError").style.display = "block";
        return;
    }
    
    const contactId = selectedContact.value;
    const messageContent = modal.dataset.messageContent;
    const messageAuthor = modal.dataset.messageAuthor;
    
    try {
        // Создаем или получаем чат с выбранным контактом
        const chatResponse = await fetch("/api/chats", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ 
                type: "private", 
                user_id: parseInt(contactId) 
            }),
            credentials: 'include'
        });
        
        if (!chatResponse.ok) throw new Error('Failed to create chat');
        
        const chatData = await chatResponse.json();
        const chatId = chatData.chat_id;
        
        // Отправляем пересланное сообщение
        const forwardContent = `↳ Пересланное сообщение:\n${escapeHtml(messageContent)}`;
        
        window.socket.emit("message", {
            chat_id: chatId,
            content: forwardContent,
            is_forwarded: true,
            original_author: messageAuthor
        });
        
        // Закрываем модальное окно
        const bsModal = bootstrap.Modal.getInstance(modal);
        bsModal.hide();
        
        alert("Сообщение переслано!");
        
    } catch (error) {
        console.error("Error forwarding message:", error);
        document.getElementById("forwardError").textContent = "Ошибка пересылки сообщения";
        document.getElementById("forwardError").style.display = "block";
    }
}

// Вспомогательная функция debounce
function debounce(func, wait) {
    let timeout;
    return function executedFunction(...args) {
        const later = () => {
            clearTimeout(timeout);
            func(...args);
        };
        clearTimeout(timeout);
        timeout = setTimeout(later, wait);
    };
}

// Делаем функции глобальными для доступа из HTML
window.handleMessageContextMenu = handleMessageContextMenu;
window.editMessage = editMessage;
window.deleteMessage = deleteMessage;
window.forwardMessage = forwardMessage;