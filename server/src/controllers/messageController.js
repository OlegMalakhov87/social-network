const messageService = require('../services/messageService');
const { notifyUser } = require('../websocket');

const messageController = {
  /**
   * Возвращает список диалогов.
   *
   * @param {import('express').Request} req - Запрос Express
   * @param {import('express').Response} res - Ответ Express
   * @param {import('express').NextFunction} next - Следующий промежуточный обработчик
   * @returns {Promise<void>} Завершает ответ или передает ошибку дальше.
   */
  getDialogs: async (req, res, next) => {
    try {
      const currentUserId = Number(req.user?.id);
      const { page, limit, q } = req.query;
      const result = await messageService.getDialogs({
        currentUserId,
        page,
        limit,
        q: q || '',
      });
      res.status(200).json(result);
    } catch (error) {
      next(error);
    }
  },

  /**
   * Возвращает переписку с выбранным пользователем.
   *
   * @param {import('express').Request} req - Запрос Express
   * @param {import('express').Response} res - Ответ Express
   * @param {import('express').NextFunction} next - Следующий промежуточный обработчик
   * @returns {Promise<void>} Завершает ответ или передает ошибку дальше.
   */
  getConversation: async (req, res, next) => {
    try {
      const { partnerId } = req.params;
      const { page, limit } = req.query;
      const currentUserId = Number(req.user?.id);
      const result = await messageService.getConversation({
        currentUserId,
        partnerId: Number(partnerId),
        page,
        limit,
      });
      res.status(200).json(result);
    } catch (error) {
      next(error);
    }
  },

  /**
   * Возвращает сообщение по идентификатору.
   *
   * @param {import('express').Request} req - Запрос Express
   * @param {import('express').Response} res - Ответ Express
   * @param {import('express').NextFunction} next - Следующий промежуточный обработчик
   * @returns {Promise<void>} Завершает ответ или передает ошибку дальше.
   */
  getMessageById: async (req, res, next) => {
    try {
      const { messageId } = req.params;
      const currentUserId = Number(req.user?.id);
      const result = await messageService.getMessageById(
        Number(messageId),
        currentUserId
      );
      res.status(200).json(result);
    } catch (error) {
      next(error);
    }
  },

  /**
   * Отправляет сообщение.
   *
   * @param {import('express').Request} req - Запрос Express
   * @param {import('express').Response} res - Ответ Express
   * @param {import('express').NextFunction} next - Следующий промежуточный обработчик
   * @returns {Promise<void>} Завершает ответ или передает ошибку дальше.
   */
  sendMessage: async (req, res, next) => {
    try {
      const { receiverId, content, clientRequestId } = req.body;
      const currentUserId = Number(req.user?.id);

      const result = await messageService.sendMessage(
        currentUserId,
        Number(receiverId),
        content,
        clientRequestId
      );

      res.status(result.created ? 201 : 200).json(result);

      // Повторный запрос не должен создавать новое уведомление.
      if (!result.created) return;

      // Синхронизирует новое сообщение во всех вкладках обоих участников.
      const payload = {
        type: 'new_message',
        data: result.message,
      };

      for (const userId of [currentUserId, Number(receiverId)]) {
        void notifyUser(userId, payload).catch((error) => {
          console.error('Ошибка уведомления о новом сообщении:', error);
        });
      }
    } catch (error) {
      next(error);
    }
  },

  /**
   * Обновляет сообщение.
   *
   * @param {import('express').Request} req - Запрос Express
   * @param {import('express').Response} res - Ответ Express
   * @param {import('express').NextFunction} next - Следующий промежуточный обработчик
   * @returns {Promise<void>} Завершает ответ или передает ошибку дальше.
   */
  updateMessage: async (req, res, next) => {
    try {
      const { messageId } = req.params;
      const currentUserId = Number(req.user?.id);

      const result = await messageService.updateMessage(
        currentUserId,
        Number(messageId),
        req.body
      );

      res.status(200).json(result);

      // Синхронизирует изменение сообщения во всех вкладках участников.
      const payload = {
        type: 'message_updated',
        data: result.message,
      };

      for (const userId of new Set([
        result.message.senderId,
        result.message.receiverId,
      ])) {
        void notifyUser(userId, payload).catch((error) => {
          console.error('Ошибка уведомления об изменении сообщения:', error);
        });
      }
    } catch (error) {
      next(error);
    }
  },

  /**
   * Отмечает сообщения как прочитанные.
   *
   * @param {import('express').Request} req - Запрос Express
   * @param {import('express').Response} res - Ответ Express
   * @param {import('express').NextFunction} next - Следующий промежуточный обработчик
   * @returns {Promise<void>} Завершает ответ или передает ошибку дальше.
   */
  markAsRead: async (req, res, next) => {
    try {
      const { messageIds } = req.body;
      const currentUserId = Number(req.user?.id);

      const { readReceipts, ...response } = await messageService.markAsRead(
        currentUserId,
        messageIds
      );

      res.status(200).json(response);

      for (const { senderId, messageIds: readIds } of readReceipts) {
        void notifyUser(senderId, {
          type: 'messages_read',
          data: {
            readerId: currentUserId,
            messageIds: readIds,
          },
        }).catch((error) => {
          console.error('Ошибка уведомления о прочтении:', error);
        });
      }

      const updatedIds = readReceipts.flatMap(({ messageIds }) => messageIds);

      if (updatedIds.length > 0) {
        void notifyUser(currentUserId, {
          type: 'messages_read',
          data: {
            readerId: currentUserId,
            messageIds: updatedIds,
          },
        }).catch((error) => {
          console.error(
            'Ошибка синхронизации прочтения между вкладками:',
            error
          );
        });
      }
    } catch (error) {
      next(error);
    }
  },

  /**
   * Скрывает сообщение у текущего пользователя.
   *
   * @param {import('express').Request} req - Запрос Express
   * @param {import('express').Response} res - Ответ Express
   * @param {import('express').NextFunction} next - Следующий промежуточный обработчик
   * @returns {Promise<void>} Завершает ответ или передает ошибку дальше.
   */

  hideMessage: async (req, res, next) => {
    try {
      const { messageId } = req.params;
      const currentUserId = Number(req.user?.id);

      const result = await messageService.hideMessage(
        currentUserId,
        Number(messageId)
      );

      res.status(200).json(result);

      // Синхронизирует скрытие сообщения во всех вкладках пользователя.
      void notifyUser(currentUserId, {
        type: 'message_hidden',
        data: {
          messageId: Number(messageId),
        },
      }).catch((error) => {
        console.error('Ошибка уведомления о скрытии сообщения:', error);
      });
    } catch (error) {
      next(error);
    }
  },

  /**
   * Очищает переписку у текущего пользователя.
   *
   * @param {import('express').Request} req - Запрос Express
   * @param {import('express').Response} res - Ответ Express
   * @param {import('express').NextFunction} next - Следующий промежуточный обработчик
   * @returns {Promise<void>} Завершает ответ или передает ошибку дальше.
   */

  clearChat: async (req, res, next) => {
    try {
      const { receiverId } = req.params;
      const currentUserId = Number(req.user?.id);
      const partnerId = Number(receiverId);

      const result = await messageService.clearChat(currentUserId, partnerId);

      res.status(200).json(result);

      // Синхронизирует очистку переписки во всех вкладках пользователя.
      void notifyUser(currentUserId, {
        type: 'chat_cleared',
        data: {
          partnerId,
        },
      }).catch((error) => {
        console.error('Ошибка уведомления об очистке переписки:', error);
      });
    } catch (error) {
      next(error);
    }
  },
};

module.exports = messageController;
