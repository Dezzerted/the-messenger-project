//Логика профиля и настроек
// Загрузка профиля
export async function loadProfile() {
  try {
    const response = await fetch("/api/profile");
    const data = await response.json();
    const profileContent = document.getElementById("profileContent");
    if (data.error) {
      profileContent.innerHTML = `<div class="alert alert-danger">${data.error}</div>`;
    } else {
      profileContent.innerHTML = `<div class="text-center"><img src="${data.avatar || "/avatars/default.png"}" alt="Avatar" class="rounded-circle mb-3" style="width: 100px; height: 100px;">${!data.hide_email ? `<p><strong>Email:</strong> ${data.email || "N/A"}</p>` : "" }<p><strong>Username:</strong> ${data.username || "N/A"}</p>
        </div>`;
    }
    const modal = new bootstrap.Modal(document.getElementById("profileModal"));
    modal.show();
  } catch (error) {
    document.getElementById("profileContent").innerHTML = '<div class="alert alert-danger">Error loading profile</div>';
    const modal = new bootstrap.Modal(document.getElementById("profileModal"));
    modal.show();
  }
}

// Загрузка настроек
export async function loadSettings() {
  try {
    // Загрузка текущих данных профиля
    const response = await fetch("/api/profile");
    const data = await response.json();
    if (data.avatar) {
      document.getElementById("currentAvatar").src = data.avatar;
    }
    document.getElementById("hideEmail").checked = data.hide_email || false;
    document.getElementById("emailVisibilitySection").style.display = data.username ? "block" : "none";
    document.getElementById("usernameCurrent").innerText = data.username
      ? `Твой текущий никнейм: ${data.username}`
      : "Никнейм не задан";
    document.getElementById("usernameCurrent").style.display = "block";
    document.getElementById("usernameSuccess").style.display = "none"; //Скрыть сообщение при открытии
  } catch (error) {
    console.error("Error loading settings:", error);
  }
  const modal = new bootstrap.Modal(document.getElementById("settingsModal"));
  document.getElementById("avatarError").style.display = "none";
  document.getElementById("usernameError").style.display = "none";
  document.getElementById("usernameInput").value = "";
  modal.show();
}

// Функция для получения CSRF токена
function getCsrfToken(formId) {
  return document.querySelector(`#${formId} input[name="_csrf"]`)?.value;
}

//Обработка формы аватара
export function initProfileHandlers() {
  document.getElementById("avatarForm").addEventListener("submit", async (e) => {
      e.preventDefault();
      const formData = new FormData(e.target);
      const csrfToken = getCsrfToken('avatarForm');

      try {
        const response = await fetch("/api/settings/avatar", {
          method: "POST",
          headers: {
            'X-CSRF-Token': csrfToken // ← Добавляем CSRF токен в заголовок
          },
          body: formData,
        });
        const data = await response.json();
        if (data.message && data.avatar) {
          document.getElementById("currentAvatar").src = data.avatar; // Обновить аватар
          document.getElementById("avatarInput").value = "";
        } else {
          document.getElementById("avatarError").innerText = data.error || "Ошибка при загрузке аватара";
          document.getElementById("avatarError").style.display = "block";
        }
      } catch (error) {
        document.getElementById("avatarError").innerText = "Ошибка при загрузке аватара";
        document.getElementById("avatarError").style.display = "block";
      }
    });

  // Удаление аватара
  document.getElementById("removeAvatarButton").addEventListener("click", async () => {
      const csrfToken = getCsrfToken('avatarForm');
      try {
        const response = await fetch("/api/settings/remove-avatar", {
          method: "POST",
          headers: { 
            "Content-Type": "application/json",
            'X-CSRF-Token': csrfToken 
          },
          body: JSON.stringify({ 
            _csrf: csrfToken
          }),
        });
        const data = await response.json();
        if (data.message) {
          document.getElementById("currentAvatar").src = "/avatars/default.png";
        } else {
          document.getElementById("avatarError").innerText = data.error || "Ошибка при удалении аватара";
          document.getElementById("avatarError").style.display = "block";
        }
      } catch (error) {
        document.getElementById("avatarError").innerText = "Ошибка при удалении аватара";
        document.getElementById("avatarError").style.display = "block";
      }
    });

  // Обработка формы никнейма
  document.getElementById("usernameForm").addEventListener("submit", async (e) => {
      e.preventDefault();
      const username = document.getElementById("usernameInput").value;
      const csrfToken = getCsrfToken('usernameForm');

      if (!username || username.length > 15) {
        document.getElementById("usernameError").innerText = "Имя пользователя должно быть от 1-15 символов";
        document.getElementById("usernameError").style.display = "block";
        return;
      }
      try {
        const response = await fetch("/api/settings/username", {
          method: "POST",
          headers: { 
            "Content-Type": "application/json",
            'X-CSRF-Token': csrfToken 
          },
          body: JSON.stringify({ 
            username,
            _csrf: csrfToken
           }),
        });
        const data = await response.json();
        if (data.message) {
          document.getElementById("usernameInput").value = "";
          document.getElementById("usernameError").style.display = "none"; // Скрыть ошибку
          document.getElementById("emailVisibilitySection").style.display = "block"; // Показать checkbox
          document.getElementById("usernameSuccess").innerText = `Твой новый никнейм: ${username}`;
          document.getElementById("usernameCurrent").style.display = "none";
          document.getElementById("usernameSuccess").style.display = "block";
        } else {
          document.getElementById("usernameError").innerText = data.error || "Ошибка при обновлении никнейма";
          document.getElementById("usernameError").style.display = "block";
        }
      } catch (error) {
        document.getElementById("usernameError").innerText = "Ошибка при обновлении никнейма";
        document.getElementById("usernameError").style.display = "block";
      }
    });

  // Обработка видимости email
  document.getElementById("hideEmail").addEventListener("change", async (e) => {
    const csrfToken = getCsrfToken('avatarForm'); // Берем токен из любой формы
    try {
      const response = await fetch("/api/settings/email-visibility", {
        method: "POST",
        headers: { 
          "Content-Type": "application/json",
          'X-CSRF-Token': csrfToken
        },
        body: JSON.stringify({ 
          hide_email: e.target.checked,
          _csrf: csrfToken
        }),
      });
      const data = await response.json();
      if (!data.message) {
        document.getElementById("avatarError").innerText = data.error || "Ошибка при обработке видимости e-mail";
        document.getElementById("avatarError").style.display = "block";
      }
    } catch (error) {
      document.getElementById("avatarError").innerText = "Ошибка при обработке видимости e-mail";
      document.getElementById("avatarError").style.display = "block";
    }
  });
}

// Обработка выхода
export async function logout() {
  const csrfToken = document.querySelector('input[name="_csrf"]')?.value;

  try {
    const response = await fetch("/api/logout", { 
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        'X-CSRF-Token': csrfToken
      },
      body: JSON.stringify({
        _csrf: csrfToken
      })
    });
    const data = await response.json();
    if (data.message) {
      window.location.href = "/";
    } else {
      alert(data.error || "Ошибка при выходе");
    }
  } catch (error) {
    alert("Ошибка при выходе");
  }
}
