const { Op, QueryTypes } = require('sequelize');

const { sequelize, Message, User, Like, Friend } = require('../../db/models');
const {
  resolveSharedMessageContent,
  isSharedEntityContent,
} = require('./sharedEntityService');
const { createError } = require('../utils/createError');
const { likeCountLiteral } = require('../utils/likeCountLiteral');
const { fetchLikedIds } = require('../utils/fetchLikedIds');

const messageService = {
  /**
   * Возвращает список диалогов.
   *
   * @param {Object} params - Параметры вызова
   * @param {number} params.currentUserId - Идентификатор текущего пользователя
   * @param {number} [params.page=1] - Номер страницы
   * @param {number} [params.limit=30] - Размер страницы
   * @param {string} [params.q=''] - Строка поиска
   * @returns {Promise<Object>} { dialogs, pagination }.
   */
  async getDialogs({ currentUserId, page = 1, limit = 30, q = '' }) {
    const offset = (page - 1) * limit;
    const search = `%${q}%`;

    const dialogs = await sequelize.query(
      `
      SELECT 
        m.id, m."senderId", m."receiverId", m.content, m."isRead", m."isEdited",
        m."deletedBySender", m."deletedByReceiver", m."createdAt", m."updatedAt",
        u.id as "interlocutor.id", 
        u.name as "interlocutor.name", 
        u."avatarUrl" as "interlocutor.avatarUrl"
      FROM (
        SELECT DISTINCT ON (
          CASE WHEN "senderId" = :currentUserId THEN "receiverId" ELSE "senderId" END
        )
          id, "senderId", "receiverId", content, "isRead", "isEdited",
          "deletedBySender", "deletedByReceiver", "createdAt", "updatedAt"
        FROM "Messages"
        WHERE ("senderId" = :currentUserId AND "deletedBySender" = false)
           OR ("receiverId" = :currentUserId AND "deletedByReceiver" = false)
        ORDER BY 
          CASE WHEN "senderId" = :currentUserId THEN "receiverId" ELSE "senderId" END,
          "createdAt" DESC
      ) as m
      JOIN "Users" u ON u.id = CASE WHEN m."senderId" = :currentUserId THEN m."receiverId" ELSE m."senderId" END
      WHERE (:q = '' OR u.name ILIKE :search OR u.nickname ILIKE :search)
      ORDER BY m."createdAt" DESC
      LIMIT :limit OFFSET :offset
      `,
      {
        replacements: { currentUserId, q, search, limit, offset },
        type: QueryTypes.SELECT,
      }
    );

    const [{ count }] = await sequelize.query(
      `
      SELECT COUNT(*) FROM (
        SELECT DISTINCT ON (
          CASE WHEN "senderId" = :currentUserId THEN "receiverId" ELSE "senderId" END
        )
          id,
          CASE WHEN "senderId" = :currentUserId THEN "receiverId" ELSE "senderId" END as "otherId"
        FROM "Messages"
        WHERE ("senderId" = :currentUserId AND "deletedBySender" = false)
           OR ("receiverId" = :currentUserId AND "deletedByReceiver" = false)
        ORDER BY 
          CASE WHEN "senderId" = :currentUserId THEN "receiverId" ELSE "senderId" END,
          "createdAt" DESC
      ) as d
      JOIN "Users" u ON u.id = d."otherId"
      WHERE (:q = '' OR u.name ILIKE :search OR u.nickname ILIKE :search)
      `,
      {
        replacements: { currentUserId, q, search },
        type: QueryTypes.SELECT,
      }
    );

    const unreadCounts = await Message.findAll({
      attributes: [
        'senderId',
        [sequelize.fn('COUNT', sequelize.col('id')), 'count'],
      ],
      where: {
        receiverId: currentUserId,
        isRead: false,
        deletedByReceiver: false,
      },
      group: ['senderId'],
      raw: true,
    });

    const unreadMap = new Map(
      unreadCounts.map((u) => [u.senderId, parseInt(u.count, 10)])
    );

    const formattedDialogs = dialogs.map((d) => {
      const isOwn = d.senderId === currentUserId;
      const interlocutorId = isOwn ? d.receiverId : d.senderId;

      return {
        user: {
          id: d['interlocutor.id'],
          name: d['interlocutor.name'],
          avatarUrl: d['interlocutor.avatarUrl'],
        },
        lastMessage: {
          id: d.id,
          content: d.content,
          createdAt: d.createdAt,
          isRead: d.isRead,
          isOwn,
        },
        unreadCount: unreadMap.get(interlocutorId) ?? 0,
      };
    });

    const totalDialogs = parseInt(count, 10);

    return {
      dialogs: formattedDialogs,
      pagination: {
        totalDialogs,
        totalPages: Math.ceil(totalDialogs / limit),
        currentPage: page,
        hasMore: page * limit < totalDialogs,
      },
    };
  },

  /**
   * Возвращает переписку с выбранным пользователем.
   *
   * @param {Object} params - Параметры вызова
   * @param {number} params.currentUserId - Идентификатор текущего пользователя
   * @param {number} params.partnerId - Идентификатор собеседника
   * @param {number} [params.page=1] - Номер страницы
   * @param {number} [params.limit=30] - Размер страницы
   * @returns {Promise<Object>} { messages, pagination }.
   */
  async getConversation({ currentUserId, partnerId, page = 1, limit = 30 }) {
    const { count, rows: messages } = await Message.findAndCountAll({
      where: {
        [Op.and]: [
          {
            [Op.or]: [
              { senderId: currentUserId, receiverId: partnerId },
              { senderId: partnerId, receiverId: currentUserId },
            ],
          },
          {
            [Op.not]: [
              {
                [Op.or]: [
                  { senderId: currentUserId, deletedBySender: true },
                  { receiverId: currentUserId, deletedByReceiver: true },
                ],
              },
            ],
          },
        ],
      },
      attributes: {
        include: [[likeCountLiteral('Message'), 'likesCount']],
      },
      include: [
        { model: User, as: 'sender', attributes: ['id', 'name', 'avatarUrl'] },
        {
          model: User,
          as: 'receiver',
          attributes: ['id', 'name', 'avatarUrl'],
        },
      ],
      order: [
        ['createdAt', 'DESC'],
        ['id', 'DESC'],
      ],
      limit: limit,
      offset: (page - 1) * limit,
      distinct: true,
    });

    const messageIds = messages.map((m) => m.id);
    const likedIds = await fetchLikedIds(currentUserId, 'Message', messageIds);

    return {
      messages: messages.map((message) => {
        const data = message.toJSON();
        return {
          ...data,
          likesCount: Number(data.likesCount) || 0,
          isLiked: likedIds.has(message.id),
        };
      }),
      pagination: {
        totalMessages: count,
        totalPages: Math.ceil(count / limit),
        currentPage: page,
        hasMore: page * limit < count,
      },
    };
  },

  /**
   * Возвращает сообщение по идентификатору для кнопки «Поделиться».
   *
   * @param {number} messageId - Идентификатор сообщения
   * @param {number} currentUserId - Идентификатор текущего пользователя
   * @returns {Promise<Object>} { message }.
   */
  async getMessageById(messageId, currentUserId) {
    const message = await Message.findByPk(messageId, {
      attributes: {
        include: [[likeCountLiteral('Message'), 'likesCount']],
      },
      include: [
        { model: User, as: 'sender', attributes: ['id', 'name', 'avatarUrl'] },
      ],
    });

    if (!message) {
      throw createError('Сообщение не найдено', 404, 'MESSAGE_NOT_FOUND');
    }

    // Читать сообщение может только участник переписки.
    // Возвращает 404 (не 403), чтобы не подтверждать существование сообщения.
    if (
      message.senderId !== currentUserId &&
      message.receiverId !== currentUserId
    ) {
      throw createError('Сообщение не найдено', 404, 'MESSAGE_NOT_FOUND');
    }

    // Скрытое сообщение недоступно тому, кто его скрыл.
    const isHidden =
      (message.senderId === currentUserId && message.deletedBySender) ||
      (message.receiverId === currentUserId && message.deletedByReceiver);

    if (isHidden) {
      throw createError('Сообщение не найдено', 404, 'MESSAGE_NOT_FOUND');
    }

    const data = message.toJSON();

    const likedIds = await fetchLikedIds(currentUserId, 'Message', [messageId]);

    return {
      message: {
        ...data,
        likesCount: Number(data.likesCount) || 0,
        isLiked: likedIds.has(messageId),
      },
    };
  },

  /**
   * Отправляет сообщение.
   *
   * @param {number} currentUserId - Идентификатор текущего пользователя
   * @param {number} receiverId - Идентификатор получателя
   * @param {string} content - Текст сообщения
   * @returns {Promise<Object>} { message }.
   */
  async sendMessage(currentUserId, receiverId, content) {
    if (currentUserId === receiverId) {
      throw createError(
        'Нельзя отправить сообщение самому себе',
        400,
        'SELF_MESSAGE'
      );
    }

    const receiver = await User.findByPk(receiverId, { attributes: ['id'] });
    if (!receiver) {
      throw createError('Получатель не найден', 404, 'USER_NOT_FOUND');
    }

    // Проверяет, не заблокирован ли получатель или отправитель.
    const blockingRelation = await Friend.findOne({
      where: {
        status: 'blocked',
        [Op.or]: [
          { userId: currentUserId, friendId: receiverId },
          { userId: receiverId, friendId: currentUserId },
        ],
      },
      attributes: ['id'],
    });

    if (blockingRelation) {
      throw createError(
        'Отправка сообщения недоступна',
        403,
        'MESSAGE_FORBIDDEN'
      );
    }

    // Проверяет пересылаемую сущность до сохранения сообщения.
    const verifiedContent = await resolveSharedMessageContent(
      content.trim(),
      currentUserId,
      receiverId
    );

    const newMessage = await Message.create({
      senderId: currentUserId,
      receiverId,
      content: verifiedContent,
      isRead: false,
      isEdited: false,
      deletedBySender: false,
      deletedByReceiver: false,
    });

    const messageWithUsers = await Message.findByPk(newMessage.id, {
      include: [
        { model: User, as: 'sender', attributes: ['id', 'name', 'avatarUrl'] },
        {
          model: User,
          as: 'receiver',
          attributes: ['id', 'name', 'avatarUrl'],
        },
      ],
    });

    return {
      message: messageWithUsers.toJSON(),
    };
  },

  /**
   * Обновляет сообщение.
   *
   * @param {number} currentUserId - Идентификатор текущего пользователя
   * @param {number} messageId - Идентификатор сообщения
   * @param {string} updateData - Данные обновления
   * @returns {Promise<Object>} { message }.
   */
  async updateMessage(currentUserId, messageId, updateData) {
    const msg = await Message.findOne({
      where: { id: messageId, senderId: currentUserId },
    });

    if (!msg) {
      throw createError(
        'Сообщение не найдено или нет прав на редактирование',
        404,
        'MESSAGE_NOT_FOUND_OR_FORBIDDEN'
      );
    }

    const newContent = updateData.content.trim();

    // Запрещает редактирование пересланной сущности и подмену текста её JSON.
    if (
      isSharedEntityContent(msg.content) ||
      isSharedEntityContent(newContent)
    ) {
      throw createError(
        'Пересланную сущность нельзя редактировать',
        400,
        'SHARED_ENTITY_EDIT_FORBIDDEN'
      );
    }

    const hasChanges = newContent !== msg.content;

    await msg.update({
      content: newContent,
      isEdited: hasChanges || msg.isEdited,
    });

    const updatedMsg = await Message.findByPk(msg.id, {
      include: [
        { model: User, as: 'sender', attributes: ['id', 'name', 'avatarUrl'] },
      ],
    });

    return { message: updatedMsg.toJSON() };
  },

  /**
   * Отмечает сообщения как прочитанные.
   *
   * @param {number} currentUserId - Идентификатор текущего пользователя
   * @param {number[]} messageIds - Идентификаторы сообщений
   * @returns {Promise<Object>} { message }.
   */
  async markAsRead(currentUserId, messageIds) {
    if (!Array.isArray(messageIds) || messageIds.length === 0) {
      throw createError(
        'Не передан массив ID сообщений',
        400,
        'INVALID_PAYLOAD'
      );
    }

    const [updatedCount, updatedMessages] = await Message.update(
      { isRead: true },
      {
        where: {
          id: { [Op.in]: messageIds },
          receiverId: currentUserId,
          isRead: false,
          deletedByReceiver: false,
        },
        returning: true,
      }
    );

    const messagesBySender = new Map();

    for (const message of updatedMessages) {
      const ids = messagesBySender.get(message.senderId) ?? [];

      ids.push(message.id);
      messagesBySender.set(message.senderId, ids);
    }

    const readReceipts = Array.from(messagesBySender, ([senderId, ids]) => ({
      senderId,
      messageIds: ids,
    }));

    return {
      message: `Сообщения успешно прочитаны: ${updatedCount}`,
      readReceipts,
    };
  },

  /**
   * Скрывает сообщение у текущего пользователя.
   *
   * @param {number} currentUserId - Идентификатор текущего пользователя
   * @param {number} messageId - Идентификатор сообщения
   * @returns {Promise<Object>} { message }.
   */
  async hideMessage(currentUserId, messageId) {
    const msg = await Message.findByPk(messageId);
    if (!msg) {
      throw createError('Сообщение не найдено', 404, 'MESSAGE_NOT_FOUND');
    }

    // Скрывать сообщение может только участник переписки.
    // Возвращает 404, чтобы не подтверждать существование чужого сообщения.
    if (msg.senderId !== currentUserId && msg.receiverId !== currentUserId) {
      throw createError('Сообщение не найдено', 404, 'MESSAGE_NOT_FOUND');
    }

    // Своё скрытие: отправитель → deletedBySender, получатель → deletedByReceiver.
    const updateField =
      msg.senderId === currentUserId ? 'deletedBySender' : 'deletedByReceiver';

    await msg.update({ [updateField]: true });
    return { message: `Сообщение успешно скрыто: ${messageId}` };
  },

  /**
   * Очищает переписку у текущего пользователя.
   *
   * @param {number} currentUserId - Идентификатор текущего пользователя
   * @param {number} partnerId - Идентификатор собеседника
   * @returns {Promise<Object>} { message }.
   */
  async clearChat(currentUserId, partnerId) {
    await sequelize.transaction(async (transaction) => {
      await Message.update(
        { deletedBySender: true },
        {
          where: {
            senderId: currentUserId,
            receiverId: partnerId,
            deletedBySender: false,
          },
          transaction,
        }
      );

      await Message.update(
        { deletedByReceiver: true },
        {
          where: {
            senderId: partnerId,
            receiverId: currentUserId,
            deletedByReceiver: false,
          },
          transaction,
        }
      );
    });

    return { message: 'Чат успешно очищен' };
  },

  /**
   * Очищает удаленные сообщения.
   *
   * @returns {Promise<number>} Количество удаленных сообщений.
   */
  async cleanupDeletedMessages() {
    return sequelize.transaction(async (transaction) => {
      const messagesToDelete = await Message.findAll({
        where: {
          deletedBySender: true,
          deletedByReceiver: true,
        },
        attributes: ['id'],
        transaction,
      });

      if (messagesToDelete.length === 0) {
        console.log('[MessageService] Нет сообщений для удаления');
        return 0;
      }

      const messageIds = messagesToDelete.map((msg) => msg.id);

      const likesDeleted = await Like.destroy({
        where: {
          targetType: 'Message',
          targetId: { [Op.in]: messageIds },
        },
        transaction,
      });

      const deletedCount = await Message.destroy({
        where: {
          id: { [Op.in]: messageIds },
        },
        transaction,
      });

      console.log('[MessageService] Удалено лайков:', likesDeleted);
      console.log('[MessageService] Удалено сообщений:', deletedCount);

      return deletedCount;
    });
  },
};

module.exports = messageService;
