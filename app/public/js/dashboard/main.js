import { initWebSocket } from "./websocket.js";
import { loadGroupChats, openChat, loadMessages, initChatHandlers, createGroupChat } from "./chats.js";
import { loadContacts, addContact, removeContact, initContactSearch, initGroupChatSearch } from "./contacts.js";
import { loadProfile, loadSettings, initProfileHandlers, logout } from "./profile.js";
import { removeModalBackdrop } from "./utils.js";
import { createMessageContextMenu, attachMessageHandlers } from "./message-context.js";

window.currentChatId = null;
window.editingMessageId = null;
window.selectedUsers = [];

window.openChat = openChat;
window.addContact = addContact;
window.removeContact = removeContact;

document.addEventListener("DOMContentLoaded", () => {
    window.socket = initWebSocket(window.userId, loadMessages, loadGroupChats);
    initChatHandlers(window.socket);
    createGroupChat(window.selectedUsers, window.socket);
    initContactSearch();
    initGroupChatSearch(window.selectedUsers);
    initProfileHandlers();

    document.getElementById("profileLink").addEventListener("click", (e) => {
        e.preventDefault();
        loadProfile();
    });

    document.getElementById("settingsLink").addEventListener("click", (e) => {
        e.preventDefault();
        loadSettings();
    });

    document.getElementById("logoutLink").addEventListener("click", (e) => {
        e.preventDefault();
        logout();
    });

    document.getElementById("profileModal").addEventListener("hidden.bs.modal", removeModalBackdrop);
    document.getElementById("settingsModal").addEventListener("hidden.bs.modal", removeModalBackdrop);
    document.getElementById("createChatModal").addEventListener("hidden.bs.modal", removeModalBackdrop);

    // Создаем контекстное меню при загрузке
    createMessageContextMenu();
    
    // Добавляем обработчик на контейнер сообщений
    attachMessageHandlers();

    loadContacts();
    loadGroupChats();
});
