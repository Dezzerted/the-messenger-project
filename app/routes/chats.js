const express = require("express");
const mysql = require("mysql2/promise");
const router = express.Router();

const dbConfig = {
  host: process.env.DB_HOST,
  port: process.env.DB_PORT,
  database: process.env.DB_DATABASE,
  user: process.env.DB_USERNAME,
  password: process.env.DB_PASSWORD,
};

// Middleware для проверки авторизации
function requireAuth(req, res, next) {
  console.log('requireAuth - session:', req.session);
  if (!req.session.userId) {
    console.error("requireAuth failed: No userId in session");
    return res.status(401).json({ error: "Unauthorized" });
  }
  next();
}

module.exports = (io) => {
  // Маршрут для получения ID чата
  router.get("/api/chats", requireAuth, async (req, res) => {
    const { type, user_id } = req.query;
    const userId = parseInt(req.session.userId);
    let db;
    console.log('GET /api/chats called with type:', type, 'user_id:', user_id, 'session.userId:', userId);
    try {
      if (type !== 'private' || !user_id || isNaN(parseInt(user_id))) {
        console.error('Invalid query parameters:', { type, user_id });
        return res.status(400).json({ error: 'Invalid type or user_id' });
      }
      db = await mysql.createConnection(dbConfig);
      const [rows] = await db.execute(
        "SELECT c.id AS chat_id " +
         "FROM chats c " +
         "JOIN chat_members cm1 ON c.id = cm1.chat_id " +
         "JOIN chat_members cm2 ON c.id = cm2.chat_id " +
         "WHERE c.type = ? AND cm1.user_id = ? AND cm2.user_id = ?",
        ['private', userId, parseInt(user_id)]
      );
      console.log('Query result:', rows);
      if (rows.length > 0) {
        res.json({ chat_id: rows[0].chat_id });
      } else {
        res.json({ chat_id: null });
      }
    } catch (error) {
      console.error('Error fetching chat:', error.message);
      res.status(500).json({ error: error.message });
    } finally {
      if (db) await db.end();
    }
  });

  // Маршрут для чата
  router.get("/chat/:chatId", requireAuth, async (req, res) => {
    const userId = req.session.userId;
    const chatId = parseInt(req.params.chatId);
    let db;
    try {
      db = await mysql.createConnection(dbConfig);
      const [chatRows] = await db.execute("SELECT type, name FROM chats WHERE id = ?", [chatId]);
      if (chatRows.length === 0) {
        return res.render("chat", {
          error: "Chat not found",
          chat_id: chatId,
          chat_type: "private",
          chat_name: "Chat",
          messages: [],
          user_id: userId,
          user_display_name: "User",
          user_avatar: "/avatars/default.png",
        });
      }
      const chat = chatRows[0];
      const [accessRows] = await db.execute("SELECT user_id FROM chat_members WHERE chat_id = ? AND user_id = ?", [chatId, userId]);
      if (accessRows.length === 0) {
        return res.status(403).render("chat", {
          error: "Access denied",
          chat_id: chatId,
          chat_type: chat.type,
          chat_name: chat.name || "Chat",
          messages: [],
          user_id: userId,
          user_display_name: "User",
          user_avatar: "/avatars/default.png",
        });
      }
      const [messages] = await db.execute(
        "SELECT m.content, m.created_at, COALESCE(u.username, u.email) AS display_name, u.avatar " +
        "FROM messages m JOIN users u ON m.user_id = u.id WHERE m.chat_id = ? ORDER BY m.created_at",
        [chatId]
      );
      const [userRows] = await db.execute("SELECT COALESCE(username, email) AS display_name, avatar FROM users WHERE id = ?", [userId]);
      res.render("chat", {
        chat_id: chatId,
        chat_type: chat.type,
        chat_name: chat.name || "Private Chat",
        messages,
        user_id: userId,
        user_display_name: userRows[0]?.display_name || "User",
        user_avatar: userRows[0]?.avatar || "/avatars/default.png",
        error: null,
      });
    } catch (error) {
      res.render("chat", {
        error: error.message,
        chat_id: chatId,
        chat_type: "private",
        chat_name: "Chat",
        messages: [],
        user_id: userId,
        user_display_name: "User",
        user_avatar: "/avatars/default.png",
      });
    } finally {
      if (db) await db.end();
    }
  });

  router.get("/api/group-chats", requireAuth, async (req, res) => {
    const userId = parseInt(req.session.userId);
    console.log("GET /api/group-chats - userId:", userId);
    let db;
    try {
      db = await mysql.createConnection(dbConfig);
      const [rows] = await db.execute(
        "SELECT c.id, c.name, c.creator_id, n.enabled AS notification_enabled " +
        "FROM chats c " +
        "JOIN chat_members cm ON c.id = cm.chat_id " +
        "LEFT JOIN notifications n ON c.id = n.chat_id AND n.user_id = ? " +
        'WHERE cm.user_id = ? AND c.type = ?',
        [userId, userId, "group"]
        );
        console.log('Group chats query result:', rows)
        res.json({ chats: rows });
    } catch (error) {
      console.error("Error fetching group chats:", error);
      res.status(500).json({ error: error.message })
    } finally {
      if (db) await db.end()
    }
  });

  // Создание чата
  router.post("/api/chats", requireAuth, async (req, res) => {
    const { type, user_id, name, user_ids } = req.body;
    const creatorId = parseInt(req.session.userId);
    let db;
    try {
      if (!type || !["private", "group"].includes(type)) {
        console.error("Invalid chat type:", type);
        return res.status(400).json({ error: "Invalid chat type" });
      }
      db = await mysql.createConnection(dbConfig);
      await db.beginTransaction();

      if (type === "private") {
        if (user_id <= 0 || !Number.isInteger(user_id) || user_id === creatorId) {
            await db.rollback();
            console.error("Invalid user_id for private chat:", user_id);
            return res.status(400).json({ error: "Invalid user ID" });
          }
          const [userRows] = await db.execute("SELECT id FROM users WHERE id = ?", [user_id]);
          if (userRows.length === 0) {
            await db.rollback();
            console.error("User not found:", user_id);
            return res.status(404).json({ error: "User not found" });
          }
          const [existingChat] = await db.execute(
            "SELECT c.id FROM chats c " +
            "JOIN chat_members cm1 ON c.id = cm1.chat_id " +
            "JOIN chat_members cm2 ON c.id = cm2.chat_id " +
            'WHERE c.type = ? AND cm1.user_id = ? AND cm2.user_id = ?',
            ["private", creatorId, user_id]
          );
          if (existingChat.length > 0) {
            await db.rollback();
            console.log("Private chat already exists:", existingChat[0].id);
            return res.json({ chat_id: existingChat[0].id });
          }
          const [result] = await db.execute("INSERT INTO chats (type, creator_id) VALUES (?, ?)", ["private", creatorId]);
          const chatId = result.insertId;
          await db.execute("INSERT INTO chat_members (chat_id, user_id) VALUES (?, ?), (?, ?)", [chatId, creatorId, chatId, user_id]);
          await db.execute("INSERT INTO notifications (user_id, chat_id, enabled) VALUES (?, ?, ?), (?, ?, ?)", [creatorId, chatId, true, user_id, chatId, true]);
          await db.commit();
          console.log("Created private chat:", chatId);
          // Уведомляем участников
          io.to(`user_${user_id}`).emit("chat_created", {
            chat_id: chatId,
            type: "private"
          });
          res.json({ message: "Chat created successfully", chat_id: chatId});
        } else {
          if (!name || !Array.isArray(user_ids) || user_ids.length === 0) {
            await db.rollback();
            console.error("Invalid group chat data:", { name, user_ids });
            return res.status(400).json({ error: "Name and user_ids are required" });
          }
          //Приводим user_ids к числам и проверяем валидность
          const validUserIds = [...new Set([creatorId, ...user_ids])].filter(id => Number.isInteger(id) && id > 0);
          const [userRows] = await db.execute(`SELECT id FROM users WHERE id IN (${validUserIds.map(() => '?').join(',')})`, validUserIds);
          if (userRows.length !== validUserIds.length) {
            await db.rollback();
            return res.status(400).json({ error: 'Пользователи не найдены'})
          }
          const [result] = await db.execute('INSERT INTO chats (type, name, creator_id) VALUES (?, ?, ?)', ['group', name, creatorId]);
          const chatId = result.insertId;
          const values = validUserIds.map(userId => [chatId, userId]);
          await db.execute(`INSERT INTO chat_members (chat_id, user_id) VALUES ${validUserIds.map(() => '(?, ?)').join(',')}`, values.flat());
          const notificationValues = validUserIds.map(userId => [userId, chatId, true]);
          await db.execute(`INSERT INTO notifications (user_id, chat_id, enabled) VALUES ${validUserIds.map(() => '(?, ?, ?)').join(',')}`, notificationValues.flat());
          await db.commit();
          validUserIds.forEach(userId => {
            if (userId !== creatorId) {
              io.to(`user_${userId}`).emit('chat_created', {
                chat_id: chatId,
                type: 'group',
                name
              })
            }
          });
          res.json({ message: 'Групповой чат создан', chat_id: chatId });
        }
      } catch (error) {
        if (db) await db.rollback();
        console.error('Ошибка создания чата:', error);
        res.status(500).json({ error: error.message });
      } finally {
        if (db) await db.end();
      }
    })

  // Удаление сообщения
  router.delete("/api/message/:messageId", requireAuth, async (req, res) => {
    const messageId = parseInt(req.params.messageId);
    const userId = parseInt(req.session.userId);
    let db;
    try {
      if (!Number.isInteger(messageId) || messageId <= 0) {
        return res.status(400).json({ error: "Invalid message ID" });
      }
      db = await mysql.createConnection(dbConfig);

      //Проверяем, что сообщение принадлежит пользователю
      const [messageRows] = await db.execute("SELECT chat_id, user_id FROM messages WHERE id = ? AND user_id = ?", [messageId, userId]);
      if (messageRows.length === 0) {
        return res.status(403).json({ error: "Message not found or access denied" })}
      const chatId = parseInt(messageRows[0].chat_id);
      //Удаляем сообщение
      await db.execute("DELETE FROM messages WHERE id = ?", [messageId]);
      //Уведомляем участников чата об удалении соообщения
      const [chatRows] = await db.execute("SELECT type FROM chats WHERE id = ?", [chatId]);
      if (chatRows.length > 0) {
        const chatType = chatRows[0].type;
        if (chatType === "group") {
          io.to(`chat_${chatId}`).emit("message_deleted", {message_id: messageId});
        } else {
          const [members] = await db.execute("SELECT user_id FROM chat_members WHERE chat_id = ?", [chatId]);
          members.forEach((member) => {
            io.to(`user_${member.user_id}`).emit("message_deleted", {message_id: messageId});
          });
        }
      }
      res.json({ message: "Message deleted" });
    } catch (error) {
      console.error('Error deleting message:', error.message);
      res.status(500).json({ error: error.message });
    } finally {
      if (db) await db.end();
    }
  });

  //Получение сообщение
  router.get("/api/messages/:chatId", requireAuth, async (req, res) => {
    const chatId = parseInt(req.params.chatId);
    const userId = parseInt(req.session.userId);
    let db;
    try {
      if (!Number.isInteger(chatId) || chatId <= 0) {
        console.error("Invalid chat ID:", chatId);
        return res.status(400).json({ error: "Invalid chat ID" });
      }
      db = await mysql.createConnection(dbConfig);
        const [messages] = await db.execute(
          "SELECT m.id, m.content, m.created_at, m.user_id, m.edited_at, COALESCE(u.username, u.email) AS display_name, u.avatar " +
          "FROM messages m " +
          "JOIN users u ON m.user_id = u.id " +
          "WHERE m.chat_id = ? " +
          "ORDER BY m.created_at ASC",
          [chatId]);
        res.json({ messages });
      } catch (error) {
      console.error("Error fetching messages:", error);
      res.status(500).json({ error: "Internal server error" });
    } finally {
      if (db) await db.end();
    } 
  });

  // Редактирование сообщения
  router.patch("/api/messages/:messageId", requireAuth, async (req, res) => {
    const messageId = parseInt(req.params.messageId);
    const userId = parseInt(req.session.userId);
    const { content } = req.body;
    let db;
    try {
      if (!Number.isInteger(messageId) || messageId <= 0) {
        console.error("Invalid message ID:", messageId);
        return res.status(400).json({ error: "Invalid message ID" });
      }
      if (!content || content.trim().length === 0) {
        console.error("Content is empty");
        return res.status(400).json({ error: "Content cannot be empty" });
      }
      db = await mysql.createConnection(dbConfig);
        // Проверяем, что сообщение принадлежит пользователю
        const [messageRows] = await db.execute("SELECT chat_id, user_id FROM messages WHERE id = ? AND user_id = ?", [messageId, userId]);
        if (messageRows.length === 0) {
          console.error("Message not found or access denied:", messageId, userId);
          return res.status(403).json({ error: "Message not found or access denied" });
        }
        const chatId = parseInt(messageRows[0].chat_id); // Явное получение chat_id
        // Обновляем сообщение
        await db.execute("UPDATE messages SET content = ?, edited_at = NOW() WHERE id = ?", [content.trim(), messageId]);
        // Получаем обновленное сообщение
        const [updatedMessage] = await db.execute(
          "SELECT m.id, m.chat_id, m.user_id, m.content, m.created_at, m.edited_at, COALESCE(u.username, u.email) AS display_name, u.avatar " +
          "FROM messages m JOIN users u ON m.user_id = u.id WHERE m.id = ?",
          [messageId]
        );
        if (updatedMessage.length === 0) {
          console.error("Failed to retrieve updated message:", messageId);
          return res.status(500).json({ error: "Failed to retrieve updated message" });
        }
        const message = updatedMessage[0];
        const messageData = {
            id: parseInt(message.id),
            chat_id: parseInt(message.chat_id),
            user_id: parseInt(message.user_id),
            content: message.content,
            created_at: message.created_at,
            edited_at: message.edited_at,
            display_name: message.display_name,
            avatar: message.avatar,
          };
        // Отправляем событие message_edited
        const [chatRows] = await db.execute("SELECT type FROM chats WHERE id = ?", [chatId]);
        if (chatRows.length > 0) {
          const chatType = chatRows[0].type;
          console.log("Emitting message_edited:", messageData, "to chat:", chatId, "type:", chatType); // Отладка
          if (chatType === "group") {
            io.to(`chat_${chatId}`).emit("message_edited", messageData);
          } else {
            const [members] = await db.execute("SELECT user_id FROM chat_members WHERE chat_id = ?", [chatId]);
            members.forEach((member) => {
              io.to(`user_${member.user_id}`).emit("message_edited", messageData);
            });
          }
        } res.json({ message: "Message edited" });
      } catch (error) {
      console.error("Error editing message:", error);
      res.status(500).json({ error: "Internal server error" });
    } finally {
        if (db) await db.end();
      }
  });

  // Удаление чата
  router.delete("/api/chats/:chatId", requireAuth, async (req, res) => {
    const chatId = parseInt(req.params.chatId);
    const userId = parseInt(req.session.userId);
    let db;
    console.log("DELETE /api/chats/:chatId - chatId:", chatId, "userId:", userId); // Отладка
    try {
      if (!Number.isInteger(chatId) || chatId <= 0) {
        console.error("Invalid chat ID:", chatId);
        return res.status(400).json({ error: "Invalid chat ID" });
      }
      db = await mysql.createConnection(dbConfig);
      await db.beginTransaction();

      // Проверяем, что пользователь участвует в чате
      const [chatRows] = await db.execute("SELECT creator_id FROM chats WHERE id = ? AND type = ?", [chatId, 'group']);
      if (chatRows.length === 0) {
        await db.rollback();
        return res.status(404).json({ error: "Чат не найден" })
      }

      if (chatRows[0].creator_id !== userId) {
        await db.rollback();
        return res.status(403).json({ error: 'Только создатель может удалить чат'})
      }

      await db.execute('DELETE FROM messages WHERE chat_id = ?', [chatId]);
      await db.execute('DELETE FROM chat_members WHERE chat_id = ?', [chatId]);
      await db.execute('DELETE FROM notifications WHERE chat_id = ?', [chatId]);
      await db.execute('DELETE FROM chats WHERE id = ?', [chatId]);

      await db.commit();
      io.to(`chat_${chatId}`).emit('chat_deleted', { chat_id: chatId });
      res.json({ message: 'Групповой чат удален'});
    } catch (error) {
      if (db) await db.rollback();
      console.error('Ошибка удаления чата:', error);
      res.status(500).json({ error: error.message });
    } finally {
      if (db) await db.end()
    }
  });

  //Маршрут выхода из группового чата
  router.post('/api/chats/:chatId/leave', requireAuth, async (req, res) => {
    const chatId = parseInt(req.params.chatId);
    const userId = parseInt(req.session.userId);
    let db;
    console.log('POST /api/chats/:chatId/leave - chatId:', chatId, 'userId:', userId)
    try {
      if (!Number.isInteger(chatId) || chatId <= 0) {
        return res.status(400).json({ error: 'Invalid chat ID'})
      }
      db = await mysql.createConnection(dbConfig);
      await db.beginTransaction();

      const [chatRows] = await db.execute('SELECT creator_id FROM chats WHERE id = ? AND type = ?', [chatId, 'group']);
      if (chatRows.length === 0) {
        await db.rollback();
        return res.status(404).json({ error: 'Чат не найден'})
      }
      if (chatRows[0].creator_id === userId) {
        await db.rollback();
        return res.status(403).json({ error: 'Создатель чата не может покинуть чат, только удалить'})
      }

      const [memberRows] = await db.execute('SELECT user_id FROM chat_members WHERE chat_id = ? AND user_id = ?', [chatId, userId]);
      if (memberRows.length === 0) {
        await db.rollback();
        return res.status(400).json({ error: 'Пользователь не участник этого чата'})
      }

      await db.execute('DELETE FROM chat_members WHERE chat_id = ? AND user_id = ?', [chatId, userId]);
      await db.execute('DELETE FROM notifications WHERE chat_id = ? AND user_id = ?', [chatId, userId]);

      await db.commit();
      io.to(`user_${userId}`).emit('chat_left', { chat_id: chatId});
      res.json({ message: 'Чат покинут'})
    } catch (error) {
      if (db) await db.rollback();
      console.error('Ошибка выхода из чата', error);
      res.status(500).json({ error: error.message })
    } finally {
      if (db) await db.end()
    }
  });

  return router;
};

