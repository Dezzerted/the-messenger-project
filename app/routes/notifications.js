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

function requireAuth(req, res, next) {
  console.log('requireAuth - session:', req.session);
  if (!req.session.userId) {
    console.error("requireAuth failed: No userId in session");
    return res.status(401).json({ error: "Unauthorized" });
  }
  next();
}

router.get("/api/notifications/:chatId", requireAuth, async (req, res) => {
  const chatId = parseInt(req.params.chatId);
  const userId = parseInt(req.session.userId);
  
  console.log('GET /api/notifications/:chatId - chatId:', chatId, 'userId:', userId);
  let db;
  try {
    if (!Number.isInteger(chatId) || chatId <= 0) {
      console.error('Invalid chatId:', chatId);
      return res.status(400).json({ error: "Invalid chat ID" });
    }
    db = await mysql.createConnection(dbConfig);
    const [rows] = await db.execute(
      "SELECT enabled FROM notifications WHERE chat_id = ? AND user_id = ?",
      [chatId, userId]
    );
    console.log('Notifications query result:', rows);
    if (rows.length > 0) {
      res.json({ enabled: rows[0].enabled });
    } else {
      res.json({ enabled: true }); // Значение по умолчанию
    }
  } catch (error) {
    console.error('Error fetching notification:', error.message);
    res.status(500).json({ error: error.message });
  } finally {
    if (db) await db.end();
  }
});

router.post("/api/notifications/:chatId", requireAuth, async (req, res) => {
  const chatId = parseInt(req.params.chatId);
  const userId = parseInt(req.session.userId);
  const { enabled } = req.body;
  console.log('POST /api/notifications/:chatId - chatId:', chatId, 'userId:', userId, 'enabled:', enabled);
  let db;
  try {
    if (!Number.isInteger(chatId) || chatId <= 0) {
      console.error('Invalid chatId:', chatId);
      return res.status(400).json({ error: "Invalid chat ID" });
    }
    if (typeof enabled !== 'boolean') {
      console.error('Неверное значение "enabled":', enabled);
      return res.status(400).json({ error: "Invalid enabled value" });
    }
    db = await mysql.createConnection(dbConfig);

    const [chatRows] = await db.execute(
      "SELECT id FROM chats WHERE id = ?",
      [chatId]
    );
    if (chatRows.length === 0) {
      console.error('Chat not found:', chatId);
      return res.status(404).json({ error: "Chat not found" });
    }
    const [memberRows] = await db.execute(
      'SELECT user_id FROM chat_members WHERE chat_id = ? AND user_id = ?',
      [chatId, userId]
    );
    if (memberRows.length === 0) {
      console.error('User not a member of chat:', { userId, chatId });
      return res.status(403).json({ error: "User not a member of chat" });
    }

    const [existingRows] = await db.execute(
      "SELECT id FROM notifications WHERE chat_id = ? AND user_id = ?",
      [chatId, userId]
    );
    if (existingRows.length > 0) {
      await db.execute(
        "UPDATE notifications SET enabled = ? WHERE chat_id = ? AND user_id = ?",
        [enabled, chatId, userId]
      );
    } else {
      await db.execute(
        "INSERT INTO notifications (user_id, chat_id, enabled) VALUES (?, ?, ?)",
        [userId, chatId, enabled]
      );
    }
    console.log('Notification settings updated:', { chatId, userId, enabled });
    res.json({ message: "Notification settings updated" });
  } catch (error) {
    console.error('Error updating notification:', error.message);
    res.status(500).json({ error: error.message });
  } finally {
    if (db) await db.end();
  }
});

module.exports = router;