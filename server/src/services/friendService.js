const { Op } = require('sequelize');

const { sequelize, Friend, User } = require('../../db/models');
const { createError } = require('../utils/createError');

/**
 * Возвращает приоритет связи.
 *
 * @param {string} status - Статус связи
 * @param {string} direction - Направление связи
 * @returns {number} Приоритет связи
 */
const getRelationPriority = (status, direction) => {
  switch (status) {
    case 'blocked':
      return direction === 'outgoing' ? 4 : 3;
    case 'accepted':
      return 2;
    default:
      return 1;
  }
};

const friendService = {
  /**
   * Возвращает пользователей со статусом дружбы.
   *
   * @param {Object} params - Параметры вызова
   * @param {number} params.currentUserId - Идентификатор текущего пользователя
   * @param {number} [params.page=1] - Номер страницы
   * @param {number} [params.limit=30] - Размер страницы
   * @param {string} [params.category='all'] - Категория
   * @param {string} [params.q=''] - Строка поиска
   * @returns {Promise<Object>} { users, pagination }.
   */
  async getUsersWithFriendshipStatus({
    currentUserId,
    page = 1,
    limit = 30,
    category = 'all',
    q = '',
  } = {}) {
    const where = { id: { [Op.ne]: currentUserId }, isSystem: false };

    if (q && q.trim().length >= 2) {
      const searchTerm = `%${q.trim()}%`;

      where[Op.or] = [
        { name: { [Op.iLike]: searchTerm } },
        { nickname: { [Op.iLike]: searchTerm } },
      ];
    }

    // --- Фильтрация по категориям через подзапросы ---.

    if (category === 'friends') {
      const friendIds = await Friend.findAll({
        where: {
          [Op.or]: [
            { userId: currentUserId, status: 'accepted' },
            { friendId: currentUserId, status: 'accepted' },
          ],
        },
        attributes: ['userId', 'friendId'],
      });

      const ids = friendIds.map((rel) =>
        rel.userId === currentUserId ? rel.friendId : rel.userId
      );

      where.id = { [Op.in]: ids };
    } else if (category === 'subscribers') {
      const subscriberIds = await Friend.findAll({
        where: {
          friendId: currentUserId,
          status: 'pending',
        },
        attributes: ['userId'],
      });

      where.id = { [Op.in]: subscriberIds.map((rel) => rel.userId) };
    } else if (category === 'subscriptions') {
      const subscriptionIds = await Friend.findAll({
        where: {
          userId: currentUserId,
          status: 'pending',
        },
        attributes: ['friendId'],
      });

      where.id = { [Op.in]: subscriptionIds.map((rel) => rel.friendId) };
    } else if (category === 'friendsOfFriends') {
      const myFriends = await Friend.findAll({
        where: {
          [Op.or]: [
            { userId: currentUserId, status: 'accepted' },
            { friendId: currentUserId, status: 'accepted' },
          ],
        },
        attributes: ['userId', 'friendId'],
      });

      const myFriendIds = myFriends.map((rel) =>
        rel.userId === currentUserId ? rel.friendId : rel.userId
      );

      if (myFriendIds.length === 0) {
        return {
          users: [],
          pagination: {
            totalUsers: 0,
            totalPages: 0,
            currentPage: page,
            hasMore: false,
          },
        };
      }

      const friendsOfFriendsRelations = await Friend.findAll({
        where: {
          status: 'accepted',
          [Op.or]: [
            { userId: { [Op.in]: myFriendIds } },
            { friendId: { [Op.in]: myFriendIds } },
          ],
        },
        attributes: ['userId', 'friendId'],
      });

      const friendsOfFriendsIds = new Set();

      friendsOfFriendsRelations.forEach((rel) => {
        const otherId = myFriendIds.includes(rel.userId)
          ? rel.friendId
          : rel.userId;

        if (otherId !== currentUserId && !myFriendIds.includes(otherId)) {
          friendsOfFriendsIds.add(otherId);
        }
      });

      if (friendsOfFriendsIds.size === 0) {
        return {
          users: [],
          pagination: {
            totalUsers: 0,
            totalPages: 0,
            currentPage: page,
            hasMore: false,
          },
        };
      }

      where.id = { [Op.in]: [...friendsOfFriendsIds] };
    }

    const { count, rows: users } = await User.findAndCountAll({
      where,
      attributes: [
        'id',
        'name',
        'nickname',
        'avatarUrl',
        'birthDate',
        'address',
        'job',
        'status',
        'isPublic',
      ],
      limit: limit,
      offset: (page - 1) * limit,
      order: [['createdAt', 'DESC']],
    });

    if (users.length === 0) {
      return {
        users: [],
        pagination: {
          totalUsers: 0,
          totalPages: 0,
          currentPage: page,
          hasMore: false,
        },
      };
    }

    const userIds = users.map((u) => u.id);
    const relations = await Friend.findAll({
      where: {
        [Op.or]: [
          { userId: currentUserId, friendId: { [Op.in]: userIds } },
          { friendId: currentUserId, userId: { [Op.in]: userIds } },
        ],
      },
      attributes: ['id', 'userId', 'friendId', 'status'],
    });

    const friendshipMap = new Map();
    relations.forEach((rel) => {
      const otherId = rel.userId === currentUserId ? rel.friendId : rel.userId;
      const direction = rel.userId === currentUserId ? 'outgoing' : 'incoming';

      const existing = friendshipMap.get(otherId);
      if (
        !existing ||
        getRelationPriority(rel.status, direction) >
          getRelationPriority(existing.status, existing.direction)
      ) {
        friendshipMap.set(otherId, {
          status: rel.status,
          direction,
          friendshipId: rel.id,
        });
      }
    });

    const enrichedUsers = users.map((user) => {
      const info = friendshipMap.get(user.id) || {};
      const data = user.toJSON();

      const isFriend = info.status === 'accepted';
      const canSeeFullProfile = data.isPublic === true || isFriend;

      if (!canSeeFullProfile) {
        delete data.birthDate;
        delete data.address;
        delete data.job;
        delete data.status;
        delete data.isPublic;
      }
      return {
        ...data,
        friendshipStatus: info.status,
        friendshipDirection: info.direction,
        friendshipId: info.friendshipId,
        isBlocked: info.status === 'blocked' && info.direction === 'outgoing',
      };
    });

    return {
      users: enrichedUsers,
      pagination: {
        totalUsers: count,
        totalPages: Math.ceil(count / limit),
        currentPage: page,
        hasMore: page * limit < count,
      },
    };
  },

  /**
   * Отправляет заявку в друзья.
   *
   * @param {Object} params - Параметры вызова
   * @param {number} params.currentUserId - Идентификатор текущего пользователя
   * @param {number} params.friendId - Идентификатор пользователя в заявке
   * @returns {Promise<Object>} { friendshipId, status, direction }.
   */
  async sendRequest({ currentUserId, friendId }) {
    if (currentUserId === friendId) {
      throw createError(
        'Нельзя добавить себя в друзья',
        400,
        'SELF_FRIEND_REQUEST'
      );
    }

    const friend = await User.findByPk(friendId, { attributes: ['id'] });
    if (!friend)
      throw createError('Пользователь не найден', 404, 'USER_NOT_FOUND');

    const existing = await Friend.findOne({
      where: {
        [Op.or]: [
          { userId: currentUserId, friendId },
          { userId: friendId, friendId: currentUserId },
        ],
      },
    });

    if (existing) {
      const messages = {
        pending:
          existing.userId === currentUserId
            ? 'Заявка уже отправлена'
            : 'У вас есть входящая заявка от этого пользователя',
        accepted: 'Вы уже друзья',
        blocked: 'Пользователь заблокирован',
      };
      throw createError(
        messages[existing.status] || 'Связь уже существует',
        400,
        'RELATIONSHIP_EXISTS'
      );
    }

    const friendship = await Friend.create({
      userId: currentUserId,
      friendId,
      status: 'pending',
    });

    return {
      friendshipId: friendship.id,
      friendshipStatus: 'pending',
      friendshipDirection: 'outgoing',
    };
  },

  /**
   * Принимает заявку в друзья.
   *
   * @param {Object} params - Параметры вызова
   * @param {number} params.currentUserId - Идентификатор текущего пользователя
   * @param {number} params.friendshipId - Идентификатор заявки
   * @returns {Promise<Object>} { friendshipId, status }.
   */
  async acceptRequest({ currentUserId, friendshipId }) {
    const friendship = await Friend.findByPk(friendshipId);

    if (!friendship) {
      throw createError('Заявка не найдена', 404, 'REQUEST_NOT_FOUND');
    }

    // Принимать может только получатель заявки.
    if (friendship.friendId !== currentUserId) {
      throw createError('Заявка не найдена', 404, 'REQUEST_NOT_FOUND');
    }

    if (friendship.status === 'accepted') {
      throw createError('Заявка уже принята', 400, 'ALREADY_ACCEPTED');
    }

    // Принять можно только pending.
    if (friendship.status !== 'pending') {
      throw createError('Заявка не найдена', 404, 'REQUEST_NOT_FOUND');
    }

    await friendship.update({ status: 'accepted' });
    return {
      friendshipId: friendship.id,
      friendshipStatus: 'accepted',
      friendshipDirection: 'incoming',
    };
  },

  /**
   * Удаляет дружбу, снимает блокировку или отменяет заявку.
   *
   * @param {Object} params - Параметры вызова
   * @param {number} params.currentUserId - Идентификатор текущего пользователя
   * @param {number} params.friendshipId - Идентификатор заявки
   * @returns {Promise<Object>} { message, friendshipId }.
   */
  async rejectRequest({ currentUserId, friendshipId }) {
    const friendship = await Friend.findByPk(friendshipId);

    if (!friendship) {
      throw createError('Запись не найдена', 404, 'REQUEST_NOT_FOUND');
    }

    const isParticipant =
      friendship.userId === currentUserId ||
      friendship.friendId === currentUserId;

    if (!isParticipant) {
      throw createError('Запись не найдена', 404, 'REQUEST_NOT_FOUND');
    }

    // Блокировку снимает только тот, кто её поставил.
    if (
      friendship.status === 'blocked' &&
      friendship.userId !== currentUserId
    ) {
      throw createError('Запись не найдена', 404, 'REQUEST_NOT_FOUND');
    }

    await friendship.destroy();
    return { message: `Запись успешно удалена: ${friendshipId}` };
  },

  /**
   * Блокирует пользователя.
   *
   * @param {Object} params - Параметры вызова
   * @param {number} params.currentUserId - Идентификатор текущего пользователя
   * @param {number} params.friendId - Идентификатор пользователя в заявке
   * @returns {Promise<Object>} { message, friendshipId }.
   */

  async blockUser({ currentUserId, friendId }) {
    if (currentUserId === friendId) {
      throw createError('Нельзя заблокировать себя', 400, 'SELF_BLOCK');
    }

    return sequelize.transaction(async (transaction) => {
      const [friendship, created] = await Friend.findOrCreate({
        where: {
          userId: currentUserId,
          friendId,
        },
        defaults: {
          status: 'blocked',
        },
        transaction,
      });

      if (!created && friendship.status !== 'blocked') {
        await friendship.update({ status: 'blocked' }, { transaction });
      }

      // Удаляет обратную дружбу или заявку, но сохраняет
      // независимую блокировку другого пользователя.
      await Friend.destroy({
        where: {
          userId: friendId,
          friendId: currentUserId,
          status: {
            [Op.in]: ['pending', 'accepted'],
          },
        },
        transaction,
      });

      return {
        friendshipId: friendship.id,
        friendshipStatus: 'blocked',
        friendshipDirection: 'outgoing',
      };
    });
  },
};

module.exports = friendService;
