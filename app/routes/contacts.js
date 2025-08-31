const express = require('express');
const mysql = require('mysql2/promise');
const router = express.Router();

const dbConfig = {
    host: process.env.DB_HOST,
    port: process.env.DB_PORT,
    database: process.env.DB_DATABASE,
    user: process.env.DB_USERNAME,
    password: process.env.DB_PASSWORD
};

//Middleware для проверки авторизации
function requireAuth(req, res, next) {
    console.log('requireAuth - Session userId:', req.session.userId);
    if (!req.session.userId) {
        console.error('requireAuth failed: No userId in session');
        return res.status(401).json({ error: "Unauthorized" })
        // return res.redirect('/');
    }
    next();
};
module.exports = (io) => {
// Существующий маршрут /api/search (ищет всех зарегистрированных пользователей)
router.get('/api/search', requireAuth, async (req, res) => {
  const userId = parseInt(req.session.userId);
  const query = req.query.query ? req.query.query.trim() : '';
  console.log('GET /api/search - userId:', userId, 'query:', query);
  try {
    if (query.length < 2) {
      console.error('Search query too short:', query);
      return res.status(400).json({ error: 'Query must be at least 2 characters' });
    }
    const db = await mysql.createConnection(dbConfig);
    try {
      const [rows] = await db.execute(
        'SELECT id, COALESCE(username, email) AS display_name, avatar ' +
        'FROM users WHERE (username LIKE ? OR email LIKE ?) AND id != ?',
        [`%${query}%`, `%${query}%`, userId]
      );
      console.log('Search results (all users):', rows.length);
      res.json({ users: rows });
    } finally {
      await db.end();
    }
  } catch (error) {
    console.error('Error searching users:', error);
    res.status(500).json({ error: 'Internal server error' });
  }
});

// Маршрут для поиска среди контактов пользователям (при создании группового чата)
router.get('/api/search-contacts', requireAuth, async (req, res) => {
  const userId = parseInt(req.session.userId);
  const query = req.query.query ? req.query.query.trim() : '';
  console.log('GET /api/search-contacts - userId:', userId, 'query:', query);
  try {
    if (query.length < 2) {
      console.error('Search query too short:', query);
      return res.status(400).json({ error: 'Query must be at least 2 characters' });
    }
    const db = await mysql.createConnection(dbConfig);
    try {
      const [rows] = await db.execute(
        'SELECT DISTINCT u.id, COALESCE(u.username, u.email) AS display_name, u.avatar ' +
        'FROM users u ' +
        'JOIN contacts c ON u.id = c.contact_id ' +
        'WHERE c.user_id = ? AND (u.username LIKE ? OR u.email LIKE ?)',
        [userId, `%${query}%`, `%${query}%`]
      );
      console.log('Search results (contacts):', rows.length);
      res.json({ users: rows });
    } finally {
      await db.end();
    }
  } catch (error) {
    console.error('Error searching contacts:', error);
    res.status(500).json({ error: 'Internal server error' });
  }
});


// Добавление в контакты
router.post('/api/contacts', requireAuth, async (req, res) => {
    const { contact_id } = req.body;
    const userId = parseInt(req.session.userId);
    let db;
    console.log('POST /api/contacts - userId:', userId, 'contact_id:', contact_id);
    try {
        if (!Number.isInteger(contact_id) || contact_id <= 0) {
            return res.status(400).json({ error: 'Invalid contact_id' });
        }
        if (contact_id === userId) {
            return res.status(400).json({ error: 'Cannot add yourself to contacts' });
        }
        db = await mysql.createConnection(dbConfig);
        await db.beginTransaction();
        
        //Проверка существования пользователя
        const [userRows] = await db.execute('SELECT id FROM users WHERE id = ?', [contact_id]);
        if (userRows.length === 0) {
            await db.rollback();
            return res.status(400).json({ error: 'User not found' });
        }

        //Проверка, есть ли уже контакт
        const [existingContact] = await db.execute('SELECT contact_id FROM contacts WHERE user_id = ? AND contact_id = ?', [userId, contact_id]);
        if (existingContact.length > 0) {
            await db.rollback();
            return res.status(400).json({ error: 'User already in contacts' });
        }

        // Проверяем, есть ли существующий приватный чат
      const [existingChat] = await db.execute(
        'SELECT c.id FROM chats c ' +
        'JOIN chat_members cm1 ON c.id = cm1.chat_id ' +
        'JOIN chat_members cm2 ON c.id = cm2.chat_id ' +
        'WHERE c.type = "private" AND cm1.user_id = ? AND cm2.user_id = ?',
        [userId, contact_id]
      );

      let chatId;
      if (existingChat.length > 0) {
        chatId = existingChat[0].id;
        console.log('Existing chat found:', chatId);
      } else {
        //Создаем приватный чат сразу придобавлении контакта
        const [chatResult] = await db.execute('INSERT INTO chats (type, creator_id) VALUES (?, ?)',
        ['private', userId]
      );
      chatId = chatResult.insertId;
      console.log('Created chat:', chatId);

      // Добавляем участников чата
      await db.execute('INSERT INTO chat_members (chat_id, user_id) VALUES (?, ?), (?, ?)',
        [chatId, userId, chatId, contact_id]
      );

      // Создаем записи в notifications для обоих пользователей
        await db.execute(
          'INSERT INTO notifications (user_id, chat_id, enabled) VALUES (?, ?, ?), (?, ?, ?)',
          [userId, chatId, true, contact_id, chatId, true]
        );
        console.log('Notifications created for chat:', { chatId, userId, contactId: contact_id });
      }

      // Добавляем контакт
      await db.execute('INSERT INTO contacts (user_id, contact_id) VALUES (?, ?)',
        [userId, contact_id]
      );

      await db.commit();
      console.log('Contact added successfully:', { userId, contact_id, chatId });
      res.json({ message: 'Contact added successfully', chat_id: chatId });
    } catch (error) {
      if (db) await db.rollback();
      console.error('Error adding contact:', error.message);
      res.status(500).json({ error: error.message });
    } finally {
      if (db) await db.end();
    }
  });

// Удаление из контактов
router.delete('/api/contacts/:contactId', requireAuth, async (req, res) => {
    const contactId = parseInt(req.params.contactId);
    const userId = parseInt(req.session.userId);
    let db;
    console.log('DELETE /api/contacts/:contactId - userId:', userId, 'contactId:', contactId);
    try {
        if (!Number.isInteger(contactId) || contactId <= 0) {
            return res.status(400).json({ error: 'Invalid contact id' });
        }
        db = await mysql.createConnection(dbConfig);
        await db.beginTransaction();

        //Проверяем, есть ли контакт
        const [existingContact] = await db.execute('SELECT contact_id FROM contacts WHERE user_id = ? AND contact_id = ?', [userId, contactId]);
        if (existingContact.length === 0) {
            await db.rollback();
            return res.status(400).json({ error: 'Контакты не найдены' });
        }

        //Находим приватный чат между контактами
        const [chatRows] = await db.execute(
          'SELECT c.id FROM chats c ' + 
          'JOIN chat_members cm1 ON c.id = cm1.chat_id ' + 
          'JOIN chat_members cm2 ON c.id = cm2.chat_id ' + 
          'WHERE c.type = "private" AND cm1.user_id = ? AND cm2.user_id = ?', [userId, contactId]);

          console.log("Какие-то данные:", chatRows);
          const chatId = chatRows[0].id;
          console.log(typeof chatId);
          

        if (chatRows.length > 0) {
          await db.execute('DELETE FROM messages WHERE chat_id = ?', [chatId]);
          await db.execute('DELETE FROM chat_members WHERE chat_id = ?', [chatId]);
          await db.execute('DELETE FROM notifications WHERE chat_id = ?', [chatId]);
          await db.execute('DELETE FROM chats WHERE id = ?', [chatId]);
          io.to(`user_${userId}`).emit('chat_deleted', { chat_id: chatId });
          io.to(`user_${contactId}`).emit('chat_deleted', { chat_id: chatId });
        }

        await db.execute('DELETE FROM contacts WHERE user_id = ? AND contact_id = ?', [userId, contactId]);
        await db.commit();
        console.log('Contact and chat deleted:', { userId, contactId });
        io.to(`user_${userId}`).emit('contact_removed', { contactId });
        io.to(`user_${contactId}`).emit('contact_removed', { userId });
        res.json({ message: 'Контакт и переписка удалены'});
      } catch (error) {
        if (db) await db.rollback();
        console.error('Ошибка удаления контакта:', error);
        res.status(500).json({ error: error.message });
      } finally {
        if (db) await db.end();
      }});

// Получение списка контактов
router.get('/api/contacts', requireAuth, async (req, res) => {
    const userId = parseInt(req.session.userId);
    console.log('GET /api/contacts - userId:', userId);
    let db;
    try {
        db = await mysql.createConnection(dbConfig);
        const [contacts] = await db.execute(
            'SELECT u.id, COALESCE(u.username, u.email) AS display_name, u.avatar, c2.id AS chat_id ' +
            'FROM contacts c ' +
            'JOIN users u ON c.contact_id = u.id ' +
            'JOIN chat_members cm_current ON cm_current.user_id = c.user_id ' +
            'JOIN chat_members cm_contact ON cm_contact.chat_id = cm_current.chat_id AND cm_contact.user_id = c.contact_id ' +
            'JOIN chats c2 ON c2.id = cm_current.chat_id AND c2.type = "private" ' +
            'WHERE c.user_id = ?',
            [userId]
        );
        console.log('Contacts fetched:', contacts.length);
        await db.end();
        res.json({ contacts });
    } catch (error) {
        res.status(500).json({ error: error.message });
    } finally {
      if (db) await db.end();
    }
});

return router;
};